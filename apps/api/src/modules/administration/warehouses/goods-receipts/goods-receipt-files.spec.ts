// A receipt's files (P5 plan §4.3, §12.1; design §11.4; ADR-023; OD-76 A): what came with the goods. The
// authorizer: a read is the record's own; a write and a delete ask `.create` over the store's branch, and
// what each may touch is a table of the status and of the file, whichever door asks. The host it gives the
// shared flow: a category of its own, its literal pair, and the draft it is judged and written from. The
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
import type { AdministrationGoodsReceiptDoc } from './goods-receipt.model';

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

vi.mock('./goods-receipt.repository', () => ({
  administrationGoodsReceiptRepository: {
    findById: mocks.findById,
    pushAttachment: mocks.push,
    pullAttachment: mocks.pull,
    ensureCollection: mocks.ready,
  },
}));
vi.mock('./goods-receipt.service', () => ({
  administrationGoodsReceiptService: { loadFor: mocks.loadFor, readable: mocks.readable },
}));
vi.mock('./goods-receipt-audit', () => ({
  auditGoodsReceiptAttachmentAdded: mocks.added,
  auditGoodsReceiptAttachmentRemoved: mocks.removed,
}));
vi.mock('../../../../platform/files', () => ({
  fileService: { upload: mocks.upload, softDelete: mocks.softDelete },
  fileCategoryService: { ensure: mocks.ensure },
}));

const { administrationGoodsReceiptAttachments: files, goodsReceiptFileAuthorizer } =
  await import('./goods-receipt-files');
const { ensureDeliveryDocumentsCategory } = await import('./goods-receipt-delivery-documents');

const VIEW = 'administrationGoodsReceipt.view';
const CREATE = 'administrationGoodsReceipt.create';
const KEEPER = '64a0000000000000000000aa';
const BRANCH = '64a000000000000000000001';
const OTHER_BRANCH = '64a000000000000000000002';
const RECEIPT = '64a0000000000000000000f1';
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

/** What the files read of a receipt: its place, its status, its version and its list. */
const receipt = (
  status: AdministrationPostingStatus = 'draft',
  version = 3,
): AdministrationGoodsReceiptDoc =>
  ({
    _id: new Types.ObjectId(RECEIPT),
    branchId: new Types.ObjectId(BRANCH),
    status,
    __v: version,
    attachments: [{ attachmentId: LINK, fileId: new Types.ObjectId(LISTED), label: 'إذن التسليم' }],
  }) as unknown as AdministrationGoodsReceiptDoc;
const SCOPE = { scope: 'branch', branchId: BRANCH } as unknown as ScopeSelector;

beforeEach(() => {
  vi.resetAllMocks();
  mocks.findById.mockResolvedValue(receipt());
  mocks.ensure.mockResolvedValue({ _id: new Types.ObjectId(CATEGORY) });
  mocks.loadFor.mockResolvedValue({ before: receipt(), scope: SCOPE });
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
    goodsReceiptFileAuthorizer.authorize({
      ctx: who,
      entityId: RECEIPT,
      intent,
      ...(fileId === null ? {} : { fileId }),
    });
  /** The statuses in which the act is allowed. */
  const allowedIn = async (intent: 'write' | 'delete', fileId: string | null) => {
    const allowed: string[] = [];
    for (const status of ADMINISTRATION_POSTING_STATUSES) {
      mocks.findById.mockResolvedValue(receipt(status));
      if (await ask(keeper(), intent, fileId)) allowed.push(status);
    }
    return allowed;
  };

  it('answers for this document, and is asked a delete apart from a write', () => {
    expect(goodsReceiptFileAuthorizer.entityType).toBe('goodsReceipt');
    expect(goodsReceiptFileAuthorizer.understandsDelete).toBe(true);
  });

  it('a read is the record’s own, in every status', async () => {
    const reader = ctx({ [VIEW]: 'branch' });
    mocks.readable.mockResolvedValueOnce(receipt('posted')).mockResolvedValueOnce(null);
    expect(await ask(reader, 'read')).toBe(true);
    expect(await ask(reader, 'read')).toBe(false);
    expect(mocks.readable).toHaveBeenCalledWith(RECEIPT, reader);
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

describe('what the receipt gives the shared flow', () => {
  /** A category of its own, kept for ever (OD-77 A). */
  const PAPERS = {
    key: 'administration-delivery-documents',
    name: { ar: 'مستندات التوريد', en: 'Delivery documents' },
    allowedMimeTypes: ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'],
    maxSizeMb: 10,
    retentionDays: null,
  };
  const binary = {
    originalName: 'إذن التسليم.pdf',
    mime: 'application/pdf',
    size: 3,
    buffer: Buffer.from('pdf'),
  };
  const link = (version = 3) =>
    files.add(keeper(), RECEIPT, { label: 'إذن التسليم', version }, binary);
  const stored = { _id: new Types.ObjectId(STRAY), mime: 'application/pdf', size: 3 };

  it('files the upload as what came with the delivery, links it at the version, and audits it', async () => {
    const linked = receipt('draft', 4);
    mocks.upload.mockResolvedValue(stored);
    mocks.push.mockResolvedValue(linked);
    expect(await link()).toBe(linked);
    expect(mocks.loadFor).toHaveBeenCalledWith(
      CREATE,
      { draft: true, posted: false, cancelled: false },
      RECEIPT,
      {},
      keeper(),
    );
    expect(mocks.ensure).toHaveBeenCalledWith(PAPERS);
    expect(mocks.upload.mock.calls[0]?.[1]).toMatchObject({
      moduleId: 'administration',
      entityType: 'goodsReceipt',
      entityId: RECEIPT,
      categoryId: CATEGORY,
      visibility: 'private',
    });
    expect(mocks.push).toHaveBeenCalledWith(
      RECEIPT,
      3,
      expect.objectContaining({
        categoryKey: 'administration-delivery-documents',
        label: 'إذن التسليم',
      }),
      KEEPER,
      SCOPE,
    );
    expect(mocks.added).toHaveBeenCalledTimes(1);
  });

  it('has that category from the boot on, before any upload asks for it', async () => {
    expect(await ensureDeliveryDocumentsCategory()).toBe(CATEGORY);
    expect(mocks.ensure.mock.calls).toEqual([[PAPERS]]);
  });

  it('a cancel that landed under the upload is told as what it is, and the upload is taken back', async () => {
    mocks.upload.mockResolvedValue(stored);
    mocks.push.mockResolvedValue(null);
    mocks.findById.mockResolvedValue(receipt('cancelled', 4));
    await expect(link()).rejects.toMatchObject({
      code: 'ADMINISTRATION_INVALID_TRANSITION',
      details: [{ field: 'status', code: 'cancelled' }],
    });
    expect(mocks.softDelete).toHaveBeenCalledWith(keeper(), STRAY);
    expect(mocks.findById).toHaveBeenCalledWith(RECEIPT, SCOPE);
  });

  it('takes a link off under the version, and a file it does not name is none of its own', async () => {
    const without = receipt('draft', 4);
    mocks.pull.mockResolvedValue(without);
    expect(await files.remove(keeper(), RECEIPT, String(LINK), 3)).toBe(without);
    expect(mocks.pull).toHaveBeenCalledWith(RECEIPT, 3, LINK, KEEPER, SCOPE);
    expect(mocks.removed).toHaveBeenCalledTimes(1);
    await expect(files.remove(keeper(), RECEIPT, String(new Types.ObjectId()), 3)).rejects.toThrow(
      'this goods receipt has no such file',
    );
  });

  it('reads a file through the record alone', async () => {
    mocks.readable.mockResolvedValue(null);
    await expect(files.read(keeper(), RECEIPT, String(LINK))).rejects.toBeInstanceOf(NotFoundError);
  });
});
