// The ADR-042 backfill's plan — the one thing about this migration that can be tested without a
// database, and the one thing that must be right before anybody types `--write` against the
// company's real data.
//
// Three promises the ADR makes in writing, pinned here:
//   · RE-RUNNABLE — a second run writes nothing it already wrote, and never overwrites a
//     correction somebody made in the new register;
//   · HR's third `type` value has no half in «رخص السلاح» and is REPORTED, never guessed;
//   · EVERY expiry is copied, both halves' — the rule that would have dropped 123 real dates off
//     the personal licences is pinned here so it cannot come back.
import { describe, expect, it } from 'vitest';
import { heldKey, planWeaponLicenceBackfill, type HrWeaponLicenceRow } from './plan';

const E1 = '65b000000000000000000001';
const E2 = '65b000000000000000000002';

const row = (overrides: Partial<HrWeaponLicenceRow> = {}): HrWeaponLicenceRow => ({
  employeeId: E1,
  code: '0100026',
  branchId: '65b0000000000000000000b1',
  type: 'company',
  expiry: new Date('2027-06-30T00:00:00.000Z'),
  ...overrides,
});

describe('planWeaponLicenceBackfill', () => {
  it('copies a company licence with its expiry', () => {
    const plan = planWeaponLicenceBackfill([row()], new Set());
    expect(plan.create).toEqual([
      {
        employeeId: E1,
        employeeCode: '0100026',
        branchId: '65b0000000000000000000b1',
        ownership: 'company',
        expiresAt: new Date('2027-06-30T00:00:00.000Z'),
      },
    ]);
    expect(plan.alreadyHeld).toEqual([]);
    expect(plan.unmapped).toEqual([]);
  });

  it('copies a personal licence WITH its expiry', () => {
    // The regression this spec exists for: 123 of the 192 personal licences in the live employee
    // records carry an expiry, and an earlier draft dropped every one of them.
    const plan = planWeaponLicenceBackfill([row({ type: 'personal' })], new Set());
    expect(plan.create[0]?.ownership).toBe('personal');
    expect(plan.create[0]?.expiresAt).toEqual(new Date('2027-06-30T00:00:00.000Z'));
  });

  it('carries a holder with no date on file through as null', () => {
    const plan = planWeaponLicenceBackfill([row({ type: 'personal', expiry: null })], new Set());
    expect(plan.create[0]?.expiresAt).toBeNull();
  });

  it('skips a holder the register already has that ownership for — the second run', () => {
    const held = new Set([heldKey(E1, 'company')]);
    const plan = planWeaponLicenceBackfill([row()], held);
    expect(plan.create).toEqual([]);
    expect(plan.alreadyHeld).toEqual([{ employeeCode: '0100026', ownership: 'company' }]);
  });

  it('is keyed on (employee, ownership), so the OTHER half is still copied', () => {
    // Somebody whose company licence was copied last run and who has since been given a personal
    // one in HR: the personal one is new, the company one is not.
    const held = new Set([heldKey(E1, 'company')]);
    const plan = planWeaponLicenceBackfill([row(), row({ type: 'personal', expiry: null })], held);
    expect(plan.create.map((r) => r.ownership)).toEqual(['personal']);
    expect(plan.alreadyHeld).toHaveLength(1);
  });

  it('reports HR’s «motorcycle» instead of guessing a half for it', () => {
    const plan = planWeaponLicenceBackfill([row({ type: 'motorcycle' })], new Set());
    // Not filed as company (which would claim the company is answerable for a weapon it is not),
    // not filed as personal (which would hide it), not dropped silently.
    expect(plan.create).toEqual([]);
    expect(plan.unmapped).toEqual([{ employeeCode: '0100026', type: 'motorcycle' }]);
  });

  it('copies what it understands even when some rows cannot be mapped', () => {
    const plan = planWeaponLicenceBackfill(
      [row(), row({ employeeId: E2, code: '0100027', type: 'motorcycle' })],
      new Set(),
    );
    expect(plan.create).toHaveLength(1);
    expect(plan.unmapped).toHaveLength(1);
  });

  it('never plans the same (employee, ownership) twice in one run', () => {
    const plan = planWeaponLicenceBackfill([row(), row()], new Set());
    expect(plan.create).toHaveLength(1);
    expect(plan.alreadyHeld).toHaveLength(1);
  });

  it('carries a branchless holder through as null rather than dropping them', () => {
    const plan = planWeaponLicenceBackfill([row({ branchId: null })], new Set());
    expect(plan.create[0]?.branchId).toBeNull();
  });
});
