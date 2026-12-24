// A standing row as the standing save compares it, the audit records it and the page answers it
// (docs/12-planning/atm-crew-board.md §22.7.3, SC-18) — the day row's shape (crew/crew-snapshot.ts)
// without the branch, the date and the pair token.
import {
  canonicalCrewRowColour,
  type AtmCrewShift,
  type AtmStandingRowDto,
  type OperationsCrewRowColourSetting,
} from '@ecms/contracts';
import { createHash } from 'node:crypto';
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

/** The audited snapshot (SC-18): the crew it is of (§26) and the row's facts — no branch, no date. */
export const atmStandingSnapshot = (doc: AtmStandingCrewDoc): Record<string, unknown> => ({
  ordinal: doc.ordinal ?? 'first',
  ...atmStandingRowFacts(doc),
});

/** The page's view of a saved standing row. */
export const toAtmStandingRowDto = (doc: AtmStandingCrewDoc): AtmStandingRowDto => ({
  id: String(doc._id),
  ...atmStandingRowFacts(doc),
  createdAt: doc.createdAt.toISOString(),
});

/**
 * The page's `rowsStamp` (second code review of §22): the live standing rows of the page's vans,
 * each one's id and write count (`__v`, moved by every write and soft delete of the repository),
 * in id order, digested. The read answers it and the save compares it, both over `liveForVehicles`
 * of the vans read: a row created, changed or deleted between the two — by another page while Fleet
 * had its van there — changes it.
 */
export const atmStandingRowsStamp = (docs: readonly AtmStandingCrewDoc[]): string =>
  createHash('sha256')
    .update(
      docs
        .map((doc) => `${String(doc._id)}:${String(doc.__v)}`)
        .sort()
        .join('\n'),
    )
    .digest('hex');
