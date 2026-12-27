// A receipt's print (P5 plan §8.1), over a mocked repository: what a draft's preview leaves undone, in which
// order a print of record goes, whose number and whose words its paper carries, in which order a caller is
// refused, and that the record offers the act where the route gives it. The write that counts is
// `goods-receipt.repository.spec.ts`'s, and two prints at once run on a real database in
// `administration-stock-papers.spec.ts`.
import { ADMINISTRATION_POSTING_STATUSES, type DataScope } from '@ecms/contracts';
import { Types } from 'mongoose';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppError } from '../../../../shared/errors';
import type { AuthContext } from '../../../../shared/types';
import type { AdministrationGoodsReceiptDoc } from './goods-receipt.model';

const mocks = vi.hoisted(() => ({
  findById: vi.fn(),
  ready: vi.fn(),
  hook: vi.fn(),
  recordPrint: vi.fn(),
  printed: vi.fn(),
  order: vi.fn(),
}));
vi.mock('./goods-receipt.repository', () => ({
  administrationGoodsReceiptRepository: {
    findById: mocks.findById,
    ensureCollection: mocks.ready,
    recordPrint: mocks.recordPrint,
  },
}));
vi.mock('./goods-receipt-audit', () => ({ auditGoodsReceiptPrinted: mocks.printed }));
vi.mock('../../shared/test-hooks', () => ({ runAdministrationHook: mocks.hook }));
vi.mock('../../procurement/purchase-orders/index', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  purchaseOrderForReceipt: mocks.order,
}));

const { administrationGoodsReceiptService: service } = await import('./goods-receipt.service');

const PRINT = 'administrationGoodsReceipt.print';
const RECEIPT = '64a0000000000000000000f2';
const [CAIRO, GIZA] = ['64a0000000000000000000b1', '64a0000000000000000000b2'];
const caller = (permissions: Record<string, DataScope>): AuthContext => ({
  userId: '64a000000000000000000011',
  sessionId: 's',
  branchId: CAIRO,
  departmentId: '64a0000000000000000000c1',
  sectionId: null,
  locale: 'ar',
  permissions,
  permissionVersion: 1,
  isPrivileged: false,
});
const printer = caller({ [PRINT]: 'branch' });

const names = (ar: string) => ({ ar, en: ar });
const receipt = (over: object = {}): AdministrationGoodsReceiptDoc =>
  ({
    _id: new Types.ObjectId(RECEIPT),
    number: null,
    businessDate: null,
    status: 'draft',
    branchId: new Types.ObjectId(CAIRO),
    warehouse: { code: 'CAI-01', name: names('المخزن'), branchName: null },
    branch: { code: 'CAI', name: names('القاهرة') },
    purchaseOrderNumber: 'PO-2026-000004',
    supplier: { code: 'SUP-00001', name: names('النور') },
    deliveryNoteNo: null,
    notes: null,
    lines: [],
    postedByName: null,
    keeperName: null,
    printCount: 0,
    lastPrintedAt: null,
    ...over,
  }) as unknown as AdministrationGoodsReceiptDoc;
const posted = (over: object = {}) =>
  receipt({
    status: 'posted',
    number: 'GRN-2026-000012',
    businessDate: new Date('2026-12-26T00:00:00.000Z'),
    postedByName: 'منى تجريبي',
    keeperName: 'سالم تجريبي',
    ...over,
  });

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
const nothingWritten = () => {
  for (const step of [mocks.ready, mocks.hook, mocks.recordPrint, mocks.printed]) {
    expect(step).not.toHaveBeenCalled();
  }
};

beforeEach(() => {
  vi.resetAllMocks();
});

describe('a print of a posted receipt', () => {
  it('waits for the store, then counts, then is audited, and is composed of the receipt that its own write answered with', async () => {
    const steps: string[] = [];
    const step = (name: string, answer?: unknown) => async () => {
      steps.push(name);
      return answer;
    };
    const before = posted({ printCount: 1 });
    // Another print landed between the two, and HR rewrote a name.
    const after = posted({ printCount: 3, keeperName: 'اسم معدل' });
    mocks.findById.mockImplementation(step('read', before));
    mocks.ready.mockImplementation(step('ready'));
    mocks.hook.mockImplementation(step('hook'));
    mocks.recordPrint.mockImplementation(step('count', after));
    mocks.printed.mockImplementation(step('audit'));

    const from = Date.now();
    const paper = await service.print(RECEIPT, printer);
    expect(steps).toEqual(['read', 'ready', 'hook', 'count', 'audit']);
    expect([paper.number, paper.printNumber, paper.keeperName]).toEqual([
      'GRN-2026-000012',
      3,
      'اسم معدل',
    ]);
    expect(mocks.hook).toHaveBeenCalledWith('goodsReceipt.print.beforeWrite');
    // Counted within the scope that found it, at the instant it was asked.
    const [[id, at, scope] = []] = mocks.recordPrint.mock.calls as [string, Date, unknown][];
    expect([id, scope]).toMatchObject([RECEIPT, { scope: 'branch', branchId: CAIRO }]);
    expect(at?.getTime()).toBeGreaterThanOrEqual(from);
    expect(mocks.printed.mock.calls).toEqual([[after]]);
    // It asks nothing of its order.
    expect(mocks.order).not.toHaveBeenCalled();
  });

  it('of one no longer there is not found, and leaves no row', async () => {
    mocks.findById.mockResolvedValue(posted());
    mocks.recordPrint.mockResolvedValue(null);
    expect(await refusal(service.print(RECEIPT, printer))).toEqual(['404 NOT_FOUND']);
    expect(mocks.printed).not.toHaveBeenCalled();
  });

  it('whose row cannot be written gives no paper: its number is used up', async () => {
    mocks.findById.mockResolvedValue(posted());
    mocks.recordPrint.mockResolvedValue(posted({ printCount: 1 }));
    mocks.printed.mockRejectedValue(new Error('no audit'));
    await expect(service.print(RECEIPT, printer)).rejects.toThrow('no audit');
  });
});

it('a draft’s preview has no number, and neither counts, nor is audited, nor stops at the hook', async () => {
  mocks.findById.mockResolvedValue(receipt());
  const paper = await service.print(RECEIPT, printer);
  expect([paper.status, paper.number, paper.printNumber]).toEqual(['draft', null, null]);
  nothingWritten();
});

describe('who and what is refused (P5 plan §4.2)', () => {
  it('a receipt that is not found, then a key that does not reach its branch, a draft’s preview too, then a cancelled one', async () => {
    mocks.findById.mockResolvedValue(null);
    expect(await refusal(service.print(RECEIPT, printer))).toEqual(['404 NOT_FOUND']);
    // A key held over a department finds the receipt, and prints none of it, whatever its status.
    const department = caller({ [PRINT]: 'department' });
    for (const status of ['draft', 'posted', 'cancelled']) {
      mocks.findById.mockResolvedValue(receipt({ status }));
      expect(await refusal(service.print(RECEIPT, department)), status).toEqual(['403 FORBIDDEN']);
    }
    mocks.findById.mockResolvedValue(receipt({ branchId: new Types.ObjectId(GIZA) }));
    expect(await refusal(service.print(RECEIPT, printer))).toEqual(['403 FORBIDDEN']);
    // Not as an act that its status does not allow: it has no paper.
    mocks.findById.mockResolvedValue(receipt({ status: 'cancelled' }));
    expect(await refusal(service.print(RECEIPT, printer))).toEqual([
      '422 ADMINISTRATION_TRANSITION_BLOCKED',
      'status · notAvailable',
    ]);
    nothingWritten();
  });

  it('is asked under the key that prints, whatever the reader’s others reach', async () => {
    mocks.findById.mockResolvedValue(receipt());
    await service.print(
      RECEIPT,
      caller({
        [PRINT]: 'branch',
        'administrationGoodsReceipt.view': 'organization',
        'administrationGoodsReceipt.create': 'organization',
      }),
    );
    expect(mocks.findById.mock.calls).toMatchObject([[RECEIPT, { scope: 'branch' }]]);
  });

  it('is what the record says of the act before it is asked: on where there is a paper, out of reach where the key is refused, and not there where there is none', async () => {
    const answers: unknown[] = [];
    for (const status of ADMINISTRATION_POSTING_STATUSES) {
      for (const scope of ['branch', 'department'] as const) {
        const doc = status === 'posted' ? posted({ printCount: 1 }) : receipt({ status });
        mocks.findById.mockResolvedValue(doc);
        mocks.recordPrint.mockResolvedValue(doc);
        const ctx = caller({ [PRINT]: scope });
        const offered = service.actionsFor(doc, { order: null }, ctx);
        const answer = await service.print(RECEIPT, ctx).then(
          () => 'a paper',
          (err: unknown) => (err instanceof AppError ? err.httpStatus : err),
        );
        answers.push([status, scope, offered.map(({ key, reason }) => [key, reason]), answer]);
      }
    }
    expect(answers).toEqual([
      ['draft', 'branch', [['print', null]], 'a paper'],
      ['draft', 'department', [['print', 'outOfReach']], 403],
      ['posted', 'branch', [['print', null]], 'a paper'],
      ['posted', 'department', [['print', 'outOfReach']], 403],
      ['cancelled', 'branch', [], 422],
      ['cancelled', 'department', [], 403],
    ]);
  });
});
