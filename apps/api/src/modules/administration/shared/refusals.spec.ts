// Refusals worded once for every document of the module. A rejection's reason, moved with its function
// from the purchase request's rules (P4.1).
import { ErrorCodes } from '@ecms/contracts';
import { describe, expect, it } from 'vitest';
import { AppError } from '../../../shared/errors';
import { refuseIf, rejectionReasonRefusal } from './refusals';

const answer = (refusal: AppError | null) =>
  refusal === null
    ? null
    : {
        code: refusal.code,
        status: refusal.httpStatus,
        details: refusal.details?.map((detail) => `${detail.field ?? ''}:${detail.code}`),
      };

it('throws what a rule answered, and goes on when it answered nothing', () => {
  const refusal = new AppError(ErrorCodes.ADMINISTRATION_REASON_REQUIRED, 422, 'no');
  expect(() => {
    refuseIf(refusal);
  }).toThrow(refusal);
  expect(() => {
    refuseIf(null);
  }).not.toThrow();
});

describe('a rejection’s reason (P2 plan §7.2)', () => {
  it('a rejection without a comment, or with a blank one: 422 REASON_REQUIRED, comment · required', () => {
    for (const comment of [null, '', '   ']) {
      expect(answer(rejectionReasonRefusal({ decision: 'rejected', comment }))).toEqual({
        code: ErrorCodes.ADMINISTRATION_REASON_REQUIRED,
        status: 422,
        details: ['comment:required'],
      });
    }
  });

  it('a rejection with its reason, and an approval with or without a comment, pass', () => {
    expect(rejectionReasonRefusal({ decision: 'rejected', comment: 'خارج الخطة' })).toBeNull();
    expect(rejectionReasonRefusal({ decision: 'approved', comment: null })).toBeNull();
    expect(rejectionReasonRefusal({ decision: 'approved', comment: '' })).toBeNull();
  });
});
