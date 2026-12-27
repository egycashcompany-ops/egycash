// How the specs of the module's paged lists prove one rule: a page emptied under its reader goes back to the
// last one there is, and is called empty only once its own answer is in. Imported by specs only, each of which
// watches `useBackToLastPage`, the list's read, the shared table and pager, and where the address is taken.
import { expect, vi, type Mock } from 'vitest';
import { useBackToLastPage } from '../../shared/lib/useBackToLastPage';
import { DataTable } from '../../shared/ui/DataTable';
import { Pagination } from '../../shared/ui/Pagination';
import { pageOf } from './screen-fixtures';

/** The hook a list is read by, as `vi.fn`. */
interface WatchedRead {
  mockReturnValueOnce: (answer: never) => unknown;
}

/** What the list last told of its page. */
export const pageTold = (): Parameters<typeof useBackToLastPage>[0] | undefined =>
  vi.mocked(useBackToLastPage).mock.lastCall?.[0];

/** The next drawing's answer: this page's own, unless `over` says otherwise. */
export const answerOnce = (read: WatchedRead, data: unknown, over: object = {}): void => {
  read.mockReturnValueOnce({
    data,
    isLoading: false,
    isFetching: false,
    isPlaceholderData: false,
    isError: false,
    error: null,
    refetch: vi.fn(),
    ...over,
  } as never);
};

/** From the third page of a list that has two now, the address holding `kept` beside its page. */
export const expectWayBack = ({
  read,
  draw,
  kept,
  goTo,
}: {
  read: WatchedRead;
  draw: (query: string) => unknown;
  /** One filter of the list, as its address writes it. */
  kept: string;
  goTo: Mock<(sp: URLSearchParams, options?: { replace: boolean }) => void>;
}): void => {
  answerOnce(read, pageOf([], 30));
  draw(`?${kept}&page=3`);
  const told = pageTold();
  expect(told).toMatchObject({ page: 3, rows: 0, totalPages: 2, settled: true });
  // Replaced, or Back would lead to the emptied page again; what the list is asked for stays.
  for (const [page, address] of [
    [2, `${kept}&page=2`],
    [1, kept],
  ] as const) {
    told?.onPage(page);
    expect(goTo.mock.lastCall?.[0].toString()).toBe(address);
    expect(goTo.mock.lastCall?.[1]).toEqual({ replace: true });
  }
  // A page that the reader turns is pushed, so that Back undoes it.
  vi.mocked(Pagination).mock.lastCall?.[0].onPageChange(2);
  expect(goTo.mock.lastCall?.[0].toString()).toBe(`${kept}&page=2`);
  expect(goTo.mock.lastCall?.[1]).toBeUndefined();
};

/** A page is settled, and may be called empty, by its own answer alone; one that has rows keeps them. */
export const expectOwnAnswerFirst = ({
  read,
  draw,
  row,
  waits = () => vi.mocked(DataTable).mock.lastCall?.[0].loading === true,
}: {
  read: WatchedRead;
  draw: (page: number) => string;
  /** Any one of the list. */
  row: unknown;
  /** The list says that it is being read, in place of its empty words. */
  waits?: (html: string) => boolean;
}): void => {
  const none = pageOf([]);
  const refused = { isError: true, error: new Error('boom') };
  for (const [page, data, over, waiting] of [
    // The page before it, kept while this one is read, or while nothing may be asked. Each flag alone.
    [2, none, { isPlaceholderData: true }, true],
    // Its own from a visit before, read again now: it may have rows since.
    [2, none, { isFetching: true }, true],
    // The first page has none before it: it stays said while it is read again.
    [1, none, { isFetching: true }, false],
    [2, undefined, { isLoading: true, isFetching: true }, true],
    [2, none, refused, false],
    [2, pageOf([row]), { isPlaceholderData: true, isFetching: true }, false],
  ] as const) {
    answerOnce(read, data, over);
    const html = draw(page);
    const which = JSON.stringify([page, data?.items.length, over]);
    expect(pageTold(), which).toMatchObject({
      page,
      rows: data?.items.length ?? 0,
      settled: false,
    });
    expect(waits(html), which).toBe(waiting);
  }
  answerOnce(read, none);
  const html = draw(2);
  expect(pageTold()).toMatchObject({ page: 2, rows: 0, settled: true });
  expect(waits(html)).toBe(false);
};
