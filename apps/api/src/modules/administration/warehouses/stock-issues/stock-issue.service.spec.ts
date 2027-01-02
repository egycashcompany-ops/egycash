// What the issues' service answers and hands to its repository (P6 plan §4.2, §6.6, §7.3, §7.6), over mocked
// reads: each refusal of a create before the next thing is read, what a draft stores of its request, of whoever
// takes the goods and of what was sent, what an edit leaves alone, why an act that missed is refused, what a
// posting writes and hands to its request and to the ledger, what refuses it, and whom it tells and when, what
// the record says beside the issue, of a posted one what came back of it, and who is told what the store
// holds, and what the register is asked. The requests' own rules are the real ones. The same acts run through
// their routes, on a real database, in `administration-stock-issues.spec.ts` and
// `administration-stock-issue-postings.spec.ts`.
import {
  ADMINISTRATION_MATERIAL_REQUEST_STATUSES,
  MR_ISSUABLE,
  type DataScope,
} from '@ecms/contracts';
import { Types } from 'mongoose';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppError, ConflictError, InternalError, NotFoundError } from '../../../../shared/errors';
import type { AuthContext } from '../../../../shared/types';
import type { AdministrationMaterialRequestDoc } from '../material-requests/index';
import type { AdministrationStockIssueDoc } from './stock-issue.model';

const mocks = vi.hoisted(() => ({
  request: vi.fn(),
  store: vi.fn(),
  find: vi.fn(),
  within: vi.fn(),
  copied: vi.fn(),
  items: vi.fn(),
  onHand: vi.fn(),
  names: vi.fn(),
  ready: vi.fn(),
  create: vi.fn(),
  updateById: vi.fn(),
  moveStatus: vi.fn(),
  findById: vi.fn(),
  draftsOn: vi.fn(),
  list: vi.fn(),
  created: vi.fn(),
  edited: vi.fn(),
  cancelled: vi.fn(),
  returns: vi.fn(),
  unitOfWork: vi.fn(),
  nextNumber: vi.fn(),
  ensureCounter: vi.fn(),
  highestNumber: vi.fn(),
  nameOfKeeper: vi.fn(),
  requestsReady: vi.fn(),
  issueLines: vi.fn(),
  stockReady: vi.fn(),
  ensureRows: vi.fn(),
  shortage: vi.fn(),
  postLegs: vi.fn(),
  posted: vi.fn(),
  requestIssued: vi.fn(),
  signalStock: vi.fn(),
  notified: vi.fn(),
  requestClosed: vi.fn(),
  announced: vi.fn(),
  belowMin: vi.fn(),
}));
vi.mock('../../../../platform/kernel/unit-of-work', () => ({ unitOfWork: mocks.unitOfWork }));
vi.mock('../../shared/counter.model', () => ({
  nextNumber: mocks.nextNumber,
  ensureCounter: mocks.ensureCounter,
}));
vi.mock('./stock-issue-events', () => ({ announceStockIssuePosted: mocks.announced }));
vi.mock('./stock-issue-returns', () => ({ stockIssueReturnsOf: mocks.returns }));
vi.mock('./stock-issue.repository', () => ({
  administrationStockIssueRepository: {
    ensureCollection: mocks.ready,
    create: mocks.create,
    updateById: mocks.updateById,
    moveStatus: mocks.moveStatus,
    findById: mocks.findById,
    draftsOn: mocks.draftsOn,
    list: mocks.list,
    highestNumber: mocks.highestNumber,
  },
}));
vi.mock('./stock-issue-audit', () => ({
  auditStockIssueCreated: mocks.created,
  auditStockIssueEdited: mocks.edited,
  auditStockIssueCancelled: mocks.cancelled,
  auditStockIssuePosted: mocks.posted,
}));
vi.mock('../material-requests/index', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  materialRequestForIssue: mocks.request,
  materialRequestsReady: mocks.requestsReady,
  issueMaterialRequestLines: mocks.issueLines,
  auditMaterialRequestIssued: mocks.requestIssued,
  notifyIssued: mocks.notified,
  announceMaterialRequestClosed: mocks.requestClosed,
}));
vi.mock('../warehouses/index', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  warehouseToFileOn: mocks.store,
}));
vi.mock('../stock/index', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  onHandOf: mocks.onHand,
  stockShortageRefusal: mocks.shortage,
  stockReady: mocks.stockReady,
  ensureStockRows: mocks.ensureRows,
  postStockLegs: mocks.postLegs,
  signalStock: mocks.signalStock,
  announceItemsBelowMin: mocks.belowMin,
}));
vi.mock('../../catalog/items/index', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  itemSnapsOf: mocks.items,
}));
vi.mock('../../people/index', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  administrationPeopleService: {
    find: mocks.find,
    get: mocks.within,
    nameOfKeeper: mocks.nameOfKeeper,
  },
  personCopied: mocks.copied,
}));
vi.mock('../../../../platform/directory', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  directoryProfileService: { resolve: mocks.names },
}));

const { administrationStockIssueService: service } = await import('./stock-issue.service');
const { toAdministrationStockIssueDetailDto } = await import('../../administration.mappers');

const VIEW = 'administrationStockIssue.view';
const CREATE = 'administrationStockIssue.create';
const [RETURN, RETURN_VIEW] = [
  'administrationStockReturn.create',
  'administrationStockReturn.view',
];
const id = (hex: string) => new Types.ObjectId(hex);
const [CAIRO_BRANCH, GIZA_BRANCH] = ['64a0000000000000000000b1', '64a0000000000000000000b2'];
const CAIRO = '64a0000000000000000000d1';
const DEPARTMENT = '64a0000000000000000000d7';
const [PENS, PAPER, TONER] = [
  '64a0000000000000000000a1',
  '64a0000000000000000000a2',
  '64a0000000000000000000a3',
];
const itemOf = (line: string) => `${line.slice(0, 20)}${line.slice(22)}ff`;
const [REQUEST, ISSUE] = ['64a0000000000000000000f1', '64a0000000000000000000f3'];
const PIECE = '64a0000000000000000000e1';
const KEPT_LINE = '64a0000000000000000000aa';
const KEEPER = '64a000000000000000000011';
const [HALA, OMAR] = ['64a0000000000000000000c1', '64a0000000000000000000c2'];

const caller = (
  permissions: Record<string, DataScope>,
  over: Partial<AuthContext> = {},
): AuthContext => ({
  userId: KEEPER,
  sessionId: 's',
  branchId: CAIRO_BRANCH,
  departmentId: null,
  sectionId: null,
  locale: 'ar',
  permissions,
  permissionVersion: 1,
  isPrivileged: false,
  ...over,
});
const keeper = (over: Partial<AuthContext> = {}) =>
  caller({ [VIEW]: 'branch', [CREATE]: 'branch' }, over);

const names = (ar: string) => ({ ar, en: ar });
/** A line that asked for nine, of which two were given and one was cancelled. */
const asked = (line: string, over: object = {}) => ({
  _id: id(line),
  itemId: id(itemOf(line)),
  itemCode: 'ITM-00001',
  itemName: names('كما في الطلب'),
  unitId: id(PIECE),
  unitName: names('قطعة'),
  qty: 9,
  issuedQty: 2,
  cancelledQty: 1,
  notes: 'ما كتبه الطالب',
  ...over,
});
/** Approved, to Cairo's store, by a department that no keeper belongs to. */
const request = (over: object = {}): AdministrationMaterialRequestDoc =>
  ({
    _id: id(REQUEST),
    number: 'MR-2026-000004',
    status: 'approved',
    warehouseId: id(CAIRO),
    warehouse: { code: 'CAI-01', name: names('كما كان يسمى'), branchName: null },
    branchId: id(CAIRO_BRANCH),
    branch: { code: 'CAI', name: names('كما كان يسمى') },
    departmentId: id(DEPARTMENT),
    requester: { employeeCode: 'E-1', jobTitle: null, departmentName: names('الحسابات') },
    lines: [asked(PENS), asked(PAPER), asked(TONER)],
    ...over,
  }) as unknown as AdministrationMaterialRequestDoc;
const STORE = {
  warehouseId: id(CAIRO),
  branchId: id(CAIRO_BRANCH),
  branch: { code: 'CAI', name: names('القاهرة') },
  snap: { code: 'CAI-01', name: names('المخزن كما يسمى الآن'), branchName: names('القاهرة') },
  isActive: true,
  responsibleEmployeeId: id('64a0000000000000000000c9'),
};
const SNAP = {
  employeeCode: 'E-7',
  jobTitle: names('كاتب'),
  departmentId: id(DEPARTMENT),
  departmentName: names('الحسابات'),
};

const sent = (mrLineId: string, qty: number, over: object = {}) => ({ mrLineId, qty, ...over });
/** What a line stores of the request's, whatever was sent beside it. */
const copied = (line: string, over: object = {}) => ({
  _id: expect.any(Types.ObjectId) as Types.ObjectId,
  mrLineId: id(line),
  itemId: id(itemOf(line)),
  itemCode: 'ITM-00001',
  itemName: names('كما في الطلب'),
  unitId: id(PIECE),
  unitName: names('قطعة'),
  returnedQty: 0,
  notes: null,
  ...over,
});
/** A draft that gives HALA three of the pens. */
const stockIssue = (over: object = {}): AdministrationStockIssueDoc =>
  ({
    _id: id(ISSUE),
    __v: 2,
    number: null,
    businessDate: null,
    status: 'draft',
    warehouseId: id(CAIRO),
    warehouse: { code: 'CAI-01', name: names('المخزن'), branchName: null },
    branchId: id(CAIRO_BRANCH),
    branch: { code: 'CAI', name: names('القاهرة') },
    materialRequestId: id(REQUEST),
    materialRequestNumber: 'MR-2026-000004',
    department: { departmentId: id(DEPARTMENT), departmentName: names('الحسابات') },
    recipientEmployeeId: id(HALA),
    recipientName: 'هالة عادل',
    recipient: SNAP,
    notes: null,
    lines: [{ ...copied(PENS), _id: id(KEPT_LINE), qty: 3 }],
    signedCopy: null,
    printCount: 0,
    lastPrintedAt: null,
    postedAt: null,
    postedByUserId: null,
    cancelledAt: null,
    cancelledByUserId: null,
    createdAt: new Date('2027-01-01T22:30:00.000Z'),
    createdBy: id(KEEPER),
    ...over,
  }) as unknown as AdministrationStockIssueDoc;

/** What an act is refused with: its status and code, then each `field · code`. */
const refusal = async (act: Promise<unknown>): Promise<string[]> => {
  const thrown: unknown = await act.then(
    () => null,
    (err: unknown) => err,
  );
  if (!(thrown instanceof AppError)) throw new Error(`not refused: ${String(thrown)}`);
  return [
    `${String(thrown.httpStatus)} ${thrown.code}`,
    ...(thrown.details ?? []).map(({ field, code }) => `${field ?? ''} · ${code}`),
  ];
};
const BLOCKED = '422 ADMINISTRATION_TRANSITION_BLOCKED';
const NOT_ISSUABLE = [BLOCKED, 'materialRequestId · notIssuable'];
const LEFT_US = ['422 ADMINISTRATION_EMPLOYEE_EXITED', 'recipientEmployeeId · exited'];

beforeEach(() => {
  vi.resetAllMocks();
  mocks.request.mockResolvedValue(request());
  mocks.store.mockResolvedValue(STORE);
  mocks.find.mockImplementation(async (employeeId: string) => ({ employeeId, status: 'active' }));
  mocks.within.mockResolvedValue({});
  mocks.copied.mockResolvedValue({ name: 'هالة عادل', snap: SNAP });
  mocks.items.mockResolvedValue(new Map());
  mocks.onHand.mockResolvedValue(new Map());
  mocks.names.mockResolvedValue(new Map());
  mocks.findById.mockResolvedValue(stockIssue());
  mocks.draftsOn.mockResolvedValue([]);
  mocks.returns.mockResolvedValue([]);
  mocks.shortage.mockResolvedValue(null);
  mocks.create.mockImplementation(async (row: object) => row);
  mocks.updateById.mockImplementation(async () => stockIssue({ __v: 3 }));
});

describe('a create (P6 plan §4.2)', () => {
  const create = (
    over: Partial<Parameters<typeof service.create>[0]> = {},
    ctx: AuthContext = keeper(),
  ) =>
    service.create(
      { materialRequestId: REQUEST, recipientEmployeeId: HALA, lines: [sent(PENS, 3)], ...over },
      ctx,
    );

  it('stores what the request says of itself and of its lines, what the store is, who takes the goods, and what was sent', async () => {
    await create({
      notes: 'يستلم صباحًا',
      lines: [sent(PAPER.toUpperCase(), 6), sent(PENS, 1, { notes: 'الرف 2' })],
    });
    expect(mocks.create).toHaveBeenCalledTimes(1);
    const [row, by] = mocks.create.mock.calls[0] as [AdministrationStockIssueDoc, object];
    expect(row).toEqual({
      status: 'draft',
      warehouseId: id(CAIRO),
      warehouse: STORE.snap,
      branchId: id(CAIRO_BRANCH),
      branch: STORE.branch,
      materialRequestId: id(REQUEST),
      materialRequestNumber: 'MR-2026-000004',
      department: { departmentId: id(DEPARTMENT), departmentName: names('الحسابات') },
      recipientEmployeeId: id(HALA),
      recipientName: 'هالة عادل',
      recipient: SNAP,
      notes: 'يستلم صباحًا',
      lines: [copied(PAPER, { qty: 6 }), copied(PENS, { qty: 1, notes: 'الرف 2' })],
    });
    expect(by).toEqual({ by: KEEPER });
    expect(mocks.ready.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.create.mock.invocationCallOrder[0] ?? 0,
    );
    expect(mocks.created).toHaveBeenCalledWith(row);
  });

  it('answers a request that the issues’ key does not reach whole as one that is not there', async () => {
    const strangers = [
      // A key of requests, over the whole company, lends this one nothing.
      caller({ 'administrationMaterialRequest.view': 'organization' }),
      keeper({ branchId: GIZA_BRANCH }),
      caller({ [CREATE]: 'department' }, { departmentId: DEPARTMENT }),
    ];
    for (const ctx of strangers) expect(await refusal(create({}, ctx))).toEqual(['404 NOT_FOUND']);
    mocks.request.mockResolvedValue(null);
    expect(await refusal(create())).toEqual(['404 NOT_FOUND']);
    expect(mocks.find).not.toHaveBeenCalled();
    expect(mocks.store).not.toHaveBeenCalled();
  });

  it('then one of another branch than the top bar’s, before the request is judged', async () => {
    mocks.request.mockResolvedValue(request({ status: 'closed' }));
    const company = (activeBranchId: string) =>
      caller({ [CREATE]: 'organization' }, { activeBranchId });
    expect(await refusal(create({}, company(GIZA_BRANCH)))).toEqual([
      '400 VALIDATION_FAILED',
      'branchId · OUT_OF_REACH',
    ]);
    expect(await refusal(create({}, company(CAIRO_BRANCH)))).toEqual(NOT_ISSUABLE);
  });

  it('is on an approved request alone, whatever its lines are, and says so before anybody is looked for', async () => {
    mocks.find.mockResolvedValue(null);
    for (const status of ADMINISTRATION_MATERIAL_REQUEST_STATUSES) {
      mocks.request.mockResolvedValue(request({ status }));
      for (const lines of [[], [sent(PENS, 99), sent(PENS, 1)]]) {
        expect(await refusal(create({ lines })), status).toEqual(
          MR_ISSUABLE[status] ? ['404 NOT_FOUND'] : NOT_ISSUABLE,
        );
      }
    }
    mocks.find.mockResolvedValue({ employeeId: HALA, status: 'active' });
    mocks.request.mockResolvedValue(request());
    await create({ lines: [] });
    expect(mocks.create).toHaveBeenCalledTimes(1);
  });

  it('names somebody the directory knows, whom the writer’s own box would offer, and who works here', async () => {
    const lines = [sent(PENS, 99)];
    mocks.find.mockResolvedValue(null);
    expect(await refusal(create({ lines }))).toEqual(['404 NOT_FOUND']);
    expect(mocks.within).not.toHaveBeenCalled();
    // Out of reach first: that they have left is not told of somebody else's people.
    mocks.find.mockResolvedValue({ employeeId: HALA, status: 'exited' });
    mocks.within.mockRejectedValueOnce(new NotFoundError('employee not found'));
    expect(await refusal(create({ lines }))).toEqual(['404 NOT_FOUND']);
    expect(await refusal(create({ lines }))).toEqual(LEFT_US);
    expect(mocks.within).toHaveBeenLastCalledWith(HALA, [
      expect.objectContaining({ scope: 'branch', branchId: CAIRO_BRANCH }),
    ]);
    expect(mocks.copied).not.toHaveBeenCalled();
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it('is told everything its request refuses of its lines in one answer, and stores nothing', async () => {
    const lines = [
      sent('64a0000000000000000000a9', 1),
      // Nine were asked for, two given and one cancelled: six are left.
      sent(PENS, 7),
      sent(PENS.toUpperCase(), 1),
    ];
    const act = create({ lines });
    expect(await refusal(act)).toEqual([
      BLOCKED,
      'lines.0.mrLineId · unknownLine',
      'lines.1.qty · qtyTooLarge',
      'lines.2.mrLineId · duplicateLine',
    ]);
    await expect(act).rejects.toMatchObject({
      details: expect.arrayContaining([
        expect.objectContaining({ code: 'qtyTooLarge', message: '6' }),
      ]) as unknown,
    });
    expect(mocks.create).not.toHaveBeenCalled();
    await create({ lines: [sent(PENS, 6)] });
    expect(mocks.create).toHaveBeenCalledTimes(1);
  });

  it('is written on a store that has retired since: its posting is what that holds back', async () => {
    mocks.store.mockResolvedValue({ ...STORE, isActive: false });
    await create();
    expect(mocks.create).toHaveBeenCalledTimes(1);
  });

  it('is our own fault of a request approved without a number, and stores nothing', async () => {
    mocks.request.mockResolvedValue(request({ number: null }));
    await expect(create()).rejects.toBeInstanceOf(InternalError);
    expect(mocks.create).not.toHaveBeenCalled();
  });
});

describe('an edit (P6 plan §4.2)', () => {
  type Sent = Omit<Parameters<typeof service.update>[1], 'version'>;
  const edit = (input: Sent, ctx: AuthContext = keeper()) =>
    service.update(ISSUE, { version: 2, ...input }, ctx);
  /** What it stored. */
  const set = () => mocks.updateById.mock.calls[0]?.[1] as Record<string, unknown>;
  const REFRESHED = { warehouse: STORE.snap, branch: STORE.branch };

  it('writes what was sent and the store as it is called now, and leaves the rest alone, its recipient and its lines too', async () => {
    await edit({ notes: 'يستلم صباحًا' });
    expect(set()).toEqual({ ...REFRESHED, notes: 'يستلم صباحًا' });
    expect(mocks.updateById.mock.calls[0]?.[2]).toEqual({
      by: KEEPER,
      version: 2,
      scope: expect.objectContaining({ scope: 'branch', branchId: CAIRO_BRANCH }) as object,
    });
    expect(mocks.find).not.toHaveBeenCalled();
    expect(mocks.edited).toHaveBeenCalledWith(stockIssue(), stockIssue({ __v: 3 }));
  });

  it('clears what it sends as null, and all its lines when it sends none', async () => {
    await edit({ notes: null, lines: [] });
    expect(set()).toEqual({ ...REFRESHED, notes: null, lines: [] });
  });

  it('keeps a line by the request’s, and gives a new one its own id', async () => {
    await edit({ lines: [sent(PAPER, 2), sent(PENS.toUpperCase(), 1)] });
    expect(Object.keys(set()).sort()).toEqual(['branch', 'lines', 'warehouse']);
    const [paper, pens] = set().lines as { _id: Types.ObjectId; qty: number }[];
    expect(pens).toMatchObject({ _id: id(KEPT_LINE), qty: 1 });
    expect(String(paper?._id)).not.toBe(KEPT_LINE);
  });

  it('holds a new recipient to the writer’s reach, and the draft’s own named again to nothing but that they work here', async () => {
    mocks.copied.mockResolvedValue({ name: 'عمر فؤاد', snap: SNAP });
    await edit({ recipientEmployeeId: OMAR });
    expect(mocks.within.mock.calls).toEqual([
      [OMAR, [expect.objectContaining({ scope: 'branch', branchId: CAIRO_BRANCH })]],
    ]);
    expect(set()).toEqual({
      ...REFRESHED,
      recipientEmployeeId: id(OMAR),
      recipientName: 'عمر فؤاد',
      recipient: SNAP,
    });
    mocks.within.mockClear();
    await edit({ recipientEmployeeId: HALA.toUpperCase() });
    expect(mocks.within).not.toHaveBeenCalled();
    mocks.find.mockResolvedValue({ employeeId: HALA, status: 'exited' });
    expect(await refusal(edit({ recipientEmployeeId: HALA }))).toEqual(LEFT_US);
    // Not named, they are not asked after: the posting does.
    await edit({ notes: null });
    expect(mocks.updateById).toHaveBeenCalledTimes(3);
  });

  it('judges its lines as a create does, on the request as it stands now, and no line that it leaves out', async () => {
    // Another issue gave out all but one of the pens meanwhile.
    mocks.request.mockResolvedValue(request({ lines: [asked(PENS, { issuedQty: 7 })] }));
    expect(await refusal(edit({ lines: [sent(PENS, 3), sent(TONER, 1)] }))).toEqual([
      BLOCKED,
      'lines.0.qty · qtyTooLarge',
      'lines.1.mrLineId · unknownLine',
    ]);
    expect(mocks.request).toHaveBeenCalledWith(REQUEST);
    expect(mocks.updateById).not.toHaveBeenCalled();
    await edit({ notes: 'ملاحظة' });
    expect(set()).toEqual({ ...REFRESHED, notes: 'ملاحظة' });
  });

  it('is refused whole once the request gives out nothing, though it touches no line, before anybody is looked for', async () => {
    mocks.request.mockResolvedValue(request({ status: 'closed' }));
    mocks.find.mockResolvedValue(null);
    expect(await refusal(edit({ notes: null, recipientEmployeeId: OMAR }))).toEqual(NOT_ISSUABLE);
    expect(mocks.updateById).not.toHaveBeenCalled();
  });

  it('…but one that ended meanwhile is told that, and not that its twin took what was left', async () => {
    mocks.request.mockResolvedValue(request({ status: 'closed' }));
    mocks.findById
      .mockResolvedValueOnce(stockIssue())
      .mockResolvedValueOnce(stockIssue({ status: 'posted', __v: 3 }));
    expect(await refusal(edit({ lines: [sent(PENS, 3)] }))).toEqual([
      '422 ADMINISTRATION_INVALID_TRANSITION',
      'status · posted',
    ]);
  });
});

describe('an edit, a posting and a cancel, by the state they find (P6 plan §4.2)', () => {
  const acts = (version: number, ctx: AuthContext = keeper()) => [
    service.update(ISSUE, { version, notes: null }, ctx),
    service.post(ISSUE, { version }, ctx),
    service.cancel(ISSUE, { version }, ctx),
  ];

  it('are refused in one order: not found, out of reach, ended, then stale', async () => {
    const refusals = async (version: number, ctx?: AuthContext) =>
      Promise.all(acts(version, ctx).map(refusal));
    const each = (told: string[]) => [told, told, told];
    mocks.findById.mockResolvedValue(null);
    expect(await refusals(9)).toEqual(each(['404 NOT_FOUND']));
    // It is found, and the key that writes covers no whole branch.
    mocks.findById.mockResolvedValue(stockIssue({ status: 'posted' }));
    const department = caller({ [CREATE]: 'department' }, { departmentId: DEPARTMENT });
    expect(await refusals(9, department)).toEqual(each(['403 FORBIDDEN']));
    for (const status of ['posted', 'cancelled']) {
      mocks.findById.mockResolvedValue(stockIssue({ status }));
      expect(await refusals(9), status).toEqual(
        each(['422 ADMINISTRATION_INVALID_TRANSITION', `status · ${status}`]),
      );
    }
    mocks.findById.mockResolvedValue(stockIssue());
    expect(await refusals(9)).toEqual(each(['409 STALE_DOCUMENT']));
    expect(mocks.updateById).not.toHaveBeenCalled();
    expect(mocks.moveStatus).not.toHaveBeenCalled();
  });

  it('are loaded under the key that writes, and never under the one that reads', async () => {
    mocks.findById.mockResolvedValue(null);
    await Promise.all(acts(2, caller({ [VIEW]: 'organization' })).map(refusal));
    expect(mocks.findById.mock.calls).toEqual([
      [ISSUE, expect.objectContaining({ scope: 'own' })],
      [ISSUE, expect.objectContaining({ scope: 'own' })],
      [ISSUE, expect.objectContaining({ scope: 'own' })],
    ]);
  });

  it('a cancel moves a draft alone, whatever became of its request, and says who and when', async () => {
    const after = stockIssue({ status: 'cancelled', __v: 3 });
    mocks.moveStatus.mockResolvedValue(after);
    expect(await service.cancel(ISSUE, { version: 2 }, keeper())).toBe(after);
    expect(mocks.moveStatus.mock.calls).toEqual([
      [
        ISSUE,
        { version: 2, from: { draft: true, posted: false, cancelled: false } },
        {
          status: 'cancelled',
          cancelledAt: expect.any(Date) as Date,
          cancelledByUserId: id(KEEPER),
        },
        KEEPER,
        expect.objectContaining({ scope: 'branch', branchId: CAIRO_BRANCH }),
      ],
    ]);
    expect(mocks.cancelled).toHaveBeenCalledWith(stockIssue(), after);
    expect(mocks.request).not.toHaveBeenCalled();
  });

  it('…and one that another act overtook is told why, and leaves no trail', async () => {
    mocks.moveStatus.mockResolvedValue(null);
    for (const [found, told] of [
      [null, ['404 NOT_FOUND']],
      [
        stockIssue({ status: 'posted', __v: 3 }),
        ['422 ADMINISTRATION_INVALID_TRANSITION', 'status · posted'],
      ],
      [stockIssue({ __v: 3 }), ['409 STALE_DOCUMENT']],
    ] as const) {
      mocks.findById.mockResolvedValueOnce(stockIssue()).mockResolvedValueOnce(found);
      expect(await refusal(service.cancel(ISSUE, { version: 2 }, keeper()))).toEqual(told);
    }
    expect(mocks.cancelled).not.toHaveBeenCalled();
  });
});

describe('a posting (P6 plan §7.6)', () => {
  const SESSION = { its: 'transaction' };
  const NUMBER = 'ISS-2027-000042';
  const [AT, INSIDE] = [
    new Date('2027-01-02T08:00:00.000Z'),
    expect.objectContaining({ scope: 'branch', branchId: CAIRO_BRANCH }) as object,
  ];
  const [BY, KEPT_BY] = [id(KEEPER), STORE.responsibleEmployeeId];
  const PAPER_LINE = '64a0000000000000000000ad';
  const lines = [
    { ...copied(PAPER), _id: id(PAPER_LINE), qty: 1 },
    { ...copied(PENS), _id: id(KEPT_LINE), qty: 3 },
  ];
  const draft = () => stockIssue({ lines });
  const out = [
    { mrLineId: PAPER, qty: 1 },
    { mrLineId: PENS, qty: 3 },
  ];
  /** As HR has whoever takes the goods now: another name, job and department than at the last save. */
  const NOW = { ...SNAP, jobTitle: names('محاسب'), departmentId: null, departmentName: null };
  const LEG = {
    ...{ kind: 'issue', warehouseId: id(CAIRO), reasonCode: null, reason: null },
    ...{ unitCostMinor: null, currency: null },
  };
  /** The two lines as the ledger is handed them. */
  const LEGS = [
    expect.objectContaining({ ...LEG, index: 0, lineId: id(PAPER_LINE), qty: 1 }),
    expect.objectContaining({ ...LEG, index: 1, lineId: id(KEPT_LINE), qty: 3 }),
  ] as object[];
  /** The request as the posting leaves it: what it gave out counted, and something still to give. */
  const given = (over: object = {}) => ({
    request: request({ issueStatus: 'partiallyIssued', ...over }),
    closed: false,
  });
  const DOWN = [{ itemId: itemOf(PENS), itemCode: 'ITM-00001' }];
  const ctx = (over: Partial<AuthContext> = {}) =>
    keeper({
      identity: { displayName: names(' أمين المخزن ') } as NonNullable<AuthContext['identity']>,
      ...over,
    });
  const post = (who: AuthContext = ctx()) => service.post(ISSUE, { version: 2 }, who);

  beforeEach(() => {
    vi.useFakeTimers({ now: AT, toFake: ['Date'] });
    mocks.findById.mockImplementation(async () => draft());
    mocks.copied.mockResolvedValue({ name: 'هالة عادل حسن', snap: NOW });
    mocks.unitOfWork.mockImplementation(async (work: (session: object) => Promise<unknown>) =>
      work(SESSION),
    );
    mocks.highestNumber.mockResolvedValue(41);
    mocks.nextNumber.mockResolvedValue(42);
    mocks.nameOfKeeper.mockResolvedValue('نبيل حسن');
    mocks.moveStatus.mockImplementation(async (_id, _move, set: object) => ({
      ...draft(),
      ...set,
      __v: 3,
    }));
    mocks.issueLines.mockResolvedValue(given());
    mocks.postLegs.mockResolvedValue({
      branches: [CAIRO_BRANCH],
      crossed: DOWN,
      posted: new Set([PAPER_LINE, KEPT_LINE]),
    });
  });
  afterEach(() => {
    vi.useRealTimers();
  });
  /** Whom a posting tells, in the order it tells them. */
  const TOLD = () => [
    mocks.posted,
    mocks.requestIssued,
    mocks.signalStock,
    mocks.notified,
    mocks.requestClosed,
    mocks.announced,
    mocks.belowMin,
  ];
  const silent = (): void => {
    for (const next of TOLD()) expect(next).not.toHaveBeenCalled();
  };

  it('writes its number, its day, whoever takes the goods as HR has them now, and the two names of it', async () => {
    const after = await post();
    expect(mocks.moveStatus.mock.calls).toEqual([
      [
        ISSUE,
        { version: 2, from: { draft: true, posted: false, cancelled: false } },
        {
          status: 'posted',
          number: NUMBER,
          businessDate: new Date('2027-01-02T00:00:00.000Z'),
          ...{ recipientEmployeeId: id(HALA), recipientName: 'هالة عادل حسن', recipient: NOW },
          postedAt: AT,
          postedByUserId: BY,
          postedByName: 'أمين المخزن',
          keeperEmployeeId: KEPT_BY,
          keeperName: 'نبيل حسن',
        },
        KEEPER,
        INSIDE,
        SESSION,
      ],
    ]);
    expect(after).toMatchObject({ status: 'posted', number: NUMBER });
    expect(mocks.ensureCounter.mock.calls).toEqual([['stockIssue:2027', 41]]);
    expect(mocks.nextNumber.mock.calls).toEqual([['stockIssue:2027', SESSION]]);
    expect(mocks.nameOfKeeper).toHaveBeenCalledWith(KEPT_BY);
  });

  it('takes the number and the day of Cairo’s calendar, in the first hours of its year too', async () => {
    vi.setSystemTime(new Date('2027-12-31T22:30:00.000Z'));
    await post();
    expect(mocks.nextNumber.mock.calls).toEqual([['stockIssue:2028', SESSION]]);
    expect(mocks.moveStatus.mock.calls[0]?.[2]).toMatchObject({
      number: 'ISS-2028-000042',
      businessDate: new Date('2028-01-01T00:00:00.000Z'),
      postedAt: new Date('2027-12-31T22:30:00.000Z'),
    });
  });

  it('hands goods to nobody who has left since the draft named them, and asks no reach of whoever posts', async () => {
    await post();
    expect(mocks.find.mock.calls).toEqual([[HALA]]);
    expect(mocks.within).not.toHaveBeenCalled();
    mocks.find.mockResolvedValue({ employeeId: HALA, status: 'exited' });
    expect(await refusal(post())).toEqual(LEFT_US);
    mocks.find.mockResolvedValue(null);
    expect(await refusal(post())).toEqual(['404 NOT_FOUND']);
    expect(mocks.unitOfWork).toHaveBeenCalledTimes(1);
  });

  it('names no keeper of a store that has none, keeps the id of one whom the directory no longer names, and nobody whose session says no name', async () => {
    mocks.nameOfKeeper.mockResolvedValue(null);
    await post();
    mocks.store.mockResolvedValue({ ...STORE, responsibleEmployeeId: null });
    await post(keeper());
    expect(mocks.moveStatus.mock.calls.map(([, , set]) => set as object)).toMatchObject([
      { keeperEmployeeId: KEPT_BY, keeperName: null },
      { postedByUserId: BY, postedByName: null, keeperEmployeeId: null, keeperName: null },
    ]);
  });

  it('counts every line on its request and takes it off the stock, at one instant and in one transaction', async () => {
    await post();
    expect(mocks.issueLines.mock.calls).toEqual([
      [
        { materialRequestId: REQUEST, warehouseId: id(CAIRO), lines: out },
        { userId: KEEPER, at: AT },
        SESSION,
      ],
    ]);
    expect(mocks.shortage.mock.calls).toEqual([[LEGS]]);
    expect(mocks.ensureRows.mock.calls).toEqual([
      [[PAPER, PENS].map((line) => ({ warehouseId: CAIRO, itemId: itemOf(line) }))],
    ]);
    expect(mocks.postLegs.mock.calls).toEqual([
      [
        LEGS,
        { docType: 'stockIssue', docId: id(ISSUE), docNumber: NUMBER },
        { at: AT, byUserId: BY },
        SESSION,
      ],
    ]);
  });

  it('tells all of it after its commit: the two rows, the stock’s room, whoever asked, its event, and last what ran down', async () => {
    const after = await post();
    // The request as the issue left it, and not as the posting first read it.
    const left = given();
    expect(mocks.posted.mock.calls).toEqual([[draft(), after, left.request]]);
    expect(mocks.requestIssued.mock.calls).toEqual([[left, { id: ISSUE, number: NUMBER }]]);
    expect(mocks.signalStock.mock.calls).toEqual([[CAIRO_BRANCH]]);
    expect(mocks.notified.mock.calls).toEqual([[left.request]]);
    // Something of the request is left, so it did not end.
    expect(mocks.requestClosed).not.toHaveBeenCalled();
    expect(mocks.announced.mock.calls).toEqual([[after]]);
    expect(mocks.belowMin.mock.calls).toEqual([
      [
        { warehouseId: id(CAIRO), code: 'CAI-01', branchId: id(CAIRO_BRANCH) },
        { docType: 'stockIssue', docId: id(ISSUE), docNumber: NUMBER },
        DOWN,
      ],
    ]);
  });

  it('and that its request ended, when nothing of it is left, between whoever asked and its own event', async () => {
    const ended = { ...given({ status: 'closed', issueStatus: 'fullyIssued' }), closed: true };
    mocks.issueLines.mockResolvedValue(ended);
    await post();
    expect(mocks.requestClosed.mock.calls).toEqual([[ended.request]]);
    const turns = [mocks.unitOfWork, ...TOLD()].map(({ mock }) => mock.invocationCallOrder[0] ?? 0);
    expect(turns).toEqual([...turns].sort((a, b) => a - b));
    expect(new Set(turns)).toHaveLength(8);
  });

  it('waits for every collection it writes, its number’s series and its stock’s rows, and opens the transaction then', async () => {
    await post();
    const opened = mocks.unitOfWork.mock.invocationCallOrder[0] ?? 0;
    for (const waited of [
      ...[mocks.requestsReady, mocks.stockReady, mocks.ensureCounter, mocks.ensureRows],
    ]) {
      expect(waited).toHaveBeenCalledTimes(1);
      expect(waited.mock.invocationCallOrder[0]).toBeLessThan(opened);
    }
  });

  it('one whose transaction the database runs again answers with the attempt that stood, and tells once', async () => {
    mocks.unitOfWork.mockImplementation(async (work: (session: object) => Promise<unknown>) => {
      await work(SESSION);
      return work(SESSION);
    });
    mocks.nextNumber.mockResolvedValueOnce(42).mockResolvedValueOnce(43);
    const after = await post();
    expect(after).toMatchObject({ number: 'ISS-2027-000043' });
    expect(mocks.posted.mock.calls[0]?.[1]).toBe(after);
    for (const told of TOLD().filter((next) => next !== mocks.requestClosed)) {
      expect(told).toHaveBeenCalledTimes(1);
    }
  });

  it('is refused by all that its request refuses, before its store is asked what it holds and before anything is waited for', async () => {
    mocks.findById.mockResolvedValue(
      stockIssue({
        lines: [
          { ...lines[0], qty: 8 },
          { ...lines[1], mrLineId: id(KEEPER) },
        ],
      }),
    );
    expect(await refusal(post())).toEqual([
      BLOCKED,
      'lines.0.qty · qtyTooLarge',
      'lines.1.mrLineId · unknownLine',
    ]);
    mocks.findById.mockResolvedValue(stockIssue({ lines: [] }));
    expect(await refusal(post())).toEqual([BLOCKED, 'lines · noLines']);
    mocks.findById.mockResolvedValue(draft());
    mocks.request.mockResolvedValue(request({ status: 'closed' }));
    expect(await refusal(post())).toEqual(NOT_ISSUABLE);
    mocks.request.mockResolvedValue(null);
    expect(await refusal(post())).toEqual(['404 NOT_FOUND']);
    expect(mocks.shortage).not.toHaveBeenCalled();
    expect(mocks.ensureCounter).not.toHaveBeenCalled();
    expect(mocks.unitOfWork).not.toHaveBeenCalled();
    silent();
  });

  it('and by what its store does not hold, before it takes a number', async () => {
    const short = new ConflictError('the warehouse does not hold this much of the item');
    mocks.shortage.mockResolvedValue(short);
    await expect(post()).rejects.toBe(short);
    expect(mocks.ensureCounter).not.toHaveBeenCalled();
    expect(mocks.unitOfWork).not.toHaveBeenCalled();
    silent();
  });

  it('a second press hears that the issue is posted, not that its lines ask for what its twin gave out', async () => {
    mocks.request.mockResolvedValue(request({ lines: [asked(PENS, { issuedQty: 8 })] }));
    for (const [now, told] of [
      [
        stockIssue({ status: 'posted', __v: 3 }),
        ['422 ADMINISTRATION_INVALID_TRANSITION', 'status · posted'],
      ],
      [stockIssue({ __v: 3 }), ['409 STALE_DOCUMENT']],
      [null, ['404 NOT_FOUND']],
      // The draft that it was: the lines are the answer.
      [stockIssue(), [BLOCKED, 'lines.0.qty · qtyTooLarge']],
    ] as const) {
      mocks.findById.mockReset();
      mocks.findById.mockResolvedValueOnce(stockIssue()).mockResolvedValueOnce(now);
      expect(await refusal(post())).toEqual(told);
      expect(mocks.findById.mock.calls).toEqual([
        [ISSUE, INSIDE],
        [ISSUE, INSIDE],
      ]);
    }
    expect(mocks.unitOfWork).not.toHaveBeenCalled();
  });

  it('one that another act overtook is told what became of it, and touches neither its request nor the stock', async () => {
    mocks.moveStatus.mockResolvedValue(null);
    for (const [now, told] of [
      [
        stockIssue({ status: 'posted', __v: 3 }),
        ['422 ADMINISTRATION_INVALID_TRANSITION', 'status · posted'],
      ],
      [stockIssue({ __v: 3 }), ['409 STALE_DOCUMENT']],
      [null, ['404 NOT_FOUND']],
    ] as const) {
      mocks.findById.mockResolvedValueOnce(draft()).mockResolvedValueOnce(now);
      expect(await refusal(post())).toEqual(told);
    }
    expect(mocks.issueLines).not.toHaveBeenCalled();
    expect(mocks.postLegs).not.toHaveBeenCalled();
    silent();
  });

  it('a request that has no room any more says what is left, read again in the transaction; one that has room is our own fault', async () => {
    mocks.issueLines.mockResolvedValue(null);
    mocks.request
      .mockResolvedValueOnce(request())
      .mockResolvedValueOnce(request({ lines: [asked(PAPER), asked(PENS, { issuedQty: 7 })] }));
    const act = post();
    expect(await refusal(act)).toEqual([BLOCKED, 'lines.1.qty · qtyTooLarge']);
    await expect(act).rejects.toMatchObject({ details: [{ message: '1' }] });
    expect(mocks.request.mock.calls).toEqual([
      [REQUEST, undefined],
      [REQUEST, SESSION],
    ]);
    // One that was cancelled or closed between the two says that.
    mocks.request
      .mockResolvedValueOnce(request())
      .mockResolvedValueOnce(request({ status: 'cancelled' }));
    expect(await refusal(post())).toEqual(NOT_ISSUABLE);
    await expect(post()).rejects.toBeInstanceOf(InternalError);
    expect(mocks.postLegs).not.toHaveBeenCalled();
    silent();
  });

  it('throws on whatever the ledger refuses, and tells nobody', async () => {
    const short = new ConflictError('the stock row of this item is not ready yet, try again');
    mocks.postLegs.mockRejectedValueOnce(short);
    await expect(post()).rejects.toBe(short);
    silent();
  });
});

describe('the record (P6 plan §6.6)', () => {
  const TWIN = '64a0000000000000000000f4';
  const twin = {
    _id: id(TWIN),
    createdBy: id(OMAR),
    createdAt: new Date('2027-01-01T10:00:00.000Z'),
  };
  const posted = {
    status: 'posted',
    number: 'ISS-2027-000001',
    businessDate: new Date('2027-01-02T00:00:00.000Z'),
    postedAt: new Date('2027-01-02T08:00:00.000Z'),
    postedByUserId: id(KEEPER),
  };
  const cancelled = {
    status: 'cancelled',
    cancelledAt: new Date('2027-01-02T08:00:00.000Z'),
    cancelledByUserId: id(KEEPER),
  };
  beforeEach(() => {
    mocks.draftsOn.mockResolvedValue([twin, stockIssue()]);
    mocks.names.mockResolvedValue(new Map([[OMAR, { displayName: names('عمر فؤاد') }]]));
    mocks.onHand.mockResolvedValue(new Map([[itemOf(PENS), 4]]));
  });
  const leaves = async (over: object, ctx: AuthContext) => {
    const doc = stockIssue(over);
    const record = await service.recordOf(doc, ctx);
    const read = { ...record, signedCopyScan: 'pending' as const };
    return toAdministrationStockIssueDetailDto(doc, read, service.actionsFor(doc, record, ctx));
  };
  const line = {
    lineId: KEPT_LINE,
    mrLineId: PENS,
    itemId: itemOf(PENS),
    itemCode: 'ITM-00001',
    itemName: names('كما في الطلب'),
    unitId: PIECE,
    unitName: names('قطعة'),
    qty: 3,
    notes: null,
    // Of a posted one alone.
    returnedQty: null,
    returnableQty: null,
  };
  const row = {
    id: ISSUE,
    number: null,
    status: 'draft',
    warehouse: { warehouseId: CAIRO, code: 'CAI-01', name: names('المخزن'), branchName: null },
    branchId: CAIRO_BRANCH,
    branchName: names('القاهرة'),
    materialRequestId: REQUEST,
    materialRequestNumber: 'MR-2026-000004',
    departmentId: DEPARTMENT,
    departmentName: names('الحسابات'),
    recipientEmployeeId: HALA,
    recipientName: 'هالة عادل',
    lineCount: 1,
    postedAt: null,
    createdByUserId: KEEPER,
    createdAt: '2027-01-01T22:30:00.000Z',
    version: 2,
    businessDate: null,
    notes: null,
    postedByUserId: null,
    cancelledAt: null,
    cancelledByUserId: null,
    signedCopy: null,
    printCount: 0,
    lastPrintedAt: null,
  };
  const files = { key: 'signedCopy', permission: CREATE, enabled: true, reason: null };

  it('of a draft leaves whole for its writer: what is left, what the store holds, the other drafts, and the acts', async () => {
    const dto = await leaves({}, keeper());
    const { recipient, ...rest } = dto;
    expect(rest).toEqual({
      ...row,
      lines: [{ ...line, leftQty: 6, onHandQty: 4, unitNow: null }],
      issuable: true,
      otherDrafts: [{ id: TWIN, writtenBy: names('عمر فؤاد'), day: '2027-01-01' }],
      returns: [],
      availableActions: [
        { key: 'edit', permission: CREATE, enabled: true, reason: null },
        { key: 'post', permission: CREATE, enabled: true, reason: null },
        { key: 'cancel', permission: CREATE, enabled: true, reason: null },
      ],
    });
    expect(recipient).toMatchObject({
      employeeCode: 'E-7',
      jobTitle: names('كاتب'),
      departmentName: names('الحسابات'),
    });
    // Its own writer is not among those asked for, and it is not one of its own twins.
    expect(mocks.names).toHaveBeenCalledWith([OMAR]);
    expect(mocks.onHand.mock.calls).toEqual([[id(CAIRO), [id(itemOf(PENS))]]]);
  });

  it('what the store holds is told to whoever may edit the draft alone: to another reader nobody even reads it', async () => {
    for (const ctx of [
      caller({ [VIEW]: 'organization' }),
      caller({ [VIEW]: 'organization', [CREATE]: 'branch' }, { branchId: GIZA_BRANCH }),
      caller({ [VIEW]: 'branch', [CREATE]: 'department' }, { departmentId: DEPARTMENT }),
    ]) {
      const dto = await leaves({}, ctx);
      expect(dto.lines).toEqual([{ ...line, leftQty: 6, onHandQty: null, unitNow: null }]);
      expect(dto.otherDrafts).toHaveLength(1);
      expect(dto.availableActions.filter(({ enabled }) => enabled)).toEqual([]);
    }
    expect(mocks.onHand).not.toHaveBeenCalled();
  });

  it('an item the store has no row of, or a line its request has lost, is none', async () => {
    mocks.onHand.mockResolvedValue(new Map());
    mocks.request.mockResolvedValue(request({ lines: [asked(TONER)] }));
    expect((await leaves({}, keeper())).lines).toMatchObject([{ leftQty: 0, onHandQty: 0 }]);
  });

  it('a unit that its item has since left is told beside the line', async () => {
    const BOX = '64a0000000000000000000e2';
    mocks.items.mockResolvedValue(
      new Map([[itemOf(PENS), { item: { unitId: id(BOX) }, snap: { unitName: names('علبة') } }]]),
    );
    expect((await leaves({}, keeper())).lines).toMatchObject([
      { unitId: PIECE, unitNow: { unitId: BOX, unitName: names('علبة') } },
    ]);
  });

  it('on a request that gives out no more: nothing is left, its edit and its posting are held back, and its cancel is not', async () => {
    for (const gone of [request({ status: 'closed' }), null]) {
      mocks.request.mockResolvedValue(gone);
      const dto = await leaves({}, keeper());
      expect(dto).toMatchObject({ issuable: false, lines: [{ leftQty: 0 }] });
      expect(dto.availableActions.map(({ key, reason }) => [key, reason])).toEqual([
        ['edit', 'notIssuable'],
        ['post', 'notIssuable'],
        ['cancel', null],
      ]);
    }
  });

  it('of one that ended says what was, and reads nothing of its request or its store', async () => {
    const ended = {
      ...row,
      lines: [{ ...line, leftQty: null, onHandQty: null, unitNow: null }],
      issuable: null,
      otherDrafts: [],
      returns: [],
      availableActions: [],
    };
    expect(await leaves(posted, keeper())).toMatchObject({
      ...ended,
      availableActions: [files],
      lines: [{ ...ended.lines[0], returnedQty: 0, returnableQty: 3 }],
      status: 'posted',
      number: 'ISS-2027-000001',
      businessDate: '2027-01-02',
      postedAt: '2027-01-02T08:00:00.000Z',
      postedByUserId: KEEPER,
    });
    mocks.returns.mockClear();
    expect(await leaves(cancelled, keeper())).toMatchObject({
      ...ended,
      status: 'cancelled',
      cancelledAt: '2027-01-02T08:00:00.000Z',
      cancelledByUserId: KEEPER,
    });
    // Nothing ever went out of it, so nothing is asked of what came back.
    expect(mocks.returns).not.toHaveBeenCalled();
    for (const unread of [mocks.request, mocks.items, mocks.draftsOn, mocks.onHand]) {
      expect(unread).not.toHaveBeenCalled();
    }
  });

  it('of a posted one says how often it was printed and when last, and its paper as it was signed, with its scan state', async () => {
    const copy = '64a0000000000000000000e9';
    const signedCopy = {
      fileId: id(copy),
      fileName: 'signed.pdf',
      mime: 'application/pdf',
      size: 5,
      uploadedAt: new Date('2027-01-03T08:00:00.000Z'),
    };
    const lastPrintedAt = new Date('2027-01-02T09:00:00.000Z');
    const doc = { ...posted, printCount: 2, lastPrintedAt, signedCopy };
    expect(await leaves(doc, keeper())).toMatchObject({
      printCount: 2,
      lastPrintedAt: '2027-01-02T09:00:00.000Z',
      signedCopy: { fileId: copy, fileName: 'signed.pdf', scanStatus: 'pending' },
    });
  });

  it('of a posted one says what came back of each line, and every return posted of it, each opening by the returns’ own key', async () => {
    const back = (over: object) => ({
      id: '64a0000000000000000000f5',
      number: 'RTN-2027-000001',
      // Half past midnight in Cairo, of the day after.
      postedAt: new Date('2027-01-02T22:30:00.000Z'),
      branchId: CAIRO_BRANCH,
      hasDamaged: false,
      ...over,
    });
    mocks.returns.mockResolvedValue([
      back({}),
      back({ id: '64a0000000000000000000f6', number: 'RTN-2027-000002', hasDamaged: true }),
    ]);
    const lines = [{ ...copied(PENS), _id: id(KEPT_LINE), qty: 3, returnedQty: 2 }];
    const told = async (ctx: AuthContext) => leaves({ ...posted, lines }, ctx);

    const writer = await told(keeper());
    expect(writer.lines).toMatchObject([{ qty: 3, returnedQty: 2, returnableQty: 1 }]);
    expect(writer.returns).toEqual([
      { opens: false, id: null, number: 'RTN-2027-000001', day: '2027-01-03', hasDamaged: false },
      { opens: false, id: null, number: 'RTN-2027-000002', day: '2027-01-03', hasDamaged: true },
    ]);
    expect(writer.availableActions).toEqual([files]);
    expect(mocks.returns.mock.calls).toEqual([[ISSUE]]);

    const reader = await told(caller({ [VIEW]: 'branch', [RETURN_VIEW]: 'branch' }));
    expect(reader.returns.map(({ opens, id: shown }) => [opens, shown])).toEqual([
      [true, '64a0000000000000000000f5'],
      [true, '64a0000000000000000000f6'],
    ]);
    // A key of returns over another branch opens none of them, and writes none of them either.
    const elsewhere = caller(
      { [VIEW]: 'organization', [RETURN_VIEW]: 'branch', [RETURN]: 'branch' },
      { branchId: GIZA_BRANCH },
    );
    const away = await told(elsewhere);
    expect(away.returns.map(({ opens }) => opens)).toEqual([false, false]);
    expect(away.availableActions).toEqual([
      { key: 'return', permission: RETURN, enabled: false, reason: 'outOfReach' },
    ]);
    const returner = await told(caller({ [VIEW]: 'branch', [RETURN]: 'branch' }));
    expect(returner.availableActions).toEqual([
      { key: 'return', permission: RETURN, enabled: true, reason: null },
    ]);
  });

  it('and where the returns cannot be read, the record is not: what came back is never told as none', async () => {
    mocks.returns.mockRejectedValue(new Error('the read failed'));
    await expect(leaves(posted, keeper())).rejects.toThrow('the read failed');
  });
});

describe('the register (P6 plan §4.1)', () => {
  /** The filter and the reach a query is read with. */
  const asks = async (
    query: Partial<Parameters<typeof service.list>[0]>,
    ctx: AuthContext = keeper(),
  ) => {
    await service.list({ page: 1, pageSize: 25, ...query }, ctx);
    return mocks.list.mock.lastCall?.[0] as { filter: Record<string, unknown>; scope: object };
  };

  it('is paged newest first, by when each was begun', async () => {
    expect(await asks({ page: 3, pageSize: 50 })).toMatchObject({
      filter: {},
      page: 3,
      pageSize: 50,
      sortBy: 'createdAt',
      sortDir: 'desc',
    });
  });

  it('is asked under the reader’s `.view`, by each filter at its own field', async () => {
    const { filter, scope } = await asks({
      status: ['draft', 'posted'],
      warehouseId: CAIRO,
      materialRequestId: REQUEST,
      departmentIds: [DEPARTMENT, GIZA_BRANCH],
      recipientEmployeeId: HALA,
      itemId: itemOf(PENS),
    });
    expect(filter).toEqual({
      status: { $in: ['draft', 'posted'] },
      warehouseId: id(CAIRO),
      materialRequestId: id(REQUEST),
      'department.departmentId': { $in: [id(DEPARTMENT), id(GIZA_BRANCH)] },
      recipientEmployeeId: id(HALA),
      'lines.itemId': id(itemOf(PENS)),
    });
    expect(scope).toMatchObject({ scope: 'branch', branchId: CAIRO_BRANCH });
    expect((await asks({}, caller({ [CREATE]: 'organization' }))).scope).toMatchObject({
      scope: 'own',
    });
  });

  it('reads a day as Cairo’s, of the posting, both ends included', async () => {
    const { filter } = await asks({ from: '2026-12-01', to: '2026-12-24' });
    expect(filter).toEqual({
      postedAt: {
        $gte: new Date('2026-11-30T22:00:00.000Z'),
        $lt: new Date('2026-12-24T22:00:00.000Z'),
      },
    });
    expect((await asks({ from: '2026-12-01' })).filter).toEqual({
      postedAt: { $gte: new Date('2026-11-30T22:00:00.000Z') },
    });
  });

  it('searches the start of the issue’s number and of its request’s, as it was typed', async () => {
    const { filter } = await asks({ search: 'mr-2026' });
    const clauses = filter.$or as Record<string, RegExp>[];
    expect(clauses.map((clause) => Object.keys(clause))).toEqual([
      ['number'],
      ['materialRequestNumber'],
    ]);
    for (const clause of clauses) {
      const [start] = Object.values(clause);
      expect(start?.test('MR-2026-000004')).toBe(true);
      expect(start?.test('ISS MR-2026-000004')).toBe(false);
    }
    // A sign of a pattern is a letter like another.
    const [typed] = (await asks({ search: '.*' })).filter.$or as { number: RegExp }[];
    expect(typed?.number.test('ISS-2027-000001')).toBe(false);
    expect((await asks({ search: '' })).filter).toEqual({});
  });
});
