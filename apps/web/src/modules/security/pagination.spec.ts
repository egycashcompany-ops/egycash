// «التالي» has to actually turn the page, on every register in this module.
//
// It did not, on five of them, and the way it failed is the reason this file exists: each page
// writes its filters into the query string through one `patch` helper, and that helper clears
// `page` so that changing a FILTER sends the reader back to the first page. Clear it
// unconditionally and the pagination's own call — `patch({ page: '2' })` — sets the page and throws
// it away in the same breath. Nothing errors, nothing logs, the button simply does nothing.
//
// Pinned at the source rather than by driving the pages: the defect is in how a handler is wired,
// which is plainly readable and is exactly what a later edit would undo, while reproducing it
// through a render would mean mounting eight pages and their queries to observe one URL.
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const PAGES = join(dirname(fileURLToPath(import.meta.url)), 'pages');
const sourceOf = (name: string): string => readFileSync(join(PAGES, name), 'utf8');

/** Every page of this module that paginates — found, not listed, so a new one is covered too. */
const paginated = (): string[] =>
  readdirSync(PAGES)
    .filter((name) => name.endsWith('.tsx') && !name.includes('.spec.'))
    .filter((name) => sourceOf(name).includes('onPageChange'));

describe('every security register can reach its second page', () => {
  it('finds the pages it checks — a guard over nothing passes forever', () => {
    expect(paginated().length).toBeGreaterThanOrEqual(8);
  });

  for (const name of paginated()) {
    it(`${name} does not clear the page it was just asked to go to`, () => {
      const source = sourceOf(name);
      // The handler must hand the page number to something. Whatever it is, the page must survive.
      const clears = [...source.matchAll(/^.*\.delete\('page'\).*$/gmu)].map((m) => m[0]);
      for (const line of clears) {
        // Guarded: cleared only when the caller did not set a page of its own.
        expect(line, `${name}: ${line.trim()}`).toMatch(/'page' in |resetPage/u);
      }
    });
  }
});
