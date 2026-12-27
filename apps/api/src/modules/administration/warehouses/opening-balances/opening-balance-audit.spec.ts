// An opening's trail (P5 plan §10): the literal ref the realtime registry scans for; a `create` row of
// its facts, its lines summarized with what each cost; an `update` row of what an edit changed, and
// nothing at all — no row, no signal — for a save that changed none; an `update` row of a file linked or
// taken off; a posting's `receive`, with its number and what entered which store; a `cancel` row; and
// after each row one `update` signal carrying the store's branch, which a branch's room hears and the
// audit row alone never reaches. The platform's audit and realtime mocked.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Types } from 'mongoose';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AdministrationOpeningBalanceDoc } from './opening-balance.model';

const mocks = vi.hoisted(() => ({ record: vi.fn(), publish: vi.fn() }));
vi.mock('../../../../platform/audit', () => ({ auditService: { record: mocks.record } }));
vi.mock('../../../../platform/realtime', () => ({ publishAuditedChange: mocks.publish }));

const {
  auditOpeningBalanceAttachmentAdded,
  auditOpeningBalanceAttachmentRemoved,
  auditOpeningBalanceCancelled,
  auditOpeningBalanceCreated,
  auditOpeningBalanceEdited,
  auditOpeningBalancePosted,
  openingBalanceEntityRef,
  openingBalanceSnapshot,
} = await import('./opening-balance-audit');

const OPENING = '64a0000000000000000000d9';
const BRANCH = '64a0000000000000000000b1';

const PIECE = '64a0000000000000000000e1';

const line = (over: object = {}) => ({
  _id: new Types.ObjectId(),
  itemId: new Types.ObjectId(),
  itemCode: 'ITM-00001',
  itemName: { ar: 'ورق تصوير', en: 'Copy paper' },
  unitId: new Types.ObjectId(PIECE),
  unitName: null,
  qty: 40,
  unitCostMinor: 18_550,
  notes: null,
  ...over,
});
const LINE_FACTS = {
  itemCode: 'ITM-00001',
  unitId: PIECE,
  qty: 40,
  unitCostMinor: 18_550,
  notes: null,
};
/** The fields an opening's trail reads; the model's other fields never reach it. */
const opening = (over: object = {}): AdministrationOpeningBalanceDoc =>
  ({
    _id: new Types.ObjectId(OPENING),
    number: null,
    status: 'draft',
    branchId: new Types.ObjectId(BRANCH),
    warehouse: { code: 'WH-01', name: { ar: 'الرئيسي', en: 'Main' }, branchName: null },
    asOfDate: new Date('2026-12-24T00:00:00.000Z'),
    preparedByUserIds: [new Types.ObjectId()],
    notes: null,
    lines: [line()],
    ...over,
  }) as unknown as AdministrationOpeningBalanceDoc;

const recorded = () => mocks.record.mock.calls.map(([entry]) => entry as Record<string, unknown>);
const SIGNAL = {
  entityRef: { moduleId: 'administration', entityType: 'openingBalance', entityId: OPENING },
  action: 'update',
  branchId: BRANCH,
};
/** Exactly one row, and its one signal, on the store's branch. */
const oneRow = (action: string, changes: unknown[]) => {
  expect(recorded()).toEqual([{ entityRef: SIGNAL.entityRef, action, changes }]);
  expect(mocks.publish.mock.calls).toEqual([
    [{ ...SIGNAL, at: expect.stringMatching(/^\d{4}-\d\d-\d\dT/) as string }],
  ]);
};

beforeEach(() => {
  vi.resetAllMocks();
});

it('is the literal pair the realtime registry’s scan reads', () => {
  expect(openingBalanceEntityRef(OPENING)).toEqual(SIGNAL.entityRef);
  const source = readFileSync(
    join(dirname(fileURLToPath(import.meta.url)), 'opening-balance-audit.ts'),
    'utf8',
  );
  expect(source).toContain("entityType: 'openingBalance',");
});

it('compares the opening’s facts, its lines summarized with their costs, and no name among them', () => {
  expect(openingBalanceSnapshot(opening())).toEqual({
    number: null,
    status: 'draft',
    branchId: BRANCH,
    warehouse: 'WH-01',
    asOfDate: '2026-12-24',
    notes: null,
    lines: [LINE_FACTS],
  });
});

describe('the rows', () => {
  it('a create says what it holds', async () => {
    await auditOpeningBalanceCreated(opening({ notes: 'جرد أول المدة' }));
    const [row] = recorded();
    expect(row?.action).toBe('create');
    const said = Object.fromEntries(
      (row?.changes as { field: string; new: unknown }[]).map(({ field, new: now }) => [
        field,
        now,
      ]),
    );
    expect(said).toMatchObject({
      status: 'draft',
      warehouse: 'WH-01',
      asOfDate: '2026-12-24',
      notes: 'جرد أول المدة',
    });
    expect(said.lines).toEqual([LINE_FACTS]);
    expect(mocks.publish).toHaveBeenCalledTimes(1);
  });

  it('an edit says what it changed, and a save that changed no fact says nothing', async () => {
    const before = opening();
    // The names were called otherwise by then: the item's facts, not the opening's.
    const refreshed = opening({
      warehouse: { code: 'WH-01', name: { ar: 'المركزي', en: 'Central' }, branchName: null },
      lines: [line({ itemName: { ar: 'ورق', en: 'Paper' } })],
    });
    await auditOpeningBalanceEdited(before, refreshed);
    expect(mocks.record).not.toHaveBeenCalled();
    expect(mocks.publish).not.toHaveBeenCalled();

    const changed = opening({
      asOfDate: new Date('2026-12-25T00:00:00.000Z'),
      lines: [line({ unitCostMinor: null })],
    });
    await auditOpeningBalanceEdited(before, changed);
    oneRow('update', [
      { field: 'asOfDate', old: '2026-12-24', new: '2026-12-25' },
      { field: 'lines', old: [LINE_FACTS], new: [{ ...LINE_FACTS, unitCostMinor: null }] },
    ]);
  });

  it('a posting says its number, and what entered which store, counted when and at what cost', async () => {
    const counted = [line({ notes: 'الرف الثاني' }), line({ qty: 5, unitCostMinor: null })];
    const NUMBER = 'OB-2026-000001';
    await auditOpeningBalancePosted(
      opening({ lines: counted }),
      opening({ lines: counted, status: 'posted', number: NUMBER }),
    );
    oneRow('receive', [
      { field: 'status', old: 'draft', new: 'posted' },
      { field: 'number', old: null, new: NUMBER },
      { field: 'warehouse', old: null, new: 'WH-01' },
      { field: 'asOfDate', old: null, new: '2026-12-24' },
      {
        field: 'lines',
        old: null,
        new: [
          { itemCode: 'ITM-00001', qty: 40, unitCostMinor: 18_550 },
          { itemCode: 'ITM-00001', qty: 5, unitCostMinor: null },
        ],
      },
    ]);
  });

  it('a cancel says the status it left, and no reason', async () => {
    await auditOpeningBalanceCancelled(opening(), opening({ status: 'cancelled' }));
    oneRow('cancel', [{ field: 'status', old: 'draft', new: 'cancelled' }]);
  });

  it('a file linked, or taken off, says its category and its label', async () => {
    const entry = { categoryKey: 'administration-evidence', label: 'محضر الجرد' };
    const value = 'administration-evidence:محضر الجرد';
    await auditOpeningBalanceAttachmentAdded(opening(), entry);
    oneRow('update', [{ field: 'attachment', old: null, new: value }]);
    vi.resetAllMocks();
    await auditOpeningBalanceAttachmentRemoved(opening(), entry);
    oneRow('update', [{ field: 'attachment', old: value, new: null }]);
  });
});
