// Contracts as drafts (design §5.5, §12.2 M2.3): made with their empty price table, corrected, taken
// away; and the register. What follows a draft is `shared/agreement-acts.ts`.
import {
  MARKETING_WITHHELD_CONTRACT_TEXTS,
  formatMarketingContractCode,
  marketingContractDateProblem,
  marketingTermEnd,
  type CreateMarketingContract,
  type ExportMarketingContractsQuery,
  type ListMarketingContractsQuery,
  type MarketingContractDto,
  type MarketingRenewalMode,
  type Paginated,
  type UpdateMarketingContract,
} from '@ecms/contracts';
import { Types } from 'mongoose';
import { unitOfWork } from '../../../platform/kernel/unit-of-work';
import { assertCurrentVersion } from '../../../shared/base/master-data';
import { StaleDocumentError } from '../../../shared/errors';
import { type AuthContext } from '../../../shared/types';
import { registerSearchPattern } from '../../../shared/utils/register-search';
import { marketingClientService } from '../clients';
import { marketingServices } from '../lists';
import { toMarketingContractDto } from '../marketing.mappers';
import { marketingPriceTableRepository } from '../price-tables/price-table.repository';
import { assertActFrom } from '../shared/agreement-acts';
import { auditAgreement } from '../shared/agreement-audit';
import { contractAgreement } from '../shared/agreement-kinds';
import { ensureCounter, nextNumber } from '../shared/counter';
import { assertMayWriteWithheld, seesPrices } from '../shared/price-access';
import { datesRefusal } from '../shared/refusals';
import { contractChanges, contractRef } from './contract-audit';
import { contractFacts } from './contract-view';
import { type MarketingContractDoc } from './contract.model';
import { marketingContractRepository as repository } from './contract.repository';

const CODE_COUNTER = 'contract:global';

/** The code counter, raised to the highest code given: at every boot, and before every create. */
export const ensureContractCodeCounter = async (): Promise<void> => {
  await ensureCounter(CODE_COUNTER, await repository.highestCodeNumber());
};

const oids = (ids: readonly string[]): Types.ObjectId[] => ids.map((id) => new Types.ObjectId(id));

/** The end as typed, or worked out from the term; refused when the days do not hold together. */
const endOf = (contract: {
  startsOn: string;
  termMonths: number | null;
  endsOn: string | null;
  renewalMode: MarketingRenewalMode;
}): string => {
  const endsOn =
    contract.endsOn ??
    (contract.termMonths === null
      ? null
      : marketingTermEnd(contract.startsOn, contract.termMonths));
  const wrong = marketingContractDateProblem({ ...contract, endsOn });
  if (wrong !== null) throw datesRefusal(wrong);
  // The rule has just refused a contract with no end.
  return endsOn ?? contract.startsOn;
};

type SortKey = 'code' | 'title' | 'startsOn' | 'termEndsOn' | 'createdAt';
const SORT_KEYS: readonly SortKey[] = ['code', 'title', 'startsOn', 'termEndsOn', 'createdAt'];
const collator = new Intl.Collator('ar', { numeric: true });

class MarketingContractService {
  /**
   * Every contract the filters find, whole: where a contract stands is worked out from its dates and
   * today, and is stored nowhere (§7.1), and the company's contracts are few enough to read together.
   */
  async matching(
    query: Omit<ExportMarketingContractsQuery, 'locale'>,
  ): Promise<{ contract: MarketingContractDoc; dto: MarketingContractDto }[]> {
    const filter: Record<string, unknown> = {};
    if (query.status !== undefined) filter.status = query.status;
    if (query.clientId !== undefined) filter.clientId = new Types.ObjectId(query.clientId);
    if (query.serviceId !== undefined) filter.serviceIds = new Types.ObjectId(query.serviceId);
    const typed = query.search === undefined ? null : registerSearchPattern(query.search);
    if (query.search !== undefined && typed !== null) {
      filter.$or = [
        { code: typed },
        { title: typed },
        { clientReference: typed },
        { clientId: { $in: await marketingClientService.idsMatching(query.search) } },
      ];
    }
    const contracts = await repository.matching(filter);
    const facts = await contractFacts(contracts);
    return contracts
      .map((contract) => ({ contract, dto: toMarketingContractDto(contract, facts) }))
      .filter(({ dto }) => query.standing === undefined || dto.standing === query.standing);
  }

  async list(query: ListMarketingContractsQuery): Promise<Paginated<MarketingContractDto>> {
    const found = (await this.matching(query)).map(({ dto }) => dto);
    const by = SORT_KEYS.find((key) => key === query.sortBy) ?? 'createdAt';
    const sign = query.sortDir === 'asc' ? 1 : -1;
    // Newest first already, so equals keep that order.
    found.sort((left, right) => sign * collator.compare(left[by], right[by]));
    const { page, pageSize } = query;
    return {
      items: found.slice((page - 1) * pageSize, page * pageSize),
      meta: {
        page,
        pageSize,
        totalItems: found.length,
        totalPages: Math.max(1, Math.ceil(found.length / pageSize)),
      },
    };
  }

  getById(id: string): Promise<MarketingContractDoc> {
    return repository.getById(id);
  }

  async create(input: CreateMarketingContract, ctx: AuthContext): Promise<MarketingContractDoc> {
    const { renewal, clientId, serviceIds, ...fields } = input;
    const withheld = [
      ...MARKETING_WITHHELD_CONTRACT_TEXTS.map((text) => input[text]),
      renewal.note,
    ];
    assertMayWriteWithheld(
      ctx,
      null,
      withheld.some((text) => text !== null),
    );
    const endsOn = endOf({ ...fields, renewalMode: renewal.mode });
    await marketingClientService.assertChoosable(clientId);
    await marketingServices.assertChoosable(serviceIds, 'serviceId');

    await repository.ensureCollection();
    await marketingPriceTableRepository.ensureCollection();
    await ensureContractCodeCounter();
    const contract = await unitOfWork(async (session) => {
      const seq = await nextNumber(CODE_COUNTER, session);
      const made = await repository.create(
        {
          ...fields,
          code: formatMarketingContractCode(seq),
          clientId: new Types.ObjectId(clientId),
          serviceIds: oids(serviceIds),
          renewal,
          endsOn,
          status: 'draft',
        },
        { by: ctx.userId, session },
      );
      await marketingPriceTableRepository.create(
        { contractId: made._id, annexId: null, basedOnTableId: null, units: [], rows: [] },
        { by: ctx.userId, session },
      );
      return made;
    });
    await auditAgreement(
      contractRef(String(contract._id)),
      'create',
      contractChanges(null, contract),
    );
    return contract;
  }

  async update(
    id: string,
    input: UpdateMarketingContract,
    ctx: AuthContext,
  ): Promise<MarketingContractDoc> {
    const before = await repository.getById(id);
    assertActFrom('edit', before);
    assertCurrentVersion(before, input.version);
    const { version, clientId, serviceIds, renewal, ...fields } = input;
    assertMayWriteWithheld(
      ctx,
      before,
      MARKETING_WITHHELD_CONTRACT_TEXTS.some((text) => input[text] !== undefined) ||
        (renewal?.note ?? null) !== null,
    );

    const set: Partial<MarketingContractDoc> = Object.fromEntries(
      Object.entries(fields).filter(([field, value]) => value !== undefined && field !== 'endsOn'),
    );
    if (renewal !== undefined) {
      // Whoever cannot read the note sends it empty, and it stays as it was.
      set.renewal = seesPrices(ctx, before) ? renewal : { ...renewal, note: before.renewal.note };
    }
    const after = { ...before, ...set };
    set.endsOn = endOf({
      startsOn: after.startsOn,
      termMonths: after.termMonths,
      endsOn: fields.endsOn === undefined ? before.endsOn : fields.endsOn,
      renewalMode: after.renewal.mode,
    });

    // What the draft already names stays choosable, a retired one too.
    if (clientId !== undefined && clientId.toLowerCase() !== String(before.clientId)) {
      await marketingClientService.assertChoosable(clientId);
      set.clientId = new Types.ObjectId(clientId);
    }
    if (serviceIds !== undefined) {
      const had = new Set(before.serviceIds.map(String));
      await marketingServices.assertChoosable(
        serviceIds.filter((service) => !had.has(service.toLowerCase())),
        'serviceId',
      );
      set.serviceIds = oids(serviceIds);
    }

    await repository.ensureCollection();
    const saved = await repository.updateById(id, set, { by: ctx.userId, version });
    await auditAgreement(contractRef(id), 'update', contractChanges(before, saved));
    return saved;
  }

  /** Only a draft. Its files go first, while the draft that answers for them is still there. */
  async remove(id: string, version: number, ctx: AuthContext): Promise<void> {
    const draft = await repository.getById(id);
    assertActFrom('delete', draft);
    assertCurrentVersion(draft, version);
    await contractAgreement.papers.withdrawAll(ctx, draft);
    await repository.ensureCollection();
    await unitOfWork(async (session) => {
      const gone = await repository.deleteDraft(id, version, ctx.userId, session);
      if (gone === null) throw new StaleDocumentError();
      await marketingPriceTableRepository.deleteOf(draft._id, null, ctx.userId, session);
    });
    await auditAgreement(contractRef(id), 'delete', []);
  }
}

export const marketingContractService = new MarketingContractService();
