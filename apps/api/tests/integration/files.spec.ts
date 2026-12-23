// Sprint 3.1 — File Management Service integration suite: the full lifecycle
// (upload → download via signed URL → replace/versions → archive/restore →
// soft delete → permanent delete), category-driven validation, visibility
// authorization, the processor extension points, and the audit trail.
// Runs on the `local` storage provider (tmpdir) against an in-memory Mongo
// replica set (MONGO_TEST_URI overrides, as in platform.spec.ts).
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  PlatformEvents,
  platformPermissions,
  SettingKeys,
  type EventEnvelope,
} from '@ecms/contracts';
import { bootPlatform } from '../../src/platform/kernel/bootstrap';
import { subscribe } from '../../src/platform/kernel/event-bus';
import { buildApp } from '../../src/app';
import { rbacService } from '../../src/platform/rbac';
import { userService } from '../../src/platform/users';
import { settingsService } from '../../src/platform/settings';
import {
  fileService,
  registerFileProcessor,
  rescanPendingFiles,
  RESCAN_AFTER_MINUTES,
} from '../../src/platform/files';
import { FileModel } from '../../src/platform/files/file.model';
import { Types } from 'mongoose';
import { fileRepository } from '../../src/platform/files/file.repository';
import { AuditLogModel } from '../../src/platform/audit/audit.model';
import { getCache } from '../../src/infrastructure/redis/cache';
import { disconnectMongo } from '../../src/infrastructure/database/mongo';
import { type AuthContext } from '../../src/shared/types';
import { type Express } from 'express';

const PASSWORD = 'Str0ng#Pass!';
let replSet: MongoMemoryReplSet | null = null;
let app: Express;
let adminId: string;
let adminToken: string;
let bobToken: string;
let categoryId: string;

const resolveMongoUri = async (): Promise<string> => {
  const external = process.env.MONGO_TEST_URI;
  const dbName = `ecms-files-test-${Date.now()}`;
  if (external !== undefined && external !== '') {
    const url = new URL(external);
    url.pathname = `/${dbName}`;
    return url.toString();
  }
  replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  return replSet.getUri(dbName);
};

const waitFor = async (predicate: () => boolean, ms = 1000): Promise<void> => {
  const deadline = Date.now() + ms;
  while (!predicate() && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
};

const seedUsers = async (): Promise<void> => {
  const superAdmin = await rbacService.ensureSystemRole(
    'super-admin',
    { en: 'Super Admin', ar: 'مدير النظام الأعلى' },
    platformPermissions.map((p) => p.key),
  );
  const mk = async (email: string): Promise<string> => {
    const { user } = await userService.create(
      {
        email,
        firstName: { ar: 'م', en: 'T' },
        lastName: { ar: 'م', en: 'T' },
        locale: 'en',
        organization: { branchId: null, departmentId: null, sectionId: null, jobTitleId: null },
      },
      null,
    );
    await userService.setPassword(String(user._id), PASSWORD, 'passwordReset');
    await userService.forceActivate(String(user._id));
    return String(user._id);
  };
  adminId = await mk('admin@ecms.local');
  await rbacService.ensureAssignment(adminId, String(superAdmin._id), 'organization');
  await mk('bob@ecms.local'); // no roles at all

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
};

const login = async (email: string): Promise<string> => {
  const response = await request(app)
    .post('/api/v1/auth/login')
    .send({ email, password: PASSWORD });
  expect(response.status).toBe(200);
  return (response.body as { data: { accessToken: string } }).data.accessToken;
};

const uploadPng = (
  token: string,
  options: { name?: string; content?: Buffer; mime?: string; entityId?: string } = {},
) =>
  request(app)
    .post('/api/v1/platform/files')
    .set('Authorization', `Bearer ${token}`)
    .field('moduleId', 'platform')
    .field('entityType', 'user')
    .field('entityId', options.entityId ?? adminId)
    .field('categoryId', categoryId)
    .field('tags', JSON.stringify(['test', 'id-scan']))
    .attach('file', options.content ?? Buffer.from('png-bytes-here'), {
      filename: options.name ?? 'id-front.png',
      contentType: options.mime ?? 'image/png',
    });

// Fake processors exercising the extension points (virus scan + thumbnail).
const captured: EventEnvelope[] = [];

beforeAll(async () => {
  registerFileProcessor({
    id: 'virusScan',
    handler: async (file) =>
      file.originalName.includes('eicar') ? { result: 'blocked' } : { result: 'ok' },
  });
  registerFileProcessor({
    id: 'thumbnail',
    handler: async () => ({ result: 'ok', detail: { width: 128 } }),
  });

  await bootPlatform({ mongoUri: await resolveMongoUri() });
  subscribe(PlatformEvents.VirusScanCompleted, 'spec-capture-scan', (e) => {
    captured.push(e);
  });
  subscribe(PlatformEvents.ThumbnailCreated, 'spec-capture-thumb', (e) => {
    captured.push(e);
  });
  subscribe(PlatformEvents.AuditAlertRaised, 'spec-capture-alert', (e) => {
    captured.push(e);
  });
  subscribe(PlatformEvents.FileUploaded, 'spec-capture-upload', (e) => {
    captured.push(e);
  });
  app = buildApp();
  await seedUsers();
  adminToken = await login('admin@ecms.local');
  bobToken = await login('bob@ecms.local');

  const category = await request(app)
    .post('/api/v1/platform/file-categories')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({
      key: 'id-scans',
      name: { ar: 'مسح البطاقات', en: 'ID scans' },
      allowedMimeTypes: ['image/*', 'application/pdf'],
      maxSizeMb: 1,
      retentionDays: null,
    });
  expect(category.status).toBe(201);
  categoryId = (category.body as { data: { id: string } }).data.id;
}, 180_000);

afterAll(async () => {
  await disconnectMongo();
  if (replSet !== null) await replSet.stop();
});

beforeEach(async () => {
  await getCache().delByPrefix('rl:');
});

describe('upload with category-driven validation', () => {
  let fileId: string;

  it('uploads and records the full metadata set', async () => {
    const response = await uploadPng(adminToken);
    expect(response.status).toBe(201);
    const dto = (response.body as { data: Record<string, unknown> }).data;
    fileId = dto.id as string;

    expect(dto.originalName).toBe('id-front.png');
    expect(dto.storedName).toMatch(/^1-[0-9a-f-]{36}\.png$/);
    expect(dto.mime).toBe('image/png');
    expect(dto.extension).toBe('.png');
    expect(dto.checksum).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(dto.size).toBeGreaterThan(0);
    expect(dto.fileVersion).toBe(1);
    expect(dto.isLatest).toBe(true);
    expect(dto.uploadedBy).toBe(adminId);
    expect(dto.entityRef).toEqual({ moduleId: 'platform', entityType: 'user', entityId: adminId });
    expect(dto.tags).toEqual(['test', 'id-scan']);
    expect(dto.visibility).toBe('private');
    expect(dto.storageDriver).toBe('local');
    // virusScan processor registered → pending, then resolved by the pipeline.
    await waitFor(() => captured.some((e) => e.name === PlatformEvents.VirusScanCompleted));
  });

  it('rejects a mime type outside the category allowlist', async () => {
    const response = await uploadPng(adminToken, { name: 'notes.txt', mime: 'text/plain' });
    expect(response.status).toBe(422);
    expect((response.body as { error: { code: string } }).error.code).toBe('FILE_TYPE_NOT_ALLOWED');
  });

  it('rejects a file above the category size limit', async () => {
    const big = Buffer.alloc(1.5 * 1024 * 1024, 1);
    const response = await uploadPng(adminToken, { content: big });
    expect(response.status).toBe(422);
    expect((response.body as { error: { code: string } }).error.code).toBe('FILE_TOO_LARGE');
  });

  it('lists by entity reference and reads by id', async () => {
    const list = await request(app)
      .get('/api/v1/platform/files')
      .query({ entityType: 'user', entityId: adminId })
      .set('Authorization', `Bearer ${adminToken}`);
    expect(list.status).toBe(200);
    expect((list.body as { data: { id: string }[] }).data.some((f) => f.id === fileId)).toBe(true);

    const single = await request(app)
      .get(`/api/v1/platform/files/${fileId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(single.status).toBe(200);
  });

  it('denies listing without file.view (authorization checks)', async () => {
    const response = await request(app)
      .get('/api/v1/platform/files')
      .set('Authorization', `Bearer ${bobToken}`);
    expect(response.status).toBe(403);
  });

  it('downloads through the signed-URL abstraction and rejects tampering', async () => {
    const ticket = await request(app)
      .get(`/api/v1/platform/files/${fileId}/download`)
      .query({ mode: 'ticket' })
      .set('Authorization', `Bearer ${adminToken}`);
    expect(ticket.status).toBe(200);
    const { url } = (ticket.body as { data: { url: string } }).data;
    expect(url).toContain(`/api/v1/platform/files/signed/${fileId}`);

    const signedPath = url.replace('http://localhost:3000', '');
    const download = await request(app).get(signedPath);
    expect(download.status).toBe(200);
    expect(download.headers['content-type']).toContain('image/png');
    expect(download.headers['content-disposition']).toContain('attachment');
    // The web app is served from its own origin, so every `<img src>` pointing at a stored file is
    // a CROSS-ORIGIN load. Helmet's blanket `Cross-Origin-Resource-Policy: same-origin` made the
    // browser refuse the response and paint a broken image over every uploaded logo. This asserts
    // the one route that hands bytes to a browser overrides it — nothing else in the response
    // shows the difference, so only the header can catch a regression.
    expect(download.headers['cross-origin-resource-policy']).toBe('cross-origin');

    const tampered = signedPath.replace(/s=[0-9a-f]{10}/, 's=0000000000');
    const rejected = await request(app).get(tampered);
    expect(rejected.status).toBe(403);
    expect((rejected.body as { error: { code: string } }).error.code).toBe(
      'FILE_SIGNATURE_INVALID',
    );

    // Redirect flavour (API Standards §7).
    const redirect = await request(app)
      .get(`/api/v1/platform/files/${fileId}/download`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(redirect.status).toBe(302);
  });

  it('enforces private/public visibility on downloads', async () => {
    // Bob has NO file permissions: private → 403.
    const denied = await request(app)
      .get(`/api/v1/platform/files/${fileId}/download`)
      .set('Authorization', `Bearer ${bobToken}`);
    expect(denied.status).toBe(403);

    // Make it public → any authenticated user may download (still audited).
    const current = await request(app)
      .get(`/api/v1/platform/files/${fileId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    const version = (current.body as { data: { version: number } }).data.version;
    const patched = await request(app)
      .patch(`/api/v1/platform/files/${fileId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ visibility: 'public', version });
    expect(patched.status).toBe(200);

    const allowed = await request(app)
      .get(`/api/v1/platform/files/${fileId}/download`)
      .query({ mode: 'ticket' })
      .set('Authorization', `Bearer ${bobToken}`);
    expect(allowed.status).toBe(200);
  });

  it('replaces content as a new version; history stays retrievable', async () => {
    const response = await request(app)
      .post(`/api/v1/platform/files/${fileId}/replace`)
      .set('Authorization', `Bearer ${adminToken}`)
      .attach('file', Buffer.from('png-bytes-v2'), {
        filename: 'id-front-v2.png',
        contentType: 'image/png',
      });
    expect(response.status).toBe(201);
    const dto = (response.body as { data: { id: string; fileVersion: number; isLatest: boolean } })
      .data;
    expect(dto.fileVersion).toBe(2);
    expect(dto.isLatest).toBe(true);

    const versions = await request(app)
      .get(`/api/v1/platform/files/${dto.id}/versions`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(versions.status).toBe(200);
    const list = (versions.body as { data: { fileVersion: number; isLatest: boolean }[] }).data;
    expect(list).toHaveLength(2);
    expect(list.find((v) => v.fileVersion === 1)?.isLatest).toBe(false);
    fileId = dto.id;
  });

  it('archives and restores', async () => {
    const archived = await request(app)
      .post(`/api/v1/platform/files/${fileId}/archive`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(archived.status).toBe(200);
    expect((archived.body as { data: { status: string } }).data.status).toBe('archived');

    // Archived files leave the default listing…
    const activeList = await request(app)
      .get('/api/v1/platform/files')
      .query({ entityType: 'user', entityId: adminId })
      .set('Authorization', `Bearer ${adminToken}`);
    expect((activeList.body as { data: { id: string }[] }).data.some((f) => f.id === fileId)).toBe(
      false,
    );
    // …and appear under status=archived.
    const archivedList = await request(app)
      .get('/api/v1/platform/files')
      .query({ status: 'archived' })
      .set('Authorization', `Bearer ${adminToken}`);
    expect(
      (archivedList.body as { data: { id: string }[] }).data.some((f) => f.id === fileId),
    ).toBe(true);

    const restored = await request(app)
      .post(`/api/v1/platform/files/${fileId}/restore`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(restored.status).toBe(200);
    expect((restored.body as { data: { status: string } }).data.status).toBe('active');
  });

  it('soft deletes (default) and permanently deletes (break-glass)', async () => {
    const softDeleted = await request(app)
      .delete(`/api/v1/platform/files/${fileId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(softDeleted.status).toBe(204);
    const gone = await request(app)
      .get(`/api/v1/platform/files/${fileId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(gone.status).toBe(404);

    const fresh = await uploadPng(adminToken, { name: 'purge-me.png' });
    const freshId = (fresh.body as { data: { id: string } }).data.id;
    const purged = await request(app)
      .delete(`/api/v1/platform/files/${freshId}/permanent`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(purged.status).toBe(204);
    const purgedGone = await request(app)
      .get(`/api/v1/platform/files/${freshId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(purgedGone.status).toBe(404);

    // The purge exercised a break-glass permission. That is its own audit row, naming the key
    // and the route — and a security alert raised from the gate at once, not by the hourly
    // sweep, which the notifications consumer turns into a critical alert.
    const breakGlassAlert = (e: EventEnvelope): boolean =>
      e.name === PlatformEvents.AuditAlertRaised &&
      (e.payload as { signal: string; userId?: string }).signal === 'breakGlassUsed' &&
      (e.payload as { userId?: string }).userId === adminId;
    await waitFor(() => captured.some(breakGlassAlert));
    const alert = captured.find(breakGlassAlert) as EventEnvelope;
    expect((alert.payload as { details?: { permission: string } }).details?.permission).toBe(
      'file.purge',
    );
    const used = await AuditLogModel.find({
      action: 'breakGlassUsed',
      'entityRef.entityType': 'user',
      'entityRef.entityId': adminId,
    })
      .lean()
      .exec();
    expect(used.length).toBeGreaterThanOrEqual(1);
    expect(
      used.map((row) => row.changes.find((change) => change.field === 'permission')?.new),
    ).toContain('file.purge');
    expect(
      used.map((row) => row.changes.find((change) => change.field === 'route')?.new),
    ).toContain(`DELETE /api/v1/platform/files/${freshId}/permanent`);

    // Bob may not purge (file.purge is break-glass).
    const denied = await request(app)
      .delete(`/api/v1/platform/files/${fileId}/permanent`)
      .set('Authorization', `Bearer ${bobToken}`);
    expect(denied.status).toBe(403);
  });

  it('reads the state of files by id in the system’s name, without the deleted ones', async () => {
    const uploaded = async (name: string): Promise<string> => {
      const response = await uploadPng(adminToken, { name, entityId: 'states-of' });
      expect(response.status).toBe(201);
      return (response.body as { data: { id: string } }).data.id;
    };
    const act = async (path: string): Promise<void> => {
      const response = await request(app)
        .post(`/api/v1/platform/files/${path}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .attach('file', Buffer.from('v2'), { filename: 'v2.png', contentType: 'image/png' });
      expect(response.status).toBeLessThan(300);
    };
    const active = await uploaded('active.png');
    const archived = await uploaded('archived.png');
    const replaced = await uploaded('replaced.png');
    const deleted = await uploaded('deleted.png');
    await act(`${archived}/archive`);
    await act(`${replaced}/replace`);
    const removed = await request(app)
      .delete(`/api/v1/platform/files/${deleted}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(removed.status).toBe(204);

    const never = String(new Types.ObjectId());
    const states = await fileService.statesOf([active, archived, replaced, deleted, never]);

    expect([...states.keys()].sort()).toEqual([active, archived, replaced].sort());
    const stored = await FileModel.findById(active).lean().exec();
    expect(states.get(active)).toStrictEqual({
      entityRef: { moduleId: 'platform', entityType: 'user', entityId: 'states-of' },
      categoryId,
      isLatest: true,
      status: 'active',
      scanStatus: stored?.scanStatus,
      originalName: 'active.png',
      mime: 'image/png',
      size: stored?.size,
      uploadedAt: stored?.uploadedAt,
    });
    expect(states.get(archived)?.status).toBe('archived');
    expect(states.get(replaced)?.isLatest).toBe(false);
  });
});

describe('extension points (virus scan / thumbnail) and events', () => {
  /**
   * A scanner is registered and has not answered: the bytes are withheld, on every read path,
   * with a code that says "not yet" rather than "never". In this suite the pipeline runs inline
   * so an upload is `clean` before its response returns; the state is set by hand to stand in
   * for the worker not having reached the job.
   */
  it('withholds a file whose scan is still pending, and serves it once the verdict is in', async () => {
    const uploaded = await uploadPng(adminToken, { name: 'still-scanning.png' });
    const id = (uploaded.body as { data: { id: string } }).data.id;
    await fileRepository.setScanStatus(new Types.ObjectId(id), 'pending');

    const ticket = await request(app)
      .get(`/api/v1/platform/files/${id}/download`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(ticket.status).toBe(422);
    expect((ticket.body as { error: { code: string } }).error.code).toBe('FILE_SCAN_PENDING');

    await fileRepository.setScanStatus(new Types.ObjectId(id), 'clean');
    // Served again — which, on this endpoint, is the redirect to the signed URL (302), exactly as
    // the download tests above expect it.
    const served = await request(app)
      .get(`/api/v1/platform/files/${id}/download`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(served.status).toBe(302);
  });

  /**
   * The net under the queue: a file left `pending` longer than the sweep's patience gets its scan
   * re-queued — the scan ONLY, so the thumbnail processor does not run (and emit) a second time.
   */
  it('re-queues the scan, and only the scan, for a file pending too long', async () => {
    const uploaded = await uploadPng(adminToken, { name: 'stuck.png' });
    const id = (uploaded.body as { data: { id: string } }).data.id;
    const objectId = new Types.ObjectId(id);
    await fileRepository.setScanStatus(objectId, 'pending');
    // Older than the sweep's patience; younger than that is the queue's business, not the sweep's.
    await FileModel.updateOne(
      { _id: objectId },
      { $set: { uploadedAt: new Date(Date.now() - 2 * RESCAN_AFTER_MINUTES * 60_000) } },
    ).exec();
    // The upload's own completion events travel the reliable tier and land a tick after the
    // response; take the baseline only once they have, or the first thumbnail counts as a second.
    const forThisFile = (name: string): number =>
      captured.filter((e) => e.name === name && (e.payload as { fileId: string }).fileId === id)
        .length;
    await waitFor(
      () =>
        forThisFile(PlatformEvents.VirusScanCompleted) >= 1 &&
        forThisFile(PlatformEvents.ThumbnailCreated) >= 1,
    );
    const scansBefore = forThisFile(PlatformEvents.VirusScanCompleted);
    const thumbsBefore = forThisFile(PlatformEvents.ThumbnailCreated);

    expect(await rescanPendingFiles()).toBe(1);

    await waitFor(() => forThisFile(PlatformEvents.VirusScanCompleted) > scansBefore);
    const rescanned = await request(app)
      .get(`/api/v1/platform/files/${id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect((rescanned.body as { data: { scanStatus: string } }).data.scanStatus).toBe('clean');
    expect(forThisFile(PlatformEvents.ThumbnailCreated)).toBe(thumbsBefore);
    // Now clean: a second sweep finds nothing.
    expect(await rescanPendingFiles()).toBe(0);
  });

  it('blocks an infected upload and emits VirusScanCompleted', async () => {
    const response = await uploadPng(adminToken, { name: 'eicar-sample.png' });
    expect(response.status).toBe(201);
    const infectedId = (response.body as { data: { id: string } }).data.id;

    await waitFor(() =>
      captured.some(
        (e) =>
          e.name === PlatformEvents.VirusScanCompleted &&
          (e.payload as { fileId: string; result: string }).fileId === infectedId &&
          (e.payload as { result: string }).result === 'blocked',
      ),
    );
    const scanned = await request(app)
      .get(`/api/v1/platform/files/${infectedId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect((scanned.body as { data: { scanStatus: string } }).data.scanStatus).toBe('blocked');

    const download = await request(app)
      .get(`/api/v1/platform/files/${infectedId}/download`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(download.status).toBe(422);
    expect((download.body as { error: { code: string } }).error.code).toBe('FILE_BLOCKED');
  });

  it('emits ThumbnailCreated and FileUploaded through the reliable tier', async () => {
    await waitFor(() => captured.some((e) => e.name === PlatformEvents.ThumbnailCreated));
    expect(captured.some((e) => e.name === PlatformEvents.ThumbnailCreated)).toBe(true);
    expect(captured.some((e) => e.name === PlatformEvents.FileUploaded)).toBe(true);
    const upload = captured.find((e) => e.name === PlatformEvents.FileUploaded);
    expect(upload?.schemaVersion).toBe(1);
  });
});

describe('audit trail (ADR-012)', () => {
  it('records create, download, archive, restore and purge actions', async () => {
    const audit = await request(app)
      .get('/api/v1/platform/audit-logs')
      .query({ entityType: 'file', pageSize: 100 })
      .set('Authorization', `Bearer ${adminToken}`);
    expect(audit.status).toBe(200);
    const actions = new Set(
      (audit.body as { data: { action: string }[] }).data.map((row) => row.action),
    );
    for (const expected of ['create', 'download', 'archive', 'restore', 'delete', 'purge']) {
      expect(actions.has(expected)).toBe(true);
    }
  });
});
