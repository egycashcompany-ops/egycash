// An opening's files (P5 plan §4.3, §12.1; design §11.4; ADR-023; OD-76 A): its evidence, the counted
// sheet. The authorizer: a read is the record's own; a write and a delete ask the openings' key at the
// company's level, and what each may touch is a table of the status and of the file, whichever door asks.
// The host it gives the shared flow: its category, its literal pair, and the draft it is judged and
// written from. The flow itself is `shared/attachments.spec.ts`'s to prove. Files, the service and the
// repository mocked: no database.
import {
  ADMINISTRATION_POSTING_STATUSES,
  type AdministrationPostingStatus,
  type DataScope,
} from '@ecms/contracts';
import { Types } from 'mongoose';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NotFoundError } from '../../../../shared/errors';
import type { AuthContext, ScopeSelector } from '../../../../shared/types';
import type { AdministrationOpeningBalanceDoc } from './opening-balance.model';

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

vi.mock('./opening-balance.repository', () => ({
  administrationOpeningBalanceRepository: {
    findById: mocks.findById,
    pushAttachment: mocks.push,
    pullAttachment: mocks.pull,
    ensureCollection: mocks.ready,
  },
}));
vi.mock('./opening-balance.service', () => ({
  administrationOpeningBalanceService: { loadFor: mocks.loadFor, readable: mocks.readable },
}));
vi.mock('./opening-balance-audit', () => ({
  auditOpeningBalanceAttachmentAdded: mocks.added,
  auditOpeningBalanceAttachmentRemoved: mocks.removed,
}));
vi.mock('../../../../platform/files', () => ({
  fileService: { upload: mocks.upload, softDelete: mocks.softDelete },
  fileCategoryService: { ensure: mocks.ensure },
}));

const { administrationOpeningBalanceAttachments: files, openingBalanceFileAuthorizer } =
  await import('./opening-balance-files');

const VIEW = 'administrationStock.view';
const OPEN = 'administrationStock.openBalance';
const WRITER = '64a0000000000000000000aa';
const BRANCH = '64a000000000000000000001';
const OTHER_BRANCH = '64a000000000000000000002';
const OPENING = '64a0000000000000000000f1';
const CATEGORY = '64a0000000000000000000c0';
const LISTED = '64a0000000000000000000e1';
const STRAY = '64a0000000000000000000e2';
const LINK = new Types.ObjectId('64a0000000000000000000a1');

const ctx = (permissions: Record<string, DataScope>, branchId = BRANCH): AuthContext => ({
  userId: WRITER,
  sessionId: 's',
  branchId,
  departmentId: null,
  sectionId: null,
  locale: 'ar',
  permissions,
  permissionVersion: 1,
  isPrivileged: false,
});
/** Of the central desk, which is of another branch than the store's. */
const writer = (): AuthContext =>
  ctx({ [VIEW]: 'organization', [OPEN]: 'organization' }, OTHER_BRANCH);

/** What the files read of an opening: its place, its status, its version and its list. */
const opening = (
  status: AdministrationPostingStatus = 'draft',
  version = 3,
): AdministrationOpeningBalanceDoc =>
  ({
    _id: new Types.ObjectId(OPENING),
    branchId: new Types.ObjectId(BRANCH),
    status,
    __v: version,
    attachments: [{ attachmentId: LINK, fileId: new Types.ObjectId(LISTED), label: 'محضر الجرد' }],
  }) as unknown as AdministrationOpeningBalanceDoc;
const SCOPE = { scope: 'organization' } as unknown as ScopeSelector;

beforeEach(() => {
  vi.resetAllMocks();
  mocks.findById.mockResolvedValue(opening());
  mocks.ensure.mockResolvedValue({ _id: new Types.ObjectId(CATEGORY) });
  mocks.loadFor.mockResolvedValue({ before: opening(), scope: SCOPE });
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
    openingBalanceFileAuthorizer.authorize({
      ctx: who,
      entityId: OPENING,
      intent,
      ...(fileId === null ? {} : { fileId }),
    });
  /** The statuses in which the act is allowed. */
  const allowedIn = async (intent: 'write' | 'delete', fileId: string | null) => {
    const allowed: string[] = [];
    for (const status of ADMINISTRATION_POSTING_STATUSES) {
      mocks.findById.mockResolvedValue(opening(status));
      if (await ask(writer(), intent, fileId)) allowed.push(status);
    }
    return allowed;
  };

  it('answers for this document, and is asked a delete apart from a write', () => {
    expect(openingBalanceFileAuthorizer.entityType).toBe('openingBalance');
    expect(openingBalanceFileAuthorizer.understandsDelete).toBe(true);
  });

  it('a read is the record’s own, in every status', async () => {
    const reader = ctx({ [VIEW]: 'branch' });
    mocks.readable.mockResolvedValueOnce(opening('posted')).mockResolvedValueOnce(null);
    expect(await ask(reader, 'read')).toBe(true);
    expect(await ask(reader, 'read')).toBe(false);
    expect(mocks.readable).toHaveBeenCalledWith(OPENING, reader);
    expect(mocks.findById).not.toHaveBeenCalled();
  });

  it('writes a file of a draft alone: what was posted keeps the sheet its figures rest on', async () => {
    for (const fileId of [LISTED, STRAY, null]) {
      expect(await allowedIn('write', fileId), String(fileId)).toEqual(['draft']);
    }
  });

  it('deletes a listed file from a draft alone, and what it does not name at any time', async () => {
    expect(await allowedIn('delete', LISTED)).toEqual(['draft']);
    // An upload that a posting or a cancel overtook is taken back.
    expect(await allowedIn('delete', STRAY)).toEqual([...ADMINISTRATION_POSTING_STATUSES]);
    // A delete that does not say which file it is about is not known to be a stray's.
    expect(await allowedIn('delete', null)).toEqual(['draft']);
  });

  it('a write asks the openings’ key at the company’s level, and nothing less (OD-69 A)', async () => {
    for (const intent of ['write', 'delete'] as const) {
      expect(await ask(ctx({ [VIEW]: 'organization' }), intent), 'the reader’s key').toBe(false);
      for (const scope of ['branch', 'department', 'section', 'own'] as const) {
        expect(await ask(ctx({ [OPEN]: scope }), intent), scope).toBe(false);
      }
    }
    expect(mocks.findById, 'and learns nothing of the opening').not.toHaveBeenCalled();
    expect(await ask(writer(), 'write')).toBe(true);
    expect((mocks.findById.mock.calls[0]?.[1] as { scope: DataScope }).scope).toBe('organization');
    mocks.findById.mockResolvedValue(null);
    expect(await ask(writer(), 'write'), 'denied, not thrown').toBe(false);
  });
});

describe('what the opening gives the shared flow', () => {
  const binary = {
    originalName: 'محضر الجرد.pdf',
    mime: 'application/pdf',
    size: 3,
    buffer: Buffer.from('pdf'),
  };
  const link = (version = 3) =>
    files.add(writer(), OPENING, { label: 'محضر الجرد', version }, binary);
  const stored = { _id: new Types.ObjectId(STRAY), mime: 'application/pdf', size: 3 };

  it('files the upload as evidence of the opening, links it at the version, and audits it', async () => {
    const linked = opening('draft', 4);
    mocks.upload.mockResolvedValue(stored);
    mocks.push.mockResolvedValue(linked);
    expect(await link()).toBe(linked);
    expect(mocks.loadFor).toHaveBeenCalledWith(
      OPEN,
      { draft: true, posted: false, cancelled: false },
      OPENING,
      {},
      writer(),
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
      entityType: 'openingBalance',
      entityId: OPENING,
      categoryId: CATEGORY,
      visibility: 'private',
    });
    expect(mocks.push).toHaveBeenCalledWith(
      OPENING,
      3,
      expect.objectContaining({ categoryKey: 'administration-evidence', label: 'محضر الجرد' }),
      WRITER,
      SCOPE,
    );
    expect(mocks.added).toHaveBeenCalledTimes(1);
  });

  it('a posting that landed under the upload is told as what it is, and the upload is taken back', async () => {
    mocks.upload.mockResolvedValue(stored);
    mocks.push.mockResolvedValue(null);
    mocks.findById.mockResolvedValue(opening('posted', 4));
    await expect(link()).rejects.toMatchObject({
      code: 'ADMINISTRATION_INVALID_TRANSITION',
      details: [{ field: 'status', code: 'posted' }],
    });
    expect(mocks.softDelete).toHaveBeenCalledWith(writer(), STRAY);
    expect(mocks.findById).toHaveBeenCalledWith(OPENING, SCOPE);
  });

  it('takes a link off under the version, and a file it does not name is none of its own', async () => {
    const without = opening('draft', 4);
    mocks.pull.mockResolvedValue(without);
    expect(await files.remove(writer(), OPENING, String(LINK), 3)).toBe(without);
    expect(mocks.pull).toHaveBeenCalledWith(OPENING, 3, LINK, WRITER, SCOPE);
    expect(mocks.removed).toHaveBeenCalledTimes(1);
    await expect(files.remove(writer(), OPENING, String(new Types.ObjectId()), 3)).rejects.toThrow(
      'this opening balance has no such file',
    );
  });

  it('reads a file through the record alone', async () => {
    mocks.readable.mockResolvedValue(null);
    await expect(files.read(writer(), OPENING, String(LINK))).rejects.toBeInstanceOf(NotFoundError);
  });
});
