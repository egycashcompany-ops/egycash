// The worker's build, end to end over a stand-in file store (SEC-2026-000012: 58 people, and
// «File exceeds the 100 MB limit of category hr-evaluation-batches»).
//
// The store REFUSES what the real ones refuse: anything over 50 MB, which is the virus scanner's
// limit and lower than the category's. The PDF stand-in answers with what Chromium was measured to
// write: the bytes of every photo, plus a little.
import { randomBytes } from 'node:crypto';
import JSZip from 'jszip';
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
  refuse: (_name: string): boolean => false,
  growth: 1,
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
vi.mock('../applicants/national-id-card.files', () => ({ resolveNationalIdCardCategoryId: async () => 'cards' }));
vi.mock('../applicants', () => ({ applicantService: { currentPositions: async () => new Map() } }));
vi.mock('../../contracts/branding', () => ({
  contractBrandingService: {
    resolveRenderBranding: async () => ({ logoDataUri: null, headerText: 'EgyCash', primaryColor: '#111111' }),
  },
}));
vi.mock('../../../../platform/kernel/event-bus', () => ({
  emit: async (name: string, payload: Record<string, unknown>) => void h.events.push({ name, payload }),
}));
vi.mock('../../../../platform/pdf', () => ({
  pdfDriverEnabled: () => true,
  renderPdfFromHtml: async (html: string) => {
    h.html.push(html);
    const photos = [...html.matchAll(/;base64,([^"]*)"/g)].reduce((sum, m) => sum + (m[1] ?? '').length * 0.75, 0);
    return Buffer.alloc(Math.round(photos * h.growth) + 200_000, 'x');
  },
}));
vi.mock('../../../../platform/files', () => ({
  fileCategoryService: {},
  fileService: {
    list: async (query: { entityId: string; tag?: string; categoryId?: string; page: number; pageSize: number }) => {
      const all = (h.files.get(query.entityId) ?? []) as Stored[];
      const match = all.filter((f) => query.tag === undefined || f.tags.includes(query.tag));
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
    upload: async (_ctx: unknown, _fields: unknown, file: { originalName: string; mime: string; buffer: Buffer }) => {
      if (file.buffer.length > 50 * 1024 * 1024) throw new Error(`File exceeds the limit: ${file.originalName}`);
      if (h.refuse(file.originalName)) throw new Error('the store is down');
      h.uploads.push({ name: file.originalName, mime: file.mime, buffer: file.buffer });
      return { _id: file.originalName };
    },
  },
}));

const { buildEvaluationBatchPackage } = await import('./evaluation-batch-package');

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

const named = (extension: string): typeof h.uploads => h.uploads.filter((u) => u.name.endsWith(extension));
const entriesOf = async (zips: typeof h.uploads): Promise<string[]> => {
  const out: string[] = [];
  for (const zip of zips) {
    const { files } = await JSZip.loadAsync(zip.buffer);
    out.push(...Object.values(files).filter((f) => !f.dir).map((f) => f.name));
  }
  return out;
};

beforeEach(() => {
  h.files.clear();
  h.byId.clear();
  h.uploads.length = 0;
  h.events.length = 0;
  h.html.length = 0;
  h.saved = {};
  h.refuse = () => false;
  h.growth = 1;
});

describe('a batch too big for one file', () => {
  it('builds for 58 people with full-size photos: every part under the limit, every file in one', async () => {
    const photo = randomBytes(1.4 * MB); // random bytes compress as little as a JPEG does
    for (const { applicantId } of issue(58)) {
      put(String(applicantId), { originalName: 'front.jpg', tags: ['national-id-front'], buffer: photo });
      put(String(applicantId), { originalName: 'back.jpg', tags: ['national-id-back'], buffer: photo });
    }
    await buildEvaluationBatchPackage('batch');

    expect(h.saved['package.status']).toBe('ready');
    expect(h.saved['package.error']).toBeNull();
    for (const file of h.uploads) expect(file.buffer.length, file.name).toBeLessThanOrEqual(45 * MB);

    expect(named('.pdf').map((f) => f.name)).toEqual(['SEC-2026-000012-list-part-1.pdf', 'SEC-2026-000012-list-part-2.pdf']);
    expect(h.saved['package.listPdfFileIds']).toEqual(named('.pdf').map((f) => f.name));
    expect(h.saved['package.listPdfFileId']).toBe('SEC-2026-000012-list-part-1.pdf');
    // Nobody is missing from the printed cards, and nobody is printed twice.
    const printed = h.html.slice(0, 2).join('\n');
    for (let n = 1; n <= 58; n += 1) expect(printed.split(`— APP-${n}</div>`), `APP-${n}`).toHaveLength(2);

    const zips = named('.zip');
    expect(zips.length).toBeGreaterThan(1);
    expect(h.saved['package.archiveFileIds']).toEqual(zips.map((f) => f.name));
    const entries = await entriesOf(zips);
    expect(entries.filter((name) => name.startsWith('attachments/'))).toHaveLength(116);
    expect(new Set(entries).size).toBe(entries.length);
    expect(h.saved['package.attachmentCount']).toBe(116);
    expect(h.saved['package.omittedFiles']).toEqual([]);
  });

  it('halves a part that printed bigger than its photos, as a WebP or a PNG does', async () => {
    h.growth = 4;
    const photo = randomBytes(3 * MB);
    for (const { applicantId } of issue(8)) put(String(applicantId), { tags: ['national-id-front'], buffer: photo });
    await buildEvaluationBatchPackage('batch');
    expect(h.saved['package.status']).toBe('ready');
    expect(named('.pdf').length).toBeGreaterThan(1);
    for (const file of named('.pdf')) expect(file.buffer.length).toBeLessThanOrEqual(45 * MB);
  });
});

describe('an ordinary batch', () => {
  it('is still one PDF and one ZIP under the names they always had, and the ZIP holds each photo once', async () => {
    const [one, two] = issue(2);
    const photo = randomBytes(200_000);
    put(String(one?.applicantId), { originalName: 'front.jpg', tags: ['national-id-front'], buffer: photo });
    put(String(two?.applicantId), { originalName: 'front.jpg', tags: ['national-id-front'], buffer: photo });
    await buildEvaluationBatchPackage('batch');
    expect(h.uploads.map((u) => u.name)).toEqual(['SEC-2026-000012-list.pdf', 'SEC-2026-000012.zip']);
    // The printed list carries the photos; the ZIP's copy is the table, with the photos beside it.
    const [printed = '', table = ''] = h.html;
    expect(printed.match(/<img class="card"/g)).toHaveLength(2);
    expect(table).not.toContain('class="card"');
    expect(table).toContain('شخص تجريبي 2');
    expect((await entriesOf(named('.zip'))).sort()).toEqual([
      'attachments/APP-1/front.jpg',
      'attachments/APP-2/front.jpg',
      'list.pdf',
      'manifest.csv',
    ]);
  });

  it('puts both of two files that share a name in the ZIP', async () => {
    const [one] = issue(1);
    put(String(one?.applicantId), { originalName: 'image.jpg', buffer: Buffer.from('first') });
    put(String(one?.applicantId), { originalName: 'image.jpg', buffer: Buffer.from('second') });
    await buildEvaluationBatchPackage('batch');
    expect(await entriesOf(named('.zip'))).toEqual(
      expect.arrayContaining(['attachments/APP-1/image.jpg', 'attachments/APP-1/image (2).jpg']),
    );
  });

  it('takes every file of somebody with more than one page of them', async () => {
    const [one] = issue(1);
    for (let n = 0; n < 53; n += 1) put(String(one?.applicantId), { originalName: `${n}.pdf`, mime: 'application/pdf', buffer: Buffer.from('x') });
    await buildEvaluationBatchPackage('batch');
    expect(h.saved['package.attachmentCount']).toBe(53);
  });

  it('prints a person added by hand, and puts their card in the ZIP under their row', async () => {
    const card = put('manual', { originalName: 'card.jpg', buffer: randomBytes(1000) });
    issue(1, [{ _id: new Types.ObjectId(), name: 'مضاف يدويًا', position: null, nationalId: '29001011200001', address: 'عنوان', motherName: 'اسم', cardFileId: card._id }]);
    await buildEvaluationBatchPackage('batch');
    expect(h.html[0]).toContain('<div class="card-name">مضاف يدويًا</div>');
    expect(h.html[0]?.match(/<img class="card"/g)).toHaveLength(1);
    expect(await entriesOf(named('.zip'))).toContain('attachments/added-2/card.jpg');
  });
});

describe('nothing is left out in silence', () => {
  it('builds without a photo that cannot be read, and names it', async () => {
    const [one, two] = issue(2);
    put(String(one?.applicantId), { originalName: 'damaged.jpg', tags: ['national-id-front'], buffer: Buffer.alloc(0), size: 900 });
    put(String(two?.applicantId), { originalName: 'front.jpg', tags: ['national-id-front'], buffer: randomBytes(1000) });
    await buildEvaluationBatchPackage('batch');
    expect(h.saved['package.status']).toBe('ready');
    expect(h.html[0]).toContain('لا توجد صورة بطاقة مرفقة');
    expect(h.saved['package.omittedFiles']).toEqual([{ owner: 'APP-1', fileName: 'damaged.jpg', reason: 'unreadable' }]);
    expect(h.saved['package.attachmentCount']).toBe(1);
  });

  it('builds without a file bigger than a whole part, and names it', async () => {
    const [one] = issue(1);
    put(String(one?.applicantId), { originalName: 'scan.pdf', mime: 'application/pdf', buffer: Buffer.from('x'), size: 60 * MB });
    put(String(one?.applicantId), { originalName: 'cv.pdf', mime: 'application/pdf', buffer: Buffer.from('cv') });
    await buildEvaluationBatchPackage('batch');
    expect(h.saved['package.status']).toBe('ready');
    expect(h.saved['package.omittedFiles']).toEqual([{ owner: 'APP-1', fileName: 'scan.pdf', reason: 'tooLarge' }]);
    expect(await entriesOf(named('.zip'))).toContain('attachments/APP-1/cv.pdf');
  });
});

describe('when the ZIP fails', () => {
  it('keeps the list: saved, on the batch, and said so', async () => {
    issue(1);
    h.refuse = (name) => name.endsWith('.zip');
    await buildEvaluationBatchPackage('batch');
    expect(h.saved).toMatchObject({
      'package.status': 'failed',
      'package.archiveFailed': true,
      'package.listPdfFileId': 'SEC-2026-000012-list.pdf',
      'package.listPdfFileIds': ['SEC-2026-000012-list.pdf'],
      // An older ZIP is not left beside the new list.
      'package.archiveFileId': null,
      'package.archiveFileIds': [],
      'package.error': 'the store is down',
    });
    expect(h.events.map((e) => e.name)).toEqual(['hr.evaluationBatch.packageFailed']);
  });

  it('does not claim a list when it was the list that failed', async () => {
    issue(1);
    h.refuse = (name) => name.endsWith('.pdf');
    await buildEvaluationBatchPackage('batch');
    expect(h.saved).toMatchObject({ 'package.status': 'failed', 'package.archiveFailed': false });
    expect(h.saved).not.toHaveProperty('package.listPdfFileId');
    expect(h.saved).not.toHaveProperty('package.archiveFileId');
  });
});
