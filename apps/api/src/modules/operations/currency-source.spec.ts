import { Types } from 'mongoose';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearCurrencySource, companyCurrencies } from '../../platform/currencies';
import { operationsCurrencyRepository } from './currencies/currency.repository';
import { registerOperationsCurrencySource } from './currency-source';

const row = (code: string, name: string, over: object = {}) => ({
  _id: new Types.ObjectId(),
  code,
  name,
  legacyAliases: [],
  sortOrder: null,
  isActive: true,
  ...over,
});
type Rows = Awaited<ReturnType<typeof operationsCurrencyRepository.listAll>>;
const listed = (...rows: object[]) =>
  vi.spyOn(operationsCurrencyRepository, 'listAll').mockResolvedValue(rows as Rows);

beforeEach(() => {
  clearCurrencySource();
  registerOperationsCurrencySource();
});
afterEach(() => {
  clearCurrencySource();
  vi.restoreAllMocks();
});

describe('Operations’ currencies, as Marketing’s prices read them', () => {
  it('tell the pound by an old spelling, whatever its code, and a retired row as retired', async () => {
    listed(
      row('3', 'دولار'),
      row('1', 'عملة محلية', { legacyAliases: ['جنيه مصري'], sortOrder: 0 }),
      row('7', 'ريال', { isActive: false }),
    );
    const currencies = await companyCurrencies();
    expect(currencies?.map(({ code, isPound, isActive }) => [code, isPound, isActive])).toEqual(
      expect.arrayContaining([
        ['1', true, true],
        ['3', false, true],
        ['7', false, false],
      ]),
    );
    // In the catalog's own order: what somebody arranged comes first.
    expect(currencies?.[0]?.code).toBe('1');
  });

  it('are unknown, and not none, when the list does not answer', async () => {
    vi.spyOn(operationsCurrencyRepository, 'listAll').mockRejectedValue(new Error('down'));
    expect(await companyCurrencies()).toBeNull();
  });
});
