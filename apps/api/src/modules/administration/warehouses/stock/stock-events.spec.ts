// The ledger's one event (P5 plan §10.3): one emit whatever the number of items, none when nothing went
// down to its minimum, its payload the catalogue's and its contract's. The bus is mocked; the catalogue
// is the contracts' own.
import {
  AdministrationEvents,
  AdministrationItemBelowMinPayloadV1,
  eventCatalogEntry,
} from '@ecms/contracts';
import { Types } from 'mongoose';
import { beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ emit: vi.fn() }));
vi.mock('../../../../platform/kernel/event-bus', () => ({ emit: mocks.emit }));

const { announceItemsBelowMin } = await import('./stock-events');

const [STORE, BRANCH, DOCUMENT] = [
  new Types.ObjectId(),
  new Types.ObjectId(),
  new Types.ObjectId(),
];
const store = { warehouseId: STORE, code: 'WH-01', branchId: BRANCH };
const source = {
  docType: 'stockAdjustment',
  docId: DOCUMENT,
  docNumber: 'ADJ-2026-000001',
} as const;
const crossed = (n: number, onHandQty: number, minQty: number) => ({
  warehouseId: String(STORE),
  itemId: String(new Types.ObjectId()),
  itemCode: `ITM-0000${String(n)}`,
  onHandQty,
  minQty,
});

beforeEach(() => {
  vi.resetAllMocks();
  mocks.emit.mockResolvedValue(undefined);
});

it('tells once of all the items a posting took down, by the store, the document and each item’s figures', async () => {
  const [pens, paper] = [crossed(1, 5, 5), crossed(2, 0, 2)];
  await announceItemsBelowMin(store, source, [pens, paper]);
  expect(mocks.emit).toHaveBeenCalledTimes(1);
  const [name, payload] = mocks.emit.mock.calls[0] ?? [];
  expect(name).toBe(AdministrationEvents.ItemBelowMin);
  expect(payload).toEqual({
    warehouseId: String(STORE),
    warehouseCode: 'WH-01',
    branchId: String(BRANCH),
    docType: 'stockAdjustment',
    docId: String(DOCUMENT),
    number: 'ADJ-2026-000001',
    // The store is said once, not again on each item.
    items: [pens, paper].map(({ itemId, itemCode, onHandQty, minQty }) => ({
      itemId,
      itemCode,
      onHandQty,
      minQty,
    })),
  });
  expect(AdministrationItemBelowMinPayloadV1.parse(payload)).toEqual(payload);
  const keys = (eventCatalogEntry(AdministrationEvents.ItemBelowMin)?.fields ?? [])
    .map((field) => field.path)
    .filter((path) => !/[.[]/.test(path));
  expect(Object.keys(payload as object).sort()).toEqual(keys.sort());
});

it('tells nothing when nothing went down to its minimum', async () => {
  await announceItemsBelowMin(store, source, []);
  expect(mocks.emit).not.toHaveBeenCalled();
});
