// A page of a list emptied under its reader, proven without a DOM: `useEffect` runs at once, so a case
// reads where the reader is sent.
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type * as ReactModule from 'react';
import { useBackToLastPage } from './useBackToLastPage';

vi.mock('react', async (importOriginal) => ({
  ...(await importOriginal<typeof ReactModule>()),
  useEffect: (run: () => void) => run(),
}));

/** Where a page of a list sends its reader, or null where it leaves them. */
const sentTo = (page: number, rows: number, totalPages: number, settled = true): number | null => {
  const onPage = vi.fn<(next: number) => void>();
  const List = (): null => {
    useBackToLastPage({ page, rows, totalPages, settled, onPage });
    return null;
  };
  renderToStaticMarkup(createElement(List));
  return onPage.mock.lastCall?.[0] ?? null;
};

describe('a page of a list', () => {
  it('that was emptied goes back to the last page there is', () => {
    expect(sentTo(3, 0, 2)).toBe(2);
    expect(sentTo(9, 0, 2)).toBe(2);
    // Nothing is left at all: the first page says so.
    expect(sentTo(2, 0, 0)).toBe(1);
  });

  it('never sends its reader to itself, whatever count its answer carries', () => {
    expect(sentTo(3, 0, 5)).toBe(2);
  });

  it('stays while it has a row, is the first, or has not answered yet', () => {
    expect(sentTo(3, 1, 3)).toBeNull();
    expect(sentTo(1, 0, 0)).toBeNull();
    expect(sentTo(3, 0, 2, false)).toBeNull();
  });
});
