// How the material requests' screens read one (P6 plan §9.4; P6.W1a): when what was issued of it is said,
// and what its store has still to give of a line.
import { describe, expect, it } from 'vitest';
import {
  ADMINISTRATION_MATERIAL_REQUEST_ISSUE_STATUSES,
  ADMINISTRATION_MATERIAL_REQUEST_STATUSES,
} from '@ecms/contracts';
import { materialLine, materialUntouched } from '../material-request-fixtures';
import { issueStatusKey, leftToIssue, showsIssue } from './material-request-view';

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

describe('what is left of a line', () => {
  it('is what was asked, less what was lowered of it and what the store gave', () => {
    expect(leftToIssue(materialLine())).toBe(5);
    expect(leftToIssue(materialUntouched())).toBe(5);
    expect(leftToIssue(materialLine({ qty: 10, cancelledQty: 3, issuedQty: 7 }))).toBe(0);
  });
});
