// The go-live card photos' thumbnails, from the committed folder into Files — against a real mongo.
//
//   1. No folder in the build: nothing at all, not even a row. A manifest that cannot be read, or
//      photos not attached yet: refused, written, unclaimed.
//   2. The run gives every live go-live card without a thumbnail its own, stored as an uploaded one
//      is — a private `fuelCardThumb` file behind the cards' view grant — and a view-only reader is
//      served it. The cards it writes are exactly the ones the request-time fallback served from
//      the folder, with the same bytes, and they are still served once the folder's files are gone.
//      A card with a thumbnail, a photo uploaded since, a deleted card and a card with no photo are
//      not touched; no other field moves and nothing is deleted.
//   3. A thumbnail that fails leaves the run unfinished; the next boot, once the lease is gone, does
//      only what is left.
//   4. The row holds counts only. A later boot writes nothing.
//   5. `setThumb`'s `onlyFor` refuses a card whose photo is another (by file, name or size), or that
//      has a thumbnail.
//   6. «Done» means nothing is left: a card that changed under its write is tried once more, and a
//      card still without one keeps the run unfinished. Two boots at once, or two passes over the
//      same cards, leave one thumbnail per card.
//
// SYNTHETIC ONLY: card numbers of the reserved shape (the issuer prefix, six zeros, one index
// digit), header-only JPEGs written to a temp folder. Nothing here reads the committed folder —
// not even the service's request-time fallback (`goLiveThumbs`), which is pointed at the temp
// folder below and asserted to be there.
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { type Express } from 'express';
import { Types } from 'mongoose';
import { type FleetFuelCardDto } from '@ecms/contracts';
import { bootPlatform } from '../../src/platform/kernel/bootstrap';
import { buildApp } from '../../src/app';
import { moduleManifests } from '../../src/modules';
import { rbacService } from '../../src/platform/rbac';
import { authService } from '../../src/platform/auth';
import { userService } from '../../src/platform/users';
import { FileModel } from '../../src/platform/files/file.model';
import { AuditLogModel } from '../../src/platform/audit/audit.model';
import { env } from '../../src/infrastructure/config/env';
import { disconnectMongo } from '../../src/infrastructure/database/mongo';
import {
  FleetFuelCardModel,
  type FleetFuelCardDoc,
} from '../../src/modules/fleet/fuel-cards/fuel-card.model';
import { fleetFuelCardService } from '../../src/modules/fleet/fuel-cards/fuel-card.service';
import { resolveFuelCardDocsCategoryId } from '../../src/modules/fleet/fuel-cards/fuel-card-files';
import {
  FUEL_CARD_PHOTO_THUMBS_DIR,
  goLiveThumbs,
} from '../../src/modules/fleet/fuel-cards/fuel-card-thumbs';
import { FleetGoLiveRunModel } from '../../src/modules/fleet/go-live/go-live-run.model';
import {
  FUEL_CARD_PHOTOS_GO_LIVE_MARK,
  fuelCardPhotosContext,
} from '../../src/modules/fleet/go-live/fuel-card-photos';
import {
  FUEL_CARD_THUMBS_FILES_GO_LIVE_MARK,
  applyThumbsToFiles,
  fuelCardThumbsFilesContext,
  runFuelCardThumbsToFilesGoLive,
  type StoreThumb,
} from '../../src/modules/fleet/go-live/fuel-card-thumbs-to-files';
import { ConflictError, NotFoundError } from '../../src/shared/errors';
import { type AuthContext } from '../../src/shared/types';

/**
 * THE FALLBACK READS THE TEMP FOLDER, never the committed one. `goLiveThumbs` finds its folder
 * beside its own module file (`fileURLToPath(import.meta.url)`); for that one module the path is
 * moved into a temp folder whose `fleet-go-live/` is this spec's data folder. The real
 * `goLiveThumbOf` / `hasThumb` / `readThumb` then run, unchanged, over synthetic data only.
 */
const fallback = vi.hoisted(() => ({ root: '' }));
vi.mock('node:url', async (importOriginal) => {
  const original = await importOriginal<{ fileURLToPath: (url: string | URL) => string }>();
  const fileURLToPath = (url: string | URL): string => {
    const path = original.fileURLToPath(url);
    return fallback.root !== '' &&
      path.replace(/\\/g, '/').endsWith('/fuel-cards/fuel-card-thumbs.ts')
      ? `${fallback.root}/fuel-card-thumbs.ts`
      : path;
  };
  return { ...original, fileURLToPath, default: { ...original, fileURLToPath } };
});

const CARDS = '/api/v1/fleet/fuel-cards';
/** The public issuer prefix (nine digits) of the reserved synthetic card numbers. */
const ISSUER = '548564000';
const numberOf = (index: number): string => `${ISSUER}${'0'.repeat(6)}${String(index)}`;
const nameOf = (index: number): string => `${numberOf(index)}.jpg`;

/** A header-only JPEG: SOI, a comment that makes each one's bytes its own, a frame header, EOI. */
const jpeg = (width: number, height: number, tag: string, padding = 0): Buffer => {
  const comment = Buffer.from(tag, 'latin1');
  return Buffer.concat([
    Buffer.from([0xff, 0xd8, 0xff, 0xfe, 0, comment.length + 2]),
    comment,
    Buffer.from([
      0xff,
      0xc0,
      0x00,
      0x0b,
      0x08,
      height >> 8,
      height & 0xff,
      width >> 8,
      width & 0xff,
    ]),
    Buffer.from([0x01, 0x01, 0x11, 0x00]),
    Buffer.alloc(padding),
    Buffer.from([0xff, 0xd9]),
  ]);
};
const photo = (index: number): Buffer => jpeg(1600, 1000, `photo-${String(index)}`, 2048);
const committedThumb = (index: number): Buffer => jpeg(160, 100, `committed-${String(index)}`);

let replSet: MongoMemoryReplSet | null = null;
let app: Express;
let ctx: AuthContext;
let adminId = '';
let dataDir = '';
let noFolderDir = '';
let badManifestDir = '';
const tokens = { viewer: '', filesViewer: '', stranger: '' };
/** Index → card id. 1, 2: go-live photos without a thumbnail. 3: one with an editor's. 4: the
 * go-live name with other bytes. 5: a photo uploaded since. 6: a deleted card. 7: no photo. */
const ids = new Map<number, string>();
const editorThumb = jpeg(160, 90, 'editor');
/** Cards added later, each a go-live photo without a thumbnail: 11-12 changed under the write,
 * 21-22 two boots at once, 31-32 two passes at once. */
const LATER = [11, 12, 21, 22, 31, 32];

const resolveMongoUri = async (): Promise<string> => {
  const external = process.env.MONGO_TEST_URI;
  const dbName = `ecms-fleet-thumbs-files-test-${String(Date.now())}`;
  if (external !== undefined && external !== '') {
    const url = new URL(external);
    url.pathname = `/${dbName}`;
    return url.toString();
  }
  replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  return replSet.getUri(dbName);
};

const tokenWith = async (email: string, keys: string[]): Promise<string> => {
  const role = await rbacService.createRole(
    { name: { en: email, ar: email }, permissionKeys: keys },
    adminId,
  );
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
  await userService.forceActivate(String(user._id));
  await rbacService.ensureAssignment(String(user._id), String(role._id), 'organization');
  return authService.signAccessToken(String(user._id), new Types.ObjectId().toString(), 0);
};

const binary = (buffer: Buffer, originalName: string) => ({
  originalName,
  mime: 'image/jpeg',
  size: buffer.byteLength,
  buffer,
});

const writeThumbs = async (dir: string, thumb2: Buffer, later = false): Promise<void> => {
  const thumbs = join(dir, FUEL_CARD_PHOTO_THUMBS_DIR);
  await mkdir(thumbs, { recursive: true });
  const entries: [number, Buffer, number][] = [
    [1, committedThumb(1), photo(1).byteLength],
    [2, thumb2, photo(2).byteLength],
    [3, committedThumb(3), photo(3).byteLength],
    // Card 4's photo has this name, not these bytes.
    [4, committedThumb(4), photo(4).byteLength + 1],
    [6, committedThumb(6), photo(6).byteLength],
    // A number no card has.
    [8, committedThumb(8), 4096],
    ...(later
      ? LATER.map((index): [number, Buffer, number] => [
          index,
          committedThumb(index),
          photo(index).byteLength,
        ])
      : []),
  ];
  const files: Record<string, unknown> = {};
  for (const [index, thumb, sourceBytes] of entries) {
    await writeFile(join(thumbs, nameOf(index)), thumb);
    files[nameOf(index)] = {
      sourceBytes,
      sourceSha256: 'synthetic',
      thumbBytes: thumb.byteLength,
      width: 160,
      height: 100,
    };
  }
  await writeFile(
    join(thumbs, 'manifest.json'),
    JSON.stringify({ version: 1, params: 'synthetic', files }),
  );
};

const run = async () =>
  FleetGoLiveRunModel.findOne({ key: FUEL_CARD_THUMBS_FILES_GO_LIVE_MARK })
    .lean<{ status: string; leaseUntil: Date; outcome: Record<string, unknown> | null } | null>()
    .exec();
const cardOf = async (index: number): Promise<FleetFuelCardDoc> =>
  (await FleetFuelCardModel.findById(ids.get(index))
    .lean<FleetFuelCardDoc>()
    .exec()) as FleetFuelCardDoc;
const thumbOf = (index: number, token: string) =>
  request(app)
    .get(`${CARDS}/${ids.get(index) ?? ''}/image/thumb`)
    .set('Authorization', `Bearer ${token}`)
    .buffer(true)
    .parse((res, done) => {
      const chunks: Buffer[] = [];
      res.on('data', (chunk: Buffer) => chunks.push(chunk));
      res.on('end', () => done(null, Buffer.concat(chunks)));
    });
const dtoOf = async (index: number): Promise<FleetFuelCardDto> =>
  (
    (
      await request(app)
        .get(`${CARDS}/${ids.get(index) ?? ''}`)
        .set('Authorization', `Bearer ${tokens.viewer}`)
    ).body as { data: FleetFuelCardDto }
  ).data;
/** Every leaf of a run's outcome, by path. */
const leaves = (value: unknown, path = ''): [string, unknown][] =>
  typeof value === 'object' && value !== null && !(value instanceof Date)
    ? Object.entries(value).flatMap(([key, inner]) => leaves(inner, `${path}.${key}`))
    : [[path, value]];
const omit = (value: object, keys: readonly string[]): Record<string, unknown> =>
  Object.fromEntries(Object.entries(value).filter(([key]) => !keys.includes(key)));
/** A card without what a thumbnail write moves: the link, the version, and who / when. */
const withoutThumbWrite = (doc: FleetFuelCardDoc) => ({
  ...omit(doc, ['__v', 'updatedAt', 'updatedBy', 'image']),
  image: doc.image == null ? null : omit(doc.image, ['thumb']),
});

const before = new Map<number, FleetFuelCardDoc>();
let deletedFilesBefore = 0;
/** What a view-only reader was served for each card before the step: the bytes, or `null`. */
const servedBefore = new Map<number, Buffer | null>();
const VISIBLE = [1, 2, 3, 4, 5, 7];

const newCard = async (index: number): Promise<string> => {
  const doc = await FleetFuelCardModel.create({
    vehicleId: null,
    label: `TEST-${String(index)}`,
    company: 'wataniya',
    name: 'TEST',
    number: numberOf(index),
    expiresAt: null,
    password: index === 1 ? '0000' : null,
    balance: 10 * index,
    isDeleted: false,
  });
  ids.set(index, String(doc._id));
  return String(doc._id);
};
/** A later card with its go-live photo and no thumbnail. */
const goLiveCard = async (index: number): Promise<string> => {
  const id = await newCard(index);
  await fleetFuelCardService.setImage(ctx, id, binary(photo(index), nameOf(index)));
  return id;
};
const thumbFiles = async (index: number, isDeleted: boolean) =>
  FileModel.find({
    'entityRef.entityType': 'fuelCardThumb',
    'entityRef.entityId': ids.get(index),
    isDeleted,
  })
    .lean()
    .exec();
/** Forget the run, so the step runs again over the later cards — test set-up only. */
const forgetRun = async (): Promise<void> => {
  await FleetGoLiveRunModel.deleteOne({ key: FUEL_CARD_THUMBS_FILES_GO_LIVE_MARK }).exec();
};
const expireLease = async (): Promise<void> => {
  await FleetGoLiveRunModel.updateOne(
    { key: FUEL_CARD_THUMBS_FILES_GO_LIVE_MARK },
    { $set: { leaseUntil: new Date(Date.now() - 1000) } },
  ).exec();
};

beforeAll(async () => {
  // The data folder first — before anything can ask the fallback, which reads its folder once.
  fallback.root = await mkdtemp(join(tmpdir(), 'thumbs-files-'));
  dataDir = join(fallback.root, 'fleet-go-live');
  // Card 2's committed thumbnail is too wide on the first boot, and mended for the second.
  await writeThumbs(dataDir, jpeg(200, 120, 'too-wide'));

  await bootPlatform({ mongoUri: await resolveMongoUri(), modules: moduleManifests });
  app = buildApp();
  const { user } = await userService.create(
    {
      email: env.SEED_ADMIN_EMAIL,
      firstName: { ar: 'م', en: 'T' },
      lastName: { ar: 'م', en: 'T' },
      locale: 'en',
      organization: { branchId: null, departmentId: null, sectionId: null, jobTitleId: null },
    },
    null,
  );
  adminId = String(user._id);
  ctx = fuelCardPhotosContext(adminId);
  tokens.viewer = await tokenWith('thumbs-viewer@ecms.local', ['fleetFuelCard.view']);
  tokens.filesViewer = await tokenWith('thumbs-files-viewer@ecms.local', [
    'fleetFuelCard.view',
    'file.view',
    'file.download',
  ]);
  tokens.stranger = await tokenWith('thumbs-stranger@ecms.local', ['file.view', 'file.download']);

  for (const index of [1, 2, 3, 4, 5, 6, 7]) await newCard(index);
  for (const index of [1, 2, 3, 4, 6]) {
    await fleetFuelCardService.setImage(
      ctx,
      ids.get(index) ?? '',
      binary(photo(index), nameOf(index)),
    );
  }
  await fleetFuelCardService.setImage(ctx, ids.get(5) ?? '', binary(photo(5), 'IMG_0001.jpg'));
  await fleetFuelCardService.setThumb(ctx, ids.get(3) ?? '', binary(editorThumb, 'thumb.jpg'));
  await FleetFuelCardModel.updateOne(
    { _id: new Types.ObjectId(ids.get(6)) },
    { $set: { isDeleted: true, deletedAt: new Date() } },
  ).exec();

  noFolderDir = await mkdtemp(join(tmpdir(), 'thumbs-files-none-'));
  badManifestDir = await mkdtemp(join(tmpdir(), 'thumbs-files-bad-'));
  await mkdir(join(badManifestDir, FUEL_CARD_PHOTO_THUMBS_DIR));
  await writeFile(join(badManifestDir, FUEL_CARD_PHOTO_THUMBS_DIR, 'manifest.json'), '{ not json');

  for (const index of ids.keys()) before.set(index, await cardOf(index));
  deletedFilesBefore = await FileModel.countDocuments({ isDeleted: true }).exec();
}, 240_000);

afterAll(async () => {
  for (const dir of [fallback.root, noFolderDir, badManifestDir]) {
    if (dir !== '') await rm(dir, { recursive: true, force: true });
  }
  await disconnectMongo();
  if (replSet !== null) await replSet.stop();
  replSet = null;
});

describe('before the step', () => {
  it('the request-time fallback reads the temp folder, never the committed one', () => {
    expect(goLiveThumbs().dir).toBe(join(dataDir, FUEL_CARD_PHOTO_THUMBS_DIR));
    expect([...goLiveThumbs().files.keys()].every((name) => name.startsWith(ISSUER))).toBe(true);
  });

  it('a view-only reader is served the go-live thumbnails from the folder, and the editor’s', async () => {
    for (const index of VISIBLE) {
      const served = await thumbOf(index, tokens.viewer);
      servedBefore.set(index, served.status === 200 ? (served.body as Buffer) : null);
      expect((await dtoOf(index)).imageThumb, `card ${String(index)}`).toBe(served.status === 200);
    }
    expect(servedBefore.get(1)).toEqual(committedThumb(1));
    expect(servedBefore.get(2)).toEqual(jpeg(200, 120, 'too-wide'));
    expect(servedBefore.get(3)).toEqual(editorThumb);
    for (const index of [4, 5, 7])
      expect(servedBefore.get(index), `card ${String(index)}`).toBeNull();
    for (const index of [1, 2]) expect((await cardOf(index)).image?.thumb ?? null).toBeNull();
  });
});

describe('the refusals', () => {
  it('a build without the folder: nothing at all, not even a row', async () => {
    await runFuelCardThumbsToFilesGoLive(noFolderDir);
    expect(await run()).toBeNull();
  });

  it('a manifest that cannot be read: refused, written, unclaimed', async () => {
    await runFuelCardThumbsToFilesGoLive(badManifestDir);
    const refused = await run();
    expect(refused?.status).toBe('running');
    expect(refused?.outcome).toMatchObject({ reason: 'manifest', refused: true });
  });

  it('the photos not attached yet: refused, written, unclaimed', async () => {
    await runFuelCardThumbsToFilesGoLive(dataDir);
    const refused = await run();
    expect(refused?.status).toBe('running');
    expect(refused?.outcome).toMatchObject({ reason: 'photos-not-attached', refused: true });
    expect((await cardOf(1)).image?.thumb ?? null).toBeNull();
  });
});

describe('the step', () => {
  it('stores what it can, and leaves the run unfinished when a thumbnail fails', async () => {
    const now = new Date();
    await FleetGoLiveRunModel.create({
      key: FUEL_CARD_PHOTOS_GO_LIVE_MARK,
      status: 'done',
      leaseUntil: now,
      startedAt: now,
      finishedAt: now,
      outcome: null,
    });
    await runFuelCardThumbsToFilesGoLive(dataDir);
    const failed = await run();
    expect(failed?.status).toBe('running');
    expect(failed?.outcome).toMatchObject({
      manifest: 6,
      photos: 5,
      matched: 3,
      stored: 1,
      skipped: { hasThumb: 1, changed: 0 },
      // The failed card is not tried again in the same run, and it is what is left.
      retried: 0,
      left: 1,
      failed: 1,
      failedBy: { unreadable: 0, invalid: 1, store: 0 },
    });
    expect((await cardOf(1)).image?.thumb).not.toBeNull();
    expect((await cardOf(2)).image?.thumb ?? null).toBeNull();
  });

  it('the next boot, once the lease is gone, does only what is left — and finishes', async () => {
    await writeThumbs(dataDir, committedThumb(2));
    const thumb1 = String((await cardOf(1)).image?.thumb?.fileId);
    await FleetGoLiveRunModel.updateOne(
      { key: FUEL_CARD_THUMBS_FILES_GO_LIVE_MARK },
      { $set: { leaseUntil: new Date(Date.now() - 1000) } },
    ).exec();
    await runFuelCardThumbsToFilesGoLive(dataDir);
    const done = await run();
    expect(done?.status).toBe('done');
    expect(done?.outcome).toEqual({
      manifest: 6,
      photos: 5,
      matched: 3,
      stored: 1,
      skipped: { hasThumb: 2, changed: 0 },
      retried: 0,
      left: 0,
      failed: 0,
      failedBy: { unreadable: 0, invalid: 0, store: 0 },
    });
    expect(String((await cardOf(1)).image?.thumb?.fileId)).toBe(thumb1);
  });

  it('the row holds counts only — no number, file name or id', async () => {
    const outcome = (await run())?.outcome;
    for (const [path, value] of leaves(outcome)) expect(typeof value, path).toBe('number');
    const text = JSON.stringify(outcome);
    expect(text).not.toContain(ISSUER);
    expect(text).not.toContain('.jpg');
    for (const id of ids.values()) expect(text).not.toContain(id);
  });

  it('each thumbnail is a private fuelCardThumb file, linked from image.thumb, served to a viewer', async () => {
    const categoryId = await resolveFuelCardDocsCategoryId();
    for (const index of [1, 2]) {
      const card = await cardOf(index);
      const link = card.image?.thumb;
      expect(link, `card ${String(index)}`).toBeDefined();
      const file = await FileModel.findById(link?.fileId).lean().exec();
      expect(file).toMatchObject({
        entityRef: { moduleId: 'fleet', entityType: 'fuelCardThumb', entityId: ids.get(index) },
        visibility: 'private',
        mime: 'image/jpeg',
        size: committedThumb(index).byteLength,
        isDeleted: false,
      });
      expect(String(file?.categoryId)).toBe(categoryId);
      expect(link).toMatchObject({ mime: 'image/jpeg', size: committedThumb(index).byteLength });

      expect((await dtoOf(index)).imageThumb).toBe(true);
      const served = await thumbOf(index, tokens.viewer);
      expect([served.status, served.headers['content-type']]).toEqual([200, 'image/jpeg']);
      expect((served.body as Buffer).equals(committedThumb(index))).toBe(true);
      // The full photo stays behind the reveal grant.
      expect(
        (
          await request(app)
            .get(`${CARDS}/${ids.get(index) ?? ''}/image`)
            .set('Authorization', `Bearer ${tokens.viewer}`)
        ).status,
      ).toBe(403);
    }
  });

  it('the cards it wrote are exactly the ones the folder served, with the same bytes — and the folder is no longer needed', async () => {
    const hadNoThumb = (index: number): boolean =>
      (before.get(index)?.image?.thumb ?? null) === null;
    const written: number[] = [];
    for (const index of VISIBLE) {
      if (hadNoThumb(index) && (await cardOf(index)).image?.thumb != null) written.push(index);
    }
    const servedFromFolder = VISIBLE.filter(
      (index) => hadNoThumb(index) && servedBefore.get(index) !== null,
    );
    expect(written).toEqual(servedFromFolder);
    expect(written).toEqual([1, 2]);

    // What PR-1 does: the folder's files go. The written cards are served from Files all the same,
    // with the bytes the folder had (card 2's as mended for the second boot); the rest as before.
    for (const index of written) {
      await rm(join(dataDir, FUEL_CARD_PHOTO_THUMBS_DIR, nameOf(index)));
    }
    for (const index of VISIBLE) {
      const expected = index === 2 ? committedThumb(2) : (servedBefore.get(index) ?? null);
      const served = await thumbOf(index, tokens.viewer);
      expect(served.status === 200 ? served.body : null, `card ${String(index)}`).toEqual(expected);
      expect((await dtoOf(index)).imageThumb, `card ${String(index)}`).toBe(expected !== null);
    }
  });

  it('the platform file endpoint asks the thumbnail authorizer — the cards’ view grant', async () => {
    const fileId = String((await cardOf(1)).image?.thumb?.fileId);
    const download = (token: string) =>
      request(app)
        .get(`/api/v1/platform/files/${fileId}/download`)
        .set('Authorization', `Bearer ${token}`);
    expect((await download(tokens.filesViewer)).status).toBe(302);
    expect((await download(tokens.stranger)).status).not.toBe(302);
  });

  it('each write is on the card’s trail, as an uploaded thumbnail’s is, by the seeded admin', async () => {
    for (const index of [1, 2]) {
      const card = await cardOf(index);
      const trail = await AuditLogModel.find({
        'entityRef.entityType': 'fuelCard',
        'entityRef.entityId': ids.get(index),
        'changes.field': 'imageThumb',
      })
        .lean()
        .exec();
      expect(trail).toHaveLength(1);
      expect(trail[0]?.changes).toMatchObject([
        { field: 'imageThumb', old: null, new: String(card.image?.thumb?.fileId) },
      ]);
      // A boot write has no request, so its trail names no actor — as the photos' did; the card
      // names who wrote it.
      expect(String(card.updatedBy)).toBe(adminId);
    }
  });

  it('no other field moved on the cards it wrote', async () => {
    for (const index of [1, 2]) {
      expect(withoutThumbWrite(await cardOf(index))).toEqual(
        withoutThumbWrite(before.get(index) as FleetFuelCardDoc),
      );
    }
  });

  it('every other card is exactly as it was — the editor’s thumbnail, the other photos, the deleted card, no photo', async () => {
    for (const index of [3, 4, 5, 6, 7]) {
      expect(await cardOf(index), `card ${String(index)}`).toEqual(before.get(index));
    }
    expect((await thumbOf(3, tokens.viewer)).body).toEqual(editorThumb);
    for (const index of [4, 5]) {
      expect((await dtoOf(index)).imageThumb, `card ${String(index)}`).toBe(false);
    }
  });

  it('nothing was deleted', async () => {
    expect(await FileModel.countDocuments({ isDeleted: true }).exec()).toBe(deletedFilesBefore);
    expect(await FleetFuelCardModel.countDocuments({ isDeleted: true }).exec()).toBe(1);
  });

  it('a later boot writes nothing', async () => {
    const files = await FileModel.countDocuments({}).exec();
    const cards = await Promise.all([1, 2].map(cardOf));
    await runFuelCardThumbsToFilesGoLive(dataDir);
    expect(await FileModel.countDocuments({}).exec()).toBe(files);
    expect(await Promise.all([1, 2].map(cardOf))).toEqual(cards);
  });
});

describe('setThumb, guarded by onlyFor', () => {
  const thumb = binary(jpeg(160, 80, 'late'), 'thumb.jpg');

  it('refuses a card whose photo is another — 409, nothing written', async () => {
    const card = await cardOf(5);
    const files = await FileModel.countDocuments({}).exec();
    await expect(
      fleetFuelCardService.setThumb(ctx, ids.get(5) ?? '', thumb, {
        fileId: String(card.image?.fileId),
        fileName: nameOf(5),
        size: card.image?.size ?? 0,
      }),
    ).rejects.toMatchObject({ httpStatus: 409 });
    expect(await FileModel.countDocuments({}).exec()).toBe(files);
    expect(await cardOf(5)).toEqual(card);
  });

  it('refuses a card that has a thumbnail — the editor’s stays', async () => {
    const card = await cardOf(3);
    await expect(
      fleetFuelCardService.setThumb(ctx, ids.get(3) ?? '', thumb, {
        fileId: String(card.image?.fileId),
        fileName: card.image?.fileName ?? '',
        size: card.image?.size ?? 0,
      }),
    ).rejects.toMatchObject({ httpStatus: 409 });
    expect(await cardOf(3)).toEqual(card);
    expect(await FileModel.countDocuments({ isDeleted: true }).exec()).toBe(deletedFilesBefore);
  });

  it('refuses a card whose photo is another file, or the same name with other bytes', async () => {
    // Card 4: a photo and no thumbnail — only the one field that differs makes it refuse.
    const card = await cardOf(4);
    const exact = {
      fileId: String(card.image?.fileId),
      fileName: card.image?.fileName ?? '',
      size: card.image?.size ?? 0,
    };
    const files = await FileModel.countDocuments({}).exec();
    for (const onlyFor of [
      { ...exact, fileId: new Types.ObjectId().toString() },
      { ...exact, size: exact.size + 1 },
    ]) {
      await expect(
        fleetFuelCardService.setThumb(ctx, ids.get(4) ?? '', thumb, onlyFor),
      ).rejects.toMatchObject({ httpStatus: 409 });
    }
    expect(await FileModel.countDocuments({}).exec()).toBe(files);
    expect(await cardOf(4)).toEqual(card);
  });
});

describe('«done» means nothing is left', () => {
  const setThumb = fleetFuelCardService.setThumb.bind(fleetFuelCardService);
  /** Make `setThumb` answer `error` for one card — `times` times, or always — and work for the rest. */
  const refuseFor = (index: number, error: () => Error, times = Infinity): void => {
    let left = times;
    vi.spyOn(fleetFuelCardService, 'setThumb').mockImplementation(async (...args) => {
      if (args[1] === ids.get(index) && left > 0) {
        left -= 1;
        throw error();
      }
      return setThumb(...args);
    });
  };

  beforeAll(async () => {
    // The later cards' entries and files; each case puts its own cards on file.
    await writeThumbs(dataDir, committedThumb(2), true);
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('a card that changed under its write, and is still a go-live photo without one, is tried once more', async () => {
    await goLiveCard(11);
    await forgetRun();
    refuseFor(11, () => new ConflictError('changed'), 1);
    await runFuelCardThumbsToFilesGoLive(dataDir);
    const done = await run();
    expect(done?.status).toBe('done');
    expect(done?.outcome).toMatchObject({
      manifest: 6 + LATER.length,
      matched: 4,
      stored: 1,
      skipped: { hasThumb: 3, changed: 1 },
      retried: 1,
      left: 0,
      failed: 0,
    });
    expect((await cardOf(11)).image?.thumb).not.toBeNull();
    expect(await thumbFiles(11, false)).toHaveLength(1);
  });

  it('a card that keeps answering «changed», or whose file cannot be stored, keeps the run unfinished', async () => {
    await goLiveCard(12);
    await forgetRun();
    refuseFor(12, () => new ConflictError('changed'));
    await runFuelCardThumbsToFilesGoLive(dataDir);
    let unfinished = await run();
    expect(unfinished?.status).toBe('running');
    expect(unfinished?.outcome).toMatchObject({
      stored: 0,
      skipped: { changed: 2 },
      retried: 1,
      left: 1,
      failed: 0,
    });
    vi.restoreAllMocks();

    // A 404 that is not the card's — the Files category gone — is no «done» either.
    refuseFor(12, () => new NotFoundError('File category not found'));
    await expireLease();
    await runFuelCardThumbsToFilesGoLive(dataDir);
    unfinished = await run();
    expect(unfinished?.status).toBe('running');
    expect(unfinished?.outcome).toMatchObject({ stored: 0, left: 1, failed: 0 });
    expect((await cardOf(12)).image?.thumb ?? null).toBeNull();
    vi.restoreAllMocks();

    await expireLease();
    await runFuelCardThumbsToFilesGoLive(dataDir);
    expect((await run())?.status).toBe('done');
    expect((await cardOf(12)).image?.thumb).not.toBeNull();
  });

  it('two boots at once: one run, one thumbnail per card, nothing withdrawn', async () => {
    for (const index of [21, 22]) await goLiveCard(index);
    await forgetRun();
    await Promise.all([
      runFuelCardThumbsToFilesGoLive(dataDir),
      runFuelCardThumbsToFilesGoLive(dataDir),
    ]);
    expect(
      await FleetGoLiveRunModel.countDocuments({ key: FUEL_CARD_THUMBS_FILES_GO_LIVE_MARK }).exec(),
    ).toBe(1);
    expect((await run())?.status).toBe('done');
    for (const index of [21, 22]) {
      const live = await thumbFiles(index, false);
      expect(live, `card ${String(index)}`).toHaveLength(1);
      expect(await thumbFiles(index, true), `card ${String(index)}`).toHaveLength(0);
      expect(String((await cardOf(index)).image?.thumb?.fileId)).toBe(String(live[0]?._id));
    }
  });

  it('two passes over the same cards at once: each card ends with exactly one thumbnail, the one it links', async () => {
    const cards = [31, 32];
    for (const index of cards) await goLiveCard(index);
    const items = await Promise.all(
      cards.map(async (index) => {
        const image = (await cardOf(index)).image;
        return {
          cardId: ids.get(index) ?? '',
          fileId: String(image?.fileId),
          fileName: image?.fileName ?? '',
          size: image?.size ?? 0,
        };
      }),
    );
    const step = fuelCardThumbsFilesContext(adminId);
    const store: StoreThumb = (cardId, thumb, onlyFor) =>
      fleetFuelCardService.setThumb(step, cardId, thumb, onlyFor);
    const thumbsDir = join(dataDir, FUEL_CARD_PHOTO_THUMBS_DIR);
    const [first, second] = await Promise.all([
      applyThumbsToFiles(items, thumbsDir, store),
      applyThumbsToFiles(items, thumbsDir, store),
    ]);
    expect(first.stored + second.stored).toBe(cards.length);
    expect(first.stored + first.changed + second.stored + second.changed).toBe(2 * cards.length);
    for (const index of cards) {
      const live = await thumbFiles(index, false);
      expect(live, `card ${String(index)}`).toHaveLength(1);
      expect(String((await cardOf(index)).image?.thumb?.fileId)).toBe(String(live[0]?._id));
    }
  });
});
