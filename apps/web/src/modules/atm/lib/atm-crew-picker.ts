// «لوحة تشغيلة الصراف الآلي» — the list a slot opens (docs/12-planning/atm-crew-board.md §10.10, P3):
// handed to the CIT board's `CrewSlotPicker` as its `offer`, in place of CIT's `slotPickList` and
// `slotRoles`. It decides nothing of its own: whether somebody may go there is `atmResolveDrop`'s
// answer for a drop aimed at the slot, and the pick runs the drop's `placeAtm`.
//
// WHO IT LISTS — B2 «وممكن احط اخصائى مكان القائد لكن العكس لا»: «القائد» lists the leaders, then the
// specialists, then (§21, RT-12) the reserves — «فى الاخر خالص» read literally, G-30; «أخصائي 1» and
// «أخصائي 2» the specialists only («خانة القائد بس»). The role is the page's own reading (`roleOf`),
// which tells a reserve from a leader — the adapted member cannot. Cut into the picker's three parts:
//   · FREE — no seat that clashes with the row's shift (a seat in the other shift is no clash:
//     «ممكن حد يتكرر الصبح وبليل عادى»);
//   · ON THE BOARD — a seat in the row's shift (another row, or another slot of this one): picking
//     him moves him;
//   · AWAY that day — listed last, closed.
// Whoever already sits in this very slot is not offered, nor (§20) anybody whose role is not
// recorded on «القادة والأخصائيون».
import {
  atmCrewSlotFits,
  atmShiftsClash,
  isCrewRoleMarked,
  type AtmCrewRole,
  type OperationsCrewMemberDto,
} from '@ecms/contracts';
import {
  awayOf,
  matchesPoolQuery,
  type CrewRole,
  type CrewSlot,
} from '../../operations/lib/crew-plan';
import { type PickOption, type PickSection } from '../../operations/lib/crew-picker';
import { atmResolveDrop } from './atm-crew-drag';
import { ATM_SLOT_OF, atmSeatsOf, type AtmPlanRow } from './atm-crew-plan';

/**
 * The roles a slot's list offers, in its order (CIT's role names, as the picker words them). The
 * reserves at the end of «القائد»'s list are said by P3's `extraLast`, which the page sets (§21).
 */
export const atmSlotRoles = (slot: CrewSlot): readonly CrewRole[] =>
  slot === 'captain' ? ['captain', 'specialist'] : ['specialist'];

const SECTION_RANK: Readonly<Record<PickSection, number>> = { free: 0, seated: 1, away: 2 };

/** The order of the roles inside each part: the leaders, the specialists, then the reserves. */
const ROLE_RANK: Readonly<Record<AtmCrewRole, number>> = { leader: 0, specialist: 1, reserve: 2 };

/**
 * The list one slot opens — the branch's crew (`atmCrewMember`s) who fit it, by part, the leaders
 * before the specialists, and the reserves last, in each — narrowed by the search (name or code,
 * folded: the pools' own). `free` — «متاح N» — counts those who fit and sit on no row and are not
 * away, whatever the search. `roleOf` — the page's ATM role of a person.
 */
export const atmSlotPickList = (
  members: readonly OperationsCrewMemberDto[],
  rows: readonly AtmPlanRow[],
  target: { key: string; slot: CrewSlot },
  search: string,
  roleOf: (employeeId: string) => AtmCrewRole,
): { options: PickOption[]; free: number } => {
  const row = rows.find((candidate) => candidate.key === target.key);
  if (row === undefined) return { options: [], free: 0 };
  // §20: nobody whose role is not recorded on «القادة والأخصائيون» (no mark, `atmCrewMember`).
  const fitting = members.filter(
    (member) =>
      isCrewRoleMarked(member.requirements) &&
      atmCrewSlotFits(roleOf(member.employeeId), ATM_SLOT_OF[target.slot]),
  );
  const options = fitting
    .filter((member) => matchesPoolQuery(member, { search, flags: [] }))
    .filter((member) => !row.slots[target.slot].includes(member.employeeId))
    .map((member): PickOption => {
      const role = roleOf(member.employeeId);
      const away = awayOf(member);
      const clash = atmSeatsOf(rows, member.employeeId).find((seat) =>
        atmShiftsClash(seat.shift, row.shift),
      );
      const decision = atmResolveDrop(
        rows,
        { kind: 'slot', key: target.key, slot: target.slot },
        member.employeeId,
        role,
        away,
        null,
      );
      return {
        member,
        section: away !== null ? 'away' : clash !== undefined ? 'seated' : 'free',
        seat: clash === undefined ? null : { key: clash.key, slot: clash.slot },
        away,
        pickable: decision.kind === 'place',
      };
    });
  const roleRank = (option: PickOption): number => ROLE_RANK[roleOf(option.member.employeeId)];
  // Stable: the server's order (leaders first, then the Arabic name) kept inside each part and role.
  const sorted = [...options].sort(
    (a, b) => SECTION_RANK[a.section] - SECTION_RANK[b.section] || roleRank(a) - roleRank(b),
  );
  const free = fitting.filter(
    (member) => atmSeatsOf(rows, member.employeeId).length === 0 && awayOf(member) === null,
  ).length;
  return { options: sorted, free };
};
