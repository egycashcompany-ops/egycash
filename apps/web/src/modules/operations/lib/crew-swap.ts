// «تبديل بين سيارتين» on «لوحة التشغيلة» (Round 32 C) — as a pure step on the draft.
//
// THE OWNER: «دلوقتى انا لو عندى عربية عينت عليها قادة و اخصائيين و اتجاه وهكذا وجيت غلط المفروض الداتا
// دى ل عربيه تانية او نص الداتا صح والاقى على عربيه تانية انا عاوز بقى اقدر اعمل اسوابنج بين عربيتين
// واقدر احدد هنقل ايه بالظبط للعربيه التانيه».
//
// WHAT MOVES. Everything a row holds but its van: each PERSON (in his slot) and each of the row's
// own FIELDS — «الاتجاه», «التوقيت», «النوع», «اللون», «ملاحظات». The vans stay where they are (a
// van is the row; the محصنات «توزيع المحصنات» put on a row ride its saved crew row, and so stay with
// its van too). Each item is ticked on the card of the row that holds it, and a ticked item GOES TO
// THE OTHER ROW:
//   · «تبديل المحدد ⇄» (`swap`) — the ticked items of both rows cross at once;
//   · «نقل المحدد» one way (`aToB`, `bToA`) — only the ticked items of the sending row cross; the
//     receiving row's ticks are not read.
// (Since Round 34 D a «mode» is the arrow PRESSED — no way stays chosen in the window.)
// A FIELD — one value a row:
//   · in «تبديل المحدد ⇄» it is ONE exchange the two cards share (Round 32 critic): ticked on either
//     card, the two values cross — each row takes the other's, or the one value moves into the empty
//     row. It was a move there too, and the other row's own value — never ticked — was thrown away;
//   · in «نقل المحدد» one way the sending row's value MOVES: the other row takes it (and loses its
//     own, which the preview names — `replaced`), the sending row is left without one.
// An empty field is nothing to send, so it is never an item.
//
// THE BOARD'S RULES, as every other way of seating somebody holds to them, so nothing here makes a
// draft the save would refuse:
//   · a person keeps his SLOT ROLE — a captain goes to «قائد الطاقم», a specialist to the same
//     «أخصائي» slot or, that one full, to the other (`SLOT_PATH`);
//   · Round 23 (`fitsCrewSlot`): a slot his role does not fit is a new seat the save refuses — a
//     seat held outside his role before the rule stays where it is, named;
//   · §20 (`SwapRules.marked`): somebody with no role marked (CIT) or recorded (ATM) takes no new
//     seat — the other row is one — so he stays where he is, named (`noRole`);
//   · Round 22 (`awayOf`): somebody HR has away that day goes on no other row — he stays, named;
//   · capacity (`CREW_SLOT_CAPACITY` a slot): a person with no room left stays, named. The room is
//     the room AFTER the operation — the people leaving a slot make room for the ones arriving;
//   · Q11 (nobody twice): people only ever cross between the two rows, never copied;
//   · a type archived since a row took it stays on that row (the server takes only an ACTIVE type
//     newly given to a row — `typeMayGo`). In an exchange the other row's type then stays too
//     (`archivedPair`): it could only land where the archived one stays (the Round 32 critic — it
//     landed, and the archived type was lost from both rows).
// What a rule keeps back is listed (`refused`) and left exactly where it was; the rest is applied.
//
// ANOTHER BOARD'S RULES (P6, docs/12-planning/atm-crew-board.md §10.4): the capacity, the slot rule
// and the fields above are CIT's — `CIT_SWAP_MODEL`, every function's default, so the board reads as
// it always has. The ATM board hands its own `SwapModel` (one person a slot, its leader/specialist
// rule, «القطاع» among the fields and no «ملاحظات») over its own row type; the steps are the same.
//
// ONE OPERATION. The page records the window's work as one step of «تراجع» (`lib/crew-undo.ts`): one
// press puts both rows back. Since Round 34 D the window's arrows are ACTIONS — each press a step
// (`SwapStep`) on the window's working copy (`replaySwap`) — and «تطبيق» replays them all on the
// draft as that one step (`applySwapStepsToDraft`). Nothing is written until «حفظ», which counts the
// two rows it changed.
import { CREW_SLOT_CAPACITY, fitsCrewSlot } from '@ecms/contracts';
import {
  CREW_SLOTS,
  sameRow,
  type CrewAway,
  type CrewRole,
  type CrewSlot,
  type PlanRow,
  type PlanRowPatch,
  type WrongSlot,
} from './crew-plan';
import { type CrewDraft, type UndoWhat } from './crew-undo';

/** The CIT row's own fields an operation may carry across, in the cards' order. */
export const SWAP_FIELDS = [
  'direction',
  'plannedTime',
  'shiftTypeId',
  'rowColour',
  'notes',
] as const satisfies readonly (keyof PlanRowPatch)[];

/**
 * A field an operation may carry across on rows of type `R`: one of the row's own values that is a
 * text or nothing. CIT's are `SWAP_FIELDS`; a board whose rows add one names it in its `SwapModel`
 * (the ATM board's `sectorId`, «القطاع»).
 */
export type SwapField<R extends PlanRow = PlanRow> = {
  [K in keyof R & string]-?: null extends R[K] ? (R[K] extends string | null ? K : never) : never;
}[keyof R & string];

/**
 * What makes an operation a board's own (P6): how many people a slot holds, which slot a role may
 * newly take, and the row's fields that cross, in the cards' order.
 */
export interface SwapModel<R extends PlanRow = PlanRow> {
  capacity: number;
  fits: (role: CrewRole, slot: CrewSlot) => boolean;
  fields: readonly SwapField<R>[];
  /**
   * The fields that cross as ONE between these two rows (optional; none by default): ticking any moves
   * all, and what keeps one back keeps them all. ATM's «القطاع» and «الاتجاه», once a sector has lines:
   * a line belongs to its sector.
   */
  bound?: (a: R, b: R) => readonly SwapField<R>[];
}

/** «لوحة التشغيلة» — `CREW_SLOT_CAPACITY` a slot, Round 23's `fitsCrewSlot`, `SWAP_FIELDS`. */
export const CIT_SWAP_MODEL: SwapModel = {
  capacity: CREW_SLOT_CAPACITY,
  fits: fitsCrewSlot,
  fields: SWAP_FIELDS,
};

/**
 * The model a call names, else CIT's. A row type that extends CIT's holds CIT's five fields, so
 * CIT's model reads any of them (the cast says what the compiler cannot see through `SwapField<R>`).
 */
const modelOf = <R extends PlanRow>(model: SwapModel<R> | undefined): SwapModel<R> =>
  model ?? (CIT_SWAP_MODEL as unknown as SwapModel<R>);

/** A field's value on a row — a text, or nothing. */
const valueOf = (row: PlanRow, field: string): string | null =>
  (row as unknown as Readonly<Record<string, string | null | undefined>>)[field] ?? null;

/**
 * Why a slot a role does not fit refuses him, by the model's rule — `wrongSlotOf`'s answer on CIT
 * (Round 23); null when he fits.
 */
export const swapMisfit = <R extends PlanRow>(
  model: SwapModel<R>,
  role: CrewRole,
  slot: CrewSlot,
): WrongSlot | null =>
  model.fits(role, slot) ? null : slot === 'captain' ? 'notCaptain' : 'notSpecialist';

/** The two rows: `a` the row the operation was opened from, `b` the one picked beside it. */
export type SwapSide = 'a' | 'b';
export const otherSide = (side: SwapSide): SwapSide => (side === 'a' ? 'b' : 'a');

/** «تبديل المحدد ⇄», «نقل المحدد» from a to b, and from b to a. */
export const SWAP_MODES = ['aToB', 'swap', 'bToA'] as const;
export type SwapMode = (typeof SWAP_MODES)[number];

/** Do the ticks of this side cross in this mode? */
export const sendsFrom = (mode: SwapMode, side: SwapSide): boolean =>
  mode === 'swap' || (side === 'a' ? mode === 'aToB' : mode === 'bToA');

/** An item's id on its card — a person, or a field. */
export const personItem = (employeeId: string): string => `person:${employeeId}`;
export const fieldItem = (field: string): string => `field:${field}`;

/** One thing a row holds that can cross: a person in his slot, or a field with a value. */
export type SwapItem<R extends PlanRow = PlanRow> =
  | { kind: 'person'; id: string; employeeId: string; slot: CrewSlot }
  | { kind: 'field'; id: string; field: SwapField<R>; value: string };

/**
 * What a row offers, in the card's order: its people slot by slot, then its filled fields — the
 * model's (CIT's by default).
 */
export const swapItems = <R extends PlanRow>(row: R, model?: SwapModel<R>): SwapItem<R>[] => [
  ...CREW_SLOTS.flatMap((slot) =>
    row.slots[slot].map((employeeId): SwapItem<R> => ({
      kind: 'person',
      id: personItem(employeeId),
      employeeId,
      slot,
    })),
  ),
  ...modelOf(model).fields.flatMap((field): SwapItem<R>[] => {
    const value = valueOf(row, field);
    return value === null ? [] : [{ kind: 'field', id: fieldItem(field), field, value }];
  }),
];

/** The card's three quick picks: everything, the people only, nothing. */
export const QUICK_PICKS = ['all', 'crew', 'none'] as const;
export type QuickPick = (typeof QUICK_PICKS)[number];

export const quickPick = <R extends PlanRow>(
  row: R,
  pick: QuickPick,
  model?: SwapModel<R>,
): string[] =>
  pick === 'none'
    ? []
    : swapItems(row, model)
        .filter((item) => pick === 'all' || item.kind === 'person')
        .map((item) => item.id);

/** The ticks on each card, by item id. */
export interface SwapPicks {
  a: readonly string[];
  b: readonly string[];
}
export const NO_PICKS: SwapPicks = { a: [], b: [] };

/**
 * What the board knows of the people and the types — the same answers its drop asks
 * (`resolveDrop`): `roleOf` null for somebody the roster no longer names (the save, which reads his
 * requirements, judges him — as everywhere on the board); `typeMayGo` — may this type be given to
 * that row: active, or the row's saved row already holds it. `fieldMayGo` (optional; a board's own
 * list fields, the ATM board's «القطاع» and «الاتجاه») — the same question for another field's value
 * on the row `from`; absent, every other value goes.
 */
export interface SwapRules {
  roleOf: (employeeId: string) => CrewRole | null;
  awayOf: (employeeId: string) => CrewAway | null;
  /**
   * §20 (optional; absent, everybody is): has he a role marked on «كشف الأطقم» (CIT,
   * `mayBeSeatedAnew`) or recorded on «القادة والأخصائيون» (ATM)? Without one the save takes him in
   * no new seat, and the other row is one — he stays, named (`noRole`).
   */
  marked?: (employeeId: string) => boolean;
  /** Optional (ATM; absent, everybody is): is he of the crew still? Seated and not, he stays, named. */
  ofCrew?: (employeeId: string) => boolean;
  typeMayGo: (shiftTypeId: string, toKey: string) => boolean;
  fieldMayGo?: (field: string, value: string, toKey: string, from: PlanRow) => boolean;
}

/**
 * Why an item stays where it is. `archivedPair` — an exchanged field whose other half is an
 * archived type that stays on its row: there is nowhere for this one to land. `archivedSector` /
 * `archivedSectorPair` — the same, for another field `fieldMayGo` keeps (the ATM board's sector);
 * `stoppedLine` — its direction. `boundPair` — a value that crosses only with one that stays (`bound`).
 */
export type SwapRefusal =
  | CrewAway
  | WrongSlot
  | 'noRole'
  | 'notCrew'
  | 'captainFull'
  | 'specialistsFull'
  | 'archivedType'
  | 'archivedPair'
  | 'archivedSector'
  | 'archivedSectorPair'
  | 'stoppedLine'
  | 'boundPair';

export interface SwapMove {
  /** The side it leaves. */
  from: SwapSide;
  item: string;
  /** Where a person lands on the other row. */
  slot?: CrewSlot;
}
export interface SwapRefused {
  /** The side it was ticked on — and stays on. */
  from: SwapSide;
  item: string;
  reason: SwapRefusal;
}
/** A value the receiving row held and loses: a field MOVED onto it one way (never in an exchange). */
export interface SwapReplaced<R extends PlanRow = PlanRow> {
  on: SwapSide;
  field: SwapField<R>;
  was: string;
}

export interface SwapResult<R extends PlanRow = PlanRow> {
  /** The two rows after the operation — the same objects when nothing crosses. */
  a: R;
  b: R;
  moved: SwapMove[];
  refused: SwapRefused[];
  replaced: SwapReplaced<R>[];
}

/**
 * The slots a person tries on the other row, in order — his own slot's KIND: «قائد الطاقم» for a
 * captain's seat; for a specialist's, the same «أخصائي» slot, then the other one.
 */
export const SLOT_PATH: Record<CrewSlot, readonly CrewSlot[]> = {
  captain: ['captain'],
  specialist1: ['specialist1', 'specialist2'],
  specialist2: ['specialist2', 'specialist1'],
};

type Slots = Record<CrewSlot, string[]>;

const copySlots = (slots: PlanRow['slots']): Slots => ({
  captain: [...slots.captain],
  specialist1: [...slots.specialist1],
  specialist2: [...slots.specialist2],
});

interface Mover {
  side: SwapSide;
  employeeId: string;
  slot: CrewSlot;
  /** The slots on the other row his role fits, in `SLOT_PATH` order. */
  fits: readonly CrewSlot[];
}

/** Where a person sat on a row: his slot, and his place in it. */
const seatOn = (row: PlanRow, employeeId: string): { slot: CrewSlot; at: number } | null => {
  for (const slot of CREW_SLOTS) {
    const at = row.slots[slot].indexOf(employeeId);
    if (at !== -1) return { slot, at };
  }
  return null;
};

/**
 * The operation on two rows — what the preview draws and what «تطبيق» applies. Pure: the same rows,
 * ticks, mode and rules give the same answer, so the page recomputes it on the draft as it is at the
 * press (another desk's save may have rebased it under the open dialog). `model` — the board's
 * capacity, slot rule and fields (CIT's when left out).
 *
 * `home` (Round 34 D critic) — the two rows as the window OPENED on them, when the operation is one
 * press of several (`replaySwap`). A person going back to the row he opened on takes his own slot
 * first, and his own place in it, ahead of anybody who came in the window — so moved there and
 * back is no change at all (he came home at the end of his slot, or in the other «أخصائي», and the
 * row read as changed with nothing to say so). With his own slot full he takes the other one, and
 * the card says so (`swapSlotChanges`).
 */
export const planSwap = <R extends PlanRow>(
  a: R,
  b: R,
  picks: SwapPicks,
  mode: SwapMode,
  rules: SwapRules,
  home?: { a: R; b: R },
  model?: SwapModel<R>,
): SwapResult<R> => {
  const board = modelOf(model);
  const rowOf = { a, b };
  /** Where he sat when the window opened, on the row he goes to — null for anybody else. */
  const homeSeat = (to: SwapSide, employeeId: string): { slot: CrewSlot; at: number } | null =>
    home === undefined ? null : seatOn(home[to], employeeId);
  /** The order a slot keeps: who opened there by his place then, before anybody who came since. */
  const rank = (to: SwapSide, slot: CrewSlot, employeeId: string): number => {
    const seat = homeSeat(to, employeeId);
    return seat !== null && seat.slot === slot ? seat.at : Number.POSITIVE_INFINITY;
  };
  const ticked = { a: new Set(picks.a), b: new Set(picks.b) };
  const sends = (side: SwapSide, item: string): boolean =>
    sendsFrom(mode, side) && ticked[side].has(item);
  const refused: SwapRefused[] = [];
  const moved: SwapMove[] = [];
  const replaced: SwapReplaced<R>[] = [];

  // ── The people ──────────────────────────────────────────────────────────────────────────────
  // Who is ticked to cross, less whom a rule of the PERSON keeps back (away that day, no role
  // marked, a slot his role does not fit) — those stay put whatever room there is.
  const movers: Mover[] = [];
  for (const side of ['a', 'b'] as const) {
    for (const slot of CREW_SLOTS) {
      for (const employeeId of rowOf[side].slots[slot]) {
        const item = personItem(employeeId);
        if (!sends(side, item)) continue;
        if (rules.ofCrew?.(employeeId) === false) {
          refused.push({ from: side, item, reason: 'notCrew' });
          continue;
        }
        const away = rules.awayOf(employeeId);
        if (away !== null) {
          refused.push({ from: side, item, reason: away });
          continue;
        }
        // §20 — no role marked or recorded: no new seat, and the other row is one.
        if (rules.marked?.(employeeId) === false) {
          refused.push({ from: side, item, reason: 'noRole' });
          continue;
        }
        const role = rules.roleOf(employeeId);
        // Going home: his own slot first (always of his slot's kind — a captain's seat stays a
        // captain's), then the rest of the path.
        const own = homeSeat(otherSide(side), employeeId)?.slot;
        const path =
          own !== undefined && SLOT_PATH[slot].includes(own)
            ? [own, ...SLOT_PATH[slot].filter((to) => to !== own)]
            : SLOT_PATH[slot];
        const fits = path.filter((to) => role === null || board.fits(role, to));
        const first = path[0] as CrewSlot;
        if (fits.length === 0) {
          refused.push({
            from: side,
            item,
            reason: swapMisfit(board, role as CrewRole, first) as WrongSlot,
          });
          continue;
        }
        movers.push({ side, employeeId, slot, fits });
      }
    }
  }

  // THE ROOM — after the operation: a slot's people who leave make room for the ones arriving.
  // Somebody with no room left stays, and so takes his seat back on his own row, which may leave
  // no room there for somebody coming the other way: worked out again until nothing changes (each
  // round only ever keeps more people back, so it ends — after at most one round a person).
  const kept = new Set<string>();
  let slots: { a: Slots; b: Slots } = { a: copySlots(a.slots), b: copySlots(b.slots) };
  let landed: { mover: Mover; slot: CrewSlot }[] = [];
  for (;;) {
    const crossing = movers.filter((mover) => !kept.has(mover.employeeId));
    const leaving = new Set(crossing.map((mover) => mover.employeeId));
    const next = {
      a: copySlots(a.slots),
      b: copySlots(b.slots),
    };
    for (const side of ['a', 'b'] as const) {
      for (const slot of CREW_SLOTS) {
        next[side][slot] = next[side][slot].filter((employeeId) => !leaving.has(employeeId));
      }
    }
    const arrivals: { mover: Mover; slot: CrewSlot }[] = [];
    let more = false;
    for (const mover of crossing) {
      const there = next[otherSide(mover.side)];
      const slot = mover.fits.find((to) => there[to].length < board.capacity);
      if (slot === undefined) {
        kept.add(mover.employeeId);
        refused.push({
          from: mover.side,
          item: personItem(mover.employeeId),
          reason: mover.slot === 'captain' ? 'captainFull' : 'specialistsFull',
        });
        more = true;
        continue;
      }
      // In his own place when he comes home (`rank`); at the end of the slot otherwise.
      const to = otherSide(mover.side);
      const mine = rank(to, slot, mover.employeeId);
      const at = there[slot].findIndex((id) => rank(to, slot, id) > mine);
      if (at === -1) there[slot].push(mover.employeeId);
      else there[slot].splice(at, 0, mover.employeeId);
      arrivals.push({ mover, slot });
    }
    if (!more) {
      slots = next;
      landed = arrivals;
      break;
    }
  }
  for (const { mover, slot } of landed) {
    moved.push({ from: mover.side, item: personItem(mover.employeeId), slot });
  }

  // ── The fields ──────────────────────────────────────────────────────────────────────────────
  const fields: { a: Partial<R>; b: Partial<R> } = { a: {}, b: {} };
  const set = (side: SwapSide, field: SwapField<R>, to: string | null): void => {
    Object.assign(fields[side], { [field]: to });
  };
  // Each field on its own, but the model's `bound` ones, which cross together or not at all.
  const bound = board.bound?.(a, b) ?? [];
  const groups = [
    ...board.fields.filter((field) => !bound.includes(field)).map((field) => [field]),
    ...(bound.length === 0 ? [] : [bound]),
  ];
  // In the cards' order, a group where its first field stands.
  groups.sort((x, y) => board.fields.indexOf(x[0]!) - board.fields.indexOf(y[0]!));
  for (const group of groups) {
    const value = (side: SwapSide, field: SwapField<R>): string | null =>
      valueOf(rowOf[side], field);
    // A type archived since the row took it stays on that row: the other row would be GIVEN it,
    // which the save refuses (only an active type is newly given). So does another field's value
    // the board's `fieldMayGo` keeps (the ATM board's archived sector, its stopped line).
    const stays = (side: SwapSide, field: SwapField<R>): boolean => {
      const own = value(side, field);
      if (own === null) return false;
      const toKey = rowOf[otherSide(side)].key;
      return field === 'shiftTypeId'
        ? !rules.typeMayGo(own, toKey)
        : rules.fieldMayGo?.(field, own, toKey, rowOf[side]) === false;
    };
    const kept = (field: SwapField<R>): SwapRefusal =>
      field === 'shiftTypeId'
        ? 'archivedType'
        : field === 'direction'
          ? 'stoppedLine'
          : 'archivedSector';
    const keptPair: SwapRefusal =
      group.length > 1
        ? 'boundPair'
        : group[0] === 'shiftTypeId'
          ? 'archivedPair'
          : 'archivedSectorPair';
    /** What stays is named on its own row, with why: its own, or the one it cannot go without. */
    const keep = (side: SwapSide): void => {
      for (const field of group) {
        if (value(side, field) === null) continue;
        const item = fieldItem(field);
        refused.push({ from: side, item, reason: stays(side, field) ? kept(field) : keptPair });
      }
    };
    const items = group.map(fieldItem);
    if (mode === 'swap') {
      // ONE exchange the two cards share: ticked on either, both values cross.
      if (!items.some((item) => ticked.a.has(item) || ticked.b.has(item))) continue;
      if (group.every((field) => value('a', field) === null && value('b', field) === null)) {
        continue;
      }
      if (group.some((field) => stays('a', field) || stays('b', field))) {
        // Off, both ways: the archived type stays — and so does the other row's, which could only
        // land where it stays. Each named on its own row.
        keep('a');
        keep('b');
        continue;
      }
      for (const field of group) {
        for (const side of ['a', 'b'] as const) {
          if (value(side, field) !== null) moved.push({ from: side, item: fieldItem(field) });
        }
        set('a', field, value('b', field));
        set('b', field, value('a', field));
      }
      continue;
    }
    // One way: the sending row's ticked value moves; the receiving row's own is replaced, named.
    const from: SwapSide = mode === 'aToB' ? 'a' : 'b';
    const to = otherSide(from);
    if (!group.some((field) => value(from, field) !== null && sends(from, fieldItem(field)))) {
      continue;
    }
    if (group.some((field) => stays(from, field))) {
      keep(from);
      continue;
    }
    for (const field of group) {
      if (value(from, field) !== null) moved.push({ from, item: fieldItem(field) });
      const was = value(to, field);
      if (was !== null) replaced.push({ on: to, field, was });
      set(to, field, value(from, field));
      set(from, field, null);
    }
  }

  const crossed = moved.length > 0;
  const after = (side: SwapSide): R =>
    crossed ? { ...rowOf[side], slots: slots[side], ...fields[side] } : rowOf[side];
  return { a: after('a'), b: after('b'), moved, refused, replaced };
};

/**
 * «تطبيق» on the draft: the two rows replaced by what `planSwap` makes of them, every other row as
 * it was. The same array when nothing crosses, a row is gone, or the two are one row — so the undo
 * history records nothing (`record`'s `same`).
 */
export const applySwap = <R extends PlanRow>(
  rows: readonly R[],
  aKey: string,
  bKey: string,
  picks: SwapPicks,
  mode: SwapMode,
  rules: SwapRules,
  model?: SwapModel<R>,
): readonly R[] => {
  if (aKey === bKey) return rows;
  const a = rows.find((row) => row.key === aKey);
  const b = rows.find((row) => row.key === bKey);
  if (a === undefined || b === undefined) return rows;
  const result = planSwap(a, b, picks, mode, rules, undefined, model);
  if (result.moved.length === 0) return rows;
  return rows.map((row) => (row.key === aKey ? result.a : row.key === bKey ? result.b : row));
};

/**
 * «تطبيق» on the whole draft (Round 32 critic): the rows by `applySwap` — and the standing crew's
 * bookkeeping lets go of the two rows once anything crossed. What «الطاقم الثابت» loaded onto them is
 * no longer what they hold: its «off» emptied the row that now held the other van's people and left
 * the loaded ones on the other van. After a swap both rows are the planner's own, kept as he made
 * them; the load's other rows are untouched. Nothing crossed → the same draft.
 */
export const applySwapToDraft = (
  draft: CrewDraft,
  aKey: string,
  bKey: string,
  picks: SwapPicks,
  mode: SwapMode,
  rules: SwapRules,
): CrewDraft => {
  const rows = applySwap(draft.rows, aKey, bKey, picks, mode, rules);
  if (rows === draft.rows) return draft;
  return letGoOfStanding(draft, rows, aKey, bKey);
};

/** The draft with these rows, the standing crew's bookkeeping let go of the two rows swapped. */
const letGoOfStanding = (
  draft: CrewDraft,
  rows: readonly PlanRow[],
  aKey: string,
  bKey: string,
): CrewDraft => {
  const touched = (key: string): boolean => key === aKey || key === bKey;
  const keys = draft.standingKeys;
  if (keys === null || !keys.some(touched)) return { ...draft, rows };
  const directions = draft.standingDirections;
  return {
    ...draft,
    rows,
    standingKeys: keys.filter((key) => !touched(key)),
    ...(directions === undefined
      ? {}
      : {
          standingDirections: Object.fromEntries(
            Object.entries(directions).filter(([key]) => !touched(key)),
          ),
        }),
  };
};

// ── Round 34 D — the arrows are ACTIONS ───────────────────────────────────────────────────────
//
// THE OWNER: «أنا مش عايز كده … أنا يعتبر محدد اللي في النص … ولما أنا أبقى هوفر يبقى يجيلي اللون
// ده، أو لو أنا اخترت شمال أو يمين مثلا يفضل موجود لحد ما الداتا تتنقل ثانية أو ثانيتين ويقوم جاي
// متشال». The window keeps no way «selected»: a press of an arrow MOVES the ticked items at once, on
// a working copy of the two rows the window holds, and the next press works on what that one left.
// The window keeps the presses (`SwapStep`), never the rows they made: the cards are the steps
// replayed over the two rows as the board has them now (`replaySwap`), so another desk's save
// under the open window shows on the cards with the moves on top, judged by the same rules; and
// «تطبيق» replays the very same steps on the board's draft as ONE operation of «تراجع»
// (`applySwapStepsToDraft`) — re-checked there against the board as it is at that press.

/** One press of an arrow in the window: the ticks it read and the way it went. */
export interface SwapStep {
  picks: SwapPicks;
  mode: SwapMode;
}

/** The two rows after every step in turn, and what each step did. */
export interface SwapReplay<R extends PlanRow = PlanRow> {
  a: R;
  b: R;
  /** Each step's own outcome, in order. */
  results: readonly SwapResult<R>[];
}

/**
 * The steps replayed on two rows, each by `planSwap` on what the one before left — the board's
 * rules judging every step against the rows as they are then. No steps → the two rows themselves.
 * The two rows given are the window's OPENING (`home`): a person who goes back to his row goes
 * back to his own seat on it (Round 34 D critic).
 */
export const replaySwap = <R extends PlanRow>(
  a: R,
  b: R,
  steps: readonly SwapStep[],
  rules: SwapRules,
  model?: SwapModel<R>,
): SwapReplay<R> => {
  const home = { a, b };
  let rows = { a, b };
  const results: SwapResult<R>[] = [];
  for (const step of steps) {
    const result = planSwap(rows.a, rows.b, step.picks, step.mode, rules, home, model);
    results.push(result);
    rows = { a: result.a, b: result.b };
  }
  return { ...rows, results };
};

/**
 * Did the steps change either row — to the save (`sameRow`, and the model's own fields)? Moved
 * there and back is no change: the person is back in his own seat (`replaySwap`'s `home`); back in
 * the other «أخصائي» because his own was full meanwhile, he is a change, and said so on his card
 * (`swapSlotChanges`). CIT's fields are all `sameRow`'s; another board's (ATM's «القطاع») are
 * compared too.
 */
export const swapChanged = <R extends PlanRow>(
  before: { a: R; b: R },
  after: { a: R; b: R },
  model?: SwapModel<R>,
): boolean => {
  const { fields } = modelOf(model);
  const same = (was: R, now: R): boolean =>
    sameRow(was, now) && fields.every((field) => valueOf(was, field) === valueOf(now, field));
  return !same(before.a, after.a) || !same(before.b, after.b);
};

/**
 * «تطبيق» on the whole draft (Round 34 D): the window's steps replayed on the two rows AS THE DRAFT
 * HOLDS THEM NOW — anything another desk's save changed under the open window is judged again by
 * the same rules — the two rows replaced, every other row the same object, and the standing crew's
 * bookkeeping let go of the two rows (as `applySwapToDraft`). The same draft when nothing changed
 * in the end, a row is gone, or the two are one row: the board's history records nothing.
 */
export const applySwapStepsToDraft = (
  draft: CrewDraft,
  aKey: string,
  bKey: string,
  steps: readonly SwapStep[],
  rules: SwapRules,
  model?: SwapModel,
): CrewDraft => {
  if (aKey === bKey || steps.length === 0) return draft;
  const a = draft.rows.find((row) => row.key === aKey);
  const b = draft.rows.find((row) => row.key === bKey);
  if (a === undefined || b === undefined) return draft;
  const after = replaySwap(a, b, steps, rules, model);
  if (!swapChanged({ a, b }, after, model)) return draft;
  const rows = draft.rows.map((row) =>
    row.key === aKey ? after.a : row.key === bKey ? after.b : row,
  );
  return letGoOfStanding(draft, rows, aKey, bKey);
};

/**
 * What «تراجع» and the toast call the window's moves: every step one way, the same way → a move
 * from the sending row to the other («نقل المحدد من 213 إلى 255»); anything else — a swap, or moves
 * both ways — the swap between the two («التبديل بين 213 و255»).
 */
export const swapStepsOperation = (
  steps: readonly SwapStep[],
  names: { a: string; b: string },
): UndoWhat & { kind: 'swap' | 'move' } => {
  const modes = new Set(steps.map((step) => step.mode));
  const only = modes.size === 1 ? (steps[0] as SwapStep).mode : 'swap';
  return swapOperation(only, names);
};

/** Each card's items that came from the other row since the window opened — «من 213». */
export interface SwapArrivals {
  a: ReadonlySet<string>;
  b: ReadonlySet<string>;
}

/**
 * What arrived on each row, against the rows the window opened on: a person the other row held
 * then; a field whose value is not the row's own any more (in the window a value only ever comes
 * from the other row). Moved there and back, it is home again — no tag.
 */
export const swapArrivals = <R extends PlanRow>(
  before: { a: R; b: R },
  after: { a: R; b: R },
  model?: SwapModel<R>,
): SwapArrivals => {
  const { fields } = modelOf(model);
  const people = (row: PlanRow): Set<string> =>
    new Set(CREW_SLOTS.flatMap((slot) => row.slots[slot]));
  const on = (side: SwapSide): Set<string> => {
    const was = people(before[otherSide(side)]);
    const arrived = new Set<string>();
    for (const employeeId of people(after[side])) {
      if (was.has(employeeId)) arrived.add(personItem(employeeId));
    }
    for (const field of fields) {
      const value = valueOf(after[side], field);
      if (value !== null && value !== valueOf(before[side], field)) arrived.add(fieldItem(field));
    }
    return arrived;
  };
  return { a: on('a'), b: on('b') };
};

/**
 * A person back on the row he opened on but in another slot than he opened in — his own was full
 * when he came back (Round 34 D critic: he came home in «أخصائي 2», unmarked, and the row read as
 * changed). Said on his line, «من أخصائي 1»: by his slot when the window opened.
 */
export const swapSlotChanges = (
  before: { a: PlanRow; b: PlanRow },
  after: { a: PlanRow; b: PlanRow },
): { a: ReadonlyMap<string, CrewSlot>; b: ReadonlyMap<string, CrewSlot> } => {
  const on = (side: SwapSide): Map<string, CrewSlot> => {
    const moved = new Map<string, CrewSlot>();
    for (const slot of CREW_SLOTS) {
      for (const employeeId of after[side].slots[slot]) {
        const was = seatOn(before[side], employeeId);
        if (was !== null && was.slot !== slot) moved.set(employeeId, was.slot);
      }
    }
    return moved;
  };
  return { a: on('a'), b: on('b') };
};

/**
 * A value a row held when the window opened that is on NEITHER row now — a field moved onto it one
 * way (another value in its place), or moved there and back (none). Said where it was («بدلًا من
 * 09:00»), so a value is never lost unsaid.
 */
export const swapReplacedValues = <R extends PlanRow>(
  before: { a: R; b: R },
  after: { a: R; b: R },
  model?: SwapModel<R>,
): SwapReplaced<R>[] =>
  (['a', 'b'] as const).flatMap((side) =>
    modelOf(model).fields.flatMap((field): SwapReplaced<R>[] => {
      const was = valueOf(before[side], field);
      const now = valueOf(after[side], field);
      if (was === null || now === was) return [];
      if (valueOf(after.a, field) === was || valueOf(after.b, field) === was) return [];
      return [{ on: side, field, was }];
    }),
  );

/**
 * What «تراجع» and the toast call the operation (Round 32 critic): «التبديل بين 213 و255» for an
 * exchange; a one-way move says so, from the sending row to the other — «نقل المحدد ←» was announced
 * as a swap.
 */
export const swapOperation = (
  mode: SwapMode,
  names: { a: string; b: string },
): UndoWhat & { kind: 'swap' | 'move' } =>
  mode === 'swap'
    ? { kind: 'swap', vars: { a: names.a, b: names.b } }
    : mode === 'aToB'
      ? { kind: 'move', vars: { from: names.a, to: names.b } }
      : { kind: 'move', vars: { from: names.b, to: names.a } };

/**
 * The three ways in a row, under the arrow keys (Round 32 critic): the NEXT way lies in the reading
 * direction — to the LEFT in Arabic, to the RIGHT in English — and down where they stand in a column
 * (at `lg`). It was Arabic's for both: in English → chose the way on the left. 0 for any other key.
 */
export const modeStepOf = (key: string, rtl: boolean): -1 | 0 | 1 => {
  if (key === 'ArrowDown') return 1;
  if (key === 'ArrowUp') return -1;
  if (key === 'ArrowLeft') return rtl ? 1 : -1;
  if (key === 'ArrowRight') return rtl ? -1 : 1;
  return 0;
};

/**
 * Round 32 critic — the محصنات riding a row stay on it whatever crosses (they ride its saved crew
 * row, and so its van). Said where it matters: a row that holds some and whose captains or
 * direction the operation changes — they were placed for the crew and the direction it had.
 */
export const shipmentsLeftBehind = (before: PlanRow, after: PlanRow): number => {
  const count = before.shipments ?? 0;
  if (count === 0) return 0;
  const captains = (row: PlanRow): string => [...row.slots.captain].sort().join(',');
  return captains(before) !== captains(after) || before.direction !== after.direction ? count : 0;
};

/**
 * The ticks still meaning something on the rows as they are now: an item a row no longer holds (a
 * person moved off it by another desk's save, a field emptied) is no longer ticked.
 */
export const livePicks = <R extends PlanRow>(
  a: R,
  b: R,
  picks: SwapPicks,
  model?: SwapModel<R>,
): SwapPicks => {
  const held = (row: R): Set<string> => new Set(swapItems(row, model).map((item) => item.id));
  const onA = held(a);
  const onB = held(b);
  const keepA = picks.a.filter((id) => onA.has(id));
  const keepB = picks.b.filter((id) => onB.has(id));
  return keepA.length === picks.a.length && keepB.length === picks.b.length
    ? picks
    : { a: keepA, b: keepB };
};
