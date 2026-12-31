// «لوحة تشغيلة الصراف الآلي» — the list a slot opens (docs/12-planning/atm-crew-board.md §10.10,
// §12.7, §21 RT-12): its sections, the leader's list offering the leaders, then the specialists, then
// the reserves last in each part; a specialist's list never a leader nor a reserve. The list reads
// each person's ATM role through the page's `roleOf`. Invented ids and names only.
import { describe, expect, it } from 'vitest';
import { type AtmCrewPersonDto, type AtmCrewRole } from '@ecms/contracts';
import { atmCrewMember, vehiclelessAtmRow, type AtmPlanRow } from './atm-crew-plan';
import { atmSlotPickList, atmSlotRoles } from './atm-crew-picker';

/** Each person's ATM role, as the page's `roleOf` reads it. */
const ROLES = new Map<string, AtmCrewRole>();
const roleOf = (employeeId: string): AtmCrewRole => ROLES.get(employeeId) ?? 'specialist';

const person = (
  id: string,
  role: AtmCrewPersonDto['role'],
  over: Partial<AtmCrewPersonDto> = {},
) => {
  ROLES.set(id, role);
  return atmCrewMember({
    employeeId: id,
    code: id.slice(-4),
    fullNameAr: `موظف تجريبي ${id.slice(-2)}`,
    nickname: null,
    status: 'active',
    jobTitle: null,
    phone: null,
    branchId: null,
    role,
    roleRecorded: true,
    inCrew: true,
    availability: null,
    ...over,
  });
};

const L1 = 'e7000000000000000000a001';
const L2 = 'e7000000000000000000a002';
const S1 = 'e7000000000000000000a011';
const S2 = 'e7000000000000000000a012';
const S3 = 'e7000000000000000000a013';
const members = [
  person(L1, 'leader'),
  person(L2, 'leader'),
  person(S1, 'specialist'),
  person(S2, 'specialist'),
  person(S3, 'specialist', { availability: 'onLeave' }),
];

const row = (key: string, over: Partial<AtmPlanRow> = {}): AtmPlanRow => ({
  ...vehiclelessAtmRow(0),
  key,
  vehicleId: `v7000000000000000000${key.slice(-4)}`,
  vehicleCode: key,
  onRoster: true,
  isAtmVan: true,
  ...over,
});
const morning = row('a001');
const busy = row('a002', { slots: { captain: [L2], specialist1: [], specialist2: [] } });
const evening = row('a003', {
  shift: 'evening',
  slots: { captain: [], specialist1: [S1], specialist2: [] },
});
const rows = [morning, busy, evening];

describe('atmSlotRoles', () => {
  it('the leader’s slot offers leaders, then specialists; a specialist’s slot specialists', () => {
    expect(atmSlotRoles('captain')).toEqual(['captain', 'specialist']);
    expect(atmSlotRoles('specialist1')).toEqual(['specialist']);
    expect(atmSlotRoles('specialist2')).toEqual(['specialist']);
  });
});

describe('atmSlotPickList', () => {
  it('the leader’s list: free leaders, then free specialists; seated; away last', () => {
    const { options, free } = atmSlotPickList(
      members,
      rows,
      { key: morning.key, slot: 'captain' },
      '',
      roleOf,
    );
    expect(options.map((one) => [one.member.employeeId, one.section])).toEqual([
      [L1, 'free'],
      // S1 sits on an evening row: no clash with a morning row — free here.
      [S1, 'free'],
      [S2, 'free'],
      // L2 sits on another morning row: picking him moves him.
      [L2, 'seated'],
      [S3, 'away'],
    ]);
    expect(options.find((one) => one.member.employeeId === L2)?.seat).toEqual({
      key: busy.key,
      slot: 'captain',
    });
    expect(options.find((one) => one.member.employeeId === S3)?.pickable).toBe(false);
    // «متاح N» — in no row and not away.
    expect(free).toBe(2);
  });

  // §20 — nobody whose role is not recorded on «القادة والأخصائيون» is offered, in any slot's list.
  it('offers nobody whose role is not recorded, nor counts him free', () => {
    const unrecorded = person('e7000000000000000000a021', 'specialist', { roleRecorded: false });
    for (const slot of ['captain', 'specialist1', 'specialist2'] as const) {
      const before = atmSlotPickList(members, rows, { key: morning.key, slot }, '', roleOf);
      const list = atmSlotPickList(
        [...members, unrecorded],
        rows,
        { key: morning.key, slot },
        '',
        roleOf,
      );
      expect(
        list.options.map((one) => one.member.employeeId),
        slot,
      ).not.toContain(unrecorded.employeeId);
      expect(list.free, slot).toBe(before.free);
    }
  });

  it('a specialist’s list never offers a leader', () => {
    const { options } = atmSlotPickList(
      members,
      rows,
      { key: morning.key, slot: 'specialist1' },
      '',
      roleOf,
    );
    expect(options.map((one) => one.member.employeeId)).toEqual([S1, S2, S3]);
  });

  it('on an evening row a person seated in the evening is the seated one', () => {
    const { options } = atmSlotPickList(
      members,
      rows,
      { key: evening.key, slot: 'specialist2' },
      '',
      roleOf,
    );
    expect(options.map((one) => [one.member.employeeId, one.section])).toEqual([
      [S2, 'free'],
      [S1, 'seated'],
      [S3, 'away'],
    ]);
  });

  it('never offers whoever sits in this very slot, and narrows by the search', () => {
    const { options } = atmSlotPickList(
      members,
      rows,
      { key: busy.key, slot: 'captain' },
      '',
      roleOf,
    );
    expect(options.map((one) => one.member.employeeId)).not.toContain(L2);
    const searched = atmSlotPickList(
      members,
      rows,
      { key: morning.key, slot: 'captain' },
      'a012',
      roleOf,
    );
    expect(searched.options.map((one) => one.member.employeeId)).toEqual([S2]);
  });
});

// §21 (RT-12) — «فى الاخر خالص»: in «القائد»'s list the reserves come after the leaders and the
// specialists, in each part; a specialist's list does not list them (B2 extended, «خانة القائد بس»).
describe('atmSlotPickList — the reserves (§21)', () => {
  const R1 = 'e7000000000000000000a031';
  const R2 = 'e7000000000000000000a032';
  const withReserves = [
    person(R1, 'reserve'),
    ...members,
    person(R2, 'reserve', { availability: 'absent' }),
  ];

  it('«القائد»: leaders, specialists, then reserves — free, seated, away', () => {
    const { options, free } = atmSlotPickList(
      withReserves,
      rows,
      { key: morning.key, slot: 'captain' },
      '',
      roleOf,
    );
    expect(options.map((one) => [one.member.employeeId, one.section])).toEqual([
      [L1, 'free'],
      [S1, 'free'],
      [S2, 'free'],
      [R1, 'free'],
      [L2, 'seated'],
      [S3, 'away'],
      [R2, 'away'],
    ]);
    expect(options.find((one) => one.member.employeeId === R1)?.pickable).toBe(true);
    expect(free).toBe(3);
  });

  it('a specialist’s slot lists no reserve', () => {
    for (const slot of ['specialist1', 'specialist2'] as const) {
      const { options } = atmSlotPickList(
        withReserves,
        rows,
        { key: morning.key, slot },
        '',
        roleOf,
      );
      expect(
        options.map((one) => one.member.employeeId),
        slot,
      ).toEqual([S1, S2, S3]);
    }
  });
});
