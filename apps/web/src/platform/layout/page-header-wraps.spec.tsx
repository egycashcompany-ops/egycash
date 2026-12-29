// The page header's title line wraps rather than overflows (LIVE-4 of the ATM settlements review).
//
// At 1024 px the plan page's four long-labelled actions sat in a `shrink-0` row: a row that may not
// shrink never wraps, so it squeezed the title column to 0 px and ran off the screen (in Arabic
// past the left edge, where it cannot be scrolled to). The header now lets the line wrap: actions
// that do not fit beside the title take a line of their own, at its end, and wrap there.
//
// `apps/web` has no layout engine in its tests, so this pins the classes that make it so.
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { PageHeader } from './PageContainer';

const html = renderToStaticMarkup(
  <PageHeader
    title="Title"
    figures={<span data-figures="true">3</span>}
    actions={<button type="button">Action</button>}
  />,
);
const classOf = (marker: string): string[] => {
  const at = html.indexOf(marker);
  const open = html.lastIndexOf('<div class="', at);
  return (/^<div class="([^"]*)"/.exec(html.slice(open))?.[1] ?? '').split(' ');
};

describe('the page header’s title line', () => {
  it('wraps from sm up, so actions that do not fit go to a line of their own', () => {
    // The row holding the title column and the actions: the parent of both.
    const row = (
      /<div class="([^"]*)"><div class="flex min-w-0 flex-wrap items-center gap-x-3/u.exec(
        html,
      )?.[1] ?? ''
    ).split(' ');
    expect(row).toContain('sm:flex-row');
    expect(row).toContain('sm:flex-wrap');
  });

  it('lets the action row shrink and wrap, at the line’s end — never `shrink-0`', () => {
    const actions = classOf('<button type="button">Action</button>');
    expect(actions).not.toContain('shrink-0');
    expect(actions).toContain('min-w-0');
    expect(actions).toContain('flex-wrap');
    expect(actions).toContain('sm:ms-auto');
    expect(actions).toContain('sm:justify-end');
  });

  it('lets the title column claim only the title, so figures wrap before the actions move (R4-2)', () => {
    const plain = renderToStaticMarkup(
      <PageHeader title="Title" actions={<button type="button">Action</button>} />,
    );
    const titleColumn = (markup: string): string[] =>
      (/<div class="([^"]*)"><h1 /u.exec(markup)?.[1] ?? '').split(' ');
    for (const column of [titleColumn(html), titleColumn(plain)]) {
      // Grows from 0 and never shrinks below the title itself (capped at the line), so only the
      // title — not the title plus every figure on one line — decides whether the actions wrap.
      expect(column).toContain('sm:flex-1');
      expect(column).toContain('sm:min-w-[auto]');
      expect(column).toContain('sm:max-w-full');
    }
  });
});

describe('a record’s name beside its picture', () => {
  // «اسم الموظف»: beside the photo a phone leaves room for a word or two, and the rest of the
  // employee's name was cut («…») — the first name itself, in the English page.
  const titleOf = (markup: string): string[] =>
    (/<h1 [^>]*class="([^"]*)"/u.exec(markup)?.[1] ?? '').split(' ');

  it('goes on to the next line instead of being cut', () => {
    const name = titleOf(
      renderToStaticMarkup(<PageHeader title="Name" leading={<span data-face="true" />} />),
    );
    expect(name.join(' ')).not.toContain('truncate');
    // `break-words` would keep a word longer than the line whole, and widen the page with it.
    expect(name).toContain('[overflow-wrap:anywhere]');
  });

  it('still claims its whole width from sm up, so the actions move before it breaks', () => {
    const markup = renderToStaticMarkup(
      <PageHeader title="Name" leading={<span data-face="true" />} />,
    );
    const column = (/<div class="([^"]*)"><span data-face/u.exec(markup)?.[1] ?? '').split(' ');
    expect(column).toContain('sm:min-w-[fit-content]');
    expect(column).not.toContain('sm:min-w-[auto]');
  });

  it('leaves the other pages’ titles as they were', () => {
    expect(titleOf(html)).toContain('truncate');
  });
});
