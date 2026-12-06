// Round 23 — who may take which slot, for both crew saves (the day's board and the standing crew).
//
// THE OWNER: «ممنوع ان اعين قائد مكان اخصائى والعكس الا فى حالة انه قائد اخصائى» — forbidden to put a
// captain in a specialist's slot or a specialist in the captain's, EXCEPT a captain-specialist, who
// may go anywhere. It replaces the Round-20 default the owner never asked for («a red specialist in
// a captain slot is marked, not refused») and the approved decision that requirement flags gate
// nothing — for the two ROLE flags only: «قائد» and «أخصائي». The other eight still gate nothing.
//
// ONE DEFINITION. What a person's flags make him (`crewRoleOf`) and which slot that role fits
// (`fitsCrewSlot`) live in the contracts, so the board that colours him, routes his drop and offers
// him in a slot's list cannot disagree with the save that refuses him.
//
// §20 (docs/12-planning/atm-crew-board.md) — THE ROLE IS ONLY THE ONE MARKED. The owner, 2026-12-06:
// «وانا اللى احدد مين قائد ومين اخصائى». Somebody marked neither «قائد» nor «أخصائي» on «كشف الأطقم»
// — or with no requirements row — is on neither column of the board and takes NO slot newly
// (`crewMarksFitSlot`): `NOT_A_CAPTAIN` in the captain's, `NOT_A_SPECIALIST` in a specialist's.
// Before §20 he was read as a specialist (`crewRoleOf`, the answer legacy gave an employee nobody
// ticked) and a specialist's slot took him.
//
// ONLY A NEW SEAT IS CHECKED. Somebody already in that SAME slot of that SAME row before the save —
// seated before this rule, or before somebody changed his flags on «متطلبات الطاقم» — passes, as a
// row keeps a type that was archived after it was chosen and a person HR marked absent after he was
// planned. The planner can still save the row's other changes, and takes him out when he chooses;
// the board marks the seat. Moving him to another slot, or onto another row, is a new seat.
import {
  ErrorCodes,
  OPERATIONS_CREW_SLOTS,
  crewMarksFitSlot,
  type OperationsCrewSlot,
} from '@ecms/contracts';
import { AppError } from '../../../shared/errors';
import { operationsCrewRequirementsRepository } from './crew-requirements.repository';

/** A slot's field, on the save's rows and on the stored rows alike. */
export const CREW_SLOT_FIELD = {
  captain: 'captainEmployeeIds',
  specialist1: 'specialist1EmployeeIds',
  specialist2: 'specialist2EmployeeIds',
} as const satisfies Record<OperationsCrewSlot, string>;

/** A row of either save, as far as its slots go. */
export type CrewSlotsRow = {
  [field in (typeof CREW_SLOT_FIELD)[OperationsCrewSlot]]?: string[] | undefined;
};

/** A person's two role marks on «كشف الأطقم». */
export interface CrewMarks {
  isCaptain: boolean;
  isSpecialist: boolean;
}

/**
 * The role marks of a save's people, in ONE read of the requirements. Nobody in the answer — no
 * requirements row — is marked neither: he fits no slot newly (§20). Keyed by the id in lower case
 * (a stored id's own spelling); `refuseWrongSlots` asks it in lower case, since `objectId()` takes
 * an id sent in capitals and the two CIT saves do not lower-case theirs (code review of §20, 2).
 */
export const crewRolesOf = async (
  employeeIds: readonly string[],
): Promise<Map<string, CrewMarks>> => {
  const rows = await operationsCrewRequirementsRepository.findByEmployees(employeeIds);
  return new Map(
    rows.map((row) => [
      String(row.employeeId).toLowerCase(),
      { isCaptain: row.isCaptain === true, isSpecialist: row.isSpecialist === true },
    ]),
  );
};

/**
 * Refuse the first person a save NEWLY puts in a slot his marks do not fit (`crewMarksFitSlot`:
 * Round 23 on his role, and nobody marked neither — §20) — a coded 422 naming him (`NOT_A_CAPTAIN`
 * in the captain's slot, `NOT_A_SPECIALIST` in a specialist's) and the row by its place in the save
 * (`ROW_INDEX`), so the board rings his chip on that row. `held(index, slot)` is who sat in that
 * slot of that row before the save: they pass unchecked (see the head).
 */
export const refuseWrongSlots = (
  rows: readonly CrewSlotsRow[],
  marks: ReadonlyMap<string, CrewMarks>,
  held: (index: number, slot: OperationsCrewSlot) => readonly string[],
): void => {
  rows.forEach((row, index) => {
    for (const slot of OPERATIONS_CREW_SLOTS) {
      // One person whatever the case of his id: the stored ids and the marks' keys are lower case.
      const already = new Set(held(index, slot).map((id) => id.toLowerCase()));
      for (const employeeId of row[CREW_SLOT_FIELD[slot]] ?? []) {
        const id = employeeId.toLowerCase();
        if (already.has(id) || crewMarksFitSlot(marks.get(id), slot)) continue;
        const asCaptain = slot === 'captain';
        throw new AppError(
          ErrorCodes.OPERATIONS_CREW_MEMBER_WRONG_SLOT,
          422,
          asCaptain
            ? `employee ${employeeId} is not marked a captain and cannot take a captain's slot`
            : `employee ${employeeId} is not marked a specialist and cannot take a specialist's slot`,
          {
            details: [
              {
                field: 'employeeId',
                code: asCaptain ? 'NOT_A_CAPTAIN' : 'NOT_A_SPECIALIST',
                message: employeeId,
              },
              { field: 'rows', code: 'ROW_INDEX', message: String(index) },
            ],
          },
        );
      }
    }
  });
};
