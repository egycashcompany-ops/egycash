// Refusals every document of the module words the same way (P4 plan §1.4 item 7), moved here from the
// purchase request's and the RFQ's own files before a third document needed them. Shared, so it
// imports no feature.
import { ErrorCodes, type ApprovalDecision } from '@ecms/contracts';
import { AppError } from '../../../shared/errors';

/** Throw what a rule answered, or go on when it answered nothing. */
export const refuseIf = (refusal: AppError | null): void => {
  if (refusal !== null) throw refusal;
};

/**
 * 422 `ADMINISTRATION_REASON_REQUIRED`, `comment` · `required`, or null: a rejection is final
 * (OD-72 B), and its comment is its reason (design §5.1.2 item 5), so a blank one is none. An
 * approval's comment stays optional.
 */
export const rejectionReasonRefusal = (input: {
  decision: ApprovalDecision;
  comment: string | null;
}): AppError | null => {
  if (input.decision !== 'rejected' || (input.comment ?? '').trim() !== '') return null;
  const message = 'a rejection gives its reason';
  return new AppError(ErrorCodes.ADMINISTRATION_REASON_REQUIRED, 422, message, {
    details: [{ field: 'comment', code: 'required', message }],
  });
};
