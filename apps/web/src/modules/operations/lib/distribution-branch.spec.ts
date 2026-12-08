// The crew-picking screens per branch (docs/12-planning/atm-crew-board.md §17) — their pure parts:
// what a dialog's pick becomes when «الفرع» changes, what «توزيع المحصنات» takes back on a branch
// change, and how another branch's van (the server marks it, CP-5) takes shipments. The owner,
// 2026-12-02: «يتقسموا بالفرع في نفس الشغل ده».
import { describe, expect, it } from 'vitest';
import { keepPlacementsOn, pickAfterBranchChange } from './distribution-branch';
import { dropRefusalToast, resolveShipmentDrop } from './distribution-drag';
import {
  proposeByDirection,
  switchableCaptains,
  takesShipments,
  type DistributionDraft,
} from './secured-distribution';

describe('pickAfterBranchChange — a crew picked on the branch left is cleared, and said', () => {
  it('clears a pick and says so', () => {
    expect(pickAfterBranchChange('ca-1:e-1')).toEqual({ key: '', cleared: true });
  });

  it('with nothing picked there is nothing to say', () => {
    expect(pickAfterBranchChange('')).toEqual({ key: '', cleared: false });
  });

  // Code review of §17 — «تعيين طاقم التسليم» judges by what its boxes SHOWED, and goes back to the
  // crew the row rides (shown only where the new branch's board holds it, CP-5).
  it('the row’s own crew of another branch, the boxes on «اختر»: nothing said, the lists back on it', () => {
    expect(pickAfterBranchChange('', 'ca-1:e-1')).toEqual({ key: 'ca-1:e-1', cleared: false });
  });

  it('a crew the boxes showed on the branch left is said cleared; the lists go back to the row’s', () => {
    expect(pickAfterBranchChange('ca-1:e-1', 'ca-1:e-1')).toEqual({
      key: 'ca-1:e-1',
      cleared: true,
    });
    expect(pickAfterBranchChange('ca-2:e-2', 'ca-1:e-1')).toEqual({
      key: 'ca-1:e-1',
      cleared: true,
    });
  });
});

const van = (crewAssignmentId: string) => ({
  crewAssignmentId,
  captains: [{ employeeId: 'e', code: null, fullNameAr: 'قائد' }],
});

describe('keepPlacementsOn — a branch change takes back the moves onto the vans no longer listed', () => {
  const draft: DistributionDraft = new Map([
    ['s-1', { crewAssignmentId: 'a-1', captainEmployeeId: 'e', version: null, proposed: false }],
    ['s-2', { crewAssignmentId: 'b-1', captainEmployeeId: 'e', version: null, proposed: true }],
    ['s-3', { crewAssignmentId: null, captainEmployeeId: null, version: 0, proposed: false }],
  ]);

  it('drops a placement onto a van not listed; keeps the others and every move off a van', () => {
    const kept = keepPlacementsOn(draft, new Set(['b-1', 'b-2']));
    expect([...kept.keys()]).toEqual(['s-2', 's-3']);
  });

  it('answers the same draft when nothing is dropped', () => {
    expect(keepPlacementsOn(draft, new Set(['a-1', 'b-1']))).toBe(draft);
  });
});

describe('a van of another branch takes back only what is saved on it, as a kept row does', () => {
  const other = { ...van('b-2'), securedType: true, otherBranch: true };

  it('takes no new shipment — a drop is refused in its own words — but takes its own back', () => {
    expect(takesShipments(other)).toBe(false);
    expect(takesShipments(other, 'b-2')).toBe(true);
    expect(
      resolveShipmentDrop('a-1', { kind: 'van', crewAssignmentId: 'b-2' }, () => other),
    ).toEqual({ kind: 'refuse', crewAssignmentId: 'b-2', reason: 'otherBranch' });
    expect(
      resolveShipmentDrop(
        null,
        { kind: 'van', crewAssignmentId: 'b-2' },
        () => other,
        false,
        'b-2',
      ),
    ).toEqual({ kind: 'place', crewAssignmentId: 'b-2' });
  });

  it('is never proposed onto by direction', () => {
    const proposed = proposeByDirection(
      [
        {
          id: 's-9',
          status: 'inVault',
          overdue: false,
          delivery: null,
          deliveryLegVersion: null,
          placedCrewAssignmentId: null,
          directionCrewAssignmentIds: ['b-2'],
        },
      ],
      [other],
      new Map(),
    );
    expect(proposed.size).toBe(0);
  });

  // Code review of §17: a captain switch is a new placement, which the save refuses on another
  // branch's van — «نقل إلى…» offers none there; the branch's own two-captain van keeps both.
  it('offers no captain switch on it; a two-captain van of the branch offers both', () => {
    const captains = [
      { employeeId: 'e-1', code: null, fullNameAr: 'قائد أول' },
      { employeeId: 'e-2', code: null, fullNameAr: 'قائد ثان' },
    ];
    expect(switchableCaptains({ ...other, captains })).toEqual([]);
    expect(switchableCaptains({ ...other, captains, otherBranch: undefined })).toEqual(captains);
    expect(switchableCaptains({ captains: captains.slice(0, 1) })).toEqual([]);
  });

  it('words its refusal as another branch’s', () => {
    expect(dropRefusalToast('otherBranch', 'السيارة 7', (key) => key).description).toBe(
      'operations.distribution.otherBranchDrop',
    );
  });
});
