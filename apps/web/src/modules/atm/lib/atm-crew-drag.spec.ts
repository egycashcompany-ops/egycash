// «لوحة تشغيلة الصراف الآلي» — where a drop lands (docs/12-planning/atm-crew-board.md §10.10, §12.7):
// B2 through `atmResolveDrop`, somebody away, and a drop on the row (DA-6). Invented ids only.
import { describe, expect, it } from 'vitest';
import { vehiclelessAtmRow, type AtmPlanRow } from './atm-crew-plan';
import { atmResolveDrop, atmRowDropSlots } from './atm-crew-drag';

const L1 = 'e8000000000000000000a001';
const L2 = 'e8000000000000000000a002';
const S1 = 'e8000000000000000000a011';
const S2 = 'e8000000000000000000a012';

const row = (key: string, over: Partial<AtmPlanRow> = {}): AtmPlanRow => ({
  ...vehiclelessAtmRow(0),
  key,
  vehicleId: `v8000000000000000000${key.slice(-4)}`,
  vehicleCode: key,
  onRoster: true,
  isAtmVan: true,
  ...over,
});

const empty = row('a001');
const led = row('a002', { slots: { captain: [L1], specialist1: [S1], specialist2: [] } });
const evening = row('a003', {
  shift: 'evening',
  slots: { captain: [], specialist1: [S2], specialist2: [] },
});
const rows = [empty, led, evening];

describe('B2 — «وممكن احط اخصائى مكان القائد لكن العكس لا»', () => {
  it.each([
    ['leader', 'captain', 'place'],
    ['specialist', 'captain', 'place'],
    ['specialist', 'specialist1', 'place'],
    ['specialist', 'specialist2', 'place'],
    ['leader', 'specialist1', 'refuse'],
    ['leader', 'specialist2', 'refuse'],
    // §21 (RT-7) — «خانة القائد بس»: a reserve takes the leader's slot only.
    ['reserve', 'captain', 'place'],
    ['reserve', 'specialist1', 'refuse'],
    ['reserve', 'specialist2', 'refuse'],
  ] as const)('a %s aimed at %s → %s', (role, slot, kind) => {
    const decision = atmResolveDrop(
      rows,
      { kind: 'slot', key: empty.key, slot },
      L2,
      role,
      null,
      null,
    );
    expect(decision.kind).toBe(kind);
    if (decision.kind === 'refuse') expect(decision.reason).toBe('notSpecialist');
  });

  it('a filled slot refuses (B1) — never displaces', () => {
    expect(
      atmResolveDrop(
        rows,
        { kind: 'slot', key: led.key, slot: 'captain' },
        L2,
        'leader',
        null,
        null,
      ),
    ).toEqual({ kind: 'refuse', key: led.key, slots: ['captain'], reason: 'full' });
  });

  it('dropped where he already sits: nothing to do', () => {
    expect(
      atmResolveDrop(
        rows,
        { kind: 'slot', key: led.key, slot: 'captain' },
        L1,
        'leader',
        null,
        null,
      ),
    ).toEqual({ kind: 'stay' });
  });
});

describe('away that day (DA-17)', () => {
  it('refuses somebody absent or on leave onto another row', () => {
    expect(
      atmResolveDrop(
        rows,
        { kind: 'slot', key: empty.key, slot: 'specialist1' },
        S1,
        'specialist',
        'absent',
        null,
      ),
    ).toEqual({ kind: 'refuse', key: empty.key, slots: ['specialist1'], reason: 'absent' });
    expect(
      atmResolveDrop(rows, { kind: 'row', key: empty.key }, L2, 'leader', 'onLeave', null),
    ).toEqual({ kind: 'refuse', key: empty.key, slots: ['captain'], reason: 'onLeave' });
  });

  it('lets him move within his own row', () => {
    expect(
      atmResolveDrop(
        rows,
        { kind: 'slot', key: led.key, slot: 'specialist2' },
        S1,
        'specialist',
        'absent',
        { key: led.key, slot: 'specialist1' },
      ),
    ).toEqual({ kind: 'place', key: led.key, slot: 'specialist2' });
  });
});

describe('a drop on the row (DA-6) and on a pool', () => {
  it('routes a leader to the leader’s slot only, a specialist to «أخصائي 1», then «أخصائي 2»', () => {
    expect(atmRowDropSlots('leader')).toEqual(['captain']);
    expect(atmRowDropSlots('specialist')).toEqual(['specialist1', 'specialist2']);
    expect(atmResolveDrop(rows, { kind: 'row', key: empty.key }, L2, 'leader', null, null)).toEqual(
      {
        kind: 'place',
        key: empty.key,
        slot: 'captain',
      },
    );
    expect(
      atmResolveDrop(rows, { kind: 'row', key: led.key }, S2, 'specialist', null, null),
    ).toEqual({
      kind: 'place',
      key: led.key,
      slot: 'specialist2',
    });
  });

  it('never puts a specialist in charge unasked: a row whose specialists are full refuses him', () => {
    const full = row('a004', { slots: { captain: [], specialist1: [S1], specialist2: [S2] } });
    expect(
      atmResolveDrop(
        [full],
        { kind: 'row', key: full.key },
        'e8000000000000000000a013',
        'specialist',
        null,
        null,
      ),
    ).toEqual({
      kind: 'refuse',
      key: full.key,
      slots: ['specialist1', 'specialist2'],
      reason: 'specialistsFull',
    });
    expect(
      atmResolveDrop([led], { kind: 'row', key: led.key }, L2, 'leader', null, null),
    ).toMatchObject({ kind: 'refuse', reason: 'captainFull' });
  });

  it('somebody already on the row stays where he sits', () => {
    expect(
      atmResolveDrop(rows, { kind: 'row', key: led.key }, S1, 'specialist', null, null),
    ).toEqual({
      kind: 'stay',
    });
  });

  it('a seat dropped on a pool frees that seat; a chip from a pool stays', () => {
    expect(
      atmResolveDrop(rows, { kind: 'pool', pool: 'specialists' }, S2, 'specialist', null, {
        key: evening.key,
        slot: 'specialist1',
      }),
    ).toEqual({ kind: 'free' });
    expect(
      atmResolveDrop(rows, { kind: 'pool', pool: 'specialists' }, S2, 'specialist', null, null),
    ).toEqual({
      kind: 'stay',
    });
  });
});

// The review of §26: somebody seated and no longer of the crew — HR moved them, or «ليس ضمن التشغيلة» —
// keeps the seat and takes no other, as the save refuses them (`NOT_CREW`).
describe('somebody no longer of the crew takes no new seat', () => {
  const from = { key: led.key, slot: 'specialist1' as const };
  const drop = (target: Parameters<typeof atmResolveDrop>[1], away: 'absent' | null = null) =>
    atmResolveDrop(rows, target, S1, 'specialist', away, from, true, false);

  it('refused in any other slot and on another row, before being away is asked', () => {
    for (const slot of ['captain', 'specialist1'] as const) {
      expect(drop({ kind: 'slot', key: empty.key, slot }, 'absent')).toEqual({
        kind: 'refuse',
        key: empty.key,
        slots: [slot],
        reason: 'notCrew',
      });
    }
    expect(drop({ kind: 'slot', key: led.key, slot: 'specialist2' })).toMatchObject({
      reason: 'notCrew',
    });
    expect(drop({ kind: 'row', key: empty.key })).toMatchObject({ reason: 'notCrew' });
  });

  it('stays where they sit, and a pool frees the seat', () => {
    expect(drop({ kind: 'slot', key: led.key, slot: 'specialist1' })).toEqual({ kind: 'stay' });
    expect(drop({ kind: 'row', key: led.key })).toEqual({ kind: 'stay' });
    expect(drop({ kind: 'pool', pool: 'specialists' })).toEqual({ kind: 'free' });
  });
});

// Code review of §20, finding 3 (case 3): the save refuses somebody newly placed with no role
// recorded on «القادة والأخصائيون» (`NO_ROLE`), in any slot (B2 is for the recorded); he keeps the
// seat he holds. So the drop, a pick and «ضع هنا» refuse him anywhere else (`recorded` false).
describe('§20 — somebody with no role recorded takes no new seat', () => {
  it.each(['captain', 'specialist1', 'specialist2'] as const)(
    'aimed at %s of another row → refused `noRole`',
    (slot) => {
      expect(
        atmResolveDrop(
          rows,
          { kind: 'slot', key: empty.key, slot },
          S1,
          'specialist',
          null,
          { key: led.key, slot: 'specialist1' },
          false,
        ),
      ).toEqual({ kind: 'refuse', key: empty.key, slots: [slot], reason: 'noRole' });
    },
  );

  it('refused from his slot to another of his row, and dropped on another row', () => {
    expect(
      atmResolveDrop(
        rows,
        { kind: 'slot', key: led.key, slot: 'specialist2' },
        S1,
        'specialist',
        null,
        { key: led.key, slot: 'specialist1' },
        false,
      ),
    ).toEqual({ kind: 'refuse', key: led.key, slots: ['specialist2'], reason: 'noRole' });
    expect(
      atmResolveDrop(
        rows,
        { kind: 'row', key: empty.key },
        S1,
        'specialist',
        null,
        { key: led.key, slot: 'specialist1' },
        false,
      ),
    ).toEqual({
      kind: 'refuse',
      key: empty.key,
      slots: ['specialist1', 'specialist2'],
      reason: 'noRole',
    });
  });

  it('stays where he sits, and a pool frees his seat', () => {
    const from = { key: led.key, slot: 'specialist1' as const };
    expect(
      atmResolveDrop(
        rows,
        { kind: 'slot', key: led.key, slot: 'specialist1' },
        S1,
        'specialist',
        null,
        from,
        false,
      ),
    ).toEqual({ kind: 'stay' });
    expect(
      atmResolveDrop(rows, { kind: 'row', key: led.key }, S1, 'specialist', null, from, false),
    ).toEqual({ kind: 'stay' });
    expect(
      atmResolveDrop(
        rows,
        { kind: 'pool', pool: 'specialists' },
        S1,
        'specialist',
        null,
        from,
        false,
      ),
    ).toEqual({ kind: 'free' });
    // Recorded (the default): B2 as before.
    expect(
      atmResolveDrop(
        rows,
        { kind: 'slot', key: empty.key, slot: 'captain' },
        S1,
        'specialist',
        null,
        from,
      ),
    ).toEqual({ kind: 'place', key: empty.key, slot: 'captain' });
  });
});

// §21 (RT-7) — a reserve on the row lands in «القائد», as a leader does, and a full «القائد» refuses
// him in the leader's words (`captainFull`, true of him); held in a specialist's slot, he stays.
describe('§21 — a reserve', () => {
  const R1 = 'e8000000000000000000a031';

  it('on the row: «القائد»; a row whose leader’s slot is full refuses him', () => {
    expect(atmRowDropSlots('reserve')).toEqual(['captain']);
    expect(
      atmResolveDrop(rows, { kind: 'row', key: empty.key }, R1, 'reserve', null, null),
    ).toEqual({ kind: 'place', key: empty.key, slot: 'captain' });
    expect(atmResolveDrop(rows, { kind: 'row', key: led.key }, R1, 'reserve', null, null)).toEqual({
      kind: 'refuse',
      key: led.key,
      slots: ['captain'],
      reason: 'captainFull',
    });
  });

  it('held in a specialist’s slot: stays', () => {
    const held = row('a009', { slots: { captain: [], specialist1: [R1], specialist2: [] } });
    expect(
      atmResolveDrop(
        [held],
        { kind: 'slot', key: held.key, slot: 'specialist1' },
        R1,
        'reserve',
        null,
        null,
      ),
    ).toEqual({ kind: 'stay' });
  });
});
