// `cashOperationIds` / `isCashVan` — D3, which van the CIT board counts as cash
// (docs/12-planning/atm-crew-board.md §5.2, App. B.3): Operations' own setting when it names
// anything, else Fleet's own classification of «التشغيل»; a van with no «التشغيل» is never cash.
//
// Both seams are mocked: the settings read (`settingsService.resolve`) and Fleet's export through
// Operations' boundary (`fleetOperationIdsOfKind`). The ids are invented.
import { OperationsSettingKeys } from '@ecms/contracts';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const SET_OP = '64e000000000000000000001';
const FLEET_OP = '64e000000000000000000002';
const FLEET_OP_2 = '64e000000000000000000003';

const seams = vi.hoisted(() => ({
  configured: [] as string[],
  fleet: [] as string[],
  resolved: [] as { key: string; subject: unknown }[],
  kinds: [] as string[],
}));
vi.mock('../../../platform/settings', () => ({
  settingsService: {
    resolve: vi.fn(async (key: string, subject: unknown) => {
      seams.resolved.push({ key, subject });
      return seams.configured;
    }),
  },
}));
vi.mock('../fleet-boundary', () => ({
  fleetOperationIdsOfKind: vi.fn(async (kind: string) => {
    seams.kinds.push(kind);
    return seams.fleet;
  }),
}));

const { cashOperationIds, isCashVan } = await import('./cash-vans');

beforeEach(() => {
  seams.configured = [];
  seams.fleet = [];
  seams.resolved = [];
  seams.kinds = [];
});

describe('cashOperationIds — the setting, else Fleet (D3)', () => {
  it('takes the setting when it names anything, and asks Fleet nothing', async () => {
    seams.configured = [SET_OP];
    seams.fleet = [FLEET_OP];
    expect([...(await cashOperationIds())]).toEqual([SET_OP]);
    expect(seams.kinds).toEqual([]);
    expect(seams.resolved).toEqual([
      {
        key: OperationsSettingKeys.CashTransferOperationIds,
        subject: { userId: null, branchId: null },
      },
    ]);
  });

  it('falls back to the «التشغيل» items Fleet counts as cash when the setting is empty', async () => {
    seams.fleet = [FLEET_OP, FLEET_OP_2];
    expect(new Set(await cashOperationIds())).toEqual(new Set([FLEET_OP, FLEET_OP_2]));
    expect(seams.kinds).toEqual(['cash']);
  });

  it('answers none when neither names anything', async () => {
    expect((await cashOperationIds()).size).toBe(0);
  });
});

describe('isCashVan', () => {
  const ids = new Set([SET_OP]);
  it('is cash when its «التشغيل» is one of the ids', () => {
    expect(isCashVan(ids, SET_OP)).toBe(true);
    expect(isCashVan(ids, FLEET_OP)).toBe(false);
  });

  it('is never cash with no «التشغيل» (G-1)', () => {
    expect(isCashVan(ids, null)).toBe(false);
    expect(isCashVan(new Set<string>(), null)).toBe(false);
  });
});
