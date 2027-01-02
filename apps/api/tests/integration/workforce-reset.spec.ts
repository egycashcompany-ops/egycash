// The workforce reset, against a real database.
//
// The classification is unit-tested (`src/workforce-reset/targets.spec.ts`); this proves what
// actually happens to rows. Every claim here is one that, if wrong, destroys something
// irreplaceable or locks somebody out:
//
//   • the administrators survive, and everybody else goes;
//   • a dry run deletes nothing at all;
//   • employee-scoped rows go;
//   • the untouchable collections are not modified — not one field;
//   • the audit trail survives an account being deleted;
//   • with no administrator, the reset refuses rather than emptying the account table.
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import mongoose, { Types } from 'mongoose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bootPlatform } from '../../src/platform/kernel/bootstrap';
import { moduleManifests } from '../../src/modules';
import { disconnectMongo } from '../../src/infrastructure/database/mongo';
import { runReset, findSurvivors } from '../../src/workforce-reset/reset';

let replSet: MongoMemoryReplSet | null = null;

const db = () => {
  const connection = mongoose.connection.db;
  if (connection === undefined) throw new Error('no connection');
  return connection;
};

const oid = () => new Types.ObjectId();

const resolveMongoUri = async (): Promise<string> => {
  const external = process.env.MONGO_TEST_URI;
  const dbName = `ecms-workforce-reset-test-${Date.now()}`;
  if (external !== undefined && external !== '') {
    const url = new URL(external);
    url.pathname = `/${dbName}`;
    return url.toString();
  }
  replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  return replSet.getUri(dbName);
};

const ADMIN = oid();
const HR_ADMIN = oid();
const STAFF = oid();
const APPLICANT = oid();
const EMPLOYEE = oid();
// The administrator is on the payroll too, and needs an employee of their OWN: `users.ux_employeeId`
// is unique, so two accounts cannot name one employee. That is the state the last test here is
// about — an administrator who survives while the employee they are linked to does not.
const ADMIN_EMPLOYEE = oid();
/** A candidate mid-application: untouched by a default run, erased by `--include-recruitment`. */
const APPLICANT_PERSON = oid();

// Resolved in `seed()`, not generated here: the boot seeds some of these roles itself, so the
// fixture has to adopt whatever id boot gave them rather than assert one of its own.
let SUPER_ROLE: Types.ObjectId;
let PLATFORM_ROLE: Types.ObjectId;
let ESS_ROLE: Types.ObjectId;

/**
 * Adopt the role boot created, or create it. The boot already seeds `employee-self-service` (and
 * may seed the two administrator roles), so inserting them here collides on `ux_key`; the id that
 * matters is the one the assignments point at, whoever wrote the row.
 */
const ensureRole = async (key: string): Promise<Types.ObjectId> => {
  await db()
    .collection('roles')
    .updateOne({ key } as never, { $setOnInsert: { key, isSystem: true } } as never, {
      upsert: true,
    });
  const role = await db().collection('roles').findOne({ key } as never);
  if (role === null) throw new Error(`role ${key} missing after upsert`);
  return role._id as Types.ObjectId;
};

/**
 * Two administrators, two doomed accounts, and — the trap — the doomed ones hold
 * `employee-self-service`, which IS a system role. A survival test keyed on "holds a system role"
 * would spare them, and with them the entire workforce.
 */
const seed = async (): Promise<void> => {
  SUPER_ROLE = await ensureRole('super-admin');
  PLATFORM_ROLE = await ensureRole('platform-admin');
  ESS_ROLE = await ensureRole('employee-self-service');

  // `isDeleted: false` on every row is not decoration: `ux_email`, `ux_username` and
  // `ux_userId_roleId_scope` are all partial on it, so rows without the field are exempt from the
  // uniqueness the real system enforces. These are meant to be rows the database would accept.
  await db().collection('users').insertMany([
    {
      _id: ADMIN,
      username: 'admin@ecms.local',
      email: 'admin@ecms.local',
      employeeId: ADMIN_EMPLOYEE,
      isDeleted: false,
    },
    { _id: HR_ADMIN, username: 'hr@ecms.local', email: 'hr@ecms.local', employeeId: null, isDeleted: false },
    { _id: STAFF, username: 'br1000001', email: 'staff@ecms.com', employeeId: EMPLOYEE, isDeleted: false },
    {
      _id: APPLICANT,
      username: 'applicant-app-2026-000079',
      email: null,
      employeeId: null,
      isDeleted: false,
    },
  ] as never);

  await db().collection('role_assignments').insertMany([
    { userId: ADMIN, roleId: SUPER_ROLE, validFrom: null, validTo: null, isDeleted: false },
    // EXPIRED, and it must still save this account: deleting an administrator whose grant lapsed
    // last week locks a real person out of a system that has just been emptied.
    {
      userId: HR_ADMIN,
      roleId: PLATFORM_ROLE,
      validFrom: null,
      validTo: new Date('2020-01-01'),
      isDeleted: false,
    },
    { userId: STAFF, roleId: ESS_ROLE, validFrom: null, validTo: null, isDeleted: false },
    { userId: APPLICANT, roleId: ESS_ROLE, validFrom: null, validTo: null, isDeleted: false },
  ] as never);

  await db()
    .collection('hr_employees')
    .insertMany([
      { _id: EMPLOYEE, code: '9910004', employeeNumber: '0004', isDeleted: false },
      { _id: ADMIN_EMPLOYEE, code: '9910005', employeeNumber: '0005', isDeleted: false },
    ] as never);

  // Employee-scoped rows, which go.
  await db().collection('hr_payslips').insertMany([{ _id: oid(), employeeId: EMPLOYEE }] as never);
  await db().collection('hr_leave_requests').insertMany([{ _id: oid(), employeeId: EMPLOYEE }] as never);
  await db()
    .collection('operations_crew_assignments')
    .insertMany([{ _id: oid(), captainEmployeeIds: [EMPLOYEE] }] as never);

  // Untouchable rows, which must survive UNMODIFIED.
  await db()
    .collection('gold_receiving_receipts')
    .insertMany([{ _id: oid(), teamLeaderEmployeeId: EMPLOYEE, grams: 5000 }] as never);
  await db()
    .collection('fleet_violations')
    .insertMany([{ _id: oid(), driverEmployeeId: EMPLOYEE, fine: 300 }] as never);
  await db()
    .collection('hr_job_offers')
    .insertMany([{ _id: oid(), hiredEmployeeId: EMPLOYEE, code: 'JO-2026-000001' }] as never);

  // The recruitment pipeline, which a DEFAULT run leaves entirely alone.
  await db()
    .collection('hr_applicants')
    .insertMany([{ _id: APPLICANT_PERSON, code: 'APP-2026-000079', isDeleted: false }] as never);
  await db()
    .collection('hr_screenings')
    .insertMany([{ _id: oid(), applicantId: APPLICANT_PERSON }] as never);
  // Named ONLY inside a subdocument array — invisible to a top-level schema walk.
  await db()
    .collection('hr_evaluation_batches')
    .insertMany([{ _id: oid(), items: [{ applicantId: APPLICANT_PERSON }] }] as never);

  // User-scoped rows for a doomed account, and the audit entry that must outlive it.
  await db().collection('sessions').insertMany([{ _id: oid(), userId: STAFF }] as never);
  await db().collection('push_subscriptions').insertMany([{ _id: oid(), userId: STAFF }] as never);
  await db()
    .collection('audit_logs')
    .insertMany([{ _id: oid(), userId: STAFF, action: 'update' }] as never);
};

beforeAll(async () => {
  await bootPlatform({ mongoUri: await resolveMongoUri(), modules: moduleManifests });
  await seed();
}, 240_000);

afterAll(async () => {
  await disconnectMongo();
  if (replSet !== null) await replSet.stop();
});

describe('who survives a workforce reset', () => {
  it('keeps the two administrators and nobody else — an expired grant still saves an account', async () => {
    const survivors = await findSurvivors();
    expect(survivors.map((s) => s.username).sort()).toEqual(['admin@ecms.local', 'hr@ecms.local']);
    expect(survivors.find((s) => s.username === 'hr@ecms.local')?.roles).toEqual(['platform-admin']);
  });

  /**
   * The trap `employee-self-service` sets. It is an `isSystem` role granted to every employee with
   * a login, so "keeps a system role" spares the whole workforce and the reset does nothing.
   */
  it('does not spare an account merely for holding a system role', async () => {
    const survivors = await findSurvivors();
    expect(survivors.map((s) => s.username)).not.toContain('br1000001');
    expect(survivors.map((s) => s.username)).not.toContain('applicant-app-2026-000079');
  });
});

describe('a dry run', () => {
  it('counts what would go and deletes none of it', async () => {
    const report = await runReset({ write: false });
    expect(report.mode).toBe('dry-run');
    expect(report.employees).toBe(2);
    expect(report.doomed.map((d) => d.username).sort()).toEqual([
      'applicant-app-2026-000079',
      'br1000001',
    ]);

    // `null`, not 0: recruitment was not part of this run, which is a different fact from
    // "there were no applicants".
    expect(report.applicants).toBeNull();
    expect(report.recruitment).toEqual([]);

    // Nothing moved.
    expect(await db().collection('hr_employees').countDocuments({})).toBe(2);
    expect(await db().collection('users').countDocuments({})).toBe(4);
    expect(await db().collection('hr_payslips').countDocuments({})).toBe(1);
    expect(await db().collection('sessions').countDocuments({})).toBe(1);
  }, 240_000);

  it('reports the untouchable collections and what they hold, without touching them', async () => {
    const report = await runReset({ write: false });
    const gold = report.untouched.find((u) => u.collection === 'gold_receiving_receipts');
    expect(gold?.documentsNamingAnEmployee).toBe(1);
    expect(report.untouched.map((u) => u.collection)).toEqual([
      // A goods receipt names its store's keeper, and says what arrived of a purchase order.
      'administration_goods_receipts',
      // A material request names its requester, and what the store gives out cites it.
      'administration_material_requests',
      // A purchase request names its requester, and the RFQ, the PO and the receipt cite it.
      'administration_purchase_requests',
      // A stock adjustment names its store's keeper, and the ledger cites it.
      'administration_stock_adjustments',
      // A stock issue names who received the goods, and the ledger cites it too.
      'administration_stock_issues',
      // A stock return names who handed the goods back, and the ledger cites it as well.
      'administration_stock_returns',
      // A supplier return names its store's keeper too, and says what went back of a goods receipt.
      'administration_supplier_returns',
      // A warehouse names its keeper and outlives them: the ledger and the store documents cite it.
      'administration_warehouses',
      'atm_maintenances',
      // Compliance and Risks: the «seen» log is evidence of who opened a file, and a folder is the
      // department's shelf — a viewer who is gone matches nobody.
      'compliance_document_access',
      'compliance_folders',
      // A row of the negative lists may name who entered it; it is about whom the company screens.
      'compliance_list_entries',
      // An accident is a record about the VEHICLE and the money, with the driver named on it —
      // so it is kept, and the report has to say it holds a person's id.
      'fleet_accidents',
      'fleet_maintenance_visits',
      // A notice already sent to the insurer names the driver it was filed for.
      'fleet_notices',
      'fleet_odometer_logs',
      // A receipt names the driver who brought it back; it is about the car and the money.
      'fleet_receipts',
      'fleet_violations',
      'gold_delivery_receipts',
      'gold_receiving_receipts',
      'gold_transfers',
      // «مسؤولو المواقف»: HR's configuration of who settles whose days. A named id that is gone
      // matches nobody, so there is nothing to remove from it.
      'hr_attendance_status_officer_groups',
      'hr_job_offers',
      // The consumables' stock ledger — every on-hand figure is the sum of its rows.
      'it_consumable_movements',
      // Who holds each mobile line — cars as well as people; the line itself says it is out.
      'it_mobile_line_assignments',
      // The equipment gate log (SEC-5): the company's own property moving, and who authorised it.
      // A machine still outside the building has to stay readable however long it has been out.
      'security_equipment_movements',
      // The incident log (SEC-5b): a security event that HAPPENED, named by whoever reported it.
      // Deleting the record of a break-in to remove the guard who filed it would destroy the one
      // thing an incident log is for.
      'security_incidents',
      // The visitor gate log (SEC-5): a visitor's visit, which names the guard on the gate. Its own
      // sweep deletes a row a year after the visit, so `keep` here is «not the reset's business».
      'security_visitor_visits',
      // «عهدة السلاح» (SEC-7): the company's own WEAPON, and the record of whose hands it has
      // been in. Purging it to remove a man would destroy the register's answer to «فين السلاح
      // ده؟» and leave the company unable to say who last held a weapon it still owns.
      'security_weapons',
    ]);
  }, 240_000);
});

describe('the reset itself', () => {
  it('removes the employees, their records, and every non-administrator account', async () => {
    const report = await runReset({ write: true });
    expect(report.mode).toBe('write');

    expect(await db().collection('hr_employees').countDocuments({})).toBe(0);
    expect(await db().collection('hr_payslips').countDocuments({})).toBe(0);
    expect(await db().collection('hr_leave_requests').countDocuments({})).toBe(0);
    expect(await db().collection('operations_crew_assignments').countDocuments({})).toBe(0);

    const users = await db().collection('users').find({}).toArray();
    expect(users.map((u) => u.username).sort()).toEqual(['admin@ecms.local', 'hr@ecms.local']);

    // The doomed account's session and push endpoint went with it.
    expect(await db().collection('sessions').countDocuments({})).toBe(0);
    expect(await db().collection('push_subscriptions').countDocuments({})).toBe(0);
  }, 240_000);

  /**
   * THE CLAIM THE WHOLE CLASSIFICATION EXISTS FOR. These rows name a deleted employee and are still
   * here, byte for byte — the receipt still says who signed for the metal, the violation still says
   * who was driving. Not deleted, and not "tidied" by clearing the reference either.
   */
  it('leaves every untouchable collection exactly as it was', async () => {
    const gold = await db().collection('gold_receiving_receipts').findOne({});
    expect(gold).not.toBeNull();
    expect(String(gold?.teamLeaderEmployeeId)).toBe(String(EMPLOYEE));
    expect(gold?.grams).toBe(5000);

    const violation = await db().collection('fleet_violations').findOne({});
    expect(String(violation?.driverEmployeeId)).toBe(String(EMPLOYEE));
    expect(violation?.fine).toBe(300);

    const offer = await db().collection('hr_job_offers').findOne({});
    expect(String(offer?.hiredEmployeeId)).toBe(String(EMPLOYEE));
    expect(offer?.code).toBe('JO-2026-000001');
  }, 240_000);

  /**
   * History is not rewritten because the actor's account was removed. Scoped to this actor rather
   * than counting the whole collection: the boot records its own entries (the org singleton, the
   * seeded units), and this claim is about the entry whose author has just been deleted.
   */
  it('leaves the audit trail alone, including entries by a deleted account', async () => {
    const entries = await db()
      .collection('audit_logs')
      .find({ userId: STAFF } as never)
      .toArray();
    expect(entries).toHaveLength(1);
    expect(entries[0]?.action).toBe('update');
  });

  /**
   * Every employee is gone, so a surviving administrator's link to one is a false statement about
   * their account — this is the user rule's own collection, so clearing it is its business.
   */
  it('clears the surviving administrator’s link to a now-deleted employee', async () => {
    const admin = await db().collection('users').findOne({ _id: ADMIN } as never);
    expect(admin?.employeeId).toBeNull();
  });

  /** Winding a sequence back reissues a number somebody already holds on paper. */
  it('does not reset the global employee number counter', async () => {
    await db()
      .collection('hr_sequences')
      .updateOne({ _id: 'employee:global' as never }, { $set: { value: 2717 } }, { upsert: true });
    const report = await runReset({ write: true });
    expect(report.employeeSequence).toBe(2717);
    const after = await db().collection('hr_sequences').findOne({ _id: 'employee:global' as never });
    expect(Number(after?.value)).toBe(2717);
  }, 240_000);
});

/**
 * The opt-in half. Everything above ran WITHOUT `includeRecruitment`, so the pipeline is still
 * here — which is the first thing worth proving: emptying the workforce must not quietly empty
 * recruitment too.
 */
describe('the recruitment pipeline', () => {
  it('survives every default run, untouched', async () => {
    expect(await db().collection('hr_applicants').countDocuments({})).toBe(1);
    expect(await db().collection('hr_screenings').countDocuments({})).toBe(1);
    expect(await db().collection('hr_evaluation_batches').countDocuments({})).toBe(1);
    // And the offer is still whole, because the employee rule calls it history.
    expect(await db().collection('hr_job_offers').countDocuments({})).toBe(1);
  });

  it('is emptied when the run asks for it — applicants, stages, and the offer', async () => {
    const report = await runReset({ write: true, includeRecruitment: true });
    expect(report.applicants).toBe(1);

    expect(await db().collection('hr_applicants').countDocuments({})).toBe(0);
    expect(await db().collection('hr_screenings').countDocuments({})).toBe(0);
    expect(await db().collection('hr_job_offers').countDocuments({})).toBe(0);
  }, 240_000);

  /**
   * The collection a top-level schema walk cannot see: its only applicant reference lives in
   * `items[].applicantId`. Derived flatly it is invisible, and the reset would report success
   * while leaving a batch naming people it had just deleted.
   */
  it('empties the batch whose applicants are only inside a subdocument array', async () => {
    expect(await db().collection('hr_evaluation_batches').countDocuments({})).toBe(0);
  });

  /**
   * The two rules disagree about job offers on purpose, and the report must not show both answers:
   * a collection being emptied may never also be listed as left alone.
   */
  it('moves job offers out of the untouched list when it empties them', async () => {
    const report = await runReset({ write: false, includeRecruitment: true });
    expect(report.untouched.map((u) => u.collection)).not.toContain('hr_job_offers');
    expect(report.recruitment.map((r) => r.collection)).toContain('hr_job_offers');
    // The other twenty-eight are still off limits (seventeen until «عهدة السلاح», SEC-7, eighteen until
    // «مسؤولو المواقف», nineteen until Compliance's folders and «seen» log named employees, twenty-one
    // until the stock adjustments, P5.3a, twenty-two until the goods receipts, P5.6a, twenty-three until
    // the supplier returns, P5.7a, twenty-four until Compliance's negative lists,
    // twenty-five until the material requests, P6.1, twenty-six until the stock issues, P6.3,
    // twenty-seven until the stock returns, P6.4a).
    expect(report.untouched).toHaveLength(28);
  }, 240_000);
});

describe('the refusal that matters most', () => {
  /**
   * With no surviving account the reset would empty the user table and leave nobody able to log in
   * and put anything back. It must refuse in BOTH modes, before deleting anything.
   */
  it('refuses when no account holds a surviving role', async () => {
    await db().collection('role_assignments').deleteMany({});
    await expect(runReset({ write: false })).rejects.toThrow(/no account holds/u);
    await expect(runReset({ write: true })).rejects.toThrow(/super-admin or platform-admin/u);
    // And it refused before touching anything: the administrators are still there.
    expect(await db().collection('users').countDocuments({})).toBe(2);
  }, 240_000);
});
