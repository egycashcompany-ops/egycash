// The stock adjustment's state machine, tested as the pure table it is (design §5.16 specs 1 to 6; P5
// plan §7.3, §12.1) — no database, no request, no clock. The whole table ships in P5.3a, so every later
// slice reads one table, and an edit that quietly opens a path (a posted adjustment cancelled, a
// rejected one reopened) fails here rather than in a store's figures.
import {
  ADJ_APPROVAL_PENDING,
  ADJ_CANCELLABLE,
  ADJ_CONTENT_EDITABLE,
  ADJ_TAKES_SIGNED_COPY,
  ADMINISTRATION_STOCK_ADJUSTMENT_ACTIONS,
  ADMINISTRATION_STOCK_ADJUSTMENT_STATUSES as STATUSES,
  type AdministrationStockAdjustmentStatus,
} from '@ecms/contracts';
import { describe, expect, it } from 'vitest';
import { reachableFrom, statusesWhere, transitionsFrom } from '../../shared/lifecycle';
import {
  STOCK_ADJUSTMENT_ACTS,
  STOCK_ADJUSTMENT_ACT_KEYS,
  STOCK_ADJUSTMENT_TRANSITIONS as TABLE,
} from './stock-adjustment-lifecycle';

const TERMINAL: AdministrationStockAdjustmentStatus[] = ['posted', 'rejected', 'cancelled'];
const moves = (keep: (row: (typeof TABLE)[number]) => boolean): string[] =>
  TABLE.filter(keep).map((row) => `${row.from ?? '—'}→${row.to}`);
/** The statuses an action's rows leave. */
const from = (action: string) =>
  TABLE.filter((row) => row.action === action).map((row) => row.from as string);

describe('the table (P5 plan §7.3)', () => {
  it('holds the plan’s seven rows, in its order, each under its one key', () => {
    expect(
      TABLE.map((row) => `${row.from ?? '—'} → ${row.to} · ${row.action} · ${row.permission}`),
    ).toEqual([
      '— → draft · create · administrationStockAdjustment.create',
      'draft → pendingApproval · submit · administrationStockAdjustment.create',
      'pendingApproval → posted · decide · administrationStockAdjustment.approve',
      'pendingApproval → rejected · decide · administrationStockAdjustment.approve',
      'pendingApproval → draft · return · administrationStockAdjustment.approve',
      'draft → cancelled · cancel · administrationStockAdjustment.create',
      'pendingApproval → cancelled · cancel · administrationStockAdjustment.create',
    ]);
  });

  it('spec 1: every contract status is reached from the start, and every live one can still end', () => {
    expect(TABLE.find((row) => row.from === null)?.to).toBe('draft');
    expect([...reachableFrom(TABLE, 'draft')].sort()).toEqual([...STATUSES].sort());
    for (const status of STATUSES.filter((s) => !TERMINAL.includes(s))) {
      const reached = reachableFrom(TABLE, status);
      expect(
        TERMINAL.every((end) => reached.has(end)),
        status,
      ).toBe(true);
    }
  });

  it('spec 2: no row is a self-loop', () => {
    for (const row of TABLE) expect(row.from, `${row.action} → ${row.to}`).not.toBe(row.to);
  });

  it('spec 3: what is posted, rejected or cancelled never moves again', () => {
    expect(STATUSES.filter((status) => transitionsFrom(TABLE, status).length === 0)).toEqual(
      TERMINAL,
    );
  });

  it('spec 4: only a decision reaches two ends, and no move has two rows', () => {
    for (const status of STATUSES) {
      const actions = transitionsFrom(TABLE, status).map((row) => row.action);
      const twice = actions.filter((action, i) => actions.indexOf(action) < i);
      expect(twice, status).toEqual(status === 'pendingApproval' ? ['decide'] : []);
    }
    expect(new Set(moves(() => true)).size).toBe(TABLE.length);
  });

  it('spec 5: the stock moves by the approval alone, and the platform’s override stands in for its key', () => {
    expect(moves((row) => row.to === 'posted')).toEqual(['pendingApproval→posted']);
    expect(moves((row) => row.settledByApproval === true)).toEqual([
      'pendingApproval→posted',
      'pendingApproval→rejected',
    ]);
    expect(moves((row) => row.substitute === 'approval.override')).toEqual([
      'pendingApproval→posted',
      'pendingApproval→rejected',
      'pendingApproval→draft',
    ]);
    expect(TABLE.filter((row) => row.system === true)).toEqual([]);
  });

  it('spec 6: a reason is required of a rejection, a return and a cancel after the submission', () => {
    expect(moves((row) => row.requiresReason === true)).toEqual([
      'pendingApproval→rejected',
      'pendingApproval→draft',
      'pendingApproval→cancelled',
    ]);
  });
});

describe('the guard sets agree with the table (spec 8)', () => {
  it('each act starts from the statuses its set names', () => {
    expect(statusesWhere(ADJ_CONTENT_EDITABLE)).toEqual(from('submit'));
    expect(statusesWhere(ADJ_CANCELLABLE)).toEqual(from('cancel'));
    expect(statusesWhere(ADJ_APPROVAL_PENDING)).toEqual(from('return'));
    expect(new Set(from('decide'))).toEqual(new Set(from('return')));
    // Its copy is signed of what was submitted, and stays for what was posted.
    expect(statusesWhere(ADJ_TAKES_SIGNED_COPY)).toEqual(['pendingApproval', 'posted']);
  });

  it('a record offers the acts of the contract, each from its set, and each under a key of the table', () => {
    expect(STOCK_ADJUSTMENT_ACTS.map(({ key }) => key)).toEqual([
      ...ADMINISTRATION_STOCK_ADJUSTMENT_ACTIONS,
    ]);
    expect(STOCK_ADJUSTMENT_ACTS).toEqual([
      { key: 'edit', from: ['draft'] },
      { key: 'submit', from: ['draft'] },
      { key: 'decide', from: ['pendingApproval'] },
      { key: 'return', from: ['pendingApproval'] },
      { key: 'print', from: ['pendingApproval', 'posted'] },
      { key: 'signedCopy', from: ['pendingApproval', 'posted'] },
      { key: 'cancel', from: ['draft', 'pendingApproval'] },
    ]);
    // An act that moves a status runs under its row's key; an edit and a signed copy, which move none,
    // under the writer's, and its form under the reader's.
    const still = {
      edit: 'administrationStockAdjustment.create',
      print: 'administrationStockAdjustment.view',
      signedCopy: 'administrationStockAdjustment.create',
    };
    expect(STOCK_ADJUSTMENT_ACT_KEYS).toMatchObject(still);
    for (const { key } of STOCK_ADJUSTMENT_ACTS) {
      const own = new Set(TABLE.filter((row) => row.action === key).map((row) => row.permission));
      expect([...own], key).toEqual(key in still ? [] : [STOCK_ADJUSTMENT_ACT_KEYS[key]]);
    }
    expect(new Set(moves((row) => row.action === 'cancel')).size).toBe(2);
  });
});
