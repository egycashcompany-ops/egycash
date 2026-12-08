// An ATM crew row as the save compares it, the audit records it and the board answers it
// (docs/12-planning/atm-crew-board.md §8.6, §8.7, §11.3).
import {
  canonicalCrewRowColour,
  type AtmCrewRowDto,
  type AtmCrewShift,
  type OperationsCrewRowColourSetting,
} from '@ecms/contracts';
import { type Types } from 'mongoose';
import { type AtmCrewAssignmentDoc } from './crew-assignment.model';

const idOf = (id: Types.ObjectId | null | undefined): string | null =>
  id == null ? null : String(id);

/**
 * A row's facts — what a save writes and compares. Its KEY ORDER is the order the save builds a
 * row's next state in: the two are compared as JSON to tell a change from a no-op, so an unchanged
 * row stays unwritten and unaudited.
 */
export interface AtmCrewRowFacts {
  vehicleId: string | null;
  shift: AtmCrewShift;
  sectorId: string | null;
  direction: string | null;
  plannedTime: string | null;
  shiftTypeId: string | null;
  rowColour: OperationsCrewRowColourSetting | null;
  leaderEmployeeId: string | null;
  specialist1EmployeeId: string | null;
  specialist2EmployeeId: string | null;
  /** Rev 5 — a van-less row's pair token, or null. */
  pairToken: string | null;
}

export const atmCrewRowFacts = (doc: AtmCrewAssignmentDoc): AtmCrewRowFacts => ({
  vehicleId: idOf(doc.vehicleId),
  shift: doc.shift,
  sectorId: idOf(doc.sectorId),
  direction: doc.direction ?? null,
  plannedTime: doc.plannedTime ?? null,
  shiftTypeId: idOf(doc.shiftTypeId),
  rowColour: canonicalCrewRowColour(doc.rowColour),
  leaderEmployeeId: idOf(doc.leaderEmployeeId),
  specialist1EmployeeId: idOf(doc.specialist1EmployeeId),
  specialist2EmployeeId: idOf(doc.specialist2EmployeeId),
  // `?? null`: a row saved before rev 5 has no field, and a lean read gives undefined — which the
  // JSON no-op test would read as a change, writing every untouched old row on its first save.
  pairToken: doc.pairToken ?? null,
});

/** The audited snapshot (§11.3): where the row is filed, its day, then its facts. */
export const atmCrewSnapshot = (doc: AtmCrewAssignmentDoc): Record<string, unknown> => ({
  branchId: String(doc.branchId),
  date: doc.date,
  ...atmCrewRowFacts(doc),
});

/** The board's view of a saved row. */
export const toAtmCrewRowDto = (doc: AtmCrewAssignmentDoc): AtmCrewRowDto => ({
  id: String(doc._id),
  ...atmCrewRowFacts(doc),
  createdAt: doc.createdAt.toISOString(),
});
