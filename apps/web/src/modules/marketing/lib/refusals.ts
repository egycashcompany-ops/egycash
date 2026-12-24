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
