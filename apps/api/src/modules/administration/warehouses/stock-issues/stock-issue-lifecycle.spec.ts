// The stock issue's state machine, tested as the pure table it is (design §5.16 specs 1 to 6; P6 plan §7.2) —
// no database, no request, no clock. The table is every document's that posts once, and
// `shared/posting-lifecycle.spec.ts` holds its shape; what is the issue's own is its one key, which counts
// in a branch, and the acts its record offers, the return of it under that document's own key.
import {
  ADMINISTRATION_POSTING_STATUSES as STATUSES,
  ADMINISTRATION_STOCK_ISSUE_ACTIONS,
  POSTING_CONTENT_EDITABLE,
  POSTING_IS_POSTED,
  POSTING_STANDS,
} from '@ecms/contracts';
import { describe, expect, it } from 'vitest';
import { reachableFrom, statusesWhere, transitionsFrom } from '../../shared/lifecycle';
import { ADMINISTRATION_ORG_KEYS } from '../../shared/org-authority';
import {
  CREATE,
  STOCK_ISSUE_ACTS,
  STOCK_ISSUE_ACT_KEYS,
  STOCK_ISSUE_TRANSITIONS as TABLE,
} from './stock-issue-lifecycle';

describe('the table (P6 plan §7.2)', () => {
  it('holds the plan’s three rows, in its order, each under the one key', () => {
    expect(
      TABLE.map((row) => `${row.from ?? '—'} → ${row.to} · ${row.action} · ${row.permission}`),
    ).toEqual([
      '— → draft · create · administrationStockIssue.create',
      'draft → posted · post · administrationStockIssue.create',
      'draft → cancelled · cancel · administrationStockIssue.create',
    ]);
    // Whoever keeps a store writes what goes out of it: the key counts in that store's branch (OD-10 A).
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

it('a record offers the acts of the contract: its own from a draft alone, its paper while it stands, and its signed copy and a return once it is posted', () => {
  expect(STOCK_ISSUE_ACTS.map(({ key }) => key)).toEqual([...ADMINISTRATION_STOCK_ISSUE_ACTIONS]);
  expect(STOCK_ISSUE_ACTS).toEqual([
    { key: 'edit', from: ['draft'] },
    { key: 'post', from: ['draft'] },
    { key: 'cancel', from: ['draft'] },
    { key: 'print', from: statusesWhere(POSTING_STANDS) },
    { key: 'signedCopy', from: statusesWhere(POSTING_IS_POSTED) },
    { key: 'return', from: statusesWhere(POSTING_IS_POSTED) },
  ]);
  expect(STOCK_ISSUE_ACT_KEYS).toEqual({
    edit: 'administrationStockIssue.create',
    post: 'administrationStockIssue.create',
    cancel: 'administrationStockIssue.create',
    print: 'administrationStockIssue.print',
    signedCopy: 'administrationStockIssue.create',
    // Another document's act: whoever writes returns is asked nothing of issues.
    return: 'administrationStockReturn.create',
  });
  for (const act of ['post', 'cancel']) {
    expect(
      TABLE.filter((row) => row.action === act).map((row) => row.from),
      act,
    ).toEqual(statusesWhere(POSTING_CONTENT_EDITABLE));
  }
});
