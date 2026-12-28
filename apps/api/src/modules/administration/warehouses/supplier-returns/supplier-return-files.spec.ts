// A return's files (P5 plan §4.3, §12.1; design §11.4; ADR-023): what shows why the goods went back, and its
// form as it was signed. The authorizer: a read is the record's own; a write and a delete ask `.create` over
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
import type { AdministrationSupplierReturnDoc } from './supplier-return.model';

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

vi.mock('./supplier-return.repository', () => ({
  administrationSupplierReturnRepository: {
    findById: mocks.findById,
    pushAttachment: mocks.push,
    pullAttachment: mocks.pull,
    linkSignedCopy: mocks.linkSignedCopy,
    ensureCollection: mocks.ready,
  },
}));
vi.mock('./supplier-return.service', () => ({
  administrationSupplierReturnService: { loadFor: mocks.loadFor, readable: mocks.readable },
}));
vi.mock('./supplier-return-audit', () => ({
  auditSupplierReturnAttachmentAdded: mocks.added,
  auditSupplierReturnAttachmentRemoved: mocks.removed,
  auditSupplierReturnSignedCopy: mocks.signed,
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
  administrationSupplierReturnAttachments: files,
  administrationSupplierReturnSignedCopy: signedCopy,
  supplierReturnFileAuthorizer,
} = await import('./supplier-return-files');

const VIEW = 'administrationSupplierReturn.view';
const CREATE = 'administrationSupplierReturn.create';
const KEEPER = '64a0000000000000000000aa';
const BRANCH = '64a000000000000000000001';
const OTHER_BRANCH = '64a000000000000000000002';
const RETURN = '64a0000000000000000000f1';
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
  fileName: 'مرتجع موقّع.pdf',
  mime: 'application/pdf',
  size: 3,
  uploadedAt: FILED_AT,
});

/** What the files read of a return: its place, its status, its version, its list and its signed copy. */
const supplierReturn = (
  status: AdministrationPostingStatus = 'draft',
  version = 3,
  copy: string | null = null,
): AdministrationSupplierReturnDoc =>
  ({
    _id: new Types.ObjectId(RETURN),
    branchId: new Types.ObjectId(BRANCH),
    status,
    __v: version,
    attachments: [
      { attachmentId: LINK, fileId: new Types.ObjectId(LISTED), label: 'صورة العبوة التالفة' },
    ],
    signedCopy: copy === null ? null : copyOf(copy),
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
  /** The statuses in which the act is allowed; only a posted one names a signed copy. */
  const allowedIn = async (
    intent: 'write' | 'delete',
    fileId: string | null,
    copy: string | null = COPY,
  ) => {
    const allowed: string[] = [];
    for (const status of ADMINISTRATION_POSTING_STATUSES) {
      const named = status === 'posted' ? copy : null;
      mocks.findById.mockResolvedValue(supplierReturn(status, 3, named));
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

describe('its form, signed (P5 plan §4.3)', () => {
  const binary = {
    originalName: 'مرتجع موقّع.pdf',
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
  const file = (who = keeper()) => signedCopy.file(who, RETURN, { version: 3 }, binary);
  const withdraw = () => signedCopy.withdraw(keeper(), RETURN, { version: 3 });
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
    mocks.loadFor.mockResolvedValue({ before: supplierReturn('posted'), scope: SCOPE });
    mocks.upload.mockResolvedValue(stored(COPY));
    mocks.replace.mockResolvedValue(stored(NEWER));
    mocks.statesOf.mockResolvedValue(state());
  });

  it('is judged under `.create` from posted alone, filed under the return, linked at the version it was judged at, and audited, in that order', async () => {
    const steps: string[] = [];
    const step = (name: string, answer?: unknown) => async () => {
      steps.push(name);
      return answer;
    };
    const before = supplierReturn('posted');
    const after = supplierReturn('posted', 4, COPY);
    mocks.loadFor.mockImplementation(step('judged', { before, scope: SCOPE }));
    mocks.ready.mockImplementation(step('ready'));
    mocks.upload.mockImplementation(step('stored', stored(COPY)));
    // Where a race's other act lands: once the bytes are stored, before the link.
    setAdministrationHookForTests('supplierReturn.signedCopy.beforeWrite', async () => {
      steps.push('hook');
    });
    mocks.linkSignedCopy.mockImplementation(step('linked', after));
    mocks.signed.mockImplementation(step('audited'));
    const who = keeper();
    expect(await file(who)).toBe(after);
    expect(steps).toEqual(['judged', 'ready', 'stored', 'hook', 'linked', 'audited']);
    expect(judged()).toEqual([CREATE, ['posted'], RETURN, { version: 3 }]);
    expect(mocks.loadFor.mock.calls[0]?.[4]).toBe(who);
    expect(mocks.ensure).toHaveBeenCalledWith(
      expect.objectContaining({ key: 'administration-signed-papers', retentionDays: null }),
    );
    expect(mocks.upload.mock.calls).toEqual([
      [
        who,
        {
          moduleId: 'administration',
          entityType: 'supplierReturn',
          entityId: RETURN,
          categoryId: CATEGORY,
          visibility: 'private',
          tags: [],
        },
        binary,
      ],
    ]);
    expect(linked()).toEqual([RETURN, 3, ['posted'], copyOf(COPY), KEEPER, SCOPE]);
    expect(mocks.signed.mock.calls).toEqual([[before, after]]);
  });

  it('a later one is a version of the first, and a withdrawal unlinks it, then deletes it', async () => {
    const filed = supplierReturn('posted', 3, COPY);
    mocks.loadFor.mockResolvedValue({ before: filed, scope: SCOPE });
    mocks.linkSignedCopy.mockResolvedValue(supplierReturn('posted', 4, NEWER));
    await file();
    expect(mocks.replace.mock.calls[0]?.slice(1)).toEqual([COPY, binary]);
    expect(mocks.upload).not.toHaveBeenCalled();
    expect(linked()).toEqual([RETURN, 3, ['posted'], copyOf(NEWER), KEEPER, SCOPE]);

    for (const mock of [mocks.loadFor, mocks.linkSignedCopy, mocks.signed]) mock.mockClear();
    const without = supplierReturn('posted', 4);
    mocks.linkSignedCopy.mockResolvedValue(without);
    expect(await withdraw()).toBe(without);
    expect(judged()).toEqual([CREATE, ['posted'], RETURN, { version: 3 }]);
    expect(linked()).toEqual([RETURN, 3, ['posted'], null, KEEPER, SCOPE]);
    expect(mocks.softDelete.mock.calls).toEqual([[keeper(), COPY]]);
    // Files would not delete a file that the return still names.
    expect(mocks.linkSignedCopy.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.softDelete.mock.invocationCallOrder[0] ?? 0,
    );
    expect(mocks.signed.mock.calls).toEqual([[filed, without]]);
  });

  it('a later one follows the latest that Files has, for a writer who may not read the return too', async () => {
    // Two later versions at once leave it linked to one that is no longer the latest.
    mocks.loadFor.mockResolvedValue({ before: supplierReturn('posted', 3, COPY), scope: SCOPE });
    mocks.linkSignedCopy.mockResolvedValue(supplierReturn('posted', 4, NEWER));
    mocks.statesOf.mockResolvedValue(state({ isLatest: false }));
    // As its own read finds it: under `.view`, within what the top bar chose.
    mocks.readable.mockImplementation(async (_id, { permissions, activeBranchId }: AuthContext) =>
      permissions[VIEW] === 'organization' && activeBranchId === null
        ? supplierReturn('posted')
        : null,
    );
    mocks.listVersions.mockImplementation(async (_id, _scope, who: AuthContext) => {
      const ask = { ctx: who, entityId: RETURN, intent: 'read' } as const;
      if (!(await supplierReturnFileAuthorizer.authorize(ask))) throw new NotFoundError();
      return [{ _id: new Types.ObjectId(STRAY), isLatest: true, status: 'active' }];
    });
    const writer = { ...ctx({ [CREATE]: 'branch' }), activeBranchId: BRANCH };
    await file(writer);
    // The write itself is asked in their own name.
    expect(mocks.replace.mock.calls).toEqual([[writer, STRAY, binary]]);
  });

  it('one that another act overtook is told as what it is, and its upload is taken back', async () => {
    // As another copy landed under the upload.
    const stale = new StaleDocumentError();
    mocks.linkSignedCopy.mockResolvedValue(null);
    mocks.loadFor
      .mockResolvedValueOnce({ before: supplierReturn('posted'), scope: SCOPE })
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
    expect(await signedCopy.content(reader, supplierReturn('posted', 3, COPY))).toEqual({
      buffer,
      mime: 'application/pdf',
      fileName: 'مرتجع موقّع.pdf',
    });
    expect(mocks.readBuffer.mock.calls).toEqual([[reader, COPY]]);
    mocks.statesOf.mockResolvedValue(state({ scanStatus: 'pending' }));
    expect(await signedCopy.scan(supplierReturn('posted', 3, COPY))).toBe('pending');

    mocks.statesOf.mockClear();
    const none = 'this supplier return has no signed copy';
    await expect(signedCopy.content(reader, supplierReturn('posted'))).rejects.toThrow(none);
    await expect(withdraw()).rejects.toThrow(none);
    expect(await signedCopy.scan(supplierReturn('posted'))).toBeNull();
    for (const never of [mocks.statesOf, mocks.linkSignedCopy, mocks.softDelete, mocks.signed]) {
      expect(never).not.toHaveBeenCalled();
    }
  });
});
