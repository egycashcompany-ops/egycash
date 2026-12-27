// Guard: every paged list of Administrative Affairs goes back to its last page when the one it is on was
// emptied, and calls none empty before that page's own answer is in. Read in the sources, a file to come
// among them: a new list that forgets it fails here, and what each list says is proven in its own spec.
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const MODULE = join(dirname(fileURLToPath(import.meta.url)), '..');
const stripComments = (source: string): string =>
  source.replace(/\/\*[\s\S]*?\*\//gu, '').replace(/(^|\s)\/\/.*$/gmu, '');
const PAGED = readdirSync(MODULE, { recursive: true, encoding: 'utf8' })
  .filter((name) => name.endsWith('.tsx') && !name.includes('.spec.') && !name.includes('fixtures'))
  .map((name) => [name, stripComments(readFileSync(join(MODULE, name), 'utf8'))] as const)
  .filter(([, source]) => /<Pagination\b/u.test(source));

/** What the list tells `useBackToLastPage`, once for each pager it draws. */
const told = (source: string): string[] =>
  [...source.matchAll(/\buseBackToLastPage\(\{([\s\S]*?)\n {2}\}\);/gu)].map((m) => m[1] ?? '');

describe('the paged lists of Administrative Affairs', () => {
  it('are found', () => {
    // The seventeen there were when this was written, or more.
    expect(PAGED.length).toBeGreaterThanOrEqual(17);
  });

  it.each(PAGED)('%s goes back from a page that was emptied, by its own answer', (_, source) => {
    const calls = told(source);
    expect(calls).toHaveLength((source.match(/<Pagination\b/gu) ?? []).length);
    for (const call of calls) {
      const settled = /settled:([\s\S]*?),\n\s+onPage:/u.exec(call)?.[1] ?? '';
      for (const one of ['data !== undefined', 'isPlaceholderData', 'isFetching', 'isError'])
        expect(settled).toContain(one);
      // A page kept in the address is replaced there, or Back would lead to the emptied one again.
      if (source.includes('useSearchParams')) expect(call).toContain('{ replace: true }');
      else expect(call).toMatch(/onPage: set[A-Z]/u);
    }
  });

  it.each(PAGED)('%s waits before it says that there is none', (_, source) => {
    expect(source).toMatch(/isPlaceholderData \|\| \([a-z.]*isFetching && page > 1\)/u);
  });
});
