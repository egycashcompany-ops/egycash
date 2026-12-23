// The RFQ's state machine, tested as the pure table it is (design §5.16 specs 1 to 6; P3 plan §7.1,
// §12.1) — no database, no request, no clock. The whole table ships in P3.2, so every later slice
// reads one table, and an edit that quietly opens a path (an awarded RFQ cancelled, a cancelled one
// reopened) fails here rather than in an audit.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ADMINISTRATION_RFQ_ACTIONS,
  ADMINISTRATION_RFQ_STATUSES as STATUSES,
  RFQ_AWARDABLE,
  RFQ_CANCELLABLE,
  RFQ_CONTENT_EDITABLE,
  RFQ_TAKES_QUOTATIONS,
  RFQ_TAKES_SIGNED_COPY,
  type AdministrationRfqStatus,
} from '@ecms/contracts';
import { describe, expect, it } from 'vitest';
import {
  availableActions,
  reachableFrom,
  statusesWhere,
  transitionsFrom,
} from '../../shared/lifecycle';
import { RFQ_ACTS, RFQ_ACT_KEYS, RFQ_TRANSITIONS as TABLE } from './rfq-lifecycle';

const HERE = dirname(fileURLToPath(import.meta.url));
const TERMINAL: AdministrationRfqStatus[] = ['awarded', 'cancelled'];

/** The keys the manifest declares for the RFQ, read from its source, as the request's spec does. */
const declaredKeys = (): string[] => {
  const manifest = readFileSync(join(HERE, '../../administration.module.ts'), 'utf8');
  const call =
    /declarePermissions\(\s*'administration',\s*'administrationRfq',[\s\S]*?\n\);/.exec(
      manifest,
    )?.[0] ?? '';
  const actions = /\[([^\]]*)\]/.exec(call)?.[1] ?? '';
  const specials = [...call.matchAll(/action:\s*'([a-zA-Z]+)'/g)].map((m) => m[1] ?? '');
  return [...[...actions.matchAll(/'([a-zA-Z]+)'/g)].map((m) => m[1] ?? ''), ...specials].map(
    (action) => `administrationRfq.${action}`,
  );
};

describe('the table (design §5.5)', () => {
  it('holds design §5.5’s seven rows, in its order', () => {
    expect(TABLE.map((row) => `${row.from ?? '—'} → ${row.to} · ${row.action}`)).toEqual([
      '— → draft · create',
      'draft → issued · issue',
      'issued → evaluating · closeBidding',
      'evaluating → awarded · award',
      'draft → cancelled · cancel',
      'issued → cancelled · cancel',
      'evaluating → cancelled · cancel',
    ]);
  });

  it('spec 1: every contract status is in the table and reachable from the start, and every live one can still end', () => {
    expect(TABLE.find((row) => row.from === null)?.to).toBe('draft');
    expect([...reachableFrom(TABLE, 'draft')].sort()).toEqual([...STATUSES].sort());
    for (const status of STATUSES.filter((s) => !TERMINAL.includes(s))) {
      const reached = reachableFrom(TABLE, status);
      expect(
        TERMINAL.some((end) => reached.has(end)),
        status,
      ).toBe(true);
    }
  });

  it('spec 2: no row is a self-loop, and every end is a real status', () => {
    for (const row of TABLE) {
      expect(row.from, `${row.action} → ${row.to}`).not.toBe(row.to);
      expect(STATUSES).toContain(row.to);
      if (row.from !== null) expect(STATUSES).toContain(row.from);
    }
  });

  it('spec 3: the terminal statuses are exactly those with no outgoing row — awarded, cancelled', () => {
    expect(STATUSES.filter((status) => transitionsFrom(TABLE, status).length === 0)).toEqual(
      TERMINAL,
    );
  });

  it('spec 4: no move appears twice, and no status offers one action by two rows', () => {
    const moves = TABLE.map((row) => `${row.from ?? '—'}→${row.to}`);
    expect(new Set(moves).size).toBe(moves.length);
    for (const status of STATUSES) {
      const actions = transitionsFrom(TABLE, status).map((row) => row.action);
      expect(new Set(actions).size, status).toBe(actions.length);
    }
  });

  it('spec 5: every row names one key of this module, declared in the manifest', () => {
    const declared = new Set(declaredKeys());
    expect([...declared].sort(), 'the scan read the manifest').toEqual([
      'administrationRfq.award',
      'administrationRfq.create',
      'administrationRfq.edit',
      'administrationRfq.export',
      'administrationRfq.view',
    ]);
    const named = new Set(TABLE.map((row) => row.permission ?? ''));
    expect([...named].filter((key) => !declared.has(key))).toEqual([]);
    // No approval chain (design §4.2.4, step 9): no row is settled by one, and none is the system's.
    for (const row of TABLE) {
      expect(row.settledByApproval ?? row.system ?? row.substitute, row.action).toBeUndefined();
    }
  });

  it('spec 5: the issue and the create are the create key’s, the close and the cancels the edit key’s', () => {
    expect(
      TABLE.map((row) => `${row.from ?? '—'} → ${row.to}: ${row.permission?.split('.')[1] ?? ''}`),
    ).toEqual([
      '— → draft: create',
      'draft → issued: create',
      'issued → evaluating: edit',
      'evaluating → awarded: award',
      'draft → cancelled: edit',
      'issued → cancelled: edit',
      'evaluating → cancelled: edit',
    ]);
  });

  it('spec 6: a reason is required exactly where suppliers were sent the RFQ — not of a draft', () => {
    const rows = (keep: (row: (typeof TABLE)[number]) => boolean): string[] =>
      TABLE.filter(keep).map((row) => `${row.from ?? '—'}→${row.to}`);
    const required = rows((row) => row.requiresReason === true);
    expect(required).toEqual(rows((row) => row.to === 'cancelled' && row.from !== 'draft'));
    expect(required).toEqual(['issued→cancelled', 'evaluating→cancelled']);
  });
});

describe('the acts the record offers (P3 plan §4.4)', () => {
  it('are the contract’s, each starting where its guard set and its rows of the table do', () => {
    expect(RFQ_ACTS.map((act) => act.key)).toEqual([...ADMINISTRATION_RFQ_ACTIONS]);
    const from = Object.fromEntries(RFQ_ACTS.map((act) => [act.key, [...act.from]]));
    expect(from).toEqual({
      edit: statusesWhere(RFQ_CONTENT_EDITABLE),
      issue: statusesWhere(RFQ_CONTENT_EDITABLE),
      recordQuotation: statusesWhere(RFQ_TAKES_QUOTATIONS),
      closeBidding: statusesWhere(RFQ_TAKES_QUOTATIONS),
      award: statusesWhere(RFQ_AWARDABLE),
      cancel: statusesWhere(RFQ_CANCELLABLE),
      signedCopy: statusesWhere(RFQ_TAKES_SIGNED_COPY),
    });
    // An edit is no row, and neither is a quotation's recording (P3.4) nor the signed copy (P3.6):
    // the RFQ stays where it is. Every other act starts exactly where its rows do.
    const inState = ['edit', 'recordQuotation', 'signedCopy'];
    for (const row of TABLE) expect(inState, row.action).not.toContain(row.action);
    for (const { key, from: starts } of RFQ_ACTS.filter((act) => !inState.includes(act.key))) {
      expect(
        STATUSES.filter((status) =>
          transitionsFrom(TABLE, status).some((row) => row.action === key),
        ),
        key,
      ).toEqual([...starts]);
    }
  });

  it('ask the key their rows name', () => {
    expect(RFQ_ACT_KEYS).toEqual({
      edit: 'administrationRfq.edit',
      issue: 'administrationRfq.create',
      recordQuotation: 'administrationRfq.edit',
      closeBidding: 'administrationRfq.edit',
      award: 'administrationRfq.award',
      cancel: 'administrationRfq.edit',
      signedCopy: 'administrationRfq.award',
    });
    for (const row of TABLE) {
      const act = RFQ_ACTS.find(({ key }) => key === row.action);
      if (act !== undefined) expect(RFQ_ACT_KEYS[act.key], row.action).toBe(row.permission);
    }
  });

  it('offers each status its acts: an awarded RFQ its signed copy alone, a cancelled one none', () => {
    const offered = Object.fromEntries(
      STATUSES.map((status) => [
        status,
        availableActions(RFQ_ACTS, status, (act) => ({
          permission: RFQ_ACT_KEYS[act],
          enabled: true,
          reason: null,
        })).map((action) => action.key),
      ]),
    );
    expect(offered).toEqual({
      draft: ['edit', 'issue', 'cancel'],
      issued: ['recordQuotation', 'closeBidding', 'cancel'],
      evaluating: ['award', 'cancel'],
      awarded: ['signedCopy'],
      cancelled: [],
    });
  });
});
