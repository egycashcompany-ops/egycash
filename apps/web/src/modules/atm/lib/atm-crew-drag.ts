// «لوحة تشغيلة الصراف الآلي» — what a drop does (docs/12-planning/atm-crew-board.md §10.10). The DOM
// half, the drag's data and the board's one drop target are the CIT board's generic half
// (`operations/lib/crew-drag.ts`: `beginDrag`, `droppedMember`, `targetAt`, `acceptsDragOver`); the
// rule is the ATM board's own, and answers in CIT's `DropDecision`, so `CrewPlanSlot` draws it as is:
//   · B1 «القادة واحد بس و أخصائي 1 يبقى 1 بس و أخصائي 2 يبقى 1 بس» — a filled slot refuses, never
//     displaces (DA-5);
//   · B2 «وممكن احط اخصائى مكان القائد لكن العكس لا» — a leader aimed at a specialist's slot is
//     refused («لا يُعيَّن قائد في خانة أخصائي»), and so (§21) is a reserve («خانة القائد بس»; the
//     page says it in his words); a specialist may take the leader's slot, when aimed at it: a drop
//     on the row never puts a specialist in charge unasked (DA-6) — a reserve's lands in «القائد»;
//   · away that day (DA-17) — refused onto any row but his own;
//   · §20 — no role recorded on «القادة والأخصائيون» (`recorded` false): the save refuses him in any
//     slot he does not hold (`NO_ROLE`; D7's specialist is only for a seat already held), so every
//     other slot, of his row or another, refuses him (`noRole`);
//   · seated here and no longer of the crew — HR moved him, or «ليس ضمن التشغيلة» (§26): the same, in
//     words of its own (`notCrew`), as the save refuses him (`NOT_CREW`);
//   · a chip dragged from a seat and dropped on a pool frees THAT seat; a chip from a pool stays.
import { atmCrewSlotFits, type AtmCrewRole } from '@ecms/contracts';
import { type DropDecision, type DropTarget } from '../../operations/lib/crew-drag';
import { type CrewAway, type CrewSlot } from '../../operations/lib/crew-plan';
import { ATM_SLOT_CAPACITY, ATM_SLOT_OF, atmSeatsOf, type AtmPlanRow } from './atm-crew-plan';

/** A seat a chip came from — the one a drag (or a pick-up) moves him off. */
export interface AtmSeat {
  key: string;
  slot: CrewSlot;
}

/**
 * DA-6 — a drop on the row: a specialist to «أخصائي 1», then «2»; a leader, or (§21) a reserve, to
 * the leader's slot.
 */
export const atmRowDropSlots = (role: AtmCrewRole): readonly CrewSlot[] =>
  role === 'specialist' ? ['specialist1', 'specialist2'] : ['captain'];

/**
 * The drop's decision — the drag's, a pick from a slot's list, and «ضع هنا» alike (§10.10):
 *   · a pool → `free` when the chip came from a seat (`from`), else `stay`;
 *   · no longer of the crew → `refuse 'notCrew'` anywhere but a slot he holds (`stay`);
 *   · away → `refuse` (absent / on leave), unless he moves within a row he sits on;
 *   · §20, no role recorded → `refuse 'noRole'` anywhere but a slot he holds (`stay`);
 *   · a slot → `stay` where he already is, `refuse 'notSpecialist'` for a leader or (§21) a reserve
 *     aimed at a specialist's slot (B2), `refuse 'full'` when it holds somebody (B1), else `place`;
 *   · the row → DA-6's slots in order, `stay` for somebody already on it, `refuse` when they are full.
 */
export const atmResolveDrop = (
  rows: readonly AtmPlanRow[],
  target: DropTarget,
  employeeId: string,
  role: AtmCrewRole,
  away: CrewAway | null,
  from: AtmSeat | null,
  recorded = true,
  ofCrew = true,
): DropDecision => {
  const seats = atmSeatsOf(rows, employeeId);
  if (target.kind === 'pool') {
    const seated = from !== null && seats.some((s) => s.key === from.key && s.slot === from.slot);
    return seated ? { kind: 'free' } : { kind: 'stay' };
  }
  const onRow = seats.some((seat) => seat.key === target.key);
  const stays = seats.some(
    (seat) => seat.key === target.key && (target.kind === 'row' || seat.slot === target.slot),
  );
  if (!ofCrew && !stays) {
    return {
      kind: 'refuse',
      key: target.key,
      slots: target.kind === 'slot' ? [target.slot] : atmRowDropSlots(role),
      reason: 'notCrew',
    };
  }
  if (away !== null && !onRow) {
    return {
      kind: 'refuse',
      key: target.key,
      slots: target.kind === 'slot' ? [target.slot] : atmRowDropSlots(role),
      reason: away,
    };
  }
  const row = rows.find((candidate) => candidate.key === target.key);
  if (target.kind === 'slot') {
    if (row?.slots[target.slot].includes(employeeId) === true) return { kind: 'stay' };
    if (!recorded) {
      return { kind: 'refuse', key: target.key, slots: [target.slot], reason: 'noRole' };
    }
    if (!atmCrewSlotFits(role, ATM_SLOT_OF[target.slot])) {
      return { kind: 'refuse', key: target.key, slots: [target.slot], reason: 'notSpecialist' };
    }
    if (row === undefined || row.slots[target.slot].length >= ATM_SLOT_CAPACITY) {
      return { kind: 'refuse', key: target.key, slots: [target.slot], reason: 'full' };
    }
    return { kind: 'place', key: target.key, slot: target.slot };
  }
  if (onRow) return { kind: 'stay' };
  const slots = atmRowDropSlots(role);
  if (!recorded) return { kind: 'refuse', key: target.key, slots, reason: 'noRole' };
  const open =
    row === undefined
      ? undefined
      : slots.find((slot) => row.slots[slot].length < ATM_SLOT_CAPACITY);
  return open === undefined
    ? {
        kind: 'refuse',
        key: target.key,
        slots,
        reason: role === 'specialist' ? 'specialistsFull' : 'captainFull',
      }
    : { kind: 'place', key: target.key, slot: open };
};
