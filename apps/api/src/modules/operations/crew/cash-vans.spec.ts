// `cashVanRule` / `isCashVan` / `isAtmVan` — which van the cash-transfer crew screens count as cash,
// and which as ATM (docs/12-planning/atm-crew-board.md §5.2, App. B.3; since S8, §16):
//   · D3 — the cash ids are Operations' own setting when it names anything, else Fleet's own
//     classification of «التشغيل»; a van with no «التشغيل» is never cash;
//   · S8 — «ميبقاش ف اوبشن ان نقل اموال تظهرلها اى حاجة منatm والعكس»: a van whose «التشغيل» Fleet
//     classifies as ATM is an ATM van, and never cash — EVEN IF the setting names that operation.
//     The cash rule is (the setting's ids, else Fleet's cash ids) MINUS Fleet's ATM ids.
//
// Both seams are mocked: the settings read (`settingsService.resolve`) and Fleet's export through
// Operations' boundary (`fleetOperationIdsOfKind`). The ids are invented.
import { OperationsSettingKeys } from '@ecms/contracts';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const SET_OP = '64e000000000000000000001';
const FLEET_OP = '64e000000000000000000002';
const FLEET_OP_2 = '64e000000000000000000003';
const ATM_OP = '64e000000000000000000004';

const seams = vi.hoisted(() => ({
  configured: [] as string[],
  fleet: { cash: [] as string[], atm: [] as string[] },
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
  fleetOperationIdsOfKind: vi.fn(async (kind: 'cash' | 'atm') => {
    seams.kinds.push(kind);
    return seams.fleet[kind];
  }),
}));

const { cashVanRule, isAtmVan, isCashVan } = await import('./cash-vans');

beforeEach(() => {
  seams.configured = [];
  seams.fleet = { cash: [], atm: [] };
  seams.resolved = [];
  seams.kinds = [];
});

describe('cashVanRule — the setting, else Fleet (D3), minus Fleet’s ATM (S8)', () => {
  it('takes the setting when it names anything, and asks Fleet only for its ATM ids', async () => {
    seams.configured = [SET_OP];
    seams.fleet = { cash: [FLEET_OP], atm: [ATM_OP] };
    const rule = await cashVanRule();
    expect([...rule.cash]).toEqual([SET_OP]);
    expect([...rule.atm]).toEqual([ATM_OP]);
    expect(seams.kinds).toEqual(['atm']);
    expect(seams.resolved).toEqual([
      {
        key: OperationsSettingKeys.CashTransferOperationIds,
        subject: { userId: null, branchId: null },
      },
    ]);
  });

  it('falls back to the «التشغيل» items Fleet counts as cash when the setting is empty', async () => {
    seams.fleet = { cash: [FLEET_OP, FLEET_OP_2], atm: [ATM_OP] };
    const rule = await cashVanRule();
    expect(new Set(rule.cash)).toEqual(new Set([FLEET_OP, FLEET_OP_2]));
    expect(new Set(seams.kinds)).toEqual(new Set(['cash', 'atm']));
  });

  it('an ATM operation the setting names is ATM, never cash', async () => {
    seams.configured = [SET_OP, ATM_OP];
    seams.fleet = { cash: [FLEET_OP], atm: [ATM_OP] };
    const rule = await cashVanRule();
    expect([...rule.cash]).toEqual([SET_OP]);
    expect(isCashVan(rule.cash, ATM_OP)).toBe(false);
    expect(isAtmVan(rule.atm, ATM_OP)).toBe(true);
  });

  it('answers none when neither names anything', async () => {
    const rule = await cashVanRule();
    expect(rule.cash.size).toBe(0);
    expect(rule.atm.size).toBe(0);
  });
});

describe('isCashVan / isAtmVan', () => {
  const ids = new Set([SET_OP]);
  it('is cash when its «التشغيل» is one of the ids', () => {
    expect(isCashVan(ids, SET_OP)).toBe(true);
    expect(isCashVan(ids, FLEET_OP)).toBe(false);
  });

  it('is never cash, nor ATM, with no «التشغيل» (G-1)', () => {
    expect(isCashVan(ids, null)).toBe(false);
    expect(isCashVan(new Set<string>(), null)).toBe(false);
    expect(isAtmVan(new Set([ATM_OP]), null)).toBe(false);
  });

  it('is ATM when its «التشغيل» is one of Fleet’s ATM ids', () => {
    expect(isAtmVan(new Set([ATM_OP]), ATM_OP)).toBe(true);
    expect(isAtmVan(new Set([ATM_OP]), SET_OP)).toBe(false);
  });
});
