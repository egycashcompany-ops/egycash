// The opening balance's state machine, tested as the pure table it is (design §5.16 specs 1 to 6; P5
// plan §7.2, §12.1) — no database, no request, no clock. The table is every document's that posts once,
// and `shared/posting-lifecycle.spec.ts` holds its shape; what is the opening's own is its one key, and
// the acts its record offers.
import {
  ADMINISTRATION_OPENING_BALANCE_ACTIONS,
  ADMINISTRATION_POSTING_STATUSES as STATUSES,
  POSTING_CONTENT_EDITABLE,
} from '@ecms/contracts';
import { describe, expect, it } from 'vitest';
import { reachableFrom, statusesWhere, transitionsFrom } from '../../shared/lifecycle';
import { ADMINISTRATION_ORG_KEYS } from '../../shared/org-authority';
import {
  OPEN,
  OPENING_BALANCE_ACTS,
  OPENING_BALANCE_TRANSITIONS as TABLE,
} from './opening-balance-lifecycle';

describe('the table (P5 plan §7.2)', () => {
  it('holds the plan’s three rows, in its order, each under the one key', () => {
    expect(
      TABLE.map((row) => `${row.from ?? '—'} → ${row.to} · ${row.action} · ${row.permission}`),
    ).toEqual([
      '— → draft · create · administrationStock.openBalance',
      'draft → posted · post · administrationStock.openBalance',
      'draft → cancelled · cancel · administrationStock.openBalance',
    ]);
    // The key counts at the company's level alone (OD-69 A).
    expect(ADMINISTRATION_ORG_KEYS).toContain(OPEN);
  });

  it('reaches every status from its draft, and what is posted or cancelled never moves again', () => {
    expect([...reachableFrom(TABLE, 'draft')].sort()).toEqual([...STATUSES].sort());
    expect(STATUSES.filter((status) => transitionsFrom(TABLE, status).length === 0)).toEqual([
      'posted',
      'cancelled',
    ]);
  });

  it('waits on no approval, and asks a reason of no act: a second person posts it instead (OB1)', () => {
    expect(TABLE.filter((row) => row.settledByApproval === true)).toEqual([]);
    expect(TABLE.filter((row) => row.requiresReason === true)).toEqual([]);
  });
});

it('a record offers the acts of the contract, each from a draft alone, as its guard set says', () => {
  expect(OPENING_BALANCE_ACTS.map(({ key }) => key)).toEqual([
    ...ADMINISTRATION_OPENING_BALANCE_ACTIONS,
  ]);
  expect(OPENING_BALANCE_ACTS).toEqual([
    { key: 'edit', from: ['draft'] },
    { key: 'post', from: ['draft'] },
    { key: 'cancel', from: ['draft'] },
  ]);
  for (const action of ['post', 'cancel'] as const) {
    expect(
      TABLE.filter((row) => row.action === action).map((row) => row.from),
      action,
    ).toEqual(statusesWhere(POSTING_CONTENT_EDITABLE));
  }
});
