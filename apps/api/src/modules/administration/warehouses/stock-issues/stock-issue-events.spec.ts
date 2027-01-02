// What a stock issue emits (P6 plan §10.3, §12.1): its one event, whose payload parses against its
// `…PayloadV1` and carries exactly the catalogue's keys, and says no name, no item and no quantity. When it is
// emitted is the service's, and `administration-stock-issue-postings.spec.ts`'s to prove. The bus is mocked;
// the catalogue is the contracts' own.
import {
  AdministrationEvents,
  AdministrationStockIssuePostedPayloadV1,
  eventCatalogEntry,
} from '@ecms/contracts';
import { Types } from 'mongoose';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AdministrationStockIssueDoc } from './stock-issue.model';

const mocks = vi.hoisted(() => ({ emit: vi.fn() }));
vi.mock('../../../../platform/kernel/event-bus', () => ({ emit: mocks.emit }));

const { announceStockIssuePosted } = await import('./stock-issue-events');

const [ISSUE, BRANCH, STORE, REQUEST, DEPARTMENT, RECIPIENT, THEIRS] = Array.from(
  { length: 7 },
  () => new Types.ObjectId(),
);
const issueTo = (departmentId: Types.ObjectId | null) =>
  ({
    _id: ISSUE,
    number: 'ISS-2027-000004',
    status: 'posted',
    branchId: BRANCH,
    warehouseId: STORE,
    warehouse: { code: 'WH-01', name: { ar: 'المخزن الرئيسي', en: 'Main store' } },
    materialRequestId: REQUEST,
    materialRequestNumber: 'MR-2027-000001',
    department: { departmentId: DEPARTMENT, departmentName: { ar: 'الحسابات', en: 'Accounts' } },
    recipientEmployeeId: RECIPIENT,
    recipientName: 'هالة عادل',
    recipient: { employeeCode: 'E-7', departmentId },
    notes: 'يستلم صباحًا',
    postedAt: new Date('2027-01-02T08:00:00.000Z'),
    postedByName: 'أمين المخزن',
    keeperName: 'أمين المخزن',
    lines: [
      { itemCode: 'ITM-00001', qty: 5, notes: 'الرف 2' },
      { itemCode: 'ITM-00002', qty: 1, notes: null },
    ],
  }) as unknown as AdministrationStockIssueDoc;

beforeEach(() => {
  vi.resetAllMocks();
  mocks.emit.mockResolvedValue(undefined);
});

describe('what a stock issue emits', () => {
  it('is that it was posted: its ids, its number, how many lines, whose request and who took the goods, and nothing else', async () => {
    await announceStockIssuePosted(issueTo(THEIRS ?? null));
    expect(mocks.emit.mock.calls).toEqual([
      [
        AdministrationEvents.StockIssuePosted,
        {
          stockIssueId: String(ISSUE),
          number: 'ISS-2027-000004',
          branchId: String(BRANCH),
          lineCount: 2,
          warehouseId: String(STORE),
          materialRequestId: String(REQUEST),
          departmentId: String(DEPARTMENT),
          recipientEmployeeId: String(RECIPIENT),
          recipientDepartmentId: String(THEIRS),
          at: '2027-01-02T08:00:00.000Z',
        },
      ],
    ]);
    const payload = mocks.emit.mock.calls[0]?.[1] as Record<string, unknown>;
    expect(AdministrationStockIssuePostedPayloadV1.parse(payload)).toEqual(payload);
    expect(Object.keys(payload).sort()).toEqual(
      (eventCatalogEntry(AdministrationEvents.StockIssuePosted)?.fields ?? [])
        .map((field) => field.path)
        .sort(),
    );
  });

  it('says none of a recipient whom HR had placed nowhere', async () => {
    await announceStockIssuePosted(issueTo(null));
    const payload = mocks.emit.mock.calls[0]?.[1] as Record<string, unknown>;
    expect(payload.recipientDepartmentId).toBeNull();
    expect(AdministrationStockIssuePostedPayloadV1.parse(payload)).toEqual(payload);
  });
});
