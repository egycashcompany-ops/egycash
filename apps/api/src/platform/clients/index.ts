// Clients as other modules keep them — the seam Marketing's registry reads three lists through
// (ADR-048; docs/12-planning/marketing-module-design.md §5.2).
//
// A module may not read another module's collections (CONTRIBUTING §5), so the module that OWNS a
// list answers for it here, read only; the reader never learns where a row is stored. A list that
// fails is `null`, never empty: «لا يوجد» and «تعذر السؤال» are different news to whoever is about to
// remove a link.
import { type ClientKind, type ClientSourceKey, type LocalizedString } from '@ecms/contracts';
import { logger } from '../../infrastructure/logging/logger';

export interface ClientSourceRow {
  id: string;
  name: LocalizedString;
  kind: ClientKind;
  isActive: boolean;
}

export interface ClientSourceBranch {
  id: string;
  name: string;
  code: string;
  /** The area its module wrote on the branch, for accounts first; a hint and never a price. */
  areaText: string | null;
  isActive: boolean;
}

export interface ClientSource {
  key: ClientSourceKey;
  /** Every live row, the retired ones too. */
  rows: () => Promise<ClientSourceRow[]>;
  /** The branches of one of its rows, for a list that keeps them. */
  branchesOf?: (rowId: string) => Promise<ClientSourceBranch[]>;
}

const sources = new Map<ClientSourceKey, ClientSource>();

/** Called once per list, when the owning module's manifest loads. */
export const registerClientSource = (source: ClientSource): void => {
  if (sources.has(source.key)) throw new Error(`client source registered twice: ${source.key}`);
  sources.set(source.key, source);
};

const ask = async <T>(key: ClientSourceKey, read: (() => Promise<T>) | undefined) => {
  if (read === undefined) {
    logger.error({ source: key }, 'client sources: the list is not registered');
    return null;
  }
  try {
    return await read();
  } catch (err) {
    logger.error({ err, source: key }, 'client sources: the list did not answer');
    return null;
  }
};

/** A list's rows, or null when it did not answer. */
export const clientSourceRows = (key: ClientSourceKey): Promise<ClientSourceRow[] | null> =>
  ask(key, sources.get(key)?.rows);

/** The branches of one of a list's rows, or null when the list did not answer or keeps none. */
export const clientSourceBranches = (
  key: ClientSourceKey,
  rowId: string,
): Promise<ClientSourceBranch[] | null> => {
  const read = sources.get(key)?.branchesOf;
  return ask(key, read === undefined ? undefined : () => read(rowId));
};

/** For specs: forget every list. */
export const clearClientSources = (): void => {
  sources.clear();
};
