// The department's paper: the letterhead every printed paper of Administrative Affairs stands under,
// the A4 sheet it is drawn on and the tab it opens in (P3 plan §8.2; design §11.6.3). The request for
// quotation is the first of them, and the award sheet follows it.
//
// The layout is the one the owner approved for the IT department's papers — the logo at the left, the
// department's banner at the right, a black rule — rebuilt here, since that letterhead is IT's own
// and no module imports another (ADR-011). Under the rule stands the office the paper comes from,
// which each paper names.
//
// NO SCRIPT INSIDE THE PAGE: the tab inherits the app's Content-Security-Policy, so the toolbar's
// buttons are marked `data-print` / `data-close` and wired by `shared/lib/print-window.ts`, every
// printed document's one door.
import { EGYCASH_LOGO } from '@ecms/contracts/egycash-logo';
import { translate } from '../../../platform/localization/i18n';
import { PAPER_FONT_CSS, STACK } from '../../../shared/lib/paper-fonts';

/** The banner's two stripes and the bar the department's name is written on. A paper has no theme. */
const BANNER_COLORS = { stripe1: '#353687', stripe2: '#3f4099', bar: '#5e60ab' } as const;
/** A table's header row on paper. */
export const PAPER_SHADE = '#d9d9d9';

/** Whatever was typed or stored, made safe for the page. */
export const esc = (value: string): string =>
  value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');

/** A number or a code, kept left to right inside Arabic text. */
export const ltr = (value: string): string => `<bdi dir="ltr">${esc(value)}</bdi>`;

/** The words of the tab around a paper, in the reader's language: they are never printed. */
export interface PaperWindowLabels {
  /** Shown in the tab until the paper arrives. */
  waiting: string;
  print: string;
  close: string;
}

const BANNER = `<svg viewBox="0 0 800 67" preserveAspectRatio="none" aria-hidden="true"><polygon points="0,0 80,0 195,67 115,67" fill="${BANNER_COLORS.stripe1}"/><polygon points="115,0 195,0 309,67 229,67" fill="${BANNER_COLORS.stripe2}"/><polygon points="231,0 800,0 800,67 346,67" fill="${BANNER_COLORS.bar}"/></svg>`;

/** The letterhead, its rule, and the office the paper comes from. */
export const administrationLetterhead = (office: string): string =>
  `<header class="letterhead">
    <img src="${EGYCASH_LOGO}" alt="EGYCASH" />
    <div class="banner">${BANNER}<span>${esc(translate('ar', 'administration.paper.banner'))}</span></div>
  </header>
  <hr class="rule" />
  <p class="office">${esc(office)}</p>`;

/**
 * The sheet, the letterhead and the tab. The page's number is the browser's own to count, so it is
 * drawn by a page counter in the bottom margin and not written into the page.
 */
const PAPER_STYLE = `${PAPER_FONT_CSS}
  * { box-sizing: border-box; }
  @page { size: A4 portrait; margin: 10mm 12mm; @bottom-center { content: counter(page); font-family: Calibri, Carlito, Arial, sans-serif; font-size: 9pt; } }
  html { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  html, body { margin: 0; }
  body { font-family: ${STACK.cal}; color: #000; font-size: 13pt; line-height: 1.35; }
  bdi { unicode-bidi: isolate; }
  .page { min-height: 274mm; display: flex; flex-direction: column; break-after: page; }
  .page:last-of-type { break-after: auto; }
  .letterhead { display: flex; align-items: center; justify-content: space-between; direction: ltr; }
  .letterhead img { height: 14.5mm; }
  .banner { position: relative; width: 49.5%; aspect-ratio: 800 / 67; }
  .banner svg { position: absolute; inset: 0; width: 100%; height: 100%; }
  .banner span { position: absolute; top: 0; bottom: 0; right: 2mm; display: flex; align-items: center; direction: rtl; color: #fff; font-size: 12pt; font-weight: 700; white-space: nowrap; }
  .rule { border: 0; border-top: 1.5pt solid #000; margin: 5mm 3.7mm 0; width: calc(100% - 7.4mm); }
  .office { margin: 1.5mm 3.7mm 0; font-weight: 700; }
  h1 { text-align: center; font-size: 17pt; font-weight: 700; margin: 3mm 0 0; }
  .foot { margin-top: auto; direction: ltr; padding: 6mm 3.7mm 0; }
  .foot span { display: block; border-top: 0.5pt solid #000; padding-top: 1.2mm; font-size: 10pt; }
  .bar { display: none; }
  /* The tab: the sheet on a grey desk, a toolbar above it. Never printed. */
  @media screen {
    html { background: #d9dbe3; }
    body { padding: 68px 16px 32px; }
    .page { width: 210mm; min-height: 297mm; margin: 0 auto 24px; padding: 10mm 12mm; background: #fff; box-shadow: 0 4px 22px rgba(20, 24, 60, 0.22); }
    .bar { position: fixed; top: 0; left: 0; right: 0; height: 52px; display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 0 20px; background: #2e2e74; color: #fff; font-family: Tahoma, Arial, sans-serif; font-size: 14px; z-index: 1; }
    .bar .number { font-weight: 700; white-space: nowrap; }
    .bar .actions { display: flex; gap: 8px; }
    .bar button { font: inherit; padding: 7px 16px; border-radius: 8px; border: 1px solid rgba(255, 255, 255, 0.55); background: transparent; color: #fff; cursor: pointer; }
    .bar button.primary { background: #fff; color: #2e2e74; border-color: #fff; font-weight: 700; }
  }
  @media screen and (max-width: 860px) {
    .page { width: 100%; min-height: 0; padding: 16px; }
  }
`;

/** The whole document around one paper: its tab's title, the sheet's rules, the toolbar. */
export const administrationPaperDocument = ({
  title,
  reference,
  office,
  body,
  footer,
  style,
  labels,
}: {
  /** The tab's title, as text. */
  title: string;
  /** What names the paper in the toolbar — its number, or that it is a draft — as markup. */
  reference: string;
  /** The office the paper comes from, under the letterhead's rule. */
  office: string;
  /** The paper between the letterhead and the footer, as markup. */
  body: string;
  /** What stands after «EGYCASH» at the foot — the paper's number; nothing on a draft. */
  footer: string | null;
  /** The paper's own rules, after the shared ones. */
  style: string;
  labels: Pick<PaperWindowLabels, 'print' | 'close'>;
}): string => `<!doctype html>
<html lang="ar" dir="rtl"><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1" /><title>${esc(title)}</title>
<style>
${PAPER_STYLE}${style}</style></head>
<body>
<div class="bar">
  <span class="number">${reference}</span>
  <span class="actions">
    <button type="button" class="primary" data-print>${esc(labels.print)}</button>
    <button type="button" data-close>${esc(labels.close)}</button>
  </span>
</div>
<section class="page">
  ${administrationLetterhead(office)}
  ${body}
  <footer class="foot"><span><b>EGYCASH</b>${footer === null ? '' : ` | ${esc(footer)}`}</span></footer>
</section>
</body></html>`;
