// Operations data migrations — idempotent, boot-time, non-destructive.
//
// The crew slots turned from one person each into a list of up to `CREW_SLOT_CAPACITY`
// (`crew-assignment.model.ts`). This converts what is already in the database, under the same
// three rules `fleet.migration.ts` established:
//
//   1. NOTHING IS DELETED. The pre-capacity `captainEmployeeId` / `specialist1EmployeeId` /
//      `specialist2EmployeeId` columns keep exactly the values they were written with; only the
//      new list columns are filled in. The old value stays as the evidence of what was converted.
//   2. NOTHING IS INVENTED. A row with an empty slot gets an EMPTY LIST, not a placeholder. The
//      distinction between "nobody is assigned" and "one person is assigned" survives the move.
//   3. RE-RUNNING CHANGES NOTHING. Only rows that have no list yet are touched, so a second boot
//      writes nothing — and, crucially, a row an operator has since edited to hold two captains is
//      never revisited and never collapsed back to one.
//
// Rule 3 is what makes this safe to leave in the boot path forever. The query is "has no list
// field", not "the list disagrees with the scalar": the scalar is frozen at its pre-migration
// value, so a disagreement is the NORMAL state of every row edited after the migration ran, and a
// migration that reconciled them would undo real work on every restart.
import { Types, type Model, type QueryFilter } from 'mongoose';
import { OPERATIONS_LEGACY_CREW_ROW_COLOURS } from '@ecms/contracts';
import { logger } from '../../infrastructure/logging/logger';
import { getDirectoryEmployees } from '../../platform/directory';
import { reconcileDeclaredIndexes } from '../../shared/base/index-drift';
import {
  OperationsCrewAssignmentModel,
  type OperationsCrewAssignmentDoc,
} from './crew/crew-assignment.model';
import { crewMembers } from './crew/crew-slots';
import { fleetVehicleFactsByIds } from './fleet-boundary';

/**
 * A pre-capacity row as it comes back from `lean()`.
 *
 * The three scalars are typed HERE and nowhere else. The document schema no longer maps them —
 * that is what stops the rest of the module reading a column that is frozen — but the values are
 * still in the collection, and `lean()` hands back the raw BSON, so this file can still see what
 * it has to convert. Reading a retired column is exactly this file's job and no one else's.
 */
/** The crew collection's filter type; the loose filters below are cast to it for mongoose 9. */
type CrewFilter = QueryFilter<OperationsCrewAssignmentDoc>;

type PendingCrewRow = {
  _id: unknown;
  captainEmployeeId?: Types.ObjectId | null;
  specialist1EmployeeId?: Types.ObjectId | null;
  specialist2EmployeeId?: Types.ObjectId | null;
} & Partial<
  Pick<
    OperationsCrewAssignmentDoc,
    'captainEmployeeIds' | 'specialist1EmployeeIds' | 'specialist2EmployeeIds'
  >
>;

const SLOTS = [
  ['captainEmployeeIds', 'captainEmployeeId'],
  ['specialist1EmployeeIds', 'specialist1EmployeeId'],
  ['specialist2EmployeeIds', 'specialist2EmployeeId'],
] as const;

/**
 * Back-fill the crew lists from the pre-capacity single-occupant columns.
 *
 * A row is pending when ANY of the three lists is absent — the three are converted independently,
 * so a half-converted row (a crash mid-run, or a field added by a later slice) completes on the
 * next boot instead of being skipped for having one list already.
 */
const BATCH = 500;

export const migrateCrewSlotsToArrays = async (): Promise<{ rowsUpdated: number }> => {
  // A crew row exists per (operating day, vehicle), so the backlog grows with the calendar. Read
  // and write in batches rather than pulling the whole history into memory at boot: this runs
  // before the process accepts its first request (server.ts awaits bootPlatform before listen), so
  // a long unbounded read here is downtime, not background work.
  //
  // The batch loop terminates because every write REMOVES its rows from the pending query — the
  // condition is "has no list field", and each pass writes that field. A row that somehow failed
  // to update would be re-read forever, so the loop also stops when a pass changes nothing.
  const projection = {
    _id: 1,
    captainEmployeeId: 1,
    specialist1EmployeeId: 1,
    specialist2EmployeeId: 1,
    captainEmployeeIds: 1,
    specialist1EmployeeIds: 1,
    specialist2EmployeeIds: 1,
  };
  const pendingFilter = { $or: SLOTS.map(([list]) => ({ [list]: { $exists: false } })) };

  let rowsUpdated = 0;
  // A CURSOR, not a re-query from the start. Without one, every pass re-scans the whole collection
  // — the converted prefix included — so a large backlog is quadratic, and it is quadratic in the
  // one place that cannot afford it: boot, before `app.listen`.
  let after: unknown = null;
  for (;;) {
    // `isDeleted` is deliberately NOT filtered. A soft-deleted crew row is still readable history —
    // the captain report and the audit trail both reach it — and leaving it on the old shape would
    // make it the one row whose crew a widened reader cannot see.
    const pending = await OperationsCrewAssignmentModel.find(
      (after === null
        ? pendingFilter
        : { $and: [pendingFilter, { _id: { $gt: after } }] }) as CrewFilter,
      projection,
    )
      .sort({ _id: 1 })
      .limit(BATCH)
      .lean<PendingCrewRow[]>()
      .exec();
    if (pending.length === 0) break;
    // Advance unconditionally, on the LAST id read rather than the last id written. A row this
    // pass could not convert must not be read again next pass, or the loop stalls on it forever.
    after = pending[pending.length - 1]?._id ?? after;

    const operations = pending.flatMap((row) => {
      const set: Record<string, unknown[]> = {};
      for (const [list, scalar] of SLOTS) {
        if (row[list] !== undefined) continue; // already converted — rule 3
        const occupant = row[scalar];
        set[list] = occupant === null || occupant === undefined ? [] : [occupant];
      }
      if (Object.keys(set).length === 0) return [];
      return [
        {
          updateOne: {
            // The filter REPEATS the pending condition rather than trusting the read. Between the
            // find and the write, a concurrent plan could have filled this row's lists; without
            // this, the migration would overwrite a live edit with a value derived from a frozen
            // column. `$exists: false` on the very fields being written makes the write a no-op in
            // exactly that case.
            filter: { _id: row._id, ...pendingFilter } as CrewFilter,
            update: { $set: set },
            // Timestamps OFF. `updatedAt` records when a human last changed this crew; a migration
            // did not change the crew, it changed how the crew is stored. Restamping every
            // historical row would erase the real answer to "when was this last edited" across the
            // entire collection, and nothing would be able to recover it.
            timestamps: false,
          },
        },
      ];
    });
    if (operations.length === 0) break;

    const result = await OperationsCrewAssignmentModel.bulkWrite(operations);
    // A batch that modified NOTHING is not a stall and must not stop the run. Two processes boot
    // together — api and worker — read the same rows, and whichever writes first makes the other's
    // updates no-op against the repeated `$exists: false` guard. Treating that as "no progress"
    // aborted the loser mid-collection and left the rest of the backlog unconverted. The cursor is
    // what makes termination safe without this: it advances whether or not a write landed.
    rowsUpdated += result.modifiedCount;
    if (pending.length < BATCH) break;
  }

  if (rowsUpdated > 0) {
    logger.info(
      { rowsUpdated },
      'operations: crew slots migrated from single occupants to lists',
    );
  }
  return { rowsUpdated };
};

/**
 * Round 20 — rows WITHOUT A VAN («وعاوز اقدر اضيف صف ميكونش ليه عربيه»). `ux_day_vehicle` was one
 * crew row per (day, vehicle) over every live row, so a second row with no van on the same day
 * collided with the first on (day, null). The schema now declares it partial on a PRESENT van, and
 * Mongo never rewrites an index that exists under the same name — so a database built before keeps
 * the old shape until this drops and rebuilds it: `reconcileDeclaredIndexes`, the platform's drift
 * repair, which compares every declared index's enforcement with the live one. The change LOOSENS
 * the index (fewer rows indexed, same keys), so the rebuild cannot fail on existing rows. A no-op
 * from the second boot on, and on a fresh database.
 */
export const migrateCrewAssignmentIndexes = async (): Promise<void> => {
  // A database with no crew row yet has no index to repair, and asking a collection that does not
  // exist for its indexes is an error the repair would log as a failure on every fresh install.
  const db = OperationsCrewAssignmentModel.db.db;
  if (db === undefined) return;
  const present = await db
    .listCollections({ name: OperationsCrewAssignmentModel.collection.collectionName }, { nameOnly: true })
    .toArray();
  if (present.length === 0) return;
  await reconcileDeclaredIndexes(OperationsCrewAssignmentModel as unknown as Model<unknown>);
};

/**
 * Round 24b — ONE PALETTE: «عاوز pallett الالوان يكون على عدد الالوان يكون نفس عدد النوع». A crew row's
 * colour is now a name of the types' palette (`OPERATIONS_CREW_ROW_COLOURS`), and Round 20's six
 * names are legacy. This rewrites the stored ones to the palette's (`OPERATIONS_LEGACY_CREW_ROW_COLOURS`
 * — yellow→gold, green→emerald, blue→sky, red→rose, purple→violet; orange is a palette name and
 * stays), under the rules the slots' migration set above:
 *
 *   1. NOTHING ELSE IS TOUCHED. One field, one value for another, on exactly the rows that hold a
 *      legacy name. Soft-deleted rows too: they are history the captain report and the audit trail
 *      still read, and the readers map a legacy name anyway (`canonicalCrewRowColour`).
 *   2. RE-RUNNING CHANGES NOTHING. The filter is the legacy name itself; once rewritten a row no
 *      longer matches, so a second boot — or the api and the worker booting together — writes
 *      nothing. A row an operator has since recoloured holds a palette name and is never revisited.
 *   3. TIMESTAMPS OFF. `updatedAt` is when a person last changed the crew; this changed a spelling.
 *
 * The audit trail is NOT rewritten: an entry's `rowColour` old/new values are what was written at
 * the time, and history is not edited after the fact.
 */
export const migrateCrewRowColoursToPalette = async (): Promise<{ rowsUpdated: number }> => {
  let rowsUpdated = 0;
  for (const [legacy, palette] of Object.entries(OPERATIONS_LEGACY_CREW_ROW_COLOURS)) {
    if (legacy === palette) continue; // orange — already a palette name
    const result = await OperationsCrewAssignmentModel.updateMany(
      { rowColour: legacy } as CrewFilter,
      { $set: { rowColour: palette } },
      { timestamps: false },
    ).exec();
    rowsUpdated += result.modifiedCount;
  }
  if (rowsUpdated > 0) {
    logger.info({ rowsUpdated }, 'operations: crew row colours migrated to the types’ palette');
  }
  return { rowsUpdated };
};

/** A crew row as the branch back-fill reads it: its van and its people, nothing else. */
type BranchlessCrewRow = Pick<
  OperationsCrewAssignmentDoc,
  '_id' | 'captainEmployeeIds' | 'specialist1EmployeeIds' | 'specialist2EmployeeIds'
> & { vehicleId?: Types.ObjectId | null };

/**
 * The crew board per branch (docs/12-planning/atm-crew-board.md §7.4, D2, DC-6) — every crew row is
 * filed under a branch (`branchId`), and this fills it on the rows written before the field existed,
 * under this file's three rules:
 *
 *   1. NOTHING IS DELETED, NOTHING ELSE IS TOUCHED: one field, set where it is absent.
 *   2. NOTHING IS INVENTED. The branch is the van's Fleet branch (a deleted or inactive van too: a
 *      saved row's van may have been retired since), else — a row with no van, a van Fleet holds no
 *      branch for, or one Fleet does not know — the HR branch of the first crew member in
 *      `crewMembers` order (captains, then specialist 1, then specialist 2), else NULL: the row is
 *      UNATTRIBUTED (G-2), shown only to an organization-wide reader, and filed by its next save.
 *   3. RE-RUNNING CHANGES NOTHING. Pending is "has no field"; null is an answer, never read again.
 *
 * Every row, soft-deleted ones included (the slots' reason: history the captain report and the
 * audit trail still reach). Batches of `BATCH` by an `_id` cursor; per batch ONE Fleet read for the
 * vans and ONE directory read for the first members. The write repeats the pending condition, so a
 * save that stamped the row meanwhile wins, and leaves `updatedAt` alone (`timestamps: false`).
 *
 * HR's directory seam is registered when HR's module loads, before any module seed runs, so the
 * HR branches read here are real. A row an old instance writes during a rolling deploy has no
 * field; it reads as unattributed until the next boot files it.
 */
export const migrateCrewRowBranches = async (): Promise<{
  rowsFiled: number;
  rowsUnattributed: number;
}> => {
  const pendingFilter = { branchId: { $exists: false } };
  const projection = {
    _id: 1,
    vehicleId: 1,
    captainEmployeeIds: 1,
    specialist1EmployeeIds: 1,
    specialist2EmployeeIds: 1,
  };
  let rowsFiled = 0;
  let rowsUnattributed = 0;
  let after: unknown = null;
  for (;;) {
    const pending = await OperationsCrewAssignmentModel.find(
      (after === null
        ? pendingFilter
        : { $and: [pendingFilter, { _id: { $gt: after } }] }) as CrewFilter,
      projection,
    )
      .sort({ _id: 1 })
      .limit(BATCH)
      .lean<BranchlessCrewRow[]>()
      .exec();
    if (pending.length === 0) break;
    after = pending[pending.length - 1]?._id ?? after;

    const vans = await fleetVehicleFactsByIds([
      ...new Set(pending.flatMap((row) => (row.vehicleId == null ? [] : [String(row.vehicleId)]))),
    ]);
    const vanBranchOf = (row: BranchlessCrewRow): string | null =>
      row.vehicleId == null ? null : (vans.get(String(row.vehicleId))?.branchId ?? null);
    const firstMemberOf = (row: BranchlessCrewRow): string | undefined => crewMembers(row)[0];
    const people = await getDirectoryEmployees([
      ...new Set(
        pending.flatMap((row) => {
          const first = vanBranchOf(row) === null ? firstMemberOf(row) : undefined;
          return first === undefined ? [] : [first];
        }),
      ),
    ]);
    const branchOf = (row: BranchlessCrewRow): string | null => {
      const van = vanBranchOf(row);
      if (van !== null) return van;
      const first = firstMemberOf(row);
      return first === undefined ? null : (people.get(first)?.branchId ?? null);
    };

    const write = (rows: { row: BranchlessCrewRow; branchId: string | null }[]) =>
      rows.length === 0
        ? Promise.resolve(0)
        : OperationsCrewAssignmentModel.bulkWrite(
            rows.map(({ row, branchId }) => ({
              updateOne: {
                filter: { _id: row._id, ...pendingFilter },
                update: {
                  $set: { branchId: branchId === null ? null : new Types.ObjectId(branchId) },
                },
                timestamps: false,
              },
            })),
          ).then((result) => result.modifiedCount);
    const decided = pending.map((row) => ({ row, branchId: branchOf(row) }));
    // Two writes, so the boot can say how many it filed and how many it left unattributed.
    rowsFiled += await write(decided.filter((entry) => entry.branchId !== null));
    rowsUnattributed += await write(decided.filter((entry) => entry.branchId === null));
    if (pending.length < BATCH) break;
  }

  if (rowsFiled > 0 || rowsUnattributed > 0) {
    logger.info(
      { rowsFiled, rowsUnattributed },
      'operations: crew rows filed under a branch (unattributed: no van branch and no crew member)',
    );
  }
  return { rowsFiled, rowsUnattributed };
};

export const runOperationsMigrations = async (): Promise<void> => {
  await migrateCrewSlotsToArrays();
  // Right after the slots: the branch back-fill reads the slot lists.
  await migrateCrewRowBranches();
  await migrateCrewAssignmentIndexes();
  await migrateCrewRowColoursToPalette();
};
