// «إعدادات الكارنيه» over HTTP, against a running server and a real mongo.
//
// The owner's choice for the company ID card («التوقيع يتحفظ محمي»): the artwork ships unsigned, the
// signature is a private file behind the card's print grant, and the signer printed under it is
// HR's setting — copied once from the code by `signer-to-db.ts`. What only a server can prove:
//
//   1. WHO. Reading the settings and the signature is the print grant (`employee.editPersonal`) at
//      any scope; changing either is that grant company-wide; seeing employees is neither.
//   2. THE SIGNATURE IS PRIVATE AND SINGLE. It is filed as its own entity type, served as what its
//      bytes are and never cached; a replaced one is retired, a removed one stops being served.
//   3. THE COPY IS ONCE AND NEVER OVER A VALUE. The one-off step writes the signer only where the
//      row holds none, keeps counts only in its run row, and does nothing on its second run.
//
// Every person and value here is invented; the copied signer is compared by reference to the
// step's own constant, never written out.
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { Types } from 'mongoose';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type Express } from 'express';
import { platformPermissions, SettingKeys, type IdCardSettingsDto } from '@ecms/contracts';
import { bootPlatform } from '../../src/platform/kernel/bootstrap';
import { buildApp } from '../../src/app';
import { moduleManifests } from '../../src/modules';
import { hrPermissions } from '../../src/modules/hr/hr.module';
import { FileModel } from '../../src/platform/files/file.model';
import { FileCategoryModel } from '../../src/platform/files/file-category.model';
import { rbacService } from '../../src/platform/rbac';
import { settingsService } from '../../src/platform/settings';
import { userService } from '../../src/platform/users';
import { getCache } from '../../src/infrastructure/redis/cache';
import { disconnectMongo } from '../../src/infrastructure/database/mongo';
import { type AuthContext } from '../../src/shared/types';
import { HrGoLiveRunModel } from '../../src/modules/hr/go-live/go-live-run.model';
import { EmployeeModel } from '../../src/modules/hr/employee-management/employees/employee.model';
import { AuditLogModel } from '../../src/platform/audit/audit.model';
import { env } from '../../src/infrastructure/config/env';
import { IdCardSettingsModel } from '../../src/modules/hr/employee-management/employees/id-card/id-card-settings.model';
import {
  ID_CARD_SIGNER_TO_DB_MARK,
  ID_CARD_SIGNER_UNTIL_NOW,
  copyIdCardSignerToDb,
} from '../../src/modules/hr/employee-management/employees/id-card/signer-to-db';

const PASSWORD = 'Str0ng#Pass!';

let replSet: MongoMemoryReplSet | null = null;
let app: Express;

let ADMIN_ID = '';
let adminToken = '';
/** The print grant company-wide: prints the card and changes its settings. */
let hrToken = '';
/** The print grant for one branch: prints the card, signed, and changes nothing. */
let branchHrToken = '';
/** `employee.view` only: sees employees, prints no card. */
let viewerToken = '';
/** The generic Files keys and no HR key: the platform's own file screens, nothing of the card. */
let fileClerkToken = '';

// ── Fixtures ──────────────────────────────────────────────────────────────────

const PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.from('first-signature-bytes'),
]);
const JPEG = Buffer.concat([
  Buffer.from([0xff, 0xd8, 0xff, 0xe0]),
  Buffer.from('second-signature'),
]);
const PDF = Buffer.from('%PDF-1.7\nnot a signature');

const data = <T>(res: request.Response): T => (res.body as { data: T }).data;
const errorOf = (res: request.Response): { code: string; message: string } =>
  (res.body as { error: { code: string; message: string } }).error;

const resolveMongoUri = async (): Promise<string> => {
  const external = process.env.MONGO_TEST_URI;
  const dbName = `ecms-hr-id-card-settings-${String(Date.now())}`;
  if (external !== undefined && external !== '') {
    const url = new URL(external);
    url.pathname = `/${dbName}`;
    return url.toString();
  }
  replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  return replSet.getUri(dbName);
};

const mkUser = async (email: string, branchId: string | null = null): Promise<string> => {
  const { user } = await userService.create(
    {
      email,
      firstName: { ar: 'م', en: 'T' },
      lastName: { ar: 'م', en: 'T' },
      locale: 'en',
      organization: { branchId, departmentId: null, sectionId: null, jobTitleId: null },
    },
    null,
  );
  await userService.setPassword(String(user._id), PASSWORD, 'passwordReset');
  await userService.forceActivate(String(user._id));
  return String(user._id);
};

const login = async (email: string): Promise<string> => {
  const res = await request(app).post('/api/v1/auth/login').send({ email, password: PASSWORD });
  expect(res.status, `login ${email}`).toBe(200);
  return data<{ accessToken: string }>(res).accessToken;
};

const accountWith = async (
  email: string,
  keys: string[],
  scope: 'organization' | 'branch' = 'organization',
  branchId: string | null = null,
): Promise<string> => {
  const role = await rbacService.createRole(
    { name: { en: `Role ${email}`, ar: `دور ${email}` }, permissionKeys: keys },
    ADMIN_ID,
  );
  const userId = await mkUser(email, branchId);
  await rbacService.ensureAssignment(userId, String(role._id), scope);
  return login(email);
};

const SETTINGS = '/api/v1/hr/id-card/settings';
const SIGNATURE = '/api/v1/hr/id-card/signature';

const readSettings = (token: string) =>
  request(app).get(SETTINGS).set('Authorization', `Bearer ${token}`);
const saveSettings = (token: string, body: Record<string, unknown>) =>
  request(app).put(SETTINGS).set('Authorization', `Bearer ${token}`).send(body);
const uploadSignature = (token: string, bytes: Buffer, filename: string, contentType: string) =>
  request(app)
    .post(SIGNATURE)
    .set('Authorization', `Bearer ${token}`)
    .attach('file', bytes, { filename, contentType });
const removeSignature = (token: string) =>
  request(app).delete(SIGNATURE).set('Authorization', `Bearer ${token}`);
/** The raw bytes, whatever the content type says. */
const readSignature = (token: string) =>
  request(app)
    .get(SIGNATURE)
    .set('Authorization', `Bearer ${token}`)
    .buffer(true)
    .parse((res, done) => {
      const chunks: Buffer[] = [];
      res.on('data', (chunk: Buffer) => chunks.push(chunk));
      res.on('end', () => done(null, Buffer.concat(chunks)));
    });

/** The live signature files — every version ever filed that is not retired. */
const liveSignatureFiles = () =>
  FileModel.find({
    'entityRef.moduleId': 'hr',
    'entityRef.entityType': 'idCardSignature',
    isDeleted: false,
  })
    .lean<{ _id: unknown; mime: string; categoryId: unknown; entityRef: { entityId: string } }[]>()
    .exec();

// ── Boot ──────────────────────────────────────────────────────────────────────

beforeAll(async () => {
  await bootPlatform({ mongoUri: await resolveMongoUri(), modules: moduleManifests });
  app = buildApp();

  const superAdmin = await rbacService.ensureSystemRole(
    'super-admin',
    { en: 'Super Admin', ar: 'مدير النظام الأعلى' },
    [...platformPermissions, ...hrPermissions].map((p) => p.key),
  );
  ADMIN_ID = await mkUser('id-card-admin@ecms.local');
  await rbacService.ensureAssignment(ADMIN_ID, String(superAdmin._id), 'organization');
  const ctx: AuthContext = {
    userId: ADMIN_ID,
    sessionId: 'seed',
    branchId: null,
    departmentId: null,
    sectionId: null,
    locale: 'en',
    permissions: { 'setting.edit': 'organization' },
    permissionVersion: 1,
    isPrivileged: true,
  };
  await settingsService.set(ctx, {
    key: SettingKeys.TotpEnforcedForPrivileged,
    scope: 'organization',
    value: false,
  });
  adminToken = await login('id-card-admin@ecms.local');

  const branchRes = await request(app)
    .post('/api/v1/platform/branches')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ code: '001', name: { ar: 'الرئيسي', en: 'HQ' } });
  const BRANCH_ID = data<{ id: string }>(branchRes).id;

  hrToken = await accountWith('id-card-hr@ecms.local', ['employee.view', 'employee.editPersonal']);
  branchHrToken = await accountWith(
    'id-card-branch-hr@ecms.local',
    ['employee.view', 'employee.editPersonal'],
    'branch',
    BRANCH_ID,
  );
  viewerToken = await accountWith('id-card-viewer@ecms.local', ['employee.view']);
  fileClerkToken = await accountWith('id-card-files@ecms.local', [
    'file.view',
    'file.download',
    'file.edit',
  ]);
}, 300_000);

afterAll(async () => {
  await disconnectMongo();
  if (replSet !== null) await replSet.stop();
});

beforeEach(async () => {
  await getCache().delByPrefix('rl:');
});

// ── Wiring ────────────────────────────────────────────────────────────────────

describe('the HR manifest', () => {
  it('mounts the settings, claims the signature files and declares the collection', () => {
    const hr = moduleManifests.find((manifest) => manifest.id === 'hr');
    expect(hr?.routes.some((route) => route.prefix === '/hr/id-card')).toBe(true);
    expect((hr?.fileEntityAuthorizers ?? []).some((a) => a.entityType === 'idCardSignature')).toBe(
      true,
    );
    expect(hr?.collections).toContain('hr_id_card_settings');
  });
});

// ── The settings ──────────────────────────────────────────────────────────────

describe('GET and PUT /hr/id-card/settings', () => {
  it('refuses a reader who sees employees but may not print their cards', async () => {
    expect((await readSettings(viewerToken)).status).toBe(403);
    expect((await saveSettings(viewerToken, { signerName: 'x', signerTitle: '' })).status).toBe(
      403,
    );
  });

  it('reads an unsaved set-up as no signer and no signature, and says who may change it', async () => {
    const branch = await readSettings(branchHrToken);
    expect(branch.status).toBe(200);
    expect(data<IdCardSettingsDto>(branch)).toEqual({
      signerName: '',
      signerTitle: '',
      hasSignature: false,
      signatureUploadedAt: null,
      version: null,
      canEdit: false,
    });
    expect(data<IdCardSettingsDto>(await readSettings(hrToken)).canEdit).toBe(true);
  });

  it('lets only the print grant company-wide save the signer', async () => {
    const res = await saveSettings(branchHrToken, { signerName: 'موقّع تجريبي', signerTitle: '' });
    expect(res.status).toBe(403);
  });

  it('saves the signer once, then only with the version it read', async () => {
    const first = await saveSettings(hrToken, {
      signerName: '  موقّع تجريبي ',
      signerTitle: 'مدير تجريبي',
    });
    expect(first.status, JSON.stringify(first.body)).toBe(200);
    const saved = data<IdCardSettingsDto>(first);
    expect(saved).toMatchObject({ signerName: 'موقّع تجريبي', signerTitle: 'مدير تجريبي' });
    expect(saved.version).not.toBeNull();

    // A second «first» save — somebody else saved meanwhile — is stale, never an overwrite.
    expect((await saveSettings(hrToken, { signerName: 'آخر', signerTitle: '' })).status).toBe(409);
    expect(
      (
        await saveSettings(hrToken, {
          signerName: 'آخر',
          signerTitle: '',
          version: (saved.version ?? 0) + 5,
        })
      ).status,
    ).toBe(409);

    const next = await saveSettings(hrToken, {
      signerName: 'موقّع تجريبي ثان',
      signerTitle: '',
      version: saved.version,
    });
    expect(next.status).toBe(200);
    expect(data<IdCardSettingsDto>(next)).toMatchObject({
      signerName: 'موقّع تجريبي ثان',
      signerTitle: '',
    });
    // The branch printer reads what will be printed.
    expect(data<IdCardSettingsDto>(await readSettings(branchHrToken)).signerName).toBe(
      'موقّع تجريبي ثان',
    );
  });

  it('refuses a signer longer than the card can carry', async () => {
    const res = await saveSettings(hrToken, { signerName: 'م'.repeat(81), signerTitle: '' });
    expect(res.status).toBe(400);
    expect(errorOf(res).code).toBe('VALIDATION_FAILED');
  });
});

// ── The signature ─────────────────────────────────────────────────────────────

describe('the signature', () => {
  it('has none to serve before one is uploaded', async () => {
    expect((await readSignature(hrToken)).status).toBe(404);
  });

  it('may be uploaded only with the print grant company-wide', async () => {
    expect((await uploadSignature(branchHrToken, PNG, 's.png', 'image/png')).status).toBe(403);
    expect((await uploadSignature(viewerToken, PNG, 's.png', 'image/png')).status).toBe(403);
    expect(await liveSignatureFiles()).toHaveLength(0);
  });

  it('refuses anything that is not a picture', async () => {
    for (const [name, type] of [
      ['scan.pdf', 'application/pdf'],
      ['scan.png', 'image/png'],
    ] as const) {
      const res = await uploadSignature(hrToken, PDF, name, type);
      expect(res.status, name).toBe(400);
      expect(errorOf(res).code).toBe('VALIDATION_FAILED');
      expect(errorOf(res).message).toBe('the signature must be a PNG, JPEG or WebP image');
    }
    expect(await liveSignatureFiles()).toHaveLength(0);
  });

  it('refuses a picture over 2 MB, saying the limit, and a request with no picture', async () => {
    const big = Buffer.concat([PNG, Buffer.alloc(2 * 1024 * 1024)]);
    const res = await uploadSignature(hrToken, big, 'big.png', 'image/png');
    expect(res.status).toBe(400);
    expect(errorOf(res).message).toBe('the signature must be 2 MB or smaller');
    const none = await request(app).post(SIGNATURE).set('Authorization', `Bearer ${hrToken}`);
    expect(none.status).toBe(400);
    expect(await liveSignatureFiles()).toHaveLength(0);
  });

  it('files a PNG as its own private entity, and every printer reads it — nobody else', async () => {
    const res = await uploadSignature(hrToken, PNG, 'signature.png', 'image/png');
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const dto = data<IdCardSettingsDto>(res);
    expect(dto.hasSignature).toBe(true);
    expect(dto.signatureUploadedAt).not.toBeNull();
    // The signer saved before is untouched by the upload.
    expect(dto.signerName).toBe('موقّع تجريبي ثان');

    const files = await liveSignatureFiles();
    expect(files).toHaveLength(1);
    expect(files[0]?.entityRef.entityId).toBe('company');
    expect(files[0]?.mime).toBe('image/png');
    const category = await FileCategoryModel.findById(files[0]?.categoryId)
      .lean<{ key: string; maxSizeMb: number }>()
      .exec();
    expect(category).toMatchObject({ key: 'hr-id-card-signature', maxSizeMb: 2 });

    for (const token of [hrToken, branchHrToken]) {
      const read = await readSignature(token);
      expect(read.status).toBe(200);
      expect(read.headers['content-type']).toContain('image/png');
      expect(read.headers['cache-control']).toBe('private, no-store');
      expect(Buffer.compare(read.body as Buffer, PNG)).toBe(0);
    }
    expect((await readSignature(viewerToken)).status).toBe(403);
  });

  it('cannot be reached around the HR route, through the generic file surface (ADR-023)', async () => {
    const [file] = await liveSignatureFiles();
    const id = String(file?._id);
    const asClerk = (method: 'get' | 'post', path: string) => {
      const url = `/api/v1/platform/files/${id}${path}`;
      const call = method === 'get' ? request(app).get(url) : request(app).post(url);
      return call.set('Authorization', `Bearer ${fileClerkToken}`);
    };
    for (const [method, path] of [
      ['get', ''],
      ['get', '/download'],
      ['post', '/archive'],
    ] as const) {
      const res = await asClerk(method, path);
      expect([403, 404], `${method} ${path}`).toContain(res.status);
    }
    expect(await liveSignatureFiles()).toHaveLength(1);
    // HR's own reader still has it.
    expect((await readSignature(hrToken)).status).toBe(200);
  });

  it('is replaced whole: the old picture is retired, the new one served', async () => {
    const before = await liveSignatureFiles();
    const res = await uploadSignature(hrToken, JPEG, 'signature.jpg', 'image/jpeg');
    expect(res.status).toBe(200);
    const after = await liveSignatureFiles();
    expect(after).toHaveLength(1);
    expect(String(after[0]?._id)).not.toBe(String(before[0]?._id));
    const read = await readSignature(branchHrToken);
    expect(read.headers['content-type']).toContain('image/jpeg');
    expect(Buffer.compare(read.body as Buffer, JPEG)).toBe(0);
  });

  it('may be removed only with the print grant company-wide — and then cards print unsigned', async () => {
    expect((await removeSignature(branchHrToken)).status).toBe(403);
    const res = await removeSignature(hrToken);
    expect(res.status).toBe(200);
    expect(data<IdCardSettingsDto>(res)).toMatchObject({
      hasSignature: false,
      signatureUploadedAt: null,
    });
    expect(await liveSignatureFiles()).toHaveLength(0);
    expect((await readSignature(hrToken)).status).toBe(404);
    // Removing what is not there is answered with the settings as they are.
    const again = await removeSignature(hrToken);
    expect(again.status).toBe(200);
    expect(data<IdCardSettingsDto>(again).hasSignature).toBe(false);
  });
});

// ── The one-off copy of the signer ────────────────────────────────────────────

describe('the signer copied once from the code (signer-to-db)', () => {
  const reset = async (): Promise<void> => {
    await IdCardSettingsModel.deleteMany({});
    await HrGoLiveRunModel.deleteMany({ key: ID_CARD_SIGNER_TO_DB_MARK });
  };
  /** One employee whose card was printed: the database relied on the signer the code printed. */
  const PRINTED_ID = new Types.ObjectId();
  const printOneCard = async (): Promise<void> => {
    await EmployeeModel.collection.insertOne({
      _id: PRINTED_ID,
      isDeleted: true,
      idCard: { printCount: 1 },
    });
  };
  let seedAdminId = '';

  it('a database that never printed a card gets no signer, and the step is closed for good', async () => {
    await reset();
    expect(await EmployeeModel.collection.countDocuments({ 'idCard.printCount': { $gt: 0 } })).toBe(
      0,
    );
    expect(await copyIdCardSignerToDb()).toEqual({
      status: 'done',
      written: 0,
      alreadySet: 0,
      notLive: true,
    });
    expect(await IdCardSettingsModel.countDocuments({}).exec()).toBe(0);
    const run = await HrGoLiveRunModel.findOne({ key: ID_CARD_SIGNER_TO_DB_MARK })
      .lean<{ outcome: Record<string, unknown> }>()
      .exec();
    expect(run?.outcome).toEqual({ written: 0, alreadySet: 0, notLive: true });
    // A card printed later does not reopen it: the step is done.
    await printOneCard();
    expect(await copyIdCardSignerToDb()).toEqual({ status: 'alreadyDone' });
    expect(await IdCardSettingsModel.countDocuments({}).exec()).toBe(0);
  });

  it('without the seeding admin writes nothing and records no run, so the next boot copies it', async () => {
    await reset();
    expect(await userService.findByEmail(env.SEED_ADMIN_EMAIL)).toBeNull();
    expect(await copyIdCardSignerToDb()).toEqual({ status: 'noAdmin' });
    expect(await IdCardSettingsModel.countDocuments({}).exec()).toBe(0);
    expect(await HrGoLiveRunModel.countDocuments({ key: ID_CARD_SIGNER_TO_DB_MARK }).exec()).toBe(
      0,
    );
    seedAdminId = await mkUser(env.SEED_ADMIN_EMAIL);
  });

  it('writes both lines into an empty set-up, keeps counts only, and never runs twice', async () => {
    await reset();
    expect(await copyIdCardSignerToDb()).toEqual({ status: 'done', written: 2, alreadySet: 0 });

    const read = data<IdCardSettingsDto>(await readSettings(branchHrToken));
    expect(read.signerName).toBe(ID_CARD_SIGNER_UNTIL_NOW.signerName);
    expect(read.signerTitle).toBe(ID_CARD_SIGNER_UNTIL_NOW.signerTitle);
    expect(read.hasSignature).toBe(false);

    const run = await HrGoLiveRunModel.findOne({ key: ID_CARD_SIGNER_TO_DB_MARK })
      .lean<{ outcome: Record<string, unknown> }>()
      .exec();
    expect(run?.outcome).toEqual({ written: 2, alreadySet: 0 });
    const stored = JSON.stringify(run?.outcome);
    expect(stored).not.toContain(ID_CARD_SIGNER_UNTIL_NOW.signerName);
    expect(stored).not.toContain(ID_CARD_SIGNER_UNTIL_NOW.signerTitle);

    // Audited as a settings save, under the seeding admin, naming the run.
    const audits = await AuditLogModel.find({ 'entityRef.entityType': 'idCardSettings' })
      .sort({ at: -1 })
      .lean()
      .exec();
    const copied = audits.find((audit) =>
      audit.changes.some((change) => change.field === 'source'),
    );
    expect(copied?.action).toBe('create');
    expect(String(copied?.actor.userId)).toBe(seedAdminId);
    expect(copied?.changes).toContainEqual({
      field: 'source',
      old: null,
      new: ID_CARD_SIGNER_TO_DB_MARK,
    });
    expect(copied?.changes.map((change) => change.field).sort()).toEqual([
      'signerName',
      'signerTitle',
      'source',
    ]);
    const settingsRow = await IdCardSettingsModel.findOne({}).lean().exec();
    expect(String(settingsRow?.createdBy)).toBe(seedAdminId);

    // HR clears the title afterwards: the second run changes nothing.
    await saveSettings(hrToken, {
      signerName: read.signerName,
      signerTitle: '',
      version: read.version,
    });
    expect(await copyIdCardSignerToDb()).toEqual({ status: 'alreadyDone' });
    expect(data<IdCardSettingsDto>(await readSettings(hrToken)).signerTitle).toBe('');
  });

  it('never writes over a line HR already set', async () => {
    await reset();
    const first = await saveSettings(hrToken, { signerName: 'اسم كتبه القسم', signerTitle: '' });
    expect(first.status).toBe(200);

    expect(await copyIdCardSignerToDb()).toEqual({ status: 'done', written: 1, alreadySet: 1 });
    const read = data<IdCardSettingsDto>(await readSettings(hrToken));
    expect(read.signerName).toBe('اسم كتبه القسم');
    expect(read.signerTitle).toBe(ID_CARD_SIGNER_UNTIL_NOW.signerTitle);
    // The update is audited with the one line it wrote, and the run it came from.
    const update = await AuditLogModel.findOne({
      'entityRef.entityType': 'idCardSettings',
      action: 'update',
      'changes.field': 'source',
    })
      .lean()
      .exec();
    expect(update?.changes.map((change) => change.field).sort()).toEqual(['signerTitle', 'source']);
    expect(String(update?.actor.userId)).toBe(seedAdminId);
  });

  it('keeps a signature on file as it is', async () => {
    await reset();
    expect((await uploadSignature(hrToken, PNG, 'signature.png', 'image/png')).status).toBe(200);
    expect(await copyIdCardSignerToDb()).toEqual({ status: 'done', written: 2, alreadySet: 0 });
    expect(data<IdCardSettingsDto>(await readSettings(hrToken)).hasSignature).toBe(true);
    expect(Buffer.compare((await readSignature(hrToken)).body as Buffer, PNG)).toBe(0);
  });
});
