// A standing row as the standing save compares it, the audit records it and the page answers it
// (docs/12-planning/atm-crew-board.md §22.7.3, SC-18) — the day row's shape (crew/crew-snapshot.ts)
// without the branch, the date and the pair token.
import {
  canonicalCrewRowColour,
  type AtmCrewShift,
  type AtmStandingRowDto,
  type OperationsCrewRowColourSetting,
} from '@ecms/contracts';
import { type Types } from 'mongoose';
import { type AtmStandingCrewDoc } from './standing-crew.model';

const idOf = (id: Types.ObjectId | null | undefined): string | null =>
  id == null ? null : String(id);

/**
 * A standing row's facts — what a save writes and compares. Its KEY ORDER is the order the save
 * builds a row's next state in: the two are compared as JSON, so an unchanged row stays unwritten
 * and unaudited.
 */
export interface AtmStandingRowFacts {
  vehicleId: string;
  shift: AtmCrewShift;
  sectorId: string | null;
  direction: string | null;
  plannedTime: string | null;
  shiftTypeId: string | null;
  rowColour: OperationsCrewRowColourSetting | null;
  leaderEmployeeId: string | null;
  specialist1EmployeeId: string | null;
  specialist2EmployeeId: string | null;
}

export const atmStandingRowFacts = (doc: AtmStandingCrewDoc): AtmStandingRowFacts => ({
  vehicleId: String(doc.vehicleId),
  shift: doc.shift,
  sectorId: idOf(doc.sectorId),
  direction: doc.direction ?? null,
  plannedTime: doc.plannedTime ?? null,
  shiftTypeId: idOf(doc.shiftTypeId),
  // SC-3: read as the day rows' colour is — a stored 'none' stays «بدون لون».
  rowColour: canonicalCrewRowColour(doc.rowColour),
  leaderEmployeeId: idOf(doc.leaderEmployeeId),
  specialist1EmployeeId: idOf(doc.specialist1EmployeeId),
  specialist2EmployeeId: idOf(doc.specialist2EmployeeId),
});

/** The audited snapshot (SC-18): the row's facts — no branch, no date, no pair token. */
export const atmStandingSnapshot = (doc: AtmStandingCrewDoc): Record<string, unknown> => ({
  ...atmStandingRowFacts(doc),
});

/** The page's view of a saved standing row. */
export const toAtmStandingRowDto = (doc: AtmStandingCrewDoc): AtmStandingRowDto => ({
  id: String(doc._id),
  ...atmStandingRowFacts(doc),
  createdAt: doc.createdAt.toISOString(),
});
