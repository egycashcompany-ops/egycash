// The pages keep their filters in the address bar, as every filtered screen does: a link carries
// them, Back works, and `useRememberedFilters` can put them back.
import { EXECUTIVE_PERIODS, type ExecutivePeriod } from '@ecms/contracts';

/** `sp` with `next` applied; `''` takes a param out, and any change goes back to the first page. */
export const patched = (sp: URLSearchParams, next: Record<string, string>): URLSearchParams => {
  const params = new URLSearchParams(sp);
  params.delete('page');
  for (const [key, value] of Object.entries(next)) {
    if (value === '') params.delete(key);
    else params.set(key, value);
  }
  return params;
};

/** The period in the address bar — «اليوم» for none, or for one there is no such thing as. */
export const readPeriod = (raw: string | null): ExecutivePeriod =>
  EXECUTIVE_PERIODS.find((period) => period === raw) ?? 'day';

export const readPage = (raw: string | null): number => Math.max(1, Number(raw ?? '1') || 1);
