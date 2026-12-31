// The ONE document renderer (frozen design D6/A18): preview, snapshot and the PDF job all
// consume this exact output — an A4 print-ready HTML page with the template's sections,
// logo, signature blocks and the resolved variables substituted via the platform's pure
// template engine. Deterministic by construction (A21): fixed page box, fixed font stack.
import { type ContractTemplateDoc } from '../contract-templates/contract-template.model';
import { NOSI_EMBLEM_JPG } from './nosi-emblem';
import { FORM_ONE_PAGE_1_PNG, FORM_ONE_PAGE_2_PNG, FORM_ONE_SCAN_CSS } from './form-one-scan';
import { type ContractVariableValue } from './contract.model';

/**
 * The owner's papers as his Word files print them (A27, «رجعهم كلهم زي الاصل») — the classes
 * `PAPER_CLASSES` allows, under `scope`: a form, or a contract's page.
 */
const paperCss = (scope: string): string => `
  ${scope} .t10 { font-size: 10pt; }
  ${scope} .t12 { font-size: 12pt; }
  ${scope} .t14 { font-size: 14pt; }
  ${scope} .t16 { font-size: 16pt; }
  ${scope} .t20 { font-size: 20pt; }
  ${scope} .l1 { line-height: 1.35; margin-top: 0; margin-bottom: 1.5mm; }
  ${scope} .l15 { line-height: 1.5; }
  ${scope} .l2 { line-height: 2; }
  ${scope} .l3 { line-height: 3; }
  ${scope} p.rule { border-bottom: 1.5px solid #111; }
  /* His clauses' star. */
  ${scope} ul.star { list-style-type: "☆  "; }
  /* Label and dotted-line rows: no borders; a label keeps its width, a \`dots\` cell (and the last
     cell of a row without one) takes the rest. */
  ${scope} table.plain { width: 100%; border: none; }
  ${scope} table.plain td, ${scope} table.plain th { border: none; padding: 0 1mm; width: 1%; white-space: nowrap;
                                                     vertical-align: bottom; text-align: start; font-weight: inherit; }
  ${scope} table.plain td.dots, ${scope} table.plain tr:not(:has(td.dots)) td:last-child { width: auto; }
  ${scope} table.plain td.dots { border-bottom: 1.2px dotted #222; }
  /* \`cols\`: columns of equal width whose text wraps — his card's job, manager and department. */
  ${scope} table.plain.cols { table-layout: fixed; }
  ${scope} table.plain.cols td { width: auto; white-space: normal; }
  /* A row's spacing goes above it, so the dotted line stays on the label's own line. */
  ${scope} table.plain.l2 td, ${scope} table.plain.l3 td { line-height: 1.5; }
  ${scope} table.plain.l2 { margin-top: 3mm; }
  ${scope} table.plain.l3 { margin-top: 8mm; }
  /* The shaded heading box. */
  ${scope} table.band { width: auto; margin: 3mm auto; }
  ${scope} table.band td { background: #bfbfbf; border: 1px solid #111; padding: 0.5mm 10mm; font-weight: 700;
                           text-align: center; }
  /* «نموذج رقم (1)»: a row of digit boxes, one character each, written left to right (\`boxCells\`). */
  ${scope} .cells { display: inline-flex; vertical-align: middle; direction: ltr; unicode-bidi: isolate;
                    border: 1px solid #111; height: 6.5mm; font-weight: 700; }
  ${scope} .cells > i { font-style: normal; box-sizing: border-box; width: 5.5mm; height: 100%; display: flex;
                        align-items: center; justify-content: center; border-left: 1px solid #111; }
  ${scope} .cells > i:first-child { border-left: none; }
  /* A small boxed table inside a line (the wage boxes, «نوع المدة»). */
  ${scope} table.mini { width: auto; display: inline-table; vertical-align: middle; margin: 0; }
  ${scope} table.mini td { border: 1px solid #111; padding: 0 1mm; height: 5.5mm; min-width: 3.5mm; text-align: center;
                           font-size: 9.5pt; line-height: 1.2; font-weight: 700; }
  /* A section's name in a rounded box on a line across the page. */
  ${scope} p.divider { display: flex; align-items: center; margin: 2mm 0; }
  ${scope} p.divider::before, ${scope} p.divider::after { content: ''; flex: 1; border-top: 2px solid #111; }
  ${scope} p.divider > span { border: 1.5px solid #111; border-radius: 3mm; padding: 0.5mm 9mm; font-weight: 700; }
  /* The next page of the same paper. */
  ${scope} p.newpage { break-before: page; height: 0; margin: 0; overflow: hidden; }
`;

/**
 * The pictures a paper shows by a class, the words staying underneath, unseen: the emblem heading
 * «نموذج رقم (1)» (`nosi`) and its scanned pages. Only in a document that uses one — the pictures
 * are not small.
 */
const pictureCss = (html: string): string =>
  (html.includes('class="nosi"')
    ? `.page p.nosi, .form-doc p.nosi { height: 20mm; margin: 0 auto; color: transparent; overflow: hidden;
                       background: url(${NOSI_EMBLEM_JPG}) center / contain no-repeat; }`
    : '') +
  (html.includes('class="scan f1p1"') ? scanCss() : '');

/**
 * «نموذج رقم (1)» on the authority's own pages (`form-one-scan.ts`): each page the scan, on a page
 * of its own with no margin — the scan brings its own — and the values written on it where they go.
 * Empty values write nothing: the form's own dots are the blank.
 */
const scanCss = (): string => `
  @page scan { margin: 0; @top-center { content: none; } }
  .doc-form.doc-scan { page: scan; }
  .doc-scan .form-doc { display: block; min-height: 0; max-width: none; margin: 0; padding: 0; border: none; }
  .form-doc .scan { position: relative; width: ${(1700 * 297) / 2800}mm; height: 297mm; margin: 0 auto;
                    overflow: hidden; break-after: page; background: url(${FORM_ONE_PAGE_1_PNG}) center / 100% 100% no-repeat; }
  .form-doc .scan.f1p2 { background-image: url(${FORM_ONE_PAGE_2_PNG}); break-after: auto; }
  .form-doc .scan .at { position: absolute; white-space: nowrap; font-size: 10.5pt; line-height: 1.1; color: #000; }
  .form-doc .scan .blank { display: none; }
  .form-doc .scan .cells { height: 100%; border: none; }
  .form-doc .scan .cells > i { height: 100%; border: none; }
  .form-doc .scan .f1-cat { font-size: 14pt; }
  @media screen { .doc-scan .form-doc .scan { margin-bottom: 8mm; box-shadow: 0 0 0 1px #ccc; } }
${FORM_ONE_SCAN_CSS}`;

/**
 * A paper's document-control line (`table.foot`: «EGYCASH-HR-F-… · Issue / Rev. no. · Issue date»)
 * is not printed (owner, 2026-12-31: «عايز فى كله تشيل الكود اللى بيبقى مكتوب تحت»). His papers no
 * longer carry one; a template somebody edited while they did still may.
 */
const withoutDocControl = (footerHtml: string): string =>
  footerHtml.replace(/<table class="foot">[\s\S]*?<\/table>/g, '');

/**
 * The page number at the top of a contract, from its second page («- ٢ -»), as his Word file has it:
 * the page's own margin box. `counter(page)` runs through the whole document, so a printed set
 * numbers here only when it holds one contract, once; the browser that prints several copies numbers
 * each from its own first page (`print-sheets.ts` in the web app).
 */
const pageNumberCss = (language: 'ar' | 'en'): string => `
  @page { @top-center { content: "- " counter(page${language === 'ar' ? ', arabic-indic' : ''}) " -"; font-size: 12pt; } }
  @page :first { @top-center { content: none; } }`;

/** A page's room for text, in millimetres: what the browser counts a paper's pages by. */
const CONTRACT_BOX = '174x257';
const FORM_BOX = '173.2x260.2';
const BARE_BOX = '188x279';

const PRINT_CSS = `
  @page { size: A4; margin: 20mm 18mm; }
  html { -webkit-print-color-adjust: exact; }
  body { font-family: 'Noto Naskh Arabic', 'Noto Sans', 'Times New Roman', serif;
         font-size: 12pt; line-height: 1.8; color: #111; margin: 0; }
  .page { max-width: 174mm; margin: 0 auto; }
  header { border-bottom: 1px solid #555; padding-bottom: 4mm; margin-bottom: 8mm; }
  header img.logo { max-height: 22mm; }
  footer { border-top: 1px solid #555; padding-top: 3mm; margin-top: 10mm; font-size: 9pt; color: #444; }
  table { border-collapse: collapse; width: 100%; }
  td, th { border: 1px solid #777; padding: 2mm 3mm; }
  .signatures { display: flex; flex-wrap: wrap; gap: 10mm; margin-top: 16mm; }
  .signature { min-width: 45mm; text-align: center; }
  .signature .line { border-top: 1px solid #111; margin-top: 14mm; padding-top: 2mm; }
  .integrity { font-size: 7.5pt; color: #666; margin-top: 6mm; direction: ltr; text-align: left; }
  .integrity img.qr { width: 20mm; height: 20mm; float: right; margin-left: 4mm; }
  header:empty, footer:empty { display: none; }
  /* A clause's title never stands alone at the foot of a page, and a signature is never cut in two. */
  .page p:has(+ ul), .page p:has(+ ol) { break-after: avoid; }
  .page table.plain { break-inside: avoid; }
  /* The first page's text fills its page, so what follows opens the second (\`withFirstPage\`). */
  .page .firstpage { min-height: 256mm; }
  /* «كل الأرقام عربي في العقد»: the obligations' own numbers too. */
  html[lang='ar'] .page ol { list-style-type: arabic-indic; }
${paperCss('.page')}`;

export interface RenderOptions {
  /** A14 — printed as the integrity footer line once generation freezes it. */
  integrityLine?: string | undefined;
  /** Absolute/relative URL for the logo image, when the template carries one. */
  logoUrl?: string | undefined;
  /** A24 — the company branding profile, frozen into the snapshot at render. */
  branding?:
    | {
        logoDataUri: string | null;
        headerText: string;
        footerText: string;
        watermark: string;
        primaryColor: string;
      }
    | undefined;
}

const ARABIC_FIGURES = '٠١٢٣٤٥٦٧٨٩';
const RLM = '\u200F';

/** One word in Arabic figures — a word with a Latin letter in it (an e-mail address, a code) is not. */
const arabicWord = (word: string): string =>
  /[A-Za-z]/.test(word)
    ? word
    : word
        // The day stays first, on the right: `٣١/١٢/٢٠٢٦` alone would be laid out year-first.
        .replace(/(\d{1,2})\/(\d{1,2})\/(\d{4})/g, `$1${RLM}/$2${RLM}/$3`)
        .replace(/\d{1,3}(?:,\d{3})+(?!\d)/g, (amount) => amount.replace(/,/g, '٬'))
        .replace(/(\d)\.(?=\d)/g, '$1٫')
        .replace(/\d/g, (figure) => ARABIC_FIGURES[Number(figure)] ?? figure);

/**
 * A paper written in Arabic figures — «نموذج رقم (1)» («كل الارقام بالعربي») and the contract
 * («عايز كل الأرقام عربي في العقد.. تواريخ وأرقام ورقم قومي وهكذا»): the numbers, the dates, the
 * amounts, the national ID, the telephone. Only the text changes, never a tag or an entity.
 */
export const arabicFigures = (html: string): string =>
  html.replace(
    />([^<]+)(?=<)/g,
    (_whole, text: string) =>
      `>${text.replace(/&#?\w+;|[^\s&]+/g, (word) => (word.startsWith('&') ? word : arabicWord(word)))}`,
  );

/** Substitute {{key}} → value across a section (missing keys render as empty). */
const substitute = (html: string, values: ContractVariableValue[]): string => {
  const map = new Map(values.map((v) => [v.key, v.value]));
  return html.replace(/\{\{\s*([a-zA-Z0-9.]+)\s*\}\}/g, (_m, key: string) => map.get(key) ?? '');
};

/** The branding profile's CSS, under `scope` so a printed set can keep it on the contract's pages. */
const brandCssFor = (branding: RenderOptions['branding'], scope = ''): string =>
  branding === undefined
    ? ''
    : `
  ${scope} h1, ${scope} h2, ${scope} h3, ${scope} h4 { color: ${branding.primaryColor}; }
  ${scope} header, ${scope} footer { border-color: ${branding.primaryColor}; }
  .brand-header { display: flex; align-items: center; gap: 5mm; border-bottom: 2px solid ${branding.primaryColor};
                  padding-bottom: 3mm; margin-bottom: 5mm; }
  .brand-header img { max-height: 18mm; }
  .brand-header .line { font-size: 10pt; font-weight: 600; color: ${branding.primaryColor}; }
  .brand-footer { margin-top: 3mm; font-size: 8.5pt; color: ${branding.primaryColor}; text-align: center; }
  .watermark { position: fixed; inset: 0; display: grid; place-items: center; z-index: -1;
               transform: rotate(-35deg); font-size: 46pt; font-weight: 700;
               color: ${branding.primaryColor}; opacity: 0.07; pointer-events: none; }`;

/**
 * A contract whose clause says it opens the second page (`page2`, his third clause): the text before
 * it is given a page's height. Not a forced break: text longer than a page — another font, a long
 * address — runs on to the second page and the clause follows it there, no page left half empty.
 */
const withFirstPage = (bodyHtml: string): string => {
  const at = bodyHtml.search(/<p class="[^"]*\bpage2\b/);
  return at <= 0 ? bodyHtml : `<div class="firstpage">${bodyHtml.slice(0, at)}</div>${bodyHtml.slice(at)}`;
};

/** The contract's page content — everything inside `<body>` — shared by the document and the set. */
const contractBody = (
  template: Pick<ContractTemplateDoc, 'sections' | 'signatures' | 'language'>,
  values: ContractVariableValue[],
  options: RenderOptions,
): string => {
  const figures = template.language === 'ar' ? arabicFigures : (html: string): string => html;
  const signatures = template.signatures
    .map(
      (block) => `
        <div class="signature">
          <div>${block.label}</div>
          ${block.name === undefined || block.name === '' ? '' : `<div>${block.name}</div>`}
          ${block.title === undefined || block.title === '' ? '' : `<div>${block.title}</div>`}
          <div class="line">&nbsp;</div>
        </div>`,
    )
    .join('\n');
  const logo =
    options.logoUrl === undefined ? '' : `<img class="logo" src="${options.logoUrl}" alt="" />`;
  const integrity =
    options.integrityLine === undefined ? '' : `<div class="integrity">${options.integrityLine}</div>`;

  // A24 — the branding profile wraps the template's own sections; every piece is
  // optional and the whole block is frozen into the snapshot.
  const branding = options.branding;
  const watermark =
    branding === undefined || branding.watermark === ''
      ? ''
      : `<div class="watermark">${branding.watermark}</div>`;
  const brandHeader =
    branding === undefined || (branding.logoDataUri === null && branding.headerText === '')
      ? ''
      : `<div class="brand-header">${
          branding.logoDataUri === null ? '' : `<img src="${branding.logoDataUri}" alt="" />`
        }${branding.headerText === '' ? '' : `<span class="line">${branding.headerText}</span>`}</div>`;
  const brandFooter =
    branding === undefined || branding.footerText === ''
      ? ''
      : `<div class="brand-footer">${branding.footerText}</div>`;

  const header = `${logo}${substitute(template.sections.header, values)}`;
  const footer = `${substitute(withoutDocControl(template.sections.footer), values)}${brandFooter}`;
  const body = substitute(template.sections.body, values);
  // Everything but the integrity line: its hash and time are read by a machine.
  const page = figures(`
    ${brandHeader}
    <header>${header}</header>
    <main>${brandHeader === '' && header === '' ? withFirstPage(body) : body}</main>
    ${signatures === '' ? '' : `<div class="signatures">${signatures}</div>`}
    <footer>${footer}`);

  return `
  ${watermark}
  <div class="page">${page}${integrity}</footer>
  </div>`;
};

export const renderContractHtml = (
  template: Pick<ContractTemplateDoc, 'sections' | 'signatures' | 'language'>,
  values: ContractVariableValue[],
  options: RenderOptions = {},
): string => {
  const dir = template.language === 'ar' ? 'rtl' : 'ltr';
  return `<!doctype html>
<html lang="${template.language}" dir="${dir}">
<head><meta charset="utf-8" /><style>${PRINT_CSS}${brandCssFor(options.branding)}${pictureCss(template.sections.header + template.sections.body)}${pageNumberCss(template.language)}</style></head>
<body>
${contractBody(template, values, options)}
</body>
</html>`;
};

// ── A27 — the hiring forms and the printed set («مستندات التعيين») ───────────

/**
 * What a form prints where the record holds nothing: a dotted line to write on by hand — the way
 * the company's own forms leave room — never an empty gap nobody notices.
 */
const BLANK = '<span class="blank">&nbsp;</span>';

/** The company letterhead every hiring form wears: the name lines at the start, the logo opposite. */
export interface Letterhead {
  logoDataUri: string;
  lines: readonly string[];
}

/**
 * A form's CSS. The frame is the PAGE's own border: every form is laid out on the named page
 * `form`, and that page box carries the border — so every page a form runs over is framed, closed
 * top and bottom, as the company's papers are, and the contract's pages beside it (on the default
 * page) carry none. Two earlier frames failed in print: `box-decoration-break: clone` left the
 * first page open at the bottom, and a one-column table repeating its header and footer rows did
 * the same whenever the text ran close to the foot of the page. A screen has no pages, so there
 * (the template editor's preview) the form is boxed instead.
 */
const FORM_CSS = `
  @page form { margin: 12mm; border: 1.5px solid #111; padding: 6mm; }
  .doc-form { page: form; }
  /* A form with its own head prints on the bare page: the authority's layout, no frame. */
  @page bare { margin: 9mm 11mm; @top-center { content: none; } }
  .doc-form.doc-bare { page: bare; }
  /* The authority's form is dense: his two Legal pages on A4. */
  .doc-bare .form-doc { font-size: 10.5pt; line-height: 1.3; min-height: 0; }
  .doc-bare .form-doc p { margin: 0 0 1.1mm; }
  .doc-bare .form-doc table { margin-bottom: 1.1mm; }
  .doc-bare .form-doc table.plain td { padding-top: 0.4mm; padding-bottom: 0.4mm; }
  .doc-bare .form-doc p.divider { margin: 1.2mm 0; }
  .doc-bare .form-doc .cells { height: 6mm; }
  .doc-bare .form-doc td, .doc-bare .form-doc th { padding: 0.6mm 2mm; }
  @media screen {
    .form-doc { max-width: 174mm; margin: 0 auto 8mm; padding: 6mm; border: 1.5px solid #111; }
    .doc-bare .form-doc { max-width: 188mm; border: none; }
  }
  .form-doc { font-size: 12pt; line-height: 1.5; display: flex; flex-direction: column; min-height: 254mm; }
  .form-doc .form-foot { margin-top: auto; padding-top: 4mm; }
  .form-doc .letterhead { display: flex; justify-content: space-between; align-items: flex-start;
                          margin-bottom: 4mm; }
  .form-doc .letterhead .lines { font-weight: 700; line-height: 1.5; text-align: center; }
  .form-doc .letterhead img { max-height: 15mm; }
  .form-doc .blank { display: inline-block; min-width: 45mm; border-bottom: 1px dotted #444; }
  .form-doc .signatures { margin-top: 8mm; }
  .form-doc .signature .line { margin-top: 10mm; }
  .form-doc h3 { margin: 0 0 4mm; }
  .form-doc p { margin: 0 0 2.5mm; }
  .form-doc ul, .form-doc ol { margin: 0 0 2.5mm; }
  .form-doc td, .form-doc th { padding: 1mm 2.5mm; }
  .form-doc table { margin-bottom: 2.5mm; }
  /* A contract's page number (\`pageNumberCss\`) is not the forms'. */
  @page form { @top-center { content: none; } }
${paperCss('.form-doc')}`;

/** A form printed on the authority's own scanned pages (class `scan`, «نموذج رقم (1)»). */
const onScan = (template: Pick<ContractTemplateDoc, 'sections'>): boolean =>
  /class="scan\b/.test(template.sections.body);

/** A form that brings its own head (class `ownhead`, or its own pages): no letterhead, no frame. */
const ownHead = (template: Pick<ContractTemplateDoc, 'sections'>): boolean =>
  /class="[^"]*\bownhead\b/.test(template.sections.header) || onScan(template);

/** How the browser counts a form's pages: the scan has its own, any other form runs in its box. */
const pagesOf = (template: Pick<ContractTemplateDoc, 'sections'>): string =>
  onScan(template)
    ? `data-pages="${(template.sections.body.match(/class="scan\b/g) ?? []).length}"`
    : `data-box="${ownHead(template) ? BARE_BOX : FORM_BOX}"`;

/**
 * A form's section: framed on the `form` page; on the bare page when it brings its own head; on
 * the margin-less `scan` page when it is the authority's own pages.
 */
const formSection = (
  template: Pick<ContractTemplateDoc, 'sections' | 'signatures' | 'language'>,
  html: string,
  pageBreak = '',
): string =>
  `<section class="doc doc-form${onScan(template) ? ' doc-scan' : ownHead(template) ? ' doc-bare' : ''}" ${pagesOf(template)}${pageBreak}>${html}</section>`;

/** Text safe inside HTML. */
const escapeHtml = (text: string): string =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/**
 * A row of digit boxes (`<span class="cells cN">…</span>`, «نموذج رقم (1)»): N boxes, one character
 * each from what the span holds once its placeholders are filled — the rest left empty for the hand.
 * With `end` (`cells cN end`) the characters fill the LAST boxes, as an amount does: 9500 in five
 * boxes of pounds is « 9500», not «9500 ».
 */
const boxCells = (html: string, values: Map<string, string>): string =>
  html.replace(/<span class="cells c(\d+)( end)?">([^<]*)<\/span>/g, (_m, n: string, end: string | undefined, inner: string) => {
    const count = Number(n);
    const text = inner
      .replace(/\{\{\s*([a-zA-Z0-9.]+)\s*\}\}/g, (_k, key: string) => values.get(key) ?? '')
      .replace(/&nbsp;/g, ' ')
      .replace(/\s+/g, '');
    const chars = [...text].slice(0, count);
    const offset = end === undefined ? 0 : count - chars.length;
    const boxes = Array.from({ length: count }, (_x, i) => {
      const char = chars[i - offset];
      return `<i>${char === undefined ? '&nbsp;' : escapeHtml(char)}</i>`;
    });
    return `<span class="cells c${count}${end ?? ''}">${boxes.join('')}</span>`;
  });

const formBody = (
  template: Pick<ContractTemplateDoc, 'sections' | 'signatures' | 'language'>,
  values: ContractVariableValue[],
  letterhead: Letterhead,
): string => {
  const map = new Map(values.map((v) => [v.key, v.value]));
  const fill = (html: string): string => {
    const filled = boxCells(html, map).replace(/\{\{\s*([a-zA-Z0-9.]+)\s*\}\}/g, (_m, key: string) => {
      const value = map.get(key) ?? '';
      return value.trim() === '' ? BLANK : value;
    });
    return onScan(template) ? arabicFigures(filled) : filled;
  };
  const signatures = template.signatures
    .map(
      (block) => `
        <div class="signature">
          <div>${block.label}</div>
          ${block.name === undefined || block.name === '' ? '' : `<div>${block.name}</div>`}
          <div class="line">&nbsp;</div>
        </div>`,
    )
    .join('\n');
  const footer = withoutDocControl(template.sections.footer);
  // A paper with its own head («نموذج رقم (1)», the authority's form) wears no company letterhead.
  const letterheadHtml = ownHead(template)
    ? ''
    : `<div class="letterhead">
      <div class="lines">${letterhead.lines.join('<br />')}</div>
      <img src="${letterhead.logoDataUri}" alt="" />
    </div>`;
  return `
  <div class="form-doc">
    ${letterheadHtml}
    ${fill(template.sections.header)}
    <main>${fill(template.sections.body)}</main>
    ${signatures === '' ? '' : `<div class="signatures">${signatures}</div>`}
    ${footer.trim() === '' ? '' : `<div class="form-foot">${fill(footer)}</div>`}
  </div>`;
};

/** One hiring form, alone — what the template editor previews. */
export const renderFormHtml = (
  template: Pick<ContractTemplateDoc, 'sections' | 'signatures' | 'language'>,
  values: ContractVariableValue[],
  letterhead: Letterhead,
): string => {
  const dir = template.language === 'ar' ? 'rtl' : 'ltr';
  return `<!doctype html>
<html lang="${template.language}" dir="${dir}">
<head><meta charset="utf-8" /><style>${PRINT_CSS}${FORM_CSS}${pictureCss(template.sections.header + template.sections.body)}</style></head>
<body>
${formSection(template, formBody(template, values, letterhead))}
</body>
</html>`;
};

/** One document of the printed set: the contract (as generated) or a form for the employee's job. */
export type HiringPackPart = { /** How many times it prints; once, unless said. */ copies?: number } & (
  | {
      kind: 'contract';
      template: Pick<ContractTemplateDoc, 'sections' | 'signatures' | 'language'>;
      values: ContractVariableValue[];
      options: RenderOptions;
    }
  | {
      kind: 'form';
      template: Pick<ContractTemplateDoc, 'sections' | 'signatures' | 'language'>;
      values: ContractVariableValue[];
    }
);

/** A part of the set as a section, waiting only for where it stands: its body is written once. */
const sectionOf = (part: HiringPackPart, letterhead: Letterhead): ((pageBreak: string) => string) => {
  if (part.kind === 'form') {
    const body = formBody(part.template, part.values, letterhead);
    return (pageBreak) => formSection(part.template, body, pageBreak);
  }
  const body = contractBody(part.template, part.values, part.options);
  const figures = part.template.language === 'ar' ? ARABIC_FIGURES : '0123456789';
  return (pageBreak) =>
    `<section class="doc doc-contract" data-box="${CONTRACT_BOX}" data-figures="${figures}"${pageBreak}>${body}</section>`;
};

/**
 * Everything one employee signs on joining, as ONE document: each part starts on a fresh page, so
 * a single print gives the whole set in order, each part as many times as its `copies`. The contract
 * keeps its branding inside its own section; the forms wear the letterhead. Each section says how its
 * pages are counted (`data-box`, `data-pages`) and, for a contract, the figures they are numbered in
 * (`data-figures`): the browser that prints the set starts every copy on the front of a sheet.
 */
export const renderHiringPackHtml = (
  parts: readonly HiringPackPart[],
  language: 'ar' | 'en',
  letterhead: Letterhead,
): string => {
  const dir = language === 'ar' ? 'rtl' : 'ltr';
  const contract = parts.find((part) => part.kind === 'contract');
  const contracts = parts.reduce((sum, part) => sum + (part.kind === 'contract' ? part.copies ?? 1 : 0), 0);
  const brandCss =
    (contract?.kind === 'contract'
      ? brandCssFor(contract.options.branding, '.doc-contract') +
        (contracts === 1 ? pageNumberCss(contract.template.language) : '')
      : '') + pictureCss(parts.map((part) => part.template.sections.header + part.template.sections.body).join(''));
  const sections = parts
    .flatMap((part) => {
      const write = sectionOf(part, letterhead);
      return Array.from({ length: part.copies ?? 1 }, () => write);
    })
    .map((write, index) => write(index === 0 ? '' : ' style="break-before: page;"'))
    .join('\n');
  return `<!doctype html>
<html lang="${language}" dir="${dir}">
<head><meta charset="utf-8" /><style>${PRINT_CSS}${brandCss}${FORM_CSS}</style></head>
<body>
${sections}
</body>
</html>`;
};
