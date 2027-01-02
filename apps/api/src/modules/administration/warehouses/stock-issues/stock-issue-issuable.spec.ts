// What an issue of a request starts from (P6 plan §4.1, §1.3 item 8), over mocked reads: that the request is
// found by the issues' own key over its store's branch, whatever department asked, and is otherwise one that
// does not exist, before the store or anybody is read; which lines are left, with what the store holds of
// each; whom the recipient's box starts with, and when with nobody; and the other drafts, asked only while
// the request gives out. What is left of a line is `material-request-rules.spec.ts`'s.
import {
  ADMINISTRATION_MATERIAL_REQUEST_STATUSES,
  MR_ISSUABLE,
  type DataScope,
} from '@ecms/contracts';
import { Types } from 'mongoose';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NotFoundError } from '../../../../shared/errors';
import { type AuthContext } from '../../../../shared/types';

const mocks = vi.hoisted(() => ({
  request: vi.fn(),
  within: vi.fn(),
  onHand: vi.fn(),
  draftsOn: vi.fn(),
  names: vi.fn(),
}));
vi.mock('../material-requests/index', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  materialRequestForIssue: mocks.request,
}));
vi.mock('../../people/index', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  administrationPeopleService: { within: mocks.within },
}));
vi.mock('../stock/index', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  onHandOf: mocks.onHand,
}));
vi.mock('./stock-issue.repository', () => ({
  administrationStockIssueRepository: { draftsOn: mocks.draftsOn },
}));
vi.mock('../../../../platform/directory', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  directoryProfileService: { resolve: mocks.names },
}));

const { issuableLinesOf } = await import('./stock-issue-issuable');
const { toAdministrationIssuableLinesDto } = await import('../../administration.mappers');

const CREATE = 'administrationStockIssue.create';
const id = (hex: string) => new Types.ObjectId(hex);
const [CAIRO_BRANCH, GIZA_BRANCH] = ['64a0000000000000000000b1', '64a0000000000000000000b2'];
const CAIRO = '64a0000000000000000000d1';
const REQUEST = '64a0000000000000000000f1';
const [PENS, PAPER, TONER] = [
  '64a0000000000000000000a1',
  '64a0000000000000000000a2',
  '64a0000000000000000000a3',
];
/** A line's item, by an id of its own. */
const itemOf = (line: string) => `${line.slice(0, 20)}${line.slice(22)}ff`;
const PIECE = '64a0000000000000000000e1';
const [ASKER, MONA] = ['64a0000000000000000000c1', '64a0000000000000000000c2'];
const DRAFT = '64a0000000000000000000d9';
const names = (ar: string) => ({ ar, en: ar });

const caller = (
  permissions: Record<string, DataScope>,
  over: Partial<AuthContext> = {},
): AuthContext => ({
  userId: '64a000000000000000000011',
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
const keeper = caller({ [CREATE]: 'branch' });

const asked = (line: string, over: object = {}) => ({
  _id: id(line),
  itemId: id(itemOf(line)),
  itemCode: 'ITM-00001',
  itemName: names('ورق تصوير'),
  unitId: id(PIECE),
  unitName: names('قطعة'),
  qty: 10,
  issuedQty: 0,
  cancelledQty: 0,
  notes: null,
  ...over,
});
/** Ten of each asked for: three given and one cancelled of the pens, all given of the paper. */
const request = (over: object = {}) => ({
  _id: id(REQUEST),
  number: 'MR-2026-000004',
  status: 'approved',
  branchId: id(CAIRO_BRANCH),
  branch: { code: 'CAI', name: names('القاهرة') },
  warehouseId: id(CAIRO),
  warehouse: { code: 'CAI-01', name: names('المخزن') },
  departmentId: id('64a0000000000000000000d7'),
  requesterEmployeeId: id(ASKER),
  requester: { employeeCode: 'E-1', jobTitle: null, departmentName: names('الحسابات') },
  lines: [
    asked(PENS, { issuedQty: 3, cancelledQty: 1, notes: 'للمكتب الأمامي' }),
    asked(PAPER, { issuedQty: 10 }),
    asked(TONER),
  ],
  ...over,
});

beforeEach(() => {
  vi.resetAllMocks();
  mocks.request.mockResolvedValue(request());
  mocks.within.mockResolvedValue({ employeeId: ASKER, fullNameAr: 'منى سالم', status: 'active' });
  mocks.onHand.mockResolvedValue(new Map([[itemOf(PENS), 4]]));
  mocks.draftsOn.mockResolvedValue([
    { _id: id(DRAFT), createdBy: id(MONA), createdAt: new Date('2027-01-01T22:30:00.000Z') },
  ]);
  mocks.names.mockResolvedValue(new Map([[MONA, { displayName: names('هالة') }]]));
});
const read = (ctx: AuthContext = keeper) => issuableLinesOf({ materialRequestId: REQUEST }, ctx);

describe('the request an issue is written of', () => {
  it('is one that is not there to whoever writes no issue in its store’s branch, and nothing else is read', async () => {
    const answers = [
      // A key of requests, however wide, is no key of issues.
      caller({ 'administrationMaterialRequest.view': 'organization' }),
      caller({ [CREATE]: 'branch' }, { branchId: GIZA_BRANCH }),
      caller({ [CREATE]: 'department' }, { departmentId: '64a0000000000000000000d7' }),
      caller({ [CREATE]: 'organization' }, { activeBranchId: GIZA_BRANCH }),
    ];
    for (const ctx of answers) await expect(read(ctx)).rejects.toBeInstanceOf(NotFoundError);
    mocks.request.mockResolvedValue(null);
    await expect(read(caller({ [CREATE]: 'organization' }))).rejects.toBeInstanceOf(NotFoundError);
    for (const unread of [mocks.within, mocks.onHand, mocks.draftsOn]) {
      expect(unread).not.toHaveBeenCalled();
    }
  });
});

describe('what it starts from', () => {
  it('is each line with something left, in the request’s order, and what the store holds of its item', async () => {
    const dto = toAdministrationIssuableLinesDto(await read());
    const line = (of: string, over: object) => ({
      mrLineId: of,
      itemId: itemOf(of),
      itemCode: 'ITM-00001',
      itemName: names('ورق تصوير'),
      unitId: PIECE,
      unitName: names('قطعة'),
      qty: 10,
      issuedQty: 0,
      cancelledQty: 0,
      leftQty: 10,
      // No row of the item in the store: it holds none.
      onHandQty: 0,
      notes: null,
      ...over,
    });
    expect(dto).toEqual({
      materialRequestId: REQUEST,
      materialRequestNumber: 'MR-2026-000004',
      departmentName: names('الحسابات'),
      warehouse: {
        warehouseId: CAIRO,
        code: 'CAI-01',
        name: names('المخزن'),
        branchName: names('القاهرة'),
      },
      branchId: CAIRO_BRANCH,
      requester: { employeeId: ASKER, name: 'منى سالم' },
      lines: [
        line(PENS, {
          issuedQty: 3,
          cancelledQty: 1,
          leftQty: 6,
          onHandQty: 4,
          notes: 'للمكتب الأمامي',
        }),
        line(TONER, {}),
      ],
      drafts: [{ id: DRAFT, writtenBy: names('هالة'), day: '2027-01-02' }],
    });
    expect(mocks.onHand.mock.calls).toEqual([[id(CAIRO), [id(itemOf(PENS)), id(itemOf(TONER))]]]);
  });

  it('is nothing of a request that gives out nothing now, whose drafts are not asked', async () => {
    for (const status of ADMINISTRATION_MATERIAL_REQUEST_STATUSES) {
      if (MR_ISSUABLE[status]) continue;
      mocks.request.mockResolvedValue(request({ status, number: null }));
      expect(await read(), status).toMatchObject({ lines: [], drafts: [] });
    }
    expect(mocks.draftsOn).not.toHaveBeenCalled();
  });

  it('suggests whoever asked, as the writer’s own box would find them, and nobody once they left or are out of its reach', async () => {
    await read();
    expect(mocks.within.mock.calls).toEqual([
      [ASKER, [expect.objectContaining({ scope: 'branch', branchId: CAIRO_BRANCH })]],
    ]);
    for (const answer of [null, { employeeId: ASKER, fullNameAr: 'منى سالم', status: 'exited' }]) {
      mocks.within.mockResolvedValue(answer);
      expect((await read()).requester).toBeNull();
    }
    mocks.within.mockResolvedValue({ employeeId: ASKER, fullNameAr: 'منى', status: 'notice' });
    expect((await read()).requester).toEqual({ employeeId: ASKER, name: 'منى' });
  });
});
