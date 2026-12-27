// What a supplier return emits (P5 plan §10.3, §12.1): its one event, whose payload parses against its
// `…PayloadV1` and carries exactly the catalogue's keys, and says no name, no word of anyone's, no quantity
// and no price. When it is emitted is the service's, and `administration-supplier-return-postings.spec.ts`'s
// to prove. The bus is mocked; the catalogue is the contracts' own.
import {
  AdministrationEvents,
  AdministrationSupplierReturnPostedPayloadV1,
  eventCatalogEntry,
} from '@ecms/contracts';
import { Types } from 'mongoose';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AdministrationSupplierReturnDoc } from './supplier-return.model';

const mocks = vi.hoisted(() => ({ emit: vi.fn() }));
vi.mock('../../../../platform/kernel/event-bus', () => ({ emit: mocks.emit }));

const { announceSupplierReturnPosted } = await import('./supplier-return-events');

const [RETURN, BRANCH, STORE, SUPPLIER, RECEIPT, ORDER] = Array.from(
  { length: 6 },
  () => new Types.ObjectId(),
);
const line = (reasonCode: string, reason: string | null = null) => ({
  itemCode: 'ITM-00001',
  qty: 5,
  unitPriceMinor: 18_550,
  reasonCode,
  reason,
});
const supplierReturn = {
  _id: RETURN,
  number: 'SRN-2026-000001',
  status: 'posted',
  branchId: BRANCH,
  warehouseId: STORE,
  warehouse: { code: 'WH-01', name: { ar: 'المخزن الرئيسي', en: 'Main store' } },
  supplierId: SUPPLIER,
  supplier: { code: 'SUP-00001', name: { ar: 'النور', en: 'Al Nour' } },
  goodsReceiptId: RECEIPT,
  purchaseOrderId: ORDER,
  notes: 'مع مندوب المورد',
  postedAt: new Date('2026-12-26T08:00:00.000Z'),
  postedByName: 'أمين المخزن',
  keeperName: 'أمين المخزن',
  lines: [line('expired'), line('damaged'), line('expired'), line('other', 'مقاس آخر')],
} as unknown as AdministrationSupplierReturnDoc;

beforeEach(() => {
  vi.resetAllMocks();
  mocks.emit.mockResolvedValue(undefined);
});

describe('what a supplier return emits', () => {
  it('is that it was posted: its ids, its number, how many lines and each reason once, and nothing else', async () => {
    await announceSupplierReturnPosted(supplierReturn);
    expect(mocks.emit.mock.calls).toEqual([
      [
        AdministrationEvents.SupplierReturnPosted,
        {
          supplierReturnId: String(RETURN),
          number: 'SRN-2026-000001',
          branchId: String(BRANCH),
          lineCount: 4,
          warehouseId: String(STORE),
          supplierId: String(SUPPLIER),
          goodsReceiptId: String(RECEIPT),
          purchaseOrderId: String(ORDER),
          reasonCodes: ['expired', 'damaged', 'other'],
          at: '2026-12-26T08:00:00.000Z',
        },
      ],
    ]);
    const payload = mocks.emit.mock.calls[0]?.[1] as Record<string, unknown>;
    expect(AdministrationSupplierReturnPostedPayloadV1.parse(payload)).toEqual(payload);
    expect(Object.keys(payload).sort()).toEqual(
      (eventCatalogEntry(AdministrationEvents.SupplierReturnPosted)?.fields ?? [])
        .map((field) => field.path)
        .sort(),
    );
  });
});
