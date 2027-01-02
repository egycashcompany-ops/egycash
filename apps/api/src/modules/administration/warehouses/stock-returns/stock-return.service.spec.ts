// What the returns' service answers and hands to its repository (P6 plan §4.2, §6.6, §7.7), over mocked reads:
// each refusal of a create before the next thing is read, what a draft stores of its issue, of whoever brought
// the goods and of what was sent, what an edit leaves alone, what a posting writes, in what order and what it
// tells, why an act that missed is refused, what the record says beside the return, and what the register is
// asked. The issues' own rules are the real ones. The same acts run through their routes, on a real database,
// in `administration-stock-returns.spec.ts` and `administration-stock-return-postings.spec.ts`.
import {
  ADMINISTRATION_POSTING_STATUSES,
  POSTING_IS_POSTED,
  type DataScope,
} from '@ecms/contracts';
import { Types } from 'mongoose';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppError, ConflictError, InternalError, NotFoundError } from '../../../../shared/errors';
import type { AuthContext } from '../../../../shared/types';
import type { AdministrationStockIssueDoc } from '../stock-issues/index';
import type { AdministrationStockReturnDoc } from './stock-return.model';

const mocks = vi.hoisted(() => ({
  within: vi.fn(),
  issue: vi.fn(),
  store: vi.fn(),
  find: vi.fn(),
  reached: vi.fn(),
  copied: vi.fn(),
  items: vi.fn(),
  ready: vi.fn(),
  create: vi.fn(),
  updateById: vi.fn(),
  moveStatus: vi.fn(),
  findById: vi.fn(),
  list: vi.fn(),
  created: vi.fn(),
  edited: vi.fn(),
  cancelled: vi.fn(),
  posted: vi.fn(),
  highestNumber: vi.fn(),
  ensureCounter: vi.fn(),
  nextNumber: vi.fn(),
  nameOfKeeper: vi.fn(),
  issuesReady: vi.fn(),
  takeBack: vi.fn(),
  signalIssue: vi.fn(),
  stockReady: vi.fn(),
  ensureRows: vi.fn(),
  postLegs: vi.fn(),
  signalStock: vi.fn(),
  announced: vi.fn(),
  hook: vi.fn(),
  unitOfWork: vi.fn(),
}));
vi.mock('../../../../platform/kernel/unit-of-work', () => ({ unitOfWork: mocks.unitOfWork }));
vi.mock('../../shared/counter.model', () => ({
  ensureCounter: mocks.ensureCounter,
  nextNumber: mocks.nextNumber,
}));
vi.mock('../../shared/test-hooks', () => ({ runAdministrationHook: mocks.hook }));
vi.mock('./stock-return-events', () => ({ announceStockReturnPosted: mocks.announced }));
vi.mock('./stock-return.repository', () => ({
  administrationStockReturnRepository: {
    highestNumber: mocks.highestNumber,
    ensureCollection: mocks.ready,
    create: mocks.create,
    updateById: mocks.updateById,
    moveStatus: mocks.moveStatus,
    findById: mocks.findById,
    list: mocks.list,
  },
}));
vi.mock('./stock-return-audit', () => ({
  auditStockReturnCreated: mocks.created,
  auditStockReturnEdited: mocks.edited,
  auditStockReturnCancelled: mocks.cancelled,
  auditStockReturnPosted: mocks.posted,
}));
vi.mock('../stock-issues/index', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  stockIssueWithin: mocks.within,
  stockIssueForReturn: mocks.issue,
  stockIssuesReady: mocks.issuesReady,
  takeBackIssued: mocks.takeBack,
  signalStockIssueAndRequest: mocks.signalIssue,
}));
vi.mock('../stock/index', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  stockReady: mocks.stockReady,
  ensureStockRows: mocks.ensureRows,
  postStockLegs: mocks.postLegs,
  signalStock: mocks.signalStock,
}));
vi.mock('../warehouses/index', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  warehouseToFileOn: mocks.store,
}));
vi.mock('../../catalog/items/index', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  itemSnapsOf: mocks.items,
}));
vi.mock('../../people/index', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  administrationPeopleService: {
    find: mocks.find,
    get: mocks.reached,
    nameOfKeeper: mocks.nameOfKeeper,
  },
  personCopied: mocks.copied,
}));

const { administrationStockReturnService: service } = await import('./stock-return.service');
const { toAdministrationStockReturnDetailDto } = await import('../../administration.mappers');

const VIEW = 'administrationStockReturn.view';
const CREATE = 'administrationStockReturn.create';
const id = (hex: string) => new Types.ObjectId(hex);
const [CAIRO_BRANCH, GIZA_BRANCH] = ['64a0000000000000000000b1', '64a0000000000000000000b2'];
const CAIRO = '64a0000000000000000000d1';
const DEPARTMENT = '64a0000000000000000000d7';
const [PENS, PAPER] = ['64a0000000000000000000a1', '64a0000000000000000000a2'];
const itemOf = (line: string) => `${line.slice(0, 20)}${line.slice(22)}ff`;
const [ISSUE, RETURN] = ['64a0000000000000000000f3', '64a0000000000000000000f5'];
const PIECE = '64a0000000000000000000e1';
const KEPT_LINE = '64a0000000000000000000aa';
const KEEPER = '64a000000000000000000011';
/** Whoever received the goods, and a colleague who brought some of them back. */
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
/** A line that gave out nine, of which two came back. */
const given = (line: string, over: object = {}) => ({
  _id: id(line),
  mrLineId: id('64a0000000000000000000ab'),
  itemId: id(itemOf(line)),
  itemCode: 'ITM-00001',
  itemName: names('كما في الإذن'),
  unitId: id(PIECE),
  unitName: names('قطعة'),
  qty: 9,
  returnedQty: 2,
  notes: 'ما كتبه أمين المخزن',
  ...over,
});
/** Posted, from Cairo's store, to HALA. */
const issue = (over: object = {}): AdministrationStockIssueDoc =>
  ({
    _id: id(ISSUE),
    number: 'ISS-2027-000004',
    status: 'posted',
    warehouseId: id(CAIRO),
    warehouse: { code: 'CAI-01', name: names('كما كان يسمى'), branchName: null },
    branchId: id(CAIRO_BRANCH),
    branch: { code: 'CAI', name: names('كما كان يسمى') },
    department: { departmentId: id(DEPARTMENT), departmentName: names('الحسابات') },
    recipientEmployeeId: id(HALA),
    recipientName: 'هالة عادل',
    lines: [given(PENS), given(PAPER)],
    ...over,
  }) as unknown as AdministrationStockIssueDoc;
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

const sent = (issueLineId: string, qty: number, over: object = {}) => ({
  issueLineId,
  qty,
  condition: 'good' as const,
  reasonCode: 'surplus' as const,
  ...over,
});
/** What a line stores of the issue's, whatever was sent beside it. */
const copied = (line: string, over: object = {}) => ({
  _id: expect.any(Types.ObjectId) as Types.ObjectId,
  issueLineId: id(line),
  itemId: id(itemOf(line)),
  itemCode: 'ITM-00001',
  itemName: names('كما في الإذن'),
  unitId: id(PIECE),
  unitName: names('قطعة'),
  condition: 'good',
  reasonCode: 'surplus',
  reason: null,
  notes: null,
  ...over,
});
/** A draft in which HALA brings back three of the pens. */
const stockReturn = (over: object = {}): AdministrationStockReturnDoc =>
  ({
    _id: id(RETURN),
    __v: 2,
    number: null,
    businessDate: null,
    status: 'draft',
    warehouseId: id(CAIRO),
    warehouse: { code: 'CAI-01', name: names('المخزن'), branchName: null },
    branchId: id(CAIRO_BRANCH),
    branch: { code: 'CAI', name: names('القاهرة') },
    stockIssueId: id(ISSUE),
    stockIssueNumber: 'ISS-2027-000004',
    department: { departmentId: id(DEPARTMENT), departmentName: names('الحسابات') },
    returnedByEmployeeId: id(HALA),
    returnedByName: 'هالة عادل',
    returnedBy: SNAP,
    notes: null,
    lines: [{ ...copied(PENS), _id: id(KEPT_LINE), qty: 3 }],
    attachments: [],
    signedCopy: null,
    postedAt: null,
    postedByUserId: null,
    cancelledAt: null,
    cancelledByUserId: null,
    createdAt: new Date('2027-01-01T22:30:00.000Z'),
    createdBy: id(KEEPER),
    ...over,
  }) as unknown as AdministrationStockReturnDoc;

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
const NOT_POSTED = [BLOCKED, 'stockIssueId · notPosted'];

beforeEach(() => {
  vi.resetAllMocks();
  mocks.within.mockResolvedValue(issue());
  mocks.issue.mockResolvedValue(issue());
  mocks.store.mockResolvedValue(STORE);
  mocks.find.mockImplementation(async (employeeId: string) => ({ employeeId, status: 'active' }));
  mocks.reached.mockResolvedValue({});
  mocks.copied.mockResolvedValue({ name: 'هالة عادل', snap: SNAP });
  mocks.items.mockResolvedValue(new Map());
  mocks.findById.mockResolvedValue(stockReturn());
  mocks.create.mockImplementation(async (row: object) => row);
  mocks.updateById.mockImplementation(async () => stockReturn({ __v: 3 }));
});

describe('a create (P6 plan §4.2)', () => {
  const create = (
    over: Partial<Parameters<typeof service.create>[0]> = {},
    ctx: AuthContext = keeper(),
  ) =>
    service.create(
      { stockIssueId: ISSUE, returnedByEmployeeId: HALA, lines: [sent(PENS, 3)], ...over },
      ctx,
    );

  it('stores what the issue says of itself and of its lines, what the store is, who brought the goods, and what was sent', async () => {
    const damaged = { condition: 'damaged', reasonCode: 'other', reason: 'ابتلّ', notes: 'علبة' };
    await create({
      notes: 'جاءت مساءً',
      lines: [sent(PAPER.toUpperCase(), 7), sent(PENS, 1, damaged)],
    });
    expect(mocks.create).toHaveBeenCalledTimes(1);
    const [row, by] = mocks.create.mock.calls[0] as [AdministrationStockReturnDoc, object];
    expect(row).toEqual({
      status: 'draft',
      warehouseId: id(CAIRO),
      warehouse: STORE.snap,
      branchId: id(CAIRO_BRANCH),
      branch: STORE.branch,
      stockIssueId: id(ISSUE),
      stockIssueNumber: 'ISS-2027-000004',
      department: { departmentId: id(DEPARTMENT), departmentName: names('الحسابات') },
      returnedByEmployeeId: id(HALA),
      returnedByName: 'هالة عادل',
      returnedBy: SNAP,
      notes: 'جاءت مساءً',
      lines: [copied(PAPER, { qty: 7 }), copied(PENS, { qty: 1, ...damaged })],
    });
    expect(by).toEqual({ by: KEEPER });
    expect(mocks.ready.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.create.mock.invocationCallOrder[0] ?? 0,
    );
    expect(mocks.created).toHaveBeenCalledWith(row);
  });

  it('looks for the issue under the returns’ own key, and answers what that does not find as what is not there', async () => {
    mocks.within.mockResolvedValue(null);
    const issues = { 'administrationStockIssue.view': 'organization' } as const;
    for (const ctx of [keeper(), caller(issues)]) {
      expect(await refusal(create({}, ctx))).toEqual(['404 NOT_FOUND']);
    }
    expect(mocks.within.mock.calls).toEqual([
      [ISSUE, expect.objectContaining({ scope: 'branch', branchId: CAIRO_BRANCH })],
      // A key of issues, over the whole company, lends this one nothing.
      [ISSUE, expect.objectContaining({ scope: 'own' })],
    ]);
    expect(mocks.find).not.toHaveBeenCalled();
  });

  it('then one whose branch the key does not write in whole, then one of another branch than the top bar’s, before the issue is judged', async () => {
    mocks.within.mockResolvedValue(issue({ status: 'draft', number: null }));
    const department = caller({ [CREATE]: 'department' }, { departmentId: DEPARTMENT });
    expect(await refusal(create({}, department))).toEqual(['403 FORBIDDEN']);
    const company = (activeBranchId: string) =>
      caller({ [CREATE]: 'organization' }, { activeBranchId });
    expect(await refusal(create({}, company(GIZA_BRANCH)))).toEqual([
      '400 VALIDATION_FAILED',
      'branchId · OUT_OF_REACH',
    ]);
    expect(await refusal(create({}, company(CAIRO_BRANCH)))).toEqual(NOT_POSTED);
  });

  it('is of a posted issue alone, whatever its lines are, and says so before anybody is looked for', async () => {
    mocks.find.mockResolvedValue(null);
    for (const status of ADMINISTRATION_POSTING_STATUSES) {
      mocks.within.mockResolvedValue(issue({ status }));
      for (const lines of [[], [sent(PENS, 99), sent(PENS, 1)]]) {
        expect(await refusal(create({ lines })), status).toEqual(
          POSTING_IS_POSTED[status] ? ['404 NOT_FOUND'] : NOT_POSTED,
        );
      }
    }
    mocks.find.mockResolvedValue({ employeeId: HALA, status: 'active' });
    mocks.within.mockResolvedValue(issue());
    await create({ lines: [] });
    expect(mocks.create).toHaveBeenCalledTimes(1);
  });

  it('names whoever received the goods wherever they work, and anybody else within the writer’s own box', async () => {
    const lines = [sent(PENS, 99)];
    mocks.find.mockResolvedValue(null);
    expect(await refusal(create({ lines }))).toEqual(['404 NOT_FOUND']);
    mocks.find.mockImplementation(async (employeeId: string) => ({ employeeId, status: 'exited' }));
    await create({ returnedByEmployeeId: HALA.toUpperCase() });
    expect(mocks.reached).not.toHaveBeenCalled();

    mocks.reached.mockRejectedValueOnce(new NotFoundError('employee not found'));
    expect(await refusal(create({ returnedByEmployeeId: OMAR, lines }))).toEqual(['404 NOT_FOUND']);
    expect(mocks.reached).toHaveBeenLastCalledWith(OMAR, [
      expect.objectContaining({ scope: 'branch', branchId: CAIRO_BRANCH }),
    ]);
    // One who has left brings goods back all the same (OD-44 A).
    await create({ returnedByEmployeeId: OMAR });
    expect(mocks.create).toHaveBeenCalledTimes(2);
  });

  it('is told everything its issue refuses of its lines in one answer, and stores nothing', async () => {
    const lines = [
      sent('64a0000000000000000000a9', 1),
      // Nine were given out and two came back: seven may still.
      sent(PENS, 8),
      sent(PENS.toUpperCase(), 1),
    ];
    const act = create({ lines });
    expect(await refusal(act)).toEqual([
      BLOCKED,
      'lines.0.issueLineId · unknownLine',
      'lines.1.qty · qtyTooLarge',
      'lines.2.issueLineId · duplicateLine',
    ]);
    await expect(act).rejects.toMatchObject({
      details: expect.arrayContaining([
        expect.objectContaining({ code: 'qtyTooLarge', message: '7' }),
      ]) as unknown,
    });
    expect(mocks.create).not.toHaveBeenCalled();
    await create({ lines: [sent(PENS, 7)] });
    expect(mocks.create).toHaveBeenCalledTimes(1);
  });

  it('is written on a store that has retired since: its posting is what that holds back', async () => {
    mocks.store.mockResolvedValue({ ...STORE, isActive: false });
    await create();
    expect(mocks.create).toHaveBeenCalledTimes(1);
  });

  it('is our own fault of an issue posted without a number, and stores nothing', async () => {
    mocks.within.mockResolvedValue(issue({ number: null }));
    await expect(create()).rejects.toBeInstanceOf(InternalError);
    expect(mocks.create).not.toHaveBeenCalled();
  });
});

describe('an edit (P6 plan §4.2)', () => {
  type Sent = Omit<Parameters<typeof service.update>[1], 'version'>;
  const edit = (input: Sent, ctx: AuthContext = keeper()) =>
    service.update(RETURN, { version: 2, ...input }, ctx);
  /** What it stored. */
  const set = () => mocks.updateById.mock.lastCall?.[1] as Record<string, unknown>;
  const REFRESHED = { warehouse: STORE.snap, branch: STORE.branch };

  it('writes what was sent and the store as it is called now, and leaves the rest alone, its returner and its lines too', async () => {
    await edit({ notes: 'جاءت مساءً' });
    expect(set()).toEqual({ ...REFRESHED, notes: 'جاءت مساءً' });
    expect(mocks.updateById.mock.calls[0]?.[2]).toEqual({
      by: KEEPER,
      version: 2,
      scope: expect.objectContaining({ scope: 'branch', branchId: CAIRO_BRANCH }) as object,
    });
    expect(mocks.find).not.toHaveBeenCalled();
    expect(mocks.edited).toHaveBeenCalledWith(stockReturn(), stockReturn({ __v: 3 }));
    // Its issue is the return's for good, asked by its id alone.
    expect(mocks.issue.mock.calls).toEqual([[ISSUE]]);
  });

  it('clears what it sends as null, and all its lines when it sends none', async () => {
    await edit({ notes: null, lines: [] });
    expect(set()).toEqual({ ...REFRESHED, notes: null, lines: [] });
  });

  it('keeps a line by the issue’s, and gives a new one its own id', async () => {
    await edit({ lines: [sent(PAPER, 2), sent(PENS.toUpperCase(), 1)] });
    expect(Object.keys(set()).sort()).toEqual(['branch', 'lines', 'warehouse']);
    const [paper, pens] = set().lines as { _id: Types.ObjectId; qty: number }[];
    expect(pens).toMatchObject({ _id: id(KEPT_LINE), qty: 1 });
    expect(String(paper?._id)).not.toBe(KEPT_LINE);
  });

  it('holds a new returner to the writer’s reach, and neither the draft’s own nor the goods’ recipient', async () => {
    mocks.findById.mockResolvedValue(stockReturn({ returnedByEmployeeId: id(OMAR) }));
    await edit({ returnedByEmployeeId: OMAR.toUpperCase() });
    await edit({ returnedByEmployeeId: HALA });
    expect(mocks.reached).not.toHaveBeenCalled();
    expect(set()).toEqual({
      ...REFRESHED,
      returnedByEmployeeId: id(HALA),
      returnedByName: 'هالة عادل',
      returnedBy: SNAP,
    });
    const MONA = '64a0000000000000000000c3';
    mocks.reached.mockRejectedValueOnce(new NotFoundError('employee not found'));
    expect(await refusal(edit({ returnedByEmployeeId: MONA }))).toEqual(['404 NOT_FOUND']);
    expect(mocks.reached.mock.calls).toEqual([
      [MONA, [expect.objectContaining({ scope: 'branch', branchId: CAIRO_BRANCH })]],
    ]);
    expect(mocks.updateById).toHaveBeenCalledTimes(2);
  });

  it('judges its lines as a create does, on the issue as it stands now, and no line that it leaves out', async () => {
    // Another return brought back all but one of the pens meanwhile.
    mocks.issue.mockResolvedValue(issue({ lines: [given(PENS, { returnedQty: 8 })] }));
    expect(await refusal(edit({ lines: [sent(PENS, 3), sent(PAPER, 1)] }))).toEqual([
      BLOCKED,
      'lines.0.qty · qtyTooLarge',
      'lines.1.issueLineId · unknownLine',
    ]);
    expect(mocks.updateById).not.toHaveBeenCalled();
    await edit({ notes: 'ملاحظة' });
    expect(set()).toEqual({ ...REFRESHED, notes: 'ملاحظة' });
  });

  it('…but one that ended meanwhile is told that, and not that its twin brought back what was left', async () => {
    mocks.issue.mockResolvedValue(issue({ lines: [given(PENS, { returnedQty: 9 })] }));
    mocks.findById
      .mockResolvedValueOnce(stockReturn())
      .mockResolvedValueOnce(stockReturn({ status: 'posted', __v: 3 }));
    expect(await refusal(edit({ lines: [sent(PENS, 3)] }))).toEqual([
      '422 ADMINISTRATION_INVALID_TRANSITION',
      'status · posted',
    ]);
  });
});

describe('an edit, a posting and a cancel, by the state they find (P6 plan §4.2)', () => {
  const acts = (version: number, ctx: AuthContext = keeper()) => [
    service.update(RETURN, { version, notes: null }, ctx),
    service.post(RETURN, { version }, ctx),
    service.cancel(RETURN, { version }, ctx),
  ];

  it('are refused in one order: not found, out of reach, ended, then stale', async () => {
    const refusals = async (version: number, ctx?: AuthContext) =>
      Promise.all(acts(version, ctx).map(refusal));
    const each = (told: string[]) => [told, told, told];
    mocks.findById.mockResolvedValue(null);
    expect(await refusals(9)).toEqual(each(['404 NOT_FOUND']));
    // It is found, and the key that writes covers no whole branch.
    mocks.findById.mockResolvedValue(stockReturn({ status: 'posted' }));
    const department = caller({ [CREATE]: 'department' }, { departmentId: DEPARTMENT });
    expect(await refusals(9, department)).toEqual(each(['403 FORBIDDEN']));
    for (const status of ['posted', 'cancelled']) {
      mocks.findById.mockResolvedValue(stockReturn({ status }));
      expect(await refusals(9), status).toEqual(
        each(['422 ADMINISTRATION_INVALID_TRANSITION', `status · ${status}`]),
      );
    }
    mocks.findById.mockResolvedValue(stockReturn());
    expect(await refusals(9)).toEqual(each(['409 STALE_DOCUMENT']));
    expect(mocks.updateById).not.toHaveBeenCalled();
    expect(mocks.moveStatus).not.toHaveBeenCalled();
  });

  it('are loaded under the key that writes, and never under the one that reads', async () => {
    mocks.findById.mockResolvedValue(null);
    await Promise.all(acts(2, caller({ [VIEW]: 'organization' })).map(refusal));
    expect(mocks.findById.mock.calls).toEqual([
      [RETURN, expect.objectContaining({ scope: 'own' })],
      [RETURN, expect.objectContaining({ scope: 'own' })],
      [RETURN, expect.objectContaining({ scope: 'own' })],
    ]);
  });

  it('a cancel moves a draft alone, whatever became of its issue, and says who and when', async () => {
    const after = stockReturn({ status: 'cancelled', __v: 3 });
    mocks.moveStatus.mockResolvedValue(after);
    expect(await service.cancel(RETURN, { version: 2 }, keeper())).toBe(after);
    expect(mocks.moveStatus.mock.calls).toEqual([
      [
        RETURN,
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
    expect(mocks.cancelled).toHaveBeenCalledWith(stockReturn(), after);
    expect(mocks.issue).not.toHaveBeenCalled();
  });

  it('…and one that another act overtook is told why, and leaves no trail', async () => {
    mocks.moveStatus.mockResolvedValue(null);
    for (const [found, told] of [
      [null, ['404 NOT_FOUND']],
      [
        stockReturn({ status: 'posted', __v: 3 }),
        ['422 ADMINISTRATION_INVALID_TRANSITION', 'status · posted'],
      ],
      [stockReturn({ __v: 3 }), ['409 STALE_DOCUMENT']],
    ] as const) {
      mocks.findById.mockResolvedValueOnce(stockReturn()).mockResolvedValueOnce(found);
      expect(await refusal(service.cancel(RETURN, { version: 2 }, keeper()))).toEqual(told);
    }
    expect(mocks.cancelled).not.toHaveBeenCalled();
  });
});

describe('a posting (P6 plan §7.7)', () => {
  const SESSION = { its: 'transaction' };
  const NUMBER = 'RTN-2027-000042';
  const [AT, INSIDE] = [
    new Date('2027-01-02T08:00:00.000Z'),
    expect.objectContaining({ scope: 'branch', branchId: CAIRO_BRANCH }) as object,
  ];
  const [BY, KEPT_BY] = [id(KEEPER), STORE.responsibleEmployeeId];
  const PAPER_LINE = '64a0000000000000000000ad';
  /** The paper, which came back damaged, and the pens. */
  const lines = [
    {
      ...copied(PAPER, { condition: 'damaged', reasonCode: 'defective' }),
      _id: id(PAPER_LINE),
      qty: 1,
    },
    { ...copied(PENS), _id: id(KEPT_LINE), qty: 3 },
  ];
  const draft = () => stockReturn({ lines });
  const back = [
    { issueLineId: PAPER, qty: 1 },
    { issueLineId: PENS, qty: 3 },
  ];
  /** As HR has whoever brought the goods now: another name, job and department than at the last save. */
  const NOW = { ...SNAP, jobTitle: names('محاسب'), departmentId: null, departmentName: null };
  const ctx = (over: Partial<AuthContext> = {}) =>
    keeper({
      identity: { displayName: names(' أمين المخزن ') } as NonNullable<AuthContext['identity']>,
      ...over,
    });
  const post = (who: AuthContext = ctx()) => service.post(RETURN, { version: 2 }, who);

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
    mocks.takeBack.mockResolvedValue(issue({ __v: 9 }));
    mocks.postLegs.mockResolvedValue({
      branches: [CAIRO_BRANCH],
      crossed: [],
      posted: new Set([PAPER_LINE, KEPT_LINE]),
    });
  });
  afterEach(() => {
    vi.useRealTimers();
  });
  /** That nobody was told. */
  const silent = (): void => {
    for (const next of [mocks.posted, mocks.signalStock, mocks.signalIssue, mocks.announced]) {
      expect(next).not.toHaveBeenCalled();
    }
  };

  it('writes its number, its day, whoever brought the goods as HR has them now, and the two names of it', async () => {
    const after = await post();
    expect(mocks.moveStatus.mock.calls).toEqual([
      [
        RETURN,
        { version: 2, from: { draft: true, posted: false, cancelled: false } },
        {
          status: 'posted',
          number: NUMBER,
          businessDate: new Date('2027-01-02T00:00:00.000Z'),
          ...{ returnedByEmployeeId: id(HALA), returnedByName: 'هالة عادل حسن', returnedBy: NOW },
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
    expect(mocks.ensureCounter.mock.calls).toEqual([['stockReturn:2027', 41]]);
    expect(mocks.nextNumber.mock.calls).toEqual([['stockReturn:2027', SESSION]]);
    expect(mocks.nameOfKeeper).toHaveBeenCalledWith(KEPT_BY);
  });

  it('takes the number and the day of Cairo’s calendar, in the first hours of its year too', async () => {
    vi.setSystemTime(new Date('2027-12-31T22:30:00.000Z'));
    await post();
    expect(mocks.nextNumber.mock.calls).toEqual([['stockReturn:2028', SESSION]]);
    expect(mocks.moveStatus.mock.calls[0]?.[2]).toMatchObject({
      number: 'RTN-2028-000042',
      businessDate: new Date('2028-01-01T00:00:00.000Z'),
      postedAt: new Date('2027-12-31T22:30:00.000Z'),
    });
  });

  it('takes goods from one who has left, and asks no reach of whoever posts; nobody on file is no returner', async () => {
    mocks.find.mockResolvedValue({ employeeId: HALA, status: 'exited' });
    await post();
    expect(mocks.find.mock.calls).toEqual([[HALA]]);
    expect(mocks.reached).not.toHaveBeenCalled();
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

  it('gives every line back to its issue and to the stock, a damaged one too, at one instant and in one transaction (OD-43 A)', async () => {
    await post();
    expect(mocks.takeBack.mock.calls).toEqual([[ISSUE, back, { userId: KEEPER }, SESSION]]);
    expect(mocks.ensureRows.mock.calls).toEqual([
      [[PAPER, PENS].map((line) => ({ warehouseId: CAIRO, itemId: itemOf(line) }))],
    ]);
    const leg = {
      kind: 'issueReturn',
      warehouseId: id(CAIRO),
      unitCostMinor: null,
      currency: null,
    };
    expect(mocks.postLegs.mock.calls).toEqual([
      [
        [
          expect.objectContaining({
            ...{ ...leg, index: 0, lineId: id(PAPER_LINE), qty: 1, reasonCode: 'defective' },
          }),
          expect.objectContaining({
            ...{ ...leg, index: 1, lineId: id(KEPT_LINE), qty: 3, reasonCode: 'surplus' },
          }),
        ],
        { docType: 'stockReturn', docId: id(RETURN), docNumber: NUMBER },
        { at: AT, byUserId: BY },
        SESSION,
      ],
    ]);
  });

  it('tells all of it after its commit: its row, the stock’s room, its issue and its request, and its event last', async () => {
    const after = await post();
    const taken = issue({ __v: 9 });
    expect(mocks.posted.mock.calls).toEqual([[draft(), after]]);
    expect(mocks.signalStock.mock.calls).toEqual([[CAIRO_BRANCH]]);
    // The issue as the return left it, and not as the posting first read it.
    expect(mocks.signalIssue.mock.calls).toEqual([[taken]]);
    expect(mocks.announced.mock.calls).toEqual([[after, taken]]);
    const { unitOfWork, posted, signalStock, signalIssue, announced } = mocks;
    const turns = [unitOfWork, posted, signalStock, signalIssue, announced].map(
      ({ mock }) => mock.invocationCallOrder[0] ?? 0,
    );
    expect(turns).toEqual([...turns].sort((a, b) => a - b));
  });

  it('one whose transaction the database runs again answers with the attempt that stood, and tells once', async () => {
    mocks.unitOfWork.mockImplementation(async (work: (session: object) => Promise<unknown>) => {
      await work(SESSION);
      return work(SESSION);
    });
    mocks.nextNumber.mockResolvedValueOnce(42).mockResolvedValueOnce(43);
    const after = await post();
    expect(after).toMatchObject({ number: 'RTN-2027-000043' });
    expect(mocks.posted.mock.calls).toEqual([[draft(), after]]);
    for (const told of [mocks.signalStock, mocks.signalIssue, mocks.announced]) {
      expect(told).toHaveBeenCalledTimes(1);
    }
  });

  it('is refused by its lines and its issue at once, before anything is waited for', async () => {
    const other = { ...lines[0], reasonCode: 'other', reason: null };
    mocks.findById.mockResolvedValue(stockReturn({ lines: [other, { ...lines[1], qty: 8 }] }));
    expect(await refusal(post())).toEqual([
      BLOCKED,
      'lines.0.reason · required',
      'lines.1.qty · qtyTooLarge',
    ]);
    mocks.findById.mockResolvedValue(stockReturn({ lines: [] }));
    expect(await refusal(post())).toEqual([BLOCKED, 'lines · noLines']);
    mocks.findById.mockResolvedValue(draft());
    mocks.issue.mockResolvedValue(null);
    expect(await refusal(post())).toEqual(['404 NOT_FOUND']);
    expect(mocks.ensureCounter).not.toHaveBeenCalled();
    expect(mocks.unitOfWork).not.toHaveBeenCalled();
    silent();
  });

  it('a second press hears that the return is posted, not that its lines ask for what its twin brought back', async () => {
    mocks.issue.mockResolvedValue(issue({ lines: [given(PENS, { returnedQty: 9 })] }));
    for (const [now, told] of [
      [
        stockReturn({ status: 'posted', __v: 3 }),
        ['422 ADMINISTRATION_INVALID_TRANSITION', 'status · posted'],
      ],
      [stockReturn({ __v: 3 }), ['409 STALE_DOCUMENT']],
      [null, ['404 NOT_FOUND']],
      // The draft that it was: the lines are the answer.
      [stockReturn(), [BLOCKED, 'lines.0.qty · qtyTooLarge']],
    ] as const) {
      mocks.findById.mockReset();
      mocks.findById.mockResolvedValueOnce(stockReturn()).mockResolvedValueOnce(now);
      expect(await refusal(post())).toEqual(told);
      expect(mocks.findById.mock.calls).toEqual([
        [RETURN, INSIDE],
        [RETURN, INSIDE],
      ]);
    }
    expect(mocks.unitOfWork).not.toHaveBeenCalled();
  });

  it('one that another act overtook is told what became of it, and touches neither its issue nor the stock', async () => {
    mocks.moveStatus.mockResolvedValue(null);
    for (const [now, told] of [
      [
        stockReturn({ status: 'posted', __v: 3 }),
        ['422 ADMINISTRATION_INVALID_TRANSITION', 'status · posted'],
      ],
      [stockReturn({ __v: 3 }), ['409 STALE_DOCUMENT']],
      [null, ['404 NOT_FOUND']],
    ] as const) {
      mocks.findById.mockResolvedValueOnce(draft()).mockResolvedValueOnce(now);
      expect(await refusal(post())).toEqual(told);
    }
    expect(mocks.takeBack).not.toHaveBeenCalled();
    expect(mocks.postLegs).not.toHaveBeenCalled();
    silent();
  });

  it('an issue that has no room any more says what is left, read again in the transaction; one that has room is our own fault', async () => {
    mocks.takeBack.mockResolvedValue(null);
    mocks.issue
      .mockResolvedValueOnce(issue())
      .mockResolvedValueOnce(issue({ lines: [given(PAPER), given(PENS, { returnedQty: 8 })] }));
    const act = post();
    expect(await refusal(act)).toEqual([BLOCKED, 'lines.1.qty · qtyTooLarge']);
    await expect(act).rejects.toMatchObject({ details: [{ message: '1' }] });
    expect(mocks.issue.mock.calls).toEqual([
      [ISSUE, undefined],
      [ISSUE, SESSION],
    ]);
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
  const FILE = '64a0000000000000000000e9';
  const ATTACHMENT = '64a0000000000000000000e8';
  const filed = {
    attachmentId: id(ATTACHMENT),
    categoryKey: 'administration-evidence',
    label: 'صورة العلبة',
    fileId: id(FILE),
    fileName: 'box.jpg',
    mime: 'image/jpeg',
    size: 3,
    addedByUserId: id(KEEPER),
    addedAt: new Date('2027-01-01T22:40:00.000Z'),
  };
  const leaves = async (over: object, ctx: AuthContext = keeper()) => {
    const doc = stockReturn({ attachments: [filed], ...over });
    const record = await service.recordOf(doc);
    const scanStates = new Map([[FILE, 'pending' as const]]);
    return toAdministrationStockReturnDetailDto(
      doc,
      { ...record, scanStates, signedCopyScan: 'pending' },
      service.actionsFor(doc, ctx),
    );
  };
  const line = {
    lineId: KEPT_LINE,
    issueLineId: PENS,
    itemId: itemOf(PENS),
    itemCode: 'ITM-00001',
    itemName: names('كما في الإذن'),
    unitId: PIECE,
    unitName: names('قطعة'),
    qty: 3,
    condition: 'good',
    reasonCode: 'surplus',
    reason: null,
    notes: null,
  };
  const row = {
    id: RETURN,
    number: null,
    status: 'draft',
    warehouse: { warehouseId: CAIRO, code: 'CAI-01', name: names('المخزن'), branchName: null },
    branchId: CAIRO_BRANCH,
    branchName: names('القاهرة'),
    stockIssueId: ISSUE,
    stockIssueNumber: 'ISS-2027-000004',
    departmentId: DEPARTMENT,
    departmentName: names('الحسابات'),
    returnedByEmployeeId: HALA,
    returnedByName: 'هالة عادل',
    hasDamaged: false,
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
  };
  const posted = {
    status: 'posted',
    number: 'RTN-2027-000001',
    businessDate: new Date('2027-01-02T00:00:00.000Z'),
    postedAt: new Date('2027-01-02T08:00:00.000Z'),
    postedByUserId: id(KEEPER),
  };
  const cancelled = {
    status: 'cancelled',
    cancelledAt: new Date('2027-01-02T08:00:00.000Z'),
    cancelledByUserId: id(KEEPER),
  };

  it('of a draft leaves whole: what may still come back, its evidence with its scan state, and the acts', async () => {
    const { returnedBy, attachments, ...rest } = await leaves({});
    expect(rest).toEqual({
      ...row,
      lines: [{ ...line, returnableQty: 7, unitNow: null }],
      availableActions: [
        { key: 'edit', permission: CREATE, enabled: true, reason: null },
        { key: 'post', permission: CREATE, enabled: true, reason: null },
        { key: 'cancel', permission: CREATE, enabled: true, reason: null },
      ],
    });
    expect(returnedBy).toMatchObject({
      employeeCode: 'E-7',
      jobTitle: names('كاتب'),
      departmentName: names('الحسابات'),
    });
    expect(attachments).toEqual([
      expect.objectContaining({
        attachmentId: ATTACHMENT,
        label: 'صورة العلبة',
        addedAt: '2027-01-01T22:40:00.000Z',
        scanStatus: 'pending',
      }),
    ]);
  });

  it('says that some of it is damaged, once one line is', async () => {
    const damaged = { ...copied(PENS), _id: id(KEPT_LINE), qty: 3, condition: 'damaged' };
    expect((await leaves({ lines: [damaged] })).hasDamaged).toBe(true);
  });

  it('a line that its issue has lost, or an issue that is gone, may bring back none', async () => {
    for (const gone of [issue({ lines: [given(PAPER)] }), null]) {
      mocks.issue.mockResolvedValue(gone);
      expect((await leaves({})).lines).toMatchObject([{ returnableQty: 0 }]);
    }
  });

  it('a unit that its item has since left is told beside the line', async () => {
    const BOX = '64a0000000000000000000e2';
    mocks.items.mockResolvedValue(
      new Map([[itemOf(PENS), { item: { unitId: id(BOX) }, snap: { unitName: names('علبة') } }]]),
    );
    expect((await leaves({})).lines).toMatchObject([
      { unitId: PIECE, unitNow: { unitId: BOX, unitName: names('علبة') } },
    ]);
  });

  it('offers another reader nothing, and a writer of another branch nothing they can press', async () => {
    expect((await leaves({}, caller({ [VIEW]: 'organization' }))).availableActions).toEqual([]);
    const elsewhere = caller(
      { [VIEW]: 'organization', [CREATE]: 'branch' },
      { branchId: GIZA_BRANCH },
    );
    const { availableActions } = await leaves({}, elsewhere);
    expect(availableActions.map(({ key, enabled, reason }) => [key, enabled, reason])).toEqual([
      ['edit', false, 'outOfReach'],
      ['post', false, 'outOfReach'],
      ['cancel', false, 'outOfReach'],
    ]);
  });

  it('of a posted one shows its form as it was signed, with its scan state', async () => {
    const signedCopy = {
      fileId: id(FILE),
      fileName: 'signed.pdf',
      mime: 'application/pdf',
      size: 5,
      uploadedAt: new Date('2027-01-03T08:00:00.000Z'),
    };
    expect((await leaves({ ...posted, signedCopy })).signedCopy).toMatchObject({
      fileId: FILE,
      fileName: 'signed.pdf',
      scanStatus: 'pending',
    });
  });

  it('prints the form of a posted one to whoever finds it, a department’s reader too, and writes nothing', async () => {
    const keeperName = 'أمين المخزن';
    mocks.findById.mockResolvedValue(stockReturn({ ...posted, keeperName, postedByName: null }));
    const paper = await service.print(RETURN, caller({ [VIEW]: 'department' }));
    expect([paper.number, paper.keeperName]).toEqual(['RTN-2027-000001', keeperName]);
    // Found under the key that reads, whatever other key the reader holds.
    mocks.findById.mockClear();
    await service.print(RETURN, caller({ [VIEW]: 'branch', [CREATE]: 'organization' }));
    expect(mocks.findById.mock.calls).toMatchObject([[RETURN, { scope: 'branch' }]]);
    for (const write of [mocks.ready, mocks.create, mocks.updateById, mocks.moveStatus]) {
      expect(write).not.toHaveBeenCalled();
    }
  });

  it('has no form of a draft nor of a cancelled one, and none of a return that is not found', async () => {
    for (const over of [{}, cancelled]) {
      mocks.findById.mockResolvedValue(stockReturn(over));
      expect(await refusal(service.print(RETURN, keeper()))).toEqual([
        BLOCKED,
        'status · notAvailable',
      ]);
    }
    mocks.findById.mockResolvedValue(null);
    expect(await refusal(service.print(RETURN, keeper()))).toEqual(['404 NOT_FOUND']);
  });

  it('of one that ended says what was, and reads nothing', async () => {
    const ended = {
      ...row,
      lines: [{ ...line, returnableQty: null, unitNow: null }],
      availableActions: [],
    };
    expect(await leaves(posted)).toMatchObject({
      ...ended,
      // Its form is left, for whoever reads it; and the signed copy of it, for whoever writes there.
      availableActions: [
        { key: 'print', permission: VIEW, enabled: true, reason: null },
        { key: 'signedCopy', permission: CREATE, enabled: true, reason: null },
      ],
      status: 'posted',
      number: 'RTN-2027-000001',
      businessDate: '2027-01-02',
      postedAt: '2027-01-02T08:00:00.000Z',
      postedByUserId: KEEPER,
    });
    expect(await leaves(cancelled)).toMatchObject({
      ...ended,
      status: 'cancelled',
      cancelledAt: '2027-01-02T08:00:00.000Z',
      cancelledByUserId: KEEPER,
    });
    expect(mocks.issue).not.toHaveBeenCalled();
    expect(mocks.items).not.toHaveBeenCalled();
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
      stockIssueId: ISSUE,
      departmentIds: [DEPARTMENT, GIZA_BRANCH],
    });
    expect(filter).toEqual({
      status: { $in: ['draft', 'posted'] },
      warehouseId: id(CAIRO),
      stockIssueId: id(ISSUE),
      'department.departmentId': { $in: [id(DEPARTMENT), id(GIZA_BRANCH)] },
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

  it('searches the start of the return’s number and of its issue’s, as it was typed', async () => {
    const { filter } = await asks({ search: 'iss-2027' });
    const clauses = filter.$or as Record<string, RegExp>[];
    expect(clauses.map((clause) => Object.keys(clause))).toEqual([
      ['number'],
      ['stockIssueNumber'],
    ]);
    for (const clause of clauses) {
      const [start] = Object.values(clause);
      expect(start?.test('ISS-2027-000004')).toBe(true);
      expect(start?.test('RTN ISS-2027-000004')).toBe(false);
    }
    // A sign of a pattern is a letter like another.
    const [typed] = (await asks({ search: '.*' })).filter.$or as { number: RegExp }[];
    expect(typed?.number.test('RTN-2027-000001')).toBe(false);
    expect((await asks({ search: '' })).filter).toEqual({});
  });
});
