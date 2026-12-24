import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../infrastructure/logging/logger', () => ({ logger: { error: vi.fn() } }));

import { logger } from '../../infrastructure/logging/logger';
import {
  clearClientSources,
  clientSourceBranches,
  clientSourceRows,
  registerClientSource,
  type ClientSourceRow,
} from './index';

const row: ClientSourceRow = {
  id: '1',
  name: { ar: 'بنك تجريبي', en: 'Sample bank' },
  kind: 'bank',
  isActive: true,
};

afterEach(() => {
  clearClientSources();
  vi.clearAllMocks();
});

describe('the client sources', () => {
  it('answers a list’s rows and the branches of one', async () => {
    const branchesOf = vi.fn().mockResolvedValue([]);
    registerClientSource({ key: 'operationsBank', rows: async () => [row], branchesOf });
    expect(await clientSourceRows('operationsBank')).toEqual([row]);
    expect(await clientSourceBranches('operationsBank', '1')).toEqual([]);
    expect(branchesOf).toHaveBeenCalledWith('1');
  });

  it('answers null, and says so in the log, for a list that failed or is not there', async () => {
    registerClientSource({ key: 'atmBank', rows: async () => Promise.reject(new Error('down')) });
    expect(await clientSourceRows('atmBank')).toBeNull();
    expect(await clientSourceRows('goldCompany')).toBeNull();
    expect(await clientSourceBranches('atmBank', '1')).toBeNull();
    expect(logger.error).toHaveBeenCalledTimes(3);
  });

  it('refuses one list registered twice', () => {
    registerClientSource({ key: 'atmBank', rows: async () => [] });
    expect(() => {
      registerClientSource({ key: 'atmBank', rows: async () => [] });
    }).toThrow('atmBank');
  });
});
