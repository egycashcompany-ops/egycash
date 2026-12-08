// The crew board's drag-and-drop, as pure state transitions.
//
// This file exists because of what the legacy board was. `/tashghela` implemented HTML5 drag and
// drop by hand (tashghela.ejs:1287-1370, no library) and — critically — enforced its ONE business
// rule in the browser: `alreadyUsed` (:1332) stopped an operator dropping a crew member onto a
// second vehicle, while `POST /tashghela` blind-upserted whatever it was sent (:2413). A direct
// API call could double-book anyone.
//
// That rule (Q11) is now enforced in the domain, end-state-checked. What remains here is the
// board's INTERACTION: what a drop does to the plan before it is saved. Keeping it as pure
// functions over a plain value means the interaction is tested for real — the rule, not the mouse
// — which is why none of it lives inside a component.
//
// THE ONE BEHAVIOURAL CHOICE worth stating: dropping a member who is already crewed elsewhere
// MOVES them. Legacy refused the drop. Moving is what makes the end state valid — the same end
// state the server demands — and it is what a drag gesture means. Refusing would leave the
// operator to clear the old slot by hand for no reason.
//
// ── WHY A SLOT IS A LIST OF CELLS AND NOT A LIST OF PEOPLE ──────────────────────────────────────
// A slot now holds up to CREW_SLOT_CAPACITY people, drawn as that many cards stacked in the cell.
// The board models each CARD POSITION as its own drop target, so the row carries a fixed-length
// array with `null` holes rather than a compacted list. That is what keeps the legacy interaction
// intact at the new capacity: one card is one person, and dropping on a card overwrites THAT card
// — no rule is needed for "which of the two occupants does a drop displace", because the operator
// already answered it by choosing where to drop. A compacted list would have forced one.
//
// The holes are a board-editing concept and stop at the wire: `toPlanRows` compacts them away,
// because the server stores a slot's occupants and not their card positions. A row saved with a
// hole above an occupant therefore comes back with the occupant on top. That is a cosmetic
// settling of an empty cell, not a change of crew.
import {
  CREW_SLOT_CAPACITY,
  OPERATIONS_CREW_SLOTS,
  crewRoleOf,
  type OperationsCrewBoardRowDto,
  type OperationsCrewMemberDto,
  type OperationsCrewSlot,
} from '@ecms/contracts';
import { memberHolds } from './requirements';

/** The three slots — the contracts' own list, so the save's rule names the same three (Round 23). */
export const CREW_SLOTS = OPERATIONS_CREW_SLOTS;
export type CrewSlot = OperationsCrewSlot;

/** The card positions inside one slot: `[0, 1]` at capacity 2. */
export const SLOT_POSITIONS: readonly number[] = Array.from(
  { length: CREW_SLOT_CAPACITY },
  (_, index) => index,
);

/** One slot as the board edits it: exactly CREW_SLOT_CAPACITY cells, empty ones `null`. */
export type SlotCells = (string | null)[];

/** One vehicle's editable crew, as the board holds it before saving. */
export interface BoardRow {
  vehicleId: string;
  vehicleCode: string;
  /**
   * التشغيله — the operation Fleet planned for this vehicle on this date.
   *
   * Fleet-owned and read-only here, exactly like the two driver ids beside it: it lives on the
   * `fleet_duty_assignment` row, is chosen in `fleet/roster`, and Operations only displays it.
   * It was being dropped on the way through this mapper, so the value survived the whole flow
   * and then vanished one step before the screen.
   */
  missionTypeId: string | null;
  captainEmployeeIds: SlotCells;
  specialist1EmployeeIds: SlotCells;
  specialist2EmployeeIds: SlotCells;
  direction: string | null;
  plannedTime: string | null;
  notes: string | null;
}

type SlotField = 'captainEmployeeIds' | 'specialist1EmployeeIds' | 'specialist2EmployeeIds';

const SLOT_FIELD: Record<CrewSlot, SlotField> = {
  captain: 'captainEmployeeIds',
  specialist1: 'specialist1EmployeeIds',
  specialist2: 'specialist2EmployeeIds',
};

/** A stored slot → its cells, padded to capacity and truncated if the server ever sent more. */
const toCells = (ids: readonly string[] | undefined): SlotCells =>
  SLOT_POSITIONS.map((position) => ids?.[position] ?? null);

/** The server's board → the editable value. Rows with no crew yet start empty, not absent. */
export const toBoardRows = (rows: readonly OperationsCrewBoardRowDto[]): BoardRow[] =>
  rows.map((row) => ({
    vehicleId: row.vehicleId,
    vehicleCode: row.vehicleCode,
    missionTypeId: row.missionTypeId,
    captainEmployeeIds: toCells(row.crew?.captainEmployeeIds),
    specialist1EmployeeIds: toCells(row.crew?.specialist1EmployeeIds),
    specialist2EmployeeIds: toCells(row.crew?.specialist2EmployeeIds),
    direction: row.crew?.direction ?? null,
    plannedTime: row.crew?.plannedTime ?? null,
    notes: row.crew?.notes ?? null,
  }));

/** One card. */
export const slotValue = (row: BoardRow, slot: CrewSlot, position: number): string | null =>
  row[SLOT_FIELD[slot]][position] ?? null;

/** A whole slot's occupants, holes removed — who is actually in that seat. */
export const slotOccupants = (row: BoardRow, slot: CrewSlot): string[] =>
  row[SLOT_FIELD[slot]].filter((id): id is string => id !== null);

/** Everyone on this vehicle, across all three slots. */
export const rowCrew = (row: BoardRow): string[] =>
  CREW_SLOTS.flatMap((slot) => slotOccupants(row, slot));

/** Every card on the board that currently holds this employee. */
export const slotsHolding = (
  rows: readonly BoardRow[],
  employeeId: string,
): { vehicleId: string; slot: CrewSlot; position: number }[] =>
  rows.flatMap((row) =>
    CREW_SLOTS.flatMap((slot) =>
      SLOT_POSITIONS.filter((position) => slotValue(row, slot, position) === employeeId).map(
        (position) => ({ vehicleId: row.vehicleId, slot, position }),
      ),
    ),
  );

/**
 * Drop `employeeId` onto one card.
 *
 * Two things happen at once, and both are deliberate:
 *   1. the member is REMOVED from every card they already held, board-wide (Q11 — one vehicle per
 *      day, and no one twice in a slot), so the result is always a valid end state rather than one
 *      the server will reject;
 *   2. whoever was on the target card is displaced back to the pool, because a card holds one
 *      person. Legacy's drop overwrote in the same way.
 */
export const assignToSlot = (
  rows: readonly BoardRow[],
  vehicleId: string,
  slot: CrewSlot,
  position: number,
  employeeId: string,
): BoardRow[] =>
  rows.map((row) => {
    const next = { ...row };
    // Clear this member wherever they were, including a different card on this same row.
    for (const other of CREW_SLOTS) {
      const field = SLOT_FIELD[other];
      next[field] = next[field].map((id) => (id === employeeId ? null : id));
    }
    if (row.vehicleId === vehicleId) {
      const field = SLOT_FIELD[slot];
      next[field] = next[field].map((id, index) => (index === position ? employeeId : id));
    }
    return next;
  });

/**
 * Take a member off the board entirely — what dropping them back on the pool means.
 *
 * The page used to spell this out inline with a nested ternary over the three field names. That
 * was survivable while a slot was one field; at two cards per slot it would have been a second,
 * divergent implementation of `assignToSlot`'s clearing half.
 */
export const removeFromBoard = (
  rows: readonly BoardRow[],
  employeeId: string,
): BoardRow[] =>
  rows.map((row) => {
    const next = { ...row };
    for (const slot of CREW_SLOTS) {
      const field = SLOT_FIELD[slot];
      next[field] = next[field].map((id) => (id === employeeId ? null : id));
    }
    return next;
  });

/**
 * Drop a CAPTAIN and bring his crew with him.
 *
 * "لما أنقل قائد طاقم على سيارة جديدة يسحب الأخصائيين اللى معاه" — moving a captain moves the crew,
 * because a crew is what was decided, not three independent seats.
 *
 * WHICH specialists are "with him" depends on whether he is alone on the vehicle.
 *
 *   · ONE CAPTAIN → ALL of that vehicle's specialists. There is no other captain they could belong
 *     to, so they are his crew whichever card they sit on, and a whole van moves as a whole van.
 *   · TWO CAPTAINS → only the specialists sharing his CARD POSITION. The board draws each slot as
 *     CREW_SLOT_CAPACITY stacked cards, so the three columns line up into rows on screen: the top
 *     cards are visibly one crew and the bottom cards the other. Taking every specialist here would
 *     drag the OTHER captain's two along with him, which is not a move anybody asked for.
 *
 * It applies only to a captain who is already on a vehicle. From the pool there is nobody "with
 * him" yet, so he arrives alone — dragging one card must not silently move three people who were
 * never placed together.
 *
 * ROUND 23 — «ممنوع ان اعين قائد مكان اخصائى والعكس الا فى حالة انه قائد اخصائى». A companion the
 * slot no longer fits (`fits` — a captain-only kept in a specialist's seat from before the rule)
 * STAYS where he sits: moved, he would take a new seat the save refuses. Everybody else comes along.
 */
export const assignCaptainWithCrew = (
  rows: readonly BoardRow[],
  vehicleId: string,
  position: number,
  employeeId: string,
  fits: (employeeId: string, slot: CrewSlot) => boolean = () => true,
): BoardRow[] => {
  const [from] = slotsHolding(rows, employeeId).filter((held) => held.slot === 'captain');
  let next = assignToSlot(rows, vehicleId, 'captain', position, employeeId);
  if (from === undefined) return next;

  const source = rows.find((row) => row.vehicleId === from.vehicleId);
  if (source === undefined) return next;
  const lone = slotOccupants(source, 'captain').length <= 1;

  for (const slot of ['specialist1', 'specialist2'] as const) {
    const held = slotValue(source, slot, from.position);
    const companions = (lone ? slotOccupants(source, slot) : held === null ? [] : [held]).filter(
      (companion) => fits(companion, slot),
    );
    companions.forEach((companion, index) => {
      // One companion rides on the captain's own card so the crew stays visibly aligned; two fill
      // both cards of the slot, because there is nowhere else for the second to go.
      const at = companions.length === 1 ? position : index;
      // `assignToSlot` already cleared this member wherever they were, so this MOVES them rather
      // than copying: the source card is vacated by the same call that fills the target.
      next = assignToSlot(next, vehicleId, slot, at, companion);
    });
  }
  return next;
};

export const clearSlot = (
  rows: readonly BoardRow[],
  vehicleId: string,
  slot: CrewSlot,
  position: number,
): BoardRow[] =>
  rows.map((row) => {
    if (row.vehicleId !== vehicleId) return { ...row };
    const field = SLOT_FIELD[slot];
    return {
      ...row,
      [field]: row[field].map((id, index) => (index === position ? null : id)),
    };
  });

/** Free-text and time fields on a row — the legacy direction/time/notes columns. */
export const setRowField = (
  rows: readonly BoardRow[],
  vehicleId: string,
  field: 'direction' | 'plannedTime' | 'notes',
  value: string,
): BoardRow[] =>
  rows.map((row) =>
    row.vehicleId === vehicleId ? { ...row, [field]: value === '' ? null : value } : { ...row },
  );

/** Who is still unassigned — the pool the board drags from. */
export const availablePool = (
  members: readonly OperationsCrewMemberDto[],
  rows: readonly BoardRow[],
): OperationsCrewMemberDto[] => {
  const used = new Set(rows.flatMap(rowCrew));
  return members.filter((member) => !used.has(member.employeeId));
};

/**
 * The two pools the legacy board drew side by side — قادة الأطقم and الأخصائيين — each with its
 * own search and its own icon filters.
 *
 * THE SPLIT IS THE `isCaptain` FLAG, exactly as legacy split on `leader`. It is not the HR job
 * title: Operations does not read job titles anywhere, and the flag is what the planner already
 * maintains on the requirements screen. §20 (docs/12-planning/atm-crew-board.md, the owner,
 * 2026-12-06: «وانا اللى احدد مين قائد ومين اخصائى»): the specialists are the ticked «أخصائي», and
 * somebody ticked neither — or with no requirements row at all — is in NEITHER pool until he is
 * ticked (legacy, and this board before §20, put him with the specialists).
 *
 * Which pool a member sits in decides where the planner LOOKS for them. Which SLOT he may take is
 * the contracts' `fitsCrewSlot` since Round 23 («ممنوع ان اعين قائد مكان اخصائى والعكس الا فى حالة
 * انه قائد اخصائى»): the standing crew's drop asks it, and so does its save.
 */
export const POOL_KINDS = ['captains', 'specialists'] as const;
export type PoolKind = (typeof POOL_KINDS)[number];

export const poolKindOf = (member: OperationsCrewMemberDto): PoolKind | null =>
  member.requirements?.isCaptain === true
    ? 'captains'
    : member.requirements?.isSpecialist === true
      ? 'specialists'
      : null;

/**
 * Both pools at once, each in the order the server sent (captains-first, then by code) — but for
 * the captain-specialists, who close the captains' pool. «لو قائد واخصائى يبقى فى القايمة بتاعت
 * القائد بس يكونوا فى الاخر» (Round 23, the day's board's own order): the planner looks for a
 * captain first, and one who is also a specialist is the fallback. Never in the specialists' pool.
 */
export const splitPool = (
  members: readonly OperationsCrewMemberDto[],
): Record<PoolKind, OperationsCrewMemberDto[]> => {
  const pools: Record<PoolKind, OperationsCrewMemberDto[]> = { captains: [], specialists: [] };
  const duals: OperationsCrewMemberDto[] = [];
  for (const member of members) {
    const kind = poolKindOf(member);
    if (kind === null) continue;
    if (crewRoleOf(member.requirements) === 'dual') duals.push(member);
    else pools[kind].push(member);
  }
  pools.captains.push(...duals);
  return pools;
};

/**
 * The legacy pool's requirement filters (tashghela.ejs:1114-1142 — the icons doubled as filter
 * buttons). They narrow WHAT IS SHOWN and nothing else: an unfiltered member is still assignable,
 * because these flags gate nothing (approved decision). Only the two ROLE flags decide anything —
 * which slot a person may take (Round 23, `fitsCrewSlot`).
 */
export type RequirementFilter =
  | 'hasWeapon'
  | 'hasSignature'
  | 'hasLicense'
  // The temporary licence is a filter of its own, not a shade of `hasLicense`: "who is carrying a
  // TEMPORARY practising licence today" is exactly the question a planner asks before a run.
  | 'hasTemporaryLicense'
  | 'isCaptain';

export const filterPool = (
  members: readonly OperationsCrewMemberDto[],
  active: readonly RequirementFilter[],
  search: string,
): OperationsCrewMemberDto[] => {
  const needle = search.trim().toLowerCase();
  return members.filter((member) => {
    if (
      needle !== '' &&
      !member.fullNameAr.toLowerCase().includes(needle) &&
      !member.code.toLowerCase().includes(needle)
    ) {
      return false;
    }
    // AND across active filters, matching the legacy buttons' cumulative behaviour. Through
    // `memberHolds`, because «سلاح» is the Security register's answer and not a tick of
    // Operations' own (SEC-4b) — and a member with no requirements row can still hold a licence.
    return active.every((flag) => memberHolds(member, flag));
  });
};

/**
 * A board row is worth saving when any of its fields differs from what the server sent. Unchanged
 * rows are dropped so the save is a no-op for them — the crew service treats an identical row as
 * no write, no audit, no event, and sending them anyway would only obscure that.
 *
 * Slots compare on their OCCUPANTS, not their cells: moving the only captain from the lower card
 * to the upper one changes no crew, and marking that row changed would send a write the server
 * would correctly recognise as nothing and discard — after taking a version bump for it.
 */
const sameOccupants = (a: readonly string[], b: readonly string[]): boolean =>
  a.length === b.length && a.every((id, index) => id === b[index]);

export const changedRows = (
  next: readonly BoardRow[],
  original: readonly BoardRow[],
): BoardRow[] => {
  const before = new Map(original.map((row) => [row.vehicleId, row]));
  return next.filter((row) => {
    const was = before.get(row.vehicleId);
    if (was === undefined) return true;
    return (
      CREW_SLOTS.some((slot) => !sameOccupants(slotOccupants(was, slot), slotOccupants(row, slot))) ||
      was.direction !== row.direction ||
      was.plannedTime !== row.plannedTime ||
      was.notes !== row.notes
    );
  });
};

/**
 * The payload the crew-board endpoint takes. Sent as the COMPLETE plan for the changed rows —
 * the service upserts per (day, vehicle), so a row's absence means "leave it alone", not "clear
 * it". Clearing is expressed by sending the row with empty slots.
 */
export const toPlanRows = (rows: readonly BoardRow[]) =>
  rows.map((row) => ({
    vehicleId: row.vehicleId,
    captainEmployeeIds: slotOccupants(row, 'captain'),
    specialist1EmployeeIds: slotOccupants(row, 'specialist1'),
    specialist2EmployeeIds: slotOccupants(row, 'specialist2'),
    direction: row.direction,
    plannedTime: row.plannedTime,
    notes: row.notes,
  }));
