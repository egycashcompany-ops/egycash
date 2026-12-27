// A return's files (P5 plan §4.3, §12.1; design §11.4; ADR-023): what shows why the goods went back. The
// authorizer: a read is the record's own; a write and a delete ask `.create` over the store's branch, and
// what each may touch is a table of the status and of the file, whichever door asks. The host it gives the
// shared flow: the evidence's category, its literal pair, and the draft it is judged and written from. The
// flow itself is `shared/attachments.spec.ts`'s to prove. Files, the service and the repository mocked: no
// database.
import {
  ADMINISTRATION_POSTING_STATUSES,
  type AdministrationPostingStatus,
  type DataScope,
} from '@ecms/contracts';
import { Types } from 'mongoose';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NotFoundError } from '../../../../shared/errors';
import type { AuthContext, ScopeSelector } from '../../../../shared/types';
import type { AdministrationSupplierReturnDoc } from './supplier-return.model';

const mocks = vi.hoisted(() => ({
  findById: vi.fn(),
  push: vi.fn(),
  pull: vi.fn(),
  ready: vi.fn(),
  loadFor: vi.fn(),
  readable: vi.fn(),
  added: vi.fn(),
  removed: vi.fn(),
  upload: vi.fn(),
  softDelete: vi.fn(),
  ensure: vi.fn(),
}));

vi.mock('./supplier-return.repository', () => ({
  administrationSupplierReturnRepository: {
    findById: mocks.findById,
    pushAttachment: mocks.push,
    pullAttachment: mocks.pull,
    ensureCollection: mocks.ready,
  },
}));
vi.mock('./supplier-return.service', () => ({
  administrationSupplierReturnService: { loadFor: mocks.loadFor, readable: mocks.readable },
}));
vi.mock('./supplier-return-audit', () => ({
  auditSupplierReturnAttachmentAdded: mocks.added,
  auditSupplierReturnAttachmentRemoved: mocks.removed,
}));
vi.mock('../../../../platform/files', () => ({
  fileService: { upload: mocks.upload, softDelete: mocks.softDelete },
  fileCategoryService: { ensure: mocks.ensure },
}));

const { administrationSupplierReturnAttachments: files, supplierReturnFileAuthorizer } =
  await import('./supplier-return-files');

const VIEW = 'administrationSupplierReturn.view';
const CREATE = 'administrationSupplierReturn.create';
const KEEPER = '64a0000000000000000000aa';
const BRANCH = '64a000000000000000000001';
const OTHER_BRANCH = '64a000000000000000000002';
const RETURN = '64a0000000000000000000f1';
const CATEGORY = '64a0000000000000000000c0';
const LISTED = '64a0000000000000000000e1';
const STRAY = '64a0000000000000000000e2';
const LINK = new Types.ObjectId('64a0000000000000000000a1');

const ctx = (permissions: Record<string, DataScope>, branchId = BRANCH): AuthContext => ({
  userId: KEEPER,
  sessionId: 's',
  branchId,
  departmentId: null,
  sectionId: null,
  locale: 'ar',
  permissions,
  permissionVersion: 1,
  isPrivileged: false,
});
const keeper = (): AuthContext => ctx({ [VIEW]: 'branch', [CREATE]: 'branch' });

/** What the files read of a return: its place, its status, its version and its list. */
const supplierReturn = (
  status: AdministrationPostingStatus = 'draft',
  version = 3,
): AdministrationSupplierReturnDoc =>
  ({
    _id: new Types.ObjectId(RETURN),
    branchId: new Types.ObjectId(BRANCH),
    status,
    __v: version,
    attachments: [
      { attachmentId: LINK, fileId: new Types.ObjectId(LISTED), label: 'صورة العبوة التالفة' },
    ],
  }) as unknown as AdministrationSupplierReturnDoc;
const SCOPE = { scope: 'branch', branchId: BRANCH } as unknown as ScopeSelector;

beforeEach(() => {
  vi.resetAllMocks();
  mocks.findById.mockResolvedValue(supplierReturn());
  mocks.ensure.mockResolvedValue({ _id: new Types.ObjectId(CATEGORY) });
  mocks.loadFor.mockResolvedValue({ before: supplierReturn(), scope: SCOPE });
  mocks.ready.mockResolvedValue(undefined);
  mocks.softDelete.mockResolvedValue(undefined);
});

describe('the authorizer (P5 plan §4.3)', () => {
  /** Null names no file: an upload's write, or a delete that does not say which file it is about. */
  const ask = (
    who: AuthContext,
    intent: 'read' | 'write' | 'delete',
    fileId: string | null = LISTED,
  ) =>
    supplierReturnFileAuthorizer.authorize({
      ctx: who,
      entityId: RETURN,
      intent,
      ...(fileId === null ? {} : { fileId }),
    });
  /** The statuses in which the act is allowed. */
  const allowedIn = async (intent: 'write' | 'delete', fileId: string | null) => {
    const allowed: string[] = [];
    for (const status of ADMINISTRATION_POSTING_STATUSES) {
      mocks.findById.mockResolvedValue(supplierReturn(status));
      if (await ask(keeper(), intent, fileId)) allowed.push(status);
    }
    return allowed;
  };

  it('answers for this document, and is asked a delete apart from a write', () => {
    expect(supplierReturnFileAuthorizer.entityType).toBe('supplierReturn');
    expect(supplierReturnFileAuthorizer.understandsDelete).toBe(true);
  });

  it('a read is the record’s own, in every status', async () => {
    const reader = ctx({ [VIEW]: 'branch' });
    mocks.readable.mockResolvedValueOnce(supplierReturn('posted')).mockResolvedValueOnce(null);
    expect(await ask(reader, 'read')).toBe(true);
    expect(await ask(reader, 'read')).toBe(false);
    expect(mocks.readable).toHaveBeenCalledWith(RETURN, reader);
    expect(mocks.findById).not.toHaveBeenCalled();
  });

  it('writes a file of a draft alone: its signed copy opens the write with its own route (P5.9)', async () => {
    for (const fileId of [LISTED, STRAY, null]) {
      expect(await allowedIn('write', fileId), String(fileId)).toEqual(['draft']);
    }
  });

  it('deletes a listed file from a draft alone, and what it does not name at any time', async () => {
    expect(await allowedIn('delete', LISTED)).toEqual(['draft']);
    // An upload that a cancel overtook is taken back.
    expect(await allowedIn('delete', STRAY)).toEqual([...ADMINISTRATION_POSTING_STATUSES]);
    // A delete that does not say which file it is about is not known to be a stray's.
    expect(await allowedIn('delete', null)).toEqual(['draft']);
  });

  it('a write and a delete ask `.create`, over the store’s own branch', async () => {
    for (const intent of ['write', 'delete'] as const) {
      mocks.findById.mockClear();
      expect(await ask(ctx({ [VIEW]: 'organization' }), intent), 'the reader’s key').toBe(false);
      expect(await ask(ctx({ [CREATE]: 'department' }), intent), 'a department’s').toBe(false);
      expect(await ask(ctx({ [CREATE]: 'branch' }, OTHER_BRANCH), intent)).toBe(false);
      expect(await ask(ctx({ [CREATE]: 'organization' }, OTHER_BRANCH), intent)).toBe(true);
      const asked = mocks.findById.mock.calls.map(
        (call) => (call[1] as { scope: DataScope }).scope,
      );
      expect(asked).toEqual(['own', 'department', 'branch', 'organization']);
    }
    mocks.findById.mockResolvedValue(null);
    expect(await ask(keeper(), 'write'), 'denied, not thrown').toBe(false);
  });
});

describe('what the return gives the shared flow', () => {
  /** What puts stock right rests on it, whichever document does: kept for ever (OD-77 A). */
  const EVIDENCE = {
    key: 'administration-evidence',
    name: { ar: 'المستندات المؤيدة', en: 'Supporting evidence' },
    allowedMimeTypes: ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'],
    maxSizeMb: 10,
    retentionDays: null,
  };
  const binary = {
    originalName: 'محضر الفحص.pdf',
    mime: 'application/pdf',
    size: 3,
    buffer: Buffer.from('pdf'),
  };
  const link = (version = 3) =>
    files.add(keeper(), RETURN, { label: 'صورة العبوة التالفة', version }, binary);
  const stored = { _id: new Types.ObjectId(STRAY), mime: 'application/pdf', size: 3 };

  it('files the upload as evidence, links it at the version, and audits it', async () => {
    const linked = supplierReturn('draft', 4);
    mocks.upload.mockResolvedValue(stored);
    mocks.push.mockResolvedValue(linked);
    expect(await link()).toBe(linked);
    expect(mocks.loadFor).toHaveBeenCalledWith(
      CREATE,
      { draft: true, posted: false, cancelled: false },
      RETURN,
      {},
      keeper(),
    );
    expect(mocks.ensure).toHaveBeenCalledWith(EVIDENCE);
    expect(mocks.upload.mock.calls[0]?.[1]).toMatchObject({
      moduleId: 'administration',
      entityType: 'supplierReturn',
      entityId: RETURN,
      categoryId: CATEGORY,
      visibility: 'private',
    });
    expect(mocks.push).toHaveBeenCalledWith(
      RETURN,
      3,
      expect.objectContaining({
        categoryKey: 'administration-evidence',
        label: 'صورة العبوة التالفة',
      }),
      KEEPER,
      SCOPE,
    );
    expect(mocks.added).toHaveBeenCalledTimes(1);
  });

  it('a cancel that landed under the upload is told as what it is, and the upload is taken back', async () => {
    mocks.upload.mockResolvedValue(stored);
    mocks.push.mockResolvedValue(null);
    mocks.findById.mockResolvedValue(supplierReturn('cancelled', 4));
    await expect(link()).rejects.toMatchObject({
      code: 'ADMINISTRATION_INVALID_TRANSITION',
      details: [{ field: 'status', code: 'cancelled' }],
    });
    expect(mocks.softDelete).toHaveBeenCalledWith(keeper(), STRAY);
    expect(mocks.findById).toHaveBeenCalledWith(RETURN, SCOPE);
  });

  it('takes a link off under the version, and a file it does not name is none of its own', async () => {
    const without = supplierReturn('draft', 4);
    mocks.pull.mockResolvedValue(without);
    expect(await files.remove(keeper(), RETURN, String(LINK), 3)).toBe(without);
    expect(mocks.pull).toHaveBeenCalledWith(RETURN, 3, LINK, KEEPER, SCOPE);
    expect(mocks.removed).toHaveBeenCalledTimes(1);
    await expect(files.remove(keeper(), RETURN, String(new Types.ObjectId()), 3)).rejects.toThrow(
      'this supplier return has no such file',
    );
  });

  it('reads a file through the record alone', async () => {
    mocks.readable.mockResolvedValue(null);
    await expect(files.read(keeper(), RETURN, String(LINK))).rejects.toBeInstanceOf(NotFoundError);
  });
});
