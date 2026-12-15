// The HR reads Atlas's Performance Advisor named on 2026-12-13, each read back with `explain`
// against a real mongod: the shipped code's own commands, caught on the wire
// (helpers/explain-plan).
//
//   · «me» — the employee a login belongs to (`findByUserIdSystem`), on every self-service read.
//     The unique `ux_userId` existed all along, but it is partial on `$type: 'objectId'` and a bare
//     equality does not imply that, so each read scanned the registry. The lookup now names the
//     index's condition (`byLinkedUserId`); no index is added;
//   · «الموظفين» as it opens — the employed, newest hire first, and the total
//     (`ix_list_status_hired`);
//   · the reads by origin: the two boot passes and «أخر كود للموظفين الخارجيين» (`ix_origin`);
//   · AT-D2's reclassification of regularization punches, on every start (`ix_manual_note`);
//   · the recruitment timeline's hourly repair scan (`ix_occurredAt`);
//   · and `hr_interviews.ix_stageId`, a prefix of `ix_stage_status`: no longer declared, and
//     dropped by the boot on a database that still holds it.
//
// And those it named on 2026-12-14:
//
//   · the employee pickers for a reader scoped to a branch, newest record first: a page and its
//     total (`ix_list_branch_created`); «التعيينات» for the same reader: its page
//     (`ix_list_branch_created`), while its total still counts the branch's employed
//     (`ix_branchId_status`);
//   · the daily sheet's register (`listAllForSheet`): asked for no order and no collation, so the
//     indexes that bound the employed answer it, and put in code order in memory. No index is
//     added;
//   · one device's enrolments, a page at a time (`hr_attendance_enrollments.ix_device_list`).
//
// The dataset is written straight into the collections: a plan depends on how many rows there are,
// not on how they got there. Every code, name and id is synthetic (employee codes `99xxxxx`).
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { Types } from 'mongoose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { EMPLOYED_STATUSES } from '@ecms/contracts';
import { bootPlatform } from '../../src/platform/kernel/bootstrap';
import { moduleManifests } from '../../src/modules';
import { disconnectMongo } from '../../src/infrastructure/database/mongo';
import { EmployeeModel } from '../../src/modules/hr/employee-management/employees/employee.model';
import { employeeRepository } from '../../src/modules/hr/employee-management/employees/employee.repository';
import {
  migrateEmployeesToRegistry,
  migrateExternalEmployeeNumbers,
} from '../../src/modules/hr/employee-management/employees/employee.migration';
import { AttendancePunchModel } from '../../src/modules/hr/attendance/punches/punch.model';
import { migrateAttendance } from '../../src/modules/hr/attendance';
import { WorkflowEventModel } from '../../src/modules/hr/recruitment/workflow/workflow-event.model';
import { workflowEventRepository } from '../../src/modules/hr/recruitment/workflow/workflow-event.repository';
import { WORKFLOW_OBJECTS } from '../../src/modules/hr/recruitment/workflow/workflow-transitions';
import { InterviewModel } from '../../src/modules/hr/recruitment/interviews/interview.model';
import { migrateRecruitmentWorkflow } from '../../src/modules/hr/recruitment/recruitment.migration';
import {
  AttendanceEnrollmentModel,
  attendanceEnrollmentRepository,
} from '../../src/modules/hr/attendance/enrollments';
import { type ScopeSelector } from '../../src/shared/types';
import {
  commandsOn,
  explainAggregate,
  explainFind,
  explainUpdateSelection,
  summarize,
} from './helpers/explain-plan';

let replSet: MongoMemoryReplSet | null = null;

const resolveMongoUri = async (): Promise<string> => {
  const external = process.env.MONGO_TEST_URI;
  const dbName = `ecms-hr-advisor-test-${Date.now()}`;
  if (external !== undefined && external !== '') {
    const url = new URL(external);
    url.pathname = `/${dbName}`;
    return url.toString();
  }
  replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  return replSet.getUri(dbName);
};

/** Enough rows that reading all of them is a plan the server would really weigh. */
const EMPLOYEES = 2_400;
const PUNCHES = 6_000;
const EVENTS = 3_000;
const PAGE = 25;
const BRANCHES = [new Types.ObjectId(), new Types.ObjectId(), new Types.ObjectId()];
const DEPARTMENT = new Types.ObjectId();
const START = Date.UTC(2025, 0, 1);

/** Every tenth person has left; every fortieth record is deleted; one in eighty is external. */
const statusAt = (i: number): string =>
  i % 10 === 0 ? 'exited' : (EMPLOYED_STATUSES[i % EMPLOYED_STATUSES.length] as string);
const deletedAt = (i: number): boolean => i % 40 === 0;
const externalAt = (i: number): boolean => i % 80 === 3;
const codeAt = (i: number): string =>
  externalAt(i) ? `EX-SYN-${String(i)}` : String(9_900_000 + i);
/** Every other person has a login. */
const userIds = Array.from({ length: EMPLOYEES }, (_unused, i) =>
  i % 2 === 1 ? new Types.ObjectId() : null,
);

const base = (i: number) => ({
  schemaVersion: 1,
  deletedAt: null,
  deletedBy: null,
  createdBy: null,
  updatedBy: null,
  createdAt: new Date(START + i * 3_600_000),
  updatedAt: new Date(START + i * 3_600_000),
  __v: 0,
});

beforeAll(async () => {
  await bootPlatform({ mongoUri: await resolveMongoUri(), modules: moduleManifests });

  await EmployeeModel.collection.insertMany(
    Array.from({ length: EMPLOYEES }, (_unused, i) => ({
      ...base(i),
      code: codeAt(i),
      employeeNumber: codeAt(i),
      origin: externalAt(i) ? 'external' : i % 3 === 0 ? 'direct' : 'recruitment',
      status: statusAt(i),
      userId: userIds[i],
      applicantId: null,
      jobOfferId: null,
      personal: { fullNameAr: 'موظف تجريبي', nationalId: null },
      employment: { branchId: BRANCHES[i % 3], departmentId: DEPARTMENT, managerId: null },
      branchId: BRANCHES[i % 3],
      departmentId: DEPARTMENT,
      sectionId: null,
      // Hire days spread over years, not in insertion order — the page must still come out newest
      // first without sorting anything in memory.
      hiredAt: new Date(START - ((i * 7919) % EMPLOYEES) * 86_400_000),
      isDeleted: deletedAt(i),
    })) as never[],
  );

  const someone = new Types.ObjectId();
  await AttendancePunchModel.collection.insertMany(
    Array.from({ length: PUNCHES }, (_unused, i) => {
      const manual = i % 100 === 0;
      return {
        ...base(i),
        employeeId: someone,
        at: new Date(START + i * 60_000),
        direction: i % 2 === 0 ? 'in' : 'out',
        source: manual ? 'manual' : 'device',
        deviceId: manual ? null : 'TEST-DEVICE-1',
        branchIdAtPunch: BRANCHES[0],
        employeeBranchId: BRANCHES[0],
        importBatchId: manual ? null : 'syn-batch-1',
        supersededBy: null,
        note: manual ? 'SYN typed by HR' : null,
        recordedBy: null,
        isDeleted: false,
      };
    }) as never[],
  );

  await WorkflowEventModel.collection.insertMany(
    Array.from({ length: EVENTS }, (_unused, i) => ({
      ...base(i),
      eventId: `syn-evt-${String(i)}`,
      name: 'syn.event',
      occurredAt: new Date(START + i * 60_000),
      actorUserId: null,
      applicantId: new Types.ObjectId(),
      applicantCode: '',
      object: WORKFLOW_OBJECTS[0],
      entityType: null,
      entityId: null,
      attempt: null,
      from: null,
      to: 'syn',
      reason: null,
      correlationId: `syn-corr-${String(i)}`,
      branchId: null,
      payload: {},
      dispatchedAt: new Date(START + i * 60_000),
      dispatchAttempts: 0,
      dispatchError: null,
      isDeleted: false,
    })) as never[],
  );

  await Promise.all([
    EmployeeModel.createIndexes(),
    AttendancePunchModel.createIndexes(),
    WorkflowEventModel.createIndexes(),
  ]);
}, 240_000);

afterAll(async () => {
  await disconnectMongo();
  if (replSet !== null) await replSet.stop();
});

describe('hr_employees', () => {
  it('finds the employee a login belongs to through ux_userId — linked or not', async () => {
    const linked = userIds[1] as Types.ObjectId;
    const sent = await commandsOn('hr_employees', async () => {
      expect((await employeeRepository.findByUserIdSystem(String(linked)))?.code).toBe(codeAt(1));
      // A login with no employee — an administrator's — is the miss the scan was worst at.
      expect(await employeeRepository.findByUserIdSystem(String(new Types.ObjectId()))).toBeNull();
    });
    const finds = sent.filter((c) => c.commandName === 'find');
    expect(finds).toHaveLength(2);
    for (const find of finds) {
      const plan = await explainFind(EmployeeModel.collection, find);
      expect(plan.indexes, plan.text).toEqual(['ux_userId']);
      expect(plan.stages, plan.text).not.toContain('COLLSCAN');
      expect(plan.keysExamined, plan.text).toBeLessThanOrEqual(1);
      expect(plan.docsExamined, plan.text).toBeLessThanOrEqual(1);
    }
  });

  it('opens «الموظفين» on one page of the employed, newest hire first, read in that order', async () => {
    const employed = Array.from({ length: EMPLOYEES }, (_unused, i) => i).filter(
      (i) => !deletedAt(i) && statusAt(i) !== 'exited',
    ).length;
    const sent = await commandsOn('hr_employees', async () => {
      const page = await employeeRepository.listEmployees({
        filter: { employed: true },
        page: 1,
        pageSize: PAGE,
        sortBy: 'hiredAt',
        sortDir: 'desc',
      });
      expect(page.meta.totalItems).toBe(employed);
      const hired = page.items.map((row) => row.hiredAt.getTime());
      expect(hired).toEqual([...hired].sort((a, b) => b - a));
    });

    const find = sent.find((c) => c.commandName === 'find');
    expect(find).toBeDefined();
    const page = await explainFind(EmployeeModel.collection, find!);
    expect(page.indexes, page.text).toEqual(['ix_list_status_hired']);
    expect(page.sortsInMemory, page.text).toBe(false);
    expect(page.returned, page.text).toBe(PAGE);
    expect(page.docsExamined, page.text).toBe(PAGE);

    const count = sent.find((c) => c.commandName === 'aggregate');
    expect(count).toBeDefined();
    const total = await explainAggregate(EmployeeModel.collection, count!);
    expect(total.indexes, total.text).toEqual(['ix_list_status_hired']);
    expect(total.docsExamined, total.text).toBe(0);
  });

  it('opens the employee pickers for one branch on one page, newest record first, read in that order', async () => {
    const branch: ScopeSelector = {
      scope: 'branch',
      userId: String(new Types.ObjectId()),
      branchId: String(BRANCHES[0]),
      departmentId: null,
      sectionId: null,
    };
    const inBranch = Array.from({ length: EMPLOYEES }, (_unused, i) => i).filter(
      (i) => i % 3 === 0 && !deletedAt(i),
    ).length;
    const sent = await commandsOn('hr_employees', async () => {
      // As `GET /hr/employees` sends it with no `sortBy`: the contract's `desc`, and no column.
      const page = await employeeRepository.listEmployees({
        filter: {},
        page: 1,
        pageSize: PAGE,
        sortDir: 'desc',
        scope: branch,
      });
      expect(page.meta.totalItems).toBe(inBranch);
      const created = page.items.map((row) => row.createdAt.getTime());
      expect(created).toEqual([...created].sort((a, b) => b - a));
    });

    const find = sent.find((c) => c.commandName === 'find');
    expect(find).toBeDefined();
    const page = await explainFind(EmployeeModel.collection, find!);
    expect(page.indexes, page.text).toEqual(['ix_list_branch_created']);
    expect(page.sortsInMemory, page.text).toBe(false);
    expect(page.docsExamined, page.text).toBe(PAGE);

    const count = sent.find((c) => c.commandName === 'aggregate');
    expect(count).toBeDefined();
    const total = await explainAggregate(EmployeeModel.collection, count!);
    expect(total.indexes, total.text).toEqual(['ix_list_branch_created']);
    expect(total.docsExamined, total.text).toBe(0);
  });

  it('opens «التعيينات» for one branch on one page through ix_list_branch_created, its total through the employed', async () => {
    const branch: ScopeSelector = {
      scope: 'branch',
      userId: String(new Types.ObjectId()),
      branchId: String(BRANCHES[0]),
      departmentId: null,
      sectionId: null,
    };
    const sent = await commandsOn('hr_employees', async () => {
      // As HiredEmployeesPage sends it: the employed, hired through recruitment or directly.
      const page = await employeeRepository.listEmployees({
        filter: { employed: true, origin: ['recruitment', 'direct'] },
        page: 1,
        pageSize: PAGE,
        sortDir: 'desc',
        scope: branch,
      });
      expect(page.items.length).toBe(PAGE);
      const created = page.items.map((row) => row.createdAt.getTime());
      expect(created).toEqual([...created].sort((a, b) => b - a));
    });

    const find = sent.find((c) => c.commandName === 'find');
    expect(find).toBeDefined();
    const page = await explainFind(EmployeeModel.collection, find!);
    expect(page.indexes, page.text).toEqual(['ix_list_branch_created']);
    expect(page.sortsInMemory, page.text).toBe(false);
    // The newest rows of the branch, a few of them not employed or not hired: a page and a little.
    expect(page.docsExamined, page.text).toBeLessThanOrEqual(PAGE + 2);

    // The total names status and origin, which the branch's status index answers.
    const count = sent.find((c) => c.commandName === 'aggregate');
    expect(count).toBeDefined();
    const total = await explainAggregate(EmployeeModel.collection, count!);
    expect(total.indexes, total.text).toEqual(['ix_branchId_status']);
  });

  it('reads the daily sheet’s register with no order and no collation, and orders it by code itself', async () => {
    const employed = Array.from({ length: EMPLOYEES }, (_unused, i) => i).filter(
      (i) => !deletedAt(i) && statusAt(i) !== 'exited',
    );
    const inBranch = employed.filter((i) => i % 3 === 0);
    /**
     * Code order with numbers compared as numbers, which is what the `en`/`numericOrdering`
     * collation gave: the 7-digit codes by value, then the external ones by their number. Built
     * from the dataset, not with the collator the repository uses.
     */
    const byNumber = (people: number[]): string[] => [
      ...people.filter((i) => !externalAt(i)).map(codeAt),
      ...people.filter(externalAt).map(codeAt),
    ];
    // What makes the assertion below mean something: as plain text, `EX-SYN-163` sorts before
    // `EX-SYN-3`, so a register in text order, or in no order at all, fails it.
    expect(byNumber(employed)).not.toEqual([...byNumber(employed)].sort());
    expect(byNumber(inBranch)).not.toEqual([...byNumber(inBranch)].sort());

    const sent = await commandsOn('hr_employees', async () => {
      const all = await employeeRepository.listAllForSheet({ employed: true }, 10_000);
      expect(all.map((row) => row.code)).toEqual(byNumber(employed));
      const one = await employeeRepository.listAllForSheet(
        { employed: true, branchId: [String(BRANCHES[0])] },
        10_000,
      );
      expect(one.map((row) => row.code)).toEqual(byNumber(inBranch));
    });
    const finds = sent.filter((c) => c.commandName === 'find');
    expect(finds).toHaveLength(2);
    for (const find of finds) {
      // The collation took `status` off every index: it must not come back, and no order is asked.
      expect(find.command['collation']).toBeUndefined();
      expect(find.command['sort']).toBeUndefined();
    }

    const all = await explainFind(EmployeeModel.collection, finds[0]!);
    expect(all.indexes, all.text).toEqual(['ix_list_status_hired']);
    expect(all.sortsInMemory, all.text).toBe(false);
    expect(all.docsExamined, all.text).toBe(employed.length);
    const branch = await explainFind(EmployeeModel.collection, finds[1]!);
    expect(branch.indexes, branch.text).toEqual(['ix_branchId_status']);
    expect(branch.sortsInMemory, branch.text).toBe(false);
    expect(branch.docsExamined, branch.text).toBe(inBranch.length);
  });

  it('reads by origin through ix_origin — the two boot passes and the last external code', async () => {
    const externals = Array.from({ length: EMPLOYEES }, (_unused, i) => i).filter(externalAt);
    const sent = await commandsOn('hr_employees', async () => {
      expect(await migrateEmployeesToRegistry()).toBe(0);
      expect(await migrateExternalEmployeeNumbers()).toBe(0);
      expect(await employeeRepository.findLastExternalCode()).toBe(
        codeAt(externals[externals.length - 1] as number),
      );
    });

    const registry = sent.find(
      (c) => c.commandName === 'find' && JSON.stringify(c.command['filter']).includes('$exists'),
    );
    expect(registry).toBeDefined();
    const legacy = await explainFind(EmployeeModel.collection, registry!);
    expect(legacy.indexes, legacy.text).toEqual(['ix_origin']);
    expect(legacy.docsExamined, legacy.text).toBe(0);

    const numbers = sent.find((c) => c.commandName === 'update');
    expect(numbers).toBeDefined();
    const renumber = await explainUpdateSelection(EmployeeModel.collection, numbers!);
    expect(renumber.indexes, renumber.text).toEqual(['ix_origin']);
    expect(renumber.docsExamined, renumber.text).toBe(externals.length);

    const last = sent.find(
      (c) => c.commandName === 'find' && JSON.stringify(c.command['filter']).includes('external'),
    );
    expect(last).toBeDefined();
    const lastCode = await explainFind(EmployeeModel.collection, last!);
    expect(lastCode.indexes, lastCode.text).toEqual(['ix_origin']);
    expect(lastCode.docsExamined, lastCode.text).toBe(externals.length);
  });
});

describe('hr_attendance_punches', () => {
  it('finds AT-D2’s regularization punches through ix_manual_note, on every start', async () => {
    const written = [new Types.ObjectId(), new Types.ObjectId()];
    await AttendancePunchModel.collection.insertMany(
      written.map((regularizationId, i) => ({
        ...base(PUNCHES + i),
        employeeId: new Types.ObjectId(),
        at: new Date(START - (i + 1) * 60_000),
        direction: 'in',
        source: 'manual',
        deviceId: null,
        branchIdAtPunch: BRANCHES[0],
        employeeBranchId: BRANCHES[0],
        importBatchId: null,
        supersededBy: null,
        note: `regularization ${String(regularizationId)}`,
        recordedBy: null,
        isDeleted: false,
      })) as never[],
    );

    const sent = await commandsOn('hr_attendance_punches', () => migrateAttendance());
    const reclassify = sent.find(
      (c) =>
        c.commandName === 'update' &&
        JSON.stringify((c.command['updates'] as { q: unknown }[])[0]?.q).includes('"note"'),
    );
    expect(reclassify).toBeDefined();
    expect(
      await AttendancePunchModel.countDocuments({
        source: 'regularization',
        note: { $regex: '^regularization ' },
      }),
    ).toBe(written.length);

    // The steady state of every start from here on: nothing to reclassify, and nothing read.
    const steady = await explainUpdateSelection(AttendancePunchModel.collection, reclassify!);
    expect(steady.indexes, steady.text).toEqual(['ix_manual_note']);
    expect(steady.docsExamined, steady.text).toBe(0);
    expect(steady.keysExamined, steady.text).toBe(0);

    // And with a punch to reclassify, only that punch is read — never the other manual ones.
    await AttendancePunchModel.collection.updateOne(
      { note: `regularization ${String(written[0])}` },
      { $set: { source: 'manual' } },
    );
    const one = await explainUpdateSelection(AttendancePunchModel.collection, reclassify!);
    expect(one.indexes, one.text).toEqual(['ix_manual_note']);
    expect(one.returned, one.text).toBe(1);
    expect(one.docsExamined, one.text).toBe(1);
  });
});

describe('hr_recruitment_events', () => {
  it('reads the timeline repair’s batch, newest first, through ix_occurredAt', async () => {
    const batch = 50;
    const sent = await commandsOn('hr_recruitment_events', async () => {
      const events = await workflowEventRepository.listForReconciliation(batch);
      expect(events[0]?.eventId).toBe(`syn-evt-${String(EVENTS - 1)}`);
    });
    const find = sent.find((c) => c.commandName === 'find');
    expect(find).toBeDefined();
    const plan = await explainFind(WorkflowEventModel.collection, find!);
    expect(plan.indexes, plan.text).toEqual(['ix_occurredAt']);
    expect(plan.sortsInMemory, plan.text).toBe(false);
    expect(plan.docsExamined, plan.text).toBe(batch);
  });
});

describe('hr_interviews', () => {
  it('declares no ix_stageId, and the boot drops one a database still holds', async () => {
    const declared = InterviewModel.schema
      .indexes()
      .map(([, options]) => (options as { name?: string }).name);
    expect(declared).toContain('ix_stage_status');
    expect(declared).not.toContain('ix_stageId');

    await InterviewModel.collection.createIndex({ stageId: 1 }, { name: 'ix_stageId' });
    await migrateRecruitmentWorkflow();
    const names = (await InterviewModel.collection.indexes()).map((index) => index.name);
    expect(names).not.toContain('ix_stageId');
    expect(names).toContain('ix_stage_status');

    // A read by the stage alone goes on being served — by the index it was a prefix of.
    const plan = summarize(
      await InterviewModel.collection
        .find({ stageId: new Types.ObjectId() })
        .explain('executionStats'),
    );
    expect(plan.indexes, plan.text).toEqual(['ix_stage_status']);
  });
});

describe('hr_attendance_enrollments', () => {
  it('lists one device’s enrolments a page at a time through ix_device_list, in enrolment-number order', async () => {
    const devices = [new Types.ObjectId(), new Types.ObjectId()];
    const PER_DEVICE = 300;
    await AttendanceEnrollmentModel.collection.insertMany(
      devices.flatMap((deviceId, d) =>
        Array.from({ length: PER_DEVICE }, (_unused, i) => ({
          ...base(i),
          deviceId,
          enrollmentNo: String(100_000 + i),
          employeeId: new Types.ObjectId(),
          employeeBranchId: BRANCHES[d],
          note: null,
          isDeleted: false,
        })),
      ) as never[],
    );
    await AttendanceEnrollmentModel.createIndexes();
    const branch: ScopeSelector = {
      scope: 'branch',
      userId: String(new Types.ObjectId()),
      branchId: String(BRANCHES[0]),
      departmentId: null,
      sectionId: null,
    };

    const sent = await commandsOn('hr_attendance_enrollments', async () => {
      // `desc`: the contract's default, which is what reaches the repository.
      const page = await attendanceEnrollmentRepository.listFiltered(
        { deviceId: String(devices[0]) },
        { page: 1, pageSize: PAGE, sortDir: 'desc' },
        branch,
      );
      expect(page.meta.totalItems).toBe(PER_DEVICE);
      const numbers = page.items.map((row) => row.enrollmentNo);
      expect(numbers[0]).toBe(String(100_000 + PER_DEVICE - 1));
      expect(numbers).toEqual([...numbers].sort().reverse());
    });
    const find = sent.find((c) => c.commandName === 'find');
    expect(find).toBeDefined();
    const plan = await explainFind(AttendanceEnrollmentModel.collection, find!);
    expect(plan.indexes, plan.text).toEqual(['ix_device_list']);
    expect(plan.sortsInMemory, plan.text).toBe(false);
    expect(plan.docsExamined, plan.text).toBe(PAGE);
  });
});
