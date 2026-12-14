// «الأرقام» — the guard that keeps the reader's digits in one place (the owner's decision of
// 8 December 2026).
//
// Every figure the web app writes through a locale — dates, times, counts, percentages, relative
// times — is written by `shared/lib/format`, which reads the reader's choice (Latin by default,
// Arabic-Indic on request). A screen that built its own formatter would write the digits it was
// built with, whatever the reader chose. So this reads every source outside the Fleet module (which
// is Latin whatever the choice, by its own helpers and its own guard, `fleet-latin-figures.spec.ts`)
// and refuses, comments aside:
//
//   (1) a quoted Arabic tag (`'ar-EG'`, `'ar-EG-u-nu-latn'` …), or plain `'ar'` handed to a digit
//       formatter — with no exception: the two browser-made papers that once pinned `ar-EG` are
//       Latin for everyone now, as every file the browser makes (the owner's answer C);
//   (2) an `Intl.{Number,DateTime,RelativeTime,Duration}Format` or `toLocale{,Date,Time}String`
//       call that does not name a quoted English tag (`en-US`, `en-GB`, `en-CA`: Latin in both
//       languages) — the reader's `locale`, a variable, `undefined` or nothing all reach the Arabic
//       locale or the browser's;
//   (3) a numbering system (`numberingSystem:`, a `-nu-` keyword) outside `shared/lib/format`;
//   (4) an Arabic-Indic digit, or a code-point digit builder, in code — but the lines named here
//       word for word: folds of what a person typed, an echo of it, fixtures;
//   (5) money that reads the reader's choice — an amount is Latin for every reader;
//   (6) a root that does not re-render on a change, or the one memo that would keep old digits;
//   (7) a Fleet source that takes a reader-digit writer the Fleet guard does not already police —
//       with `shared/lib/figure-scope.tsx` the one sanctioned boundary: it honours Fleet's
//       `LatinFigures`, so a shared component that takes its numeral is not a scope-blind writer,
//       and Fleet itself takes from it nothing but `LatinFigures`.
//
// (8) shows each rule bites, so an empty finding is a finding and not a blind scan.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { formatAmount, formatMoney, formatMoneyParts } from './format';
import { withReaderDigits } from './reader-digits-fixture';

/** `apps/web/src`. */
const WEB = join(dirname(fileURLToPath(import.meta.url)), '../..');
const FORMAT = 'shared/lib/format.ts';
const FLEET = 'modules/fleet/';

/** Every non-spec .ts/.tsx under `dir`, `/`-separated, relative to `apps/web/src`. */
const sourcesUnder = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourcesUnder(path);
    return /\.tsx?$/u.test(name) && !/\.spec\.tsx?$/u.test(name)
      ? [relative(WEB, path).split(sep).join('/')]
      : [];
  });

/**
 * A source with its comments blanked — the same reading as Fleet's guard: a block comment opens
 * after a space, a brace or a bracket (so `'image/*'` is not one); a line comment never follows a
 * colon or a quote (so `https://` and `'//'` stay code).
 */
const stripComments = (text: string): string =>
  text.replace(/(^|[\s{(,;])\/\*[\s\S]*?\*\//gu, '$1').replace(/(^|[^:'"`\\])\/\/[^\n]*/gu, '$1');

const ALL = sourcesUnder(WEB);
const CODE: ReadonlyMap<string, string> = new Map(
  ALL.map((file) => [file, stripComments(readFileSync(join(WEB, file), 'utf8'))]),
);
const codeOf = (file: string): string => {
  const code = CODE.get(file);
  if (code === undefined) throw new Error(`not a source: ${file}`);
  return code;
};
/** Everything the rules read: outside Fleet, and not the helpers themselves. */
const READ = ALL.filter((file) => !file.startsWith(FLEET) && file !== FORMAT);
const FLEET_FILES = ALL.filter((file) => file.startsWith(FLEET));

// ── (1) Arabic tags ──────────────────────────────────────────────────────────────────────────────

const ARABIC_TAG = /(['"`])(ar-[A-Za-z0-9-]+)\1/gu;
const arabicTags = (code: string): string[] =>
  [...code.matchAll(ARABIC_TAG)].map((match) => match[2] ?? '');

const AR_TO_FORMATTER =
  /(?:Intl\.(?:NumberFormat|DateTimeFormat|RelativeTimeFormat|DurationFormat)|\.toLocale(?:String|DateString|TimeString))\(\s*(['"`])ar\1/gu;

/**
 * The browser-made papers allowed to pin an Arabic tag of their own: none. A paper is a file the
 * browser makes, and a file is Latin for everyone, whoever prints it (the owner's answer C of
 * 8 December 2026): it is built inside `withLatinFigures`, through the shared helpers. The two
 * papers that pinned `ar-EG` before — the IT custody receipt (Arabic-Indic figures) and the gold
 * print (the weekday's name) — are held to it by name below.
 */
const PAPERS: Readonly<Record<string, readonly string[]>> = {};
const FORMER_PAPERS = ['modules/it/lib/custody-receipt-print.ts', 'modules/gold/lib/gold-print.ts'];

// ── (2) every direct formatter names an English tag ─────────────────────────────────────────────

const DIGIT_FORMATTER =
  /(?:\bIntl\.(?:NumberFormat|DateTimeFormat|RelativeTimeFormat|DurationFormat)|\.toLocale(?:String|DateString|TimeString))\(/gu;
const ENGLISH_TAG = /^\s*(['"`])en-(?:US|GB|CA)\1/u;

/** What each direct formatter call is handed first, when that is not a quoted English tag. */
const untaggedFormatters = (code: string, allowed: readonly string[] = []): string[] =>
  [...code.matchAll(DIGIT_FORMATTER)].flatMap((match) => {
    const after = code.slice(match.index + match[0].length, match.index + match[0].length + 40);
    if (ENGLISH_TAG.test(after)) return [];
    const quoted = /^\s*(['"`])([^'"`]*)\1/u.exec(after);
    if (quoted !== null && allowed.includes(quoted[2] ?? '')) return [];
    return [`${match[0]}${after.split('\n')[0] ?? ''}`];
  });

// ── (3) numbering systems ────────────────────────────────────────────────────────────────────────

const NUMBERING_SYSTEM = [/\bnumberingSystem\b/u, /['"`][A-Za-z0-9-]*-nu-[A-Za-z0-9]+/u] as const;
const numberingSystems = (code: string): string[] =>
  NUMBERING_SYSTEM.flatMap((rule) => code.match(rule) ?? []);

// ── (4) Arabic-Indic digits in code ──────────────────────────────────────────────────────────────

/**
 * An Arabic-Indic digit, the Arabic percent sign «٪» or decimal / thousands mark «٫» «٬», or a code
 * point that builds one (U+0660–U+066C): a «٪» written beside a Latin number is the very mix the
 * owner's answer A removed, so it is refused in code as the catalogue guard refuses it in text.
 */
const ARABIC_FIGURE_IN_CODE =
  /[٠-٩٪٫٬]|\\u066[0-9a-cA-C]|0x0*66[0-9a-cA-C]\b|\b16(?:3[2-9]|4[0-4])\b/u;
const arabicFigureLines = (code: string): string[] =>
  code
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => ARABIC_FIGURE_IN_CODE.test(line));

/**
 * The lines allowed one, word for word. None writes a figure on the reader's screen: they READ
 * what a person typed (to fold it to Latin, or to echo it in the digits it was typed in), or they
 * are demo/fixture data — no printed paper pins its own digits any more (answer C). A new line, or a changed one, is
 * refused until it is named here. The catalogue (`i18n.ts`) is text, not code, and is not read.
 */
const READS_ARABIC_FIGURES: Readonly<Record<string, readonly string[]>> = {
  // Demo data: a supplier's payment terms as a person wrote them.
  'modules/administration/supplier-fixtures.ts': ["paymentTerms: 'آجل ٣٠ يومًا',"],
  // A photo's file name, typed on a phone, folded to Latin before it is matched to a code.
  'modules/hr/employee-management/employees/lib/photo-batch.ts': [
    '.replace(/[٠-٩]/gu, (d) => String(d.charCodeAt(0) - 0x0660))',
  ],
  // A pasted sheet's cell, folded to Latin before it is read.
  'modules/atm/lib/operation-sheet.ts': [
    'const ARABIC_DIGITS = /[٠-٩]/g;',
    'const latin = value.trim().replace(ARABIC_DIGITS, (d) => String(d.charCodeAt(0) - 0x0660));',
    'const time = /^(\\d{1,2})\\s*[:.٫]\\s*(\\d{2})/.exec(latin);',
  ],
  // A typed national ID on «إضافة شخص للكشف», folded to Latin before it is checked (decision 4).
  'modules/hr/recruitment/evaluation-batches/components/ManualEntryDialog.tsx': [
    'v.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660)).replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));',
  ],
  // A typed coordinate's Arabic decimal mark, folded to a point before it is read.
  'modules/hr/attendance/mobile/lib/area-geometry.ts': [".replace(/[٫]/g, '.')"],
  // A column filter's search and a cell's sort key: the Arabic marks folded to Latin.
  'shared/lib/column-filter.ts': [
    ".replace(/[٬،]/g, ',')",
    ".replace(/٫/g, '.')",
    ".replace(/(\\d)[,٬](?=\\d)/g, '$1')",
  ],
  // A typed number's marks dropped or folded before it is stored (decision 4: input folding).
  'shared/lib/input-rules.ts': [
    "return ascii.replace(/[,٬\\s]/gu, '');",
    "return ascii.replace(/٫/gu, '.').replace(/[٬,\\s]/gu, '');",
  ],
  // A receipt's range echoed in the digits the person typed it in (decision 6: as written).
  'modules/operations/lib/vault-receipt.ts': [
    'const base = /[۰-۹]/u.test(sample) ? 0x06f0 : /[٠-٩]/u.test(sample) ? 0x0660 : null;',
    'const width = /^[0٠۰]/u.test(ends.first) ? ends.first.length : 0;',
  ],
  // An amount as typed: any digits the keyboard produced are accepted, then folded.
  'shared/ui/MoneyInput.tsx': ['const AMOUNT_CHARACTERS = /^[\\d٠-٩۰-۹.,٫٬\\s]*$/u;'],
  'shared/lib/money-input.ts': [
    'const TYPED = /[0-9٠-٩۰-۹.٫]/;',
    ".replace(/٫/g, '.')",
    ".replace(/٬/g, '');",
  ],
  // A fixture PIN typed in Arabic-Indic, for the offline unlock's own specs.
  'platform/offline/pin-fixtures.ts': ["export const FORM_PIN_ARABIC = '٤٨٢٩١٥';"],
  // The specs' refusal of an Arabic-Indic figure in a browser-made file — a pattern, not a figure.
  'shared/lib/reader-digits-fixture.ts': ['export const ARABIC_INDIC_FIGURE = /[٠-٩٫٬٪]/u;'],
};

// ── (7) Fleet and the reader-digit writers ───────────────────────────────────────────────────────

/**
 * The names of `shared/lib/format` that write — or read — the reader's digits and that Fleet's own
 * guard does not list (it polices `formatNumber`, `formatDate`, `formatDateTime` and
 * `formatBusinessDateTime`, with its two exceptions).
 */
const READER_ONLY = [
  'currentDigits',
  'formatArabicDate',
  'formatRelativeTime',
  'toReaderDigits',
  'toReaderNumeral',
  'formatPercent',
  'withLatinFigures',
  'readerDateTimeFormat',
  'readerNumberFormat',
] as const;

/**
 * The one shared module that takes a reader-only name and is NOT a scope-blind writer: it reads
 * Fleet's `LatinFigures` and hands what it reads to `toReaderNumeral`, so a shared component that
 * takes its numeral (`NumberedPager`, `MultiSelect`, `DataTable` …) writes Latin on Fleet's pages.
 */
const FIGURE_SCOPE = 'shared/lib/figure-scope.tsx';

interface Import {
  readonly target: string;
  readonly names: readonly string[];
}
const STATIC_IMPORT = /\b(?:import|export)\s+(type\s+)?([^;]*?)\s*from\s*['"]([^'"]+)['"]/gu;
const DYNAMIC_IMPORT = /\bimport\(\s*['"]([^'"]+)['"]\s*\)/gu;

/** A relative import of `fromFile`, as a path under `apps/web/src` — or null. */
const resolveImport = (fromFile: string, spec: string): string | null => {
  if (!spec.startsWith('.')) return null;
  const base = resolve(dirname(join(WEB, fromFile)), spec);
  for (const path of [
    base,
    `${base}.ts`,
    `${base}.tsx`,
    join(base, 'index.ts'),
    join(base, 'index.tsx'),
  ]) {
    if (existsSync(path) && statSync(path).isFile())
      return relative(WEB, path).split(sep).join('/');
  }
  return null;
};

/** The values a module takes from others (type-only imports write nothing), by target. */
const importsOf = (file: string, code: string): Import[] => [
  ...[...code.matchAll(STATIC_IMPORT)].flatMap((match): Import[] => {
    if (match[1] !== undefined) return [];
    const target = resolveImport(file, match[3] ?? '');
    if (target === null) return [];
    const clause = match[2] ?? '';
    const named = (/\{([^}]*)\}/u.exec(clause)?.[1] ?? '')
      .split(',')
      .map((part) => part.trim())
      .filter((part) => part !== '' && !part.startsWith('type '))
      .map((part) => part.split(/\s+as\s+/u)[0] ?? '');
    const whole = clause
      .replace(/\{[^}]*\}/u, '')
      .replace(/,/gu, '')
      .trim();
    return [{ target, names: [...named, ...(whole === '' ? [] : ['*'])] }];
  }),
  ...[...code.matchAll(DYNAMIC_IMPORT)].flatMap((match): Import[] => {
    const target = resolveImport(file, match[1] ?? '');
    return target === null ? [] : [{ target, names: ['*'] }];
  }),
];

/**
 * The modules of `shared/` that take a reader-only name from `shared/lib/format` — and, by
 * closure, every shared module that takes a value from one of them.
 */
const readerOnlyWriters = (): ReadonlySet<string> => {
  const shared = ALL.filter(
    (file) => file.startsWith('shared/') && file !== FORMAT && file !== FIGURE_SCOPE,
  );
  const imports = new Map(shared.map((file) => [file, importsOf(file, codeOf(file))]));
  const writers = new Set(
    shared.filter((file) =>
      (imports.get(file) ?? []).some(
        ({ target, names }) =>
          target === FORMAT &&
          names.some((name) => name === '*' || (READER_ONLY as readonly string[]).includes(name)),
      ),
    ),
  );
  for (let grew = true; grew;) {
    grew = false;
    for (const [file, taken] of imports) {
      if (writers.has(file)) continue;
      if (taken.some(({ target }) => writers.has(target))) {
        writers.add(file);
        grew = true;
      }
    }
  }
  return writers;
};

/** What a Fleet source takes that writes or reads the reader's digits, as `target: name`. */
const fleetReaderTakes = (file: string, code: string, writers: ReadonlySet<string>): string[] =>
  importsOf(file, code).flatMap(({ target, names }) => {
    if (target === FORMAT) {
      return names
        .filter((name) => name === '*' || (READER_ONLY as readonly string[]).includes(name))
        .map((name) => `${target}: ${name}`);
    }
    if (
      writers.has(target) ||
      target === 'store/digitsSlice.ts' ||
      target === 'shared/lib/reader-digits-fixture.ts'
    ) {
      return names.map((name) => `${target}: ${name}`);
    }
    return [];
  });

// ─────────────────────────────────────────────────────────────────────────────────────────────────

describe('«الأرقام» — one writer of the reader’s digits', () => {
  it('reads the whole app outside Fleet', () => {
    expect(READ.length).toBeGreaterThan(1000);
    expect(READ).toContain('modules/hr/attendance/pages/DailySheetPage.tsx');
    expect(READ).toContain('platform/app/App.tsx');
    expect(READ.some((file) => file.startsWith(FLEET))).toBe(false);
    expect(FLEET_FILES.length).toBeGreaterThan(100);
  });

  it('(1) names no Arabic tag anywhere — no paper pins its own digits', () => {
    const found = READ.flatMap((file) => {
      const tags = arabicTags(codeOf(file)).filter((tag) => !(PAPERS[file] ?? []).includes(tag));
      const plain = [...codeOf(file).matchAll(AR_TO_FORMATTER)].map((match) => match[0]);
      return [...tags, ...plain].map((hit) => `${file}: ${hit}`);
    });
    expect(found).toEqual([]);
  });

  it('(1) the two papers that pinned `ar-EG` pin no tag and are built inside `withLatinFigures`', () => {
    expect(Object.keys(PAPERS)).toEqual([]);
    for (const file of FORMER_PAPERS) {
      expect(arabicTags(codeOf(file)), file).toEqual([]);
      expect(codeOf(file), file).toContain('withLatinFigures(');
    }
  });

  it('(2) hands every direct formatter a quoted English tag', () => {
    const found = READ.flatMap((file) =>
      untaggedFormatters(codeOf(file), PAPERS[file] ?? []).map((hit) => `${file}: ${hit}`),
    );
    expect(found).toEqual([]);
  });

  it('(3) sets no numbering system outside the helpers', () => {
    const found = READ.flatMap((file) =>
      numberingSystems(codeOf(file)).map((hit) => `${file}: ${hit}`),
    );
    expect(found).toEqual([]);
  });

  it('(4) writes no Arabic-Indic digit in code but the lines named, word for word', () => {
    const found = READ.filter((file) => file !== 'platform/localization/i18n.ts').flatMap((file) =>
      arabicFigureLines(codeOf(file))
        .filter((line) => !(READS_ARABIC_FIGURES[file] ?? []).includes(line))
        .map((line) => `${file}: ${line}`),
    );
    expect(found).toEqual([]);
  });

  it('(4) each named line is still there', () => {
    for (const [file, lines] of Object.entries(READS_ARABIC_FIGURES)) {
      expect(arabicFigureLines(codeOf(file)), file).toEqual([...lines]);
    }
  });

  it('(5) keeps money blind to the reader’s choice', () => {
    const format = codeOf(FORMAT);
    expect(format).toContain(
      "const moneyLocale = (locale: Locale): string => (locale === 'ar' ? 'ar-EG-u-nu-latn' : 'en-US');",
    );
    // Each money helper builds its formatter from `moneyLocale` and from nothing that reads digits.
    for (const name of ['formatMoney', 'formatMoneyParts', 'formatAmount']) {
      const start = format.indexOf(`export const ${name} =`);
      expect(start, name).toBeGreaterThan(-1);
      const next = format.indexOf('export const ', start + 1);
      const body = format.slice(start, next === -1 ? undefined : next);
      expect(body, name).toContain('moneyLocale(locale)');
      expect(body, name).not.toMatch(
        /currentDigits|arabicTag|intlLocale|numberLocale|reader\w+Format/u,
      );
    }
    const write = (): unknown[] => [
      formatMoney(1250.5, 'EGP', 'ar'),
      formatMoneyParts(1250.5, 'EGP', 'ar'),
      formatAmount(1250.5, 'ar'),
    ];
    expect(withReaderDigits('arab', write)).toEqual(write());
    expect(JSON.stringify(withReaderDigits('arab', write))).not.toMatch(/[٠-٩]/u);
  });

  it('(6) re-renders from the root on a change, and the one memo that formats names the digits', () => {
    const app = codeOf('platform/app/App.tsx');
    const direction = app.slice(app.indexOf('const useDirection'), app.indexOf('export const App'));
    expect(direction).toContain('useAppSelector(selectDigits)');
    expect(direction).toContain('document.documentElement.dataset.digits = digits;');
    expect(app).toMatch(/useDirection\(\);/u);

    const sheet = codeOf('modules/hr/attendance/pages/DailySheetPage.tsx');
    expect(sheet).toContain('const digits = useAppSelector(selectDigits);');
    expect(sheet).toContain('}, [counts?.lastPunchAt, locale, digits]);');
  });

  it('(7) gives Fleet no reader-digit writer the Fleet guard does not already police', () => {
    const writers = readerOnlyWriters();
    // Read from `shared/`, not listed — the relative-time text is one.
    expect(writers.has('shared/lib/relative-time.ts')).toBe(true);
    expect(writers.has(FORMAT)).toBe(false);
    const found = FLEET_FILES.flatMap((file) =>
      fleetReaderTakes(file, codeOf(file), writers).map((hit) => `${file}: ${hit}`),
    );
    expect(found).toEqual([]);
  });

  it('(7) the figure scope is the one sanctioned boundary, and Fleet takes only its Latin scope', () => {
    const scope = codeOf(FIGURE_SCOPE);
    // It reads the scope Fleet's routes open, and hands what it read to the shaping helper.
    expect(scope).toContain('useContext(FigureDigitsContext)');
    expect(scope).toContain('toReaderNumeral(value, locale, digits)');
    // From `format` it takes the shaping helper alone — no store read of its own.
    const fromFormat = importsOf(FIGURE_SCOPE, scope).filter(({ target }) => target === FORMAT);
    expect(fromFormat.flatMap(({ names }) => names)).toEqual(['toReaderNumeral']);
    // The shared components that take its numeral are not scope-blind writers.
    const writers = readerOnlyWriters();
    for (const file of [
      'shared/ui/NumberedPager.tsx',
      'shared/ui/MultiSelect.tsx',
      'shared/ui/DataTable.tsx',
    ]) {
      expect(writers.has(file), file).toBe(false);
    }
    // Fleet takes `LatinFigures` and nothing else from it — its routes, around every page.
    const takes = FLEET_FILES.flatMap((file) =>
      importsOf(file, codeOf(file))
        .filter(({ target }) => target === FIGURE_SCOPE)
        .flatMap(({ names }) => names.map((name) => `${file}: ${name}`)),
    );
    expect(takes).toEqual(['modules/fleet/routes.tsx: LatinFigures']);
  });
});

describe('(8) each rule bites', () => {
  it('(1) finds a quoted Arabic tag and a plain `ar` handed to a formatter', () => {
    expect(arabicTags("new Intl.NumberFormat('ar-EG').format(n)")).toEqual(['ar-EG']);
    expect(arabicTags('const tag = "ar-EG-u-nu-latn";')).toEqual(['ar-EG-u-nu-latn']);
    expect(arabicTags('new Intl.DateTimeFormat(`ar-SA`)')).toEqual(['ar-SA']);
    expect(arabicTags("locale === 'ar' ? a : b")).toEqual([]);
    expect("n.toLocaleString('ar')".match(AR_TO_FORMATTER)).not.toBeNull();
    expect(
      "new Intl.RelativeTimeFormat('ar', { numeric: 'auto' })".match(AR_TO_FORMATTER),
    ).not.toBeNull();
    expect("new Intl.PluralRules('ar')".match(AR_TO_FORMATTER)).toBeNull();
  });

  it('(2) refuses every formatter not handed a quoted English tag', () => {
    for (const snippet of [
      'n.toLocaleString()',
      'Number(n ?? 0).toLocaleString()',
      'd.toLocaleDateString(locale)',
      'n.toLocaleString(undefined, { maximumFractionDigits: 2 })',
      'new Intl.NumberFormat(locale).format(n)',
      "new Intl.DateTimeFormat(locale === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB')",
      'new Intl.NumberFormat(intlLocale(locale))',
      'new Intl.NumberFormat(TAGS[locale])',
      "new Intl.RelativeTimeFormat('ar', { numeric: 'auto' })",
      "new Intl.DurationFormat('ar-EG')",
      "d.toLocaleTimeString('ar-EG', { hour: '2-digit' })",
    ]) {
      expect(untaggedFormatters(snippet), snippet).toHaveLength(1);
    }
    for (const snippet of [
      "n.toLocaleString('en-US')",
      "new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Cairo' })",
      'new Intl.DateTimeFormat("en-CA")',
      "new Intl.PluralRules('ar')",
      "name.toLocaleLowerCase('ar')",
      'const format: Intl.DateTimeFormat = readerDateTimeFormat(locale);',
    ]) {
      expect(untaggedFormatters(snippet), snippet).toEqual([]);
    }
    expect(untaggedFormatters("new Intl.NumberFormat('ar-EG')", ['ar-EG'])).toEqual([]);
  });

  it('(3) finds a numbering system in any shape', () => {
    expect(
      numberingSystems("new Intl.NumberFormat('en-US', { numberingSystem: 'arab' })"),
    ).toHaveLength(1);
    expect(numberingSystems("new Intl.NumberFormat('en-u-nu-arab')")).toHaveLength(1);
    expect(numberingSystems("new Intl.NumberFormat('ar-EG-u-nu-latn')")).toHaveLength(1);
    expect(numberingSystems("new Intl.NumberFormat('en-US')")).toEqual([]);
  });

  it('(4) finds an Arabic-Indic digit and a code-point builder', () => {
    expect(arabicFigureLines("const label = 'كاميرا ٧';")).toHaveLength(1);
    expect(arabicFigureLines('const zero = 0x0660;')).toHaveLength(1);
    expect(arabicFigureLines("const zero = '\\u0660';")).toHaveLength(1);
    expect(arabicFigureLines('String.fromCharCode(1632 + d)')).toHaveLength(1);
    // The Arabic percent sign and marks, written or built (U+066A–U+066C).
    expect(arabicFigureLines('const share = `${String(n)}٪`;')).toHaveLength(1);
    expect(arabicFigureLines("const rate = a + '٫' + b;")).toHaveLength(1);
    expect(arabicFigureLines("const big = a + '٬' + b;")).toHaveLength(1);
    expect(arabicFigureLines("const sign = '\\u066A';")).toHaveLength(1);
    expect(arabicFigureLines('const sign = 0x066a;')).toHaveLength(1);
    expect(arabicFigureLines("const label = 'Camera 7';\nconst width = 1600;")).toEqual([]);
  });

  it('strips comments, not code', () => {
    expect(stripComments("// new Intl.NumberFormat('ar-EG')\nconst a = 1;")).not.toContain('ar-EG');
    expect(stripComments('/* ٧ */ const b = 2;')).not.toMatch(/[٠-٩]/u);
    expect(stripComments("const url = 'https://example.test/a';")).toContain(
      'https://example.test/a',
    );
  });

  it('(7) finds a Fleet source that takes a reader-only name, a writer, or the slice', () => {
    const writers = new Set(['shared/lib/relative-time.ts']);
    const file = 'modules/fleet/components/Example.tsx';
    expect(
      fleetReaderTakes(
        file,
        "import { formatRelativeTime, formatMoney } from '../../../shared/lib/format';\n" +
          "import { relativeTimeText } from '../../../shared/lib/relative-time';\n" +
          "import { selectDigits } from '../../../store/digitsSlice';\n" +
          "import * as fmt from '../../../shared/lib/format';",
        writers,
      ),
    ).toEqual([
      'shared/lib/format.ts: formatRelativeTime',
      'shared/lib/relative-time.ts: relativeTimeText',
      'store/digitsSlice.ts: selectDigits',
      'shared/lib/format.ts: *',
    ]);
    expect(
      fleetReaderTakes(
        file,
        "import { formatMoney, localized } from '../../../shared/lib/format';\n" +
          "import type { DigitSystem } from '@ecms/contracts';",
        writers,
      ),
    ).toEqual([]);
    // The round-2 helpers are reader-only names too.
    expect(
      fleetReaderTakes(
        file,
        "import { toReaderNumeral, formatPercent, withLatinFigures } from '../../../shared/lib/format';",
        writers,
      ),
    ).toEqual([
      'shared/lib/format.ts: toReaderNumeral',
      'shared/lib/format.ts: formatPercent',
      'shared/lib/format.ts: withLatinFigures',
    ]);
  });
});
