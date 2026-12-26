// The files of a draft, the flow every document that keeps a list shares (design §11.4–§11.5; P5 plan
// §4.3, §12.1), over a host made for this spec: how the draft is judged is the host's, and everything
// after it is here. A link stores nothing before the version and the bound are held, is one write, and
// takes its upload back when that write misses or throws; a removal takes the link and leaves the file;
// a file is read only through the document that lists it; the scan states ask Files once, and not at
// all for a caller who may not read. Each document's own `-files.spec.ts` holds its host. Files mocked:
// no database.
import { ErrorCodes, type CreateFileCategory } from '@ecms/contracts';
import { Types } from 'mongoose';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  AppError,
  ForbiddenError,
  NotFoundError,
  StaleDocumentError,
} from '../../../shared/errors';
import { type AuthContext, type ScopeSelector } from '../../../shared/types';
import { type AdministrationAttachmentSub } from './file-link';

const mocks = vi.hoisted(() => ({
  list: vi.fn(),
  getById: vi.fn(),
  upload: vi.fn(),
  softDelete: vi.fn(),
  readBuffer: vi.fn(),
  ensure: vi.fn(),
}));
vi.mock('../../../platform/files', () => ({
  fileService: {
    list: mocks.list,
    getById: mocks.getById,
    upload: mocks.upload,
    softDelete: mocks.softDelete,
    readEntityOwnedBuffer: mocks.readBuffer,
  },
  fileCategoryService: { ensure: mocks.ensure },
}));

const { DraftAttachments } = await import('./attachments');

interface Paper {
  _id: Types.ObjectId;
  __v: number;
  open: boolean;
  attachments: readonly AdministrationAttachmentSub[];
}

const WRITER = '64a0000000000000000000aa';
const PAPER = '64a0000000000000000000f1';
const CATEGORY_ID = '64a0000000000000000000c0';
const FILE = '64a0000000000000000000e1';
const KEPT = new Types.ObjectId('64a0000000000000000000a1');
const CATEGORY: CreateFileCategory = {
  key: 'spec-papers',
  name: { ar: 'أوراق', en: 'Papers' },
  allowedMimeTypes: ['application/pdf'],
  maxSizeMb: 1,
  retentionDays: null,
};
const CTX: AuthContext = {
  userId: WRITER,
  sessionId: 's',
  branchId: null,
  departmentId: null,
  sectionId: null,
  locale: 'ar',
  permissions: {},
  permissionVersion: 1,
  isPrivileged: false,
};
/** The scope that found the draft, which its link write must be held to. */
const SCOPE = { scope: 'branch', branchId: 'b1' } as unknown as ScopeSelector;

const entry = (
  fileId = FILE,
  attachmentId = new Types.ObjectId(),
): AdministrationAttachmentSub => ({
  attachmentId,
  fileId: new Types.ObjectId(fileId),
  categoryKey: CATEGORY.key,
  label: 'x',
  fileName: 'x.pdf',
  mime: 'application/pdf',
  size: 1,
  addedByUserId: new Types.ObjectId(WRITER),
  addedAt: new Date('2026-12-25T08:00:00.000Z'),
});
const full = Array.from({ length: 20 }, () => entry());
const paper = (over: Partial<Paper> = {}): Paper => ({
  _id: new Types.ObjectId(PAPER),
  __v: 3,
  open: true,
  attachments: [],
  ...over,
});
const ENDED = ErrorCodes.ADMINISTRATION_INVALID_TRANSITION;
const ended = () => new AppError(ENDED, 422, 'the paper is no longer a draft');

const host = {
  name: 'paper',
  category: CATEGORY,
  owner: (id: string) => ({ moduleId: 'spec', entityType: 'paper', entityId: id }),
  loadForWrite: vi.fn(),
  readable: vi.fn(),
  current: vi.fn(),
  ended: (doc: Paper) => (doc.open ? null : ended()),
  ready: vi.fn(),
  push: vi.fn(),
  pull: vi.fn(),
  auditAdded: vi.fn(),
  auditRemoved: vi.fn(),
};
const files = new DraftAttachments<Paper>(host);

const binary = {
  originalName: 'spec.pdf',
  mime: 'application/pdf',
  size: 4,
  buffer: Buffer.from('%PDF'),
};
const codeOf = async (act: Promise<unknown>): Promise<string> => {
  const refusal = await act.then(
    () => new Error('nothing was refused'),
    (error: unknown) => error,
  );
  expect(refusal).toBeInstanceOf(AppError);
  return (refusal as AppError).code;
};

beforeEach(() => {
  vi.resetAllMocks();
  mocks.ensure.mockResolvedValue({ _id: new Types.ObjectId(CATEGORY_ID) });
  mocks.upload.mockResolvedValue({
    _id: new Types.ObjectId(FILE),
    mime: 'application/pdf',
    size: 4,
  });
  mocks.softDelete.mockResolvedValue(undefined);
  host.loadForWrite.mockResolvedValue({ doc: paper(), scope: SCOPE });
  host.ready.mockResolvedValue(undefined);
  host.readable.mockResolvedValue(paper());
});

describe('linking a file', () => {
  const link = (version = 3) => files.add(CTX, PAPER, { label: 'محضر', version }, binary);
  const nothingStored = () => {
    expect(mocks.upload, 'nothing stored').not.toHaveBeenCalled();
    expect(host.push, 'nothing linked').not.toHaveBeenCalled();
  };

  it('answers what the document answers, before anything else', async () => {
    const refusal = new ForbiddenError();
    host.loadForWrite.mockRejectedValue(refusal);
    await expect(link(2)).rejects.toBe(refusal);
    expect(host.loadForWrite).toHaveBeenCalledWith(CTX, PAPER);
    expect(host.ready).not.toHaveBeenCalled();
    nothingStored();
  });

  it('a stale version is 409 before a full list is 422, and neither stores a byte', async () => {
    host.loadForWrite.mockResolvedValue({ doc: paper({ attachments: full }), scope: SCOPE });
    await expect(link(2)).rejects.toBeInstanceOf(StaleDocumentError);
    await expect(link()).rejects.toMatchObject({
      code: ErrorCodes.ADMINISTRATION_ATTACHMENT_LIMIT,
      httpStatus: 422,
      message: 'a paper holds at most 20 files',
      details: [{ field: 'attachments', code: 'limit' }],
    });
    nothingStored();
  });

  it('a list of nineteen takes its twentieth', async () => {
    host.loadForWrite.mockResolvedValue({
      doc: paper({ attachments: full.slice(1) }),
      scope: SCOPE,
    });
    host.push.mockResolvedValue(paper({ __v: 4, attachments: full }));
    await expect(link()).resolves.toMatchObject({ __v: 4 });
  });

  it('a collection that cannot be made ready stores nothing', async () => {
    const failed = new Error('index build failed');
    host.ready.mockRejectedValue(failed);
    await expect(link()).rejects.toBe(failed);
    nothingStored();
  });

  it('stores under the document’s own pair, links at the version within the scope, then audits', async () => {
    const linked = paper({ __v: 4 });
    host.push.mockResolvedValue(linked);
    expect(await link()).toBe(linked);
    expect(mocks.upload).toHaveBeenCalledWith(
      CTX,
      {
        moduleId: 'spec',
        entityType: 'paper',
        entityId: PAPER,
        categoryId: CATEGORY_ID,
        displayName: 'محضر',
        visibility: 'private',
        tags: [],
      },
      binary,
    );
    const [write, written] = host.push.mock.calls[0] as [unknown, AdministrationAttachmentSub];
    expect(write).toEqual({ id: PAPER, version: 3, by: WRITER, scope: SCOPE });
    expect(written).toMatchObject({
      fileId: new Types.ObjectId(FILE),
      categoryKey: 'spec-papers',
      label: 'محضر',
      fileName: 'spec.pdf',
      mime: 'application/pdf',
      size: 4,
      addedByUserId: new Types.ObjectId(WRITER),
    });
    expect(host.auditAdded).toHaveBeenCalledWith(linked, written);
    expect(mocks.softDelete).not.toHaveBeenCalled();
  });

  it('an upload Files refuses is answered from the draft judged again: ended since, or Files’ own word', async () => {
    const refusal = new ForbiddenError();
    mocks.upload.mockRejectedValue(refusal);
    await expect(link(), 'still a draft').rejects.toBe(refusal);
    // A colleague's cancel landed after the first judgement, so the authorizer refused the bytes.
    host.loadForWrite.mockResolvedValueOnce({ doc: paper(), scope: SCOPE });
    host.loadForWrite.mockRejectedValueOnce(ended());
    expect(await codeOf(link())).toBe(ENDED);
    expect(host.push, 'nothing linked').not.toHaveBeenCalled();
    expect(mocks.softDelete, 'nothing to take back').not.toHaveBeenCalled();
  });

  it('a link write that throws takes the upload back, and its own error is the answer', async () => {
    const stepdown = new Error('not primary');
    host.push.mockRejectedValue(stepdown);
    mocks.softDelete.mockRejectedValue(new Error('refused too'));
    await expect(link()).rejects.toBe(stepdown);
    expect(mocks.softDelete).toHaveBeenCalledWith(CTX, FILE);
    expect(host.auditAdded).not.toHaveBeenCalled();
  });

  it.each([
    ['it is gone from the writer’s reach', null, 'NOT_FOUND'],
    // An act that ended the draft raised its version too: what it is comes first.
    ['another act ended the draft', paper({ __v: 4, open: false }), ENDED],
    [
      'an edit moved the version, and the list filled',
      paper({ __v: 4, attachments: full }),
      'STALE_DOCUMENT',
    ],
    ['the list filled', paper({ attachments: full }), 'ADMINISTRATION_ATTACHMENT_LIMIT'],
    ['nothing that can still be seen', paper(), 'STALE_DOCUMENT'],
  ])('a link write that misses takes the upload back and says why: %s', async (_why, now, code) => {
    host.push.mockResolvedValue(null);
    host.current.mockResolvedValue(now);
    expect(await codeOf(link())).toBe(code);
    expect(host.current).toHaveBeenCalledWith(PAPER, SCOPE);
    expect(mocks.softDelete).toHaveBeenCalledWith(CTX, FILE);
    expect(host.auditAdded).not.toHaveBeenCalled();
  });
});

describe('taking a file’s link off', () => {
  const listed = () => paper({ attachments: [entry(FILE, KEPT)] });
  const remove = (version = 3, attachmentId = String(KEPT)) =>
    files.remove(CTX, PAPER, attachmentId, version);

  beforeEach(() => {
    host.loadForWrite.mockResolvedValue({ doc: listed(), scope: SCOPE });
  });

  it('takes the link and leaves the file, under the version, and audits it', async () => {
    const without = paper({ __v: 4 });
    host.pull.mockResolvedValue(without);
    // Ids compare as strings, and the route takes A-F too.
    expect(await remove(3, String(KEPT).toUpperCase())).toBe(without);
    expect(host.pull).toHaveBeenCalledWith(
      { id: PAPER, version: 3, by: WRITER, scope: SCOPE },
      KEPT,
    );
    expect(host.auditRemoved).toHaveBeenCalledWith(without, listed().attachments[0]);
    expect(mocks.softDelete).not.toHaveBeenCalled();
  });

  it('a stale version is 409 before a file it does not list is 404, and neither writes', async () => {
    const stranger = String(new Types.ObjectId());
    await expect(remove(2, stranger)).rejects.toBeInstanceOf(StaleDocumentError);
    await expect(remove(3, stranger)).rejects.toThrow('this paper has no such file');
    expect(host.pull).not.toHaveBeenCalled();
  });

  it.each([
    ['another act ended the draft', paper({ __v: 4, open: false }), ENDED],
    ['an edit moved the version', paper({ __v: 4 }), 'STALE_DOCUMENT'],
    ['the link is gone already', paper(), 'NOT_FOUND'],
  ])('a write that misses says why: %s', async (_why, now, code) => {
    host.pull.mockResolvedValue(null);
    host.current.mockResolvedValue(now);
    expect(await codeOf(remove())).toBe(code);
    expect(host.auditRemoved).not.toHaveBeenCalled();
  });
});

describe('reading a file (design §11.5)', () => {
  it('reads its bytes through the document that lists it', async () => {
    host.readable.mockResolvedValue(paper({ attachments: [entry(FILE, KEPT)] }));
    mocks.readBuffer.mockResolvedValue({
      doc: { mime: 'application/pdf', status: 'active' },
      buffer: Buffer.from('%PDF'),
    });
    expect(await files.read(CTX, PAPER, String(KEPT))).toEqual({
      buffer: Buffer.from('%PDF'),
      mime: 'application/pdf',
      fileName: 'x.pdf',
    });
    expect(mocks.readBuffer).toHaveBeenCalledWith(CTX, FILE);
  });

  it('a document out of reach, and a file it does not list, are 404, and no file is read', async () => {
    host.readable.mockResolvedValueOnce(null);
    await expect(files.read(CTX, PAPER, String(KEPT))).rejects.toThrow('paper not found');
    await expect(files.read(CTX, PAPER, String(KEPT))).rejects.toBeInstanceOf(NotFoundError);
    expect(mocks.readBuffer).not.toHaveBeenCalled();
  });
});

describe('the scan states (design §11.5)', () => {
  const [CLEAN, REPLACED, ARCHIVED, GONE] = ['d1', 'd2', 'd3', 'd4'].map(
    (end) => `64a0000000000000000000${end}`,
  ) as [string, string, string, string];
  const listing = paper({
    attachments: [CLEAN, REPLACED, ARCHIVED, GONE].map((id) => entry(id)),
  });

  it('asks nothing for a document without files', async () => {
    expect((await files.scanStates(CTX, paper())).size).toBe(0);
    expect(host.readable).not.toHaveBeenCalled();
    expect(mocks.list).not.toHaveBeenCalled();
  });

  it('asks Files once, and by id for a link the listing does not cover', async () => {
    mocks.list.mockResolvedValue({
      items: [{ _id: new Types.ObjectId(CLEAN), scanStatus: 'clean' }],
    });
    mocks.getById.mockImplementation(async (id: string) => {
      if (id === REPLACED) return { status: 'active', scanStatus: 'pending' };
      if (id === ARCHIVED) return { status: 'archived', scanStatus: 'clean' };
      throw new NotFoundError();
    });
    expect(Object.fromEntries(await files.scanStates(CTX, listing))).toEqual({
      [CLEAN]: 'clean',
      [REPLACED]: 'pending',
      [ARCHIVED]: null,
      [GONE]: null,
    });
    expect(mocks.list).toHaveBeenCalledTimes(1);
    expect(mocks.list.mock.calls[0]?.[0]).toMatchObject({
      moduleId: 'spec',
      entityType: 'paper',
      entityId: PAPER,
      categoryId: CATEGORY_ID,
    });
  });

  it('is null for every file to a caller who may not read the document, and Files is not asked', async () => {
    host.readable.mockResolvedValue(null);
    const states = await files.scanStates(CTX, listing);
    expect([...states.values()]).toEqual([null, null, null, null]);
    expect(mocks.list).not.toHaveBeenCalled();
    expect(mocks.getById).not.toHaveBeenCalled();
  });
});
