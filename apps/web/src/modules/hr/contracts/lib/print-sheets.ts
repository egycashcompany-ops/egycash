// The hiring papers on SHEETS: every copy starts on the front of one, and a contract's pages are
// numbered from its own first page.
//
// «العقد بيطبع 4 نسخ وش وضهر … نموذج رقم 1 بيطبع نسختين وش وضهر … الباقي كدا كدا ورقه واحده وش بس».
// One print is one job, and the printer's «print on both sides» is for the whole job. So the set is
// always printed on both sides, and a paper that ends on the front of a sheet is given a blank back:
// a one-page declaration comes out with nothing behind it, and no copy starts behind another.
//
// How long a contract is depends on the browser's own fonts, so its pages are counted here, in the
// tab, just before the print: its text is laid out in columns of a page's size (`data-box`, from the
// server) and the columns are counted — the browser breaks columns by the rules it breaks pages by.
// The page numbers follow from that count: a page counter runs through the whole job and cannot be
// started again, so each page of the job is given its text («- ٢ -», or none).

/** One paper of the job: how many pages it takes, and the ten figures they are numbered in, if any. */
export interface SheetPaper {
  pages: number;
  /** «٠١٢٣٤٥٦٧٨٩», as the contract itself is written — the server's to say (`data-figures`). */
  figures?: string | undefined;
}

export interface SheetPlan {
  /** Per paper: a blank page after it, so that the next one starts on the front of a sheet. */
  blankAfter: boolean[];
  /** Per page of the job, blanks included: its number in its own contract, from the second page. */
  labels: string[];
}

/** «- ٢ -», as his Word file numbers a page; a page without a number has a space. */
const labelOf = (page: number, figures: string | undefined): string =>
  figures === undefined || page < 2
    ? ' '
    : `- ${String(page).replace(/\d/g, (digit) => figures[Number(digit)] ?? digit)} -`;

export const planSheets = (papers: readonly SheetPaper[]): SheetPlan => {
  const blankAfter = papers.map((paper, i) => paper.pages % 2 === 1 && i < papers.length - 1);
  const labels = papers.flatMap((paper, i) => [
    ...Array.from({ length: paper.pages }, (_x, page) => labelOf(page + 1, paper.figures)),
    ...(blankAfter[i] === true ? [' '] : []),
  ]);
  return { blankAfter, labels };
};

/** The CSS that writes each page's number, and lays a blank page. */
export const sheetCss = (labels: readonly string[]): string => `
  @page blank { @top-center { content: none; } }
  .doc-blank { page: blank; break-before: page; height: 1px; }
  @counter-style unnumbered { system: cyclic; symbols: " "; suffix: ""; }
  @counter-style paper-page { system: fixed 1; symbols: ${labels.map((label) => JSON.stringify(label)).join(' ')}; suffix: ""; fallback: unnumbered; }
  @page { @top-center { content: counter(page, paper-page); font-size: 12pt; } }`;

/**
 * A form's screen margins and frame, off while it is measured: on paper they are the page's own. And
 * letters as wide as the printer sets them, not fitted to the screen's dots.
 */
const MEASURE_CSS =
  '[data-measure] { text-rendering: geometricPrecision; }' +
  '[data-measure] .form-doc, [data-measure].form-doc { max-width: none; margin: 0; padding: 0; border: none; }';

/** How many pages a paper takes: what the server says (`data-pages`), else its columns, counted. */
const pagesOf = (paper: HTMLElement): number => {
  const known = Number(paper.dataset.pages);
  if (known > 0) return known;
  const [width, height] = (paper.dataset.box ?? '').split('x').map(Number);
  if (width === undefined || height === undefined || !(width > 0) || !(height > 0)) return 1;
  const doc = paper.ownerDocument;
  const columns = doc.createElement('div');
  columns.dataset.measure = '';
  // The paper's own classes, so that every rule of its layout applies.
  columns.className = paper.className;
  columns.style.cssText = `position: absolute; top: 0; visibility: hidden; width: ${width}mm; height: ${height}mm; column-width: ${width}mm; column-gap: 0; column-fill: auto;`;
  columns.innerHTML = paper.innerHTML;
  doc.body.append(columns);
  const pages = Math.max(1, Math.round(columns.scrollWidth / columns.clientWidth));
  columns.remove();
  return pages;
};

/** Lay the printed set out on sheets — called once, when the tab's fonts and images are in. */
export const arrangeSheets = (doc: Document): void => {
  const papers = [...doc.querySelectorAll<HTMLElement>('section.doc')];
  if (papers.length === 0) return;
  const measuring = doc.createElement('style');
  measuring.textContent = MEASURE_CSS;
  doc.head.append(measuring);
  // The copies of a paper are the same text: measured once.
  const counted = new Map<string, number>();
  const measured = papers.map((paper) => {
    const pages = counted.get(paper.innerHTML) ?? pagesOf(paper);
    counted.set(paper.innerHTML, pages);
    return { pages, figures: paper.dataset.figures };
  });
  measuring.remove();
  const plan = planSheets(measured);
  papers.forEach((paper, i) => {
    if (plan.blankAfter[i] !== true) return;
    const blank = doc.createElement('section');
    blank.className = 'doc-blank';
    paper.after(blank);
  });
  const style = doc.createElement('style');
  style.textContent = sheetCss(plan.labels);
  doc.head.append(style);
};
