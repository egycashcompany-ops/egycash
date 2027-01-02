// The stock return's state machine, tested as the pure table it is (design §5.16 specs 1 to 6; P6 plan §7.2) —
// no database, no request, no clock. The table is every document's that posts once, and
// `shared/posting-lifecycle.spec.ts` holds its shape; what is the return's own is its one key, which counts
// in a branch, and the acts its record offers.
import {
  ADMINISTRATION_POSTING_STATUSES as STATUSES,
  ADMINISTRATION_STOCK_RETURN_ACTIONS,
  POSTING_CONTENT_EDITABLE,
} from '@ecms/contracts';
import { describe, expect, it } from 'vitest';
import { reachableFrom, statusesWhere, transitionsFrom } from '../../shared/lifecycle';
import { ADMINISTRATION_ORG_KEYS } from '../../shared/org-authority';
import {
  CREATE,
  STOCK_RETURN_ACTS,
  STOCK_RETURN_ACT_KEYS,
  STOCK_RETURN_TRANSITIONS as TABLE,
} from './stock-return-lifecycle';

describe('the table (P6 plan §7.2)', () => {
  it('holds the plan’s three rows, in its order, each under the one key', () => {
    expect(
      TABLE.map((row) => `${row.from ?? '—'} → ${row.to} · ${row.action} · ${row.permission}`),
    ).toEqual([
      '— → draft · create · administrationStockReturn.create',
      'draft → posted · post · administrationStockReturn.create',
      'draft → cancelled · cancel · administrationStockReturn.create',
    ]);
    // Whoever keeps a store writes what comes back into it: the key counts in that store's branch (OD-10 A).
    expect(ADMINISTRATION_ORG_KEYS).not.toContain(CREATE);
  });

  it('reaches every status from its draft, and what is posted or cancelled never moves again', () => {
    expect([...reachableFrom(TABLE, 'draft')].sort()).toEqual([...STATUSES].sort());
    expect(STATUSES.filter((status) => transitionsFrom(TABLE, status).length === 0)).toEqual([
      'posted',
      'cancelled',
    ]);
  });

  it('waits on no approval, and asks a reason of no act: a draft has told nobody', () => {
    expect(TABLE.filter((row) => row.settledByApproval === true)).toEqual([]);
    expect(TABLE.filter((row) => row.requiresReason === true)).toEqual([]);
  });
});

it('a record offers the acts of the contract, in its order: its own from a draft alone, and its form and its signed copy once it is posted', () => {
  expect(STOCK_RETURN_ACTS.map(({ key }) => key)).toEqual([...ADMINISTRATION_STOCK_RETURN_ACTIONS]);
  expect(STOCK_RETURN_ACTS).toEqual([
    { key: 'edit', from: ['draft'] },
    { key: 'post', from: ['draft'] },
    { key: 'cancel', from: ['draft'] },
    { key: 'print', from: ['posted'] },
    { key: 'signedCopy', from: ['posted'] },
  ]);
  expect(STOCK_RETURN_ACT_KEYS).toEqual({
    edit: 'administrationStockReturn.create',
    post: 'administrationStockReturn.create',
    cancel: 'administrationStockReturn.create',
    // The form is whoever's may read the return: no key of its own.
    print: 'administrationStockReturn.view',
    signedCopy: 'administrationStockReturn.create',
  });
  for (const act of ['post', 'cancel']) {
    expect(
      TABLE.filter((row) => row.action === act).map((row) => row.from),
      act,
    ).toEqual(statusesWhere(POSTING_CONTENT_EDITABLE));
  }
});
