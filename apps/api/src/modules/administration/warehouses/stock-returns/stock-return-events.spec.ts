// What a stock return emits (P6 plan §10.3, §12.1): its one event, whose payload parses against its
// `…PayloadV1` and carries exactly the catalogue's keys, and says no name, no word of anyone's, no quantity and
// no condition. When it is emitted is the service's, and `administration-stock-return-postings.spec.ts`'s to
// prove. The bus is mocked; the catalogue is the contracts' own.
import {
  AdministrationEvents,
  AdministrationStockReturnPostedPayloadV1,
  eventCatalogEntry,
} from '@ecms/contracts';
import { Types } from 'mongoose';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AdministrationStockIssueDoc } from '../stock-issues/index';
import type { AdministrationStockReturnDoc } from './stock-return.model';

const mocks = vi.hoisted(() => ({ emit: vi.fn() }));
vi.mock('../../../../platform/kernel/event-bus', () => ({ emit: mocks.emit }));

const { announceStockReturnPosted } = await import('./stock-return-events');

const [RETURN, BRANCH, STORE, ISSUE, DEPARTMENT, THEIRS] = Array.from(
  { length: 6 },
  () => new Types.ObjectId(),
);
const line = (reasonCode: string, reason: string | null = null) => ({
  itemCode: 'ITM-00001',
  qty: 5,
  condition: 'damaged',
  reasonCode,
  reason,
});
const stockReturn = {
  _id: RETURN,
  number: 'RTN-2027-000001',
  status: 'posted',
  branchId: BRANCH,
  warehouseId: STORE,
  warehouse: { code: 'WH-01', name: { ar: 'المخزن الرئيسي', en: 'Main store' } },
  stockIssueId: ISSUE,
  stockIssueNumber: 'ISS-2027-000004',
  department: { departmentId: DEPARTMENT, departmentName: { ar: 'الحسابات', en: 'Accounts' } },
  returnedByEmployeeId: new Types.ObjectId(),
  returnedByName: 'هالة عادل',
  notes: 'العلبة مفتوحة',
  postedAt: new Date('2027-01-02T08:00:00.000Z'),
  postedByName: 'أمين المخزن',
  keeperName: 'أمين المخزن',
  lines: [line('surplus'), line('other', 'تغيّر الطلب')],
} as unknown as AdministrationStockReturnDoc;
const issueTo = (departmentId: Types.ObjectId | null) =>
  ({
    recipient: { employeeCode: 'E-7', departmentId },
  }) as unknown as AdministrationStockIssueDoc;

beforeEach(() => {
  vi.resetAllMocks();
  mocks.emit.mockResolvedValue(undefined);
});

describe('what a stock return emits', () => {
  it('is that it was posted: its ids, its number, how many lines and the two departments, and nothing else', async () => {
    await announceStockReturnPosted(stockReturn, issueTo(THEIRS ?? null));
    expect(mocks.emit.mock.calls).toEqual([
      [
        AdministrationEvents.StockReturnPosted,
        {
          stockReturnId: String(RETURN),
          number: 'RTN-2027-000001',
          branchId: String(BRANCH),
          lineCount: 2,
          warehouseId: String(STORE),
          stockIssueId: String(ISSUE),
          departmentId: String(DEPARTMENT),
          recipientDepartmentId: String(THEIRS),
          at: '2027-01-02T08:00:00.000Z',
        },
      ],
    ]);
    const payload = mocks.emit.mock.calls[0]?.[1] as Record<string, unknown>;
    expect(AdministrationStockReturnPostedPayloadV1.parse(payload)).toEqual(payload);
    expect(Object.keys(payload).sort()).toEqual(
      (eventCatalogEntry(AdministrationEvents.StockReturnPosted)?.fields ?? [])
        .map((field) => field.path)
        .sort(),
    );
  });

  it('says none of a recipient whom HR had placed nowhere', async () => {
    await announceStockReturnPosted(stockReturn, issueTo(null));
    const payload = mocks.emit.mock.calls[0]?.[1] as Record<string, unknown>;
    expect(payload.recipientDepartmentId).toBeNull();
    expect(AdministrationStockReturnPostedPayloadV1.parse(payload)).toEqual(payload);
  });
});
