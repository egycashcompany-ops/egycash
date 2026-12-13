// The lines matched by name handed over to their employees, against a real mongo — «عايزك تعتمدهم
// وتسجلهم على الأشخاص» (2026-11-30).
//
// What a source-reading test cannot see: nothing done before the import's run row exists; a line
// still in stock handed over to the employee the network registers it to, as a hand-over does it —
// the interval, the line, the history and a paper of its own with the next F-14 number — and the
// note «غير مؤكدة» taken off while its other notes stay; a line the IT team handed over since, an
// employee who has left and a number not on the register each left exactly as they are and
// reported; and the whole thing done once.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { Types } from 'mongoose';
import { bootPlatform } from '../../src/platform/kernel/bootstrap';
import { moduleManifests } from '../../src/modules';
import { disconnectMongo } from '../../src/infrastructure/database/mongo';
import { EmployeeModel } from '../../src/modules/hr/employee-management/employees/employee.model';
import { ItMobileLineModel } from '../../src/modules/it/mobile-lines/mobile-line.model';
import { ItMobileLineAssignmentModel } from '../../src/modules/it/mobile-lines/line-assignment.model';
import { ItMobileLineEventModel } from '../../src/modules/it/mobile-lines/line-event.model';
import { ItMobileLineReceiptModel } from '../../src/modules/it/mobile-lines/line-receipt.model';
import { ItGoLiveRunModel } from '../../src/modules/it/go-live/go-live-run.model';
import { IT_MOBILE_LINES_MARK } from '../../src/modules/it/go-live/mobile-lines';
import {
  IT_MOBILE_LINES_CONFIRMED_MARK,
  MOBILE_LINES_CONFIRMED_NOTE,
  confirmItMobileLines,
  type ConfirmedLineRow,
} from '../../src/modules/it/go-live/mobile-lines-confirmed';

let replset: MongoMemoryReplSet | undefined;

const resolveMongoUri = async (): Promise<string> => {
  if (process.env['MONGO_TEST_URI'] !== undefined) return process.env['MONGO_TEST_URI'];
  replset = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' } });
  return replset.getUri();
};

const AT = new Date('2026-11-30T09:00:00.000Z');
const BRANCH = new Types.ObjectId();
const DEPARTMENT = new Types.ObjectId();
const WALEED = new Types.ObjectId();
const SAMEH = new Types.ObjectId();
const LEAVER = new Types.ObjectId();
const OTHER = new Types.ObjectId();

const plantEmployee = async (
  _id: Types.ObjectId,
  code: string,
  fullNameAr: string,
  status: 'active' | 'exited',
): Promise<void> => {
  await EmployeeModel.collection.insertOne({
    _id,
    employeeNumber: code.slice(-4),
    code,
    status,
    personal: { fullNameAr, nationalId: '29001010100013' },
    employment: {
      jobTitleId: new Types.ObjectId(),
      departmentId: DEPARTMENT,
      sectionId: null,
      branchId: BRANCH,
    },
    branchId: BRANCH,
    departmentId: DEPARTMENT,
    sectionId: null,
    userId: null,
    exit: null,
    isDeleted: false,
    deletedAt: null,
    __v: 0,
  });
};

const registered = (name: string, code: string): string =>
  `مسجّل في الشبكة باسم: ${name} (${code}) — مطابقة بالاسم فقط وغير مؤكدة`;

const plantLine = async (
  phoneNumber: string,
  notes: string | null,
  over: Record<string, unknown> = {},
): Promise<Types.ObjectId> => {
  const _id = new Types.ObjectId();
  await ItMobileLineModel.collection.insertOne({
    _id,
    network: 'etisalat',
    phoneNumber,
    accountNumber: '9.000003',
    ratePlan: 'B.Pro 80 CL0',
    simKind: 'physical',
    simSerial: null,
    status: 'inStock',
    branchId: BRANCH,
    currentAssignmentId: null,
    notes,
    schemaVersion: 1,
    isDeleted: false,
    deletedAt: null,
    __v: 0,
    ...over,
  });
  return _id;
};

const LIST: ConfirmedLineRow[] = [
  { key: 'Etisalat صف 74', phoneNumber: '01000005534', employeeCode: '9900006' },
  { key: 'Etisalat صف 225', phoneNumber: '01000005572', employeeCode: '9900007' },
  // Handed over by the IT team since the import — to somebody else.
  { key: 'Etisalat صف 26', phoneNumber: '01000005394', employeeCode: '9900006' },
  // The employee has left since.
  { key: 'Etisalat صف 30', phoneNumber: '01122200030', employeeCode: '9900001' },
  // Not on the register at all.
  { key: 'Etisalat صف 31', phoneNumber: '01122200031', employeeCode: '9900006' },
  // In stock again, but the IT team handed it over since the import and took it back.
  { key: 'Etisalat صف 32', phoneNumber: '01122200032', employeeCode: '9900007' },
];

const lineByNumber = (phoneNumber: string) =>
  ItMobileLineModel.findOne({ phoneNumber, isDeleted: false }).lean().exec();

beforeAll(async () => {
  await bootPlatform({ mongoUri: await resolveMongoUri(), modules: moduleManifests });
  await plantEmployee(WALEED, '9900006', 'وليد صفوت جلال صفوت', 'active');
  await plantEmployee(SAMEH, '9900007', 'سامح فوزي عبد الحميد', 'active');
  await plantEmployee(LEAVER, '9900001', 'شريف ممدوح فاروق عزمي', 'exited');
  await plantEmployee(OTHER, '9900008', 'ناجي رفعت سلامة', 'active');
  await plantLine('01000005534', registered('وليد صفوت جلال صفوت', '9900006'));
  // Its other note stays when the registration is taken off.
  await plantLine('01000005572', `خط احتياطي، ${registered('سامح فوزي عبد الحميد', '9900007')}`);
  const held = await plantLine('01000005394', registered('وليد صفوت جلال صفوت', '9900006'), {
    status: 'assigned',
  });
  const interval = await ItMobileLineAssignmentModel.collection.insertOne({
    lineId: held,
    holderKind: 'employee',
    assignedToEmployeeId: OTHER,
    vehicleCode: null,
    vehiclePlate: null,
    assignedByUserId: new Types.ObjectId(),
    assignedAt: new Date('2026-11-19T11:49:00.000Z'),
    returnedAt: null,
    returnedToUserId: null,
    notes: null,
    branchId: BRANCH,
    receiptId: null,
    isDeleted: false,
    deletedAt: null,
    __v: 0,
  });
  await ItMobileLineModel.collection.updateOne(
    { _id: held },
    { $set: { currentAssignmentId: interval.insertedId } },
  );
  await plantLine('01122200030', registered('شريف ممدوح فاروق عزمي', '9900001'));
  const returned = await plantLine('01122200032', registered('سامح فوزي عبد الحميد', '9900007'));
  await ItMobileLineAssignmentModel.collection.insertOne({
    lineId: returned,
    holderKind: 'employee',
    assignedToEmployeeId: OTHER,
    vehicleCode: null,
    vehiclePlate: null,
    assignedByUserId: new Types.ObjectId(),
    assignedAt: new Date('2026-11-02T09:00:00.000Z'),
    returnedAt: new Date('2026-11-10T09:00:00.000Z'),
    returnedToUserId: new Types.ObjectId(),
    notes: null,
    branchId: BRANCH,
    receiptId: null,
    isDeleted: false,
    deletedAt: null,
    __v: 0,
  });
}, 120_000);

afterAll(async () => {
  await disconnectMongo();
  await replset?.stop();
});

describe('handing over the lines matched by name', () => {
  it('refuses — writing nothing — until the lines are imported', async () => {
    expect(await confirmItMobileLines(LIST, AT)).toEqual({
      status: 'refused',
      reason: 'linesNotImported',
    });
    expect(await ItMobileLineAssignmentModel.countDocuments({}).exec()).toBe(2);
    expect(
      await ItGoLiveRunModel.countDocuments({ key: IT_MOBILE_LINES_CONFIRMED_MARK }).exec(),
    ).toBe(0);

    await ItGoLiveRunModel.collection.insertOne({
      key: IT_MOBILE_LINES_MARK,
      at: new Date('2026-10-20T09:00:00.000Z'),
      outcome: {},
    });
  });

  it('hands each line still in stock to its employee, as a hand-over does', async () => {
    const outcome = await confirmItMobileLines(LIST, AT);

    expect(outcome).toEqual({
      status: 'done',
      handedOver: [
        {
          key: 'Etisalat صف 74',
          phoneNumber: '01000005534',
          employeeCode: '9900006',
          formNumber: 1,
        },
        {
          key: 'Etisalat صف 225',
          phoneNumber: '01000005572',
          employeeCode: '9900007',
          formNumber: 2,
        },
      ],
      skipped: [
        {
          key: 'Etisalat صف 26',
          phoneNumber: '01000005394',
          employeeCode: '9900006',
          reason: 'notInStock',
          status: 'assigned',
        },
        {
          key: 'Etisalat صف 30',
          phoneNumber: '01122200030',
          employeeCode: '9900001',
          reason: 'leftCompany',
        },
        {
          key: 'Etisalat صف 31',
          phoneNumber: '01122200031',
          employeeCode: '9900006',
          reason: 'missing',
        },
        {
          key: 'Etisalat صف 32',
          phoneNumber: '01122200032',
          employeeCode: '9900007',
          reason: 'handledSince',
          status: 'inStock',
        },
      ],
      firstReceipt: 1,
      lastReceipt: 2,
    });

    // The line: handed over, its open interval named, the registration note off — and only that.
    const waleed = await lineByNumber('01000005534');
    expect(waleed).toMatchObject({ status: 'assigned', notes: null, __v: 1 });
    const sameh = await lineByNumber('01000005572');
    expect(sameh).toMatchObject({ status: 'assigned', notes: 'خط احتياطي' });

    // The interval: to the employee, by nobody's hand, open, naming its paper.
    const interval = await ItMobileLineAssignmentModel.findById(waleed?.currentAssignmentId)
      .lean()
      .exec();
    expect(interval).toMatchObject({
      holderKind: 'employee',
      assignedByUserId: null,
      assignedAt: AT,
      returnedAt: null,
      notes: MOBILE_LINES_CONFIRMED_NOTE,
    });
    expect(String(interval?.assignedToEmployeeId)).toBe(String(WALEED));
    expect(String(interval?.lineId)).toBe(String(waleed?._id));
    expect(String(interval?.branchId)).toBe(String(BRANCH));

    // ONE paper per line, the next numbers of the form, HR's snapshot on each.
    const receipts = await ItMobileLineReceiptModel.find({}).sort({ formNumber: 1 }).lean().exec();
    expect(receipts.map((r) => [r.formNumber, r.line.phoneNumber, r.employeeCode])).toEqual([
      [1, '01000005534', '9900006'],
      [2, '01000005572', '9900007'],
    ]);
    expect(receipts[0]).toMatchObject({
      employeeName: 'وليد صفوت جلال صفوت',
      issuedByUserId: null,
      issuedAt: AT,
      signedCopy: null,
    });
    expect(String(receipts[0]?._id)).toBe(String(interval?.receiptId));
    expect(String(receipts[0]?.line.assignmentId)).toBe(String(interval?._id));

    // The history says who received it and on which paper — above the note taken off, which is
    // an edit of the line, as the register's own edit writes one.
    const history = await ItMobileLineEventModel.find({ subjectId: waleed?._id as Types.ObjectId })
      .sort({ at: -1, _id: -1 })
      .lean()
      .exec();
    expect(history.map((event) => event.type)).toEqual(['assigned', 'updated']);
    expect(history[1]).toMatchObject({
      actorUserId: null,
      metadata: { fields: ['notes'] },
      notes: MOBILE_LINES_CONFIRMED_NOTE,
    });
    expect(history[0]).toMatchObject({
      type: 'assigned',
      actorUserId: null,
      notes: MOBILE_LINES_CONFIRMED_NOTE,
      metadata: {
        assignmentId: String(interval?._id),
        holderKind: 'employee',
        employeeId: String(WALEED),
        employeeCode: '9900006',
        employeeName: 'وليد صفوت جلال صفوت',
        vehicleCode: null,
        vehiclePlate: null,
        receiptId: String(receipts[0]?._id),
        formNumber: 1,
      },
    });

    // Left exactly as they were: the line held by somebody else, and the leaver's.
    const held = await lineByNumber('01000005394');
    expect(held).toMatchObject({
      status: 'assigned',
      notes: registered('وليد صفوت جلال صفوت', '9900006'),
    });
    expect(
      await ItMobileLineAssignmentModel.countDocuments({ lineId: held?._id as Types.ObjectId }).exec(),
    ).toBe(1);
    expect(await lineByNumber('01122200030')).toMatchObject({
      status: 'inStock',
      currentAssignmentId: null,
      notes: registered('شريف ممدوح فاروق عزمي', '9900001'),
    });
    expect(await lineByNumber('01122200032')).toMatchObject({
      status: 'inStock',
      currentAssignmentId: null,
      notes: registered('سامح فوزي عبد الحميد', '9900007'),
      __v: 0,
    });

    const run = await ItGoLiveRunModel.findOne({ key: IT_MOBILE_LINES_CONFIRMED_MARK })
      .lean()
      .exec();
    expect(run?.outcome).toMatchObject({ firstReceipt: 1, lastReceipt: 2 });
  });

  it('happens once: a second boot writes nothing', async () => {
    expect((await confirmItMobileLines(LIST, AT)).status).toBe('alreadyDone');
    expect(await ItMobileLineAssignmentModel.countDocuments({}).exec()).toBe(4);
    expect(await ItMobileLineReceiptModel.countDocuments({}).exec()).toBe(2);
    expect(await ItMobileLineEventModel.countDocuments({}).exec()).toBe(4);
  });
});
