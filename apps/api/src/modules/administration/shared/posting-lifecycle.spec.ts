// The machine of a document that posts once (posting-lifecycle.ts), read as design §5.16 specs 1 to 6
// read every document's. Each document that takes it names its own key, and its spec asks the manifest
// for that key.
import {
  ADMINISTRATION_POSTING_STATUSES,
  POSTING_CONTENT_EDITABLE,
  POSTING_IS_POSTED,
} from '@ecms/contracts';
import { describe, expect, it } from 'vitest';
import { findTransition, reachableFrom, statusesWhere, transitionsFrom } from './lifecycle';
import { postingTransitions } from './posting-lifecycle';

const KEY = 'administrationGoodsReceipt.create';
const TABLE = postingTransitions(KEY);
const STATUSES = ADMINISTRATION_POSTING_STATUSES;

describe('the machine of a document that posts once (P5 plan §7.2)', () => {
  it('holds the plan’s three rows, in its order', () => {
    expect(TABLE.map((row) => `${row.from ?? '—'} → ${row.to} · ${row.action}`)).toEqual([
      '— → draft · create',
      'draft → posted · post',
      'draft → cancelled · cancel',
    ]);
  });

  it('spec 1: every status is reached from the start', () => {
    expect(TABLE.find((row) => row.from === null)?.to).toBe('draft');
    expect([...reachableFrom(TABLE, 'draft')].sort()).toEqual([...STATUSES].sort());
  });

  it('spec 2: no row is a self-loop, and every end is a real status', () => {
    for (const row of TABLE) {
      expect(row.from).not.toBe(row.to);
      expect(STATUSES).toContain(row.to);
      if (row.from !== null) expect(STATUSES).toContain(row.from);
    }
  });

  it('spec 3: nothing leaves posted or cancelled, so only a draft cancels', () => {
    expect(STATUSES.filter((status) => transitionsFrom(TABLE, status).length === 0)).toEqual([
      'posted',
      'cancelled',
    ]);
    expect(findTransition(TABLE, 'posted', 'cancelled')).toBeNull();
    expect(TABLE.filter((row) => row.to === 'cancelled').map((row) => row.from)).toEqual(['draft']);
  });

  it('spec 4: no move appears twice, and a draft offers each act once', () => {
    const acts = transitionsFrom(TABLE, 'draft').map((row) => row.action);
    expect(acts).toEqual(['post', 'cancel']);
    expect(new Set(TABLE.map((row) => `${row.from ?? '—'}→${row.to}`)).size).toBe(TABLE.length);
  });

  it('spec 5: every row runs under the document’s own key, and none is the system’s or an approval’s', () => {
    for (const row of TABLE) {
      expect(row.permission).toBe(KEY);
      expect(row.settledByApproval ?? row.system ?? row.substitute).toBeUndefined();
    }
  });

  it('spec 6: a draft has told nobody, so no row asks a reason; both ends are stamped', () => {
    expect(TABLE.filter((row) => row.requiresReason === true)).toEqual([]);
    expect(TABLE.map((row) => row.stamps)).toEqual([undefined, 'posted', 'cancelled']);
  });

  it('starts every act where the guard sets do', () => {
    expect(statusesWhere(POSTING_CONTENT_EDITABLE)).toEqual(['draft']);
    for (const row of TABLE.filter((one) => one.from !== null)) {
      expect(statusesWhere(POSTING_CONTENT_EDITABLE)).toEqual([row.from]);
    }
    expect(statusesWhere(POSTING_IS_POSTED)).toEqual([
      TABLE.find((row) => row.action === 'post')?.to,
    ]);
  });
});
