// An order's one file, the copy its supplier signed (P4 plan §8.2, §12.1; design §11.4; ADR-023;
// OD-59 (iii)). The authorizer: a read is the record's own, whoever decides the order included; a
// write asks `.issue` over the order's branch while it takes a copy, and a delete, asked apart, only
// while it is issued, so that the platform's own route cannot remove what a closed order keeps. The
// slot: what is judged, from which statuses, before a byte is stored; the link at the version and the
// statuses it was judged at. How the slot files, replaces and withdraws is `rfq-files.spec.ts`'s to
// prove, over the same shared flow. Files, the service and the repository mocked: no database.
import type { AdministrationPurchaseOrderStatus, DataScope } from '@ecms/contracts';
import { ADMINISTRATION_PURCHASE_ORDER_STATUSES } from '@ecms/contracts';
import { Types } from 'mongoose';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NotFoundError, StaleDocumentError } from '../../../../shared/errors';
import type { AuthContext, ScopeSelector } from '../../../../shared/types';
import type { AdministrationPurchaseOrderDoc } from './purchase-order.model';

const mocks = vi.hoisted(() => ({
  findById: vi.fn(),
  linkSignedCopy: vi.fn(),
  ready: vi.fn(),
  loadFor: vi.fn(),
  readable: vi.fn(),
  get: vi.fn(),
  audited: vi.fn(),
  statesOf: vi.fn(),
  upload: vi.fn(),
  replace: vi.fn(),
  softDelete: vi.fn(),
  readBuffer: vi.fn(),
  ensure: vi.fn(),
}));

vi.mock('./purchase-order.repository', () => ({
  administrationPurchaseOrderRepository: {
    findById: mocks.findById,
    linkSignedCopy: mocks.linkSignedCopy,
    ensureCollection: mocks.ready,
  },
}));
vi.mock('./purchase-order.service', () => ({
  administrationPurchaseOrderService: {
    loadFor: mocks.loadFor,
    readable: mocks.readable,
    get: mocks.get,
  },
}));
vi.mock('./purchase-order-audit', () => ({ auditPurchaseOrderSignedCopy: mocks.audited }));
vi.mock('../../../../platform/files', () => ({
  fileService: {
    statesOf: mocks.statesOf,
    upload: mocks.upload,
    replace: mocks.replace,
    softDelete: mocks.softDelete,
    readEntityOwnedBuffer: mocks.readBuffer,
  },
  fileCategoryService: { ensure: mocks.ensure },
}));

const { administrationPurchaseOrderFiles: files, purchaseOrderFileAuthorizer } =
  await import('./purchase-order-files');

const VIEW = 'administrationPurchaseOrder.view';
const APPROVE = 'administrationPurchaseOrder.approve';
const ISSUE = 'administrationPurchaseOrder.issue';
const BUYER = '64a0000000000000000000aa';
const BRANCH = '64a000000000000000000001';
const OTHER_BRANCH = '64a000000000000000000002';
const ORDER = '64a0000000000000000000f1';
const CATEGORY = '64a0000000000000000000c0';
const FILE = '64a0000000000000000000e1';
const NEWER = '64a0000000000000000000e2';
const UPLOADED_AT = new Date('2026-12-22T08:00:00.000Z');

const ctx = (permissions: Record<string, DataScope>, branchId = BRANCH): AuthContext => ({
  userId: BUYER,
  sessionId: 's',
  branchId,
  departmentId: null,
  sectionId: null,
  locale: 'ar',
  permissions,
  permissionVersion: 1,
  isPrivileged: false,
});
const buyer = (): AuthContext => ctx({ [VIEW]: 'branch', [ISSUE]: 'branch' });

const link = (id: string) => ({
  fileId: new Types.ObjectId(id),
  fileName: 'أمر موقع.pdf',
  mime: 'application/pdf',
  size: 3,
  uploadedAt: UPLOADED_AT,
});
/** What the files read of an order: its place, its status, its version and its slot. */
const order = (
  status: AdministrationPurchaseOrderStatus = 'issued',
  fileId: string | null = null,
  version = 7,
): AdministrationPurchaseOrderDoc =>
  ({
    _id: new Types.ObjectId(ORDER),
    branchId: new Types.ObjectId(BRANCH),
    status,
    signedCopy: fileId === null ? null : link(fileId),
    __v: version,
  }) as unknown as AdministrationPurchaseOrderDoc;
const SCOPE = { scope: 'branch', branchId: BRANCH } as unknown as ScopeSelector;

const binary = {
  originalName: 'أمر موقع.pdf',
  mime: 'application/pdf',
  size: 3,
  buffer: Buffer.from('pdf'),
};
const stored = (id: string) => ({
  ...binary,
  _id: new Types.ObjectId(id),
  uploadedAt: UPLOADED_AT,
});
const state = (over: Record<string, unknown> = {}) =>
  new Map([[FILE, { isLatest: true, status: 'active', scanStatus: 'clean', ...over }]]);

beforeEach(() => {
  vi.resetAllMocks();
  mocks.ready.mockResolvedValue(undefined);
  mocks.ensure.mockResolvedValue({ _id: new Types.ObjectId(CATEGORY) });
  mocks.loadFor.mockResolvedValue({ before: order(), scope: SCOPE });
  mocks.linkSignedCopy.mockResolvedValue(order('issued', FILE, 8));
  mocks.upload.mockResolvedValue(stored(FILE));
  mocks.replace.mockResolvedValue(stored(NEWER));
  mocks.softDelete.mockResolvedValue(undefined);
  mocks.statesOf.mockResolvedValue(state());
});

describe('the authorizer (P4 plan §8.2)', () => {
  const ask = (who: AuthContext, intent: 'read' | 'write' | 'delete') =>
    purchaseOrderFileAuthorizer.authorize({ ctx: who, entityId: ORDER, intent });
  const allowedIn = async (
    intent: 'write' | 'delete',
    who = buyer(),
    fileId: string | null = FILE,
  ) => {
    const allowed: string[] = [];
    for (const status of ADMINISTRATION_PURCHASE_ORDER_STATUSES) {
      mocks.findById.mockResolvedValue(order(status, fileId));
      if (await ask(who, intent)) allowed.push(status);
    }
    return allowed;
  };

  it('a read is the record’s own, in every status, and asks no other key', async () => {
    const approver = ctx({ [APPROVE]: 'department' });
    for (const status of ADMINISTRATION_PURCHASE_ORDER_STATUSES) {
      mocks.readable.mockResolvedValueOnce(order(status));
      expect(await ask(approver, 'read'), status).toBe(true);
    }
    expect(mocks.readable).toHaveBeenCalledWith(ORDER, approver);
    mocks.readable.mockResolvedValue(null);
    expect(await ask(buyer(), 'read')).toBe(false);
    expect(mocks.findById).not.toHaveBeenCalled();
  });

  it('a write asks `.issue` over the order’s branch once it is issued, closed included', async () => {
    expect(await allowedIn('write')).toEqual(['issued', 'closed']);
    const asked = mocks.findById.mock.calls.map((call) => (call[1] as { scope: DataScope }).scope);
    expect(new Set(asked)).toEqual(new Set(['branch']));
  });

  it('a delete, asked apart, only until it closes: Files’ own delete takes no closed order’s copy', async () => {
    expect(purchaseOrderFileAuthorizer.understandsDelete).toBe(true);
    expect(await allowedIn('delete')).toEqual(['issued']);
    // What an order names is kept; one that names none holds nothing that a delete could take.
    expect(await allowedIn('delete', buyer(), null)).toEqual([
      ...ADMINISTRATION_PURCHASE_ORDER_STATUSES,
    ]);
    expect(await allowedIn('write', buyer(), null)).toEqual(['issued', 'closed']);
  });

  it('denies a key that only reads there, another branch’s and a missing order, rather than throwing', async () => {
    for (const intent of ['write', 'delete'] as const) {
      expect(await allowedIn(intent, ctx({ [ISSUE]: 'department' }), null), intent).toEqual([]);
      mocks.findById.mockResolvedValue(null);
      expect(await ask(ctx({ [ISSUE]: 'branch' }, OTHER_BRANCH), intent), intent).toBe(false);
    }
    // The key not held finds nothing, as a real read under its selector does.
    mocks.findById.mockImplementation(async (_id, selector: { scope: DataScope }) =>
      selector.scope === 'own' ? null : order(),
    );
    expect(await ask(ctx({ [VIEW]: 'organization' }), 'write')).toBe(false);
  });
});

describe('the signed copy (P4 plan §8.2)', () => {
  type Read = { version: number; from: Record<string, boolean> };
  const from = (read: Read) => Object.keys(read.from).filter((status) => read.from[status]);
  const linked = () => mocks.linkSignedCopy.mock.calls[0] ?? [];

  it('is judged as the service judges an act under `.issue`, waits for the collection, then is stored and linked', async () => {
    const steps: string[] = [];
    mocks.ready.mockImplementation(async () => void steps.push('ready'));
    mocks.upload.mockImplementation(async () => {
      steps.push('stored');
      return stored(FILE);
    });
    const who = buyer();
    const after = await files.fileSignedCopy(who, ORDER, { version: 7 }, binary);
    expect(after.__v).toBe(8);
    expect(steps).toEqual(['ready', 'stored']);
    const [key, statuses, id, input, by] = mocks.loadFor.mock.calls[0] ?? [];
    expect([key, id, input, by]).toEqual([ISSUE, ORDER, { version: 7 }, who]);
    expect(from({ version: 7, from: statuses as Record<string, boolean> })).toEqual([
      'issued',
      'closed',
    ]);
    expect(mocks.upload.mock.calls[0]?.slice(1)).toEqual([
      {
        moduleId: 'administration',
        entityType: 'purchaseOrder',
        entityId: ORDER,
        categoryId: CATEGORY,
        visibility: 'private',
        tags: [],
      },
      binary,
    ]);
    const [linkedId, read, put, whoLinked, scope] = linked();
    expect([linkedId, (read as Read).version, put, whoLinked, scope]).toEqual([
      ORDER,
      7,
      link(FILE),
      BUYER,
      SCOPE,
    ]);
    expect(from(read as Read)).toEqual(['issued', 'closed']);
    expect(mocks.audited).toHaveBeenCalledWith(order(), after);
  });

  it('a later one is a version of the first, on a closed order too', async () => {
    mocks.loadFor.mockResolvedValue({ before: order('closed', FILE), scope: SCOPE });
    await files.fileSignedCopy(buyer(), ORDER, { version: 7 }, binary);
    expect(mocks.replace.mock.calls[0]?.slice(1)).toEqual([FILE, binary]);
    expect(mocks.upload).not.toHaveBeenCalled();
    expect(linked()[2]).toEqual(link(NEWER));
  });

  it('is withdrawn from an issued order alone: judged there, and unlinked there', async () => {
    mocks.loadFor.mockResolvedValue({ before: order('issued', FILE), scope: SCOPE });
    mocks.linkSignedCopy.mockResolvedValue(order('issued', null, 8));
    await files.withdrawSignedCopy(buyer(), ORDER, { version: 7 });
    const [key, statuses] = mocks.loadFor.mock.calls[0] ?? [];
    expect(key).toBe(ISSUE);
    expect(from({ version: 7, from: statuses as Record<string, boolean> })).toEqual(['issued']);
    expect(from(linked()[1] as Read)).toEqual(['issued']);
    expect(linked()[2]).toBeNull();
    expect(mocks.softDelete).toHaveBeenCalledWith(expect.anything(), FILE);
  });

  it('what the service refuses stores no byte, and a link that missed leaves no file behind', async () => {
    const refused = new NotFoundError('purchase order not found');
    mocks.loadFor.mockRejectedValueOnce(refused);
    await expect(files.fileSignedCopy(buyer(), ORDER, { version: 7 }, binary)).rejects.toBe(
      refused,
    );
    expect(mocks.upload).not.toHaveBeenCalled();

    // A cancel landed between: the act judged again answers, and the file goes.
    const overtaken = new StaleDocumentError();
    mocks.linkSignedCopy.mockResolvedValue(null);
    mocks.loadFor
      .mockResolvedValueOnce({ before: order(), scope: SCOPE })
      .mockRejectedValue(overtaken);
    await expect(files.fileSignedCopy(buyer(), ORDER, { version: 7 }, binary)).rejects.toBe(
      overtaken,
    );
    expect(mocks.softDelete).toHaveBeenCalledWith(expect.anything(), FILE);
    expect(mocks.audited).not.toHaveBeenCalled();
  });

  it('a link that missed is judged again as the act it was: a filing where one may be filed, a withdrawal where one may be withdrawn', async () => {
    mocks.linkSignedCopy.mockResolvedValue(null);
    mocks.loadFor.mockResolvedValue({ before: order('issued', FILE), scope: SCOPE });
    const judgedAgain = async (act: () => Promise<unknown>) => {
      mocks.loadFor.mockClear();
      await expect(act()).rejects.toMatchObject({ code: 'STALE_DOCUMENT' });
      const statuses = mocks.loadFor.mock.calls[1]?.[1] as Record<string, boolean>;
      return from({ version: 7, from: statuses });
    };
    expect(
      await judgedAgain(() => files.fileSignedCopy(buyer(), ORDER, { version: 7 }, binary)),
    ).toEqual(['issued', 'closed']);
    expect(
      await judgedAgain(() => files.withdrawSignedCopy(buyer(), ORDER, { version: 7 })),
    ).toEqual(['issued']);
  });

  it('is read by whoever may open the order, whatever became of it, through the scan-gated read', async () => {
    const buffer = Buffer.from('pdf');
    mocks.readBuffer.mockResolvedValue({ doc: { status: 'active', mime: binary.mime }, buffer });
    mocks.get.mockResolvedValue(order('cancelled', FILE));
    const reader = ctx({ [APPROVE]: 'branch' });
    expect(await files.readSignedCopy(reader, ORDER)).toEqual({
      buffer,
      mime: 'application/pdf',
      fileName: 'أمر موقع.pdf',
    });
    expect(mocks.get).toHaveBeenCalledWith(ORDER, reader);
    expect(mocks.readBuffer).toHaveBeenCalledWith(reader, FILE);
    mocks.get.mockResolvedValue(order('issued'));
    await expect(files.readSignedCopy(reader, ORDER)).rejects.toBeInstanceOf(NotFoundError);
  });

  it('shows its scan state on the record, and none for an empty slot, unasked', async () => {
    mocks.statesOf.mockResolvedValue(state({ scanStatus: 'pending' }));
    expect(await files.signedCopyScan(order('issued', FILE))).toBe('pending');
    mocks.statesOf.mockClear();
    expect(await files.signedCopyScan(order())).toBeNull();
    expect(mocks.statesOf).not.toHaveBeenCalled();
  });
});
