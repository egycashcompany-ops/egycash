// Loading employment history that happened before this system existed.
//
// WHY THIS IS NOT THE PERSONNEL-ACTIONS ENGINE, which is the obvious thing to reach for. An action
// records A DECISION SOMEBODY MADE HERE: it carries an actor, a timestamp, an audit entry, and it
// NOTIFIES — `applyExit` messages every holder of `employee.view` in the organization. A resignation
// from 2021 was not decided in this system, and synthesizing an action for it would assert an actor
// who never clicked anything and send 1,026 notifications about people who left years ago.
//
// So history is written as STATE, the way `employee.migration.ts` already writes it for the
// employees that predate the registry. The hire action is still synthesized, because every
// employee's history has to start uniformly with one and the repository has an idempotent helper
// for exactly that; nothing else is invented.
import { Types, type mongo } from 'mongoose';
import { HrEmployeeEvents, type EmployeeExitType } from '@ecms/contracts';
import { emit } from '../../../../platform/kernel/event-bus';
import { cairoToday, dateOnlyIso } from '../../shared/business-date';
import { moveOperatingBranch, type OperatingBranchTarget } from '../../shared/operating-branch';
import { EmployeeModel } from './employee.model';
import { endPersonalLinesOf, forgetManager } from './manager-gone';

/** One closed period of service, oldest first. */
export interface ImportedPeriod {
  hiredAt: Date;
  exitedAt: Date;
  exitType: EmployeeExitType;
  reason: string | null;
}

/**
 * Close an imported employee's history: the periods they served, and the exit they are currently
 * under if they have not come back.
 *
 * `closed` are the periods that ENDED. `current` is the open period for somebody still serving —
 * omitted for somebody who has left, whose last closed period is then also their exit.
 *
 * Idempotent by construction: it computes the whole `employmentPeriods`/`exit`/`status` triple and
 * `$set`s it, so re-running over the same person writes the same document rather than appending a
 * second copy of their history.
 */
export const applyImportedHistory = async (
  employeeId: string,
  history: { closed: readonly ImportedPeriod[]; current: { hiredAt: Date } | null },
): Promise<void> => {
  const periods = [
    ...history.closed.map((p) => ({
      hiredAt: p.hiredAt,
      exitedAt: p.exitedAt,
      exitType: p.exitType,
    })),
    ...(history.current === null ? [] : [{ hiredAt: history.current.hiredAt, exitedAt: null, exitType: null }]),
  ];

  // Somebody still serving keeps the status their registration gave them and carries no exit; the
  // periods behind them are history. Somebody who has left is `exited`, under their LAST exit.
  const last = history.closed[history.closed.length - 1];
  const exit =
    history.current !== null || last === undefined
      ? null
      : {
          type: last.exitType,
          reason: last.reason,
          effectiveDate: last.exitedAt,
          // An imported exit records no rehire decision, because nobody made one — the sheet says
          // why somebody left, never whether they would be taken back. `true` would invent a
          // clearance; `false` would bar a person on the strength of a field that does not exist.
          // The company decides at the point of rehiring, which is where the override already is.
          eligibleForRehire: true,
          by: null,
        };

  await EmployeeModel.collection.updateOne(
    { _id: new Types.ObjectId(employeeId) },
    {
      $set: {
        employmentPeriods: periods,
        exit,
        // `hiredAt` is the CURRENT employment's start — the open period for somebody serving, and
        // the last one they served for somebody who has left.
        hiredAt: history.current?.hiredAt ?? last?.hiredAt ?? new Date(),
        ...(exit === null ? {} : { status: 'exited' as const }),
      },
    },
  );
};

/**
 * Apply the changes an uploaded roster makes to somebody already in the registry.
 *
 * WHY THIS IS NOT `updatePersonal` OR THE ACTIONS ENGINE. `updatePersonal` takes the whole personal
 * block and a version, and would need the caller to merge by hand — with 2,600 people that is 2,600
 * read-modify-writes and one lost update away from clobbering an edit made while the file uploaded.
 * The actions engine is for decisions somebody made HERE; a roster that says an employee now sits
 * in another department is recording a move that already happened, and routing it through `transfer`
 * would assert a decision-maker who clicked nothing and notify every holder of `employee.view` about
 * each one. So the change is written as state, like the history above it, and the audit entry the
 * caller records is what says a person set it and when.
 *
 * A MOVE ENDS «تبعية خاصة», as an action's does (P-ORG-4 E-8): a manager named for this employee alone
 * was an answer about the old place, so the chart answers again. Nobody is asked, because a roster has
 * nobody to ask: the people under the one who moved stay with the chart too.
 *
 * A `$set` OF EXACTLY THE CHANGED PATHS, never the whole document: a field the file has nothing to
 * say about is not in `set`, so it cannot be touched — which is the property the whole feature rests
 * on. `updatedBy` moves with it so the record does not claim it changed by itself.
 *
 * A new APPOINTMENT branch moves the operating branch with it, as a transfer does: from today, the
 * person works where the file now places them, and a secondment ends (operating-branch design §6).
 * The move is pushed, not the history rewritten, so an action applied meanwhile keeps its own.
 */
export const applyImportedUpdate = async (
  employeeId: string,
  set: Record<string, unknown>,
  by: string,
): Promise<void> => {
  if (Object.keys(set).length === 0) return;
  const _id = new Types.ObjectId(employeeId);
  const moved = set['branchId'] === undefined ? null : await operatingMoveFor(_id, String(set['branchId']));
  // The driver's `PushOperator` cannot type a push onto a schemaless collection's array.
  const update = {
    $set: {
      ...set,
      ...(moved === null ? {} : { operatingBranchId: moved.move.to }),
      updatedBy: new Types.ObjectId(by),
      updatedAt: new Date(),
    },
    ...(moved === null ? {} : { $push: { operatingBranchMoves: moved.move } }),
  } as unknown as mongo.UpdateFilter<mongo.BSON.Document>;
  await EmployeeModel.collection.updateOne({ _id }, update);
  if (PLACEMENT_PATHS.some((path) => set[path] !== undefined)) {
    await endPersonalLinesOf({ _id }, by);
  }
  if (moved !== null) {
    await emit(
      HrEmployeeEvents.EmployeeOperatingBranchChanged,
      {
        employeeId,
        from: String(moved.move.from),
        to: String(moved.move.to),
        effectiveDate: dateOnlyIso(moved.move.effectiveDate),
      },
      { reliable: true, actorId: by },
    );
  }
};

/** What says where somebody sits on the org chart. */
const PLACEMENT_PATHS = ['employment.jobTitleId', 'departmentId', 'sectionId', 'branchId'] as const;

/** The operating-branch move a roster's new appointment branch makes today — or null, when none. */
const operatingMoveFor = async (
  _id: Types.ObjectId,
  branchId: string,
): Promise<{ move: OperatingBranchTarget['operatingBranchMoves'][number] } | null> => {
  const doc = (await EmployeeModel.collection.findOne(
    { _id },
    { projection: { branchId: 1, operatingBranchId: 1, operatingBranchMoves: 1 } },
  )) as unknown as Partial<OperatingBranchTarget> | null;
  if (doc === null || doc.branchId == null) return null;
  const subject: OperatingBranchTarget = {
    branchId: doc.branchId,
    operatingBranchId: (doc.operatingBranchId ?? doc.branchId) as Types.ObjectId,
    operatingBranchMoves: [...(doc.operatingBranchMoves ?? [])],
  };
  if (moveOperatingBranch(subject, branchId, cairoToday()) === null) return null;
  return { move: subject.operatingBranchMoves.at(-1) as OperatingBranchTarget['operatingBranchMoves'][number] };
};

/**
 * Record that somebody the roster now lists as a leaver has left.
 *
 * DELIBERATELY NARROWER THAN `applyImportedHistory`, which recomputes the whole history from the
 * sheet — including `hiredAt`. That is right at creation, where the registry knows nothing; it is
 * wrong on an update, where it would overwrite a hire date HR has since corrected with the
 * spreadsheet's version of it. So this closes the OPEN period and nothing else: the exit the sheet
 * describes, the status that follows from it, and the periods behind it left exactly as they are.
 *
 * Idempotent: a person with no open period has already been exited, and the write is skipped.
 */
export const applyImportedExit = async (
  employeeId: string,
  exit: { type: EmployeeExitType; effectiveDate: Date; reason: string | null },
  by: string,
): Promise<boolean> => {
  const id = new Types.ObjectId(employeeId);
  const doc = await EmployeeModel.collection.findOne<{
    code?: string;
    userId?: Types.ObjectId | null;
    employmentPeriods?: { hiredAt: Date; exitedAt: Date | null; exitType: string | null }[];
  }>({ _id: id });
  const periods = doc?.employmentPeriods ?? [];
  const openIndex = periods.findIndex((p) => p.exitedAt === null || p.exitedAt === undefined);
  if (openIndex === -1) return false;

  const closed = periods.map((p, i) =>
    i === openIndex ? { ...p, exitedAt: exit.effectiveDate, exitType: exit.type } : p,
  );
  await EmployeeModel.collection.updateOne(
    { _id: id },
    {
      $set: {
        employmentPeriods: closed,
        exit: {
          type: exit.type,
          reason: exit.reason,
          effectiveDate: exit.effectiveDate,
          // An imported exit records no rehire decision, because nobody made one — the sheet says
          // why somebody left, never whether they would be taken back. Same reasoning, and same
          // value, as the history loader above.
          eligibleForRehire: true,
          by: null,
        },
        status: 'exited',
        updatedBy: new Types.ObjectId(by),
        updatedAt: new Date(),
      },
    },
  );
  // Nobody is asked about their people: the ones they were named for go back to the chart, and no file
  // goes on sending requests to an account that is about to be closed.
  await forgetManager(
    { id, userId: doc?.userId ?? null, code: doc?.code ?? null },
    'workforce-import',
    by,
  );
  return true;
};

/**
 * Add employments that ended to somebody's history, and touch nothing else about them.
 *
 * For a person who left, came back and is at work: their status, job, branch, data and login are the
 * current employment's, and none of it is what an old row says. For somebody who has left it can also be
 * the employment they left LAST, which the record had not heard of: `latest` then carries it, and their
 * exit and hire date follow it, as they do for everybody (`applyImportedHistory`). A decision not to
 * rehire them stands.
 *
 * PUSHED AND SORTED, never the array rewritten: a rehire or an exit recorded meanwhile keeps its own
 * period. A record from before periods were kept gets its own employment beside them, because a list
 * without it would say they did not work here. False when the periods are already there.
 */
export const applyImportedPastPeriods = async (
  employeeId: string,
  past: readonly ImportedPeriod[],
  latest: ImportedPeriod | null,
  by: string,
): Promise<boolean> => {
  const _id = new Types.ObjectId(employeeId);
  const doc = await EmployeeModel.collection.findOne<{
    hiredAt: Date;
    exit?: { type: string; effectiveDate: Date; eligibleForRehire?: boolean } | null;
    employmentPeriods?: unknown[];
  }>({ _id });
  if (doc === null || past.length === 0) return false;
  const own =
    (doc.employmentPeriods ?? []).length > 0
      ? []
      : [
          {
            hiredAt: doc.hiredAt,
            exitedAt: doc.exit?.effectiveDate ?? null,
            exitType: doc.exit?.type ?? null,
          },
        ];
  const added = past.map(({ hiredAt, exitedAt, exitType }) => ({ hiredAt, exitedAt, exitType }));
  // The driver's `PushOperator` cannot type a push onto a schemaless collection's array.
  const update = {
    $push: { employmentPeriods: { $each: [...own, ...added], $sort: { hiredAt: 1 } } },
    $set: {
      ...(latest === null
        ? {}
        : {
            hiredAt: latest.hiredAt,
            exit: {
              type: latest.exitType,
              reason: latest.reason,
              effectiveDate: latest.exitedAt,
              eligibleForRehire: doc.exit?.eligibleForRehire ?? true,
              by: null,
            },
          }),
      updatedBy: new Types.ObjectId(by),
      updatedAt: new Date(),
    },
  } as unknown as mongo.UpdateFilter<mongo.BSON.Document>;
  const { matchedCount } = await EmployeeModel.collection.updateOne(
    {
      _id,
      'employmentPeriods.hiredAt': { $nin: past.map((p) => p.hiredAt) },
      ...(latest === null ? {} : { status: 'exited' }),
    },
    update,
  );
  return matchedCount === 1;
};
