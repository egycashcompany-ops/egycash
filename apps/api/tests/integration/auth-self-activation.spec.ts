// «تفعيل الحساب» — an employee who has never signed in gets a login from the sign-in screen,
// against a real mongo and the real RBAC, auth and HR wiring.
//
// This route is the only one in the product that brings an account into existence from outside,
// with no caller and no key, so what it REFUSES matters more than what it allows. The cases below
// are, in order: the happy path and what the new account may do; the one message that says more
// than "no"; the refusals that must stay indistinguishable; and the refusal the whole design
// hangs on — an account that already has a password is never handed a setup token, because that
// would be a password reset for somebody else's account on an unauthenticated endpoint.
//
// Every person, code and number below is invented.
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Express } from 'express';
import { Types } from 'mongoose';
import { bootPlatform } from '../../src/platform/kernel/bootstrap';
import { buildApp } from '../../src/app';
import { moduleManifests } from '../../src/modules';
import { disconnectMongo } from '../../src/infrastructure/database/mongo';
import { EmployeeModel } from '../../src/modules/hr/employee-management/employees/employee.model';
import { UserModel } from '../../src/platform/users/user.model';
import { RoleModel } from '../../src/platform/rbac/role.model';
import { RoleAssignmentModel } from '../../src/platform/rbac/role-assignment.model';

let replSet: MongoMemoryReplSet | null = null;
let app: Express;

const NID = '29001011201234';
const PHONE = '01012345678';

const resolveMongoUri = async (): Promise<string> => {
  const external = process.env.MONGO_TEST_URI;
  const dbName = `ecms-self-activation-test-${Date.now()}`;
  if (external !== undefined && external !== '') {
    const url = new URL(external);
    url.pathname = `/${dbName}`;
    return url.toString();
  }
  replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  return replSet.getUri(dbName);
};

/** An employee as the workforce import leaves one: no login, a phone and a national ID. */
const plantEmployee = async (
  code: string,
  over: {
    status?: string;
    nationalId?: string | null;
    primaryPhone?: string;
    secondaryPhone?: string | null;
    userId?: Types.ObjectId | null;
  } = {},
): Promise<string> => {
  const _id = new Types.ObjectId();
  const branch = new Types.ObjectId();
  await EmployeeModel.collection.insertOne({
    _id,
    employeeNumber: code.slice(-4),
    code,
    status: over.status ?? 'active',
    personal: {
      fullNameAr: 'موظف تجريبي',
      fullNameEn: 'Test Employee',
      nationalId: over.nationalId === undefined ? NID : over.nationalId,
      contact: {
        primaryPhone: over.primaryPhone ?? PHONE,
        secondaryPhone: over.secondaryPhone ?? null,
        email: null,
        preferredContactChannel: null,
      },
    },
    employment: {
      jobTitleId: new Types.ObjectId(),
      departmentId: null,
      sectionId: null,
      branchId: branch,
    },
    branchId: branch,
    departmentId: null,
    sectionId: null,
    userId: over.userId ?? null,
    exit: null,
    hiredAt: new Date('2024-01-01T00:00:00.000Z'),
    isDeleted: false,
    deletedAt: null,
    __v: 0,
  });
  return String(_id);
};

const activateSelf = (body: Record<string, unknown>): request.Test =>
  request(app).post('/api/v1/auth/activate/self').send(body);

const codeOf = (res: request.Response): string =>
  (res.body as { error?: { code?: string } }).error?.code ?? '';

beforeAll(async () => {
  await bootPlatform({ mongoUri: await resolveMongoUri(), modules: moduleManifests });
  app = buildApp();
}, 240_000);

afterAll(async () => {
  await disconnectMongo();
  if (replSet !== null) await replSet.stop();
});

describe('«تفعيل الحساب» — the happy path and what it creates', () => {
  it('creates a login with employee-self-service and NOTHING else, and lets them set a password', async () => {
    const employeeId = await plantEmployee('SA-0001');

    const res = await activateSelf({ employeeCode: 'SA-0001', phone: PHONE, nationalId: NID });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const { token } = (res.body as { data: { token: string; expiresAt: string } }).data;
    expect(token).toMatch(/\S/u);

    // The employee now has a login, and it is the ESS role at `own` scope — the one role this
    // route may ever produce.
    const employee = await EmployeeModel.findById(employeeId).lean().exec();
    const userId = employee?.userId ?? null;
    expect(userId).not.toBeNull();
    const assignments = await RoleAssignmentModel.find({ userId }).lean().exec();
    expect(assignments).toHaveLength(1);
    const role = await RoleModel.findById(assignments[0]?.roleId).lean().exec();
    expect(role?.key).toBe('employee-self-service');
    expect(assignments[0]?.scope).toBe('own');

    // The token opens the ordinary setup screen, and the password it sets is the one that signs in.
    const activated = await request(app)
      .post('/api/v1/auth/activate')
      .send({ token, password: 'Str0ng#Pass!' });
    expect(activated.status, JSON.stringify(activated.body)).toBe(204);
    const login = await request(app)
      .post('/api/v1/auth/login')
      .send({ identifier: 'sa-0001', password: 'Str0ng#Pass!' });
    expect(login.status, JSON.stringify(login.body)).toBe(200);
  });

  it('reads the employee’s own digits — Arabic-Indic numerals and a country code', async () => {
    await plantEmployee('SA-0002');
    const res = await activateSelf({
      employeeCode: 'SA-0002',
      phone: '+20 101 234 5678',
      nationalId: '٢٩٠٠١٠١١٢٠١٢٣٤',
    });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
  });

  it.each([
    ['102041', 'without the zero a fingerprint machine drops'],
    ['٠١٠٢٠٤٢', 'on an Arabic keyboard'],
    ['01-02043', 'with a dash, as the sign-in page used to show it'],
    ['2044', 'by the number alone'],
  ])('reads a code typed %s: %s', async (typed) => {
    const code = `010${String(2041 + ['102041', '٠١٠٢٠٤٢', '01-02043', '2044'].indexOf(typed))}`;
    await plantEmployee(code);
    const res = await activateSelf({ employeeCode: typed, phone: PHONE, nationalId: NID });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect((await EmployeeModel.findOne({ code }).lean().exec())?.userId ?? null).not.toBeNull();
  });

  it('a number alone activates only the one whose national ID was typed', async () => {
    // The same number under two branches: an old record kept it.
    await plantEmployee('0102045', { nationalId: '29001011209999' });
    await plantEmployee('0202045');
    const res = await activateSelf({ employeeCode: '2045', phone: PHONE, nationalId: NID });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const [other, theirs] = await Promise.all(
      ['0102045', '0202045'].map((code) => EmployeeModel.findOne({ code }).lean().exec()),
    );
    expect(other?.userId ?? null).toBeNull();
    expect(theirs?.userId ?? null).not.toBeNull();
  });

  it('and the sign-in page reads the code the same way, but not a number alone', async () => {
    await plantEmployee('0102046');
    const res = await activateSelf({ employeeCode: '102046', phone: PHONE, nationalId: NID });
    const { token } = (res.body as { data: { token: string } }).data;
    await request(app)
      .post('/api/v1/auth/activate')
      .send({ token, password: 'Str0ng#Pass!' })
      .expect(204);
    const signIn = (identifier: string) =>
      request(app).post('/api/v1/auth/login').send({ identifier, password: 'Str0ng#Pass!' });
    for (const typed of ['0102046', '102046', '٠١٠٢٠٤٦', '01-02046']) {
      expect((await signIn(typed)).status, typed).toBe(200);
    }
    // Four digits name a person too loosely for a page where a wrong password locks an account.
    expect(codeOf(await signIn('2046'))).toBe('AUTH_IDENTIFIER_UNKNOWN');
  });

  it('accepts the second number the company holds for them', async () => {
    await plantEmployee('SA-0003', { primaryPhone: '01199998888', secondaryPhone: PHONE });
    const res = await activateSelf({ employeeCode: 'SA-0003', phone: PHONE, nationalId: NID });
    expect(res.status).toBe(200);
  });
});

describe('«تفعيل الحساب» — the one message that says more', () => {
  it('tells an employee whose mobile changed, when the code and national ID matched', async () => {
    await plantEmployee('SA-0010');
    const res = await activateSelf({
      employeeCode: 'SA-0010',
      phone: '01155554444',
      nationalId: NID,
    });
    expect(res.status).toBe(422);
    expect(codeOf(res)).toBe('AUTH_SELF_ACTIVATION_PHONE_MISMATCH');
    // And it created nothing: a wrong number is not an activation.
    const employee = await EmployeeModel.findOne({ code: 'SA-0010' }).lean().exec();
    expect(employee?.userId ?? null).toBeNull();
  });

  it('stops saying it once the attempts on that code are spent, and says to wait', async () => {
    await plantEmployee('SA-0011');
    const wrong = { employeeCode: 'SA-0011', phone: '01155554444', nationalId: NID };
    const codes: string[] = [];
    for (let i = 0; i < 6; i += 1) codes.push(codeOf(await activateSelf(wrong)));
    // The budget is five failures per code per window: the helpful message first, then «wait» — so
    // the message cannot be used as an unlimited "does this person exist" oracle.
    expect(codes.slice(0, 5)).toEqual(Array(5).fill('AUTH_SELF_ACTIVATION_PHONE_MISMATCH'));
    expect(codes[5]).toBe('RATE_LIMITED');

    // The right details wait too, and are not told they are wrong.
    const right = await activateSelf({ ...wrong, phone: PHONE });
    expect(right.status).toBe(429);
    expect(Number(right.headers['retry-after'])).toBeGreaterThan(0);
    const employee = await EmployeeModel.findOne({ code: 'SA-0011' }).lean().exec();
    expect(employee?.userId ?? null).toBeNull();
  });

  it('says to wait for a code nobody has just as soon, so the wait confirms nothing', async () => {
    const unknown = { employeeCode: 'SA-9911', phone: PHONE, nationalId: NID };
    const codes: string[] = [];
    for (let i = 0; i < 6; i += 1) codes.push(codeOf(await activateSelf(unknown)));
    expect(codes.slice(0, 5)).toEqual(Array(5).fill('AUTH_SELF_ACTIVATION_REFUSED'));
    expect(codes[5]).toBe('RATE_LIMITED');
  });

  it('counts every spelling of one code together', async () => {
    await plantEmployee('0102012');
    const spellings = ['0102012', '102012', '2012', '٠١٠٢٠١٢', '01-02012', '010 2012'];
    const wrong = { phone: '01155554444', nationalId: NID };
    const codes: string[] = [];
    for (const employeeCode of spellings) {
      codes.push(codeOf(await activateSelf({ employeeCode, ...wrong })));
    }
    expect(codes.slice(0, 5)).toEqual(Array(5).fill('AUTH_SELF_ACTIVATION_PHONE_MISMATCH'));
    expect(codes[5]).toBe('RATE_LIMITED');
  });
});

describe('«تفعيل الحساب» — the refusals that must not be told apart', () => {
  it('answers the same for an unknown code, a wrong national ID and somebody who has left', async () => {
    await plantEmployee('SA-0020');
    await plantEmployee('SA-0021', { status: 'exited' });

    const unknown = await activateSelf({ employeeCode: 'SA-9999', phone: PHONE, nationalId: NID });
    const wrongNid = await activateSelf({
      employeeCode: 'SA-0020',
      phone: PHONE,
      nationalId: '29001011209999',
    });
    const exited = await activateSelf({ employeeCode: 'SA-0021', phone: PHONE, nationalId: NID });

    for (const res of [unknown, wrongNid, exited]) {
      expect(res.status).toBe(422);
      expect(codeOf(res)).toBe('AUTH_SELF_ACTIVATION_REFUSED');
    }
    // A wrong national ID must NOT fall through to the phone message, whatever the phone says.
    const wrongBoth = await activateSelf({
      employeeCode: 'SA-0020',
      phone: '01155554444',
      nationalId: '29001011209999',
    });
    expect(codeOf(wrongBoth)).toBe('AUTH_SELF_ACTIVATION_REFUSED');
  });
});

describe('«تفعيل الحساب» — it can create a login, never replace one', () => {
  it('refuses an employee whose account is already activated, and leaves the password alone', async () => {
    // The takeover this route would otherwise be: somebody who knows a colleague's three details
    // choosing a new password for an account that already works. `POST /auth/activate` accepts a
    // valid token for an `active` account, so the refusal has to happen before a token exists.
    await plantEmployee('SA-0030');
    const first = await activateSelf({ employeeCode: 'SA-0030', phone: PHONE, nationalId: NID });
    expect(first.status).toBe(200);
    const { token } = (first.body as { data: { token: string } }).data;
    await request(app)
      .post('/api/v1/auth/activate')
      .send({ token, password: 'Str0ng#Pass!' })
      .expect(204);

    const again = await activateSelf({ employeeCode: 'SA-0030', phone: PHONE, nationalId: NID });
    expect(again.status).toBe(422);
    // Told to sign in with the password they have, and handed nothing.
    expect(codeOf(again)).toBe('AUTH_SELF_ACTIVATION_ALREADY_ACTIVE');
    expect(JSON.stringify(again.body)).not.toContain('token');

    // Only to somebody who gave all three: with a wrong mobile or national ID, the answer is the one
    // an account nobody has activated gets.
    const wrongPhone = { employeeCode: 'SA-0030', phone: '01155554444', nationalId: NID };
    expect(codeOf(await activateSelf(wrongPhone))).toBe('AUTH_SELF_ACTIVATION_PHONE_MISMATCH');
    const wrongId = { employeeCode: 'SA-0030', phone: PHONE, nationalId: '29001011209999' };
    expect(codeOf(await activateSelf(wrongId))).toBe('AUTH_SELF_ACTIVATION_REFUSED');

    // The original password still signs in, and no fresh setup token was minted.
    const login = await request(app)
      .post('/api/v1/auth/login')
      .send({ identifier: 'sa-0030', password: 'Str0ng#Pass!' });
    expect(login.status, JSON.stringify(login.body)).toBe(200);
    const employee = await EmployeeModel.findOne({ code: 'SA-0030' }).lean().exec();
    const user = await UserModel.findById(employee?.userId).lean().exec();
    expect(user?.activation?.tokenHash ?? null).toBeNull();

    // A suspended one is not told it has a password to sign in with.
    await UserModel.updateOne({ _id: String(user?._id) }, { $set: { status: 'suspended' } }).exec();
    const retired = await activateSelf({ employeeCode: 'SA-0030', phone: PHONE, nationalId: NID });
    expect(codeOf(retired)).toBe('AUTH_SELF_ACTIVATION_REFUSED');
  });
});
