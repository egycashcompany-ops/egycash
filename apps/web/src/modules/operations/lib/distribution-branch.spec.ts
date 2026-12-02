// The crew-picking screens per branch (docs/12-planning/atm-crew-board.md §17) — their pure parts:
// what a dialog's pick becomes when «الفرع» changes, which crews a branch board answers, and which
// vans «توزيع المحصنات» lists for one branch. The owner, 2026-12-02: «يتقسموا بالفرع في نفس الشغل ده».
import { describe, expect, it } from 'vitest';
import { type OperationsCrewBoardDto } from '@ecms/contracts';
import {
  branchCrewIds,
  keepPlacementsOn,
  pickAfterBranchChange,
  vansOfBranch,
} from './distribution-branch';
import { dropRefusalToast, resolveShipmentDrop } from './distribution-drag';
import { proposeByDirection, takesShipments, type DistributionDraft } from './secured-distribution';

describe('pickAfterBranchChange — a crew picked on the branch left is cleared, and said', () => {
  it('clears a pick and says so', () => {
    expect(pickAfterBranchChange('ca-1:e-1')).toEqual({ key: '', cleared: true });
  });

  it('with nothing picked there is nothing to say', () => {
    expect(pickAfterBranchChange('')).toEqual({ key: '', cleared: false });
  });
});

const board = (vanCrews: (string | null)[], loose: string[]) =>
  ({
    rows: vanCrews.map((id, index) => ({
      vehicleId: `v-${String(index)}`,
      crew: id === null ? null : { id },
    })),
    vehiclelessRows: loose.map((id) => ({ id })),
  }) as unknown as Pick<OperationsCrewBoardDto, 'rows' | 'vehiclelessRows'>;

describe('branchCrewIds — the crew rows one branch’s board answers', () => {
  it('its van rows’ crews and its rows without a van; a roster van with no crew is none', () => {
    expect([...(branchCrewIds(board(['ca-1', null, 'ca-2'], ['cl-1'])) ?? [])].sort()).toEqual(
      ['ca-1', 'ca-2', 'cl-1'].sort(),
    );
  });

  it('none while the board is not read', () => {
    expect(branchCrewIds(undefined)).toBeNull();
  });
});

const van = (crewAssignmentId: string) => ({
  crewAssignmentId,
  captains: [{ employeeId: 'e', code: null, fullNameAr: 'قائد' }],
});
const row = (id: string, placedCrewAssignmentId: string | null) => ({ id, placedCrewAssignmentId });

describe('vansOfBranch — one branch’s vans, and another branch’s only for what is saved on it', () => {
  const vans = [van('a-1'), van('b-1'), van('b-2'), van('none')];

  it('lists the branch’s vans in the read’s order', () => {
    expect(vansOfBranch(vans, [], new Set(['a-1'])).map((v) => v.crewAssignmentId)).toEqual([
      'a-1',
    ]);
  });

  it('keeps another branch’s van (or one filed under none) that carries a saved shipment, marked', () => {
    const listed = vansOfBranch(vans, [row('s-1', 'b-2'), row('s-2', null)], new Set(['a-1']));
    expect(listed.map((v) => [v.crewAssignmentId, v.otherBranch === true])).toEqual([
      ['a-1', false],
      ['b-2', true],
    ]);
  });

  it('a reader the screen does not split for (no crew grant, G-25) sees every van, none marked', () => {
    expect(vansOfBranch(vans, [row('s-1', 'b-2')], null)).toEqual(vans);
  });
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

  it('words its refusal as another branch’s', () => {
    expect(dropRefusalToast('otherBranch', 'السيارة 7', (key) => key).description).toBe(
      'operations.distribution.otherBranchDrop',
    );
  });
});
