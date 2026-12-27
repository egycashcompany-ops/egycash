// How the specs of the warehouses' papers (P5.W6a) read a paper, and what each of them proves alike: that
// it is one table however long it is, that nothing typed is ever markup, and the one print, start to finish.
// Imported by specs only, each of which mocks `shared/lib/print-window`, the one door a paper opens by.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { openPrintWindow, writePrintWindow } from '../../shared/lib/print-window';
import { type PaperWindowLabels } from './lib/administration-letterhead';

export const LABELS = { waiting: 'Loading…', print: 'Print', close: 'Close' };

// ── What a paper says ───────────────────────────────────────────────────────

/** The sheet itself: what is printed, without the tab's title, its rules or its toolbar. */
export const sheet = (html: string): string => html.slice(html.indexOf('<section class="page">'));

const plain = (markup: string): string =>
  markup
    .replace(/<[^>]*>/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim();

/** The sheet's text, its markup out. */
export const says = (html: string): string => plain(sheet(html));

export const between = (html: string, start: string, end: string): string =>
  plain(html.split(start)[1]?.split(end)[0] ?? '');

/** The lines' rows as their cells' text, the heads first. */
export const rowsOf = (html: string): string[][] =>
  [...sheet(html).matchAll(/<tr>([\s\S]*?)<\/tr>/gu)].map((row) =>
    [...(row[1] ?? '').matchAll(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/gu)].map((one) =>
      plain(one[1] ?? ''),
    ),
  );

/** The five places that say which paper it is, each as its own text. */
export const placesOf = (html: string): Record<string, string> => ({
  line: between(html, '<p class="number-line">', '</p>'),
  toolbar: between(html, '<span class="number">', '<span class="actions">'),
  tab: between(html, '<title>', '</title>'),
  foot: between(html, '<footer class="foot">', '</footer>'),
  everyPage: /direction: rtl; content: "([^"]*)صفحة " counter\(page\)/u.exec(html)?.[1] ?? '—',
});

/** The two columns of its facts, as their text. */
export const headsOf = (html: string): string[] => {
  const heads = sheet(html).split('<div class="heads">')[1]?.split('<table')[0] ?? '';
  return heads
    .split('<div class="facts">')
    .slice(1)
    .map((column) => plain(column));
};

/** The parts that the paper closes on, each the markup of its own row under the last line. */
export const closeOf = (html: string): string[] =>
  [...sheet(html).matchAll(/<tr class="under"><td colspan="\d+">([\s\S]*?)<\/td><\/tr>/gu)].map(
    (part) => part[1] ?? '',
  );

/** Who signs it: each block's own name, then its text. */
export const signaturesOf = (html: string): [string | undefined, string][] =>
  [...sheet(html).matchAll(/data-sign="([a-zA-Z]+)">([\s\S]*?)<\/div>\s*<\/div>/gu)].map(
    (block) => [block[1], plain(block[2] ?? '')],
  );

// ── What each proves alike ──────────────────────────────────────────────────

/**
 * One table, whose heads the browser draws again on each page, and whose columns share its whole width. Its
 * last line stands in one group with what the paper closes on, which no browser parts: nobody signs a sheet
 * without goods, or half a signature.
 */
export const expectOneTable = (html: string, name: string, lines: number): void => {
  expect(sheet(html).match(/<table\b/gu)).toHaveLength(1);
  expect(sheet(html).match(/<thead>/gu)).toHaveLength(1);
  expect(sheet(html)).toContain(`<table class="lines ${name}">`);
  // Its heads and its lines, and no row that adds them up: they are in different units.
  expect(rowsOf(html)).toHaveLength(lines + 1);
  const drawn = [...sheet(html).matchAll(/<col class="([a-zA-Z]+)" \/>/gu)].map(([, one]) => one);
  const [above, close] = sheet(html).split('<tbody class="close">');
  expect(above?.match(/<tr>/gu)).toHaveLength(lines);
  expect(close).toMatch(new RegExp(`^<tr><td class="n">${String(lines)}</td>`, 'u'));
  expect(close).toMatch(/<div class="signs">[\s\S]*<\/tbody>\s*<\/table>\s*<\/div>\s*<footer/u);
  expect(closeOf(html).at(-1)).toMatch(/^<div class="award-close">/u);
  expect(close).toContain(`<td colspan="${String(drawn.length)}">`);
  // The group is kept whole; a note longer than the rest of the sheet runs on, and leaves no line behind.
  expect(html).toContain('.lines .close { break-inside: avoid; }');
  expect(html).toContain('.lines .under { break-inside: auto; }');
  const widths = (rules: string): number =>
    drawn.reduce((sum, column) => {
      const own = [...rules.matchAll(/([^{}]*)\{ width: (\d+)%; \}/gu)].filter(([, selector]) =>
        new RegExp(`\\.lines(?:\\.${name})? col\\.${column ?? ''}(?![a-zA-Z])`, 'u').test(
          selector ?? '',
        ),
      );
      return sum + Number(own.at(-1)?.[2] ?? 0);
    }, 0);
  const style = html.slice(html.indexOf('<style>'), html.indexOf('</style>'));
  const paper = style.replace(/@media screen[^{]*\{(?:[^{}]*\{[^{}]*\})*\s*\}/gu, '');
  expect(widths(paper), 'on the paper').toBe(100);
  expect(widths(style), 'on a phone').toBe(100);
};

const TYPED = `<img src=x onerror=a()>&"'`;
/** What somebody could have typed or stored, in the place of each of a paper's texts. */
export const typed = { text: TYPED, name: { ar: TYPED, en: 'not on the paper' } };

/** Whatever was typed is on the paper `times` over as it was typed, and nowhere as markup or as a rule. */
export const expectTypedTextSafe = (html: string, times: number): void => {
  expect(html).not.toContain('<img src=x');
  expect(html).not.toContain('not on the paper');
  expect(html.match(/&lt;img src=x onerror=a\(\)&gt;&amp;&quot;&#39;/gu)).toHaveLength(times);
  expect(html.slice(html.indexOf('<style>'), html.indexOf('</style>'))).not.toMatch(
    /img src|onerror|a\(\)/u,
  );
  expect(html).not.toMatch(/<\/?script\b/iu);
  expect(html).not.toMatch(/\son[a-z]+=["']/iu);
};

/** No price and no amount, whoever prints it (P5 plan §8.1). */
export const expectNoMoney = (html: string): void => {
  expect(says(html)).not.toMatch(/سعر|قيمة|إجمالي|ضريبة|جنيه|ج\.م|EGP/u);
};

/** The print, start to finish. `counted` is a paper of record, where the document has one. */
export const describePrint = <TPaper>({
  print,
  build,
  paper,
  counted,
}: {
  print: (load: () => Promise<TPaper>, labels: PaperWindowLabels) => Promise<TPaper | null>;
  build: (paper: TPaper, labels: PaperWindowLabels) => string;
  /** One that nobody counts. */
  paper: TPaper;
  counted?: TPaper;
}): void => {
  describe('the print, start to finish', () => {
    const open = vi.mocked(openPrintWindow);
    const write = vi.mocked(writePrintWindow);
    const tab = (closed = false): Window => ({ close: vi.fn(), closed }) as unknown as Window;
    beforeEach(() => {
      open.mockReset();
      write.mockReset();
    });

    it('asks for nothing when the browser blocked the tab, so nothing is counted', async () => {
      open.mockReturnValue(null);
      const load = vi.fn(() => Promise.resolve(paper));
      expect(await print(load, LABELS)).toBeNull();
      expect(load).not.toHaveBeenCalled();
      expect(write).not.toHaveBeenCalled();
    });

    it('opens the tab first, while the click still counts, then writes the paper into it', async () => {
      const order: string[] = [];
      const win = tab();
      open.mockImplementation(() => {
        order.push('open');
        return win;
      });
      const load = (): Promise<TPaper> => {
        order.push('load');
        return Promise.resolve(paper);
      };
      expect(await print(load, LABELS)).toBe(paper);
      expect(order).toEqual(['open', 'load']);
      expect(open).toHaveBeenCalledWith(LABELS.waiting);
      expect(write).toHaveBeenCalledWith(win, build(paper, LABELS));
      expect(win.close).not.toHaveBeenCalled();
    });

    it('says nothing of a paper nobody counts that came to a tab closed meanwhile', async () => {
      open.mockReturnValue(tab(true));
      expect(await print(() => Promise.resolve(paper), LABELS)).toBe(paper);
    });

    if (counted !== undefined)
      it('says that a counted paper came to a tab closed meanwhile', async () => {
        open.mockReturnValue(tab(true));
        await expect(print(() => Promise.resolve(counted), LABELS)).rejects.toThrow('closed');
        expect(write).not.toHaveBeenCalled();
      });

    it('closes the tab on a refusal, and on a paper it could not write, and hands each back', async () => {
      const refused = new Error('422');
      const broken = new Error('the tab is gone');
      const win = tab();
      open.mockReturnValue(win);
      await expect(print(() => Promise.reject(refused), LABELS)).rejects.toBe(refused);
      expect(write).not.toHaveBeenCalled();
      expect(win.close).toHaveBeenCalledTimes(1);
      write.mockImplementation(() => {
        throw broken;
      });
      await expect(print(() => Promise.resolve(paper), LABELS)).rejects.toBe(broken);
      expect(win.close).toHaveBeenCalledTimes(2);
    });
  });
};
