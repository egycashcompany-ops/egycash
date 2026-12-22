// A quotation's trail (P3 plan §10; P3.4): the literal ref the realtime registry scans for; a
// `create` row of the offer, its money in pounds and its file by id and name; an `update` row of
// what an edit or a file's replacement changed, and none for a save that changed nothing; a
// `statusChange` row for the withdrawal, with its reason, and for the RFQ's cancel; and after each act
// one `update` signal carrying the RFQ's branch, that save's too, since it raised the RFQ's version.
// The RFQ's posture: the platform's audit and realtime mocked.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Types } from 'mongoose';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AdministrationQuotationDoc } from './quotation.model';

const mocks = vi.hoisted(() => ({ record: vi.fn(), publish: vi.fn() }));
vi.mock('../../../../platform/audit', () => ({ auditService: { record: mocks.record } }));
vi.mock('../../../../platform/realtime', () => ({ publishAuditedChange: mocks.publish }));

const {
  auditQuotationEdited,
  auditQuotationRecorded,
  auditQuotationStatusChanged,
  quotationEntityRef,
  quotationSnapshot,
} = await import('./quotation-audit');

const HERE = dirname(fileURLToPath(import.meta.url));
const QUOTATION = '64a0000000000000000000d1';
const BRANCH = '64a0000000000000000000b1';
const RFQ_LINE = '64a000000000000000000011';
const FILE = '64a0000000000000000000e1';
const NEWER_FILE = '64a0000000000000000000e2';

/** The fields a quotation's trail reads; the model's other fields never reach it. */
const quotation = (over: Partial<AdministrationQuotationDoc> = {}): AdministrationQuotationDoc =>
  ({
    _id: new Types.ObjectId(QUOTATION),
    rfqId: new Types.ObjectId(),
    rfqNumber: 'RFQ-2026-000001',
    status: 'received',
    branchId: new Types.ObjectId(BRANCH),
    supplier: {
      code: 'SUP-00001',
      name: { ar: 'مكتبة النخيل', en: 'Palm Stationers' },
      taxNumber: null,
      commercialRegistry: null,
      address: null,
    },
    supplierQuoteRef: 'Q-17',
    validUntil: new Date('2026-12-31T00:00:00.000Z'),
    deliveryTerms: null,
    paymentTerms: null,
    notes: 'خصم تقريب',
    currency: 'EGP',
    adjustmentMinor: -50,
    taxMinor: 0,
    totalMinor: 50_200,
    lines: [
      {
        _id: new Types.ObjectId(),
        rfqLineId: new Types.ObjectId(RFQ_LINE),
        offeredQty: 5,
        unitPriceMinor: 10_050,
        lineTotalMinor: 50_250,
        leadTimeDays: 7,
        notes: null,
      },
    ],
    quotationFile: {
      fileId: new Types.ObjectId(FILE),
      fileName: 'عرض السعر.pdf',
      mime: 'application/pdf',
      size: 10,
      uploadedAt: new Date('2026-12-22T08:00:00.000Z'),
    },
    withdrawReason: null,
    ...over,
  }) as unknown as AdministrationQuotationDoc;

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
const SIGNAL = { entityRef: quotationEntityRef(QUOTATION), action: 'update', branchId: BRANCH };

beforeEach(() => {
  vi.resetAllMocks();
  mocks.record.mockResolvedValue(undefined);
});

describe('the quotation’s entity ref', () => {
  it('is a literal pair — the realtime registry classifies `administration.quotation`', () => {
    expect(quotationEntityRef('x')).toEqual({
      moduleId: 'administration',
      entityType: 'quotation',
      entityId: 'x',
    });
    expect(readFileSync(join(HERE, 'quotation-audit.ts'), 'utf8')).toMatch(
      /moduleId: 'administration',\s*entityType: 'quotation',/,
    );
  });
});

describe('the facts the trail compares', () => {
  it('holds the prices in pounds, the supplier by code, the file by id and name, and no line’s own id', () => {
    const facts = quotationSnapshot(quotation());
    expect(facts).toEqual({
      status: 'received',
      rfq: 'RFQ-2026-000001',
      branchId: BRANCH,
      supplier: 'SUP-00001',
      supplierQuoteRef: 'Q-17',
      validUntil: '2026-12-31',
      deliveryTerms: null,
      paymentTerms: null,
      notes: 'خصم تقريب',
      currency: 'EGP',
      adjustment: -0.5,
      tax: 0,
      total: 502,
      lines: [
        { rfqLineId: RFQ_LINE, offeredQty: 5, unitPrice: 100.5, leadTimeDays: 7, notes: null },
      ],
      quotationFile: { fileId: FILE, fileName: 'عرض السعر.pdf' },
    });
    expect(JSON.stringify(facts)).not.toContain('مكتبة النخيل');
  });
});

describe('one row and one signal per act', () => {
  it('a recording: a `create` row of the offer, then the branch signal', async () => {
    await auditQuotationRecorded(quotation());
    const [row] = recorded();
    expect(row).toMatchObject({ entityRef: quotationEntityRef(QUOTATION), action: 'create' });
    expect(row?.changes.find((change) => change.field === 'total')?.new).toBe(502);
    expect(signals()).toEqual([SIGNAL]);
    expect(mocks.record.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.publish.mock.invocationCallOrder[0] ?? 0,
    );
  });

  it('an edit: an `update` row of what changed, and only that', async () => {
    await auditQuotationEdited(quotation(), quotation({ taxMinor: 100, totalMinor: 50_300 }));
    const [row] = recorded();
    expect(row?.action).toBe('update');
    expect(row?.changes).toEqual([
      { field: 'tax', old: 0, new: 1 },
      { field: 'total', old: 502, new: 503 },
    ]);
    expect(signals()).toEqual([SIGNAL]);
  });

  it('a file’s replacement: an `update` row whose one field is `quotationFile`', async () => {
    const after = quotation({
      quotationFile: {
        ...quotation().quotationFile,
        fileId: new Types.ObjectId(NEWER_FILE),
        fileName: 'عرض معدل.pdf',
      },
    });
    await auditQuotationEdited(quotation(), after);
    expect(recorded()[0]?.changes).toEqual([
      {
        field: 'quotationFile',
        old: { fileId: FILE, fileName: 'عرض السعر.pdf' },
        new: { fileId: NEWER_FILE, fileName: 'عرض معدل.pdf' },
      },
    ]);
    expect(signals()).toEqual([SIGNAL]);
  });

  it('an edit that changed nothing leaves no row, though its lines have new ids, and signals the RFQ’s new version', async () => {
    const [line] = quotation().lines;
    if (line === undefined) throw new Error('the fixture holds a line');
    await auditQuotationEdited(
      quotation(),
      quotation({ lines: [{ ...line, _id: new Types.ObjectId() }] }),
    );
    expect(mocks.record).not.toHaveBeenCalled();
    expect(signals()).toEqual([SIGNAL]);
  });

  it('a withdrawal: a `statusChange` row with its reason', async () => {
    await auditQuotationStatusChanged(quotation(), {
      status: 'withdrawn',
      withdrawReason: 'سحب المورد عرضه',
    });
    expect(recorded()).toEqual([
      {
        entityRef: quotationEntityRef(QUOTATION),
        action: 'statusChange',
        changes: [
          { field: 'status', old: 'received', new: 'withdrawn' },
          { field: 'reason', old: null, new: 'سحب المورد عرضه' },
        ],
      },
    ]);
    expect(signals()).toEqual([SIGNAL]);
  });

  it('a settlement by the RFQ’s cancel: a `statusChange` row, whose reason is on the RFQ’s own', async () => {
    await auditQuotationStatusChanged(quotation(), { status: 'notSelected', withdrawReason: null });
    expect(recorded()[0]?.changes).toEqual([
      { field: 'status', old: 'received', new: 'notSelected' },
    ]);
    expect(signals()).toEqual([SIGNAL]);
  });
});
