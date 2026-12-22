// P6 (docs/12-planning/atm-crew-board.md §10.4, §12.8; slice S5) — «تبديل بين سيارتين» by a board's
// own model: how many people a slot holds, which role may newly take which slot, and the row's
// fields that cross. CIT's model is every function's default, so the board reads as today; the ATM
// board passes its own (one a slot — B1; a specialist may take the leader's slot, never the reverse
// — B2; «القطاع» among the fields and no «ملاحظات» — A1, A2).
//
// What is driven here: `CIT_SWAP_MODEL` gives today's results on today's fixtures (named or left
// out), a capacity-1 model refuses a second person, another rule seats whom CIT's refuses, and a
// `sectorId` field crosses — in the pure step, in the replay, in the window's state and its counts.
import { describe, expect, it } from 'vitest';
import { CREW_SLOT_CAPACITY, fitsCrewSlot } from '@ecms/contracts';
import { translate } from '../../../platform/localization/i18n';
import { CREW_SLOTS, wrongSlotOf, type CrewRole, type PlanRow } from './crew-plan';
import {
  CIT_SWAP_MODEL,
  SWAP_FIELDS,
  applySwap,
  fieldItem,
  livePicks,
  personItem,
  planSwap,
  quickPick,
  replaySwap,
  swapArrivals,
  swapChanged,
  swapItems,
  swapMisfit,
  swapReplacedValues,
  type SwapModel,
  type SwapPicks,
  type SwapRules,
  type SwapStep,
} from './crew-swap';
import {
  SWAP_WINDOW_START,
  swapArrowWhy,
  swapWindowCounts,
  swapWindowReducer,
} from './crew-swap-window';

/** A row of a board that adds a field of its own — ATM's «القطاع». */
type SectorRow = PlanRow & { sectorId: string | null };

const van = <R extends PlanRow = PlanRow>(code: string, over: Partial<R> = {}): R => {
  const row: PlanRow = {
    key: `van:v-${code}`,
    vehicleId: `v-${code}`,
    vehicleCode: code,
    onRoster: true,
    crewId: `crew-${code}`,
    drivers: [],
    slots: { captain: [], specialist1: [], specialist2: [] },
    direction: null,
    plannedTime: null,
    shiftTypeId: null,
    rowColour: null,
    notes: null,
  };
  return { ...row, ...over } as unknown as R;
};

/** c* captains (leaders), s* specialists, d* captain-specialists — invented ids. */
const RULES: SwapRules = {
  roleOf: (id) => (id.startsWith('c') ? 'captain' : id.startsWith('d') ? 'dual' : 'specialist'),
  awayOf: () => null,
  typeMayGo: () => true,
};
const picks = (a: readonly string[], b: readonly string[] = []): SwapPicks => ({ a, b });

// Today's fixtures, as `crew-swap.spec.ts` has them: van 150 with a full crew and every field, van
// 213 with a captain, a specialist and three fields.
const V150 = van('150', {
  slots: { captain: ['c1'], specialist1: ['s1'], specialist2: ['s2'] },
  direction: 'المعادي',
  plannedTime: '07:30',
  shiftTypeId: 't-daily',
  rowColour: 'navy',
  notes: 'تسليم البنك',
});
const V213 = van('213', {
  slots: { captain: ['c2'], specialist1: ['s3'], specialist2: [] },
  direction: 'حلوان',
  plannedTime: '09:00',
  shiftTypeId: 't-reserve',
});

/** An ATM-like model: one person a slot, B2's rule, «القطاع» first, no «ملاحظات». */
const ONE_A_SLOT: SwapModel<SectorRow> = {
  capacity: 1,
  fits: (role: CrewRole, slot) => slot === 'captain' || role !== 'captain',
  fields: ['sectorId', 'direction', 'plannedTime', 'shiftTypeId', 'rowColour'],
};

describe('CIT_SWAP_MODEL — today’s capacity, slot rule and fields', () => {
  it('is CIT’s two a slot, `fitsCrewSlot` and `SWAP_FIELDS`', () => {
    expect(CIT_SWAP_MODEL.capacity).toBe(CREW_SLOT_CAPACITY);
    expect(CIT_SWAP_MODEL.fits).toBe(fitsCrewSlot);
    expect(CIT_SWAP_MODEL.fields).toBe(SWAP_FIELDS);
    expect(SWAP_FIELDS).toEqual(['direction', 'plannedTime', 'shiftTypeId', 'rowColour', 'notes']);
  });

  it('gives today’s results on today’s fixtures, named or left out', () => {
    expect(swapItems(V150, CIT_SWAP_MODEL)).toEqual(swapItems(V150));
    expect(quickPick(V150, 'all', CIT_SWAP_MODEL)).toEqual(quickPick(V150, 'all'));
    for (const mode of ['swap', 'aToB', 'bToA'] as const) {
      const ticked = picks(quickPick(V150, 'all'), quickPick(V213, 'all'));
      expect(planSwap(V150, V213, ticked, mode, RULES, undefined, CIT_SWAP_MODEL)).toEqual(
        planSwap(V150, V213, ticked, mode, RULES),
      );
    }
    const steps: SwapStep[] = [
      { picks: picks([personItem('c1'), fieldItem('notes')]), mode: 'aToB' },
      { picks: picks([], [personItem('s3'), fieldItem('direction')]), mode: 'swap' },
    ];
    const replay = replaySwap(V150, V213, steps, RULES);
    expect(replaySwap(V150, V213, steps, RULES, CIT_SWAP_MODEL)).toEqual(replay);
    const after = { a: replay.a, b: replay.b };
    const before = { a: V150, b: V213 };
    expect(swapChanged(before, after, CIT_SWAP_MODEL)).toBe(swapChanged(before, after));
    expect(swapArrivals(before, after, CIT_SWAP_MODEL)).toEqual(swapArrivals(before, after));
    expect(swapReplacedValues(before, after, CIT_SWAP_MODEL)).toEqual(
      swapReplacedValues(before, after),
    );
    const ticks = picks([fieldItem('notes'), personItem('s1')], [fieldItem('direction')]);
    expect(livePicks(after.a, after.b, ticks, CIT_SWAP_MODEL)).toEqual(
      livePicks(after.a, after.b, ticks),
    );
    const rows = [V150, V213];
    const ticked = picks(quickPick(V150, 'crew'));
    expect(applySwap(rows, V150.key, V213.key, ticked, 'aToB', RULES, CIT_SWAP_MODEL)).toEqual(
      applySwap(rows, V150.key, V213.key, ticked, 'aToB', RULES),
    );
  });

  it('marks a seat outside the role exactly as `wrongSlotOf` does', () => {
    for (const role of ['captain', 'dual', 'specialist'] as const) {
      for (const slot of CREW_SLOTS) {
        expect(swapMisfit(CIT_SWAP_MODEL, role, slot)).toBe(wrongSlotOf(role, slot));
      }
    }
  });
});

describe('another board’s model', () => {
  it('a capacity-1 model refuses a second person — CIT’s two take him', () => {
    const ticked = picks([personItem('c1')]);
    const cit = planSwap(V150, V213, ticked, 'aToB', RULES);
    expect(cit.b.slots.captain).toEqual(['c2', 'c1']);
    const one = planSwap(
      V150 as SectorRow,
      V213 as SectorRow,
      ticked,
      'aToB',
      RULES,
      undefined,
      ONE_A_SLOT,
    );
    expect(one.moved).toEqual([]);
    expect(one.refused).toEqual([{ from: 'a', item: personItem('c1'), reason: 'captainFull' }]);
    expect(one.b.slots.captain).toEqual(['c2']);
    // Into the empty specialist slot of 213 one specialist goes; the other has no room.
    const two = planSwap(
      V150 as SectorRow,
      V213 as SectorRow,
      picks([personItem('s1'), personItem('s2')]),
      'aToB',
      RULES,
      undefined,
      ONE_A_SLOT,
    );
    expect(two.b.slots.specialist2).toEqual(['s1']);
    expect(two.refused).toEqual([{ from: 'a', item: personItem('s2'), reason: 'specialistsFull' }]);
  });

  it('seats by its own rule — a specialist held in the leader’s slot crosses to it (B2), CIT refuses', () => {
    const held = van('300', { slots: { captain: ['s9'], specialist1: [], specialist2: [] } });
    const empty = van('301');
    const ticked = picks([personItem('s9')]);
    expect(planSwap(held, empty, ticked, 'aToB', RULES).refused).toEqual([
      { from: 'a', item: personItem('s9'), reason: 'notCaptain' },
    ]);
    const atm = planSwap(
      held as SectorRow,
      empty as SectorRow,
      ticked,
      'aToB',
      RULES,
      undefined,
      ONE_A_SLOT,
    );
    expect(atm.b.slots.captain).toEqual(['s9']);
    // And never the reverse: a leader held in a specialist's slot stays, named.
    const leader = van('302', { slots: { captain: [], specialist1: ['c9'], specialist2: [] } });
    expect(
      planSwap(
        leader as SectorRow,
        empty as SectorRow,
        picks([personItem('c9')]),
        'aToB',
        RULES,
        undefined,
        ONE_A_SLOT,
      ).refused,
    ).toEqual([{ from: 'a', item: personItem('c9'), reason: 'notSpecialist' }]);
    expect(swapMisfit(ONE_A_SLOT, 'specialist', 'captain')).toBeNull();
    expect(swapMisfit(ONE_A_SLOT, 'captain', 'specialist1')).toBe('notSpecialist');
  });

  describe('a `sectorId` field crosses', () => {
    const A = van<SectorRow>('ATM-T01', {
      slots: { captain: ['c1'], specialist1: [], specialist2: [] },
      sectorId: 'sec-east',
      direction: 'التجمع',
    });
    const B = van<SectorRow>('ATM-T02', { sectorId: 'sec-west' });
    const C = van<SectorRow>('ATM-T03', { sectorId: null });

    it('is an item of the card, in the model’s order — CIT’s model offers no sector', () => {
      expect(swapItems(A, ONE_A_SLOT).map((item) => item.id)).toEqual([
        'person:c1',
        'field:sectorId',
        'field:direction',
      ]);
      expect(quickPick(A, 'all', ONE_A_SLOT)).toContain('field:sectorId');
      expect(swapItems(A).map((item) => item.id)).not.toContain('field:sectorId');
      // An empty sector is nothing to send.
      expect(swapItems(C, ONE_A_SLOT)).toEqual([]);
    });

    it('is exchanged by «تبديل», moved one way (the other row’s named as replaced)', () => {
      const ticked = picks([fieldItem('sectorId')]);
      const both = planSwap(A, B, ticked, 'swap', RULES, undefined, ONE_A_SLOT);
      expect([both.a.sectorId, both.b.sectorId]).toEqual(['sec-west', 'sec-east']);
      const one = planSwap(A, B, ticked, 'aToB', RULES, undefined, ONE_A_SLOT);
      expect([one.a.sectorId, one.b.sectorId]).toEqual([null, 'sec-east']);
      expect(one.replaced).toEqual([{ on: 'b', field: 'sectorId', was: 'sec-west' }]);
      // CIT's model does not carry it: the same press moves nothing.
      expect(planSwap(A, B, ticked, 'swap', RULES).moved).toEqual([]);
    });

    it('counts as a change, arrives tagged, and keeps its tick, by the model', () => {
      const steps: SwapStep[] = [{ picks: picks([fieldItem('sectorId')]), mode: 'aToB' }];
      const replay = replaySwap(A, C, steps, RULES, ONE_A_SLOT);
      expect([replay.a.sectorId, replay.b.sectorId]).toEqual([null, 'sec-east']);
      const before = { a: A, b: C };
      const after = { a: replay.a, b: replay.b };
      expect(swapChanged(before, after, ONE_A_SLOT)).toBe(true);
      // By CIT's comparison the rows are the same — the reason the model is threaded through.
      expect(swapChanged(before, after)).toBe(false);
      expect([...swapArrivals(before, after, ONE_A_SLOT).b]).toEqual(['field:sectorId']);
      expect(livePicks(A, B, picks([fieldItem('sectorId')]), ONE_A_SLOT)).toEqual(
        picks([fieldItem('sectorId')]),
      );
      expect(livePicks(A, B, picks([fieldItem('sectorId')]))).toEqual(picks([]));
      // Moved onto a row that had one: that one is said, «بدلًا من».
      const over = replaySwap(A, B, steps, RULES, ONE_A_SLOT);
      expect(swapReplacedValues({ a: A, b: B }, { a: over.a, b: over.b }, ONE_A_SLOT)).toEqual([
        { on: 'b', field: 'sectorId', was: 'sec-west' },
      ]);
      const rows = [A, B];
      const ticked = picks([fieldItem('sectorId')]);
      const applied = applySwap(rows, A.key, B.key, ticked, 'swap', RULES, ONE_A_SLOT);
      expect(applied.map((row) => row.sectorId)).toEqual(['sec-west', 'sec-east']);
    });

    it('an archived sector stays on its row, named — the save refuses one newly given (`fieldMayGo`)', () => {
      const archived = van<SectorRow>('ATM-T04', { sectorId: 'sec-archived' });
      const stays: SwapRules = {
        ...RULES,
        fieldMayGo: (field, value) => !(field === 'sectorId' && value === 'sec-archived'),
      };
      const ticked = picks([fieldItem('sectorId')]);
      const one = planSwap(archived, B, ticked, 'aToB', stays, undefined, ONE_A_SLOT);
      expect([one.a.sectorId, one.b.sectorId]).toEqual(['sec-archived', 'sec-west']);
      expect(one.moved).toEqual([]);
      expect(one.refused).toEqual([
        { from: 'a', item: fieldItem('sectorId'), reason: 'archivedSector' },
      ]);
      // «تبديل»: both stay — the other row's could only land where the archived one stays.
      const both = planSwap(archived, B, ticked, 'swap', stays, undefined, ONE_A_SLOT);
      expect([both.a.sectorId, both.b.sectorId]).toEqual(['sec-archived', 'sec-west']);
      expect(both.refused).toEqual([
        { from: 'a', item: fieldItem('sectorId'), reason: 'archivedSector' },
        { from: 'b', item: fieldItem('sectorId'), reason: 'archivedSectorPair' },
      ]);
      // «الكل» replayed: everything else crosses, the sector stays.
      const all = replaySwap(
        archived,
        C,
        [{ picks: { a: quickPick(archived, 'all', ONE_A_SLOT), b: [] }, mode: 'aToB' }],
        stays,
        ONE_A_SLOT,
      );
      expect([all.a.sectorId, all.b.sectorId]).toEqual(['sec-archived', null]);
      // The rule is asked with the receiving row: a row that already holds it takes it.
      const held: SwapRules = { ...RULES, fieldMayGo: (_field, _value, toKey) => toKey === B.key };
      expect(planSwap(archived, B, ticked, 'aToB', held, undefined, ONE_A_SLOT).b.sectorId).toBe(
        'sec-archived',
      );
      // No rule (CIT's boards pass none): it crosses as before.
      expect(planSwap(archived, B, ticked, 'aToB', RULES, undefined, ONE_A_SLOT).b.sectorId).toBe(
        'sec-archived',
      );
      for (const locale of ['ar', 'en'] as const) {
        for (const reason of ['archivedSector', 'archivedSectorPair']) {
          const key = `operations.crewPlan.swap.reason.${reason}`;
          expect(translate(locale, key, { row: 'ATM-T02' }), `${locale} ${key}`).not.toBe(key);
        }
      }
    });

    // docs/12-planning/atm-crew-lists.md §6.2 — a line belongs to its sector.
    describe('`bound`: two fields that cross as one', () => {
      const PAIRED: SwapModel<SectorRow> = {
        ...ONE_A_SLOT,
        bound: () => ['sectorId', 'direction'],
      };
      const pairOf = (row: SectorRow) => [row.sectorId, row.direction];
      const swap = (ticked: SwapPicks, mode: 'swap' | 'aToB' | 'bToA', rules = RULES) =>
        planSwap(A, B, ticked, mode, rules, undefined, PAIRED);

      it('ticking either moves both, in an exchange and one way — an empty half too', () => {
        for (const field of ['sectorId', 'direction']) {
          const both = swap(picks([fieldItem(field)]), 'swap');
          expect(pairOf(both.a), field).toEqual(['sec-west', null]);
          expect(pairOf(both.b), field).toEqual(['sec-east', 'التجمع']);
          expect(both.moved.map((move) => [move.from, move.item])).toEqual([
            ['a', 'field:sectorId'],
            ['b', 'field:sectorId'],
            ['a', 'field:direction'],
          ]);
          const one = swap(picks([fieldItem(field)]), 'aToB');
          expect([pairOf(one.a), pairOf(one.b)], field).toEqual([
            [null, null],
            ['sec-east', 'التجمع'],
          ]);
          expect(one.replaced).toEqual([{ on: 'b', field: 'sectorId', was: 'sec-west' }]);
        }
        // From the row with no direction: the other row's goes with its sector.
        const back = swap(picks([], [fieldItem('sectorId')]), 'bToA');
        expect([pairOf(back.a), pairOf(back.b)]).toEqual([
          ['sec-west', null],
          [null, null],
        ]);
        expect(back.replaced.map((one) => one.was)).toEqual(['sec-east', 'التجمع']);
      });

      it('what keeps one back keeps both, each named on its row', () => {
        const stopped: SwapRules = {
          ...RULES,
          fieldMayGo: (field, _value, _toKey, from) => field !== 'direction' || from !== A,
        };
        const both = swap(picks([fieldItem('sectorId')]), 'swap', stopped);
        expect([both.a, both.b]).toEqual([A, B]);
        expect(both.refused).toEqual([
          { from: 'a', item: 'field:sectorId', reason: 'boundPair' },
          { from: 'a', item: 'field:direction', reason: 'stoppedLine' },
          { from: 'b', item: 'field:sectorId', reason: 'boundPair' },
        ]);
        const one = swap(picks([fieldItem('sectorId')]), 'aToB', stopped);
        expect(one.moved).toEqual([]);
        expect(one.refused.map((kept) => kept.reason)).toEqual(['boundPair', 'stoppedLine']);
        for (const locale of ['ar', 'en'] as const) {
          for (const reason of ['stoppedLine', 'boundPair']) {
            const key = `operations.crewPlan.swap.reason.${reason}`;
            expect(translate(locale, key), `${locale} ${key}`).not.toBe(key);
          }
        }
      });

      it('nothing ticked of the two, or a model that binds none: as each field alone', () => {
        const ticked = picks([fieldItem('plannedTime')]);
        expect(swap(ticked, 'swap').moved).toEqual([]);
        const loose = { ...ONE_A_SLOT, bound: () => [] };
        const alone = picks([fieldItem('sectorId')]);
        expect(planSwap(A, B, alone, 'swap', RULES, undefined, loose)).toEqual(
          planSwap(A, B, alone, 'swap', RULES, undefined, ONE_A_SLOT),
        );
      });
    });

    it('in the window: «الكل» ticks it, a press crosses it, the footer counts it', () => {
      let state = swapWindowReducer(SWAP_WINDOW_START, {
        type: 'quick',
        side: 'a',
        row: A,
        pick: 'all',
        model: ONE_A_SLOT,
      });
      expect(state.picks.a).toContain('field:sectorId');
      state = swapWindowReducer(
        { ...state, picks: picks([fieldItem('sectorId')]) },
        { type: 'press', mode: 'aToB', rows: { a: A, b: C }, rules: RULES, model: ONE_A_SLOT },
      );
      expect(state.steps).toHaveLength(1);
      expect(state.last?.moved).toEqual([{ from: 'a', item: 'field:sectorId' }]);
      const replay = replaySwap(A, C, state.steps, RULES, ONE_A_SLOT);
      expect(
        swapWindowCounts({ a: A, b: C }, { a: replay.a, b: replay.b }, state, ONE_A_SLOT).moved,
      ).toBe(1);
      // By CIT's model the tick names nothing: the arrow says so.
      const fresh = { ...SWAP_WINDOW_START, picks: picks([fieldItem('sectorId')]) };
      expect(swapArrowWhy(fresh, 'aToB', { a: A, b: C })).toBe('nothingTicked');
      expect(swapArrowWhy(fresh, 'aToB', { a: A, b: C }, ONE_A_SLOT)).toBeNull();
    });
  });
});
