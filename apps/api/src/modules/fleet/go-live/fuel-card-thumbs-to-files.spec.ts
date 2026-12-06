// The go-live thumbnails into Files — the match, the plan, the store loop, and the wiring.
//
// SYNTHETIC ONLY: the card numbers are the reserved shape (the issuer prefix, six zeros, one index
// digit), built here at run time; the thumbnails are header-only JPEGs written to a temp folder.
// Nothing here reads the committed go-live folder.
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { FLEET_FUEL_CARD_THUMB_MAX_BYTES } from '@ecms/contracts';
import { ConflictError, NotFoundError, StaleDocumentError } from '../../../shared/errors';
import {
  FUEL_CARD_THUMBS_FILES_GO_LIVE_LEASE_MS,
  FUEL_CARD_THUMBS_FILES_GO_LIVE_MARK,
  applyThumbsToFiles,
  failedCount,
  fuelCardThumbsFilesContext,
  isGoLivePhoto,
  planThumbsToFiles,
  type StoreThumb,
  type ThumbsToFilesCard,
} from './fuel-card-thumbs-to-files';

const HERE = dirname(fileURLToPath(import.meta.url));
const API_ROOT = join(HERE, '..', '..', '..', '..');
/** The source with its comments removed — naming a call in a comment must not keep a guard green. */
const code = (path: string): string =>
  readFileSync(join(API_ROOT, path), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');

/** The public issuer prefix (nine digits) of the reserved synthetic card numbers. */
const ISSUER = '548564000';
/** A reserved synthetic card number: the issuer prefix, six zeros, one index digit. */
const syntheticNumber = (index: number): string => `${ISSUER}${'0'.repeat(6)}${String(index)}`;
const photoName = (index: number): string => `${syntheticNumber(index)}.jpg`;

/** A header-only JPEG: SOI, a comment that makes each one's bytes its own, a frame header, EOI. */
const jpeg = (width: number, height: number, tag: string, padding = 0): Buffer => {
  const comment = Buffer.from(tag, 'latin1');
  const com = Buffer.concat([Buffer.from([0xff, 0xfe, 0, comment.length + 2]), comment]);
  const sof0 = Buffer.from([
    0xff,
    0xc0,
    0x00,
    0x0b,
    0x08,
    height >> 8,
    height & 0xff,
    width >> 8,
    width & 0xff,
    0x01,
    0x01,
    0x11,
    0x00,
  ]);
  return Buffer.concat([
    Buffer.from([0xff, 0xd8]),
    com,
    sof0,
    Buffer.alloc(padding),
    Buffer.from([0xff, 0xd9]),
  ]);
};

const card = (index: number, over: Partial<ThumbsToFilesCard> = {}): ThumbsToFilesCard => ({
  cardId: `card-${String(index)}`,
  fileId: `file-${String(index)}`,
  fileName: photoName(index),
  size: 1000 + index,
  hasThumb: false,
  ...over,
});

describe('the run', () => {
  it('is its own mark, versioned, with a lease', () => {
    expect(FUEL_CARD_THUMBS_FILES_GO_LIVE_MARK).toBe('go-live:fuel-card-thumbs-files:v1');
    expect(FUEL_CARD_THUMBS_FILES_GO_LIVE_LEASE_MS).toBe(30 * 60 * 1000);
  });

  it('acts with the cards’ edit grant — what the thumbnail’s Files authorizer asks for', () => {
    const ctx = fuelCardThumbsFilesContext('admin');
    expect(ctx.userId).toBe('admin');
    expect(ctx.permissions['fleetFuelCard.edit']).toBe('organization');
    expect(ctx.permissions).not.toHaveProperty('fleetFuelCard.reveal');
  });
});

describe('a go-live photo is the manifest’s by name AND byte size — goLiveThumbOf’s rule', () => {
  const files = new Map([[photoName(1), { sourceBytes: 1001 }]]);

  it('the same name and size is one', () => {
    expect(isGoLivePhoto(files, { fileName: photoName(1), size: 1001 })).toBe(true);
  });

  it('the same name with other bytes, another name, or a path is not', () => {
    expect(isGoLivePhoto(files, { fileName: photoName(1), size: 1002 })).toBe(false);
    expect(isGoLivePhoto(files, { fileName: 'IMG_0001.jpg', size: 1001 })).toBe(false);
    expect(isGoLivePhoto(files, { fileName: `../${photoName(1)}`, size: 1001 })).toBe(false);
  });
});

describe('the plan', () => {
  it('counts the go-live photos, sets aside those with a thumbnail, keeps the rest in order', () => {
    const files = new Map([
      [photoName(1), { sourceBytes: 1001 }],
      [photoName(2), { sourceBytes: 1002 }],
      [photoName(3), { sourceBytes: 1003 }],
      [photoName(4), { sourceBytes: 9999 }],
      // A manifest entry no card holds is nobody's to act on.
      [photoName(9), { sourceBytes: 1009 }],
    ]);
    const plan = planThumbsToFiles(
      [
        card(3),
        card(1),
        card(2, { hasThumb: true }),
        // Re-uploaded under the same name: other bytes.
        card(4),
        // Uploaded since, under the browser's name.
        card(5, { fileName: 'IMG_0001.jpg' }),
      ],
      files,
    );
    expect(plan.matched).toBe(3);
    expect(plan.hasThumb).toBe(1);
    expect(plan.todo).toEqual([
      { cardId: 'card-3', fileId: 'file-3', fileName: photoName(3), size: 1003 },
      { cardId: 'card-1', fileId: 'file-1', fileName: photoName(1), size: 1001 },
    ]);
  });

  it('an empty manifest matches nothing', () => {
    expect(planThumbsToFiles([card(1)], new Map())).toEqual({ matched: 0, hasThumb: 0, todo: [] });
  });
});

describe('storing the thumbnails', () => {
  let dir = '';
  const good = (index: number) => jpeg(160, 97, `t${String(index)}`);

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'thumbs-to-files-'));
    for (const index of [1, 2, 3, 4]) await writeFile(join(dir, photoName(index)), good(index));
    await writeFile(join(dir, photoName(5)), jpeg(200, 97, 't5'));
    await writeFile(join(dir, photoName(6)), Buffer.from('not an image at all'));
    await writeFile(join(dir, photoName(7)), jpeg(160, 97, 't7', FLEET_FUEL_CARD_THUMB_MAX_BYTES));
  });
  afterAll(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  const item = (index: number, fileName = photoName(index)) => ({
    cardId: `card-${String(index)}`,
    fileId: `file-${String(index)}`,
    fileName,
    size: 1000 + index,
  });

  it('stores each through the store it is given, as the header says, for the photo it must still be', async () => {
    const store = vi.fn<StoreThumb>().mockResolvedValue(undefined);
    const outcome = await applyThumbsToFiles([item(1), item(2)], dir, store);
    expect(outcome).toEqual({
      stored: 2,
      changed: 0,
      failed: { unreadable: 0, invalid: 0, store: 0 },
    });
    expect(store).toHaveBeenCalledTimes(2);
    const [cardId, thumb, onlyFor] = store.mock.calls[0] as Parameters<StoreThumb>;
    expect(cardId).toBe('card-1');
    expect(thumb).toMatchObject({ originalName: 'thumb.jpeg', mime: 'image/jpeg' });
    expect(thumb.buffer.equals(good(1))).toBe(true);
    expect(thumb.size).toBe(good(1).byteLength);
    expect(onlyFor).toEqual({ fileId: 'file-1', fileName: photoName(1), size: 1001 });
  });

  it('a thumbnail not there, or a name that is not a plain file name, is unreadable — never stored', async () => {
    const store = vi.fn<StoreThumb>().mockResolvedValue(undefined);
    const outcome = await applyThumbsToFiles(
      [item(8), item(1, `../${photoName(1)}`), item(1, `sub/${photoName(1)}`)],
      dir,
      store,
    );
    expect(outcome.failed).toEqual({ unreadable: 3, invalid: 0, store: 0 });
    expect(store).not.toHaveBeenCalled();
  });

  it('a thumbnail validateThumb refuses — too wide, not an image, too many bytes — is invalid', async () => {
    const store = vi.fn<StoreThumb>().mockResolvedValue(undefined);
    const outcome = await applyThumbsToFiles([item(5), item(6), item(7)], dir, store);
    expect(outcome.failed).toEqual({ unreadable: 0, invalid: 3, store: 0 });
    expect(store).not.toHaveBeenCalled();
  });

  it('a card that changed, or went, since it was read is counted as changed, not failed', async () => {
    const store = vi
      .fn<StoreThumb>()
      .mockRejectedValueOnce(new ConflictError('changed'))
      .mockRejectedValueOnce(new NotFoundError());
    const outcome = await applyThumbsToFiles([item(1), item(2)], dir, store);
    expect(outcome).toMatchObject({ stored: 0, changed: 2 });
    expect(failedCount(outcome)).toBe(0);
  });

  it('a version that moved under the write is read again — three times at most', async () => {
    const once = vi
      .fn<StoreThumb>()
      .mockRejectedValueOnce(new StaleDocumentError())
      .mockResolvedValue(undefined);
    expect(await applyThumbsToFiles([item(1)], dir, once)).toMatchObject({ stored: 1 });
    expect(once).toHaveBeenCalledTimes(2);

    const always = vi.fn<StoreThumb>().mockRejectedValue(new StaleDocumentError());
    const outcome = await applyThumbsToFiles([item(1)], dir, always);
    expect(always).toHaveBeenCalledTimes(3);
    expect(outcome).toMatchObject({ stored: 0, failed: { store: 1 } });
  });

  it('names the cards that failed to the caller, in memory — not the ones that changed or were stored', async () => {
    const store = vi
      .fn<StoreThumb>()
      .mockRejectedValueOnce(new Error('disk full'))
      .mockRejectedValueOnce(new ConflictError('changed'))
      .mockResolvedValue(undefined);
    const failedCards = new Set<string>();
    const outcome = await applyThumbsToFiles(
      [item(8), item(6), item(3), item(4), item(1), item(2)],
      dir,
      store,
      failedCards,
    );
    expect(outcome).toEqual({
      stored: 2,
      changed: 1,
      failed: { unreadable: 1, invalid: 1, store: 1 },
    });
    expect([...failedCards].sort()).toEqual(['card-3', 'card-6', 'card-8']);
  });

  it('one failure does not stop the next card', async () => {
    const store = vi
      .fn<StoreThumb>()
      .mockRejectedValueOnce(new Error('disk full'))
      .mockResolvedValue(undefined);
    const outcome = await applyThumbsToFiles([item(3), item(4)], dir, store);
    expect(outcome).toEqual({
      stored: 1,
      changed: 0,
      failed: { unreadable: 0, invalid: 0, store: 1 },
    });
    expect(failedCount(outcome)).toBe(1);
  });
});

describe('the wiring', () => {
  const source = code('src/modules/fleet/go-live/fuel-card-thumbs-to-files.ts');
  const claim = source.indexOf('claimGoLiveRun(');

  it('every refusal is checked BEFORE the run is claimed, and the photos are waited for', () => {
    expect(claim).toBeGreaterThan(-1);
    for (const refusal of [
      'thumbsDir === null',
      "!existsSync(join(thumbsDir, 'manifest.json'))",
      'files === null',
      'waitForGoLiveRuns([FUEL_CARD_PHOTOS_GO_LIVE_MARK])',
      'admin === null',
    ]) {
      expect(source.indexOf(refusal), `${refusal} is checked before the mark`).toBeGreaterThan(-1);
      expect(source.indexOf(refusal), `${refusal} is checked before the mark`).toBeLessThan(claim);
    }
  });

  it('a refusal the operator fixes is WRITTEN; a build without the folder only logs', () => {
    for (const reason of ['manifest', 'photos-not-attached', 'no-admin']) {
      expect(source).toMatch(
        new RegExp(
          `recordGoLiveRefusal\\(FUEL_CARD_THUMBS_FILES_GO_LIVE_MARK,\\s*\\{\\s*reason: '${reason}'\\s*,?\\s*\\}\\)`,
        ),
      );
    }
    const absent = source.slice(source.indexOf("!existsSync(join(thumbsDir, 'manifest.json'))"));
    expect(absent.slice(0, absent.indexOf('return;'))).not.toContain('recordGoLiveRefusal');
  });

  it('reads the cards after the claim, live only, and stores through setThumb guarded by onlyFor', () => {
    const reads = [...source.matchAll(/await readPhotoCards\(\)/gu)].map((m) => m.index);
    expect(reads.length).toBeGreaterThan(0);
    for (const at of reads) expect(at).toBeGreaterThan(claim);
    expect(source).toContain('{ isDeleted: false, image: { $ne: null } }');
    expect(source).toContain('fleetFuelCardService.setThumb(ctx, cardId, thumb, onlyFor)');
  });

  it('a run already done returns first — before the folder is looked for, so a boot after the move says nothing', () => {
    const done = source.indexOf(
      "FleetGoLiveRunModel.exists({ key: FUEL_CARD_THUMBS_FILES_GO_LIVE_MARK, status: 'done' })",
    );
    expect(done).toBeGreaterThan(-1);
    expect(done).toBeLessThan(source.indexOf('thumbsDir === null'));
  });

  it('finds the folder where goLiveThumbs does, by its manifest — not by the cars’ data', () => {
    const literal = (path: string): string =>
      /DATA_DIR_CANDIDATES = (\[[^\]]*\])/u.exec(code(path))?.[1] ?? 'none';
    expect(source).toMatch(/THUMBS_DIR_CANDIDATES = (\[[^\]]*\])/u);
    expect(/THUMBS_DIR_CANDIDATES = (\[[^\]]*\])/u.exec(source)?.[1]).toBe(
      literal('src/modules/fleet/fuel-cards/fuel-card-thumbs.ts'),
    );
    expect(source).toContain("existsSync(join(dir, 'manifest.json'))");
    expect(source).not.toMatch(/cars\.json|resolveGoLiveDataDir/u);
  });

  it('«done» only when nothing is left: it reads the cards again, and a card left keeps the run unfinished', () => {
    const apply = source.indexOf('await applyThumbsToFiles(plan.todo');
    const again = source.indexOf('planThumbsToFiles(await readPhotoCards(), files)', apply);
    const unfinished = source.indexOf('if (failed > 0 || left.length > 0) {');
    const finish = source.indexOf('finishGoLiveRun(FUEL_CARD_THUMBS_FILES_GO_LIVE_MARK, counts)');
    expect(apply).toBeGreaterThan(claim);
    expect(again).toBeGreaterThan(apply);
    expect(unfinished).toBeGreaterThan(again);
    expect(finish).toBeGreaterThan(unfinished);
    // The second pass leaves out the cards that failed, so none is counted twice.
    expect(source).toContain('left.filter(({ cardId }) => !failedCards.has(cardId))');
  });

  it('only adds — nothing is deleted, unset or written beside the thumbnail', () => {
    expect(source).not.toMatch(
      /softDelete|deleteOne|deleteMany|\$unset|updateOne|updateMany|findOneAndUpdate/u,
    );
  });

  it('the row and the log carry counts only — no number, file name or id', () => {
    expect(source).toContain('finishGoLiveRun(FUEL_CARD_THUMBS_FILES_GO_LIVE_MARK, counts)');
    expect(source).toContain('recordGoLiveFailure(FUEL_CARD_THUMBS_FILES_GO_LIVE_MARK, counts)');
    const countsLiteral = source.slice(
      source.indexOf('const counts = {'),
      source.indexOf('};', source.indexOf('const counts = {')),
    );
    expect(countsLiteral).not.toMatch(/fileName|number|cardId|fileId|email|todo\b/u);
    const logArgs = [...source.matchAll(/logger\.\w+\(([\s\S]*?)\);/gu)].map((m) => m[1] ?? '');
    expect(logArgs.length).toBeGreaterThan(5);
    for (const args of logArgs) {
      expect(args).not.toMatch(/fileName|number|cardId|fileId|email|err: error/u);
    }
  });

  it('is skipped under test', () => {
    expect(source).toMatch(
      /startFuelCardThumbsToFilesGoLive\s*=\s*\(\):\s*void\s*=>\s*\{\s*\n\s*if \(isTest\) return;/,
    );
  });

  it('the api starts it, after the photos, not awaited', () => {
    const boot = code('src/server.ts');
    const photos = boot.indexOf('startFuelCardPhotosGoLive();');
    const thumbs = boot.indexOf('startFuelCardThumbsToFilesGoLive();');
    expect(photos).toBeGreaterThan(-1);
    expect(thumbs).toBeGreaterThan(photos);
    expect(boot).not.toContain('await startFuelCardThumbsToFilesGoLive');
  });

  it('the worker does not — it may not see the store the app serves from (ADR-020)', () => {
    expect(code('src/worker.ts')).not.toContain('fuel-card-thumbs-to-files');
    expect(code('src/worker.ts')).not.toContain('startFuelCardThumbsToFilesGoLive');
  });
});
