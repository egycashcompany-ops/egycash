// A replenishment operation — legacy `atm_rep_log` (models/atm_rep_log.js).
//
// The machine fields are a SNAPSHOT taken at open (contad_app.js:679-699 copies bank/mach_id/
// name/zone/area verbatim) — id + snapshot, the gold-port rule: the id links, the snapshot is the
// record a closed day keeps saying. `closedAt: null` IS the open state; the legacy `end: 0|1`
// maps onto it and the vestigial `status` (always 0, :693) is not carried (port doc GAP G3).
// `service_type` existed on the legacy schema and was written '' by every replenishment path
// (:691) — not carried either.
import { Schema, model, type Types } from 'mongoose';
import { baseFields, baseSchemaOptions, type BaseDocFields } from '../../../shared/base/base.model';
import {
  BRANCH_OPEN_BOARD_INDEX_NAME,
  OPEN_BOARD_INDEX_NAME,
  branchOpenBoardIndexKeys,
  openBoardIndexFilter,
  openBoardIndexKeys,
} from '../shared/open-board-index';
import {
  BRANCH_DONE_RANGE_INDEX_NAME,
  branchDoneRangeIndexKeys,
  DONE_RANGE_INDEX_NAME,
  doneRangeIndexFilter,
  doneRangeIndexKeys,
} from '../shared/done-board-index';

export interface AtmReplenishmentDoc extends BaseDocFields {
  branchId: Types.ObjectId;
  machineId: Types.ObjectId;
  machineCode: string;
  bankName: string;
  machineName: string;
  zone: string;
  area: string;
  openedAt: Date;
  /**
   * The Cairo day of `openedAt` (`YYYY-MM-DD`), written with it — the key the owner's per-day rule
   * was held by until it was lifted (OD-1b, shared/open-operation.ts). Null on a row stored before
   * the field existed.
   */
  openDay: string | null;
  closedAt: Date | null;
  scheduleTime: string | null;
  /** Legacy `leader` — free text on replenishments, written by the edit cascade. */
  leaderName: string | null;
  openedById: Types.ObjectId | null;
  openedByName: string | null;
  /** Legacy `ops_emp2`. A reopen clears `closedAt` ONLY — these survive, as legacy left them. */
  closedById: Types.ObjectId | null;
  closedByName: string | null;
  /**
   * The legacy history run that copied this row from the old system (migration/legacy-history.ts,
   * 2026-11-25); null on every row made in ECMS. It marks the row as a copy, keeps copies out of the
   * cutover the screen suggests, and is what that run's undo removes.
   */
  legacyImportRunId: Types.ObjectId | null;
}

const replenishmentSchema = new Schema<AtmReplenishmentDoc>(
  {
    branchId: { type: Schema.Types.ObjectId, required: true },
    machineId: { type: Schema.Types.ObjectId, required: true },
    machineCode: { type: String, required: true },
    bankName: { type: String, required: true },
    machineName: { type: String, required: true },
    // NOT `required`: every live write stores '' (the legacy wrote '' on every path,
    // contad_app.js:2443) and Mongoose's String required-validator rejects an empty string,
    // so `required: true` here made every ATM insert fail validation. `default: ''` already
    // guarantees a string, which is what the `zone: string` interface promises.
    zone: { type: String, default: '' },
    area: { type: String, required: true },
    openedAt: { type: Date, required: true },
    openDay: { type: String, default: null },
    closedAt: { type: Date, default: null },
    scheduleTime: { type: String, default: null },
    leaderName: { type: String, default: null },
    openedById: { type: Schema.Types.ObjectId, default: null },
    openedByName: { type: String, default: null },
    closedById: { type: Schema.Types.ObjectId, default: null },
    closedByName: { type: String, default: null },
    legacyImportRunId: { type: Schema.Types.ObjectId, default: null },
    ...baseFields,
  },
  baseSchemaOptions,
);

// The open board reads open rows by branch (sorted by area); the done page reads a closedAt day
// range; the leader cascade selects open rows of one area inside a time window.
replenishmentSchema.index({ branchId: 1, closedAt: 1, area: -1 }, { name: 'ix_branch_open_area' });
replenishmentSchema.index({ branchId: 1, closedAt: -1 }, { name: 'ix_branch_closed' });
// The copies one legacy history run made (migration/legacy-history.service.ts): what its source's undo
// removes, in batches, and what the suggested cutover leaves out. Every row made in ECMS (null) is
// outside it.
replenishmentSchema.index(
  { legacyImportRunId: 1 },
  {
    name: 'ix_legacy_import_run',
    partialFilterExpression: { legacyImportRunId: { $type: 'objectId' } },
  },
);
// The done pages' range in their own order (shared/done-board-index.ts): without it every done
// read sorted the whole range in memory — the hang of 2026-11-25. Built at boot by atm-indexes.ts.
replenishmentSchema.index(doneRangeIndexKeys(), {
  name: DONE_RANGE_INDEX_NAME,
  partialFilterExpression: doneRangeIndexFilter(),
});
replenishmentSchema.index(branchDoneRangeIndexKeys(), {
  name: BRANCH_DONE_RANGE_INDEX_NAME,
  partialFilterExpression: doneRangeIndexFilter(),
});
replenishmentSchema.index({ branchId: 1, area: 1, openedAt: 1 }, { name: 'ix_branch_area_opened' });
// The open board read whole (`listOpenBoard`, GET /atm/{kind}/board), the paged open list and
// the dropdowns: the open, live rows keyed by open time, read from the work day's floor up (06:00
// Cairo, 2026-12-09) — so the open rows of past work days, hidden but still open, are never walked.
// For a caller with NO branch filter — an organization-wide reader on «كل الشركة»; without an index
// of its own it scanned the whole log, closed history included (the Atlas «Scanned Objects /
// Returned» alert). Partial on exactly the board's own predicate. It and the branch one below
// replace the board-order `ix_open_board` / `ix_branch_open_board`, which the boot index step
// (atm-indexes.ts) drops (shared/open-board-index.ts says why) and which builds these in production
// from this declaration.
replenishmentSchema.index(openBoardIndexKeys(), {
  name: OPEN_BOARD_INDEX_NAME,
  partialFilterExpression: openBoardIndexFilter(),
});
// The same rows for a branch reader, led by the branch: one range per branch in scope.
replenishmentSchema.index(branchOpenBoardIndexKeys(), {
  name: BRANCH_OPEN_BOARD_INDEX_NAME,
  partialFilterExpression: openBoardIndexFilter(),
});
// Open rows by code and open time — the index the per-day rule's question ("is this code open on
// that day?", `openMachineCodes` in shared/operation-log.repository.ts) ran on while the rule held
// replenishments. Since OD-1b (2026-11-01) a machine may have several open replenishments and no
// live path asks that of this log; the index is kept (it is small, partial on open rows, and
// dropping it would change an existing database for nothing). No unique index holds one open row
// per machine and day any more — atm-indexes.ts drops the one an older database built.
replenishmentSchema.index(
  { machineCode: 1, openedAt: 1 },
  { name: 'ix_open_code_opened', partialFilterExpression: { closedAt: null, isDeleted: false } },
);

export const AtmReplenishmentModel = model<AtmReplenishmentDoc>(
  'AtmReplenishment',
  replenishmentSchema,
  'atm_replenishments',
);
