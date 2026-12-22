// Where the drivers' board stops asking for more.
//
// The board has no «السابق / التالي» — the owner asked for it gone — so the only way to reach the
// four-hundredth fine is to keep loading. That makes ONE decision load-bearing: after a page
// arrives, is there another? Get it wrong in one direction and the board hides rows behind a
// button that never appears; wrong in the other and it offers «تحميل المزيد» forever, each press
// fetching a page the server has already said is empty.
//
// It is answered from the server's own `totalPages` rather than inferred from «did this page come
// back full?». The timeline on the users screen infers it, because its endpoint returns no total
// at all; the violations list returns a real `PageMeta`, so the exact answer is already on hand and
// inferring would be guessing with the truth in the room. The difference shows on a list whose
// size is an exact multiple of the page size: the inferring form has to fetch one more, empty page
// to discover it has finished, and until that fetch it tells the reader there is more.
//
// Kept out of the component because it is the part with a rule in it, and the part a test can
// reach without a DOM.
import { type PageMeta, type Paginated } from '@ecms/contracts';
import { MAX_CATALOG_PAGES, fetchWholeCatalog } from './whole-catalog';

/**
 * The next page to ask for, or `undefined` when the board has everything.
 *
 * `loaded` is how many pages are already in hand — TanStack's `pages.length` — rather than the
 * last page's own `page` number, because those can disagree while a refetch is in flight.
 */
export const nextViolationsPage = (
  meta: PageMeta | undefined,
  loaded: number,
): number | undefined => {
  // No answer yet: asking for a second page before the first has arrived would race it.
  if (meta === undefined) return undefined;
  // A server that reports no pages has nothing to give, whatever it says about totals.
  if (meta.totalPages <= 0) return undefined;
  return loaded < meta.totalPages ? loaded + 1 : undefined;
};

/**
 * How many rows the reader can actually see right now, against how many matched.
 *
 * The board used to say «٤٤٠» beside the filters while showing a hundred rows, with no control
 * anywhere to reach the rest — a count that was true and useless at the same time. These two
 * numbers are what the panel prints instead, so the gap between them is always visible and always
 * closable.
 */
export const violationsLoadState = (
  meta: PageMeta | undefined,
  shown: number,
): { shown: number; total: number; remaining: number; complete: boolean } => {
  const total = meta?.totalItems ?? shown;
  const remaining = Math.max(0, total - shown);
  return { shown, total, remaining, complete: remaining === 0 };
};

/**
 * Whether the pages in hand are the WHOLE answer — the board would offer no «تحميل المزيد».
 *
 * No answer yet is NOT whole. A press of «طباعة» / «Excel» before the first page lands — the
 * reader changed «السنة» and pressed at once — or after it failed has nothing in hand, and taking
 * that for the whole answer handed over an empty document with a «الإجمالي» of 0.00 for a filter
 * that has fines. So the report asks for the filter from page 1 instead (`everyFilteredRow`).
 */
export const holdsEveryPage = (pages: readonly { meta: PageMeta }[]): boolean => {
  const meta = pages[0]?.meta;
  return meta !== undefined && nextViolationsPage(meta, pages.length) === undefined;
};

/** Each row once, in the order it first came — a guard, should a page boundary repeat one. */
const once = <T extends { id: string }>(rows: readonly T[]): T[] => {
  const seen = new Set<string>();
  const kept: T[] = [];
  for (const row of rows) {
    if (seen.has(row.id)) continue;
    seen.add(row.id);
    kept.push(row);
  }
  return kept;
};

/**
 * EVERY row the filter finds — for the drivers' Excel and print, which hold all of it, never only
 * the pages a reader happened to load: «ما انا عاوز كل حاجه تظهر على حسب الفلاتر اللى انا عاملها».
 *
 * The pages in hand are kept and only the REST is asked for, through `fetchPage` — the list call
 * with the very params those pages were asked with, bound at the press. So a board that already
 * holds everything costs no request at all, and the walk can only ever be of the one question.
 *
 * Not the board's own `fetchNextPage`: that would grow the board under the reader for a document
 * they asked for, and it follows whatever the board asks NEXT — a filter changed mid-walk would
 * stitch its pages onto the old filter's.
 *
 * THE REGISTER CAN MOVE while it is read. A fine filed, deleted or collected out of the filter
 * since the first page arrived shifts every later page by one, and stitching the old pages to the
 * new would list one fine twice or drop one. The server's `totalItems` on each page says whether
 * that happened; when it did, the whole filter is walked afresh, as one moment.
 */
export const everyFilteredRow = async <T extends { id: string }>(
  pages: readonly Paginated<T>[],
  fetchPage: (page: number) => Promise<Paginated<T>>,
): Promise<T[]> => {
  const first = pages[0]?.meta;
  // Nothing in hand — the board's first page has not arrived, or failed: the whole filter, from 1.
  if (first === undefined) return once((await fetchWholeCatalog((page) => fetchPage(page))).items);
  if (holdsEveryPage(pages)) return pages.flatMap((page) => page.items);
  const last = Math.min(first.totalPages, MAX_CATALOG_PAGES);
  const rest = await Promise.all(
    Array.from({ length: Math.max(0, last - pages.length) }, (_unused, at) =>
      fetchPage(pages.length + at + 1),
    ),
  );
  const all = [...pages, ...rest];
  if (all.every((page) => page.meta.totalItems === first.totalItems)) {
    return once(all.flatMap((page) => page.items));
  }
  const fresh = await fetchWholeCatalog((page) => fetchPage(page));
  return once(fresh.items);
};
