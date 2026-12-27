// The supplier return's state machine, tested as the pure table it is (design §5.16 specs 1 to 6; P5 plan
// §7.2, §12.1) — no database, no request, no clock. The table is every document's that posts once, and
// `shared/posting-lifecycle.spec.ts` holds its shape; what is the return's own is its one key, which
// counts in a branch, and the acts its record offers, each under its key.
import {
  ADMINISTRATION_POSTING_STATUSES as STATUSES,
  ADMINISTRATION_SUPPLIER_RETURN_ACTIONS,
  POSTING_CONTENT_EDITABLE,
  POSTING_IS_POSTED,
} from '@ecms/contracts';
import { describe, expect, it } from 'vitest';
import { reachableFrom, statusesWhere, transitionsFrom } from '../../shared/lifecycle';
import { ADMINISTRATION_ORG_KEYS } from '../../shared/org-authority';
import {
  CREATE,
  SUPPLIER_RETURN_ACTS,
  SUPPLIER_RETURN_ACT_KEYS,
  SUPPLIER_RETURN_TRANSITIONS as TABLE,
  VIEW,
} from './supplier-return-lifecycle';

describe('the table (P5 plan §7.2)', () => {
  it('holds the plan’s three rows, in its order, each under the one key', () => {
    expect(
      TABLE.map((row) => `${row.from ?? '—'} → ${row.to} · ${row.action} · ${row.permission}`),
    ).toEqual([
      '— → draft · create · administrationSupplierReturn.create',
      'draft → posted · post · administrationSupplierReturn.create',
      'draft → cancelled · cancel · administrationSupplierReturn.create',
    ]);
    // Whoever keeps a store writes what goes back from it: the key counts in that store's branch (OD-10 A).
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

it('a record offers the acts of the contract, in its order: those that change it from a draft alone, and its form and the signed copy of it once it is posted', () => {
  expect(SUPPLIER_RETURN_ACTS.map(({ key }) => key)).toEqual([
    ...ADMINISTRATION_SUPPLIER_RETURN_ACTIONS,
  ]);
  expect(SUPPLIER_RETURN_ACTS).toEqual([
    { key: 'edit', from: ['draft'] },
    { key: 'post', from: ['draft'] },
    { key: 'cancel', from: ['draft'] },
    { key: 'print', from: statusesWhere(POSTING_IS_POSTED) },
    { key: 'signedCopy', from: statusesWhere(POSTING_IS_POSTED) },
  ]);
  // The form moves no status, and is under the key that reads; the signed copy of it, under the one that writes.
  expect(SUPPLIER_RETURN_ACT_KEYS).toEqual({
    edit: CREATE,
    post: CREATE,
    cancel: CREATE,
    print: VIEW,
    signedCopy: CREATE,
  });
  expect(TABLE.map((row) => row.permission)).not.toContain(VIEW);
  for (const act of ['post', 'cancel']) {
    expect(
      TABLE.filter((row) => row.action === act).map((row) => row.from),
      act,
    ).toEqual(statusesWhere(POSTING_CONTENT_EDITABLE));
  }
});
