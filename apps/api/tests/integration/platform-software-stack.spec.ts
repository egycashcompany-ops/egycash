// «البرمجيات والإصدارات» (/system/stack) over real HTTP with real RBAC, the real outbound door and
// a stubbed `fetch` — no request leaves the process.
//
// What it proves:
//   1. **Signed in, or nothing** (401).
//   2. **The page is `softwareStack.view`, company-wide.** Without the key it is 403 and the
//      refusal is audited; a holder at branch scope is refused too, for both the read and the check,
//      and audited as well; a holder of `softwareStack.check` alone cannot read the list through
//      «فحص الآن» either.
//   3. **Before any check the page already tells the truth about what is installed** — the
//      lockfile's express, the database's own version, Node.js's — and calls everything it has not
//      checked "not checked".
//   4. **«فحص الآن» runs the check** (inline in tests): the latest releases, a transitive advisory
//      on the row of the direct dependency that pulls it in, Node.js's support window; one audit
//      row; one stored run with its expiry.
//   5. **A source that fails costs only its own rows**, and the page still answers.
//   6. **One check at a time** (409), and **six an hour per person** (429).
//   7. **Only the three public hosts are asked**, with no cookie and no authorization.
//   8. **A paused scheduled task is the off switch**: «فحص الآن» is refused (409) and nothing is
//      asked.
//
// The endoflife.date answers are synthetic (the build sandbox cannot reach the site); their shape
// is the one the site documents for /api/v1/products/{id}/.
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { type Express } from 'express';
import {
  ErrorCodes,
  SettingKeys,
  platformPermissions,
  type SoftwareComponentDto,
  type SoftwareStackDto,
} from '@ecms/contracts';
import { bootPlatform } from '../../src/platform/kernel/bootstrap';
import { buildApp } from '../../src/app';
import { moduleManifests } from '../../src/modules';
import { rbacService } from '../../src/platform/rbac';
import { userService } from '../../src/platform/users';
import { settingsService } from '../../src/platform/settings';
import { AuditLogModel } from '../../src/platform/audit/audit.model';
import { setSoftwareStackDepsForTests } from '../../src/platform/software-stack';
import { SoftwareStackCheckModel } from '../../src/platform/software-stack/software-stack-check.model';
import { ScheduledTaskModel } from '../../src/platform/scheduler/scheduled-task.model';
import {
  SOFTWARE_STACK_REQUESTED_KEY,
  SOFTWARE_STACK_RUNNING_KEY,
} from '../../src/platform/software-stack/software-stack.check';
import { installedNpm } from '../../src/platform/software-stack/software-stack.logic';
import { SOFTWARE_STACK_MANIFEST } from '../../src/platform/software-stack/software-stack.manifest';
import { getCache } from '../../src/infrastructure/redis/cache';
import { disconnectMongo } from '../../src/infrastructure/database/mongo';
import { type AuthContext } from '../../src/shared/types';

const PASSWORD = 'Str0ng#Pass!';
const ALLOWED_HOSTS = new Set(['registry.npmjs.org', 'pypi.org', 'endoflife.date']);
const NODE_MAJOR = process.versions.node.split('.')[0] as string;
const SYNTHETIC_GHSA = 'GHSA-2222-3333-4444';

let replSet: MongoMemoryReplSet | null = null;
let app: Express;
let adminToken: string;
let readerToken: string;
let branchHolderToken: string;
let checkOnlyToken: string;

const resolveMongoUri = async (): Promise<string> => {
  const external = process.env.MONGO_TEST_URI;
  const dbName = `ecms-software-stack-test-${Date.now()}`;
  if (external !== undefined && external !== '') {
    const url = new URL(external);
    url.pathname = `/${dbName}`;
    return url.toString();
  }
  replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  return replSet.getUri(dbName);
};

const data = <T>(res: request.Response): T => (res.body as { data: T }).data;

const seedUser = async (email: string, branchId: string | null = null): Promise<string> => {
  const { user } = await userService.create(
    {
      email,
      firstName: { ar: 'مستخدم', en: 'User' },
      lastName: { ar: 'الاختبار', en: 'Tester' },
      locale: 'en',
      organization: { branchId, departmentId: null, sectionId: null, jobTitleId: null },
    },
    null,
  );
  await userService.setPassword(String(user._id), PASSWORD, 'passwordReset');
  await userService.forceActivate(String(user._id));
  return String(user._id);
};

const tokenOf = async (email: string): Promise<string> => {
  const res = await request(app)
    .post('/api/v1/auth/login')
    .send({ identifier: email, password: PASSWORD });
  expect(res.status, `login ${email}`).toBe(200);
  return data<{ accessToken: string }>(res).accessToken;
};

const read = (token?: string): request.Test => {
  const req = request(app).get('/api/v1/platform/software-stack');
  return token === undefined ? req : req.set('Authorization', `Bearer ${token}`);
};

const ask = (token: string): request.Test =>
  request(app)
    .post('/api/v1/platform/software-stack/checks')
    .set('Authorization', `Bearer ${token}`)
    .send({});

const rowOf = (dto: SoftwareStackDto, id: string): SoftwareComponentDto => {
  const found = dto.components.find((c) => c.id === id);
  if (found === undefined) throw new Error(`no row ${id}`);
  return found;
};

// ── The stubbed internet ────────────────────────────────────────────────────

interface SeenCall {
  host: string;
  headers: Headers;
}
let seen: SeenCall[] = [];
let pypiDown = false;

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const installedVersionOf = (name: string): string =>
  installedNpm(SOFTWARE_STACK_MANIFEST, name)?.version ?? '1.0.0';

/** Answers like the three sources would — from fixtures, never the network. */
const fakeInternet = async (input: string | URL, init: RequestInit = {}): Promise<Response> => {
  const url = new URL(String(input));
  seen.push({ host: url.hostname, headers: new Headers(init.headers) });
  if (url.hostname === 'registry.npmjs.org') {
    if (url.pathname === '/-/npm/v1/security/advisories/bulk') {
      const asked = JSON.parse(String(init.body)) as Record<string, string[]>;
      // One synthetic advisory on jszip below 3.10.2: the api's own jszip is 3.10.2, but exceljs
      // pulls in 3.10.1 — so it lands on exceljs's row as transitive, and on jszip's as direct.
      return json(
        asked['jszip'] === undefined
          ? {}
          : {
              jszip: [
                {
                  id: 9_000_001,
                  url: `https://github.com/advisories/${SYNTHETIC_GHSA}`,
                  title: 'Synthetic advisory for the test',
                  severity: 'moderate',
                  vulnerable_versions: '<3.10.2',
                },
              ],
            },
      );
    }
    const [, scoped, rest] = /^\/((?:@[^/%]+%2f)?[^/]+)\/(.+)$/.exec(url.pathname) ?? [];
    const name = decodeURIComponent((scoped ?? '').replace('%2f', '/'));
    if (rest === 'latest') {
      return json({
        version: name === 'express' ? '5.3.0' : installedVersionOf(name),
        readme: 'x',
      });
    }
    return json({ version: rest });
  }
  if (url.hostname === 'pypi.org') {
    if (pypiDown) return new Response('unavailable', { status: 503 });
    const parts = url.pathname.split('/').filter(Boolean); // pypi, name, [version], json
    if (parts.length === 3) return json({ info: { version: '99.0.0' } });
    return json({ info: { version: parts[2], yanked: false }, vulnerabilities: [] });
  }
  if (url.hostname === 'endoflife.date') {
    const product = url.pathname.split('/').filter(Boolean)[3];
    const releases =
      product === 'nodejs'
        ? [
            {
              name: NODE_MAJOR,
              isLts: true,
              eolFrom: '2099-04-30',
              isEol: false,
              latest: { name: process.versions.node },
            },
          ]
        : [];
    return json({ schema_version: '1.2.0', result: { name: product, releases } });
  }
  throw new Error(`the test internet has no ${url.hostname}`);
};

beforeAll(async () => {
  await bootPlatform({ mongoUri: await resolveMongoUri(), modules: moduleManifests });
  app = buildApp();

  const superAdmin = await rbacService.ensureSystemRole(
    'super-admin',
    { en: 'Super Admin', ar: 'مدير النظام الأعلى' },
    platformPermissions.map((p) => p.key),
  );
  const adminId = await seedUser('stack-admin@ecms.local');
  await rbacService.ensureAssignment(adminId, String(superAdmin._id), 'organization');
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
  adminToken = await tokenOf('stack-admin@ecms.local');

  const reader = await rbacService.createRole(
    { name: { en: 'Account reader', ar: 'قارئ الحسابات' }, permissionKeys: ['user.view'] },
    adminId,
  );
  const readerId = await seedUser('stack-reader@ecms.local');
  await rbacService.ensureAssignment(readerId, String(reader._id), 'organization');
  readerToken = await tokenOf('stack-reader@ecms.local');

  const branch = await request(app)
    .post('/api/v1/platform/branches')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ code: '021', name: { ar: 'فرع البرمجيات', en: 'Software branch' } });
  expect(branch.status).toBe(201);
  const holder = await rbacService.createRole(
    {
      name: { en: 'Branch software', ar: 'برمجيات الفرع' },
      permissionKeys: ['softwareStack.view', 'softwareStack.check'],
    },
    adminId,
  );
  const holderId = await seedUser('stack-branch@ecms.local', data<{ id: string }>(branch).id);
  await rbacService.ensureAssignment(holderId, String(holder._id), 'branch');
  branchHolderToken = await tokenOf('stack-branch@ecms.local');

  // On call, say: may refresh the check, but was never given the list.
  const checker = await rbacService.createRole(
    {
      name: { en: 'Software check only', ar: 'فحص البرمجيات فقط' },
      permissionKeys: ['softwareStack.check'],
    },
    adminId,
  );
  const checkerId = await seedUser('stack-checker@ecms.local');
  await rbacService.ensureAssignment(checkerId, String(checker._id), 'organization');
  checkOnlyToken = await tokenOf('stack-checker@ecms.local');

  setSoftwareStackDepsForTests({
    lookup: async () => ['104.16.1.34'],
    now: () => Date.now(),
    sleep: async () => undefined,
  });
}, 180_000);

afterAll(async () => {
  setSoftwareStackDepsForTests(null);
  await disconnectMongo();
  await getCache().close();
  if (replSet !== null) await replSet.stop();
});

beforeEach(async () => {
  seen = [];
  pypiDown = false;
  await getCache().delByPrefix('rl:');
  await getCache().del(SOFTWARE_STACK_REQUESTED_KEY, SOFTWARE_STACK_RUNNING_KEY);
  vi.stubGlobal('fetch', vi.fn(fakeInternet));
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('who may read it', () => {
  it('1. refuses an anonymous caller', async () => {
    expect((await read()).status).toBe(401);
  });

  it('2. refuses a caller without the key, and audits the refusal', async () => {
    expect((await read(readerToken)).status).toBe(403);
    expect((await ask(readerToken)).status).toBe(403);
    let denied: string[] = [];
    for (let attempt = 0; attempt < 20 && denied.length < 2; attempt += 1) {
      const rows = await AuditLogModel.find({ action: 'permissionDenied' })
        .lean<{ changes: { new: unknown }[] }[]>()
        .exec();
      denied = rows
        .flatMap((row) => row.changes.map((change) => String(change.new)))
        .filter((key) => key.startsWith('softwareStack.'));
      if (denied.length < 2) await new Promise((resolve) => setTimeout(resolve, 100));
    }
    expect(denied.sort()).toEqual(['softwareStack.check', 'softwareStack.view']);
  });

  it('2. refuses a holder whose keys are branch-scoped, for the read and the check', async () => {
    expect((await read(branchHolderToken)).status).toBe(403);
    expect((await ask(branchHolderToken)).status).toBe(403);
    expect(seen).toEqual([]);
    // …and the refusals are on the audit screen, naming the scope that was missing.
    const rows = await AuditLogModel.find({ action: 'permissionDenied' })
      .lean<{ changes: { new: unknown }[] }[]>()
      .exec();
    const scoped = rows
      .flatMap((row) => row.changes.map((change) => String(change.new)))
      .filter((key) => key.endsWith('@organization'));
    expect(scoped).toEqual(
      expect.arrayContaining([
        'softwareStack.view@organization',
        'softwareStack.check@organization',
      ]),
    );
  });

  it('2. refuses a holder of the check key alone: the answer to «فحص الآن» is the list', async () => {
    const res = await ask(checkOnlyToken);
    expect(res.status).toBe(403);
    expect((res.body as { data?: unknown }).data).toBeUndefined();
    expect(seen).toEqual([]);
    expect(await getCache().get(SOFTWARE_STACK_REQUESTED_KEY)).toBeNull();
  });
});

describe('the page', () => {
  it('3. tells what is installed before any check, and calls the rest not checked', async () => {
    const res = await read(adminToken);
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    const dto = data<SoftwareStackDto>(res);
    expect(dto.check.lastFinishedAt).toBeNull();
    expect(dto.manifestHash).toBe(SOFTWARE_STACK_MANIFEST.hash);

    expect(rowOf(dto, 'express').installed).toMatchObject({
      version: '4.22.3',
      source: 'lockfile',
    });
    const buildInfo = (await mongoose.connection.db?.command({ buildInfo: 1 })) as {
      version: string;
    };
    expect(rowOf(dto, 'mongodb').installed).toMatchObject({
      version: buildInfo.version,
      source: 'probe',
    });
    // The tests run on the in-memory cache: no Redis server to ask.
    expect(rowOf(dto, 'redis').installed.version).toBeNull();
    expect(rowOf(dto, 'redis').recommendation).toBe('notReported');
    expect(rowOf(dto, 'nodejs').installed.version).toBe(process.versions.node);
    for (const row of dto.components.filter((c) => c.kind === 'npm')) {
      expect(row.latest.status, row.id).toBe('notChecked');
    }
    expect(seen).toEqual([]);
  });

  it('4. runs a check on «فحص الآن», stores it, audits the request, and reads it back', async () => {
    const res = await ask(adminToken);
    expect(res.status).toBe(200);
    const posted = data<SoftwareStackDto>(res);
    // In tests the check runs inline, so the answer already carries it.
    expect(posted.check.lastFinishedAt).not.toBeNull();
    expect(posted.check.requestedAt).toBeNull();

    const dto = data<SoftwareStackDto>(await read(adminToken));
    const express = rowOf(dto, 'express');
    expect(express.latest).toEqual({ version: '5.3.0', status: 'checked' });
    expect(express.recommendation).toBe('major');
    expect(express.security.status).toBe('none');
    // jszip 3.10.1 is installed only because exceljs pulls it in: its advisory is exceljs's…
    const exceljs = rowOf(dto, 'exceljs');
    expect(exceljs.security.status).toBe('moderate');
    expect(exceljs.recommendation).toBe('securityUpdate');
    expect(exceljs.security.advisories).toEqual([
      expect.objectContaining({
        id: SYNTHETIC_GHSA,
        package: 'jszip',
        version: '3.10.1',
        path: 'transitive',
        url: `https://github.com/advisories/${SYNTHETIC_GHSA}`,
      }),
    ]);
    // …and jszip's own, since it is a copy of jszip's package.
    expect(rowOf(dto, 'jszip').security.advisories).toEqual([
      expect.objectContaining({ id: SYNTHETIC_GHSA, version: '3.10.1', path: 'direct' }),
    ]);
    expect(rowOf(dto, 'nodejs').support).toEqual({
      status: 'supported',
      until: '2099-04-30',
      cycle: NODE_MAJOR,
    });
    expect(rowOf(dto, 'nodejs').recommendation).toBe('upToDate');
    expect(dto.check.stale).toBe(false);
    expect(dto.check.sources?.npmAdvisories.failed).toBe(0);

    const audits = await AuditLogModel.find({
      'entityRef.moduleId': 'platform',
      'entityRef.entityType': 'softwareStack',
      action: 'update',
    })
      .lean()
      .exec();
    expect(audits).toHaveLength(1);

    const stored = await SoftwareStackCheckModel.findOne()
      .sort({ finishedAt: -1 })
      .lean<{ expiresAt: Date; finishedAt: Date; manifestHash: string; requestedBy: unknown }>()
      .exec();
    expect(stored?.manifestHash).toBe(SOFTWARE_STACK_MANIFEST.hash);
    expect(stored?.requestedBy).not.toBeNull();
    expect((stored?.expiresAt.getTime() ?? 0) - (stored?.finishedAt.getTime() ?? 0)).toBe(
      90 * 24 * 60 * 60_000,
    );
  });

  it('5. reads the Python rows as not checked when PyPI is down, and the rest as checked', async () => {
    pypiDown = true;
    expect((await ask(adminToken)).status).toBe(200);
    const res = await read(adminToken);
    expect(res.status).toBe(200);
    const dto = data<SoftwareStackDto>(res);
    expect(dto.check.sources?.pypi.failed).toBeGreaterThan(0);
    expect(dto.check.sources?.pypi.answered).toBe(0);
    for (const id of ['paddlepaddle', 'paddleocr', 'opencv', 'numpy', 'pillow']) {
      expect(rowOf(dto, id).security.status, id).toBe('notChecked');
      expect(rowOf(dto, id).latest.status, id).toBe('notChecked');
    }
    expect(rowOf(dto, 'express').latest.status).toBe('checked');
  });

  it('6. is busy while a check is already waiting', async () => {
    await getCache().setIfAbsent(
      SOFTWARE_STACK_REQUESTED_KEY,
      `${new Date().toISOString()}|x|y`,
      900,
    );
    const res = await ask(adminToken);
    expect(res.status).toBe(409);
    expect((res.body as { error: { code: string } }).error.code).toBe(
      ErrorCodes.SOFTWARE_STACK_CHECK_BUSY,
    );
    expect(seen).toEqual([]);
  });

  it('7. allows six checks an hour per person', async () => {
    // A run holds the lease, so each request is answered at once — and still counted.
    await getCache().setIfAbsent(SOFTWARE_STACK_RUNNING_KEY, `${new Date().toISOString()}|z`, 600);
    const statuses: number[] = [];
    for (let i = 0; i < 7; i += 1) statuses.push((await ask(adminToken)).status);
    expect(statuses).toEqual([409, 409, 409, 409, 409, 409, 429]);
  });

  it('8. refuses «فحص الآن» while the scheduled task is paused, and asks nothing', async () => {
    await ScheduledTaskModel.updateOne(
      { key: 'platform.softwareStack.check' },
      { $set: { status: 'paused' } },
    ).exec();
    try {
      const res = await ask(adminToken);
      expect(res.status).toBe(409);
      expect((res.body as { error: { code: string } }).error.code).toBe(
        ErrorCodes.SOFTWARE_STACK_CHECK_PAUSED,
      );
      expect(seen).toEqual([]);
      expect(await getCache().get(SOFTWARE_STACK_REQUESTED_KEY)).toBeNull();
    } finally {
      await ScheduledTaskModel.updateOne(
        { key: 'platform.softwareStack.check' },
        { $set: { status: 'active' } },
      ).exec();
    }
  });

  it('8. asks only the three public hosts, with no cookie and no authorization', async () => {
    expect((await ask(adminToken)).status).toBe(200);
    expect(seen.length).toBeGreaterThan(0);
    for (const call of seen) {
      expect(ALLOWED_HOSTS.has(call.host), call.host).toBe(true);
      expect(call.headers.get('cookie')).toBeNull();
      expect(call.headers.get('authorization')).toBeNull();
    }
  });
});
