// The module's refusals beside the box they are about, and how a form reads the two that mean the
// record moved. The dialog's alert box says the refusal itself (`shared/lib/errors.ts`).
import { ErrorCodes, type ApiErrorDetail } from '@ecms/contracts';
import { ApiError } from '../../../shared/lib/api-client';

const detailsOf = (error: unknown, code: string): readonly ApiErrorDetail[] =>
  error instanceof ApiError && error.code === code ? (error.details ?? []) : [];

/** Another row holds the name: said beside the Arabic one, which is the one compared. */
export const nameTaken = (error: unknown): boolean =>
  detailsOf(error, ErrorCodes.MARKETING_DUPLICATE).some((detail) => detail.field === 'name');

/** Someone saved the record since it was opened. */
export const isStale = (error: unknown): boolean =>
  error instanceof ApiError && error.code === ErrorCodes.STALE_DOCUMENT;

/** The record is not as the page shows it: saved since, or in a state that takes no such write. */
export const hasMoved = (error: unknown): boolean =>
  isStale(error) ||
  (error instanceof ApiError && error.code === ErrorCodes.MARKETING_INVALID_TRANSITION);

/** The boxes whose choice was retired since it was made. */
export const retiredChoices = (error: unknown): readonly string[] =>
  detailsOf(error, ErrorCodes.MARKETING_RETIRED_REFERENCE).flatMap((detail) =>
    detail.field === undefined ? [] : [detail.field],
  );

/** The box a refused day is about, and what is wrong with it. */
export const dayRefusal = (error: unknown): { field: string; problem: string } | null => {
  const [detail] = detailsOf(error, ErrorCodes.MARKETING_DATES_INVALID);
  return detail?.field === undefined || detail.code === undefined
    ? null
    : { field: detail.field, problem: detail.code };
};

/**
 * The words of a contract's or an annex's refusal that its details make plainer than its code's own
 * sentence (`shared/lib/errors.ts`): which step has nobody, why this reader may not decide, which
 * contract holds the days. Null where the sentence says it all. `onPriceTable`: said on the page of the
 * prices themselves, which has nothing to open.
 */
export const agreementRefusal = (
  error: unknown,
  onPriceTable = false,
): { key: string; params?: Record<string, string> } | null => {
  const why = (code: string): string | undefined => detailsOf(error, code)[0]?.code;
  const chain = why(ErrorCodes.MARKETING_APPROVAL_CHAIN_MISSING);
  if (chain !== undefined) return { key: `marketing.agreements.refusals.chain.${chain}` };
  const decision = why(ErrorCodes.MARKETING_APPROVAL_REFUSED);
  if (decision !== undefined) return { key: `marketing.agreements.refusals.decision.${decision}` };
  const registration = why(ErrorCodes.MARKETING_REGISTRATION_CLOSED);
  if (registration !== undefined) {
    return { key: `marketing.agreements.refusals.registration.${registration}` };
  }
  const contract = detailsOf(error, ErrorCodes.MARKETING_PERIOD_TAKEN)[0]?.message;
  if (contract !== undefined) {
    return { key: 'marketing.agreements.refusals.periodTaken', params: { contract } };
  }
  return detailsOf(error, ErrorCodes.MARKETING_PRICE_TABLE_INVALID).length > 0
    ? { key: `marketing.agreements.refusals.pricesIncomplete${onPriceTable ? 'Here' : ''}` }
    : null;
};

/** Why the choice of a branch's area was dropped after a refused save. */
export type AreaRefusal = 'moved' | 'gone' | 'retired';

/** What a refused save of areas names: the branches, or the area retired since it was chosen. */
export const areaRefusal = (
  error: unknown,
): { why: AreaRefusal; ids: readonly string[] } | null => {
  const idsOf = (code: string): string[] =>
    detailsOf(error, code).flatMap((detail) =>
      detail.message === undefined ? [] : [detail.message],
    );
  const moved = idsOf(ErrorCodes.STALE_DOCUMENT);
  if (moved.length > 0) return { why: 'moved', ids: moved };
  const gone = idsOf(ErrorCodes.MARKETING_SOURCE_ROW_UNKNOWN);
  if (gone.length > 0) return { why: 'gone', ids: gone };
  const retired = idsOf(ErrorCodes.MARKETING_RETIRED_REFERENCE);
  return retired.length > 0 ? { why: 'retired', ids: retired } : null;
};
