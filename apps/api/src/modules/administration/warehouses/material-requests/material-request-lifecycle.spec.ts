// The material request's state machine, tested as the pure table it is (P6 plan §7.2): no database, no
// request, no clock. The whole table ships with the draft, so every later slice reads one table, and an edit
// that quietly opens a path (a rejected request taken up again, a closed one cancelled) fails here rather
// than in an audit.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ADMINISTRATION_MATERIAL_REQUEST_ACTIONS,
  ADMINISTRATION_MATERIAL_REQUEST_REMAINDER_DOORS,
  ADMINISTRATION_MATERIAL_REQUEST_STATUSES,
  MR_APPROVAL_PENDING,
  MR_CANCELLABLE,
  MR_CONTENT_EDITABLE,
  MR_ISSUABLE,
  type AdministrationMaterialRequestStatus,
} from '@ecms/contracts';
import { describe, expect, it } from 'vitest';
import {
  findTransition,
  reachableFrom,
  statusesWhere,
  transitionsFrom,
} from '../../shared/lifecycle';
import {
  MATERIAL_REQUEST_ACTS,
  MATERIAL_REQUEST_ACT_KEYS,
  MATERIAL_REQUEST_REMAINDER_KEYS,
  MATERIAL_REQUEST_TRANSITIONS as TABLE,
} from './material-request-lifecycle';

const HERE = dirname(fileURLToPath(import.meta.url));
const STATUSES = ADMINISTRATION_MATERIAL_REQUEST_STATUSES;
const TERMINAL: AdministrationMaterialRequestStatus[] = ['rejected', 'cancelled', 'closed'];
const spelled = (row: { from: string | null; to: string }) => `${row.from ?? '—'} → ${row.to}`;

/** The keys the manifest declares for the request: the feature may not import the manifest. */
const declaredKeys = (): string[] => {
  const manifest = readFileSync(join(HERE, '../../administration.module.ts'), 'utf8');
  const call =
    /declarePermissions\(\s*'administration',\s*'administrationMaterialRequest',[\s\S]*?\n\);/.exec(
      manifest,
    )?.[0];
  expect(call, 'the manifest declares the request’s keys').toBeDefined();
  const actions = /\[([^\]]*)\]/.exec(call ?? '')?.[1] ?? '';
  const specials = [...(call ?? '').matchAll(/action:\s*'([a-zA-Z]+)'/g)].map((m) => m[1] ?? '');
  return [...[...actions.matchAll(/'([a-zA-Z]+)'/g)].map((m) => m[1] ?? ''), ...specials].map(
    (action) => `administrationMaterialRequest.${action}`,
  );
};

describe('the table (P6 plan §7.2)', () => {
  it('holds the plan’s nine rows, in its order', () => {
    expect(TABLE.map((row) => `${spelled(row)} · ${row.action}`)).toEqual([
      '— → draft · create',
      'draft → pendingApproval · submit',
      'pendingApproval → approved · decide',
      'pendingApproval → rejected · decide',
      'pendingApproval → draft · return',
      'draft → cancelled · cancel',
      'pendingApproval → cancelled · cancel',
      'approved → cancelled · cancel',
      'approved → closed · close',
    ]);
  });

  it('is withdrawn by its requester before a decision alone, and decided or returned by the override too', () => {
    const rowsWhere = (test: (row: (typeof TABLE)[number]) => boolean) =>
      TABLE.filter(test).map(spelled);
    expect(rowsWhere((row) => row.ownWithdrawal === true)).toEqual([
      'draft → cancelled',
      'pendingApproval → cancelled',
    ]);
    expect(rowsWhere((row) => row.substitute === 'approval.override')).toEqual([
      'pendingApproval → approved',
      'pendingApproval → rejected',
      'pendingApproval → draft',
    ]);
  });

  it('says why whenever it takes something from its requester: a refusal, a return, a cancel beyond draft', () => {
    expect(TABLE.filter((row) => row.requiresReason === true).map(spelled)).toEqual([
      'pendingApproval → rejected',
      'pendingApproval → draft',
      'pendingApproval → cancelled',
      'approved → cancelled',
    ]);
  });

  it('reaches every status from the start, and an end from every status that is not one', () => {
    expect([...reachableFrom(TABLE, 'draft')].sort()).toEqual([...STATUSES].sort());
    expect(STATUSES.filter((status) => transitionsFrom(TABLE, status).length === 0)).toEqual(
      TERMINAL,
    );
    for (const status of STATUSES.filter((one) => !TERMINAL.includes(one))) {
      const reached = reachableFrom(TABLE, status);
      expect(
        TERMINAL.some((end) => reached.has(end)),
        status,
      ).toBe(true);
    }
  });

  it('agrees with the guard sets: what may be submitted, what awaits a decision, what a cancel may end', () => {
    const startsOf = (action: string) => [
      ...new Set(TABLE.filter((row) => row.action === action).map((row) => row.from)),
    ];
    expect(startsOf('submit')).toEqual(statusesWhere(MR_CONTENT_EDITABLE));
    expect(startsOf('decide')).toEqual(statusesWhere(MR_APPROVAL_PENDING));
    expect(startsOf('return')).toEqual(statusesWhere(MR_APPROVAL_PENDING));
    expect(startsOf('cancel')).toEqual(statusesWhere(MR_CANCELLABLE));
  });

  it('every row but the system’s names a key of this module, and the manifest declares it', () => {
    const declared = new Set(declaredKeys());
    expect([...declared].sort()).toEqual([
      'administrationMaterialRequest.approve',
      'administrationMaterialRequest.cancel',
      'administrationMaterialRequest.create',
      'administrationMaterialRequest.edit',
      'administrationMaterialRequest.view',
    ]);
    const undeclared = TABLE.filter((row) => !declared.has(row.permission ?? '')).map(
      (row) => `${row.action}: ${row.permission ?? 'the system’s'}`,
    );
    expect(undeclared).toEqual(['close: the system’s']);
  });

  it('the close, which nobody asks for, stamps its instant alone', () => {
    const close = findTransition(TABLE, 'approved', 'closed');
    expect(close).toMatchObject({ system: true, stamps: 'closed', permission: null });
    const model = readFileSync(join(HERE, 'material-request.model.ts'), 'utf8');
    expect(model).toContain('    closedAt: { type: Date, default: null },');
    expect(model).not.toMatch(/closedBy/);
  });
});

describe('the acts the record offers (P6 plan §4.4)', () => {
  it('are the contract’s, each from where its rows start, a draft’s edit, the cancel of what is left and the issue of it beside them, under its route’s key', () => {
    expect(MATERIAL_REQUEST_ACTS.map((act) => act.key)).toEqual([
      ...ADMINISTRATION_MATERIAL_REQUEST_ACTIONS,
    ]);
    const startsOf = (test: (row: (typeof TABLE)[number]) => boolean) => [
      ...new Set(TABLE.filter(test).map((row) => row.from)),
    ];
    for (const { key, from } of MATERIAL_REQUEST_ACTS) {
      if (key === 'edit') expect(from).toEqual(statusesWhere(MR_CONTENT_EDITABLE));
      // The one begins a document of its own, and moves nothing of the request; the other leaves it approved
      // while something is left, and closes it by the system's row once nothing is.
      else if (key === 'issue' || key === 'cancelRemainder') {
        expect(from, key).toEqual(statusesWhere(MR_ISSUABLE));
      } else if (key === 'withdraw') {
        expect(from).toEqual(startsOf((row) => row.ownWithdrawal === true));
      } else expect(from, key).toEqual(startsOf((row) => row.action === key));
    }
    expect(MATERIAL_REQUEST_ACT_KEYS).toEqual({
      edit: 'administrationMaterialRequest.edit',
      submit: 'administrationMaterialRequest.create',
      decide: 'administrationMaterialRequest.approve',
      return: 'administrationMaterialRequest.approve',
      cancel: 'administrationMaterialRequest.cancel',
      withdraw: 'administrationMaterialRequest.view',
      // The stock issue's own key, which its form asks.
      issue: 'administrationStockIssue.create',
    });
    // What is left of it is ended under two keys, its department's asked first (§7.5).
    expect(Object.entries(MATERIAL_REQUEST_REMAINDER_KEYS)).toEqual([
      ['department', 'administrationMaterialRequest.cancel'],
      ['keeper', 'administrationStockIssue.create'],
    ]);
    expect(Object.keys(MATERIAL_REQUEST_REMAINDER_KEYS)).toEqual([
      ...ADMINISTRATION_MATERIAL_REQUEST_REMAINDER_DOORS,
    ]);
  });
});
