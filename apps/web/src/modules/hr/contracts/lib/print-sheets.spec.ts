// The printed set on sheets: every copy starts on the front of one, single papers have nothing behind
// them, and each contract is numbered from its own first page. How many pages a paper takes is the
// browser's to say; here the plan made from them, and the page's own changes, on a small stand-in.
import { describe, expect, it } from 'vitest';
import { arrangeSheets, planSheets, sheetCss } from './print-sheets';

const ARABIC = '٠١٢٣٤٥٦٧٨٩';
const contract = (pages: number) => ({ pages, figures: ARABIC });
const form = (pages: number) => ({ pages });

describe('the plan', () => {
  it('starts every paper on the front of a sheet, whatever came before it', () => {
    const papers = [contract(5), contract(5), form(2), form(2), form(1), form(1), form(2), form(1)];
    const { blankAfter } = planSheets(papers);
    let page = 0;
    papers.forEach((paper, i) => {
      expect(page % 2, `paper ${i}`).toBe(0);
      page += paper.pages + (blankAfter[i] === true ? 1 : 0);
    });
    // Two-page papers need none, and nothing follows the last.
    expect(blankAfter).toEqual([true, true, false, false, true, true, false, false]);
  });

  // «العقد بيطبع 4 نسخ وش وضهر»: each copy is a contract of its own, page 2 behind page 1.
  it('numbers each contract from its own second page, and no form', () => {
    expect(planSheets([contract(3), contract(4), form(2), form(1)]).labels).toEqual([
      ' ',
      '- ٢ -',
      '- ٣ -',
      ' ',
      ' ',
      '- ٢ -',
      '- ٣ -',
      '- ٤ -',
      ' ',
      ' ',
      ' ',
    ]);
    // A contract in English, in its own figures.
    expect(planSheets([{ pages: 12, figures: '0123456789' }]).labels.at(-1)).toBe('- 12 -');
    expect(planSheets([contract(12)]).labels.at(-1)).toBe('- ١٢ -');
  });

  it('gives each page of the job its text, in order', () => {
    expect(sheetCss([' ', '- ٢ -'])).toContain('symbols: " " "- ٢ -";');
    expect(sheetCss([' '])).toContain('content: counter(page, paper-page)');
  });
});

describe('the printed page', () => {
  /** As much of a document as the arranging needs: papers with a known number of pages. */
  const pageOf = (papers: { pages: number; figures?: string }[]) => {
    const order: string[] = [];
    const styles: string[] = [];
    const sections = papers.map((paper, i) => {
      order.push(`paper-${i}`);
      return {
        innerHTML: `<p>${i}</p>`,
        dataset: {
          pages: String(paper.pages),
          ...(paper.figures === undefined ? {} : { figures: paper.figures }),
        },
        after: (blank: { className: string }) =>
          order.splice(order.indexOf(`paper-${i}`) + 1, 0, blank.className),
      };
    });
    const doc = {
      querySelectorAll: () => sections,
      createElement: () => ({ textContent: '', className: '', remove: () => styles.pop() }),
      head: { append: (style: { textContent: string }) => styles.push(style.textContent) },
    };
    return { doc: doc as unknown as Document, order, styles, sections };
  };

  it('puts a blank page behind a one-page paper that another follows, and writes the numbers', () => {
    const { doc, order } = pageOf([
      { pages: 4, figures: ARABIC },
      { pages: 1 },
      { pages: 2 },
      { pages: 1 },
    ]);
    arrangeSheets(doc);
    expect(order).toEqual(['paper-0', 'paper-1', 'doc-blank', 'paper-2', 'paper-3']);
  });

  it('leaves a page that is no set of papers as it is', () => {
    const { doc, styles } = pageOf([]);
    arrangeSheets(doc);
    expect(styles).toEqual([]);
  });
});
