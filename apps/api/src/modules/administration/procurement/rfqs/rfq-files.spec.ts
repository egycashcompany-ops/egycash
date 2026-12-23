// An RFQ's files (P3 plan §4.3, §12.1; design §11.3–§11.5; ADR-023). The authorizer: a read is the
// record's own; a write asks `.edit` over the RFQ's branch while the RFQ is `issued` or
// `evaluating`, and `.award` over it once it is `awarded` (P3.6), with the exposure P3 plan §1.4 item
// 15 accepts pinned as accepted; another branch and a missing RFQ are denied. The check of the file a recording names, one case per problem, on
// states read in the system's name: a lookup that fails fails the request, and an id it does not
// answer is unavailable. The replacement: judged before a byte is stored, from the latest of the
// file's group, and judged again when the RFQ overtook it. A refusal by Files itself, on either way
// in, is answered from the RFQ as it then stands. A file read only through its RFQ. The signed copy's
// slot (P3.6): filed, filed again and withdrawn, each refusal before a byte is stored, and what
// becomes of a file whose link did not land. Files, the quotations and the repository mocked: no
// database.
import {
  ErrorCodes,
  type AdministrationQuotationStatus,
  type AdministrationRfqStatus,
  type DataScope,
} from '@ecms/contracts';
import { Types } from 'mongoose';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  AppError,
  BusinessRuleError,
  ForbiddenError,
  NotFoundError,
  StaleDocumentError,
} from '../../../../shared/errors';
import { type AuthContext, type ScopeSelector } from '../../../../shared/types';
import type * as quotationsFeature from '../quotations/index';
import { type AdministrationRfqDoc } from './rfq.model';

const mocks = vi.hoisted(() => ({
  findById: vi.fn(),
  touch: vi.fn(),
  linkSignedCopy: vi.fn(),
  signedCopyAudited: vi.fn(),
  softDelete: vi.fn(),
  inRfq: vi.fn(),
  linkFile: vi.fn(),
  edited: vi.fn(),
  statesOf: vi.fn(),
  listVersions: vi.fn(),
  upload: vi.fn(),
  replace: vi.fn(),
  readBuffer: vi.fn(),
  ensure: vi.fn(),
  session: { id: 'the transaction' },
}));

vi.mock('./rfq.repository', () => ({
  administrationRfqRepository: {
    findById: mocks.findById,
    touch: mocks.touch,
    linkSignedCopy: mocks.linkSignedCopy,
    ensureCollection: async () => undefined,
  },
}));
vi.mock('./rfq-audit', () => ({ auditRfqSignedCopy: mocks.signedCopyAudited }));
// The rules are the feature's own; its writes and its trail are not.
vi.mock('../quotations/index', async (original) => ({
  ...(await original<typeof quotationsFeature>()),
  administrationQuotationService: {
    inRfq: mocks.inRfq,
    linkFile: mocks.linkFile,
    ready: async () => undefined,
  },
  auditQuotationEdited: mocks.edited,
}));
vi.mock('../../../../platform/files', () => ({
  fileService: {
    statesOf: mocks.statesOf,
    listVersions: mocks.listVersions,
    upload: mocks.upload,
    replace: mocks.replace,
    softDelete: mocks.softDelete,
    readEntityOwnedBuffer: mocks.readBuffer,
  },
  fileCategoryService: { ensure: mocks.ensure },
}));
vi.mock('../../../../platform/kernel/unit-of-work', () => ({
  unitOfWork: async (work: (session: unknown) => Promise<unknown>) => work(mocks.session),
}));

const { administrationRfqFiles: files, rfqFileAuthorizer } = await import('./rfq-files');

type AdministrationQuotationDoc = quotationsFeature.AdministrationQuotationDoc;

const VIEW = 'administrationRfq.view';
const EDIT = 'administrationRfq.edit';
const AWARD = 'administrationRfq.award';

const BUYER = '64a0000000000000000000aa';
const BRANCH = '64a000000000000000000001';
const OTHER_BRANCH = '64a000000000000000000002';
const RFQ = '64a0000000000000000000f1';
const QUOTATION = '64a0000000000000000000d1';
const CATEGORY = '64a0000000000000000000c0';
const FILE = '64a0000000000000000000e1';
const NEWER = '64a0000000000000000000e2';
const NEWEST = '64a0000000000000000000e3';
const UPLOADED_AT = new Date('2026-12-22T08:00:00.000Z');

/** Someone signed in at a branch, holding `permissions`. */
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
const buyer = (): AuthContext => ctx({ [VIEW]: 'branch', [EDIT]: 'branch' });

/** The RFQ carries only what the files read: its place, its status and its version. */
const rfq = (status: AdministrationRfqStatus = 'issued'): AdministrationRfqDoc =>
  ({
    _id: new Types.ObjectId(RFQ),
    branchId: new Types.ObjectId(BRANCH),
    status,
    __v: 7,
  }) as unknown as AdministrationRfqDoc;

const quotation = (
  status: AdministrationQuotationStatus = 'received',
  fileId = FILE,
): AdministrationQuotationDoc =>
  ({
    _id: new Types.ObjectId(QUOTATION),
    status,
    __v: 3,
    quotationFile: { fileId: new Types.ObjectId(fileId), fileName: 'عرض السعر.pdf' },
  }) as unknown as AdministrationQuotationDoc;

/** A healthy file of the RFQ, in the quotations' category, as Files answers its state. */
const state = (over: Record<string, unknown> = {}) => ({
  entityRef: { moduleId: 'administration', entityType: 'rfq', entityId: RFQ },
  categoryId: CATEGORY,
  isLatest: true,
  status: 'active',
  scanStatus: 'clean',
  originalName: 'عرض السعر.pdf',
  mime: 'application/pdf',
  size: 12,
  uploadedAt: UPLOADED_AT,
  ...over,
});
const answers = (states: Record<string, ReturnType<typeof state>>) =>
  mocks.statesOf.mockResolvedValue(new Map(Object.entries(states)));

const binary = {
  originalName: 'عرض معدل.pdf',
  mime: 'application/pdf',
  size: 3,
  buffer: Buffer.from('pdf'),
};
/** What Files answers for a stored version. */
const storedFile = (id: string) => ({
  _id: new Types.ObjectId(id),
  originalName: binary.originalName,
  mime: binary.mime,
  size: binary.size,
  uploadedAt: UPLOADED_AT,
});

/** An error's code and its first detail, as the caller reads them. */
const said = async (work: Promise<unknown>): Promise<string> => {
  try {
    await work;
    return 'no refusal';
  } catch (error) {
    if (!(error instanceof AppError)) throw error;
    const [detail] = error.details ?? [];
    return detail === undefined ? error.code : `${error.code} ${detail.field ?? ''}:${detail.code}`;
  }
};
const INVALID = ErrorCodes.ADMINISTRATION_INVALID_TRANSITION;
const BLOCKED = ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED;

beforeEach(() => {
  vi.resetAllMocks();
  mocks.findById.mockResolvedValue(rfq());
  mocks.inRfq.mockResolvedValue(quotation());
  mocks.touch.mockResolvedValue(true);
  mocks.ensure.mockResolvedValue({ _id: new Types.ObjectId(CATEGORY) });
  answers({ [FILE]: state() });
});

describe('the authorizer (P3 plan §4.3)', () => {
  const ask = (who: AuthContext, intent: 'read' | 'write') =>
    rfqFileAuthorizer.authorize({ ctx: who, entityId: RFQ, intent });
  /** The selector each `findById` was asked under. */
  const asked = () => mocks.findById.mock.calls.map((call) => call[1] as { scope: DataScope });

  it('a read is the record’s own read: under `.view`’s scope, in every status', async () => {
    for (const status of ['draft', 'issued', 'evaluating', 'awarded', 'cancelled'] as const) {
      mocks.findById.mockResolvedValue(rfq(status));
      expect(await ask(ctx({ [VIEW]: 'department' }), 'read'), status).toBe(true);
    }
    expect(new Set(asked().map((selector) => selector.scope))).toEqual(new Set(['department']));
  });

  it('a write asks `.edit` over the RFQ’s branch, while it is issued or evaluating', async () => {
    const allowed: string[] = [];
    for (const status of ['draft', 'issued', 'evaluating', 'awarded', 'cancelled'] as const) {
      mocks.findById.mockResolvedValue(rfq(status));
      if (await ask(ctx({ [EDIT]: 'branch' }), 'write')) allowed.push(status);
    }
    expect(allowed).toEqual(['issued', 'evaluating']);
    // The first question is `.edit`'s; the award's is asked where it said no, and nobody holds it here.
    expect(new Set(asked().map((selector) => selector.scope))).toEqual(new Set(['branch', 'own']));
  });

  it('or asks `.award` over it, once it is awarded and never before (P3.6)', async () => {
    const allowed: string[] = [];
    for (const status of ['draft', 'issued', 'evaluating', 'awarded', 'cancelled'] as const) {
      // The key not held finds nothing, as a real read under its selector does.
      mocks.findById.mockImplementation(async (_id, selector: { scope: DataScope }) =>
        selector.scope === 'own' ? null : rfq(status),
      );
      if (await ask(ctx({ [AWARD]: 'branch' }), 'write')) allowed.push(status);
    }
    expect(allowed).toEqual(['awarded']);
    // One that only reads there writes nothing, and neither does the officer who never awards.
    mocks.findById.mockResolvedValue(rfq('awarded'));
    expect(await ask(ctx({ [AWARD]: 'department' }), 'write')).toBe(false);
    mocks.findById.mockImplementation(async (_id, selector: { scope: DataScope }) =>
      selector.scope === 'own' ? null : rfq('awarded'),
    );
    expect(await ask(buyer(), 'write')).toBe(false);
  });

  it('accepted, and pinned as such: while evaluating it allows a write on a healthy file too (§1.4 item 15)', async () => {
    // It is asked about the RFQ and never told which file, so it cannot see what the module's own
    // route refuses (`quotationFile` · `frozen`, below). Only `.edit` beside the platform's own
    // file keys gets here, which no bundle of the module holds, and Files audits the act.
    mocks.findById.mockResolvedValue(rfq('evaluating'));
    expect(await ask(buyer(), 'write')).toBe(true);
    expect(mocks.statesOf, 'no file is looked at').not.toHaveBeenCalled();
    // And after the award, of a quotation's file as of the signed copy, by `.award`.
    mocks.findById.mockResolvedValue(rfq('awarded'));
    expect(await ask(ctx({ [AWARD]: 'branch' }), 'write')).toBe(true);
    expect(mocks.statesOf, 'nor here').not.toHaveBeenCalled();
  });

  it('denies a write key that only reads there, and a read key', async () => {
    // A department grant finds its branch's RFQ and writes none (design §7.2).
    expect(await ask(ctx({ [EDIT]: 'department' }), 'write')).toBe(false);
    mocks.findById.mockImplementation(async (_id, selector: { scope: DataScope }) =>
      selector.scope === 'own' ? null : rfq(),
    );
    expect(await ask(ctx({ [VIEW]: 'organization' }), 'write')).toBe(false);
  });

  it('denies another branch’s caller and a missing RFQ, rather than throwing', async () => {
    mocks.findById.mockResolvedValue(null);
    const elsewhere = ctx({ [VIEW]: 'branch', [EDIT]: 'branch' }, OTHER_BRANCH);
    expect(await ask(elsewhere, 'read')).toBe(false);
    expect(await ask(elsewhere, 'write')).toBe(false);
    expect(asked().map((selector) => selector.scope)).toEqual(['branch', 'branch', 'own']);
  });

  it('claims `rfq`, and does not opt into the delete intent: a removal is asked as a write', () => {
    expect(rfqFileAuthorizer.entityType).toBe('rfq');
    expect(rfqFileAuthorizer.understandsDelete).toBeUndefined();
  });
});

describe('the file a recording names (P3 plan §4.3)', () => {
  it('links a healthy one with Files’ own facts, never the body’s', async () => {
    expect(await files.check(RFQ, FILE.toUpperCase())).toEqual({
      problem: null,
      link: {
        fileId: new Types.ObjectId(FILE),
        fileName: 'عرض السعر.pdf',
        mime: 'application/pdf',
        size: 12,
        uploadedAt: UPLOADED_AT,
      },
    });
    expect(mocks.statesOf).toHaveBeenCalledWith([FILE]);
  });

  it('passes one still being scanned (OD-76 A)', async () => {
    answers({ [FILE]: state({ scanStatus: 'pending' }) });
    expect((await files.check(RFQ, FILE)).problem).toBeNull();
  });

  it.each([
    [
      'another RFQ’s',
      { entityRef: { moduleId: 'administration', entityType: 'rfq', entityId: QUOTATION } },
      'wrongFile',
    ],
    [
      'another kind of record’s, under the same id',
      { entityRef: { moduleId: 'administration', entityType: 'supplier', entityId: RFQ } },
      'wrongFile',
    ],
    [
      'another module’s, under the same id',
      { entityRef: { moduleId: 'fleet', entityType: 'rfq', entityId: RFQ } },
      'wrongFile',
    ],
    ['another category’s', { categoryId: '64a0000000000000000000c9' }, 'wrongFile'],
    ['a version since replaced', { isLatest: false }, 'wrongFile'],
    ['archived', { status: 'archived' }, 'fileUnavailable'],
    ['found infected', { scanStatus: 'blocked' }, 'fileBlocked'],
  ] as const)('refuses one %s', async (_case, over, problem) => {
    answers({ [FILE]: state(over) });
    expect(await files.check(RFQ, FILE)).toEqual({ link: null, problem });
  });

  it('an id Files does not answer is unavailable: deleted, or never there', async () => {
    answers({});
    expect(await files.check(RFQ, FILE)).toEqual({ link: null, problem: 'fileUnavailable' });
  });

  it('a lookup that fails fails the request: an offer is never refused, or dropped, for a slow moment', async () => {
    const slow = new Error('files did not answer');
    mocks.statesOf.mockRejectedValue(slow);
    await expect(files.check(RFQ, FILE)).rejects.toBe(slow);
    await expect(files.scanStates([quotation()])).rejects.toBe(slow);
    await expect(files.replace(buyer(), RFQ, QUOTATION, { version: 3 }, binary)).rejects.toBe(slow);
    expect(mocks.replace).not.toHaveBeenCalled();
  });
});

describe('uploading a quotation’s file', () => {
  it('files it under the RFQ, in the quotations’ category, and answers what a recording may name', async () => {
    mocks.upload.mockResolvedValue(storedFile(FILE));
    expect(await files.upload(buyer(), RFQ, binary)).toEqual({
      fileId: FILE,
      fileName: 'عرض معدل.pdf',
      mime: 'application/pdf',
      size: 3,
    });
    expect(mocks.upload.mock.calls[0]?.slice(1)).toEqual([
      {
        moduleId: 'administration',
        entityType: 'rfq',
        entityId: RFQ,
        categoryId: CATEGORY,
        visibility: 'private',
        tags: [],
      },
      binary,
    ]);
    expect(mocks.edited, 'no row of the module’s: Files writes its own').not.toHaveBeenCalled();
  });

  it('answers every refusal of the RFQ before a byte is stored', async () => {
    mocks.findById.mockResolvedValueOnce(null);
    await expect(files.upload(buyer(), RFQ, binary)).rejects.toBeInstanceOf(NotFoundError);
    await expect(files.upload(ctx({ [EDIT]: 'department' }), RFQ, binary)).rejects.toBeInstanceOf(
      ForbiddenError,
    );
    for (const status of ['draft', 'evaluating', 'awarded', 'cancelled'] as const) {
      mocks.findById.mockResolvedValue(rfq(status));
      expect(await said(files.upload(buyer(), RFQ, binary))).toBe(`${INVALID} status:${status}`);
    }
    expect(mocks.upload).not.toHaveBeenCalled();
  });

  it('ensures the category again, once, when an operator removed it since', async () => {
    mocks.upload
      .mockRejectedValueOnce(new NotFoundError('file category not found'))
      .mockResolvedValueOnce(storedFile(FILE));
    await files.upload(buyer(), RFQ, binary);
    expect(mocks.ensure).toHaveBeenCalledTimes(1);
    expect(mocks.upload).toHaveBeenCalledTimes(2);
    // Any other refusal is the upload's own answer.
    const refused = new AppError(ErrorCodes.FILE_TYPE_NOT_ALLOWED, 422, 'not a PDF');
    mocks.upload.mockRejectedValue(refused);
    await expect(files.upload(buyer(), RFQ, binary)).rejects.toBe(refused);
  });

  it('a cancel that lands before Files is asked answers its status, not Files’ bare 403', async () => {
    const forbidden = new ForbiddenError();
    mocks.upload.mockRejectedValue(forbidden);
    mocks.findById.mockResolvedValueOnce(rfq()).mockResolvedValue(rfq('cancelled'));
    expect(await said(files.upload(buyer(), RFQ, binary))).toBe(`${INVALID} status:cancelled`);
    // Still open when judged again: the refusal is Files' own, as when its authorizer is slow.
    mocks.findById.mockResolvedValue(rfq());
    await expect(files.upload(buyer(), RFQ, binary)).rejects.toBe(forbidden);
  });
});

describe('replacing a quotation’s file (P3 plan §4.2)', () => {
  const replace = (version = 3) => files.replace(buyer(), RFQ, QUOTATION, { version }, binary);
  const replaced = quotation('received', NEWER);

  beforeEach(() => {
    mocks.replace.mockResolvedValue(storedFile(NEWER));
    mocks.linkFile.mockResolvedValue(replaced);
  });

  it('stores the new version, then links it behind the RFQ, in the status it was judged in', async () => {
    expect(await replace()).toBe(replaced);
    expect(mocks.replace.mock.calls[0]?.slice(1)).toEqual([FILE, binary]);
    const touch = mocks.touch.mock.calls[0];
    expect(touch?.[0]).toBe(RFQ);
    expect(touch?.[1]).toEqual(['issued']);
    expect((touch?.[2] as { scope: DataScope }).scope).toBe('branch');
    expect(touch?.[3]).toBe(mocks.session);
    expect(mocks.linkFile).toHaveBeenCalledWith(
      quotation(),
      {
        fileId: new Types.ObjectId(NEWER),
        fileName: 'عرض معدل.pdf',
        mime: 'application/pdf',
        size: 3,
        uploadedAt: UPLOADED_AT,
      },
      BUYER,
      mocks.session,
    );
    expect(mocks.edited).toHaveBeenCalledWith(quotation(), replaced);
  });

  it('while evaluating, a healthy file is frozen and one found infected is replaced', async () => {
    mocks.findById.mockResolvedValue(rfq('evaluating'));
    expect(await said(replace())).toBe(`${BLOCKED} quotationFile:frozen`);
    answers({ [FILE]: state({ scanStatus: 'pending' }) });
    expect(await said(replace())).toBe(`${BLOCKED} quotationFile:frozen`);
    // An archived one is restored in Files, or its quotation withdrawn (P3 plan §4.3).
    answers({ [FILE]: state({ status: 'archived', scanStatus: 'blocked' }) });
    expect(await said(replace())).toBe(`${BLOCKED} quotationFile:frozen`);
    expect(mocks.replace).not.toHaveBeenCalled();

    answers({ [FILE]: state({ scanStatus: 'blocked' }) });
    expect(await replace()).toBe(replaced);
    expect(mocks.touch.mock.calls[0]?.[1]).toEqual(['evaluating']);
  });

  it('is refused in the plan’s order, each before a byte is stored', async () => {
    mocks.inRfq.mockRejectedValueOnce(new NotFoundError('this RFQ has no such quotation'));
    await expect(replace()).rejects.toBeInstanceOf(NotFoundError);
    // The RFQ's status first, then the quotation's, then the version.
    mocks.findById.mockResolvedValue(rfq('cancelled'));
    mocks.inRfq.mockResolvedValue(quotation('withdrawn'));
    expect(await said(replace(9))).toBe(`${INVALID} status:cancelled`);
    mocks.findById.mockResolvedValue(rfq());
    expect(await said(replace(9))).toBe(`${INVALID} status:withdrawn`);
    mocks.inRfq.mockResolvedValue(quotation());
    await expect(replace(9)).rejects.toBeInstanceOf(StaleDocumentError);
    expect(mocks.replace).not.toHaveBeenCalled();
  });

  it('starts from the group’s latest when the linked one is not: after a replacement that missed', async () => {
    answers({ [FILE]: state({ isLatest: false }) });
    mocks.listVersions.mockResolvedValue([
      { _id: new Types.ObjectId(NEWEST), isLatest: true, status: 'active' },
      { _id: new Types.ObjectId(FILE), isLatest: false, status: 'active' },
    ]);
    await replace();
    expect(mocks.replace.mock.calls[0]?.[1]).toBe(NEWEST);
  });

  it('a file archived or deleted since, or whose group’s latest is, takes no new version: fileUnavailable', async () => {
    const unavailable = `${BLOCKED} quotationFile:fileUnavailable`;
    answers({ [FILE]: state({ status: 'archived' }) });
    expect(await said(replace())).toBe(unavailable);
    answers({});
    expect(await said(replace())).toBe(unavailable);

    answers({ [FILE]: state({ isLatest: false }) });
    const older = { _id: new Types.ObjectId(FILE), isLatest: false, status: 'active' };
    mocks.listVersions.mockResolvedValue([
      { _id: new Types.ObjectId(NEWEST), isLatest: true, status: 'archived' },
      older,
    ]);
    expect(await said(replace())).toBe(unavailable);
    // Files lists no deleted version, so nothing it answers is the latest.
    mocks.listVersions.mockResolvedValue([older]);
    expect(await said(replace())).toBe(unavailable);
    expect(mocks.replace, 'nothing reaches Files').not.toHaveBeenCalled();
  });

  it('a refusal by Files is answered from the act judged again, and stands when it is still allowed', async () => {
    const forbidden = new ForbiddenError();
    mocks.replace.mockRejectedValue(forbidden);
    // A cancel landed first: its authorizer refused, and the buyer lacks no key.
    mocks.findById.mockResolvedValueOnce(rfq()).mockResolvedValue(rfq('cancelled'));
    expect(await said(replace())).toBe(`${INVALID} status:cancelled`);
    // A withdrawal did, or another replacement.
    mocks.findById.mockResolvedValue(rfq());
    mocks.inRfq.mockResolvedValueOnce(quotation()).mockResolvedValue(quotation('withdrawn'));
    expect(await said(replace())).toBe(`${INVALID} status:withdrawn`);
    mocks.inRfq.mockResolvedValue(quotation());
    await expect(replace()).rejects.toBe(forbidden);
    // A fault is no refusal, and is not judged.
    const fault = new Error('the store is down');
    mocks.replace.mockRejectedValue(fault);
    mocks.findById.mockResolvedValueOnce(rfq()).mockResolvedValue(rfq('cancelled'));
    await expect(replace()).rejects.toBe(fault);
    expect(mocks.touch).not.toHaveBeenCalled();
  });

  it('a close that lands after the file is stored freezes a healthy one: nothing linked, no row', async () => {
    mocks.touch.mockResolvedValue(false);
    mocks.findById.mockResolvedValueOnce(rfq()).mockResolvedValue(rfq('evaluating'));
    expect(await said(replace())).toBe(`${BLOCKED} quotationFile:frozen`);
    expect(mocks.replace, 'the version stays in Files as history').toHaveBeenCalledTimes(1);
    expect(mocks.linkFile).not.toHaveBeenCalled();
    expect(mocks.edited).not.toHaveBeenCalled();
  });

  it('a blocked file whose RFQ moved on is asked again (409)', async () => {
    answers({ [FILE]: state({ scanStatus: 'blocked' }) });
    mocks.touch.mockResolvedValue(false);
    mocks.findById.mockResolvedValueOnce(rfq()).mockResolvedValue(rfq('evaluating'));
    await expect(replace()).rejects.toBeInstanceOf(StaleDocumentError);
  });
});

describe('reading a quotation’s file', () => {
  it('sends its bytes to whoever may open the RFQ, through the scan-gated read', async () => {
    const buffer = Buffer.from('pdf');
    mocks.readBuffer.mockResolvedValue({
      doc: { status: 'active', mime: 'application/pdf' },
      buffer,
    });
    const reader = ctx({ [VIEW]: 'branch' });
    expect(await files.read(reader, RFQ, QUOTATION)).toEqual({
      buffer,
      mime: 'application/pdf',
      fileName: 'عرض السعر.pdf',
    });
    expect(mocks.readBuffer).toHaveBeenCalledWith(reader, FILE);
    // Asked under `.view`'s own selector, and not left to Files' authorizer, which would leave a
    // `permissionDenied` row, or say that a file is still being scanned, about an RFQ they never see.
    expect(mocks.findById.mock.calls).toEqual([
      [RFQ, expect.objectContaining({ scope: 'branch' })],
    ]);
  });

  it('a file archived since is 404, as the record names it unavailable', async () => {
    mocks.readBuffer.mockResolvedValue({ doc: { status: 'archived' }, buffer: Buffer.alloc(0) });
    await expect(files.read(buyer(), RFQ, QUOTATION)).rejects.toBeInstanceOf(NotFoundError);
  });

  it('an RFQ the caller cannot open is 404, and no quotation or file is read', async () => {
    mocks.findById.mockResolvedValue(null);
    await expect(files.read(buyer(), RFQ, QUOTATION)).rejects.toBeInstanceOf(NotFoundError);
    expect(mocks.inRfq).not.toHaveBeenCalled();
    expect(mocks.readBuffer).not.toHaveBeenCalled();
  });
});

describe('the scan states a list shows', () => {
  it('reads them once, in the system’s name: null for one archived, deleted or never there', async () => {
    answers({
      [FILE]: state({ scanStatus: 'pending' }),
      [NEWER]: state({ status: 'archived' }),
    });
    const listed = [FILE, NEWER, NEWEST].map((fileId) => quotation('received', fileId));
    expect([...(await files.scanStates(listed))]).toEqual([
      [FILE, 'pending'],
      [NEWER, null],
      [NEWEST, null],
    ]);
    expect(mocks.statesOf).toHaveBeenCalledTimes(1);
    expect(mocks.statesOf).toHaveBeenCalledWith([FILE, NEWER, NEWEST]);
  });

  it('a comparison is given each file’s whole state: an archived one keeps what its scan found', async () => {
    const infected = state({ status: 'archived', scanStatus: 'blocked' });
    answers({ [FILE]: infected });
    const listed = [FILE, NEWER].map((fileId) => quotation('received', fileId));
    expect([...(await files.states(listed))]).toEqual([[FILE, infected]]);
    expect(mocks.statesOf).toHaveBeenCalledWith([FILE, NEWER]);
  });
});

describe('the signed copy of the award sheet (P3 plan §4.2; design §11.4)', () => {
  const awarder = (): AuthContext => ctx({ [VIEW]: 'branch', [AWARD]: 'branch' });
  const link = (id: string, fileName = binary.originalName) => ({
    fileId: new Types.ObjectId(id),
    fileName,
    mime: 'application/pdf',
    size: 3,
    uploadedAt: UPLOADED_AT,
  });
  /** An awarded RFQ, its signed copy filed or not. */
  const awarded = (fileId: string | null = null, version = 7): AdministrationRfqDoc =>
    ({
      ...rfq('awarded'),
      __v: version,
      awardSignedCopy: fileId === null ? null : link(fileId),
    }) as unknown as AdministrationRfqDoc;
  const file = (who = awarder(), version = 7) =>
    files.fileSignedCopy(who, RFQ, { version }, binary);
  const withdraw = (who = awarder(), version = 7) =>
    files.withdrawSignedCopy(who, RFQ, { version });
  const linked = () => mocks.linkSignedCopy.mock.calls[0] ?? [];

  beforeEach(() => {
    mocks.findById.mockResolvedValue(awarded());
    mocks.upload.mockResolvedValue(storedFile(FILE));
    mocks.replace.mockResolvedValue(storedFile(NEWER));
    mocks.softDelete.mockResolvedValue(undefined);
    mocks.linkSignedCopy.mockResolvedValue(awarded(FILE, 8));
  });

  it('the first is a file of its own, in the signed papers’ category, linked at the version it was judged at', async () => {
    const after = await file();
    expect(after.__v).toBe(8);
    expect(mocks.ensure).toHaveBeenCalledTimes(1);
    expect(mocks.ensure.mock.calls[0]?.[0]).toMatchObject({
      key: 'administration-signed-papers',
      maxSizeMb: 10,
      retentionDays: null,
    });
    expect(mocks.upload.mock.calls[0]?.slice(1)).toEqual([
      {
        moduleId: 'administration',
        entityType: 'rfq',
        entityId: RFQ,
        categoryId: CATEGORY,
        visibility: 'private',
        tags: [],
      },
      binary,
    ]);
    const [id, read, stored, by, scope] = linked() as [
      string,
      { version: number; from: Record<string, boolean> },
      unknown,
      string,
      { scope: DataScope },
    ];
    expect([id, read.version, by, scope.scope]).toEqual([RFQ, 7, BUYER, 'branch']);
    expect(Object.keys(read.from).filter((status) => read.from[status])).toEqual(['awarded']);
    expect(stored).toEqual(link(FILE));
    expect(mocks.signedCopyAudited).toHaveBeenCalledWith(awarded(), after);
    expect(mocks.softDelete).not.toHaveBeenCalled();
  });

  it('a later one is a new version, from the latest of the filed one’s group', async () => {
    mocks.findById.mockResolvedValue(awarded(FILE));
    await file();
    expect(mocks.replace.mock.calls[0]?.slice(1)).toEqual([FILE, binary]);
    expect(linked()[2]).toEqual(link(NEWER));

    // The latest is another after a link that missed.
    answers({ [FILE]: state({ isLatest: false }) });
    mocks.listVersions.mockResolvedValue([
      { _id: new Types.ObjectId(NEWEST), isLatest: true, status: 'active' },
      { _id: new Types.ObjectId(FILE), isLatest: false, status: 'active' },
    ]);
    await file();
    expect(mocks.replace.mock.calls[1]?.[1]).toBe(NEWEST);
    expect(mocks.upload).not.toHaveBeenCalled();
  });

  it('the latest is found for whoever may file, `.view` or not, whatever branch the top bar names', async () => {
    // As Files answers the list: to whom the RFQ's authorizer lets read it.
    mocks.findById.mockImplementation(async (_id, selector: ScopeSelector) =>
      selector.scope === 'organization' ||
      (selector.scope === 'branch' && selector.branchId === BRANCH)
        ? awarded(FILE)
        : null,
    );
    mocks.listVersions.mockImplementation(async (_id, _scope, who: AuthContext) => {
      const ask = { ctx: who, entityId: RFQ, intent: 'read' } as const;
      if (!(await rfqFileAuthorizer.authorize(ask))) throw new NotFoundError();
      return [{ _id: new Types.ObjectId(NEWEST), isLatest: true, status: 'active' }];
    });
    answers({ [FILE]: state({ isLatest: false }) });
    // A choice outside a branch key's reach is ignored (ADR-028), so their award's load finds it too.
    const unread = { ...ctx({ [AWARD]: 'branch' }), activeBranchId: OTHER_BRANCH };
    await file(unread);
    expect(mocks.replace.mock.calls[0]).toEqual([unread, NEWEST, binary]);
    expect(linked()[2]).toEqual(link(NEWER));
  });

  it('one archived or deleted since takes no version, so the slot takes a file of its own again', async () => {
    mocks.findById.mockResolvedValue(awarded(NEWER));
    for (const states of [{ [NEWER]: state({ status: 'archived' }) }, {}]) {
      answers(states);
      await file();
    }
    answers({ [NEWER]: state({ isLatest: false }) });
    mocks.listVersions.mockResolvedValue([
      { _id: new Types.ObjectId(NEWEST), isLatest: true, status: 'archived' },
    ]);
    await file();
    expect(mocks.upload).toHaveBeenCalledTimes(3);
    expect(mocks.replace).not.toHaveBeenCalled();
  });

  it('a file found infected takes a clean version: the slot never sticks', async () => {
    mocks.findById.mockResolvedValue(awarded(FILE));
    answers({ [FILE]: state({ scanStatus: 'blocked' }) });
    await file();
    expect(mocks.replace.mock.calls[0]?.[1]).toBe(FILE);
  });

  it('is refused in the plan’s order, each before a byte is stored, and a withdrawal alike', async () => {
    for (const act of [file, withdraw]) {
      mocks.findById.mockResolvedValue(null);
      await expect(act()).rejects.toBeInstanceOf(NotFoundError);
      for (const status of ['draft', 'issued', 'evaluating', 'cancelled'] as const) {
        mocks.findById.mockResolvedValue(rfq(status));
        // The key's reach first, then the status, then the version.
        const reader = ctx({ [AWARD]: 'department' });
        await expect(act(reader, 9), status).rejects.toBeInstanceOf(ForbiddenError);
        expect(await said(act(awarder(), 9))).toBe(`${INVALID} status:${status}`);
      }
      mocks.findById.mockResolvedValue(awarded(FILE));
      await expect(act(awarder(), 9)).rejects.toBeInstanceOf(StaleDocumentError);
    }
    for (const never of [mocks.upload, mocks.replace, mocks.softDelete, mocks.linkSignedCopy]) {
      expect(never).not.toHaveBeenCalled();
    }
    const asked = mocks.findById.mock.calls.map((call) => (call[1] as { scope: DataScope }).scope);
    expect(new Set(asked), 'under the award’s key').toEqual(new Set(['branch', 'department']));
  });

  it('a link that missed, or failed, withdraws the file it was for and says why', async () => {
    mocks.linkSignedCopy.mockResolvedValue(null);
    mocks.findById.mockResolvedValueOnce(awarded()).mockResolvedValue(awarded(NEWEST, 8));
    await expect(file()).rejects.toBeInstanceOf(StaleDocumentError);
    expect(mocks.softDelete).toHaveBeenCalledWith(expect.anything(), FILE);

    const stepdown = new Error('not primary');
    mocks.linkSignedCopy.mockRejectedValue(stepdown);
    mocks.softDelete.mockRejectedValue(new Error('the withdrawal failed too'));
    mocks.findById.mockResolvedValue(awarded());
    await expect(file()).rejects.toBe(stepdown);
    expect(mocks.softDelete).toHaveBeenCalledTimes(2);
    expect(mocks.signedCopyAudited).not.toHaveBeenCalled();
  });

  it('a new version whose link missed stays in Files, as history', async () => {
    mocks.findById.mockResolvedValueOnce(awarded(FILE)).mockResolvedValue(awarded(NEWEST, 8));
    mocks.linkSignedCopy.mockResolvedValue(null);
    await expect(file()).rejects.toBeInstanceOf(StaleDocumentError);
    expect(mocks.replace).toHaveBeenCalledTimes(1);
    expect(mocks.softDelete).not.toHaveBeenCalled();
  });

  it('a refusal by Files is answered from the act judged again, and stands when it is still allowed', async () => {
    // Another copy landed first: Files refuses the version, or its slow authorizer the file.
    mocks.replace.mockRejectedValue(new BusinessRuleError('Only the latest version of a file'));
    mocks.findById.mockResolvedValueOnce(awarded(FILE)).mockResolvedValue(awarded(NEWEST, 8));
    await expect(file()).rejects.toBeInstanceOf(StaleDocumentError);
    mocks.upload.mockRejectedValue(new ForbiddenError());
    mocks.findById.mockResolvedValueOnce(awarded()).mockResolvedValue(awarded(NEWEST, 8));
    await expect(file()).rejects.toBeInstanceOf(StaleDocumentError);

    const refused = new AppError(ErrorCodes.FILE_TYPE_NOT_ALLOWED, 422, 'not a PDF');
    mocks.upload.mockRejectedValue(refused);
    mocks.findById.mockResolvedValue(awarded());
    await expect(file()).rejects.toBe(refused);
    for (const never of [mocks.linkSignedCopy, mocks.softDelete, mocks.signedCopyAudited]) {
      expect(never).not.toHaveBeenCalled();
    }
  });

  it('an audit that fails after the link has landed is the answer, and withdraws nothing', async () => {
    const lost = new Error('the trail did not answer');
    mocks.signedCopyAudited.mockRejectedValue(lost);
    await expect(file()).rejects.toBe(lost);
    expect(mocks.linkSignedCopy).toHaveBeenCalledTimes(1);
    expect(mocks.softDelete, 'the RFQ names the file').not.toHaveBeenCalled();
  });

  it('a withdrawal unlinks, then deletes the file, and is audited though the deletion failed', async () => {
    const order: string[] = [];
    mocks.findById.mockResolvedValue(awarded(FILE));
    mocks.linkSignedCopy.mockImplementation(async () => {
      order.push('unlinked');
      return awarded(null, 8);
    });
    mocks.softDelete.mockImplementation(async () => {
      order.push('deleted');
      throw new Error('files did not answer');
    });
    expect((await withdraw()).__v).toBe(8);
    expect(order).toEqual(['unlinked', 'deleted']);
    expect(linked()[2]).toBeNull();
    expect(mocks.softDelete).toHaveBeenCalledWith(expect.anything(), FILE);
    expect(mocks.signedCopyAudited).toHaveBeenCalledWith(awarded(FILE), awarded(null, 8));
  });

  it('with none filed, a withdrawal and a read are 404', async () => {
    await expect(withdraw()).rejects.toBeInstanceOf(NotFoundError);
    await expect(files.readSignedCopy(awarder(), RFQ)).rejects.toBeInstanceOf(NotFoundError);
    expect(mocks.linkSignedCopy).not.toHaveBeenCalled();
    expect(mocks.readBuffer).not.toHaveBeenCalled();
    expect(await files.signedCopyScan(awarded())).toBeNull();
    expect(mocks.statesOf, 'no lookup for an empty slot').not.toHaveBeenCalled();
  });

  it('is read by whoever may open the RFQ, through the scan-gated read; archived since, 404', async () => {
    const buffer = Buffer.from('pdf');
    const doc = { status: 'active', mime: 'application/pdf' };
    mocks.readBuffer.mockResolvedValue({ doc, buffer });
    mocks.findById.mockResolvedValue(awarded(FILE));
    const reader = ctx({ [VIEW]: 'branch' });
    expect(await files.readSignedCopy(reader, RFQ)).toEqual({
      buffer,
      mime: 'application/pdf',
      fileName: binary.originalName,
    });
    expect(mocks.readBuffer).toHaveBeenCalledWith(reader, FILE);
    mocks.readBuffer.mockResolvedValue({ doc: { ...doc, status: 'archived' }, buffer });
    await expect(files.readSignedCopy(reader, RFQ)).rejects.toBeInstanceOf(NotFoundError);
    mocks.findById.mockResolvedValue(null);
    await expect(files.readSignedCopy(reader, RFQ)).rejects.toBeInstanceOf(NotFoundError);
    expect(mocks.readBuffer).toHaveBeenCalledTimes(2);
  });

  it('shows its scan state on the record: null for one archived or deleted', async () => {
    answers({ [FILE]: state({ scanStatus: 'pending' }) });
    expect(await files.signedCopyScan(awarded(FILE))).toBe('pending');
    answers({ [FILE]: state({ status: 'archived' }) });
    expect(await files.signedCopyScan(awarded(FILE))).toBeNull();
    answers({});
    expect(await files.signedCopyScan(awarded(FILE))).toBeNull();
  });
});
