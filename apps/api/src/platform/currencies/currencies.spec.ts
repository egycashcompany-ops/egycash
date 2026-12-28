import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../infrastructure/logging/logger', () => ({ logger: { error: vi.fn() } }));

import { logger } from '../../infrastructure/logging/logger';
import {
  clearCurrencySource,
  companyCurrencies,
  registerCurrencySource,
  type CompanyCurrency,
} from './index';

const pound: CompanyCurrency = {
  id: '1',
  code: '1',
  name: 'مصري',
  isActive: true,
  isPound: true,
};

afterEach(() => {
  clearCurrencySource();
  vi.clearAllMocks();
});

describe('the company’s currencies', () => {
  it('are the list’s own answer', async () => {
    registerCurrencySource(async () => [pound]);
    expect(await companyCurrencies()).toEqual([pound]);
  });

  it('are null, and the log says so, when the list failed or is not there', async () => {
    expect(await companyCurrencies()).toBeNull();
    registerCurrencySource(async () => Promise.reject(new Error('down')));
    expect(await companyCurrencies()).toBeNull();
    expect(logger.error).toHaveBeenCalledTimes(2);
  });

  it('come from one list', () => {
    registerCurrencySource(async () => []);
    expect(() => {
      registerCurrencySource(async () => []);
    }).toThrow('twice');
  });
});
