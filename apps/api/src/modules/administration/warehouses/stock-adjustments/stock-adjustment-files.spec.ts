// An adjustment's files (P5 plan §4.3, §12.1; design §11.4; ADR-023; OD-76 A): its evidence and its
// signed copy. The authorizer: a read is the record's own; a write and a delete ask `.create` over the
// store's branch, and what each may touch is a table of the status and of the file, whichever door asks.
// The host it gives each shared flow: its category, its literal pair, and the statuses it is judged and
// written from. The flows themselves are `shared/attachments.spec.ts`'s and `rfq-files.spec.ts`'s to
// prove. Files, the service and the repository mocked: no database.
import {
  ADMINISTRATION_STOCK_ADJUSTMENT_STATUSES,
  type AdministrationStockAdjustmentStatus,
  type DataScope,
} from '@ecms/contracts';
import { Types } from 'mongoose';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NotFoundError } from '../../../../shared/errors';
import type { AuthContext, ScopeSelector } from '../../../../shared/types';
import type { AdministrationStockAdjustmentDoc } from './stock-adjustment.model';

const mocks = vi.hoisted(() => ({
  findById: vi.fn(),
  push: vi.fn(),
  pull: vi.fn(),
  ready: vi.fn(),
  loadFor: vi.fn(),
  readable: vi.fn(),
  added: vi.fn(),
  removed: vi.fn(),
  signed: vi.fn(),
  linkSignedCopy: vi.fn(),
  statesOf: vi.fn(),
  upload: vi.fn(),
  replace: vi.fn(),
  softDelete: vi.fn(),
  ensure: vi.fn(),
}));

vi.mock('./stock-adjustment.repository', () => ({
  administrationStockAdjustmentRepository: {
    findById: mocks.findById,
    pushAttachment: mocks.push,
    pullAttachment: mocks.pull,
    linkSignedCopy: mocks.linkSignedCopy,
    ensureCollection: mocks.ready,
  },
}));
vi.mock('./stock-adjustment.service', () => ({
  administrationStockAdjustmentService: { loadFor: mocks.loadFor, readable: mocks.readable },
}));
vi.mock('./stock-adjustment-audit', () => ({
  auditStockAdjustmentAttachmentAdded: mocks.added,
  auditStockAdjustmentAttachmentRemoved: mocks.removed,
  auditStockAdjustmentSignedCopy: mocks.signed,
}));
vi.mock('../../../../platform/files', () => ({
  fileService: {
    statesOf: mocks.statesOf,
    upload: mocks.upload,
    replace: mocks.replace,
    softDelete: mocks.softDelete,
  },
  fileCategoryService: { ensure: mocks.ensure },
}));

const {
  administrationStockAdjustmentAttachments: files,
  administrationStockAdjustmentSignedCopy: signedCopy,
  stockAdjustmentFileAuthorizer,
} = await import('./stock-adjustment-files');

const VIEW = 'administrationStockAdjustment.view';
const CREATE = 'administrationStockAdjustment.create';
const KEEPER = '64a0000000000000000000aa';
const BRANCH = '64a000000000000000000001';
const OTHER_BRANCH = '64a000000000000000000002';
const ADJUSTMENT = '64a0000000000000000000f1';
const CATEGORY = '64a0000000000000000000c0';
const LISTED = '64a0000000000000000000e1';
const STRAY = '64a0000000000000000000e2';
const COPY = '64a0000000000000000000e3';
const NEWER = '64a0000000000000000000e4';
const FILED_AT = new Date('2026-12-24T08:00:00.000Z');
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
  fileName: 'تسوية موقعة.pdf',
  mime: 'application/pdf',
  size: 3,
  uploadedAt: FILED_AT,
});

/** What the files read of an adjustment: its place, its status, its version, its list and its copy. */
const adjustment = (
  status: AdministrationStockAdjustmentStatus = 'draft',
  version = 3,
  copy: string | null = null,
): AdministrationStockAdjustmentDoc =>
  ({
    _id: new Types.ObjectId(ADJUSTMENT),
    branchId: new Types.ObjectId(BRANCH),
    status,
    __v: version,
    attachments: [{ attachmentId: LINK, fileId: new Types.ObjectId(LISTED), label: 'صورة' }],
    signedCopy: copy === null ? null : copyOf(copy),
  }) as unknown as AdministrationStockAdjustmentDoc;
const SCOPE = { scope: 'branch', branchId: BRANCH } as unknown as ScopeSelector;

beforeEach(() => {
  vi.resetAllMocks();
  mocks.findById.mockResolvedValue(adjustment());
  mocks.ensure.mockResolvedValue({ _id: new Types.ObjectId(CATEGORY) });
  mocks.loadFor.mockResolvedValue({ before: adjustment(), scope: SCOPE });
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
    stockAdjustmentFileAuthorizer.authorize({
      ctx: who,
      entityId: ADJUSTMENT,
      intent,
      ...(fileId === null ? {} : { fileId }),
    });
  /** The statuses in which the act is allowed, of an adjustment that has its evidence and a copy. */
  const allowedIn = async (
    intent: 'write' | 'delete',
    fileId: string | null,
    copy: string | null = COPY,
  ) => {
    const allowed: string[] = [];
    for (const status of ADMINISTRATION_STOCK_ADJUSTMENT_STATUSES) {
      mocks.findById.mockResolvedValue(adjustment(status, 3, copy));
      if (await ask(keeper(), intent, fileId)) allowed.push(status);
    }
    return allowed;
  };

  it('answers for this document, and is asked a delete apart from a write', () => {
    expect(stockAdjustmentFileAuthorizer.entityType).toBe('stockAdjustment');
    expect(stockAdjustmentFileAuthorizer.understandsDelete).toBe(true);
  });

  it('a read is the record’s own, in every status', async () => {
    mocks.readable.mockResolvedValueOnce(adjustment('posted')).mockResolvedValueOnce(null);
    expect(await ask(keeper(), 'read')).toBe(true);
    expect(await ask(keeper(), 'read')).toBe(false);
    expect(mocks.readable).toHaveBeenCalledWith(ADJUSTMENT, keeper());
    expect(mocks.findById).not.toHaveBeenCalled();
  });

  it('writes a draft’s evidence and an upload, and from its submission on nothing but a signed copy', async () => {
    const whileItTakesACopy = ['draft', 'pendingApproval', 'posted'];
    // What its approvers read is not replaced, renamed nor archived behind their back.
    expect(await allowedIn('write', LISTED)).toEqual(['draft']);
    expect(await allowedIn('write', null)).toEqual(whileItTakesACopy);
    expect(await allowedIn('write', STRAY)).toEqual(whileItTakesACopy);
    // The linked copy's own next version. In a draft it is an ended round's, and stays as it was.
    expect(await allowedIn('write', COPY)).toEqual(['pendingApproval', 'posted']);
  });

  it('deletes a listed file from a draft alone, the linked copy never, and what it does not name at any time', async () => {
    expect(await allowedIn('delete', LISTED)).toEqual(['draft']);
    expect(await allowedIn('delete', COPY)).toEqual([]);
    expect(await allowedIn('delete', STRAY)).toEqual([...ADMINISTRATION_STOCK_ADJUSTMENT_STATUSES]);
    // A copy just withdrawn is a file that it no longer names: the unlink came first.
    expect(await allowedIn('delete', COPY, null)).toEqual([
      ...ADMINISTRATION_STOCK_ADJUSTMENT_STATUSES,
    ]);
    // A delete that does not say which file it is about is not known to be a stray's.
    expect(await allowedIn('delete', null)).toEqual(['draft']);
  });

  it('answers the same of an adjustment with no signed copy', async () => {
    expect(await allowedIn('write', LISTED, null)).toEqual(['draft']);
    expect(await allowedIn('write', null, null)).toEqual(['draft', 'pendingApproval', 'posted']);
    expect(await allowedIn('delete', LISTED, null)).toEqual(['draft']);
  });

  it('a write asks `.create`, over the store’s own branch', async () => {
    expect(await ask(ctx({ [VIEW]: 'organization' }), 'write')).toBe(false);
    expect(await ask(ctx({ [CREATE]: 'branch' }, OTHER_BRANCH), 'write')).toBe(false);
    expect(await ask(ctx({ [CREATE]: 'organization' }, OTHER_BRANCH), 'write')).toBe(true);
    const asked = mocks.findById.mock.calls.map((call) => (call[1] as { scope: DataScope }).scope);
    expect(asked).toEqual(['own', 'branch', 'organization']);
    mocks.findById.mockResolvedValue(null);
    expect(await ask(keeper(), 'write'), 'denied, not thrown').toBe(false);
  });
});

describe('what the adjustment gives the shared flow', () => {
  const binary = {
    originalName: 'تلف.jpg',
    mime: 'image/jpeg',
    size: 3,
    buffer: Buffer.from('jpg'),
  };
  const link = (version = 3) =>
    files.add(keeper(), ADJUSTMENT, { label: 'صورة التلف', version }, binary);

  it('files the upload as evidence of the adjustment, links it at the version, and audits it', async () => {
    const linked = adjustment('draft', 4);
    mocks.upload.mockResolvedValue({ _id: new Types.ObjectId(STRAY), mime: 'image/jpeg', size: 3 });
    mocks.push.mockResolvedValue(linked);
    expect(await link()).toBe(linked);
    expect(mocks.loadFor).toHaveBeenCalledWith(
      CREATE,
      {
        draft: true,
        pendingApproval: false,
        posted: false,
        rejected: false,
        cancelled: false,
      },
      ADJUSTMENT,
      {},
      keeper(),
    );
    expect(mocks.ensure).toHaveBeenCalledWith(
      expect.objectContaining({
        key: 'administration-evidence',
        maxSizeMb: 10,
        retentionDays: null,
      }),
    );
    expect(mocks.upload.mock.calls[0]?.[1]).toMatchObject({
      moduleId: 'administration',
      entityType: 'stockAdjustment',
      entityId: ADJUSTMENT,
      categoryId: CATEGORY,
      visibility: 'private',
    });
    expect(mocks.push).toHaveBeenCalledWith(
      ADJUSTMENT,
      3,
      expect.objectContaining({ categoryKey: 'administration-evidence', label: 'صورة التلف' }),
      KEEPER,
      SCOPE,
    );
    expect(mocks.added).toHaveBeenCalledTimes(1);
  });

  it('a cancel that landed under the upload is told as what it is, and the upload is taken back', async () => {
    mocks.upload.mockResolvedValue({ _id: new Types.ObjectId(STRAY), mime: 'image/jpeg', size: 3 });
    mocks.push.mockResolvedValue(null);
    mocks.findById.mockResolvedValue(adjustment('cancelled', 4));
    await expect(link()).rejects.toMatchObject({
      code: 'ADMINISTRATION_INVALID_TRANSITION',
      details: [{ field: 'status', code: 'cancelled' }],
    });
    expect(mocks.softDelete).toHaveBeenCalledWith(keeper(), STRAY);
    expect(mocks.findById).toHaveBeenCalledWith(ADJUSTMENT, SCOPE);
  });

  it('takes a link off under the version, and a file it does not name is none of its own', async () => {
    const without = adjustment('draft', 4);
    mocks.pull.mockResolvedValue(without);
    expect(await files.remove(keeper(), ADJUSTMENT, String(LINK), 3)).toBe(without);
    expect(mocks.pull).toHaveBeenCalledWith(ADJUSTMENT, 3, LINK, KEEPER, SCOPE);
    expect(mocks.removed).toHaveBeenCalledTimes(1);
    await expect(
      files.remove(keeper(), ADJUSTMENT, String(new Types.ObjectId()), 3),
    ).rejects.toThrow('this stock adjustment has no such file');
  });

  it('reads a file through the record alone', async () => {
    mocks.readable.mockResolvedValue(null);
    await expect(files.read(keeper(), ADJUSTMENT, String(LINK))).rejects.toBeInstanceOf(
      NotFoundError,
    );
  });
});

describe('its form, signed (P5 plan §4.3)', () => {
  const binary = {
    originalName: 'تسوية موقعة.pdf',
    mime: 'application/pdf',
    size: 3,
    buffer: Buffer.from('pdf'),
  };
  const stored = (id: string) => ({
    ...binary,
    _id: new Types.ObjectId(id),
    uploadedAt: FILED_AT,
  });
  const TAKES = ['pendingApproval', 'posted'];
  const from = (set: unknown) =>
    Object.entries(set as Record<string, boolean>).flatMap(([status, on]) => (on ? [status] : []));

  beforeEach(() => {
    mocks.loadFor.mockResolvedValue({ before: adjustment('pendingApproval'), scope: SCOPE });
    mocks.upload.mockResolvedValue(stored(COPY));
    mocks.replace.mockResolvedValue(stored(NEWER));
    mocks.statesOf.mockResolvedValue(
      new Map([[COPY, { isLatest: true, status: 'active', scanStatus: 'clean' }]]),
    );
  });

  it('is judged under `.create` from its submission on, filed under the adjustment, linked at the version, and audited', async () => {
    const before = adjustment('pendingApproval');
    const after = adjustment('pendingApproval', 4, COPY);
    mocks.linkSignedCopy.mockResolvedValue(after);
    const who = keeper();
    expect(await signedCopy.file(who, ADJUSTMENT, { version: 3 }, binary)).toBe(after);
    const [key, statuses, id, input, by] = mocks.loadFor.mock.calls[0] ?? [];
    expect([key, id, input, by]).toEqual([CREATE, ADJUSTMENT, { version: 3 }, who]);
    expect(from(statuses)).toEqual(TAKES);
    expect(mocks.ready).toHaveBeenCalledTimes(1);
    expect(mocks.ensure).toHaveBeenCalledWith(
      expect.objectContaining({ key: 'administration-signed-papers', retentionDays: null }),
    );
    expect(mocks.upload.mock.calls[0]?.slice(1)).toEqual([
      {
        moduleId: 'administration',
        entityType: 'stockAdjustment',
        entityId: ADJUSTMENT,
        categoryId: CATEGORY,
        visibility: 'private',
        tags: [],
      },
      binary,
    ]);
    const [linked, read, put, linkedBy, scope] = mocks.linkSignedCopy.mock.calls[0] ?? [];
    expect([linked, put, linkedBy, scope]).toEqual([ADJUSTMENT, copyOf(COPY), KEEPER, SCOPE]);
    const { version, from: written } = read as { version: number; from: unknown };
    expect([version, from(written)]).toEqual([3, TAKES]);
    expect(mocks.signed).toHaveBeenCalledWith(before, after);
  });

  it('a later one is a version of the first, once it is posted too, and a withdrawal unlinks it, then deletes it', async () => {
    const posted = adjustment('posted', 3, COPY);
    mocks.loadFor.mockResolvedValue({ before: posted, scope: SCOPE });
    mocks.linkSignedCopy.mockResolvedValue(adjustment('posted', 4, NEWER));
    await signedCopy.file(keeper(), ADJUSTMENT, { version: 3 }, binary);
    expect(mocks.replace.mock.calls[0]?.slice(1)).toEqual([COPY, binary]);
    expect(mocks.upload).not.toHaveBeenCalled();
    expect(mocks.linkSignedCopy.mock.calls[0]?.[2]).toEqual(copyOf(NEWER));

    mocks.linkSignedCopy.mockClear();
    await signedCopy.withdraw(keeper(), ADJUSTMENT, { version: 3 });
    const [, read, put] = mocks.linkSignedCopy.mock.calls[0] ?? [];
    expect([from((read as { from: unknown }).from), put]).toEqual([TAKES, null]);
    expect(mocks.softDelete).toHaveBeenCalledWith(keeper(), COPY);
  });

  it('a link that a rejection overtook is told as what it is, and the upload is taken back', async () => {
    const overtaken = new NotFoundError('as it is judged again');
    mocks.linkSignedCopy.mockResolvedValue(null);
    mocks.loadFor
      .mockResolvedValueOnce({ before: adjustment('pendingApproval'), scope: SCOPE })
      .mockRejectedValue(overtaken);
    await expect(signedCopy.file(keeper(), ADJUSTMENT, { version: 3 }, binary)).rejects.toBe(
      overtaken,
    );
    expect(mocks.softDelete).toHaveBeenCalledWith(keeper(), COPY);
    expect(mocks.signed).not.toHaveBeenCalled();
  });
});
