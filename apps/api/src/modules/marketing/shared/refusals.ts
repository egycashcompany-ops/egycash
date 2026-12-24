// The module's refusals (docs/12-planning/marketing-module-design.md §12.1), each written once: the
// code a screen words, and the details that say which row it is about.
import {
  ErrorCodes,
  type ClientSourceKey,
  type MarketingAgreementStatus,
  type MarketingChainProblem,
  type MarketingDateProblem,
  type MarketingDecisionRefusal,
  type MarketingDuplicateField,
  type MarketingPriceProblem,
} from '@ecms/contracts';
import { AppError } from '../../../shared/errors';

/** 409: a live row of the list, retired or not, already has this name. */
export const duplicateRefusal = (field: MarketingDuplicateField): AppError => {
  const message = `another live record already has this ${field}`;
  return new AppError(ErrorCodes.MARKETING_DUPLICATE, 409, message, {
    details: [{ field, code: 'duplicate', message }],
  });
};

/** Where a row of a list is chosen. */
export type ReferenceField =
  'areaId' | 'insideAreaId' | 'kindId' | 'clientId' | 'serviceId' | 'currencyId';

/** 422: a retired row chosen anew, one detail each, `message` its id so a screen marks the very one. */
export const retiredReferenceRefusal = (field: ReferenceField, ids: readonly string[]): AppError =>
  new AppError(ErrorCodes.MARKETING_RETIRED_REFERENCE, 422, 'a retired row cannot be chosen anew', {
    details: ids.map((id) => ({ field, code: 'inactive', message: id })),
  });

/** 409: the row is another client's, named by its code. */
export const linkTakenRefusal = (clientCode: string): AppError =>
  new AppError(ErrorCodes.MARKETING_LINK_TAKEN, 409, 'this row already belongs to a client', {
    details: [{ field: 'link', code: 'taken', message: clientCode }],
  });

/** 422: a record's papers or links are as many as it takes. */
export const limitRefusal = (field: 'papers' | 'links', max: number): AppError => {
  const message = `at most ${String(max)} ${field}`;
  return new AppError(ErrorCodes.MARKETING_LIMIT_REACHED, 422, message, {
    details: [{ field, code: 'full', message }],
  });
};

/** 422: the module that keeps the rows answered, and has none of these. */
export const unknownSourceRowRefusal = (
  field: 'sourceId' | 'branchId' | 'currencyId',
  ids: readonly string[],
): AppError =>
  new AppError(ErrorCodes.MARKETING_SOURCE_ROW_UNKNOWN, 422, 'the list has no such row', {
    details: ids.map((id) => ({ field, code: 'unknown', message: id })),
  });

/** 409: these branches have another area than the person saw. Named, so the page drops only their choices. */
export const movedAreasRefusal = (branchIds: readonly string[]): AppError =>
  new AppError(ErrorCodes.STALE_DOCUMENT, 409, 'a branch has another area by now', {
    details: branchIds.map((id) => ({ field: 'branchId', code: 'moved', message: id })),
  });

/** 503: the module that keeps the rows did not answer, so nothing is known about them. */
export const sourceUnavailableRefusal = (source: ClientSourceKey | 'currencies'): AppError =>
  new AppError(ErrorCodes.MARKETING_SOURCE_UNAVAILABLE, 503, 'the list did not answer', {
    details: [{ field: 'source', code: source, message: 'the list did not answer' }],
  });

// ── Contracts, annexes and price tables (§12.2) ─────────────────────────────

/** 422: the act does not start from the state the document is in. */
export const transitionRefusal = (status: MarketingAgreementStatus): AppError => {
  const message = `not possible while the document is ${status}`;
  return new AppError(ErrorCodes.MARKETING_INVALID_TRANSITION, 422, message, {
    details: [{ field: 'status', code: status, message }],
  });
};

export const datesRefusal = ({ field, problem }: MarketingDateProblem): AppError => {
  const message = `${field}: ${problem}`;
  return new AppError(ErrorCodes.MARKETING_DATES_INVALID, 422, message, {
    details: [{ field, code: problem, message }],
  });
};

/** One detail a problem: the rows and the units it names, by their keys; a service by its id. */
export const priceTableRefusal = (problems: readonly MarketingPriceProblem[]): AppError =>
  new AppError(ErrorCodes.MARKETING_PRICE_TABLE_INVALID, 422, 'the price table has problems', {
    details: problems.map((found) => ({
      field: [found.rowKey, found.unitKey, found.otherRowKey, found.otherUnitKey]
        .filter((key) => key !== null)
        .join(','),
      code: found.problem,
      message: found.serviceId ?? found.problem,
    })),
  });

export const tableOutdatedRefusal = (): AppError =>
  new AppError(
    ErrorCodes.MARKETING_PRICE_TABLE_OUTDATED,
    409,
    'the prices were copied from a table that is no longer the latest on this date',
  );

/** 409: another contract of the client covers one of the services on a day this one covers. */
export const periodTakenRefusal = (contractCode: string): AppError =>
  new AppError(ErrorCodes.MARKETING_PERIOD_TAKEN, 409, 'another contract covers these days', {
    details: [{ field: 'contract', code: 'taken', message: contractCode }],
  });

/** 422: `step` counts from 0; null when it is the whole chain that is missing. */
export const chainMissingRefusal = (step: number | null, code: MarketingChainProblem): AppError => {
  const message = 'there is nobody to put the document to';
  return new AppError(ErrorCodes.MARKETING_APPROVAL_CHAIN_MISSING, 422, message, {
    details: [{ field: step === null ? 'chain' : String(step), code, message }],
  });
};

export const decisionRefusal = (code: MarketingDecisionRefusal): AppError => {
  const message = 'this reader may not decide the document now';
  return new AppError(ErrorCodes.MARKETING_APPROVAL_REFUSED, 422, message, {
    details: [{ field: 'decision', code, message }],
  });
};

export const registrationClosedRefusal = (
  code: 'closed' | 'afterLastDay' | 'contractNotRegistered',
): AppError => {
  const message = 'this document may not be registered without approval';
  return new AppError(ErrorCodes.MARKETING_REGISTRATION_CLOSED, 422, message, {
    details: [{ field: 'signedOn', code, message }],
  });
};
