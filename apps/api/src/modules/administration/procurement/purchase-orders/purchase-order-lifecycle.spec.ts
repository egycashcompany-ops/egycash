// The purchase order's state machine, tested as the pure table it is (design §5.16 specs 1 to 6; P4
// plan §7.2, §12.1) — no database, no request, no clock. The whole table ships in P4.4, so every
// later slice reads one table, and an edit that quietly opens a path (a rejected order reopened, an
// issued one edited) fails here rather than in an audit.
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ADMINISTRATION_PURCHASE_ORDER_ACTIONS,
  ADMINISTRATION_PURCHASE_ORDER_STATUSES as STATUSES,
  PO_APPROVAL_PENDING,
  PO_CANCELLABLE,
  PO_CONTENT_EDITABLE,
  PO_COUNTS_AS_ORDERED,
  PO_HOLDS_WAREHOUSE,
  PO_ISSUABLE,
  PO_PRINTS_RECORD,
  PO_RECEIVABLE,
  PO_SIGNED_COPY_WITHDRAWABLE,
  PO_TAKES_SIGNED_COPY,
  type AdministrationPurchaseOrderStatus,
} from '@ecms/contracts';
import { describe, expect, it } from 'vitest';
import {
  availableActions,
  reachableFrom,
  statusesWhere,
  transitionsFrom,
} from '../../shared/lifecycle';
import {
  PURCHASE_ORDER_ACTS,
  PURCHASE_ORDER_ACT_KEYS,
  PURCHASE_ORDER_TRANSITIONS as TABLE,
} from './purchase-order-lifecycle';

const HERE = dirname(fileURLToPath(import.meta.url));
/** Closed is an end of its own: the one row out of it is the system's, for a receipt keyed wrong. */
const TERMINAL: AdministrationPurchaseOrderStatus[] = ['rejected', 'cancelled'];

/** The actions the manifest declares for the order, read from its source, as the RFQ's spec does. */
const declaredKeys = (): string[] => {
  const manifest = readFileSync(join(HERE, '../../administration.module.ts'), 'utf8');
  const call =
    /declarePermissions\(\s*'administration',\s*'administrationPurchaseOrder',[\s\S]*?\n\);/.exec(
      manifest,
    )?.[0] ?? '';
  return [...call.matchAll(/action:\s*'([a-zA-Z]+)'/g)].map(
    (m) => `administrationPurchaseOrder.${m[1] ?? ''}`,
  );
};
const moves = (keep: (row: (typeof TABLE)[number]) => boolean): string[] =>
  TABLE.filter(keep).map((row) => `${row.from ?? '—'}→${row.to}`);

describe('the table (design §5.6)', () => {
  it('holds design §5.6’s thirteen rows, in its order', () => {
    expect(TABLE.map((row) => `${row.from ?? '—'} → ${row.to} · ${row.action}`)).toEqual([
      '— → draft · create',
      'draft → pendingApproval · submit',
      'pendingApproval → approved · decide',
      'pendingApproval → rejected · decide',
      'pendingApproval → draft · return',
      'approved → issued · issue',
      'issued → closed · receive',
      'issued → closed · shortClose',
      'draft → cancelled · cancel',
      'pendingApproval → cancelled · cancel',
      'approved → cancelled · cancel',
      'issued → cancelled · cancel',
      'closed → issued · reopen',
    ]);
  });

  it('spec 1: every contract status is in the table and reachable from the start, and every live one can still end', () => {
    expect(TABLE.find((row) => row.from === null)?.to).toBe('draft');
    expect([...reachableFrom(TABLE, 'draft')].sort()).toEqual([...STATUSES].sort());
    for (const status of STATUSES.filter((s) => !TERMINAL.includes(s))) {
      const reached = reachableFrom(TABLE, status);
      expect(
        ['closed' as const, ...TERMINAL].some((end) => reached.has(end)),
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

  it('spec 3: a rejected and a cancelled order never move again, and a closed one by the system alone', () => {
    expect(STATUSES.filter((status) => transitionsFrom(TABLE, status).length === 0)).toEqual(
      TERMINAL,
    );
    expect(transitionsFrom(TABLE, 'closed')).toEqual([
      expect.objectContaining({ action: 'reopen', system: true }),
    ]);
  });

  it('spec 4: only a decision and the two closes reach two ends, or one end twice', () => {
    for (const status of STATUSES) {
      const actions = transitionsFrom(TABLE, status).map((row) => row.action);
      const twice = actions.filter((action, i) => actions.indexOf(action) < i);
      expect(twice, status).toEqual(status === 'pendingApproval' ? ['decide'] : []);
    }
    const seen = TABLE.map((row) => `${row.from ?? '—'}→${row.to}`);
    expect(seen.filter((move, i) => seen.indexOf(move) < i)).toEqual(['issued→closed']);
  });

  it('spec 5: every row names one key, and the manifest declares it', () => {
    const declared = declaredKeys();
    expect(declared, 'the scan read the manifest').toEqual([
      'administrationPurchaseOrder.view',
      'administrationPurchaseOrder.create',
      'administrationPurchaseOrder.edit',
      'administrationPurchaseOrder.approve',
      'administrationPurchaseOrder.print',
      'administrationPurchaseOrder.issue',
      'administrationPurchaseOrder.close',
      'administrationPurchaseOrder.export',
    ]);
    expect(
      TABLE.map(
        (row) => `${row.from ?? '—'} → ${row.to}: ${row.permission?.split('.')[1] ?? 'system'}`,
      ),
    ).toEqual([
      '— → draft: create',
      'draft → pendingApproval: create',
      'pendingApproval → approved: approve',
      'pendingApproval → rejected: approve',
      'pendingApproval → draft: approve',
      'approved → issued: issue',
      'issued → closed: system',
      'issued → closed: close',
      'draft → cancelled: close',
      'pendingApproval → cancelled: close',
      'approved → cancelled: close',
      'issued → cancelled: close',
      'closed → issued: system',
    ]);
    for (const { action, permission } of TABLE) {
      if (permission !== null) expect(declared, action).toContain(permission);
    }
    for (const row of TABLE) expect(row.system ?? false, row.action).toBe(row.permission === null);
  });

  it('spec 5: the approval settles its two decisions alone, and the platform’s override stands in for its key', () => {
    expect(moves((row) => row.settledByApproval === true)).toEqual([
      'pendingApproval→approved',
      'pendingApproval→rejected',
    ]);
    expect(moves((row) => row.substitute === 'approval.override')).toEqual([
      'pendingApproval→approved',
      'pendingApproval→rejected',
      'pendingApproval→draft',
    ]);
  });

  it('spec 6: a reason is required of a rejection, a return, a short-close and every cancel after the draft', () => {
    expect(moves((row) => row.requiresReason === true)).toEqual([
      'pendingApproval→rejected',
      'pendingApproval→draft',
      'issued→closed',
      'pendingApproval→cancelled',
      'approved→cancelled',
      'issued→cancelled',
    ]);
  });

  it('stamps who and when of each act; the two rows of a goods receipt are asked by nobody, and the reopening clears', () => {
    expect(TABLE.map((row) => `${row.action} → ${row.to}: ${row.stamps ?? 'none'}`)).toEqual([
      'create → draft: none',
      'submit → pendingApproval: submitted',
      'decide → approved: approved',
      'decide → rejected: rejected',
      'return → draft: returned',
      'issue → issued: issued',
      'receive → closed: closed',
      'shortClose → closed: closed',
      'cancel → cancelled: cancelled',
      'cancel → cancelled: cancelled',
      'cancel → cancelled: cancelled',
      'cancel → cancelled: cancelled',
      'reopen → issued: none',
    ]);
  });

  it('spec 8: the guard sets agree with the table: what holds a quantity left the draft and did not end empty', () => {
    // An order holds from its submission until it gives back: by a rejection, a return or a cancel.
    for (const { action, from, to } of TABLE) {
      if (from === null) continue;
      const [held, holds] = [PO_COUNTS_AS_ORDERED[from], PO_COUNTS_AS_ORDERED[to]];
      const claims = action === 'submit';
      const givesBack = ['rejected', 'draft', 'cancelled'].includes(to) && from !== 'draft';
      expect([held, holds], `${from}→${to}`).toEqual(
        claims ? [false, true] : givesBack ? [true, false] : [from !== 'draft', from !== 'draft'],
      );
    }
    // Goods may still come of every order that has not ended.
    expect(statusesWhere(PO_HOLDS_WAREHOUSE)).toEqual(
      STATUSES.filter((status) => status !== 'closed' && !TERMINAL.includes(status)),
    );
  });
});

// Read over the whole feature, so a third writer of a received quantity or of a close fails here.
describe('what goods receipts do to an order (P5 plan §7.4)', () => {
  const FEATURE = readdirSync(HERE).filter((file) => /(?<!\.spec)\.ts$/.test(file));
  const [RECEIVING, SERVICE] = ['purchase-order-receiving.ts', 'purchase-order.service.ts'];
  const of = (file: string): string => readFileSync(join(HERE, file), 'utf8');
  /** What `pattern` finds in each file of the feature, after the file's name. */
  const found = (pattern: RegExp): string[] =>
    FEATURE.flatMap((file) =>
      [...of(file).matchAll(pattern)].map(([text]) => `${file}: ${text.trim()}`),
    ).sort();

  it('row 8, the short-close, is the record’s `close`, with one route; rows 7 and 13 are no act and no route', () => {
    expect([6, 7, 12].map((row) => TABLE[row]?.action)).toEqual([
      'receive',
      'shortClose',
      'reopen',
    ]);
    const keys: string[] = PURCHASE_ORDER_ACTS.map(({ key }) => key);
    expect(keys).toContain('close');
    for (const system of ['receive', 'shortClose', 'reopen']) expect(keys).not.toContain(system);
    const paths = [...of('purchase-order.routes.ts').matchAll(/^ {4}'(\/[^']*)',$/gm)].map(
      ([, path = '']) => path,
    );
    expect(paths.length, 'the scan read the routes').toBeGreaterThan(10);
    expect(paths.filter((path) => /receiv|receipt|close|reopen/i.test(path))).toEqual([
      '/:id/close',
    ]);
  });

  it('an order closes short in the service and by its last receipt inside a posting, which alone issues it again', () => {
    expect(FEATURE, 'the scan read the feature').toContain(SERVICE);
    expect(found(/\bstatus: '(?:closed|issued)'/g)).toEqual([
      `${RECEIVING}: status: 'closed'`,
      `${RECEIVING}: status: 'issued'`,
      `${SERVICE}: status: 'closed'`,
      `${SERVICE}: status: 'issued'`,
    ]);
  });

  it('what arrived of a line has one writer, beside a new line’s nought', () => {
    expect(found(/\brepository\.(?:moveReceived|storeReceipt)\(/g)).toEqual([
      `${RECEIVING}: repository.moveReceived(`,
      `${RECEIVING}: repository.moveReceived(`,
      `${RECEIVING}: repository.storeReceipt(`,
      `${RECEIVING}: repository.storeReceipt(`,
    ]);
    // Every value given to the field, its types and its schema apart.
    expect(found(/receivedQty['"\]]*: (?!number;|\{ type)[^,;}\n]*/g)).toEqual([
      `${RECEIVING}: receivedQty: -1`,
      `${RECEIVING}: receivedQty: -1`,
      `${SERVICE}: receivedQty: 0`,
    ]);
  });
});

describe('the acts the record offers (P4 plan §4.4)', () => {
  it('are the contract’s, each from the statuses its write starts from', () => {
    expect(PURCHASE_ORDER_ACTS.map((act) => act.key)).toEqual([
      ...ADMINISTRATION_PURCHASE_ORDER_ACTIONS,
    ]);
    const from = Object.fromEntries(PURCHASE_ORDER_ACTS.map((act) => [act.key, [...act.from]]));
    expect(from).toEqual({
      edit: statusesWhere(PO_CONTENT_EDITABLE),
      submit: statusesWhere(PO_CONTENT_EDITABLE),
      decide: statusesWhere(PO_APPROVAL_PENDING),
      return: statusesWhere(PO_APPROVAL_PENDING),
      print: ['draft', 'pendingApproval', ...statusesWhere(PO_PRINTS_RECORD)],
      issue: statusesWhere(PO_ISSUABLE),
      signedCopy: statusesWhere(PO_TAKES_SIGNED_COPY),
      cancel: statusesWhere(PO_CANCELLABLE),
      close: statusesWhere(PO_RECEIVABLE),
      cancelRemainder: ['approved', 'issued'],
    });
    // An edit, a print, a signed copy and the cancel of a remainder move no status; each other act
    // starts where its rows do.
    for (const [act, action] of [
      ['submit', 'submit'],
      ['decide', 'decide'],
      ['return', 'return'],
      ['issue', 'issue'],
      ['cancel', 'cancel'],
      ['close', 'shortClose'],
    ] as const) {
      const rows = TABLE.filter((row) => row.action === action).map((row) => row.from);
      expect([...new Set(rows)], act).toEqual(from[act]);
    }
  });

  it('a copy is withdrawn from fewer statuses than it is filed in: never once the order closed (OD-59 (iii))', () => {
    expect(statusesWhere(PO_TAKES_SIGNED_COPY)).toEqual(['issued', 'closed']);
    expect(statusesWhere(PO_SIGNED_COPY_WITHDRAWABLE)).toEqual(['issued']);
  });

  it('run under the keys the plan gives them: the buyer edits, submits, prints and issues, and only who closes cancels or ends it (OD-28 A)', () => {
    expect(PURCHASE_ORDER_ACT_KEYS).toEqual({
      edit: 'administrationPurchaseOrder.edit',
      submit: 'administrationPurchaseOrder.create',
      decide: 'administrationPurchaseOrder.approve',
      return: 'administrationPurchaseOrder.approve',
      print: 'administrationPurchaseOrder.print',
      issue: 'administrationPurchaseOrder.issue',
      signedCopy: 'administrationPurchaseOrder.issue',
      cancel: 'administrationPurchaseOrder.close',
      close: 'administrationPurchaseOrder.close',
      cancelRemainder: 'administrationPurchaseOrder.close',
    });
    const declared = declaredKeys();
    for (const key of Object.values(PURCHASE_ORDER_ACT_KEYS)) expect(declared).toContain(key);
    const all = () => ({ permission: 'x', enabled: true, reason: null });
    const listed = (status: AdministrationPurchaseOrderStatus) =>
      availableActions(PURCHASE_ORDER_ACTS, status, all).map(({ key }) => key);
    expect(Object.fromEntries(STATUSES.map((status) => [status, listed(status)]))).toEqual({
      draft: ['edit', 'submit', 'print', 'cancel'],
      pendingApproval: ['decide', 'return', 'print', 'cancel'],
      approved: ['print', 'issue', 'cancel', 'cancelRemainder'],
      // The record offers one of the cancel and the close, by what was received (`purchaseOrderActions`).
      issued: ['print', 'signedCopy', 'cancel', 'close', 'cancelRemainder'],
      closed: ['print', 'signedCopy'],
      rejected: [],
      cancelled: ['print'],
    });
  });
});
