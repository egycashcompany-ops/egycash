// The worker's build — and «معاينة الكشف», which renders through the same builders — end to end
// over a stand-in file store (SEC-2026-000012: 58 people, and
// «File exceeds the 100 MB limit of category hr-evaluation-batches»).
//
// The store REFUSES what the real one refuses: anything over the limit of the category. The PDF
// stand-in answers with what Chromium was measured to write: the bytes of every photo, plus a little.
import { randomBytes } from 'node:crypto';
import { Types } from 'mongoose';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as BatchFiles from './evaluation-batch.files';

const MB = 1024 * 1024;

interface Stored {
  _id: string;
  originalName: string;
  mime: string;
  size: number;
  buffer: Buffer;
  tags: string[];
}

const h = vi.hoisted(() => ({
  doc: null as unknown,
  files: new Map<string, unknown[]>(),
  byId: new Map<string, unknown>(),
  uploads: [] as { name: string; mime: string; buffer: Buffer }[],
  saved: {} as Record<string, unknown>,
  events: [] as { name: string; payload: Record<string, unknown> }[],
  html: [] as string[],
  photos: [] as Map<string, { mime: string; body: Buffer }>[],
  refuse: (_name: string): boolean => false,
}));

vi.mock('./evaluation-batch.repository', () => ({
  evaluationBatchRepository: {
    findByIdSystem: async () => h.doc,
    systemSet: async (_id: string, set: Record<string, unknown>) => Object.assign(h.saved, set),
  },
}));
vi.mock('./evaluation-batch.files', async (original) => ({
  ...(await original<typeof BatchFiles>()),
  resolveEvaluationBatchCategoryId: async () => 'batches',
}));
vi.mock('../applicants/national-id-card.files', () => ({
  resolveNationalIdCardCategoryId: async () => 'cards',
}));
vi.mock('../applicants', () => ({ applicantService: { currentPositions: async () => new Map() } }));
vi.mock('../../contracts/branding', () => ({
  contractBrandingService: {
    resolveRenderBranding: async () => ({
      logoDataUri: null,
      headerText: 'EgyCash',
      primaryColor: '#111111',
    }),
  },
}));
vi.mock('../../../../platform/kernel/event-bus', () => ({
  emit: async (name: string, payload: Record<string, unknown>) =>
    void h.events.push({ name, payload }),
}));
vi.mock('../../../../platform/pdf', () => ({
  PDF_ASSET_ORIGIN: 'https://pdf-asset.invalid',
  pdfDriverEnabled: () => true,
  renderPdfFromHtml: async (
    html: string,
    assets = new Map<string, { mime: string; body: Buffer }>(),
  ) => {
    h.html.push(html);
    h.photos.push(new Map(assets));
    return Buffer.alloc(
      [...assets.values()].reduce((sum, photo) => sum + photo.body.length, 200_000),
      'x',
    );
  },
}));
vi.mock('../../../../platform/files', () => ({
  fileCategoryService: {},
  fileService: {
    list: async (query: {
      entityId: string;
      tag?: string;
      sortDir: string;
      page: number;
      pageSize: number;
    }) => {
      const all = (h.files.get(query.entityId) ?? []) as Stored[];
      const match = all.filter((f) => query.tag === undefined || f.tags.includes(query.tag));
      if (query.sortDir === 'desc') match.reverse(); // filed in order, so the last is the newest
      const from = (query.page - 1) * query.pageSize;
      return {
        items: match.slice(from, from + query.pageSize),
        meta: { totalPages: Math.ceil(match.length / query.pageSize) },
      };
    },
    getById: async (id: string) => h.byId.get(id) ?? Promise.reject(new Error('not found')),
    readBuffer: async (_ctx: unknown, id: string) => {
      const file = h.byId.get(id) as Stored | undefined;
      if (file === undefined || file.buffer.length === 0) throw new Error('cannot be read');
      return { doc: file, buffer: file.buffer };
    },
    upload: async (
      _ctx: unknown,
      _fields: unknown,
      file: { originalName: string; mime: string; buffer: Buffer },
    ) => {
      if (file.buffer.length > 500 * 1024 * 1024)
        throw new Error(`File exceeds the limit: ${file.originalName}`);
      if (h.refuse(file.originalName)) throw new Error('the store is down');
      h.uploads.push({ name: file.originalName, mime: file.mime, buffer: file.buffer });
      return { _id: file.originalName };
    },
  },
}));

const { buildEvaluationBatchPackage, renderEvaluationBatchPreview } = await import(
  './evaluation-batch-package'
);

const put = (owner: string, over: Partial<Stored> & { buffer: Buffer }): Stored => {
  const file: Stored = {
    _id: new Types.ObjectId().toHexString(),
    originalName: 'photo.jpg',
    mime: 'image/jpeg',
    size: over.buffer.length,
    tags: [],
    ...over,
  };
  h.byId.set(file._id, file);
  h.files.set(owner, [...((h.files.get(owner) ?? []) as Stored[]), file]);
  return file;
};

const person = (n: number): { applicantId: Types.ObjectId } & Record<string, unknown> => ({
  applicantId: new Types.ObjectId(),
  applicantCode: `APP-${n}`,
  applicantName: `شخص تجريبي ${n}`,
  nationalId: '29001011200001',
  motherName: 'اسم تجريبي',
  address: 'عنوان تجريبي',
  placementSnapshotLabel: { position: null, branch: null, department: null },
  result: 'pending',
});

const issue = (count: number, manualEntries: unknown[] = []): { applicantId: Types.ObjectId }[] => {
  const items = Array.from({ length: count }, (_, i) => person(i + 1));
  h.doc = {
    _id: new Types.ObjectId(),
    code: 'SEC-2026-000012',
    phaseKey: 'securityCheck',
    phaseName: { ar: 'الفحص الأمني', en: 'Security Check' },
    status: 'issued',
    items,
    manualEntries,
    issuedBy: new Types.ObjectId(),
    issuedAt: new Date('2026-12-14T00:00:00.000Z'),
    createdAt: new Date('2026-12-14T00:00:00.000Z'),
  };
  return items;
};

const named = (extension: string): typeof h.uploads =>
  h.uploads.filter((u) => u.name.endsWith(extension));

beforeEach(() => {
  h.files.clear();
  h.byId.clear();
  h.uploads.length = 0;
  h.events.length = 0;
  h.html.length = 0;
  h.saved = {};
  h.refuse = () => false;
  h.photos.length = 0;
});

/** The two renders of a security check: the names list first, then the cards sheet. */
const renders = (): {
  list: string;
  sheet: string;
  photos: Map<string, { mime: string; body: Buffer }>;
} => ({
  list: h.html[0] ?? '',
  sheet: h.html[1] ?? '',
  photos: h.photos[1] ?? new Map(),
});

describe('a large batch', () => {
  it('is ONE list and ONE cards PDF for 58 people with full-size photos, and everybody is in them', async () => {
    const photo = randomBytes(1.4 * MB);
    for (const { applicantId } of issue(58)) {
      put(String(applicantId), { originalName: 'front.jpg', tags: ['national-id-front'], buffer: photo });
      put(String(applicantId), { originalName: 'back.jpg', tags: ['national-id-back'], buffer: photo });
    }
    await buildEvaluationBatchPackage('batch');

    expect(h.saved).toMatchObject({
      'package.status': 'ready',
      'package.error': null,
      'package.listPdfFileId': 'SEC-2026-000012-list.pdf',
      'package.cardsPdfFileId': 'SEC-2026-000012-cards.pdf',
    });
    expect(h.uploads.map((u) => u.name)).toEqual([
      'SEC-2026-000012-list.pdf',
      'SEC-2026-000012-cards.pdf',
    ]);

    // The list is the names; every front is on the sheet, ten to a page, handed over beside the
    // HTML, untouched and not inside it.
    const { list, sheet, photos } = renders();
    for (let n = 1; n <= 58; n += 1) expect(list, `APP-${n}`).toContain(`شخص تجريبي ${n}<`);
    expect(list).not.toContain('class="card"');
    expect(h.photos[0]?.size).toBe(0);
    expect(sheet.split('<section class="sheet">')).toHaveLength(1 + 6); // 58 cards: 6 pages
    const asked = [...sheet.matchAll(/<img class="card" src="([^"]+)"/g)].map((m) => m[1]);
    expect(asked).toEqual([...photos.keys()]);
    expect(new Set(asked).size).toBe(58);
    for (const { body } of photos.values()) expect(body.equals(photo)).toBe(true);
    expect(sheet).not.toContain(';base64,');
  });
});

// Owner, 2026-12-17: «remove the zip file i dont need it».
describe('there is no ZIP', () => {
  it('builds the list and the cards and nothing else, and clears a ZIP an older build left', async () => {
    const [one] = issue(1);
    put(String(one?.applicantId), { originalName: 'front.jpg', tags: ['national-id-front'], buffer: randomBytes(1000) });
    put(String(one?.applicantId), { originalName: 'cv.pdf', mime: 'application/pdf', buffer: Buffer.from('cv') });
    await buildEvaluationBatchPackage('batch');
    expect(h.uploads.some((u) => u.name.endsWith('.zip'))).toBe(false);
    expect(h.html).toHaveLength(2);
    expect(h.saved).toMatchObject({
      'package.status': 'ready',
      'package.archiveFileId': null,
      'package.archiveFileIds': [],
      'package.attachmentCount': 0,
      'package.omittedFiles': [],
    });
    expect(h.events.map((e) => e.name)).toEqual(['hr.evaluationBatch.packageReady']);
  });
});

describe('an ordinary batch', () => {
  it('prints the newest front on file, the one the applicant folder edits and replaces', async () => {
    const [one, untagged] = issue(2);
    put(String(one?.applicantId), { tags: ['national-id-front'], buffer: Buffer.from('the old photo') });
    put(String(one?.applicantId), { tags: ['national-id-front'], buffer: Buffer.from('the new photo') });
    // Filed before the sides were told apart: the front is the first of them, as it always was.
    put(String(untagged?.applicantId), { buffer: Buffer.from('front') });
    put(String(untagged?.applicantId), { buffer: Buffer.from('back') });
    await buildEvaluationBatchPackage('batch');
    expect([...renders().photos.values()].map((photo) => photo.body.toString())).toEqual([
      'the new photo',
      'front',
    ]);
  });

  it('makes no cards PDF when nobody has a card on file', async () => {
    const [one] = issue(1);
    put(String(one?.applicantId), { originalName: 'cv.pdf', mime: 'application/pdf', buffer: Buffer.from('cv') });
    await buildEvaluationBatchPackage('batch');
    expect(h.uploads.map((u) => u.name)).toEqual(['SEC-2026-000012-list.pdf']);
    expect(h.saved).toMatchObject({ 'package.status': 'ready', 'package.cardsPdfFileId': null });
  });

  it('makes no cards PDF for a phase other than the security check', async () => {
    const [one] = issue(1);
    (h.doc as { phaseKey: string }).phaseKey = 'drivingTest';
    put(String(one?.applicantId), { tags: ['national-id-front'], buffer: randomBytes(1000) });
    await buildEvaluationBatchPackage('batch');
    expect(named('-cards.pdf')).toHaveLength(0);
    expect(h.saved['package.cardsPdfFileId']).toBeNull();
  });

  it('prints a person added by hand, with their card on the sheet', async () => {
    const card = put('manual', { originalName: 'card.jpg', buffer: randomBytes(1000) });
    issue(1, [
      {
        _id: new Types.ObjectId(),
        name: 'مضاف يدويًا',
        position: null,
        nationalId: '29001011200001',
        address: 'عنوان',
        motherName: 'اسم',
        cardFileId: card._id,
      },
    ]);
    await buildEvaluationBatchPackage('batch');
    expect(renders().list).toContain('مضاف يدويًا');
    expect(renders().sheet.match(/<img class="card"/g)).toHaveLength(1);
  });

  // Owner, 2026-12-17: «he can put the data or not and this data will be missed on the pdf».
  it('prints a person added by hand with only a name: the other cells are empty, not refused', async () => {
    issue(0, [
      { _id: new Types.ObjectId(), name: 'اسم فقط', position: null, nationalId: '', address: '', motherName: '', cardFileId: null },
    ]);
    await buildEvaluationBatchPackage('batch');
    expect(h.saved['package.status']).toBe('ready');
    const row = /<tr>\s*<td class="num">1<\/td>([\s\S]*?)<\/tr>/.exec(renders().list)?.[1] ?? '';
    expect(row).toContain('<td>اسم فقط</td>');
    expect(row.match(/<td( dir="ltr")?><\/td>/g)).toHaveLength(4);
  });
});

describe('a photo that cannot be read', () => {
  it('builds without it: the sheet carries the cards that could be read', async () => {
    const [one, two] = issue(2);
    put(String(one?.applicantId), { originalName: 'damaged.jpg', tags: ['national-id-front'], buffer: Buffer.alloc(0), size: 900 });
    put(String(two?.applicantId), { originalName: 'front.jpg', tags: ['national-id-front'], buffer: randomBytes(1000) });
    await buildEvaluationBatchPackage('batch');
    expect(h.saved['package.status']).toBe('ready');
    expect(renders().sheet.match(/<img class="card"/g)).toHaveLength(1);
  });
});

describe('when the build fails', () => {
  it('does not claim a list when it was the list that failed', async () => {
    issue(1);
    h.refuse = (name) => name.endsWith('.pdf');
    await buildEvaluationBatchPackage('batch');
    expect(h.saved).toMatchObject({ 'package.status': 'failed', 'package.error': 'the store is down' });
    expect(h.saved).not.toHaveProperty('package.listPdfFileId');
    expect(h.events.map((e) => e.name)).toEqual(['hr.evaluationBatch.packageFailed']);
  });
});

// «معاينة الكشف» — the same documents, rendered now, saved nowhere.
describe('the preview', () => {
  it('renders the list and the cards with the builders the issued PDFs use, and stores nothing', async () => {
    const [one] = issue(1);
    (h.doc as { status: string }).status = 'draft';
    const photo = randomBytes(1000);
    put(String(one?.applicantId), { originalName: 'front.jpg', tags: ['national-id-front'], buffer: photo });
    const doc = h.doc as Parameters<typeof renderEvaluationBatchPreview>[0];

    expect(await renderEvaluationBatchPreview(doc, 'list', 'user')).toBeInstanceOf(Buffer);
    expect(await renderEvaluationBatchPreview(doc, 'cards', 'user')).toBeInstanceOf(Buffer);
    expect(h.html[0]).toContain('شخص تجريبي 1<');
    expect(h.html[1]?.match(/<img class="card"/g)).toHaveLength(1);
    expect([...(h.photos[1]?.values() ?? [])][0]?.body.equals(photo)).toBe(true);
    expect(h.uploads).toEqual([]);
    expect(h.saved).toEqual({});
    expect(h.events).toEqual([]);
  });

  it('has no cards to show when nobody has a card on file', async () => {
    issue(1);
    const doc = h.doc as Parameters<typeof renderEvaluationBatchPreview>[0];
    expect(await renderEvaluationBatchPreview(doc, 'cards', 'user')).toBeNull();
  });
});
