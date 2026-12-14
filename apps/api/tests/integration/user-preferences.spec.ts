// P9-B — the account is where a preference lives.
//
// Three of the claims this phase makes cannot be checked anywhere but here, against real HTTP, a
// real database and a real cache:
//
//   1. **A language change takes effect at once.** `AuthContext.locale` is served from a snapshot
//      cached for 60 seconds, and it decides the language the server WRITES in — the notification
//      email, the IT display names. So the test does not inspect a cache key and call it proof: it
//      builds a real auth context before and after the change and asserts the value moved, inside
//      the window where a stale snapshot would still have been served.
//   2. **It takes effect from BOTH paths.** The administrator's edit and the user's own change
//      write the same field, and until this phase only the placement fields dropped the snapshot —
//      so an administrator switching someone's language left it stale. Asserted for both.
//   3. **The audit trail is complete for `locale` and silent for the others.** `locale` is in
//      `auditSnapshot`, so an admin edit was already recorded; a self-service write that skipped
//      the record would leave a partial trail on an audited field, which reads as "never changed".
//      `theme` and `navLayout` carry no entry — presentation is not an act on the record.
//
// «الأرقام» (`digits`, 8 December 2026) joined `theme` and `navLayout` on the same footing: stored
// on the account, validated by the shared schema, Latin (`latn`) for an account that never chose —
// the owner's default for everyone — and, being presentation, neither audited nor cached.
//
// The screens that call this are proven separately in `apps/web`; nothing here goes through them.
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { type Express } from 'express';
import { SettingKeys, platformPermissions, type MeDto } from '@ecms/contracts';
import { bootPlatform } from '../../src/platform/kernel/bootstrap';
import { buildApp } from '../../src/app';
import { moduleManifests } from '../../src/modules';
import { rbacService } from '../../src/platform/rbac';
import { userService } from '../../src/platform/users';
import { authService } from '../../src/platform/auth';
import { settingsService } from '../../src/platform/settings';
import { AuditLogModel } from '../../src/platform/audit/audit.model';
import { UserModel } from '../../src/platform/users/user.model';
import { disconnectMongo } from '../../src/infrastructure/database/mongo';
import { getCache } from '../../src/infrastructure/redis/cache';
import { userSnapshotKey } from '../../src/platform/auth/user-snapshot-cache';
import { type AuthContext } from '../../src/shared/types';

const PASSWORD = 'Str0ng#Pass!';

let replSet: MongoMemoryReplSet | null = null;
let app: Express;
let adminId: string;
let adminToken: string;
let subjectId: string;
let subjectEmail: string;

const resolveMongoUri = async (): Promise<string> => {
  const external = process.env.MONGO_TEST_URI;
  const dbName = `ecms-user-preferences-test-${Date.now()}`;
  if (external !== undefined && external !== '') {
    const url = new URL(external);
    url.pathname = `/${dbName}`;
    return url.toString();
  }
  replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  return replSet.getUri(dbName);
};

const data = <T>(res: request.Response): T => (res.body as { data: T }).data;

const patch = (body: Record<string, unknown>): request.Test =>
  request(app)
    .patch('/api/v1/auth/me/preferences')
    .set('Authorization', `Bearer ${adminToken}`)
    .send(body);

const readMe = async (): Promise<MeDto> =>
  data<MeDto>(
    await request(app).get('/api/v1/auth/me').set('Authorization', `Bearer ${adminToken}`),
  );

/** The locale the SERVER would write in for this token, right now. */
const contextLocale = async (token: string): Promise<string> =>
  (await authService.buildAuthContext(token)).locale;

const localeAudits = async (userId: string): Promise<number> =>
  AuditLogModel.countDocuments({
    'entityRef.entityType': 'user',
    'entityRef.entityId': userId,
    'changes.field': 'locale',
  }).exec();

let seq = 0;
const account = async (prefix: string): Promise<{ id: string; email: string }> => {
  seq += 1;
  const email = `${prefix}-${String(seq)}@ecms.local`;
  const { user } = await userService.create(
    {
      email,
      firstName: { ar: `أ${String(seq)}`, en: `A${String(seq)}` },
      lastName: { ar: `ب${String(seq)}`, en: `B${String(seq)}` },
      locale: 'ar',
      organization: { branchId: null, departmentId: null, sectionId: null, jobTitleId: null },
    },
    null,
  );
  return { id: String(user._id), email };
};

beforeAll(async () => {
  await bootPlatform({ mongoUri: await resolveMongoUri(), modules: moduleManifests });
  app = buildApp();

  const superAdmin = await rbacService.ensureSystemRole(
    'super-admin',
    { en: 'Super Admin', ar: 'مدير النظام الأعلى' },
    platformPermissions.map((p) => p.key),
  );
  const admin = await account('prefs-admin');
  adminId = admin.id;
  await userService.setPassword(adminId, PASSWORD, 'passwordReset');
  await userService.forceActivate(adminId);
  await rbacService.ensureAssignment(adminId, String(superAdmin._id), 'organization');

  // This account holds super-admin, and `auth.totp.enforcedForPrivileged` DEFAULTS TO TRUE — so
  // without this, `/auth/login` answers `{ totpRequired: true, challengeToken }` at status **200**
  // and hands back no access token at all. Every later request then carries `Bearer undefined`.
  const ctx: AuthContext = {
    userId: adminId,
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

  const login = await request(app)
    .post('/api/v1/auth/login')
    .send({ identifier: admin.email, password: PASSWORD });
  expect(login.status).toBe(200);
  // Asserted, not assumed: a 200 that carries a TOTP challenge instead of a token is exactly how
  // this suite failed the first time, as fifteen unexplained 401s rather than one clear message.
  const session = data<{ totpRequired: boolean; accessToken?: string }>(login);
  expect(session.totpRequired).toBe(false);
  expect(typeof session.accessToken).toBe('string');
  adminToken = session.accessToken ?? '';

  const subject = await account('prefs-subject');
  subjectId = subject.id;
  subjectEmail = subject.email;
}, 180_000);

afterAll(async () => {
  await disconnectMongo();
  await getCache().close();
  if (replSet !== null) await replSet.stop();
});

beforeEach(async () => {
  await getCache().delByPrefix('rl:');
});

describe('the account carries its preferences', () => {
  it('answers the shipped defaults for a new account', async () => {
    const me = await readMe();
    expect(me.navLayout).toBe('launchpad');
    expect(me.theme).toBe('system');
    expect(me.locale).toBe('ar');
    // «الأرقام»: Latin for a new account — stored so by the model's default, not only answered so
    // by `buildMe`'s fallback for an old row (that is the next block's case).
    expect(me.digits).toBe('latn');
    const stored = await UserModel.findById(adminId).lean().exec();
    expect((stored as { preferences?: { digits?: unknown } }).preferences?.digits).toBe('latn');
  });

  it('saves one preference without disturbing the others', async () => {
    expect((await patch({ theme: 'dark' })).status).toBe(200);
    let me = await readMe();
    expect(me.theme).toBe('dark');
    expect(me.navLayout).toBe('launchpad');
    expect(me.locale).toBe('ar');

    expect((await patch({ navLayout: 'rail' })).status).toBe(200);
    me = await readMe();
    expect(me.navLayout).toBe('rail');
    expect(me.theme).toBe('dark'); // still there — the second write did not clear the first
  });

  it('saves the layout, the theme and the language in one call and survives a fresh /me', async () => {
    const response = await patch({ navLayout: 'launchpad', theme: 'light', locale: 'en' });
    expect(response.status).toBe(200);
    // The response is the whole `me`, so the client never has to guess what else moved.
    const returned = data<MeDto>(response);
    expect([returned.navLayout, returned.theme, returned.locale]).toEqual([
      'launchpad',
      'light',
      'en',
    ]);
    const me = await readMe();
    expect([me.navLayout, me.theme, me.locale]).toEqual(['launchpad', 'light', 'en']);
  });

  it('stores `system` rather than resolving it', async () => {
    expect((await patch({ theme: 'system' })).status).toBe(200);
    expect((await readMe()).theme).toBe('system');
  });
});

describe('«الأرقام» — the digits preference', () => {
  // The estate on the day this ships: no account has the path at all. A Mongoose default does not
  // fill a `.lean()` read of such a row, so this removes the path outright and reads it back.
  it('answers `latn` for an account that has never chosen', async () => {
    await UserModel.updateOne({ _id: adminId }, { $unset: { 'preferences.digits': 1 } }).exec();
    const stored = await UserModel.findById(adminId).lean().exec();
    expect((stored as { preferences?: { digits?: unknown } }).preferences?.digits).toBeUndefined();
    expect((await readMe()).digits).toBe('latn');
  });

  it('saves digits alone without disturbing the other three, and survives a fresh /me', async () => {
    const before = await readMe();
    const response = await patch({ digits: 'arab' });
    expect(response.status).toBe(200);
    expect(data<MeDto>(response).digits).toBe('arab');

    const me = await readMe();
    expect(me.digits).toBe('arab');
    expect([me.navLayout, me.theme, me.locale]).toEqual([
      before.navLayout,
      before.theme,
      before.locale,
    ]);
  });

  it('keeps the stored digits when another preference is saved', async () => {
    expect((await patch({ digits: 'arab' })).status).toBe(200);
    expect((await patch({ theme: 'light' })).status).toBe(200);
    expect((await readMe()).digits).toBe('arab');
  });

  it('goes back to Latin when the user chooses it', async () => {
    expect((await patch({ digits: 'arab' })).status).toBe(200);
    expect((await patch({ digits: 'latn' })).status).toBe(200);
    expect((await readMe()).digits).toBe('latn');
  });

  it('saves all four in one call', async () => {
    const response = await patch({
      navLayout: 'rail',
      theme: 'dark',
      locale: 'ar',
      digits: 'arab',
    });
    expect(response.status).toBe(200);
    const me = await readMe();
    expect([me.navLayout, me.theme, me.locale, me.digits]).toEqual(['rail', 'dark', 'ar', 'arab']);
    expect((await patch({ digits: 'latn' })).status).toBe(200);
  });

  it.each([
    ['an unknown system', { digits: 'deva' }],
    ['a near miss', { digits: 'arabic' }],
    ['the wrong type', { digits: 1 }],
    ['null', { digits: null }],
  ])('refuses %s', async (_why, body) => {
    expect((await patch(body)).status).toBe(400);
  });

  // Presentation, like theme and navLayout: no audit entry and no cached snapshot to drop.
  it('records nothing in the audit trail and keeps the auth snapshot', async () => {
    await readMe();
    expect(await getCache().get(userSnapshotKey(adminId))).not.toBeNull();
    const before = await AuditLogModel.countDocuments({ 'entityRef.entityId': adminId }).exec();
    expect((await patch({ digits: 'arab' })).status).toBe(200);
    expect((await patch({ digits: 'latn' })).status).toBe(200);
    expect(await AuditLogModel.countDocuments({ 'entityRef.entityId': adminId }).exec()).toBe(
      before,
    );
    expect(await getCache().get(userSnapshotKey(adminId))).not.toBeNull();
  });
});

describe('a language change reaches the server immediately', () => {
  it('moves AuthContext.locale inside the snapshot TTL', async () => {
    expect((await patch({ locale: 'ar' })).status).toBe(200);
    // Warm the snapshot the way a normal request would, so the cached value is genuinely present.
    await readMe();
    expect(await contextLocale(adminToken)).toBe('ar');

    expect((await patch({ locale: 'en' })).status).toBe(200);
    // No waiting: a snapshot left in place would still answer `ar` for up to 60 seconds.
    expect(await contextLocale(adminToken)).toBe('en');
  });

  // The other two are not in the snapshot, so dropping it for them would be cache churn for
  // nothing. This is the negative control that says the invalidation is targeted.
  it('does not drop the snapshot for theme or navLayout', async () => {
    await readMe();
    expect(await getCache().get(userSnapshotKey(adminId))).not.toBeNull();
    expect((await patch({ theme: 'dark' })).status).toBe(200);
    expect((await patch({ navLayout: 'rail' })).status).toBe(200);
    expect(await getCache().get(userSnapshotKey(adminId))).not.toBeNull();
  });

  // The path that was broken before this phase: an administrator editing someone else's language.
  it('moves it for an administrator’s edit too', async () => {
    await userService.setPassword(subjectId, PASSWORD, 'passwordReset');
    await userService.forceActivate(subjectId);
    const login = await request(app)
      .post('/api/v1/auth/login')
      .send({ identifier: subjectEmail, password: PASSWORD });
    expect(login.status).toBe(200);
    const subjectSession = data<{ totpRequired: boolean; accessToken?: string }>(login);
    expect(subjectSession.totpRequired).toBe(false);
    const subjectToken = subjectSession.accessToken ?? '';

    await request(app).get('/api/v1/auth/me').set('Authorization', `Bearer ${subjectToken}`);
    expect(await contextLocale(subjectToken)).toBe('ar');

    const edit = await request(app)
      .patch(`/api/v1/platform/users/${subjectId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ locale: 'en', version: (await userService.getById(subjectId)).__v });
    expect(edit.status).toBe(200);

    expect(await contextLocale(subjectToken)).toBe('en');
  });
});

describe('what lands in the audit trail', () => {
  it('records a language change made by the user themselves', async () => {
    await patch({ locale: 'ar' });
    const before = await localeAudits(adminId);
    expect((await patch({ locale: 'en' })).status).toBe(200);
    expect(await localeAudits(adminId)).toBe(before + 1);

    const entry = await AuditLogModel.findOne({
      'entityRef.entityId': adminId,
      'changes.field': 'locale',
    })
      .sort({ at: -1 })
      .lean()
      .exec();
    expect(entry).not.toBeNull();
    // Only the field that moved: the rest of the record is not this call's business.
    expect((entry as { changes: { field: string }[] }).changes.map((c) => c.field)).toEqual([
      'locale',
    ]);
    expect((entry as { changes: { old: unknown; new: unknown }[] }).changes[0]).toMatchObject({
      old: 'ar',
      new: 'en',
    });
  });

  it('records nothing when the language did not actually change', async () => {
    await patch({ locale: 'en' });
    const before = await localeAudits(adminId);
    expect((await patch({ locale: 'en' })).status).toBe(200);
    expect(await localeAudits(adminId)).toBe(before);
  });

  // Presentation is not an act on the business record — the same reasoning
  // `notification-preference.service` already applies to its own self-scoped writes.
  it('records nothing for theme or navLayout', async () => {
    const before = await AuditLogModel.countDocuments({ 'entityRef.entityId': adminId }).exec();
    expect((await patch({ theme: 'light' })).status).toBe(200);
    expect((await patch({ navLayout: 'rail' })).status).toBe(200);
    expect((await patch({ theme: 'dark', navLayout: 'launchpad' })).status).toBe(200);
    expect(await AuditLogModel.countDocuments({ 'entityRef.entityId': adminId }).exec()).toBe(
      before,
    );
  });
});

describe('what the endpoint refuses', () => {
  it('refuses an empty body rather than answering 200 to a no-op', async () => {
    expect((await patch({})).status).toBe(400);
  });

  it.each([
    ['an unknown shell', { navLayout: 'metro' }],
    ['an unknown theme', { theme: 'solarized' }],
    ['an unknown locale', { locale: 'fr' }],
  ])('refuses %s', async (_why, body) => {
    expect((await patch(body)).status).toBe(400);
  });

  // The reason this endpoint needs no permission: the subject is always the caller, and nothing
  // outside the four named fields can ride along.
  it('refuses a field that would reach past the four preferences', async () => {
    expect((await patch({ locale: 'en', isPrivileged: true })).status).toBe(400);
    expect((await patch({ theme: 'dark', permissions: {} })).status).toBe(400);
    expect((await patch({ navLayout: 'rail', passwordHash: 'x' })).status).toBe(400);
    expect((await patch({ digits: 'arab', status: 'active' })).status).toBe(400);
  });

  it('refuses an unauthenticated caller', async () => {
    expect(
      (await request(app).patch('/api/v1/auth/me/preferences').send({ theme: 'dark' })).status,
    ).toBe(401);
  });
});

// 2026-11-25: while the database primary was unreachable, every request's user lookup failed and
// was answered 401 «User no longer exists». Each open tab then refreshed its session at once, the
// parallel rotations read as token reuse, and thirteen sessions were revoked. A database that does
// not answer says nothing about the user.
describe('a failed user lookup is not a missing user', () => {
  it('lets a database error through as itself, never as an invalid token', async () => {
    await getCache().del(userSnapshotKey(adminId));
    const outage = new Error('connection <monitor> to 35.204.249.83:27017 timed out');
    const spy = vi.spyOn(userService, 'getById').mockRejectedValueOnce(outage);
    try {
      await expect(authService.buildAuthContext(adminToken)).rejects.toBe(outage);
    } finally {
      spy.mockRestore();
    }
  });

  it('still answers 401 for an account that is really not there', async () => {
    await getCache().del(userSnapshotKey(adminId));
    const { NotFoundError, UnauthenticatedError } = await import('../../src/shared/errors');
    const spy = vi.spyOn(userService, 'getById').mockRejectedValueOnce(new NotFoundError());
    try {
      const refused = authService.buildAuthContext(adminToken);
      await expect(refused).rejects.toBeInstanceOf(UnauthenticatedError);
      await expect(refused).rejects.toThrow('User no longer exists');
    } finally {
      spy.mockRestore();
    }
  });
});
