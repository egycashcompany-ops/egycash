// The hover line on a drawer, against gold's own (DrawerCell.jsx:35):
//   «درج 12 · 480 جم / 500 جم (96%) · 7 سبيكة»
// The port had dropped the « / limit (pct%)» part — and the limit is printed nowhere else on the
// board — and showed the weight to two decimals where the cell face shows whole grams.
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { localeSlice } from '../../../store/localeSlice';
import { formatPercent } from '../../../shared/lib/format';
import { withReaderDigits } from '../../../shared/lib/reader-digits-fixture';
import { DrawerCell } from './DrawerCell';

const render = (cell: {
  number: number;
  weight: number;
  limit: number;
  barsCount: number;
}): string => {
  const store = configureStore({
    reducer: { locale: localeSlice.reducer },
    preloadedState: { locale: { locale: 'ar' as const, dir: 'rtl' as const } },
  });
  return renderToStaticMarkup(
    <Provider store={store}>
      <DrawerCell {...cell} owners={[]} ownerColor={() => '#000'} onClick={() => undefined} />
    </Provider>,
  );
};

/** The drawer button's own `title` — the first one in the markup. */
const titleOf = (html: string): string => /title="([^"]*)"/u.exec(html)?.[1] ?? '';

describe('DrawerCell hover title', () => {
  it('carries the weight limit and the fill percentage when the drawer has a limit', () => {
    const html = render({ number: 12, weight: 480.4, limit: 500, barsCount: 7 });
    // The percent sign is the one the reader's number format writes (`formatPercent`).
    expect(titleOf(html)).toBe(`درج 12 · 480 جم / 500 جم (${formatPercent(96, 'ar')}) · 7 سبيكة`);
  });

  it('writes the weights, the share and the bars in the reader’s digits — the drawer’s number as its label', () => {
    const html = withReaderDigits('arab', () =>
      render({ number: 12, weight: 480.4, limit: 500, barsCount: 7 }),
    );
    const title = titleOf(html);
    expect(title).toContain('درج 12 ·');
    expect(title).toContain('٤٨٠ جم / ٥٠٠ جم');
    expect(title).toContain('(٩٦٪');
    expect(title).toContain('· ٧ سبيكة');
  });

  it('shows the weight in whole grams, the same figure as the cell face', () => {
    const html = render({ number: 3, weight: 1234.56, limit: 0, barsCount: 2 });
    expect(titleOf(html)).toBe('درج 3 · 1235 جم · 2 سبيكة');
  });

  it('leaves the limit out for a drawer that has none', () => {
    const html = render({ number: 1, weight: 0, limit: 0, barsCount: 0 });
    expect(titleOf(html)).toBe('درج 1 · 0 جم · 0 سبيكة');
  });
});
