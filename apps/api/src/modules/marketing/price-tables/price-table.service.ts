// A price table's page and its two writes (design §5.7, §9): the whole table saved, and the table copied
// again from the one it should start from. Both only while its document is a draft, and each moves the
// draft's version with the table's, so nobody submits a price they did not see.
import {
  MARKETING_PRICED_LINES,
  latestMarketingTableOn,
  raisedMarketingPrices,
  type MarketingContractServiceDto,
  type MarketingCurrencyDto,
  type MarketingPriceTableDto,
  type MarketingPrices,
  type RebaseMarketingPriceTable,
  type SaveMarketingPriceTable,
} from '@ecms/contracts';
import { Types, type ClientSession } from 'mongoose';
import { companyCurrencies } from '../../../platform/currencies';
import { unitOfWork } from '../../../platform/kernel/unit-of-work';
import { assertCurrentVersion } from '../../../shared/base/master-data';
import { NotFoundError, StaleDocumentError } from '../../../shared/errors';
import { type AuthContext } from '../../../shared/types';
import { annexRef } from '../annexes/annex-audit';
import { type MarketingAnnexDoc } from '../annexes/annex.model';
import { marketingAnnexRepository } from '../annexes/annex.repository';
import { contractRef } from '../contracts/contract-audit';
import { contractDto } from '../contracts/contract-view';
import { type MarketingContractDoc } from '../contracts/contract.model';
import { marketingContractRepository } from '../contracts/contract.repository';
import { marketingAreas, marketingServices } from '../lists';
import { nameOf } from '../marketing.mappers';
import { assertActFrom } from '../shared/agreement-acts';
import { auditAgreement } from '../shared/agreement-audit';
import { assertSeesPrices, holdsForCompany } from '../shared/price-access';
import {
  retiredReferenceRefusal,
  sourceUnavailableRefusal,
  tableOutdatedRefusal,
  unknownSourceRowRefusal,
} from '../shared/refusals';
import {
  contractTables,
  isOutdated,
  laterTableThan,
  tableOf,
  type DatedTable,
} from './contract-tables';
import {
  lowerCaseIds,
  namedInPrices,
  priceChanges,
  storedPrices,
  wirePrices,
} from './price-table.mapping';
import { type MarketingPriceTableDoc } from './price-table.model';
import { marketingPriceTableRepository as repository } from './price-table.repository';

/** A table and the document that dates it, which is what is a draft, submitted or active. */
interface Held {
  table: MarketingPriceTableDoc;
  contract: MarketingContractDoc;
  annex: MarketingAnnexDoc | null;
}

const documentOf = ({ contract, annex }: Held): MarketingContractDoc | MarketingAnnexDoc =>
  annex ?? contract;

const held = async (id: string): Promise<Held> => {
  const table = await repository.getById(id);
  const [contract, annex] = await Promise.all([
    marketingContractRepository.getById(String(table.contractId)),
    table.annexId === null ? null : marketingAnnexRepository.getById(String(table.annexId)),
  ]);
  return { table, contract, annex };
};

/** Operations' currencies for a screen; null while their list does not answer. */
export const marketingCurrencies = async (): Promise<MarketingCurrencyDto[] | null> => {
  const currencies = await companyCurrencies();
  return (
    currencies?.map(({ id, code, name, isActive, isPound }) => ({
      id,
      code,
      name,
      isActive,
      isPound,
    })) ?? null
  );
};

/** What a table names that it did not name before may be chosen anew: known, and not retired. */
const assertNewNames = async (
  contract: MarketingContractDoc,
  before: MarketingPrices,
  after: MarketingPrices,
): Promise<void> => {
  const had = namedInPrices(before);
  const now = namedInPrices(after);
  const added = (of: ReadonlySet<string>, known: ReadonlySet<string>): string[] =>
    [...of].filter((id) => !known.has(id));

  await marketingAreas.assertChoosable(added(now.areaIds, had.areaIds), 'areaId');
  // The contract's own services were chosen with it, one retired since included.
  const services = new Set([...had.serviceIds, ...contract.serviceIds.map(String)]);
  await marketingServices.assertChoosable(added(now.serviceIds, services), 'serviceId');

  const currencies = await companyCurrencies();
  if (currencies === null) throw sourceUnavailableRefusal('currencies');
  const isActive = new Map(currencies.map((currency) => [currency.id, currency.isActive]));
  const chosen = added(now.currencyIds, had.currencyIds);
  const unknown = chosen.filter((id) => !isActive.has(id));
  if (unknown.length > 0) throw unknownSourceRowRefusal('currencyId', unknown);
  const retired = chosen.filter((id) => isActive.get(id) === false);
  if (retired.length > 0) throw retiredReferenceRefusal('currencyId', retired);
};

class MarketingPriceTableService {
  /** The table with everything its page names, for whoever may see its document's prices. */
  async view(id: string, ctx: AuthContext): Promise<MarketingPriceTableDto> {
    return this.dto(await held(id), ctx);
  }

  async save(
    id: string,
    { version, ...sent }: SaveMarketingPriceTable,
    ctx: AuthContext,
  ): Promise<MarketingPriceTableDto> {
    const before = await this.editable(id, version, ctx);
    const old = wirePrices(before.table);
    const prices = lowerCaseIds(sent);
    await assertNewNames(before.contract, old, prices);
    const after = await this.write(before, version, ctx, () => Promise.resolve({ prices }));
    await this.audit(after, old);
    return this.dto(after, ctx);
  }

  /** Its rows replaced by a copy of the contract's latest table on its date, raised. */
  async rebase(
    id: string,
    { version, increaseBasisPoints }: RebaseMarketingPriceTable,
    ctx: AuthContext,
  ): Promise<MarketingPriceTableDto> {
    const before = await this.editable(id, version, ctx);
    if (before.annex === null)
      throw new NotFoundError('a contract’s own table is copied from none');
    const { annex } = before;
    const after = await this.write(before, version, ctx, async (session) => {
      const { tables } = await contractTables(String(before.contract._id), session);
      const base = latestMarketingTableOn(tables, annex.effectiveFrom);
      if (base === null) throw tableOutdatedRefusal();
      return {
        prices: raisedMarketingPrices(
          wirePrices(await repository.getIn(base.id, session)),
          increaseBasisPoints ?? 0,
        ),
        basedOnTableId: new Types.ObjectId(base.id),
      };
    });
    await this.audit(after, wirePrices(before.table));
    return this.dto(after, ctx);
  }

  /** Seen by its writer, a draft's, and at the version they saw. */
  private async editable(id: string, version: number, ctx: AuthContext): Promise<Held> {
    const found = await held(id);
    assertSeesPrices(ctx, documentOf(found));
    assertActFrom('edit', documentOf(found));
    assertCurrentVersion(found.table, version);
    return found;
  }

  private async write(
    before: Held,
    version: number,
    ctx: AuthContext,
    next: (
      session: ClientSession,
    ) => Promise<{ prices: MarketingPrices; basedOnTableId?: Types.ObjectId }>,
  ): Promise<Held> {
    const by = ctx.userId;
    await repository.ensureCollection();
    return unitOfWork(async (session) => {
      // The draft first: a submission of it at this moment and this save meet on that one row.
      const contract =
        before.annex === null
          ? await marketingContractRepository.touchDraft(String(before.contract._id), by, session)
          : before.contract;
      const annex =
        before.annex === null
          ? null
          : await marketingAnnexRepository.touchDraft(String(before.annex._id), by, session);
      if (contract === null || (before.annex !== null && annex === null)) {
        throw new StaleDocumentError();
      }
      const { prices, ...rest } = await next(session);
      const table = await repository.updateById(
        String(before.table._id),
        { ...storedPrices(prices), ...rest },
        { by, version, session },
      );
      return { table, contract, annex };
    });
  }

  /** On its document's own trail: which unit and which row, and never a figure (§11). */
  private audit({ table, contract, annex }: Held, old: MarketingPrices): Promise<void> {
    return auditAgreement(
      annex === null ? contractRef(String(contract._id)) : annexRef(String(annex._id)),
      'update',
      priceChanges(old, wirePrices(table)),
    );
  }

  private async dto(found: Held, ctx: AuthContext): Promise<MarketingPriceTableDto> {
    const { table, contract, annex } = found;
    const document = documentOf(found);
    assertSeesPrices(ctx, document);
    const [all, contractRow, services, areas, currencies] = await Promise.all([
      contractTables(contract),
      contractDto(contract),
      marketingServices.byIds(contract.serviceIds.map(String)),
      marketingAreas.all(),
      marketingCurrencies(),
    ]);
    const dated = tableOf(all, table.annexId);
    if (dated === null) throw new NotFoundError();
    const later = laterTableThan(all, dated);
    const { id, code, title, client } = contractRow;
    return {
      id: String(table._id),
      ...wirePrices(table),
      contract: { id, code, title, client },
      annex:
        annex === null
          ? null
          : { id: String(annex._id), no: annex.no, kind: annex.kind, subject: annex.subject },
      status: document.status,
      effectiveFrom: dated.effectiveFrom,
      base: await this.baseOf(table, all.tables),
      outdated: isOutdated(all, dated),
      laterTable:
        later === null
          ? null
          : { id: later.id, effectiveFrom: later.effectiveFrom, annexNo: later.annexNo },
      services: services
        .map((service): MarketingContractServiceDto => ({
          id: String(service._id),
          name: nameOf(service.name),
          line: service.line,
        }))
        .sort((left, right) => Number(priced(right)) - Number(priced(left))),
      areas: areas.map((area) => ({
        id: String(area._id),
        name: nameOf(area.name),
        insideAreaId: area.insideAreaId === null ? null : String(area.insideAreaId),
        isActive: area.isActive,
      })),
      currencies,
      mayEdit: document.status === 'draft' && holdsForCompany(ctx, 'marketingPrice.edit'),
      version: table.__v,
      updatedAt: table.updatedAt.toISOString(),
    };
  }

  /** It was active when it was copied, and a table that is active is never edited or deleted. */
  private async baseOf(
    table: MarketingPriceTableDoc,
    tables: readonly DatedTable[],
  ): Promise<MarketingPriceTableDto['base']> {
    if (table.basedOnTableId === null) return null;
    const id = String(table.basedOnTableId);
    const dated = tables.find((other) => other.id === id);
    if (dated === undefined) return null;
    const base = await repository.getById(id);
    return { id, effectiveFrom: dated.effectiveFrom, ...wirePrices(base) };
  }
}

const priced = ({ line }: MarketingContractServiceDto): boolean =>
  MARKETING_PRICED_LINES.includes(line);

export const marketingPriceTableService = new MarketingPriceTableService();
