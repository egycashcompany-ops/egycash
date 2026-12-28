// A receipt's files (P5 plan §4.3, §12.1; design §11.4; ADR-023; OD-76 A): what came with the goods, and its
// paper as it was signed. The authorizer: a read is the record's own; a write and a delete ask `.create` over
// the store's branch, and what each may touch is a table of the status and of the file, whichever door asks.
// The host it gives each shared flow: its category, its literal pair, and the statuses it is judged and
// written from. The flows themselves are `shared/attachments.spec.ts`'s and `rfq-files.spec.ts`'s to prove.
// Files, the service and the repository mocked: no database.
import {
  ADMINISTRATION_POSTING_STATUSES,
  type AdministrationPostingStatus,
  type DataScope,
} from '@ecms/contracts';
import { Types } from 'mongoose';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NotFoundError, StaleDocumentError } from '../../../../shared/errors';
import type { AuthContext, ScopeSelector } from '../../../../shared/types';
import { setAdministrationHookForTests } from '../../shared/test-hooks';
import type { AdministrationGoodsReceiptDoc } from './goods-receipt.model';

const mocks = vi.hoisted(() => ({
  findById: vi.fn(),
  push: vi.fn(),
  pull: vi.fn(),
  linkSignedCopy: vi.fn(),
  ready: vi.fn(),
  loadFor: vi.fn(),
  readable: vi.fn(),
  added: vi.fn(),
  removed: vi.fn(),
  signed: vi.fn(),
  statesOf: vi.fn(),
  listVersions: vi.fn(),
  readBuffer: vi.fn(),
  upload: vi.fn(),
  replace: vi.fn(),
  softDelete: vi.fn(),
  ensure: vi.fn(),
}));

vi.mock('./goods-receipt.repository', () => ({
  administrationGoodsReceiptRepository: {
    findById: mocks.findById,
    pushAttachment: mocks.push,
    pullAttachment: mocks.pull,
    linkSignedCopy: mocks.linkSignedCopy,
    ensureCollection: mocks.ready,
  },
}));
vi.mock('./goods-receipt.service', () => ({
  administrationGoodsReceiptService: { loadFor: mocks.loadFor, readable: mocks.readable },
}));
vi.mock('./goods-receipt-audit', () => ({
  auditGoodsReceiptAttachmentAdded: mocks.added,
  auditGoodsReceiptAttachmentRemoved: mocks.removed,
  auditGoodsReceiptSignedCopy: mocks.signed,
}));
vi.mock('../../../../platform/files', () => ({
  fileService: {
    statesOf: mocks.statesOf,
    listVersions: mocks.listVersions,
    readEntityOwnedBuffer: mocks.readBuffer,
    upload: mocks.upload,
    replace: mocks.replace,
    softDelete: mocks.softDelete,
  },
  fileCategoryService: { ensure: mocks.ensure },
}));

const {
  administrationGoodsReceiptAttachments: files,
  administrationGoodsReceiptSignedCopy: signedCopy,
  goodsReceiptFileAuthorizer,
} = await import('./goods-receipt-files');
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
const COPY = '64a0000000000000000000e3';
const NEWER = '64a0000000000000000000e4';
const FILED_AT = new Date('2026-12-27T08:00:00.000Z');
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

const copyOf = (fileId: string) => ({
  fileId: new Types.ObjectId(fileId),
  fileName: 'إذن موقّع.pdf',
  mime: 'application/pdf',
  size: 3,
  uploadedAt: FILED_AT,
});

/** What the files read of a receipt: its place, its status, its version, its list and its signed copy. */
const receipt = (
  status: AdministrationPostingStatus = 'draft',
  version = 3,
  copy: string | null = null,
): AdministrationGoodsReceiptDoc =>
  ({
    _id: new Types.ObjectId(RECEIPT),
    branchId: new Types.ObjectId(BRANCH),
    status,
    __v: version,
    attachments: [{ attachmentId: LINK, fileId: new Types.ObjectId(LISTED), label: 'إذن التسليم' }],
    signedCopy: copy === null ? null : copyOf(copy),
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
  /** The statuses in which the act is allowed; only a posted one names a signed copy. */
  const allowedIn = async (
    intent: 'write' | 'delete',
    fileId: string | null,
    copy: string | null = COPY,
  ) => {
    const allowed: string[] = [];
    for (const status of ADMINISTRATION_POSTING_STATUSES) {
      const named = status === 'posted' ? copy : null;
      mocks.findById.mockResolvedValue(receipt(status, 3, named));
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

  it('writes a listed file of a draft alone, and once it is posted nothing but a signed copy', async () => {
    expect(await allowedIn('write', LISTED)).toEqual(['draft']);
    // An upload, a file it does not name, and the linked copy's own next version.
    for (const fileId of [null, STRAY, COPY]) {
      expect(await allowedIn('write', fileId), String(fileId)).toEqual(['draft', 'posted']);
    }
    // The first copy is let in where there is none yet, and what is listed stays closed to it.
    expect(await allowedIn('write', null, null)).toEqual(['draft', 'posted']);
    expect(await allowedIn('write', LISTED, null)).toEqual(['draft']);
  });

  it('deletes a listed file from a draft alone, the linked copy never, and what it does not name at any time', async () => {
    expect(await allowedIn('delete', LISTED)).toEqual(['draft']);
    // An upload that a cancel overtook is taken back.
    expect(await allowedIn('delete', STRAY)).toEqual([...ADMINISTRATION_POSTING_STATUSES]);
    // The copy, where a posted one names it; and just withdrawn, it is a file that nothing names.
    expect(await allowedIn('delete', COPY)).toEqual(['draft', 'cancelled']);
    expect(await allowedIn('delete', COPY, null)).toEqual([...ADMINISTRATION_POSTING_STATUSES]);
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

describe('its paper, signed (P5 plan §4.3)', () => {
  const binary = {
    originalName: 'إذن موقّع.pdf',
    mime: 'application/pdf',
    size: 3,
    buffer: Buffer.from('pdf'),
  };
  const stored = (id: string) => ({
    ...binary,
    _id: new Types.ObjectId(id),
    uploadedAt: FILED_AT,
  });
  const from = (set: unknown) =>
    Object.entries(set as Record<string, boolean>).flatMap(([status, on]) => (on ? [status] : []));
  const state = (over: object = {}) =>
    new Map([[COPY, { isLatest: true, status: 'active', scanStatus: 'clean', ...over }]]);
  const file = (who = keeper()) => signedCopy.file(who, RECEIPT, { version: 3 }, binary);
  const withdraw = () => signedCopy.withdraw(keeper(), RECEIPT, { version: 3 });
  /** What it was judged as, and where its link was written from: the key, the version, the statuses. */
  const judged = () => {
    const [key, statuses, id, input] = mocks.loadFor.mock.calls[0] ?? [];
    return [key, from(statuses), id, input];
  };
  const linked = () => {
    const [id, read, link, by, scope] = mocks.linkSignedCopy.mock.calls[0] ?? [];
    const { version, from: statuses } = read as { version: number; from: unknown };
    return [id, version, from(statuses), link, by, scope];
  };

  beforeEach(() => {
    mocks.loadFor.mockResolvedValue({ before: receipt('posted'), scope: SCOPE });
    mocks.upload.mockResolvedValue(stored(COPY));
    mocks.replace.mockResolvedValue(stored(NEWER));
    mocks.statesOf.mockResolvedValue(state());
  });

  it('is judged under `.create` from posted alone, filed under the receipt, linked at the version it was judged at, and audited, in that order', async () => {
    const steps: string[] = [];
    const step = (name: string, answer?: unknown) => async () => {
      steps.push(name);
      return answer;
    };
    const before = receipt('posted');
    const after = receipt('posted', 4, COPY);
    mocks.loadFor.mockImplementation(step('judged', { before, scope: SCOPE }));
    mocks.ready.mockImplementation(step('ready'));
    mocks.upload.mockImplementation(step('stored', stored(COPY)));
    // Where a race's other act lands: once the bytes are stored, before the link.
    setAdministrationHookForTests('goodsReceipt.signedCopy.beforeWrite', async () => {
      steps.push('hook');
    });
    mocks.linkSignedCopy.mockImplementation(step('linked', after));
    mocks.signed.mockImplementation(step('audited'));
    const who = keeper();
    expect(await file(who)).toBe(after);
    expect(steps).toEqual(['judged', 'ready', 'stored', 'hook', 'linked', 'audited']);
    expect(judged()).toEqual([CREATE, ['posted'], RECEIPT, { version: 3 }]);
    expect(mocks.loadFor.mock.calls[0]?.[4]).toBe(who);
    expect(mocks.ensure).toHaveBeenCalledWith(
      expect.objectContaining({ key: 'administration-signed-papers', retentionDays: null }),
    );
    expect(mocks.upload.mock.calls).toEqual([
      [
        who,
        {
          moduleId: 'administration',
          entityType: 'goodsReceipt',
          entityId: RECEIPT,
          categoryId: CATEGORY,
          visibility: 'private',
          tags: [],
        },
        binary,
      ],
    ]);
    expect(linked()).toEqual([RECEIPT, 3, ['posted'], copyOf(COPY), KEEPER, SCOPE]);
    expect(mocks.signed.mock.calls).toEqual([[before, after]]);
  });

  it('a later one is a version of the first, and a withdrawal unlinks it, then deletes it', async () => {
    const filed = receipt('posted', 3, COPY);
    mocks.loadFor.mockResolvedValue({ before: filed, scope: SCOPE });
    mocks.linkSignedCopy.mockResolvedValue(receipt('posted', 4, NEWER));
    await file();
    expect(mocks.replace.mock.calls[0]?.slice(1)).toEqual([COPY, binary]);
    expect(mocks.upload).not.toHaveBeenCalled();
    expect(linked()).toEqual([RECEIPT, 3, ['posted'], copyOf(NEWER), KEEPER, SCOPE]);

    for (const mock of [mocks.loadFor, mocks.linkSignedCopy, mocks.signed]) mock.mockClear();
    const without = receipt('posted', 4);
    mocks.linkSignedCopy.mockResolvedValue(without);
    expect(await withdraw()).toBe(without);
    expect(judged()).toEqual([CREATE, ['posted'], RECEIPT, { version: 3 }]);
    expect(linked()).toEqual([RECEIPT, 3, ['posted'], null, KEEPER, SCOPE]);
    expect(mocks.softDelete.mock.calls).toEqual([[keeper(), COPY]]);
    // Files would not delete a file that the receipt still names.
    expect(mocks.linkSignedCopy.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.softDelete.mock.invocationCallOrder[0] ?? 0,
    );
    expect(mocks.signed.mock.calls).toEqual([[filed, without]]);
  });

  it('a later one follows the latest that Files has, for a writer who may not read the receipt too', async () => {
    // Two later versions at once leave it linked to one that is no longer the latest.
    mocks.loadFor.mockResolvedValue({ before: receipt('posted', 3, COPY), scope: SCOPE });
    mocks.linkSignedCopy.mockResolvedValue(receipt('posted', 4, NEWER));
    mocks.statesOf.mockResolvedValue(state({ isLatest: false }));
    // As its own read finds it: under `.view`, within what the top bar chose.
    mocks.readable.mockImplementation(async (_id, { permissions, activeBranchId }: AuthContext) =>
      permissions[VIEW] === 'organization' && activeBranchId === null ? receipt('posted') : null,
    );
    mocks.listVersions.mockImplementation(async (_id, _scope, who: AuthContext) => {
      const ask = { ctx: who, entityId: RECEIPT, intent: 'read' } as const;
      if (!(await goodsReceiptFileAuthorizer.authorize(ask))) throw new NotFoundError();
      return [{ _id: new Types.ObjectId(STRAY), isLatest: true, status: 'active' }];
    });
    const writer = { ...ctx({ [CREATE]: 'branch' }), activeBranchId: BRANCH };
    await file(writer);
    // The write itself is asked in their own name.
    expect(mocks.replace.mock.calls).toEqual([[writer, STRAY, binary]]);
  });

  it('one that another act overtook is told as what it is, and its upload is taken back', async () => {
    // As a return posted under the upload raised the version.
    const stale = new StaleDocumentError();
    mocks.linkSignedCopy.mockResolvedValue(null);
    mocks.loadFor
      .mockResolvedValueOnce({ before: receipt('posted'), scope: SCOPE })
      .mockRejectedValue(stale);
    await expect(file()).rejects.toBe(stale);
    expect(mocks.softDelete.mock.calls).toEqual([[keeper(), COPY]]);
    expect(mocks.signed).not.toHaveBeenCalled();
    // One refused before that stores no byte.
    mocks.upload.mockClear();
    await expect(file()).rejects.toBe(stale);
    expect(mocks.upload).not.toHaveBeenCalled();
  });

  it('is read, and its scan state shown, by its link alone; with none filed there is nothing to read or to withdraw', async () => {
    const buffer = Buffer.from('pdf');
    const reader = ctx({ [VIEW]: 'department' });
    mocks.readBuffer.mockResolvedValue({ doc: { status: 'active', mime: binary.mime }, buffer });
    expect(await signedCopy.content(reader, receipt('posted', 3, COPY))).toEqual({
      buffer,
      mime: 'application/pdf',
      fileName: 'إذن موقّع.pdf',
    });
    expect(mocks.readBuffer.mock.calls).toEqual([[reader, COPY]]);
    mocks.statesOf.mockResolvedValue(state({ scanStatus: 'pending' }));
    expect(await signedCopy.scan(receipt('posted', 3, COPY))).toBe('pending');

    mocks.statesOf.mockClear();
    const none = 'this goods receipt has no signed copy';
    await expect(signedCopy.content(reader, receipt('posted'))).rejects.toThrow(none);
    await expect(withdraw()).rejects.toThrow(none);
    expect(await signedCopy.scan(receipt('posted'))).toBeNull();
    for (const never of [mocks.statesOf, mocks.linkSignedCopy, mocks.softDelete, mocks.signed]) {
      expect(never).not.toHaveBeenCalled();
    }
  });
});
