// An RFQ's trail (P3 plan §10; P3.2's share): the literal ref the realtime registry scans for; a
// `create` row of the RFQ's facts, its lines summarized and its suppliers by code; an `update` row
// of what an edit changed, and nothing at all — no row, no signal — for a save that changed none; a
// `statusChange` row for the issue, with the number it took, and for the close of bidding (P3.3); a
// `cancel` row, with its reason where one was given; a `statusChange` row for the award, with its
// quotations and its reasons, and an `update` row for the signed copy, by its file's id (P3.6); and
// after each row one `update` signal
// carrying the RFQ's branch, which a branch buyer's room hears and the audit row alone never
// reaches. The purchase request's posture: the platform's audit and realtime mocked.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Types } from 'mongoose';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AdministrationFileLinkSub as FileLinkSub } from '../../shared/file-link';
import type { AdministrationRfqAwardSub as AwardSub, AdministrationRfqDoc } from './rfq.model';

const mocks = vi.hoisted(() => ({ record: vi.fn(), publish: vi.fn() }));
vi.mock('../../../../platform/audit', () => ({ auditService: { record: mocks.record } }));
vi.mock('../../../../platform/realtime', () => ({ publishAuditedChange: mocks.publish }));

const {
  auditRfqAwarded,
  auditRfqCancelled,
  auditRfqCreated,
  auditRfqEdited,
  auditRfqSignedCopy,
  auditRfqStatusChanged,
  rfqEntityRef,
  rfqSnapshot,
} = await import('./rfq-audit');

const HERE = dirname(fileURLToPath(import.meta.url));
const RFQ = '64a0000000000000000000f9';
const BRANCH = '64a0000000000000000000b1';
const PR_LINE = '64a000000000000000000011';

/** The fields an RFQ's trail reads; the model's other fields never reach it. */
const rfq = (over: Partial<AdministrationRfqDoc> = {}): AdministrationRfqDoc =>
  ({
    _id: new Types.ObjectId(RFQ),
    number: null,
    status: 'draft',
    branchId: new Types.ObjectId(BRANCH),
    branch: { code: '80', name: { ar: 'فرع أ', en: 'Branch A' } },
    subject: 'ورق',
    notes: null,
    responseDueAt: null,
    invitedSuppliers: [
      {
        supplierId: new Types.ObjectId(),
        code: 'SUP-00001',
        name: { ar: 'مكتبة النخيل', en: 'Palm Stationers' },
      },
    ],
    lines: [
      {
        _id: new Types.ObjectId(),
        itemId: new Types.ObjectId(),
        itemCode: 'ITM-00001',
        itemName: { ar: 'ورق تصوير', en: 'Copy paper' },
        unitId: new Types.ObjectId(),
        unitName: { ar: 'رزمة', en: 'Ream' },
        stockTracked: true,
        qty: 5,
        notes: null,
        sources: [
          {
            purchaseRequestId: new Types.ObjectId(),
            purchaseRequestNumber: 'PR-2026-000004',
            prLineId: new Types.ObjectId(PR_LINE),
            qty: 5,
          },
        ],
      },
    ],
    cancelReason: null,
    ...over,
  }) as unknown as AdministrationRfqDoc;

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
const SIGNAL = { entityRef: rfqEntityRef(RFQ), action: 'update', branchId: BRANCH };

beforeEach(() => {
  vi.resetAllMocks();
  mocks.record.mockResolvedValue(undefined);
});

describe('the RFQ’s entity ref', () => {
  it('is a literal pair — the realtime registry classifies `administration.rfq`', () => {
    expect(rfqEntityRef('x')).toEqual({
      moduleId: 'administration',
      entityType: 'rfq',
      entityId: 'x',
    });
    expect(readFileSync(join(HERE, 'rfq-audit.ts'), 'utf8')).toMatch(
      /moduleId: 'administration',\s*entityType: 'rfq',/,
    );
  });
});

describe('the facts the trail compares', () => {
  it('names an item and a supplier by code and a request by number, and holds no snapshot’s name', () => {
    const facts = rfqSnapshot(rfq());
    expect(facts).toEqual({
      number: null,
      status: 'draft',
      branchId: BRANCH,
      subject: 'ورق',
      notes: null,
      responseDueAt: null,
      suppliers: ['SUP-00001'],
      lines: [
        {
          itemCode: 'ITM-00001',
          qty: 5,
          notes: null,
          sources: [{ purchaseRequest: 'PR-2026-000004', prLineId: PR_LINE, qty: 5 }],
        },
      ],
    });
    expect(JSON.stringify(facts)).not.toMatch(/مكتبة النخيل|ورق تصوير|فرع أ/);
  });
});

describe('one row and one signal per act', () => {
  it('a create: a `create` row of its facts, then the branch signal', async () => {
    await auditRfqCreated(rfq());
    const [row] = recorded();
    expect(row).toMatchObject({ entityRef: rfqEntityRef(RFQ), action: 'create' });
    expect(row?.changes.find((change) => change.field === 'status')?.new).toBe('draft');
    expect(signals()).toEqual([SIGNAL]);
    expect(mocks.record.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.publish.mock.invocationCallOrder[0] ?? 0,
    );
  });

  it('an edit: an `update` row of what changed, and nothing for a save that changed no fact', async () => {
    const before = rfq();
    await auditRfqEdited(before, {
      ...before,
      notes: 'عاجل',
      responseDueAt: new Date('2026-12-31T12:00:00.000Z'),
    });
    expect(recorded()).toEqual([
      {
        entityRef: rfqEntityRef(RFQ),
        action: 'update',
        changes: [
          { field: 'notes', old: null, new: 'عاجل' },
          { field: 'responseDueAt', old: null, new: '2026-12-31T12:00:00.000Z' },
        ],
      },
    ]);
    expect(signals()).toEqual([SIGNAL]);

    // The snapshots rewritten from the live rows, and nothing the RFQ says changed.
    vi.clearAllMocks();
    await auditRfqEdited(before, {
      ...before,
      branch: { code: '80', name: { ar: 'فرع المعادي', en: 'Maadi Branch' } },
    });
    expect(recorded()).toEqual([]);
    expect(signals()).toEqual([]);
  });

  it('an issue and a close: a `statusChange` row each, the issue’s with its number', async () => {
    const draft = rfq();
    const issued = { ...draft, status: 'issued' as const, number: 'RFQ-2026-000001' };
    await auditRfqStatusChanged(draft, issued);
    await auditRfqStatusChanged(issued, { ...issued, status: 'evaluating' });
    expect(recorded()).toEqual([
      {
        entityRef: rfqEntityRef(RFQ),
        action: 'statusChange',
        changes: [
          { field: 'status', old: 'draft', new: 'issued' },
          { field: 'number', old: null, new: 'RFQ-2026-000001' },
        ],
      },
      {
        entityRef: rfqEntityRef(RFQ),
        action: 'statusChange',
        changes: [{ field: 'status', old: 'issued', new: 'evaluating' }],
      },
    ]);
    expect(signals()).toEqual([SIGNAL, SIGNAL]);
  });

  it('a cancel: a `cancel` row, its reason where one was given', async () => {
    const before = rfq();
    await auditRfqCancelled(before, { ...before, status: 'cancelled' });
    await auditRfqCancelled(before, { ...before, status: 'cancelled', cancelReason: 'مكرر' });
    const status = { field: 'status', old: 'draft', new: 'cancelled' };
    expect(recorded().map(({ action, changes }) => ({ action, changes }))).toEqual([
      { action: 'cancel', changes: [status] },
      { action: 'cancel', changes: [status, { field: 'reason', old: null, new: 'مكرر' }] },
    ]);
    expect(signals()).toEqual([SIGNAL, SIGNAL]);
  });

  it('an award: a `statusChange` row, the quotations once each, and the reasons that were given with their lines', async () => {
    const [first, second, third] = [1, 2, 3].map(() => new Types.ObjectId());
    const [cheap, better] = [1, 2].map(() => new Types.ObjectId());
    const choice = (rfqLineId?: Types.ObjectId, quotationId?: Types.ObjectId, why?: string) =>
      ({ rfqLineId, quotationId, justification: why ?? null }) as unknown as AwardSub;
    const evaluating = rfq({ status: 'evaluating' });
    const awards = [
      choice(first, cheap),
      choice(second, better, 'مدة توريد أقصر'),
      choice(third, cheap),
    ];
    const status = { field: 'status', old: 'evaluating', new: 'awarded' };
    await auditRfqAwarded(evaluating, {
      ...evaluating,
      status: 'awarded',
      awards,
      shortfallReason: 'مورد وحيد',
    });
    await auditRfqAwarded(evaluating, {
      ...evaluating,
      status: 'awarded',
      awards: awards.slice(0, 1),
      shortfallReason: null,
    });
    expect(recorded()).toEqual([
      {
        entityRef: rfqEntityRef(RFQ),
        action: 'statusChange',
        changes: [
          status,
          { field: 'quotationIds', old: [], new: [String(cheap), String(better)] },
          {
            field: 'justifications',
            old: [],
            new: [{ rfqLineId: String(second), justification: 'مدة توريد أقصر' }],
          },
          { field: 'shortfallReason', old: null, new: 'مورد وحيد' },
        ],
      },
      {
        entityRef: rfqEntityRef(RFQ),
        action: 'statusChange',
        changes: [status, { field: 'quotationIds', old: [], new: [String(cheap)] }],
      },
    ]);
    expect(signals()).toEqual([SIGNAL, SIGNAL]);
  });

  it('a signed copy filed, replaced and withdrawn: an `update` row each, its file’s id old and new', async () => {
    const [first, second] = [1, 2].map(() => new Types.ObjectId());
    const holding = (fileId?: Types.ObjectId) =>
      rfq({
        status: 'awarded',
        awardSignedCopy: fileId === undefined ? null : ({ fileId } as FileLinkSub),
      });
    await auditRfqSignedCopy(holding(), holding(first));
    await auditRfqSignedCopy(holding(first), holding(second));
    await auditRfqSignedCopy(holding(second), holding());
    expect(recorded().map(({ action, changes }) => ({ action, changes }))).toEqual([
      { action: 'update', changes: [{ field: 'signedCopy', old: null, new: String(first) }] },
      {
        action: 'update',
        changes: [{ field: 'signedCopy', old: String(first), new: String(second) }],
      },
      { action: 'update', changes: [{ field: 'signedCopy', old: String(second), new: null }] },
    ]);
    expect(signals()).toEqual([SIGNAL, SIGNAL, SIGNAL]);
  });
});
