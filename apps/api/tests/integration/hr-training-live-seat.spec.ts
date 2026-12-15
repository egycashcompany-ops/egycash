// One live seat per person per session — `hr_training_enrollments.ux_live_employee_session`, on a
// real mongod.
//
// THE INDEX NEVER EXISTED IN PRODUCTION. It was declared with `status: { $ne: 'cancelled' }`, which
// MongoDB refuses in a partial filter, and the deploy step logged the refusal on every deploy. The
// failure showed only at BUILD time, so this spec builds it the way the deploy step does — its own
// sync, in `apply` — and then holds the three things the index is for:
//
//   · it BUILDS, with the filter the schema declares (`$in` of the seat-holding statuses);
//   · the read in front of it USES it — `findLive`'s predicate is the filter, so the server answers
//     it from one key (explain, on the command the repository puts on the wire);
//   · it GUARDS: a second live seat for the same person is a 409 whether the service's own check
//     catches it or a race slips past that check and the index does; a cancelled or deleted seat
//     does not stand in the way of a new one.
//
// Fixtures are written straight into the collections and carry only the fields the code reads;
// every code, name and id is synthetic.
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { Types } from 'mongoose';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { TRAINING_ENROLLMENT_STATUSES } from '@ecms/contracts';
import { bootPlatform } from '../../src/platform/kernel/bootstrap';
import { moduleManifests } from '../../src/modules';
import { disconnectMongo } from '../../src/infrastructure/database/mongo';
import { ConflictError } from '../../src/shared/errors';
import { syncDeclaredIndexes } from '../../src/shared/base/index-sync';
import { type AuthContext, type ScopeSelector } from '../../src/shared/types';
import { EmployeeModel } from '../../src/modules/hr/employee-management/employees/employee.model';
import { TrainingSessionModel } from '../../src/modules/hr/training/sessions/training-session.model';
import { TrainingNominationModel } from '../../src/modules/hr/training/nominations/training-nomination.model';
import {
  liveSeatFilter,
  TrainingEnrollmentModel,
} from '../../src/modules/hr/training/nominations/training-enrollment.model';
import { SEAT_HOLDING_STATUSES } from '../../src/modules/hr/training/nominations/nomination-rules';
import { trainingEnrollmentRepository } from '../../src/modules/hr/training/nominations/training-nomination.repository';
import { trainingNominationService } from '../../src/modules/hr/training';
import { commandsOn, explainAggregate, explainFind } from './helpers/explain-plan';

let replSet: MongoMemoryReplSet | null = null;

const resolveMongoUri = async (): Promise<string> => {
  const external = process.env.MONGO_TEST_URI;
  const dbName = `ecms-training-seat-test-${Date.now()}`;
  if (external !== undefined && external !== '') {
    const url = new URL(external);
    url.pathname = `/${dbName}`;
    return url.toString();
  }
  replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  return replSet.getUri(dbName);
};

const INDEX = 'ux_live_employee_session';
const SEAT_TAKEN = 'this employee already holds a seat in this session';

const HR = new Types.ObjectId().toString();
const NOMINATOR = new Types.ObjectId().toString();
const ctx: AuthContext = {
  userId: HR,
  sessionId: new Types.ObjectId().toString(),
  branchId: null,
  departmentId: null,
  sectionId: null,
  locale: 'en',
  permissions: {},
  permissionVersion: 0,
  isPrivileged: false,
};
const scope: ScopeSelector = {
  scope: 'organization',
  userId: HR,
  branchId: null,
  departmentId: null,
  sectionId: null,
};

let seq = 0;
const next = (): number => {
  seq += 1;
  return seq;
};

/** An employee row. Seating reads its code, its Arabic name and its two scope axes. */
const mkEmployee = async (): Promise<string> => {
  const id = new Types.ObjectId();
  const number = String(9_800_000 + next());
  await EmployeeModel.collection.insertOne({
    _id: id,
    code: number,
    employeeNumber: number,
    status: 'active',
    personal: { fullNameAr: 'موظف تجريبي' },
    branchId: null,
    departmentId: null,
    sectionId: null,
    isDeleted: false,
    __v: 0,
  });
  return String(id);
};

/** A session taking people. Seating reads its code, course, status and capacity. */
const mkSession = async (): Promise<string> => {
  const id = new Types.ObjectId();
  await TrainingSessionModel.collection.insertOne({
    _id: id,
    code: `TS-SEAT-${String(next())}`,
    courseId: new Types.ObjectId(),
    courseKey: 'syn-course',
    courseName: { ar: 'دورة تجريبية', en: 'Synthetic course' },
    status: 'scheduled',
    startsAt: new Date(Date.now() + 7 * 86_400_000),
    endsAt: new Date(Date.now() + 8 * 86_400_000),
    capacity: 40,
    isDeleted: false,
    __v: 0,
  });
  return String(id);
};

/** A nomination waiting on a decision, asked by somebody other than the decider (D3). */
const mkNomination = async (employeeId: string, sessionId: string): Promise<Types.ObjectId> => {
  const id = new Types.ObjectId();
  await TrainingNominationModel.collection.insertOne({
    _id: id,
    employeeId: new Types.ObjectId(employeeId),
    employeeCode: 'SYN',
    employeeName: 'موظف تجريبي',
    sessionId: new Types.ObjectId(sessionId),
    sessionCode: 'TS-SYN',
    courseKey: 'syn-course',
    courseNameAr: 'دورة تجريبية',
    courseNameEn: 'Synthetic course',
    sessionStartsAt: new Date(),
    status: 'pendingApproval',
    reason: 'syn',
    nominatedBy: new Types.ObjectId(NOMINATOR),
    enrollmentId: null,
    branchId: null,
    departmentId: null,
    isDeleted: false,
    __v: 0,
  });
  return id;
};

const enroll = (employeeId: string, sessionId: string) =>
  trainingNominationService.enroll(ctx, { employeeId, sessionId }, scope);

/** The pair's rows that hold a seat — what the index allows one of. */
const liveSeats = async (employeeId: string, sessionId: string): Promise<number> =>
  TrainingEnrollmentModel.countDocuments({
    employeeId: new Types.ObjectId(employeeId),
    sessionId: new Types.ObjectId(sessionId),
    ...liveSeatFilter(),
  });

beforeAll(async () => {
  await bootPlatform({ mongoUri: await resolveMongoUri(), modules: moduleManifests });
  // Outside production `autoIndex` builds in the background — and a refused build was silent
  // there, which is how the `$ne` filter went unnoticed. Let it settle, take every index away,
  // and have the deploy step's own sync build them: what is on the server afterwards is its work.
  await TrainingEnrollmentModel.init();
  await TrainingEnrollmentModel.collection.dropIndexes();
}, 180_000);

afterAll(async () => {
  await disconnectMongo();
  if (replSet !== null) await replSet.stop();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('the index is built', () => {
  it('by the deploy step, as declared — the seat-holding statuses, not deleted', async () => {
    const report = await syncDeclaredIndexes('apply', [TrainingEnrollmentModel as never]);
    expect(report.failed).toEqual([]);
    expect(report.conflicts).toEqual([]);
    expect(report.built).toContain(`hr_training_enrollments.${INDEX}`);

    const live = (await TrainingEnrollmentModel.collection.listIndexes().toArray()).find(
      (index) => index['name'] === INDEX,
    );
    expect(live?.['key']).toEqual({ employeeId: 1, sessionId: 1 });
    expect(live?.['unique']).toBe(true);
    expect(live?.['partialFilterExpression']).toEqual({
      status: { $in: [...SEAT_HOLDING_STATUSES] },
      isDeleted: false,
    });

    // The next deploy finds it as declared: nothing to build, nothing drifted.
    const again = await syncDeclaredIndexes('report', [TrainingEnrollmentModel as never]);
    expect(again.missing).toEqual([]);
    expect(again.drifted).toEqual([]);
  });
});

describe('the reads in front of it', () => {
  const EMPLOYEES = 600;
  const SESSIONS = 40;
  const PER_EMPLOYEE = 8;
  const employees = Array.from({ length: EMPLOYEES }, () => new Types.ObjectId());
  const sessions = Array.from({ length: SESSIONS }, () => new Types.ObjectId());

  beforeAll(async () => {
    const rows: Record<string, unknown>[] = [];
    for (let i = 0; i < EMPLOYEES; i += 1) {
      for (let j = 0; j < PER_EMPLOYEE; j += 1) {
        const status = TRAINING_ENROLLMENT_STATUSES[(i + j) % TRAINING_ENROLLMENT_STATUSES.length];
        rows.push({
          employeeId: employees[i],
          employeeCode: String(9_700_000 + i),
          employeeName: 'موظف تجريبي',
          sessionId: sessions[(i + j) % SESSIONS],
          sessionCode: 'TS-SYN',
          courseKey: 'syn-course',
          status,
          nominationId: null,
          note: null,
          cancelledReason: status === 'cancelled' ? 'syn' : null,
          enrolledAt: new Date(Date.UTC(2026, 0, 1) + (i * PER_EMPLOYEE + j) * 60_000),
          branchId: null,
          departmentId: null,
          isDeleted: false,
          __v: 0,
        });
      }
    }
    // History the index must let through: a cancelled seat and a deleted one beside a live seat.
    for (let i = 0; i < EMPLOYEES; i += 10) {
      const live = rows.find(
        (row) => row['employeeId'] === employees[i] && row['status'] !== 'cancelled',
      ) as Record<string, unknown>;
      rows.push({ ...live, status: 'cancelled', cancelledReason: 'syn' });
      rows.push({ ...live, isDeleted: true });
    }
    await TrainingEnrollmentModel.collection.insertMany(rows.map((row) => ({ ...row })));
  });

  it('answers «does this person already hold a seat here» from the index — one key', async () => {
    // Employee 3's first session: status index (3 + 0) % 6 = 3 → `absent`, a seat that holds.
    const [sent] = await commandsOn('hr_training_enrollments', () =>
      trainingEnrollmentRepository.findLive(String(employees[3]), String(sessions[3])),
    );
    expect(sent?.commandName).toBe('find');
    const plan = await explainFind(TrainingEnrollmentModel.collection, sent as never);
    expect(plan.indexes, plan.text).toEqual([INDEX]);
    expect(plan.keysExamined, plan.text).toBe(1);
    expect(plan.docsExamined, plan.text).toBe(1);
    expect(plan.returned, plan.text).toBe(1);
  });

  it('finds nothing for a pair whose only seat was cancelled, still from the index', async () => {
    // Employee 0's only row in session 1 (j = 1) is status index 1 → `cancelled`: no live seat.
    const [sent] = await commandsOn('hr_training_enrollments', () =>
      trainingEnrollmentRepository.findLive(String(employees[0]), String(sessions[1])),
    );
    const plan = await explainFind(TrainingEnrollmentModel.collection, sent as never);
    expect(plan.indexes, plan.text).toEqual([INDEX]);
    expect(plan.keysExamined, plan.text).toBe(0);
    expect(plan.returned, plan.text).toBe(0);
  });

  it('counts a session’s taken seats from an index, never the collection', async () => {
    const [sent] = await commandsOn('hr_training_enrollments', () =>
      trainingEnrollmentRepository.countOccupied(String(sessions[7])),
    );
    expect(sent?.commandName).toBe('aggregate');
    const plan = await explainAggregate(TrainingEnrollmentModel.collection, sent as never);
    expect(plan.stages, plan.text).not.toContain('COLLSCAN');
    expect(plan.indexes, plan.text).toEqual(['ix_session_status']);
    const live = await TrainingEnrollmentModel.countDocuments({
      sessionId: sessions[7] as Types.ObjectId,
      ...liveSeatFilter(),
    });
    // Only the session's seat-holding rows are walked, not its cancelled history.
    expect(plan.keysExamined, plan.text).toBeLessThanOrEqual(live + SEAT_HOLDING_STATUSES.length);
    expect(await trainingEnrollmentRepository.countOccupied(String(sessions[7]))).toBe(live);
  });
});

describe('the guard', () => {
  it('lets every seat-holding status stand in the way of a second live seat — and only those', async () => {
    for (const status of TRAINING_ENROLLMENT_STATUSES) {
      for (const isDeleted of [false, true]) {
        const pair = { employeeId: new Types.ObjectId(), sessionId: new Types.ObjectId() };
        const base = { employeeCode: 'SYN', employeeName: 'SYN', sessionCode: 'SYN' };
        await TrainingEnrollmentModel.collection.insertOne({ ...pair, ...base, status, isDeleted });
        const second = TrainingEnrollmentModel.collection.insertOne({
          ...pair,
          ...base,
          status: 'enrolled',
          isDeleted: false,
        });
        const blocks = SEAT_HOLDING_STATUSES.includes(status) && !isDeleted;
        if (blocks) await expect(second, `${status}`).rejects.toMatchObject({ code: 11000 });
        else await expect(second, `${status} deleted=${String(isDeleted)}`).resolves.toBeTruthy();
      }
    }
  });

  it('refuses a second seat for the same person: a 409 that says so', async () => {
    const [employeeId, sessionId] = [await mkEmployee(), await mkSession()];
    await enroll(employeeId, sessionId);
    await expect(enroll(employeeId, sessionId)).rejects.toMatchObject({
      httpStatus: 409,
      message: SEAT_TAKEN,
    });
    expect(await liveSeats(employeeId, sessionId)).toBe(1);
  });

  it('refuses it from the index when a race slips past the service’s own check', async () => {
    const [employeeId, sessionId] = [await mkEmployee(), await mkSession()];
    await enroll(employeeId, sessionId);
    // The other request read before this one wrote: the check finds nothing, the insert is made.
    vi.spyOn(trainingEnrollmentRepository, 'findLive').mockResolvedValueOnce(null);
    const raced = enroll(employeeId, sessionId);
    await expect(raced).rejects.toBeInstanceOf(ConflictError);
    await expect(raced).rejects.toMatchObject({ httpStatus: 409, message: SEAT_TAKEN });
    expect(await liveSeats(employeeId, sessionId)).toBe(1);
  });

  it('seats exactly one of several requests made at once for the same person', async () => {
    const [employeeId, sessionId] = [await mkEmployee(), await mkSession()];
    const outcomes = await Promise.allSettled(
      Array.from({ length: 6 }, () => enroll(employeeId, sessionId)),
    );
    expect(outcomes.filter((o) => o.status === 'fulfilled')).toHaveLength(1);
    for (const outcome of outcomes.filter((o) => o.status === 'rejected')) {
      expect((outcome as PromiseRejectedResult).reason).toMatchObject({
        httpStatus: 409,
        message: SEAT_TAKEN,
      });
    }
    expect(await liveSeats(employeeId, sessionId)).toBe(1);
  });

  /**
   * Two people approving the same nomination at once — two tabs, two HR officers. `decide` seats
   * the person BEFORE its version-checked write to the nomination, so without this index the loser
   * answered 409 (stale) and still left its seat behind: measured on 2026-12-13 with the index
   * absent, two approvals made two live seats. With it, the loser's seat is refused instead.
   */
  it('seats a person once when the same nomination is approved twice at once', async () => {
    const [employeeId, sessionId] = [await mkEmployee(), await mkSession()];
    const nominationId = await mkNomination(employeeId, sessionId);
    const outcomes = await Promise.allSettled(
      [0, 1].map(() =>
        trainingNominationService.decide(
          ctx,
          String(nominationId),
          { decision: 'approved', version: 0 },
          scope,
        ),
      ),
    );
    expect(outcomes.filter((o) => o.status === 'fulfilled')).toHaveLength(1);
    expect(outcomes.find((o) => o.status === 'rejected')).toMatchObject({
      reason: { httpStatus: 409, message: SEAT_TAKEN },
    });
    expect(await liveSeats(employeeId, sessionId)).toBe(1);
    const nomination = await TrainingNominationModel.findById(nominationId).lean().exec();
    const seat = await TrainingEnrollmentModel.findOne({
      employeeId: new Types.ObjectId(employeeId),
      sessionId: new Types.ObjectId(sessionId),
    })
      .lean()
      .exec();
    expect(nomination?.status).toBe('approved');
    expect(String(nomination?.enrollmentId)).toBe(String(seat?._id));
  });

  it('lets somebody whose seat was taken back be seated again', async () => {
    const [employeeId, sessionId] = [await mkEmployee(), await mkSession()];
    const first = await enroll(employeeId, sessionId);
    await trainingNominationService.cancelEnrollment(
      ctx,
      String(first._id),
      { reason: 'syn: taken back', version: first.__v ?? 0 },
      scope,
    );
    const again = await enroll(employeeId, sessionId);
    expect(again.status).toBe('enrolled');
    expect(String(again._id)).not.toBe(String(first._id));
    expect(await liveSeats(employeeId, sessionId)).toBe(1);
  });

  it('does not let a deleted seat stand in the way', async () => {
    const [employeeId, sessionId] = [await mkEmployee(), await mkSession()];
    const first = await enroll(employeeId, sessionId);
    await trainingEnrollmentRepository.softDeleteById(String(first._id), { by: HR });
    const again = await enroll(employeeId, sessionId);
    expect(again.status).toBe('enrolled');
    expect(await liveSeats(employeeId, sessionId)).toBe(1);
  });

  it('refuses an approval for somebody HR has already seated', async () => {
    const [employeeId, sessionId] = [await mkEmployee(), await mkSession()];
    await enroll(employeeId, sessionId);
    const nominationId = await mkNomination(employeeId, sessionId);
    await expect(
      trainingNominationService.decide(
        ctx,
        String(nominationId),
        { decision: 'approved', version: 0 },
        scope,
      ),
    ).rejects.toMatchObject({ httpStatus: 409, message: SEAT_TAKEN });
    expect(await liveSeats(employeeId, sessionId)).toBe(1);
  });
});
