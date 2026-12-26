// A contract with its annexes and which of them has a price table, read together: which table counts on
// a day, and what a new one is copied from (design §5.7).
import { type ClientSession, type Types } from 'mongoose';
import {
  latestMarketingTableOn,
  type MarketingAgreementStatus,
  type MarketingDatedTable,
} from '@ecms/contracts';
import { NotFoundError } from '../../../shared/errors';
import { type MarketingAnnexDoc } from '../annexes/annex.model';
import { marketingAnnexRepository } from '../annexes/annex.repository';
import { type MarketingContractDoc } from '../contracts/contract.model';
import { marketingContractRepository } from '../contracts/contract.repository';
import { marketingPriceTableRepository, type PriceTableRef } from './price-table.repository';

/** A table as its document dates it. */
export interface DatedTable extends MarketingDatedTable {
  id: string;
  annexId: string | null;
  annexNo: number | null;
  status: MarketingAgreementStatus;
  basedOnTableId: string | null;
}

export interface ContractTables {
  contract: MarketingContractDoc;
  /** By their number. */
  annexes: MarketingAnnexDoc[];
  /** By date, and of two of one date by the order they became active in. */
  tables: DatedTable[];
}

const datedTables = (
  contract: MarketingContractDoc,
  annexes: readonly MarketingAnnexDoc[],
  refs: readonly PriceTableRef[],
): DatedTable[] => {
  const annexById = new Map(annexes.map((annex) => [String(annex._id), annex]));
  return refs
    .flatMap((ref): DatedTable[] => {
      const annexId = ref.annexId === null ? null : String(ref.annexId);
      const annex = annexId === null ? null : annexById.get(annexId);
      if (annex === undefined) return []; // its annex was deleted between the two reads
      const document = annex ?? contract;
      return [
        {
          id: String(ref._id),
          annexId,
          annexNo: annex?.no ?? null,
          status: document.status,
          basedOnTableId: ref.basedOnTableId === null ? null : String(ref.basedOnTableId),
          effectiveFrom: annex?.effectiveFrom ?? contract.startsOn,
          activationNo: document.activationNo,
        },
      ];
    })
    .sort(
      (left, right) =>
        left.effectiveFrom.localeCompare(right.effectiveFrom) ||
        // A draft's comes after what is active on its date.
        (left.activationNo ?? Infinity) - (right.activationNo ?? Infinity) ||
        0,
    );
};

/** The contract read already, or its id; inside a transaction when a session is given. */
export const contractTables = async (
  from: MarketingContractDoc | string,
  session?: ClientSession,
): Promise<ContractTables> => {
  const contract =
    typeof from === 'string'
      ? session === undefined
        ? await marketingContractRepository.getById(from)
        : await marketingContractRepository.getIn(from, session)
      : from;
  if (contract === null) throw new NotFoundError();
  // One after the other: a transaction takes one operation at a time.
  const annexes = await marketingAnnexRepository.ofContract(contract._id, session);
  const refs = await marketingPriceTableRepository.refsOf(contract._id, session);
  return { contract, annexes, tables: datedTables(contract, annexes, refs) };
};

export const tableOf = (
  { tables }: ContractTables,
  annexId: Types.ObjectId | null,
): DatedTable | null => {
  const wanted = annexId === null ? null : String(annexId);
  return tables.find((table) => table.annexId === wanted) ?? null;
};

/** Was it copied from a table that is no longer the latest on its date? A contract's own never was. */
export const isOutdated = ({ tables }: ContractTables, table: DatedTable): boolean =>
  table.annexId !== null &&
  // Asked of a table that is not active yet: an active one is itself the latest.
  table.activationNo === null &&
  latestMarketingTableOn(tables, table.effectiveFrom)?.id !== table.basedOnTableId;

/** The first active table dated after this one, where what this one changes comes to an end. */
export const laterTableThan = (
  { tables }: ContractTables,
  table: DatedTable,
): DatedTable | null => {
  const next = tables.find(
    (other) => other.activationNo !== null && other.effectiveFrom > table.effectiveFrom,
  );
  return next === undefined ? null : latestMarketingTableOn(tables, next.effectiveFrom);
};
