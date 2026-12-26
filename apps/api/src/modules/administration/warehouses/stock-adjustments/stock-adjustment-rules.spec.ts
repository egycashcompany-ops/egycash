// The adjustment's pure rules (P5 plan §4.2, §4.4): each refusal with its code, the field it stands at
// and its word, every failed line at once; when a cancel needs its reason; which lines take stock out;
// and what a record offers a reader, by the keys they hold and where those reach.
import {
  ADMINISTRATION_STOCK_ADJUSTMENT_DRAFT_PROBLEMS,
  ADMINISTRATION_STOCK_ADJUSTMENT_KINDS,
  ADMINISTRATION_STOCK_ADJUSTMENT_STATUSES,
} from '@ecms/contracts';
import { describe, expect, it } from 'vitest';
import type { AppError } from '../../../../shared/errors';
import {
  cancelReasonRefusal,
  draftRefusal,
  invalidTransition,
  retiredStoreRefusal,
  stockAdjustmentActions,
  takesStockOut,
} from './stock-adjustment-rules';

/** A refusal as the screen reads it: its status and code, then each `field · code`. */
const told = (refusal: AppError | null): string[] | null =>
  refusal === null
    ? null
    : [
        `${String(refusal.httpStatus)} ${refusal.code}`,
        ...(refusal.details ?? []).map(({ field, code }) => `${field ?? ''} · ${code}`),
      ];

const CREATE = 'administrationStockAdjustment.create';
const STORED = '64a000000000000000000011';
const OTHER = '64a000000000000000000012';

describe('the refusals', () => {
  it('names the status an act may not start from', () => {
    expect(told(invalidTransition('posted'))).toEqual([
      '422 ADMINISTRATION_INVALID_TRANSITION',
      'status · posted',
    ]);
  });

  it('writes on no retired store', () => {
    expect(retiredStoreRefusal({ isActive: true })).toBeNull();
    expect(told(retiredStoreRefusal({ isActive: false }))).toEqual([
      '422 ADMINISTRATION_REFERENCE_INACTIVE',
      'warehouseId · inactive',
    ]);
  });
});

describe('the lines a draft sends', () => {
  const stored = new Set([STORED, OTHER]);

  it('stands with none, with new ones, and with its own', () => {
    expect(draftRefusal([], stored)).toBeNull();
    expect(
      draftRefusal(
        [
          { lineId: STORED, stockTracked: true },
          { stockTracked: true },
          { stockTracked: true },
          { lineId: OTHER, stockTracked: true },
        ],
        stored,
      ),
    ).toBeNull();
  });

  it('names every line that fails, at its place, and every rule it fails', () => {
    expect(
      told(
        draftRefusal(
          [
            { stockTracked: false },
            { lineId: STORED, stockTracked: true },
            { lineId: STORED, stockTracked: false },
            { lineId: '64a0000000000000000000ff', stockTracked: true },
          ],
          stored,
        ),
      ),
    ).toEqual([
      '422 ADMINISTRATION_TRANSITION_BLOCKED',
      'lines.0.itemId · notStocked',
      'lines.2.lineId · duplicateLine',
      'lines.2.itemId · notStocked',
      'lines.3.lineId · unknownLine',
    ]);
  });

  it('says a line of nobody’s twice as what it is, and speaks the contract’s words alone', () => {
    const stray = { lineId: STORED, stockTracked: true };
    const answer = told(draftRefusal([stray, stray], new Set())) ?? [];
    expect(answer.slice(1)).toEqual([
      'lines.0.lineId · unknownLine',
      'lines.1.lineId · unknownLine',
    ]);
    expect([...ADMINISTRATION_STOCK_ADJUSTMENT_DRAFT_PROBLEMS].sort()).toEqual([
      'duplicateLine',
      'notStocked',
      'unknownLine',
    ]);
  });
});

describe('the reason of a cancel', () => {
  const NUMBER = 'ADJ-2026-000001';

  it('is asked once the adjustment took a number, a draft that was returned among them', () => {
    expect(cancelReasonRefusal({ status: 'draft', number: null }, undefined)).toBeNull();
    for (const status of ['draft', 'pendingApproval'] as const) {
      expect(told(cancelReasonRefusal({ status, number: NUMBER }, undefined)), status).toEqual([
        '422 ADMINISTRATION_REASON_REQUIRED',
        'reason · required',
      ]);
      expect(cancelReasonRefusal({ status, number: NUMBER }, 'سُجّلت مرتين'), status).toBeNull();
    }
  });

  it('is asked of what waits on a decision by the table’s own row, whatever its number', () => {
    expect(
      told(cancelReasonRefusal({ status: 'pendingApproval', number: null }, undefined)),
    ).toEqual(['422 ADMINISTRATION_REASON_REQUIRED', 'reason · required']);
  });
});

it('a line takes stock out by the ledger’s own table: a decrease and a write-off', () => {
  expect(ADMINISTRATION_STOCK_ADJUSTMENT_KINDS.filter(takesStockOut)).toEqual([
    'adjustmentOut',
    'writeOff',
  ]);
});

describe('what a record offers (P5 plan §4.4)', () => {
  const offered = (
    status: (typeof ADMINISTRATION_STOCK_ADJUSTMENT_STATUSES)[number],
    held: string[],
    reached = held,
  ) =>
    stockAdjustmentActions(status, {
      holds: (key) => held.includes(key),
      reaches: (key) => reached.includes(key),
    });

  it('offers a writer of the branch what the status allows, and what has ended nothing', () => {
    const enabled = { permission: CREATE, enabled: true, reason: null };
    const answers = ADMINISTRATION_STOCK_ADJUSTMENT_STATUSES.map((status) => [
      status,
      offered(status, [CREATE]),
    ]);
    expect(Object.fromEntries(answers)).toEqual({
      draft: [
        { key: 'edit', ...enabled },
        { key: 'cancel', ...enabled },
      ],
      pendingApproval: [{ key: 'cancel', ...enabled }],
      posted: [],
      rejected: [],
      cancelled: [],
    });
  });

  it('shows an act whose key does not reach the store’s branch, and says why it is held back', () => {
    const held = { permission: CREATE, enabled: false, reason: 'outOfReach' };
    expect(offered('draft', [CREATE], [])).toEqual([
      { key: 'edit', ...held },
      { key: 'cancel', ...held },
    ]);
  });

  it('shows a reader without the key no act at all', () => {
    expect(offered('draft', ['administrationStockAdjustment.view'])).toEqual([]);
  });
});
