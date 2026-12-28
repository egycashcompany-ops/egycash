// The company's currencies as the module that keeps them answers — the seam Marketing's prices read
// Operations' list through (docs/12-planning/marketing-module-design.md §5.2), after `platform/clients`.
//
// Read only, and null when the list did not answer, never empty: a price is not written against a
// list nobody could read.
import { logger } from '../../infrastructure/logging/logger';

export interface CompanyCurrency {
  id: string;
  code: string;
  name: string;
  isActive: boolean;
  /** The Egyptian pound, told by its code, its name and its old spellings together. */
  isPound: boolean;
}

/** Every live currency, the retired ones too, in the list's own order. */
type ReadCurrencies = () => Promise<CompanyCurrency[]>;

let source: ReadCurrencies | null = null;

/** Called once, when the owning module's manifest loads. */
export const registerCurrencySource = (read: ReadCurrencies): void => {
  if (source !== null) throw new Error('the currency source is registered twice');
  source = read;
};

/** The company's currencies, or null when the list is not there or did not answer. */
export const companyCurrencies = async (): Promise<CompanyCurrency[] | null> => {
  if (source === null) {
    logger.error('currencies: the list is not registered');
    return null;
  }
  try {
    return await source();
  } catch (err) {
    logger.error({ err }, 'currencies: the list did not answer');
    return null;
  }
};

/** For specs: forget the list. */
export const clearCurrencySource = (): void => {
  source = null;
};
