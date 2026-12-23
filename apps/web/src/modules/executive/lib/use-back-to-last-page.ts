// A page emptied under the reader — its last request decided, its last follow-up done — goes back
// to the last page there is. Only a page's OWN answer counts: the one before it, kept on the screen
// while this one loads, would walk the reader back a page at a time.
import { useEffect } from 'react';

export const useBackToLastPage = ({
  page,
  rows,
  totalPages,
  settled,
  onPage,
}: {
  page: number;
  rows: number;
  totalPages: number;
  /** This page's own answer has come. */
  settled: boolean;
  onPage: (page: number) => void;
}): void => {
  const emptied = settled && rows === 0 && page > 1;
  useEffect(() => {
    if (emptied) onPage(Math.min(page - 1, Math.max(1, totalPages)));
    // `onPage` writes the address bar and is a new function on every render: it is left out.
  }, [emptied, page, totalPages]);
};
