// What an RFQ emits (P3 plan §10, §12.1; design §8.4), in the purchase request's shape: each
// helper's payload parses against its `…PayloadV1` and carries exactly the catalog's keys, and each
// emit is a literal with one key per line, the form the platform's publisher scan reads. The bus is
// mocked; the catalog is the contracts' own.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  AdministrationEvents,
  AdministrationRfqAwardedPayloadV1,
  AdministrationRfqCancelledPayloadV1,
  AdministrationRfqIssuedPayloadV1,
  eventCatalogEntry,
} from '@ecms/contracts';
import { Types } from 'mongoose';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AdministrationRfqDoc } from './rfq.model';

const mocks = vi.hoisted(() => ({ emit: vi.fn() }));
vi.mock('../../../../platform/kernel/event-bus', () => ({ emit: mocks.emit }));

const { announceRfqAwarded, announceRfqCancelled, announceRfqIssued } =
  await import('./rfq-events');

const HERE = dirname(fileURLToPath(import.meta.url));
const RFQ = '64a0000000000000000000f9';
const BRANCH = '64a0000000000000000000b1';
const SUPPLIERS = ['64a000000000000000000071', '64a000000000000000000072'];

/** An issued RFQ, as far as an event reads one, with the words an event must leave out. */
const issued = {
  _id: new Types.ObjectId(RFQ),
  number: 'RFQ-2026-000001',
  status: 'issued',
  branchId: new Types.ObjectId(BRANCH),
  subject: 'ورق تصوير',
  invitedSuppliers: SUPPLIERS.map((id) => ({
    supplierId: new Types.ObjectId(id),
    code: 'SUP-00001',
    name: { ar: 'مكتبة النخيل', en: 'Palm Stationers' },
  })),
  lines: [{ itemCode: 'ITM-00001' }, { itemCode: 'ITM-00002' }],
} as unknown as AdministrationRfqDoc;
const QUOTATIONS = ['64a0000000000000000000d1', '64a0000000000000000000d2'];
/** Awarded: three lines' choices, two of them from one quotation. */
const awarded = {
  ...issued,
  status: 'awarded',
  shortfallReason: 'مورد وحيد',
  awards: [0, 1, 0].map((at) => ({
    rfqLineId: new Types.ObjectId(),
    quotationId: new Types.ObjectId(QUOTATIONS[at]),
    quotationLineId: new Types.ObjectId(),
    supplierId: new Types.ObjectId(SUPPLIERS[at]),
    justification: 'ألغي الاحتياج',
  })),
} as unknown as AdministrationRfqDoc;
const cancelled = { ...issued, status: 'cancelled', cancelReason: 'ألغي الاحتياج' } as const;

/** The catalog's top-level fields of one event — what an automation's filter may address. */
const catalogKeys = (name: string): string[] =>
  (eventCatalogEntry(name)?.fields ?? [])
    .filter((field) => !field.path.includes('.'))
    .map((field) => field.path)
    .sort();

beforeEach(() => {
  vi.resetAllMocks();
  mocks.emit.mockResolvedValue(undefined);
});

describe.each([
  [
    'RfqIssued',
    announceRfqIssued,
    issued,
    AdministrationRfqIssuedPayloadV1,
    { supplierIds: SUPPLIERS },
  ],
  [
    'RfqAwarded',
    announceRfqAwarded,
    awarded,
    AdministrationRfqAwardedPayloadV1,
    // Each quotation and each supplier once, however many lines they won.
    { quotationIds: QUOTATIONS, supplierIds: SUPPLIERS, status: 'awarded' },
  ],
  [
    'RfqCancelled',
    announceRfqCancelled,
    cancelled,
    AdministrationRfqCancelledPayloadV1,
    { status: 'cancelled' },
  ],
] as const)('%s', (member, announce, doc, schema, own) => {
  const name = AdministrationEvents[member];
  const emitted = async (): Promise<Record<string, unknown>> => {
    await announce(doc);
    expect(mocks.emit).toHaveBeenCalledTimes(1);
    expect(mocks.emit.mock.calls[0]?.[0]).toBe(name);
    return mocks.emit.mock.calls[0]?.[1] as Record<string, unknown>;
  };

  it('says the RFQ’s facts and its own, and parses against the schema it is catalogued with', async () => {
    expect(schema.parse(await emitted())).toEqual({
      rfqId: RFQ,
      number: 'RFQ-2026-000001',
      branchId: BRANCH,
      lineCount: 2,
      ...own,
    });
  });

  it('carries exactly the catalog’s keys — no name, no subject, no reason', async () => {
    const payload = await emitted();
    expect(Object.keys(payload).sort()).toEqual(catalogKeys(name));
    expect(JSON.stringify(payload)).not.toMatch(/مكتبة النخيل|ورق تصوير|ألغي الاحتياج|مورد وحيد/);
  });

  it('is emitted as a literal, one key per line, so the publisher scan reads every key', () => {
    const source = readFileSync(join(HERE, 'rfq-events.ts'), 'utf8');
    const literal = new RegExp(
      `emit\\(AdministrationEvents\\.${member}, \\{\\n([\\s\\S]*?)\\n {2}\\}\\);`,
    ).exec(source);
    expect(literal, 'the emit is a literal').not.toBeNull();
    const keys = (literal?.[1] ?? '').split('\n').map((line) => /^\s+([A-Za-z]+):/.exec(line)?.[1]);
    expect(keys.sort()).toEqual(catalogKeys(name));
  });
});
