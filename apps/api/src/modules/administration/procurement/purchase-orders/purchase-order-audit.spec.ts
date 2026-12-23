// An order's trail (P4 plan §10; P4.4's share): the literal ref the realtime registry scans for; a
// `create` row of the order's facts, its lines summarized and its money in minor units; an `update`
// row of what an edit changed, and nothing at all — no row, no signal — for a save that changed none;
// a `cancel` row, with its reason where one was given; and after each row one `update` signal
// carrying the order's branch, which a branch buyer's room hears and the audit row alone never
// reaches. The RFQ's posture: the platform's audit and realtime mocked.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Types } from 'mongoose';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AdministrationPurchaseOrderDoc } from './purchase-order.model';

const mocks = vi.hoisted(() => ({ record: vi.fn(), publish: vi.fn() }));
vi.mock('../../../../platform/audit', () => ({ auditService: { record: mocks.record } }));
vi.mock('../../../../platform/realtime', () => ({ publishAuditedChange: mocks.publish }));

const {
  auditPurchaseOrderCancelled,
  auditPurchaseOrderCreated,
  auditPurchaseOrderEdited,
  purchaseOrderEntityRef,
  purchaseOrderSnapshot,
} = await import('./purchase-order-audit');

const HERE = dirname(fileURLToPath(import.meta.url));
const ORDER = '64a0000000000000000000d9';
const BRANCH = '64a0000000000000000000b1';
const RFQ = '64a0000000000000000000f9';
const PR_LINE = '64a000000000000000000011';

const line = (over: object = {}) => ({
  _id: new Types.ObjectId(),
  itemId: new Types.ObjectId(),
  itemCode: 'ITM-00001',
  itemName: { ar: 'ورق تصوير', en: 'Copy paper' },
  qty: 5,
  unitPriceMinor: 5000,
  lineTotalMinor: 25_000,
  deliveryWarehouse: { code: 'WH-01', name: { ar: 'الرئيسي', en: 'Main' } },
  notes: null,
  sources: [
    {
      purchaseRequestId: new Types.ObjectId(),
      purchaseRequestNumber: 'PR-2026-000004',
      prLineId: new Types.ObjectId(PR_LINE),
      qty: 5,
    },
  ],
  ...over,
});
/** The fields an order's trail reads; the model's other fields never reach it. */
const order = (over: object = {}): AdministrationPurchaseOrderDoc =>
  ({
    _id: new Types.ObjectId(ORDER),
    number: null,
    status: 'draft',
    branchId: new Types.ObjectId(BRANCH),
    branch: { code: '80', name: { ar: 'فرع أ', en: 'Branch A' } },
    rfqId: new Types.ObjectId(RFQ),
    rfqNumber: 'RFQ-2026-000003',
    supplier: { code: 'SUP-00001', name: { ar: 'مكتبة النخيل', en: 'Palm Stationers' } },
    expectedDeliveryAt: new Date('2027-01-15T00:00:00.000Z'),
    deliveryTerms: 'خلال أسبوع',
    paymentTerms: null,
    notes: null,
    totalMinor: 25_000,
    adjustmentMinor: -500,
    adjustmentNote: 'خصم الكمية',
    taxMinor: 3430,
    finalTotalMinor: 27_930,
    expiredOfferNote: null,
    lines: [line()],
    cancelReason: null,
    ...over,
  }) as unknown as AdministrationPurchaseOrderDoc;

type Row = {
  entityRef: Record<string, string>;
  action: string;
  changes: { field: string; old: unknown; new: unknown }[];
};
// A mock's calls are untyped; each is the one entry, or the one change, it was handed.
const recorded = () => mocks.record.mock.calls.map(([entry]) => entry as Row);
const signals = () =>
  mocks.publish.mock.calls.map(([signal]) => {
    const { entityRef, action, branchId } = signal as Record<string, unknown>;
    return { entityRef, action, branchId };
  });
const SIGNAL = { entityRef: purchaseOrderEntityRef(ORDER), action: 'update', branchId: BRANCH };

beforeEach(() => {
  vi.resetAllMocks();
  mocks.record.mockResolvedValue(undefined);
});

describe('the order’s entity ref', () => {
  it('is a literal pair — the realtime registry classifies `administration.purchaseOrder`', () => {
    expect(purchaseOrderEntityRef('x')).toEqual({
      moduleId: 'administration',
      entityType: 'purchaseOrder',
      entityId: 'x',
    });
    expect(readFileSync(join(HERE, 'purchase-order-audit.ts'), 'utf8')).toMatch(
      /moduleId: 'administration',\s*entityType: 'purchaseOrder',/,
    );
  });
});

describe('what the trail compares', () => {
  it('is the order’s facts, by codes and in minor units, and no snapshot’s name', () => {
    const snapshot = purchaseOrderSnapshot(order());
    expect(snapshot).toEqual({
      number: null,
      status: 'draft',
      branchId: BRANCH,
      rfq: 'RFQ-2026-000003',
      supplier: 'SUP-00001',
      expectedDeliveryAt: '2027-01-15',
      deliveryTerms: 'خلال أسبوع',
      paymentTerms: null,
      notes: null,
      totalMinor: 25_000,
      adjustmentMinor: -500,
      adjustmentNote: 'خصم الكمية',
      taxMinor: 3430,
      finalTotalMinor: 27_930,
      expiredOfferNote: null,
      lines: [
        {
          itemCode: 'ITM-00001',
          qty: 5,
          unitPriceMinor: 5000,
          deliveryWarehouse: 'WH-01',
          notes: null,
          sources: [{ purchaseRequest: 'PR-2026-000004', prLineId: PR_LINE, qty: 5 }],
        },
      ],
    });
    for (const name of ['مكتبة النخيل', 'ورق تصوير', 'فرع أ', 'الرئيسي']) {
      expect(JSON.stringify(snapshot)).not.toContain(name);
    }
  });

  it('names a source or an RFQ by its id where it has no number, and no warehouse as none', () => {
    const request = new Types.ObjectId();
    const source = { purchaseRequestId: request, purchaseRequestNumber: null, qty: 5 };
    const doc = order({
      rfqNumber: null,
      expectedDeliveryAt: null,
      lines: [line({ deliveryWarehouse: null, sources: [{ ...source, prLineId: request }] })],
    });
    expect(purchaseOrderSnapshot(doc)).toMatchObject({
      rfq: RFQ,
      expectedDeliveryAt: null,
      lines: [{ deliveryWarehouse: null, sources: [{ purchaseRequest: String(request) }] }],
    });
    expect(purchaseOrderSnapshot(order({ rfqNumber: null, rfqId: null })).rfq).toBeNull();
  });
});

describe('one row and one signal per act', () => {
  it('a create: a `create` row of every fact that has a value', async () => {
    await auditPurchaseOrderCreated(order());
    const [row, ...rest] = recorded();
    expect(rest).toEqual([]);
    expect(row).toMatchObject({ entityRef: purchaseOrderEntityRef(ORDER), action: 'create' });
    expect(row?.changes.map(({ field }) => field)).toEqual(
      expect.arrayContaining(['status', 'supplier', 'rfq', 'finalTotalMinor', 'lines']),
    );
    expect(signals()).toEqual([SIGNAL]);
  });

  it('an edit: an `update` row of what changed, with what it was', async () => {
    await auditPurchaseOrderEdited(order(), order({ taxMinor: 3500, finalTotalMinor: 28_000 }));
    expect(recorded().map(({ action }) => action)).toEqual(['update']);
    expect(recorded()[0]?.changes.map((change) => [change.field, change.old, change.new])).toEqual([
      ['taxMinor', 3430, 3500],
      ['finalTotalMinor', 27_930, 28_000],
    ]);
    expect(signals()).toEqual([SIGNAL]);
  });

  it('a save that changed no fact: no row and no signal, its snapshots refreshed alone', async () => {
    const renamed = order({
      supplier: { code: 'SUP-00001', name: { ar: 'مكتبة النخيل الجديدة', en: 'New Palm' } },
    });
    await auditPurchaseOrderEdited(order(), renamed);
    expect(recorded()).toEqual([]);
    expect(signals()).toEqual([]);
  });

  it('a cancel: a `cancel` row of the status’s move and the reason, where one was given', async () => {
    const [was, ended] = ['draft', 'cancelled'];
    await auditPurchaseOrderCancelled(order(), order({ status: ended }));
    await auditPurchaseOrderCancelled(order(), order({ status: ended, cancelReason: 'اعتذر' }));
    expect(
      recorded().map(({ action, changes }) => [
        action,
        ...changes.map((change) => [change.field, change.old, change.new]),
      ]),
    ).toEqual([
      ['cancel', ['status', was, ended]],
      ['cancel', ['status', was, ended], ['reason', null, 'اعتذر']],
    ]);
    expect(signals()).toEqual([SIGNAL, SIGNAL]);
  });
});
