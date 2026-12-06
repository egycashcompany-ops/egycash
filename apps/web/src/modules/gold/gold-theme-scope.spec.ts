// The gold vault's skin applies to the gold screens and to nothing else in ECMS.
//
// `gold-theme.css` re-points ECMS's whole neutral and accent palette, restyles every card, dialog and
// primary button, and paints the body. Unscoped, any one of those rules would re-dress HR, Fleet,
// Operations and every other module the moment the gold chunk loaded — and since the stylesheet
// stays loaded after the user navigates away, it would STAY re-dressed.
//
// So every selector in the file must hang off `html[data-module='gold']`, the attribute
// `GoldThemeScope` puts on <html> only while a gold route is mounted. This reads the stylesheet and
// checks every one. A new rule written without the scope fails here, by its selector.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const CSS = readFileSync(
  resolve(dirname(fileURLToPath(import.meta.url)), 'gold-theme.css'),
  'utf8',
);

/** Every selector in the file, comments stripped and @media wrappers opened. */
const selectors = (): string[] => {
  const text = CSS.replace(/\/\*[\s\S]*?\*\//g, '');
  const out: string[] = [];
  for (const match of text.matchAll(/([^{};]+)\{/g)) {
    const head = (match[1] ?? '').trim();
    if (head === '' || head.startsWith('@')) continue;
    for (const one of head.split(',')) out.push(one.trim());
  }
  return out.filter(Boolean);
};

const SCOPED = /^html(\.dark)?\[data-module='gold'\]/;

describe('every rule in gold-theme.css is scoped to the gold module', () => {
  const all = selectors();

  it('finds the rules', () => {
    // A floor, not a count: it fails if the extractor stops seeing the file, not when a rule is added.
    expect(all.length).toBeGreaterThan(15);
  });

  it.each(all)('%s', (selector) => {
    expect(SCOPED.test(selector)).toBe(true);
  });
});
