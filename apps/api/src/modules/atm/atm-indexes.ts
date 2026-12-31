// Building the indexes the ATM schemas declare — the deploy step ADR-005 promises (DEC-26), copied
// from the Fleet pattern (modules/fleet/fleet-indexes.ts) rather than imported: ATM imports no
// other module except through its two read boundaries, `fleet-boundary.ts` (the crew board's vans)
// and `operations-boundary.ts` (the crew board's catalogs), each lint-fenced
// (docs/12-planning/atm-crew-board.md §2.3).
//
// `autoIndex` is off outside development (infrastructure/database/mongo.ts), so without this step
// none of these would exist in production — above all `ux_open_period_per_code`, the race-proof half
// of D6 ("one open period per machine code, company-wide"), `ux_import_row`, the import's
// idempotency, and `ux_one_running`, one import at a time. Building them at boot also brings each
// collection into being BEFORE its first insert, which otherwise happens inside a transaction.
//
// The two operation logs joined the list with the owner's rule (2026-10-13, port doc OD-1), whose
// unique indexes held "a machine is never open twice on one day". The rule is lifted — for
// replenishments 2026-11-01 (OD-1b), for maintenance 2026-11-02 (OD-1c) — and those indexes are
// retired below. The logs stay on the list for their other indexes, among them the maintenance
// log's `ux_maintenance_per_mail_ticket` (one live maintenance per mail ticket, what keeps two
// concurrent accepts of one mail from opening two). An operation log's duplicate report names the
// collection and the counts ONLY (`rowsInLog: false`): an operation row is somebody's work record,
// and nothing of it belongs in a boot log.
//
// RETIRED INDEXES ARE DROPPED — the one thing this step removes, and only by name from the list
// below. The rule's first form was any-day (`ux_open_*_per_code`); a database that built it would
// go on refusing a machine left open yesterday, which is exactly what the owner withdrew (OD-1a).
// Its per-day form (`ux_open_*_per_code_day`) goes the same way: kept, it would refuse a second
// open operation of a machine that day — the replenishment one since OD-1b, the maintenance one
// since OD-1c. So do the open boards' board-order indexes (`ix_open_board`, `ix_branch_open_board`)
// since the boards' work-day floor (2026-12-09): they hold every open row of every day, and kept
// beside the day-keyed ones that replace them the planner would read a large board through them,
// hidden backlog and all (shared/open-board-index.ts). So does the register's sparse
// `ix_combination_keyId` (2026-12): the rotation sweep's `$ne` could never use it, and the partial
// `ix_sealed_combination_key` replaces it (register.model.ts). Dropping an index removes no document.
//
// The drops run BEFORE the builds, at every api and worker boot. On a deploy the pre-deploy sync
// (`db:sync-indexes`, in apply mode) builds a replacement before the api boots, but the worker has
// no pre-deploy step and may boot first: it then drops the old index and builds the new one
// straight after. That order is acceptable only while the old index serves nothing the new one
// does not, as with the register's sweep index, which served nothing at all. An api and a worker
// booting together may both try one drop; the later one finds the index gone (IndexNotFound) and
// takes it as dropped, not as a failure.
//
// The machine map's three collections joined the first group (docs/12-planning/atm-map-zones.md
// §3.4): their keys are ids, never a K or S value, and building them here also brings each one into
// being before its first insert, which otherwise happens inside the zone save's transaction.
//
// The settlements' ten collections joined too (docs/12-planning/atm-settlements-phase1.md §4.10):
// layouts, their versions, standard loads, plans, routes, import runs and the Note counters in the
// first group (ids, codes, dates and counter keys); plan lines, line preparations and route
// assignments in the second — operation records holding counts and seals, whose duplicate report
// is the collection and the counts only, the operation logs' rule.
//
// The bank catalog (DEC-35) joined the first group: `ux_bank_code` and `ux_bank_ops_label_keys`
// must exist before the boot seed inserts the six — they are what makes a second instance's
// concurrent seed, or a duplicate label, an E11000 instead of a second NBE. Its keys are bank codes
// and label keys, never a K or S value.
//
// The maintenance mailbox document (/atm/settings) joined the first group: `ux_mailbox_key` is what
// makes a second "first save" a stale 409 instead of a second mailbox. Its key is a fixed word.
//
// The branch-move runs («نقل البيانات», /atm/settings) joined the first group: `ux_one_running` is
// the lock that keeps two moves from merging one source twice. A run holds ids and counts only.
//
// The crew board's three collections joined the first group (docs/12-planning/atm-crew-board.md
// §8.2, §11.4): `ux_date_vehicle_slot` is D6's van half (one main and one evening row per van and
// day, company-wide), `ux_branch_date` the day head's compare-and-set for version 0, `ux_employee`
// one role per person. Their keys are ids and days; building them here also brings each collection
// into being before its first insert, which otherwise happens inside the save's transaction. The
// crews' nicknames (§27) joined them with their own `ux_employee`, one per person: its key is an id,
// and a duplicate's report prints the key, never the name.
//
// The standing crew's two collections joined the first group (docs/12-planning/atm-crew-board.md
// §22.10.5, SC-24): `ux_vehicle_ordinal_slot` keeps one standing main and one standing evening row per
// van and standing crew, `ux_branch_ordinal` is the standing head's compare-and-set for version 0.
// Their keys are ids and the crew's word. Their one-crew forms (`ux_vehicle_slot`, `ux_branch`) are
// retired with §26 (2026-12-24): kept, they would refuse the second crew's first row and head. The new
// ones hold everything the old did, the first crew's rows included, whichever process boots first.
//
// THE DEFINITIONS ARE READ FROM THE SCHEMAS (`schema.indexes()`), never restated here. ONE INDEX AT
// A TIME, so a duplicate costs exactly its own index. DUPLICATES ARE REPORTED, NEVER RESOLVED — a
// legacy `atm_machines` loaded by `npm run atm:import` may violate `ux_branch_code` (risk R-9); the
// index is then logged and skipped, and the services' own checks keep holding. NOTHING HERE WRITES
// A DOCUMENT.
import { type Model } from 'mongoose';
import { logger } from '../../infrastructure/logging/logger';
import { AtmMachineModel } from './machines/machine.model';
import { AtmRefLabelModel } from './catalogs/ref-label.model';
import { AtmBankModel } from './catalogs/bank.model';
import { AtmRegisterEntryModel, RETIRED_REGISTER_INDEX_NAMES } from './register/register.model';
import { AtmRegisterImportRunModel } from './register/import/register-import-run.model';
import { AtmReplenishmentModel } from './replenishments/replenishment.model';
import { AtmMaintenanceModel } from './maintenances/maintenance.model';
import { AtmMapZoneModel } from './map/zone.model';
import { AtmMapZoneSetModel } from './map/zone-set.model';
import { AtmMachineLocationModel } from './map/machine-location.model';
import { AtmCassetteLayoutModel } from './settlements/layouts/cassette-layout.model';
import { AtmCassetteLayoutVersionModel } from './settlements/layouts/cassette-layout-version.model';
import { AtmStandardLoadModel } from './settlements/standard-loads/standard-load.model';
import { AtmReplenishmentPlanModel } from './settlements/plans/plan.model';
import { AtmPlanLineModel } from './settlements/plans/plan-line.model';
import { AtmNoteCounterModel } from './settlements/plans/note-counter.model';
import { AtmLinePreparationModel } from './settlements/preparation/line-preparation.model';
import { AtmDispatchRouteModel } from './settlements/control/dispatch-route.model';
import { AtmRouteAssignmentModel } from './settlements/control/route-assignment.model';
import { AtmLayoutImportRunModel } from './settlements/import/layout-import-run.model';
import { AtmMailboxConfigModel } from './mail-tickets/mailbox-config.model';
import { AtmBranchMoveRunModel } from './branch-links/branch-move-run.model';
import { AtmLegacyImportRunModel } from './migration/legacy-history-run.model';
import { AtmCrewAssignmentModel } from './crew/crew-assignment.model';
import { AtmCrewDayModel } from './crew/crew-day.model';
import { AtmCrewNicknameModel } from './crew-roles/crew-nickname.model';
import { AtmCrewRoleModel } from './crew-roles/crew-role.model';
import { AtmCrewLineModel } from './crew-lists/crew-line.model';
import { AtmCrewSectorModel } from './crew-lists/crew-sector.model';
import { AtmCrewTypeModel } from './crew-lists/crew-type.model';
import {
  AtmStandingCrewModel,
  RETIRED_STANDING_ROW_INDEX_NAMES,
} from './standing-crew/standing-crew.model';
import {
  AtmStandingCrewHeadModel,
  RETIRED_STANDING_HEAD_INDEX_NAMES,
} from './standing-crew/standing-crew-head.model';
import { RETIRED_OPEN_OPERATION_INDEX_NAMES } from './shared/open-operation';
import { RETIRED_OPEN_BOARD_INDEX_NAMES } from './shared/open-board-index';

export interface AtmIndexedModel {
  collection: string;
  model: Model<never>;
  /** Indexes this collection must NOT carry any more — dropped by name when present. */
  retired?: readonly string[];
  /**
   * May a duplicate report carry the offending groups' keys and ids? Yes for the master and the
   * register (a machine code or an Excel row number, never a K/S value); NO for the operation
   * logs, whose report is the collection, the index and the counts.
   */
  rowsInLog: boolean;
}

/**
 * The indexes a collection must not carry any more — the open-operation rule's any-day form on the
 * two operation logs (OD-1a), and its per-day form on each (replenishments OD-1b, maintenance
 * OD-1c); and on both, the board-order indexes the work-day floor replaced with day-keyed ones
 * (2026-12-09, shared/open-board-index.ts); on the register, the sparse sweep index the partial one
 * replaced (2026-12); and on the standing crew, the indexes of one crew a branch (§26). Read by collection name, so the list below stays one list.
 */
const retiredIndexes = (collection: string): readonly string[] => {
  if (collection === AtmRegisterEntryModel.collection.name) return RETIRED_REGISTER_INDEX_NAMES;
  if (collection === AtmReplenishmentModel.collection.name) {
    return [...RETIRED_OPEN_OPERATION_INDEX_NAMES.replenishment, ...RETIRED_OPEN_BOARD_INDEX_NAMES];
  }
  if (collection === AtmMaintenanceModel.collection.name) {
    return [...RETIRED_OPEN_OPERATION_INDEX_NAMES.maintenance, ...RETIRED_OPEN_BOARD_INDEX_NAMES];
  }
  if (collection === AtmStandingCrewModel.collection.name) return RETIRED_STANDING_ROW_INDEX_NAMES;
  if (collection === AtmStandingCrewHeadModel.collection.name) {
    return RETIRED_STANDING_HEAD_INDEX_NAMES;
  }
  return [];
};

/** The collections whose indexes this step owns — listed, never discovered. */
export const atmIndexedModels = (): AtmIndexedModel[] => [
  ...(
    [
      AtmMachineModel,
      AtmRefLabelModel,
      AtmBankModel,
      AtmRegisterEntryModel,
      AtmRegisterImportRunModel,
      AtmMapZoneModel,
      AtmMapZoneSetModel,
      AtmMachineLocationModel,
      AtmCassetteLayoutModel,
      AtmCassetteLayoutVersionModel,
      AtmStandardLoadModel,
      AtmReplenishmentPlanModel,
      AtmDispatchRouteModel,
      AtmLayoutImportRunModel,
      AtmNoteCounterModel,
      AtmMailboxConfigModel,
      AtmBranchMoveRunModel,
      AtmLegacyImportRunModel,
      AtmCrewAssignmentModel,
      AtmCrewDayModel,
      AtmCrewRoleModel,
      AtmCrewNicknameModel,
      AtmStandingCrewModel,
      AtmStandingCrewHeadModel,
      AtmCrewSectorModel,
      AtmCrewLineModel,
      AtmCrewTypeModel,
    ] as unknown as Model<never>[]
  ).map((model) => ({
    collection: model.collection.name,
    model,
    rowsInLog: true,
    retired: retiredIndexes(model.collection.name),
  })),
  ...(
    [
      AtmReplenishmentModel,
      AtmMaintenanceModel,
      AtmPlanLineModel,
      AtmLinePreparationModel,
      AtmRouteAssignmentModel,
    ] as unknown as Model<never>[]
  ).map((model) => ({
    collection: model.collection.name,
    model,
    rowsInLog: false,
    retired: retiredIndexes(model.collection.name),
  })),
];

/** Server-side options only — a rebuild stays byte-identical to the first build. */
const FORWARDED = ['name', 'unique', 'partialFilterExpression', 'sparse'] as const;

export interface AtmIndexPlanEntry {
  keys: Record<string, unknown>;
  options: Record<string, unknown>;
  unique: boolean;
}

/** Pure: what will actually be sent to `createIndex`, for one schema's declarations. */
export const atmIndexBuildPlan = (
  declared: readonly (readonly [Record<string, unknown>, Record<string, unknown> | undefined])[],
): AtmIndexPlanEntry[] =>
  declared.map(([keys, raw]) => {
    const options: Record<string, unknown> = {};
    for (const key of FORWARDED) {
      if (raw !== undefined && raw[key] !== undefined) options[key] = raw[key];
    }
    return { keys, options, unique: options['unique'] === true };
  });

/** Rows that would violate a unique index, asked with the index's OWN partial filter. Capped. */
const duplicateGroups = async (
  model: Model<never>,
  keys: Record<string, unknown>,
  partialFilter: unknown,
): Promise<{ key: unknown; rows: number; docIds: string[] }[]> => {
  const groupId: Record<string, string> = {};
  for (const field of Object.keys(keys)) groupId[field.replace(/\./g, '_')] = `$${field}`;
  const rows = await model.collection
    .aggregate<{ _id: unknown; rows: number; docIds: unknown[] }>([
      { $match: (partialFilter as Record<string, unknown> | undefined) ?? {} },
      { $group: { _id: groupId, rows: { $sum: 1 }, docIds: { $push: '$_id' } } },
      { $match: { rows: { $gt: 1 } } },
      { $limit: 5 },
    ])
    .toArray();
  return rows.map((row) => ({
    key: row._id,
    rows: row.rows,
    docIds: row.docIds.map((id) => String(id)),
  }));
};

/**
 * Pure: a duplicate report reduced to what may be logged for a collection whose rows stay out of
 * the log — how many groups (capped at the five `duplicateGroups` reads) and rows they hold.
 */
export const duplicateCounts = (
  groups: readonly { rows: number }[],
): { groups: number; rows: number } => ({
  groups: groups.length,
  rows: groups.reduce((sum, group) => sum + group.rows, 0),
});

const errorText = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

/** Pure: an error reduced to its name and server code — nothing a message could quote. */
export const redactedErrorText = (error: unknown): string => {
  const code = (error as { code?: unknown } | null)?.code;
  const name = error instanceof Error ? error.name : 'Error';
  return typeof code === 'number' || typeof code === 'string' ? `${name} ${String(code)}` : name;
};

export interface AtmIndexMigrationResult {
  built: number;
  alreadyPresent: number;
  /** Retired indexes found and dropped, by collection. */
  dropped: { collection: string; index: string }[];
  skippedDuplicates: { collection: string; index: string; groups: number }[];
  failed: { collection: string; index: string; reason: string }[];
}

/** Build every index the ATM schemas declare. Idempotent, non-destructive, never stops a boot. */
export const migrateAtmIndexes = async (): Promise<AtmIndexMigrationResult> => {
  const result: AtmIndexMigrationResult = {
    built: 0,
    alreadyPresent: 0,
    dropped: [],
    skippedDuplicates: [],
    failed: [],
  };

  for (const { collection, model, rowsInLog, retired = [] } of atmIndexedModels()) {
    const existing = await model.collection
      .listIndexes()
      .toArray()
      .catch(() => [] as { name?: string }[]);
    const present = new Set(existing.map((index) => String(index.name)));

    for (const name of retired) {
      if (!present.has(name)) continue;
      try {
        await model.collection.dropIndex(name);
        present.delete(name);
        result.dropped.push({ collection, index: name });
        logger.info({ collection, index: name }, 'atm: retired index dropped');
      } catch (error) {
        // IndexNotFound (27): the api or the worker, booting beside this one, dropped it first.
        if ((error as { code?: unknown } | null)?.code === 27) {
          present.delete(name);
          continue;
        }
        logger.warn(
          { collection, index: name, reason: redactedErrorText(error) },
          'atm: retired index not dropped',
        );
        result.failed.push({ collection, index: name, reason: redactedErrorText(error) });
      }
    }

    for (const entry of atmIndexBuildPlan(model.schema.indexes())) {
      const name = String(entry.options['name'] ?? Object.keys(entry.keys).join('_'));
      if (present.has(name)) {
        result.alreadyPresent += 1;
        continue;
      }
      try {
        if (entry.unique) {
          const groups = await duplicateGroups(
            model,
            entry.keys,
            entry.options['partialFilterExpression'],
          );
          if (groups.length > 0) {
            // Ids and counts only — the grouped key of a register index is a machine code or an
            // Excel row number, never a K/S value. An operation log reports counts and nothing
            // of its rows (`rowsInLog: false`).
            logger.error(
              rowsInLog
                ? { collection, index: name, groups }
                : { collection, index: name, ...duplicateCounts(groups) },
              'atm: unique index NOT built — existing rows violate it; resolve them, then redeploy',
            );
            result.skippedDuplicates.push({ collection, index: name, groups: groups.length });
            continue;
          }
        }
        await model.collection.createIndex(entry.keys as never, entry.options as never);
        result.built += 1;
      } catch (error) {
        // A server message can quote a row (`E11000 … dup key: { machineCode: … }` when a write
        // slips in between the check above and the build), so a rows-out collection keeps only
        // the error's name and code.
        const reason = rowsInLog ? errorText(error) : redactedErrorText(error);
        logger.warn(
          rowsInLog ? { collection, index: name, err: error } : { collection, index: name, reason },
          'atm: index not built',
        );
        result.failed.push({ collection, index: name, reason });
      }
    }
  }

  logger.info(
    {
      built: result.built,
      alreadyPresent: result.alreadyPresent,
      dropped: result.dropped.length,
      skipped: result.skippedDuplicates.length,
      failed: result.failed.length,
    },
    'atm: index sync complete',
  );
  return result;
};
