// What a stock adjustment emits (P5 plan §10.3, §12.1): each helper's payload parses against its
// `…PayloadV1` and carries exactly the catalogue's keys, and says no name and no word of anyone's. When
// each is emitted is the service's, and `administration-stock-adjustment-decisions.spec.ts`'s to prove.
// The bus is mocked; the catalogue is the contracts' own.
import {
  AdministrationEvents,
  AdministrationStockAdjustmentCancelledPayloadV1,
  AdministrationStockAdjustmentPostedPayloadV1,
  AdministrationStockAdjustmentRejectedPayloadV1,
  AdministrationStockAdjustmentSubmittedPayloadV1,
  eventCatalogEntry,
} from '@ecms/contracts';
import { Types } from 'mongoose';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AdministrationStockAdjustmentDoc } from './stock-adjustment.model';

const mocks = vi.hoisted(() => ({ emit: vi.fn() }));
vi.mock('../../../../platform/kernel/event-bus', () => ({ emit: mocks.emit }));

const {
  announceStockAdjustmentCancelled,
  announceStockAdjustmentPosted,
  announceStockAdjustmentRejected,
  announceStockAdjustmentSubmitted,
} = await import('./stock-adjustment-events');

const [ADJUSTMENT, BRANCH, STORE] = [
  new Types.ObjectId(),
  new Types.ObjectId(),
  new Types.ObjectId(),
];
const adjustment = {
  _id: ADJUSTMENT,
  number: 'ADJ-2026-000001',
  status: 'posted',
  branchId: BRANCH,
  warehouseId: STORE,
  warehouse: { code: 'WH-01', name: { ar: 'المخزن الرئيسي', en: 'Main store' } },
  notes: 'جرد آخر الشهر',
  cancelReason: 'أُدخلت مرتين',
  submittedByName: 'أمين المخزن',
  lines: [
    { itemCode: 'ITM-00001', qty: 5, reason: 'تلف في النقل' },
    { itemCode: 'ITM-00002', qty: 1, reason: null },
  ],
} as unknown as AdministrationStockAdjustmentDoc;

beforeEach(() => {
  vi.resetAllMocks();
  mocks.emit.mockResolvedValue(undefined);
});

describe('what a stock adjustment emits', () => {
  it.each([
    [
      AdministrationEvents.StockAdjustmentSubmitted,
      announceStockAdjustmentSubmitted,
      AdministrationStockAdjustmentSubmittedPayloadV1,
    ],
    [
      AdministrationEvents.StockAdjustmentPosted,
      announceStockAdjustmentPosted,
      AdministrationStockAdjustmentPostedPayloadV1,
    ],
    [
      AdministrationEvents.StockAdjustmentRejected,
      announceStockAdjustmentRejected,
      AdministrationStockAdjustmentRejectedPayloadV1,
    ],
    [
      AdministrationEvents.StockAdjustmentCancelled,
      announceStockAdjustmentCancelled,
      AdministrationStockAdjustmentCancelledPayloadV1,
    ],
  ] as const)(
    '%s: its ids, its number and how many lines, and nothing else',
    async (name, announce, schema) => {
      await announce(adjustment);
      expect(mocks.emit.mock.calls).toEqual([
        [
          name,
          {
            stockAdjustmentId: String(ADJUSTMENT),
            number: 'ADJ-2026-000001',
            branchId: String(BRANCH),
            lineCount: 2,
            warehouseId: String(STORE),
          },
        ],
      ]);
      const payload = mocks.emit.mock.calls[0]?.[1] as Record<string, unknown>;
      expect(schema.parse(payload)).toEqual(payload);
      expect(Object.keys(payload).sort()).toEqual(
        (eventCatalogEntry(name)?.fields ?? []).map((field) => field.path).sort(),
      );
    },
  );
});
