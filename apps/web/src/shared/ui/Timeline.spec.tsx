// The timeline's optional date. It came back for the gold bar history, whose old dialog printed
// each movement's date and time at the far end of its row (`Bars.jsx` HistoryModal) and lost it in
// the port because `TimelineEntry` had nowhere to put it. Every other module's timeline passes no
// `at`, so the half that matters as much as the date showing is that an entry WITHOUT one renders
// byte for byte as it did before the field existed.
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { Timeline } from './Timeline';

/** The markup an entry with a title and a meta rendered as before `at` was added. */
const BEFORE =
  '<ol class="relative ms-2 space-y-6 border-s border-slate-200 ps-6 dark:border-slate-800">' +
  '<li class="relative"><span class="absolute -start-[1.65rem] top-1 grid h-3.5 w-3.5 place-items-center rounded-full ring-4 ring-slate-50 dark:ring-slate-950 bg-brand-500"></span>' +
  '<div class="flex flex-wrap items-baseline gap-x-2 gap-y-0.5"><p class="text-sm font-medium text-slate-800 dark:text-slate-100">Received</p>' +
  '<span class="text-xs text-slate-400 dark:text-slate-500">RCV-1</span></div></li></ol>';

describe('Timeline', () => {
  it('draws an entry without a date exactly as before', () => {
    expect(
      renderToStaticMarkup(<Timeline entries={[{ id: '1', title: 'Received', meta: 'RCV-1' }]} />),
    ).toBe(BEFORE);
  });

  it('draws the date on the entry’s first line, after the title and the reference', () => {
    const html = renderToStaticMarkup(
      <Timeline
        entries={[{ id: '1', title: 'Transferred', meta: 'TRF-0012', at: '2026/03/14 10:42' }]}
      />,
    );
    const firstLine = /<div class="flex[^"]*">(.*?)<\/div>/u.exec(html)?.[1] ?? '';
    expect(firstLine).toContain('2026/03/14 10:42');
    // Pushed to the far end of the line, as the old row's `justify-between` put it.
    expect(firstLine).toMatch(
      /<span class="ms-auto[^"]*text-xs[^"]*">2026\/03\/14 10:42<\/span>$/u,
    );
    expect(firstLine.indexOf('Transferred')).toBeLessThan(firstLine.indexOf('TRF-0012'));
    expect(firstLine.indexOf('TRF-0012')).toBeLessThan(firstLine.indexOf('2026/03/14'));
  });

  it('dates each entry with its own date', () => {
    const html = renderToStaticMarkup(
      <Timeline
        entries={[
          { id: '1', title: 'Received', at: '2026/01/02 09:00' },
          { id: '2', title: 'Delivered' },
        ]}
      />,
    );
    expect(html.match(/ms-auto/gu)).toHaveLength(1);
    expect(html).toContain('2026/01/02 09:00');
  });
});
