// An adjustment's evidence (P5 plan §4.3, §12.1; design §11.4; ADR-023; OD-76 A). The authorizer: a
// read is the record's own; a write and a delete ask `.create` over the store's branch while it is a
// draft, and once it has left draft a file on its list is refused every write, whichever door asks,
// while an upload that no list names may still be taken back. The host it gives the shared flow: its
// category, its literal pair, and the draft alone. The flow itself is `shared/attachments.spec.ts`'s to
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
  upload: vi.fn(),
  softDelete: vi.fn(),
  ensure: vi.fn(),
}));

vi.mock('./stock-adjustment.repository', () => ({
  administrationStockAdjustmentRepository: {
    findById: mocks.findById,
    pushAttachment: mocks.push,
    pullAttachment: mocks.pull,
    ensureCollection: mocks.ready,
  },
}));
vi.mock('./stock-adjustment.service', () => ({
  administrationStockAdjustmentService: { loadFor: mocks.loadFor, readable: mocks.readable },
}));
vi.mock('./stock-adjustment-audit', () => ({
  auditStockAdjustmentAttachmentAdded: mocks.added,
  auditStockAdjustmentAttachmentRemoved: mocks.removed,
}));
vi.mock('../../../../platform/files', () => ({
  fileService: { upload: mocks.upload, softDelete: mocks.softDelete },
  fileCategoryService: { ensure: mocks.ensure },
}));

const { administrationStockAdjustmentAttachments: files, stockAdjustmentFileAuthorizer } =
  await import('./stock-adjustment-files');

const VIEW = 'administrationStockAdjustment.view';
const CREATE = 'administrationStockAdjustment.create';
const KEEPER = '64a0000000000000000000aa';
const BRANCH = '64a000000000000000000001';
const OTHER_BRANCH = '64a000000000000000000002';
const ADJUSTMENT = '64a0000000000000000000f1';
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

/** What the files read of an adjustment: its place, its status, its version and its list. */
const adjustment = (
  status: AdministrationStockAdjustmentStatus = 'draft',
  version = 3,
): AdministrationStockAdjustmentDoc =>
  ({
    _id: new Types.ObjectId(ADJUSTMENT),
    branchId: new Types.ObjectId(BRANCH),
    status,
    __v: version,
    attachments: [{ attachmentId: LINK, fileId: new Types.ObjectId(LISTED), label: 'صورة' }],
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
  const ask = (
    who: AuthContext,
    intent: 'read' | 'write' | 'delete',
    fileId: string | undefined = LISTED,
  ) =>
    stockAdjustmentFileAuthorizer.authorize({
      ctx: who,
      entityId: ADJUSTMENT,
      intent,
      ...(fileId === undefined ? {} : { fileId }),
    });
  /** The statuses in which the act is allowed. */
  const allowedIn = async (intent: 'write' | 'delete', fileId?: string) => {
    const allowed: string[] = [];
    for (const status of ADMINISTRATION_STOCK_ADJUSTMENT_STATUSES) {
      mocks.findById.mockResolvedValue(adjustment(status));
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

  it('nothing is written once it has left draft: no replacement, and no archive', async () => {
    expect(await allowedIn('write')).toEqual(['draft']);
    expect(await allowedIn('write', STRAY)).toEqual(['draft']);
  });

  it('a listed file is deleted from a draft alone; one no list names is taken back at any time', async () => {
    expect(await allowedIn('delete')).toEqual(['draft']);
    expect(await allowedIn('delete', STRAY)).toEqual([...ADMINISTRATION_STOCK_ADJUSTMENT_STATUSES]);
    // A delete that does not say which file it is about is not known to be a stray's.
    mocks.findById.mockResolvedValue(adjustment('posted'));
    expect(
      await stockAdjustmentFileAuthorizer.authorize({
        ctx: keeper(),
        entityId: ADJUSTMENT,
        intent: 'delete',
      }),
    ).toBe(false);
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
