// Annexes as drafts (design §5.6, §12.2 M2.3): made for a contract in force, with a copy of its prices
// when they change them, corrected, taken away. What follows a draft is `shared/agreement-acts.ts`.
import {
  latestMarketingTableOn,
  marketingAnnexDateProblem,
  raisedMarketingPrices,
  type CreateMarketingAnnex,
  type MarketingPrices,
  type UpdateMarketingAnnex,
} from '@ecms/contracts';
import { Types } from 'mongoose';
import { unitOfWork } from '../../../platform/kernel/unit-of-work';
import { assertCurrentVersion, isDuplicateWrite } from '../../../shared/base/master-data';
import { assertOrganizationScope } from '../../../shared/base/org-authority';
import { StaleDocumentError } from '../../../shared/errors';
import { type AuthContext } from '../../../shared/types';
import { contractDatesOf, type MarketingContractDoc } from '../contracts/contract.model';
import { marketingContractRepository } from '../contracts/contract.repository';
import { contractTables } from '../price-tables/contract-tables';
import { storedPrices, wirePrices } from '../price-tables/price-table.mapping';
import { marketingPriceTableRepository } from '../price-tables/price-table.repository';
import { assertActFrom } from '../shared/agreement-acts';
import { auditAgreement } from '../shared/agreement-audit';
import { annexAgreement } from '../shared/agreement-kinds';
import { assertMayWriteWithheld } from '../shared/price-access';
import { datesRefusal } from '../shared/refusals';
import { annexChanges, annexRef } from './annex-audit';
import { type MarketingAnnexDoc } from './annex.model';
import { marketingAnnexRepository as repository } from './annex.repository';

/** Two annexes made for one contract at one moment both take the next number; one takes it again. */
const NUMBER_TRIES = 3;

class MarketingAnnexService {
  getById(id: string): Promise<MarketingAnnexDoc> {
    return repository.getById(id);
  }

  async create(
    contractId: string,
    input: CreateMarketingAnnex,
    ctx: AuthContext,
  ): Promise<MarketingAnnexDoc> {
    const contract = await marketingContractRepository.getById(contractId);
    assertActFrom('addAnnex', contract);
    assertMayWriteWithheld(ctx, null, input.notes !== null);
    const wrong = marketingAnnexDateProblem(input, contractDatesOf(contract));
    if (wrong !== null) throw datesRefusal(wrong);
    if (input.changesPrices) {
      assertOrganizationScope(
        ctx,
        'marketingPrice.edit',
        'an annex that changes prices writes them',
      );
    }

    await repository.ensureCollection();
    await marketingPriceTableRepository.ensureCollection();
    let annex: MarketingAnnexDoc | null = null;
    for (let tries = 1; annex === null; tries += 1) {
      try {
        annex = await this.write(contract, input, ctx);
      } catch (error) {
        if (!isDuplicateWrite(error) || tries === NUMBER_TRIES) throw error;
      }
    }
    await auditAgreement(annexRef(String(annex._id)), 'create', annexChanges(null, annex));
    return annex;
  }

  /** The annex and, when it changes prices, its table: the contract's latest on that day, copied. */
  private write(
    contract: MarketingContractDoc,
    { changesPrices, increaseBasisPoints, ...fields }: CreateMarketingAnnex,
    ctx: AuthContext,
  ): Promise<MarketingAnnexDoc> {
    return unitOfWork(async (session) => {
      const { annexes, tables } = await contractTables(contract, session);
      const annex = await repository.create(
        {
          ...fields,
          contractId: contract._id,
          no: Math.max(0, ...annexes.map((other) => other.no)) + 1,
          status: 'draft',
        },
        { by: ctx.userId, session },
      );
      if (changesPrices) {
        const base = latestMarketingTableOn(tables, fields.effectiveFrom);
        const copied: MarketingPrices =
          base === null
            ? { units: [], rows: [] }
            : wirePrices(await marketingPriceTableRepository.getIn(base.id, session));
        await marketingPriceTableRepository.create(
          {
            contractId: contract._id,
            annexId: annex._id,
            basedOnTableId: base === null ? null : new Types.ObjectId(base.id),
            ...storedPrices(raisedMarketingPrices(copied, increaseBasisPoints ?? 0)),
          },
          { by: ctx.userId, session },
        );
      }
      return annex;
    });
  }

  async update(
    id: string,
    input: UpdateMarketingAnnex,
    ctx: AuthContext,
  ): Promise<MarketingAnnexDoc> {
    const before = await repository.getById(id);
    assertActFrom('edit', before);
    assertCurrentVersion(before, input.version);
    assertMayWriteWithheld(ctx, before, input.notes !== undefined);
    const { version, ...fields } = input;
    const set: Partial<MarketingAnnexDoc> = Object.fromEntries(
      Object.entries(fields).filter(([, value]) => value !== undefined),
    );
    const contract = await marketingContractRepository.getById(String(before.contractId));
    const wrong = marketingAnnexDateProblem({ ...before, ...set }, contractDatesOf(contract));
    if (wrong !== null) throw datesRefusal(wrong);

    await repository.ensureCollection();
    const after = await repository.updateById(id, set, { by: ctx.userId, version });
    await auditAgreement(annexRef(id), 'update', annexChanges(before, after));
    return after;
  }

  /** Only a draft. Its files go first, while the draft that answers for them is still there. */
  async remove(id: string, version: number, ctx: AuthContext): Promise<void> {
    const draft = await repository.getById(id);
    assertActFrom('delete', draft);
    assertCurrentVersion(draft, version);
    await annexAgreement.papers.withdrawAll(ctx, draft);
    await repository.ensureCollection();
    await unitOfWork(async (session) => {
      const gone = await repository.deleteDraft(id, version, ctx.userId, session);
      if (gone === null) throw new StaleDocumentError();
      await marketingPriceTableRepository.deleteOf(
        draft.contractId,
        draft._id,
        ctx.userId,
        session,
      );
    });
    await auditAgreement(annexRef(id), 'delete', []);
  }
}

export const marketingAnnexService = new MarketingAnnexService();
