// Pure helpers for template HTML (frozen contracts design D6/D7, security A11):
// a conservative allow-list sanitizer (no scripts/embeds/event handlers/external URLs —
// stored template HTML can never carry active content) and {{placeholder}} extraction.

const ALLOWED_TAGS = new Set([
  'p', 'br', 'hr', 'h1', 'h2', 'h3', 'h4',
  'strong', 'b', 'em', 'i', 'u', 's',
  'ul', 'ol', 'li', 'blockquote', 'span', 'div',
  'table', 'thead', 'tbody', 'tr', 'td', 'th',
]);

/** Only TipTap's text-align style survives; everything else is stripped (A11). */
const STYLE_RE = /^text-align:\s*(left|right|center|justify);?$/;

/**
 * The few layout classes a printed paper may name (A27 — the owner's papers as he prints them):
 * a borderless table of label/dotted-line rows, the shaded heading box, a ruled paragraph, his
 * contract's starred clauses and what opens its second page (`page2`), and the type sizes and line spacing of his Word files.
 * Each is plain CSS in the form stylesheet; any other class is dropped (A11). `foot` — the
 * document-control line his papers once ended with — stays only to be known, and not printed.
 */
export const PAPER_CLASSES: readonly string[] = [
  'plain', 'cols', 'dots', 'band', 'foot', 'rule', 'page2', 'star',
  't10', 't12', 't14', 't16', 't20',
  'l1', 'l15', 'l2', 'l3',
  // «نموذج رقم (1)»: digit boxes and their widths, small boxed tables, the section heading on a
  // line, his own head and emblem (no company letterhead, no frame), the second page.
  'cells', 'c1', 'c2', 'c3', 'c4', 'c5', 'c7', 'c8', 'c9', 'c14', 'mini', 'divider', 'ownhead', 'nosi', 'newpage',
  // …printed on his own scanned pages (`scan`, one class a page), each value at its place (`at`).
  'scan', 'f1p1', 'f1p2', 'at',
  'f1-cat', 'f1-co', 'f1-ins', 'f1-nid', 'f1-name', 'f1-nat', 'f1-qual', 'f1-occ1', 'f1-occ2', 'f1-title',
  'f1-day', 'f1-month', 'f1-year', 'f1-wage', 'f1-qirsh', 'f1-street', 'f1-phone', 'f1-email',
  'f1-est', 'f1-subwage', 'f1-subqirsh', 'f1-totwage', 'f1-totqirsh', 'f2-co', 'f2-name', 'f2-ins', 'f2-addr',
  // Boxes filled from their end (an amount).
  'end',
];
const PAPER_CLASS_SET = new Set(PAPER_CLASSES);

/** The allowed classes of a `class` value, in order, once each — or null when none is allowed. */
export const allowedClasses = (value: string): string | null => {
  const kept = [...new Set(value.split(/\s+/).filter((name) => PAPER_CLASS_SET.has(name)))];
  return kept.length === 0 ? null : kept.join(' ');
};

const sanitizeAttributes = (attrs: string): string => {
  let out = '';
  const attrRe = /([a-zA-Z-]+)\s*=\s*("[^"]*"|'[^']*')/g;
  for (const match of attrs.matchAll(attrRe)) {
    const name = (match[1] ?? '').toLowerCase();
    const rawValue = (match[2] ?? '').slice(1, -1);
    if (name === 'dir' && (rawValue === 'rtl' || rawValue === 'ltr')) out += ` dir="${rawValue}"`;
    else if (name === 'style' && STYLE_RE.test(rawValue.trim())) out += ` style="${rawValue.trim()}"`;
    else if (name === 'colspan' || name === 'rowspan') {
      if (/^\d{1,2}$/.test(rawValue)) out += ` ${name}="${rawValue}"`;
    } else if (name === 'class') {
      const kept = allowedClasses(rawValue);
      if (kept !== null) out += ` class="${kept}"`;
    }
    // Everything else (id, on*, href, src, data-*, any other class) is dropped.
  }
  return out;
};

/**
 * Allow-list sanitizer: keeps structural/print tags with dir/text-align and the paper classes only. Unknown
 * tags are removed WITH their wrapper (content kept); script/style/iframe-like tags are
 * removed with their content.
 */
export const sanitizeTemplateHtml = (html: string): string => {
  // Drop dangerous PAIRED containers with their entire content first (script payload
  // text must never survive as document text)…
  let out = html.replace(
    /<(script|style|iframe|object|embed|form|textarea|svg|math)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,
    '',
  );
  // …then any remaining lone/unclosed/self-closing dangerous tags.
  out = out.replace(
    /<\/?(script|style|iframe|object|embed|link|meta|form|input|textarea|svg|math)\b[^>]*>/gi,
    '',
  );
  // Then process every remaining tag against the allow-list.
  out = out.replace(/<\/?([a-zA-Z0-9]+)((?:\s+[^<>]*?)?)\s*\/?>/g, (whole, rawTag: string, attrs: string) => {
    const tag = rawTag.toLowerCase();
    if (!ALLOWED_TAGS.has(tag)) return '';
    if (whole.startsWith('</')) return `</${tag}>`;
    const selfClosing = tag === 'br' || tag === 'hr' ? ' /' : '';
    return `<${tag}${sanitizeAttributes(attrs)}${selfClosing}>`;
  });
  return out;
};

/** Distinct `{{key}}` placeholders in document order. */
export const extractPlaceholders = (html: string): string[] => {
  const keys: string[] = [];
  for (const match of html.matchAll(/\{\{\s*([a-zA-Z0-9.]+)\s*\}\}/g)) {
    const key = match[1] ?? '';
    if (key !== '' && !keys.includes(key)) keys.push(key);
  }
  return keys;
};
