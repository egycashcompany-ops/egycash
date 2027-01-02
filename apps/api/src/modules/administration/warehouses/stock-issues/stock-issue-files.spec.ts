// An issue's one file (P6 plan §4.3, §12.1; design §11.4; ADR-023): its paper as the recipient signed it. The
// authorizer: a read is the record's own; a write and a delete ask `.create` over the store's branch, and what
// each may touch is a table of the status and of the file, whichever door asks. The host it gives the shared
// flow: its literal pair, and the one status it is judged and written from. The flow itself is
// `rfq-files.spec.ts`'s to prove. Files, the service and the repository mocked: no database.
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
import type { AdministrationStockIssueDoc } from './stock-issue.model';

const mocks = vi.hoisted(() => ({
  findById: vi.fn(),
  linkSignedCopy: vi.fn(),
  ready: vi.fn(),
  loadFor: vi.fn(),
  readable: vi.fn(),
  signed: vi.fn(),
  statesOf: vi.fn(),
  listVersions: vi.fn(),
  readBuffer: vi.fn(),
  upload: vi.fn(),
  replace: vi.fn(),
  softDelete: vi.fn(),
  ensure: vi.fn(),
}));

vi.mock('./stock-issue.repository', () => ({
  administrationStockIssueRepository: {
    findById: mocks.findById,
    linkSignedCopy: mocks.linkSignedCopy,
    ensureCollection: mocks.ready,
  },
}));
vi.mock('./stock-issue.service', () => ({
  administrationStockIssueService: { loadFor: mocks.loadFor, readable: mocks.readable },
}));
vi.mock('./stock-issue-audit', () => ({ auditStockIssueSignedCopy: mocks.signed }));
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

const { administrationStockIssueSignedCopy: signedCopy, stockIssueFileAuthorizer } =
  await import('./stock-issue-files');

const VIEW = 'administrationStockIssue.view';
const CREATE = 'administrationStockIssue.create';
const KEEPER = '64a0000000000000000000aa';
const BRANCH = '64a000000000000000000001';
const OTHER_BRANCH = '64a000000000000000000002';
const ISSUE = '64a0000000000000000000f1';
const CATEGORY = '64a0000000000000000000c0';
const STRAY = '64a0000000000000000000e2';
const COPY = '64a0000000000000000000e3';
const NEWER = '64a0000000000000000000e4';
const FILED_AT = new Date('2027-01-02T08:00:00.000Z');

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

/** What its file reads of an issue: its place, its status, its version and its signed copy. */
const stockIssue = (
  status: AdministrationPostingStatus = 'posted',
  version = 3,
  copy: string | null = null,
): AdministrationStockIssueDoc =>
  ({
    _id: new Types.ObjectId(ISSUE),
    branchId: new Types.ObjectId(BRANCH),
    status,
    __v: version,
    signedCopy: copy === null ? null : copyOf(copy),
  }) as unknown as AdministrationStockIssueDoc;
const SCOPE = { scope: 'branch', branchId: BRANCH } as unknown as ScopeSelector;

beforeEach(() => {
  vi.resetAllMocks();
  mocks.findById.mockResolvedValue(stockIssue());
  mocks.ensure.mockResolvedValue({ _id: new Types.ObjectId(CATEGORY) });
  mocks.loadFor.mockResolvedValue({ before: stockIssue(), scope: SCOPE });
  mocks.ready.mockResolvedValue(undefined);
  mocks.softDelete.mockResolvedValue(undefined);
});

describe('the authorizer (P6 plan §4.3)', () => {
  /** Null names no file: an upload's write, or a delete that does not say which file it is about. */
  const ask = (
    who: AuthContext,
    intent: 'read' | 'write' | 'delete',
    fileId: string | null = null,
  ) =>
    stockIssueFileAuthorizer.authorize({
      ctx: who,
      entityId: ISSUE,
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
      mocks.findById.mockResolvedValue(stockIssue(status, 3, named));
      if (await ask(keeper(), intent, fileId)) allowed.push(status);
    }
    return allowed;
  };

  it('answers for this document, and is asked a delete apart from a write', () => {
    expect(stockIssueFileAuthorizer.entityType).toBe('stockIssue');
    expect(stockIssueFileAuthorizer.understandsDelete).toBe(true);
  });

  it('a read is the record’s own, in every status', async () => {
    const reader = ctx({ [VIEW]: 'branch' });
    mocks.readable.mockResolvedValueOnce(stockIssue('posted')).mockResolvedValueOnce(null);
    expect(await ask(reader, 'read')).toBe(true);
    expect(await ask(reader, 'read')).toBe(false);
    expect(mocks.readable).toHaveBeenCalledWith(ISSUE, reader);
    expect(mocks.findById).not.toHaveBeenCalled();
  });

  it('writes a file once it is posted alone: nothing is filed under an issue that has given nothing out', async () => {
    // An upload, a file it does not name, and the linked copy's own next version.
    for (const fileId of [null, STRAY, COPY]) {
      expect(await allowedIn('write', fileId), String(fileId)).toEqual(['posted']);
    }
    // The first copy is let in where there is none yet.
    expect(await allowedIn('write', null, null)).toEqual(['posted']);
  });

  it('deletes what it does not name at any time, and the linked copy never', async () => {
    // An upload that another act overtook is taken back.
    expect(await allowedIn('delete', STRAY)).toEqual([...ADMINISTRATION_POSTING_STATUSES]);
    // The copy, where a posted one names it; and just withdrawn, it is a file that nothing names.
    expect(await allowedIn('delete', COPY)).toEqual(['draft', 'cancelled']);
    expect(await allowedIn('delete', COPY, null)).toEqual([...ADMINISTRATION_POSTING_STATUSES]);
    // A delete that does not say which file it is about is not known to be a stray's.
    expect(await allowedIn('delete', null)).toEqual([]);
  });

  it('a write and a delete ask `.create`, over the store’s own branch', async () => {
    for (const intent of ['write', 'delete'] as const) {
      mocks.findById.mockClear();
      const may = (who: AuthContext) => ask(who, intent, STRAY);
      expect(await may(ctx({ [VIEW]: 'organization' })), 'the reader’s key').toBe(false);
      expect(await may(ctx({ [CREATE]: 'department' })), 'a department’s').toBe(false);
      expect(await may(ctx({ [CREATE]: 'branch' }, OTHER_BRANCH))).toBe(false);
      expect(await may(ctx({ [CREATE]: 'organization' }, OTHER_BRANCH))).toBe(true);
      const asked = mocks.findById.mock.calls.map(
        (call) => (call[1] as { scope: DataScope }).scope,
      );
      expect(asked).toEqual(['own', 'department', 'branch', 'organization']);
    }
    mocks.findById.mockResolvedValue(null);
    expect(await ask(keeper(), 'write'), 'denied, not thrown').toBe(false);
  });
});

describe('its paper, signed (P6 plan §4.3)', () => {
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
  const file = (who = keeper()) => signedCopy.file(who, ISSUE, { version: 3 }, binary);
  const withdraw = () => signedCopy.withdraw(keeper(), ISSUE, { version: 3 });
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
    mocks.loadFor.mockResolvedValue({ before: stockIssue('posted'), scope: SCOPE });
    mocks.upload.mockResolvedValue(stored(COPY));
    mocks.replace.mockResolvedValue(stored(NEWER));
    mocks.statesOf.mockResolvedValue(state());
  });

  it('is judged under `.create` from posted alone, filed under the issue, linked at the version it was judged at, and audited, in that order', async () => {
    const steps: string[] = [];
    const step = (name: string, answer?: unknown) => async () => {
      steps.push(name);
      return answer;
    };
    const before = stockIssue('posted');
    const after = stockIssue('posted', 4, COPY);
    mocks.loadFor.mockImplementation(step('judged', { before, scope: SCOPE }));
    mocks.ready.mockImplementation(step('ready'));
    mocks.upload.mockImplementation(step('stored', stored(COPY)));
    // Where a race's other act lands: once the bytes are stored, before the link.
    setAdministrationHookForTests('stockIssue.signedCopy.beforeWrite', async () => {
      steps.push('hook');
    });
    mocks.linkSignedCopy.mockImplementation(step('linked', after));
    mocks.signed.mockImplementation(step('audited'));
    const who = keeper();
    expect(await file(who)).toBe(after);
    expect(steps).toEqual(['judged', 'ready', 'stored', 'hook', 'linked', 'audited']);
    expect(judged()).toEqual([CREATE, ['posted'], ISSUE, { version: 3 }]);
    expect(mocks.loadFor.mock.calls[0]?.[4]).toBe(who);
    expect(mocks.ensure).toHaveBeenCalledWith(
      expect.objectContaining({ key: 'administration-signed-papers', retentionDays: null }),
    );
    expect(mocks.upload.mock.calls).toEqual([
      [
        who,
        {
          moduleId: 'administration',
          entityType: 'stockIssue',
          entityId: ISSUE,
          categoryId: CATEGORY,
          visibility: 'private',
          tags: [],
        },
        binary,
      ],
    ]);
    expect(linked()).toEqual([ISSUE, 3, ['posted'], copyOf(COPY), KEEPER, SCOPE]);
    expect(mocks.signed.mock.calls).toEqual([[before, after]]);
  });

  it('a later one is a version of the first, and a withdrawal unlinks it, then deletes it', async () => {
    const filed = stockIssue('posted', 3, COPY);
    mocks.loadFor.mockResolvedValue({ before: filed, scope: SCOPE });
    mocks.linkSignedCopy.mockResolvedValue(stockIssue('posted', 4, NEWER));
    await file();
    expect(mocks.replace.mock.calls[0]?.slice(1)).toEqual([COPY, binary]);
    expect(mocks.upload).not.toHaveBeenCalled();
    expect(linked()).toEqual([ISSUE, 3, ['posted'], copyOf(NEWER), KEEPER, SCOPE]);

    for (const mock of [mocks.loadFor, mocks.linkSignedCopy, mocks.signed]) mock.mockClear();
    const without = stockIssue('posted', 4);
    mocks.linkSignedCopy.mockResolvedValue(without);
    expect(await withdraw()).toBe(without);
    expect(judged()).toEqual([CREATE, ['posted'], ISSUE, { version: 3 }]);
    expect(linked()).toEqual([ISSUE, 3, ['posted'], null, KEEPER, SCOPE]);
    expect(mocks.softDelete.mock.calls).toEqual([[keeper(), COPY]]);
    // Files would not delete a file that the issue still names.
    expect(mocks.linkSignedCopy.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.softDelete.mock.invocationCallOrder[0] ?? 0,
    );
    expect(mocks.signed.mock.calls).toEqual([[filed, without]]);
  });

  it('a later one follows the latest that Files has, for a writer who may not read the issue too', async () => {
    // Two later versions at once leave it linked to one that is no longer the latest.
    mocks.loadFor.mockResolvedValue({ before: stockIssue('posted', 3, COPY), scope: SCOPE });
    mocks.linkSignedCopy.mockResolvedValue(stockIssue('posted', 4, NEWER));
    mocks.statesOf.mockResolvedValue(state({ isLatest: false }));
    // As its own read finds it: under `.view`, within what the top bar chose.
    mocks.readable.mockImplementation(async (_id, { permissions, activeBranchId }: AuthContext) =>
      permissions[VIEW] === 'organization' && activeBranchId === null ? stockIssue('posted') : null,
    );
    mocks.listVersions.mockImplementation(async (_id, _scope, who: AuthContext) => {
      const ask = { ctx: who, entityId: ISSUE, intent: 'read' } as const;
      if (!(await stockIssueFileAuthorizer.authorize(ask))) throw new NotFoundError();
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
      .mockResolvedValueOnce({ before: stockIssue('posted'), scope: SCOPE })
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
    expect(await signedCopy.content(reader, stockIssue('posted', 3, COPY))).toEqual({
      buffer,
      mime: 'application/pdf',
      fileName: 'إذن موقّع.pdf',
    });
    expect(mocks.readBuffer.mock.calls).toEqual([[reader, COPY]]);
    mocks.statesOf.mockResolvedValue(state({ scanStatus: 'pending' }));
    expect(await signedCopy.scan(stockIssue('posted', 3, COPY))).toBe('pending');

    mocks.statesOf.mockClear();
    const none = 'this stock issue has no signed copy';
    await expect(signedCopy.content(reader, stockIssue('posted'))).rejects.toThrow(none);
    await expect(withdraw()).rejects.toThrow(none);
    expect(await signedCopy.scan(stockIssue('posted'))).toBeNull();
    for (const never of [mocks.statesOf, mocks.linkSignedCopy, mocks.softDelete, mocks.signed]) {
      expect(never).not.toHaveBeenCalled();
    }
  });
});
