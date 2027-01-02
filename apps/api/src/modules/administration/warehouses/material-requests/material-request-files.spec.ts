// A material request's files (P6 plan §4.3). Who reaches them, in what order a write is refused and how the
// list keeps its files are every request's (`shared/request-attachments.ts`), which the purchase request's
// own spec holds; this one holds what the material request gives that flow: its keys, its record's read, its
// statuses, its literal entity pair and its own writes. The repository, the service, Files and the trail
// mocked.
import {
  ADMINISTRATION_MATERIAL_REQUEST_STATUSES,
  type AdministrationMaterialRequestStatus,
  type DataScope,
} from '@ecms/contracts';
import { Types } from 'mongoose';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ForbiddenError, NotFoundError, StaleDocumentError } from '../../../../shared/errors';
import { type AuthContext } from '../../../../shared/types';
import { type AdministrationMaterialRequestDoc } from './material-request.model';

const mocks = vi.hoisted(() => ({
  get: vi.fn(),
  findById: vi.fn(),
  ready: vi.fn(),
  push: vi.fn(),
  pull: vi.fn(),
  upload: vi.fn(),
  softDelete: vi.fn(),
  ensure: vi.fn(),
  added: vi.fn(),
  removed: vi.fn(),
}));
vi.mock('./material-request.service', () => ({
  administrationMaterialRequestService: { get: mocks.get },
}));
vi.mock('./material-request.repository', () => ({
  administrationMaterialRequestRepository: {
    findById: mocks.findById,
    ensureCollection: mocks.ready,
    pushAttachment: mocks.push,
    pullAttachment: mocks.pull,
  },
}));
vi.mock('../../../../platform/files', () => ({
  fileService: { upload: mocks.upload, softDelete: mocks.softDelete },
  fileCategoryService: { ensure: mocks.ensure },
}));
vi.mock('./material-request-audit', () => ({
  auditMaterialRequestAttachmentAdded: mocks.added,
  auditMaterialRequestAttachmentRemoved: mocks.removed,
}));

const { administrationMaterialRequestAttachments: files, materialRequestFileAuthorizer } =
  await import('./material-request-files');

const VIEW = 'administrationMaterialRequest.view';
const CREATE = 'administrationMaterialRequest.create';
const EDIT = 'administrationMaterialRequest.edit';

const REQUESTER = '64a0000000000000000000aa';
const COLLEAGUE = '64a0000000000000000000ab';
const BRANCH = '64a000000000000000000001';
const COPY = '64a0000000000000000000d1';
const REQUEST = '64a0000000000000000000f1';
const FILE = '64a0000000000000000000e1';

const ctx = (permissions: Record<string, DataScope>, userId = REQUESTER): AuthContext => ({
  userId,
  sessionId: 's',
  branchId: BRANCH,
  departmentId: COPY,
  sectionId: null,
  locale: 'ar',
  permissions,
  permissionVersion: 1,
  isPrivileged: false,
});
/** A department's focal point: reads, files and edits its requests. */
const focal = (userId = REQUESTER) =>
  ctx({ [VIEW]: 'department', [CREATE]: 'department', [EDIT]: 'department' }, userId);

const LISTED = {
  attachmentId: new Types.ObjectId('64a0000000000000000000a1'),
  fileId: new Types.ObjectId(FILE),
  categoryKey: 'administration-request-attachments',
  label: 'مذكرة',
};
const request = (over: object = {}): AdministrationMaterialRequestDoc =>
  ({
    _id: new Types.ObjectId(REQUEST),
    branchId: new Types.ObjectId(BRANCH),
    departmentId: new Types.ObjectId(COPY),
    requesterUserId: new Types.ObjectId(REQUESTER),
    status: 'draft',
    __v: 3,
    attachments: [],
    ...over,
  }) as unknown as AdministrationMaterialRequestDoc;

const ask = (who: AuthContext, intent: 'read' | 'write') =>
  materialRequestFileAuthorizer.authorize({ ctx: who, entityId: REQUEST, intent });
const binary = {
  originalName: 'memo.pdf',
  mime: 'application/pdf',
  size: 4,
  buffer: Buffer.from('%PDF'),
};

beforeEach(() => {
  vi.resetAllMocks();
  mocks.get.mockResolvedValue(request());
  mocks.findById.mockResolvedValue(request());
  mocks.ensure.mockResolvedValue({ _id: new Types.ObjectId() });
  mocks.softDelete.mockResolvedValue(undefined);
  mocks.upload.mockResolvedValue({
    _id: new Types.ObjectId(FILE),
    mime: 'application/pdf',
    size: 4,
  });
});

describe('who reaches them', () => {
  it('reads them as its record is read, by the record’s own read', async () => {
    const reader = ctx({ [VIEW]: 'branch' }, COLLEAGUE);
    expect(await ask(reader, 'read')).toBe(true);
    expect(mocks.get.mock.calls).toEqual([[REQUEST, reader]]);
    mocks.get.mockRejectedValue(new NotFoundError());
    expect(await ask(reader, 'read')).toBe(false);
    expect(mocks.findById).not.toHaveBeenCalled();
  });

  it('writes them by either key that makes the draft, each under its own scope, its requester alone', async () => {
    for (const key of [CREATE, EDIT]) {
      mocks.findById.mockClear();
      expect(await ask(ctx({ [key]: 'department' }), 'write'), key).toBe(true);
      expect(mocks.findById.mock.calls, key).toEqual([
        [REQUEST, expect.objectContaining({ scope: 'department' })],
      ]);
    }
    expect(await ask(focal(COLLEAGUE), 'write')).toBe(false);
    mocks.findById.mockClear();
    expect(await ask(ctx({ [VIEW]: 'organization' }), 'write')).toBe(false);
    expect(mocks.findById, 'a read key asks nothing of a write').not.toHaveBeenCalled();
  });

  it('writes them on a draft alone', async () => {
    const written: AdministrationMaterialRequestStatus[] = [];
    for (const status of ADMINISTRATION_MATERIAL_REQUEST_STATUSES) {
      mocks.findById.mockResolvedValue(request({ status }));
      if (await ask(focal(), 'write')) written.push(status);
    }
    expect(written).toEqual(['draft']);
  });

  it('is asked of a removal through the platform as of a write', () => {
    expect(materialRequestFileAuthorizer.understandsDelete).toBeUndefined();
    expect(materialRequestFileAuthorizer.entityType).toBe('materialRequest');
  });
});

describe('the list', () => {
  const link = (who = focal(), version = 3) =>
    files.add(who, REQUEST, { label: 'مذكرة', version }, binary);

  it('files one under the request, links it under the key’s scope, and audits it', async () => {
    const linked = request({ __v: 4 });
    mocks.push.mockResolvedValue(linked);
    expect(await link()).toBe(linked);
    expect(mocks.ready.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.upload.mock.invocationCallOrder[0] ?? 0,
    );
    expect(mocks.upload.mock.calls[0]?.[1]).toMatchObject({
      moduleId: 'administration',
      entityType: 'materialRequest',
      entityId: REQUEST,
      displayName: 'مذكرة',
      visibility: 'private',
    });
    const [id, version, entry, by, scope] = mocks.push.mock.calls[0] as [
      string,
      number,
      { categoryKey: string; label: string },
      string,
      { scope: DataScope },
    ];
    expect([id, version, by, scope.scope]).toEqual([REQUEST, 3, REQUESTER, 'department']);
    expect(entry).toMatchObject({
      categoryKey: 'administration-request-attachments',
      label: 'مذكرة',
    });
    expect(mocks.added).toHaveBeenCalledWith(linked, entry);
  });

  it('refuses before a byte is stored: not found, a colleague, one sent on, a stale version', async () => {
    mocks.findById.mockResolvedValue(null);
    await expect(link()).rejects.toThrow('material request not found');
    mocks.findById.mockResolvedValue(request());
    await expect(link(focal(COLLEAGUE))).rejects.toBeInstanceOf(ForbiddenError);
    mocks.findById.mockResolvedValue(request({ status: 'pendingApproval', __v: 4 }));
    await expect(link()).rejects.toMatchObject({
      code: 'ADMINISTRATION_INVALID_TRANSITION',
      details: [{ field: 'status', code: 'pendingApproval' }],
    });
    mocks.findById.mockResolvedValue(request());
    await expect(link(focal(), 2)).rejects.toBeInstanceOf(StaleDocumentError);
    expect(mocks.upload).not.toHaveBeenCalled();
    expect(mocks.push).not.toHaveBeenCalled();
  });

  it('withdraws what it stored when the request was sent on meanwhile, and says so', async () => {
    mocks.push.mockResolvedValue(null);
    mocks.findById
      .mockResolvedValueOnce(request())
      .mockResolvedValueOnce(request({ status: 'pendingApproval', __v: 4 }));
    await expect(link()).rejects.toMatchObject({ code: 'ADMINISTRATION_INVALID_TRANSITION' });
    expect(mocks.softDelete).toHaveBeenCalledWith(focal(), FILE);
    expect(mocks.added).not.toHaveBeenCalled();
  });

  it('takes one off under the version and the key’s scope, keeps the file itself, and audits it', async () => {
    mocks.findById.mockResolvedValue(request({ attachments: [LISTED] }));
    const without = request({ __v: 4 });
    mocks.pull.mockResolvedValue(without);
    expect(await files.remove(focal(), REQUEST, String(LISTED.attachmentId), 3)).toBe(without);
    const [id, version, attachmentId, by, scope] = mocks.pull.mock.calls[0] as [
      string,
      number,
      Types.ObjectId,
      string,
      { scope: DataScope },
    ];
    expect([id, version, String(attachmentId), by, scope.scope]).toEqual([
      REQUEST,
      3,
      String(LISTED.attachmentId),
      REQUESTER,
      'department',
    ]);
    expect(mocks.removed).toHaveBeenCalledWith(without, LISTED);
    expect(mocks.softDelete).not.toHaveBeenCalled();
  });
});
