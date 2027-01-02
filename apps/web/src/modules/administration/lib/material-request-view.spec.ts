// How the material requests' screens read one (P6 plan §9.4; P6.W1a, P6.W1b, P6.W3a): when what was issued of
// it is said, which await issue, what its store has still to give of a line, which acts its record draws, and
// why one of them is gone.
import { describe, expect, it } from 'vitest';
import {
  ADMINISTRATION_MATERIAL_REQUEST_ACTIONS,
  ADMINISTRATION_MATERIAL_REQUEST_ISSUE_STATUSES,
  ADMINISTRATION_MATERIAL_REQUEST_STATUSES,
} from '@ecms/contracts';
import { materialLine, materialUntouched } from '../material-request-fixtures';
import {
  AWAITING_ISSUE,
  MATERIAL_RECORD_ACTS,
  awaitingIssuePath,
  issueStatusKey,
  leftToIssue,
  materialCancelGoneKey,
  showsIssue,
} from './material-request-view';

describe('what was issued of a request', () => {
  it('is said of one approved or closed, and of no other', () => {
    expect(
      ADMINISTRATION_MATERIAL_REQUEST_STATUSES.filter((status) => showsIssue({ status })),
    ).toEqual(['approved', 'closed']);
  });

  it('is said by a word of its own for each state', () => {
    const keys = ADMINISTRATION_MATERIAL_REQUEST_ISSUE_STATUSES.map(issueStatusKey);
    expect(keys[0]).toBe('administration.materialRequests.issueStatus.notIssued');
    expect(new Set(keys).size).toBe(3);
  });
});

describe('the requests awaiting issue', () => {
  it('are the approved ones with any of it left to issue, by the register’s own address', () => {
    expect(AWAITING_ISSUE.status).toBe('approved');
    expect(AWAITING_ISSUE.issueStatus.split(',')).toEqual(
      ADMINISTRATION_MATERIAL_REQUEST_ISSUE_STATUSES.filter((status) => status !== 'fullyIssued'),
    );
    const { searchParams, pathname } = new URL(awaitingIssuePath('w-1'), 'http://x');
    expect(pathname).toBe('/administration/material-requests');
    expect([...searchParams]).toEqual([
      ['status', AWAITING_ISSUE.status],
      ['issue', AWAITING_ISSUE.issueStatus],
      ['warehouse', 'w-1'],
    ]);
    expect(awaitingIssuePath()).not.toContain('warehouse');
  });
});

describe('what is left of a line', () => {
  it('is what was asked, less what was lowered of it and what the store gave', () => {
    expect(leftToIssue(materialLine())).toBe(5);
    expect(leftToIssue(materialUntouched())).toBe(5);
    expect(leftToIssue(materialLine({ qty: 10, cancelledQty: 3, issuedQty: 7 }))).toBe(0);
  });
});

describe('its acts', () => {
  it('are the contracts’, in their order, the edit first (P6.W2), all but the issue until P6.W3b and the cancel of what is left until P6.W5a', () => {
    expect(MATERIAL_RECORD_ACTS).toEqual(
      ADMINISTRATION_MATERIAL_REQUEST_ACTIONS.filter(
        (act) => act !== 'issue' && act !== 'cancelRemainder',
      ),
    );
    expect(MATERIAL_RECORD_ACTS[0]).toBe('edit');
  });

  it('say of a cancel that is gone that something was issued, where that is why, else that it moved', () => {
    const ISSUED = 'administration.materialRequests.refusals.issued';
    const MOVED = 'administration.purchaseRequests.refusals.moved';
    const given = { status: 'approved' as const, lines: [materialUntouched(), materialLine()] };
    expect(materialCancelGoneKey(given, 'cancel')).toBe(ISSUED);
    // The issue that gave out all that was left closed it.
    expect(materialCancelGoneKey({ ...given, status: 'closed' }, 'cancel')).toBe(ISSUED);
    expect(materialCancelGoneKey({ ...given, lines: [materialUntouched()] }, 'cancel')).toBe(MOVED);
    expect(materialCancelGoneKey({ ...given, status: 'cancelled' }, 'cancel')).toBe(MOVED);
    expect(materialCancelGoneKey(given, 'withdraw')).toBe(MOVED);
  });
});
