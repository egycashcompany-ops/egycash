// «الأرقام» — no Arabic catalogue text writes a figure of its own (the owner's answer A of
// 8 December 2026).
//
// A digit or a percent sign written INTO a text — «آخر ٧ أيام», «{{value}}٪» — is in one digit
// system for every reader, whatever they chose: Arabic-Indic beside a default reader's Latin
// figures, or the Arabic percent sign beside a Latin number. So a count is a `{{placeholder}}`
// filled from the call site (a number param is written in the reader's digits by `translate`), and
// a percentage comes from `formatPercent`, which writes the sign of the reader's number format.
//
// This reads every Arabic value of the catalogue and refuses an Arabic-Indic or Persian digit, the
// Arabic decimal or thousands mark, or «٪». The one exception is the digits choice itself, whose
// label shows the Arabic-Indic system by design — and it is asserted still needed.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { type Locale } from '@ecms/contracts';
import { formatNumber, formatPercent } from '../../shared/lib/format';
import { withReaderDigits } from '../../shared/lib/reader-digits-fixture';
import { translate } from './i18n';

const SOURCE = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), 'i18n.ts'), 'utf8');

/** Every key of the Arabic catalogue — a value may sit on the line after its key. */
const arabicKeys = (): string[] => {
  const start = SOURCE.indexOf('\nconst ar: Record<string, string> = {');
  const end = SOURCE.indexOf('\n};', start);
  expect(start, 'the Arabic catalogue is found').toBeGreaterThan(-1);
  return [...SOURCE.slice(start, end).matchAll(/^\s*'([^']+)':/gmu)].map((m) => m[1] ?? '');
};

/** An Arabic-Indic or Persian digit, the Arabic decimal or thousands mark, or «٪». */
const WRITTEN_FIGURE = /[٠-٩۰-۹٫٬٪]/u;

/**
 * The one text allowed a written figure: the Arabic-Indic choice of «الأرقام», which shows the
 * system it names («أرقام عربية (١٢٣)»). Its Latin twin shows Latin digits, which this guard does
 * not refuse.
 */
const ALLOWED: ReadonlySet<string> = new Set(['account.preferences.digits.arab']);

/** The texts of `words` that write a figure of their own, as `key: value` — the guard. */
const writtenFigures = (words: ReadonlyMap<string, string>): string[] =>
  [...words]
    .filter(([key, value]) => WRITTEN_FIGURE.test(value) && !ALLOWED.has(key))
    .map(([key, value]) => `${key}: ${value}`);

const KEYS = arabicKeys();
const WORDS: ReadonlyMap<string, string> = new Map(KEYS.map((key) => [key, translate('ar', key)]));

describe('no Arabic catalogue text writes a figure of its own — the owner, 2026-12-08', () => {
  it('reads the whole Arabic catalogue', () => {
    // Not a ceiling — the catalogue grows — but a scan that found nothing would pass everything.
    expect(KEYS.length).toBeGreaterThan(15000);
    expect(KEYS).toContain('it.vehicleChecks.period.7');
    for (const [key, value] of WORDS) expect(value, `${key} exists`).not.toBe(key);
  });

  it('refuses an Arabic-Indic digit, an Arabic decimal or thousands mark, and «٪»', () => {
    expect(writtenFigures(WORDS)).toEqual([]);
  });

  it('allows only the digits choice, which shows both systems — and it is still needed', () => {
    expect([...ALLOWED]).toEqual(['account.preferences.digits.arab']);
    expect(translate('ar', 'account.preferences.digits.arab')).toBe('أرقام عربية (١٢٣)');
    expect(translate('ar', 'account.preferences.digits.latn')).toBe('أرقام إنجليزية (123)');
    expect(WRITTEN_FIGURE.test(translate('ar', 'account.preferences.digits.arab'))).toBe(true);
  });

  it('bites — a written digit, a mark or a percent sign anywhere in a text', () => {
    expect(writtenFigures(new Map([['x.synthetic.days', 'آخر ٧ أيام']]))).toEqual([
      'x.synthetic.days: آخر ٧ أيام',
    ]);
    expect(writtenFigures(new Map([['x.synthetic.share', '{{value}}٪']]))).toHaveLength(1);
    expect(writtenFigures(new Map([['x.synthetic.size', 'حتى ۱۰ ميجابايت']]))).toHaveLength(1);
    expect(writtenFigures(new Map([['x.synthetic.rate', '{{a}}٫{{b}}']]))).toHaveLength(1);
    expect(writtenFigures(new Map([['x.synthetic.big', '{{a}}٬{{b}}']]))).toHaveLength(1);
    // A placeholder, or Latin digits written in (an example, a model, a format), is not refused.
    expect(writtenFigures(new Map([['x.synthetic.days', 'آخر {{n}} أيام']]))).toEqual([]);
    expect(writtenFigures(new Map([['x.synthetic.paper', 'ورق A4']]))).toEqual([]);
    // The exception is by key, not by value: the same text under another key is refused.
    expect(writtenFigures(new Map([['account.preferences.digits.arab', '١٢٣']]))).toEqual([]);
    expect(writtenFigures(new Map([['account.preferences.other', '١٢٣']]))).toHaveLength(1);
  });
});

/**
 * The texts that carried a written figure until 8 December 2026, each filled the way its screen
 * fills it — a count as a number, a percentage through `formatPercent` — and what each reads for
 * the default reader and for one who chose Arabic-Indic.
 */
const FILLED: readonly {
  key: string;
  fill: (locale: Locale) => Record<string, string | number>;
}[] = [
  { key: 'apply.aside.time', fill: () => ({ minutes: 5 }) },
  { key: 'apply.rail.intro', fill: () => ({ minutes: 5 }) },
  { key: 'attendance.period.last30', fill: () => ({ n: 30 }) },
  { key: 'employees.roster.sampled', fill: () => ({ n: 200 }) },
  { key: 'it.vehicleChecks.period.7', fill: () => ({ n: 7 }) },
  { key: 'it.vehicleChecks.period.30', fill: () => ({ n: 30 }) },
  {
    key: 'gold.vaults.legendLow',
    fill: (l) => ({ from: formatNumber(0, l), to: formatPercent(25, l) }),
  },
  {
    key: 'gold.vaults.legendMid',
    fill: (l) => ({ from: formatNumber(25, l), to: formatPercent(75, l) }),
  },
  {
    key: 'gold.vaults.legendHigh',
    fill: (l) => ({ from: formatNumber(75, l), to: formatPercent(100, l) }),
  },
  { key: 'gold.vaults.legendOver', fill: (l) => ({ value: formatPercent(100, l) }) },
  { key: 'hr.applicantPortal.documents.hint', fill: () => ({ mb: 10 }) },
  { key: 'atm.settlement.bags.two', fill: () => ({ count: 4 }) },
  { key: 'it.dashboard.percent', fill: (l) => ({ value: formatPercent(57, l) }) },
  { key: 'atm.settings.display.size', fill: (l) => ({ size: formatPercent(85, l) }) },
  { key: 'atm.settings.display.sizeAsIs', fill: (l) => ({ size: formatPercent(100, l) }) },
  { key: 'it.employeeTasks.images.uploading', fill: (l) => ({ percent: formatPercent(40, l) }) },
  // Main's zoom readout of 13 December 2026 («مهمات الموظفين»), brought under the same rule.
  { key: 'it.employeeTasks.zoom.percent', fill: (l) => ({ percent: formatPercent(150, l) }) },
  {
    key: 'fleet.licenseImage.zoomLevel',
    fill: (l) => ({
      value: formatNumber(1, l, { style: 'percent', maximumFractionDigits: 0 }),
    }),
  },
  // Same family: a Latin «%» written beside the reader's number.
  {
    key: 'payroll.compensation.leaveAtRate',
    fill: (l) => ({ type: 'SICK', rate: formatPercent(50, l) }),
  },
  { key: 'it.fp.att.memory', fill: (l) => ({ pct: formatPercent(90, l) }) },
];

const LATIN_DIGIT = /[0-9]/u;
/** The marks the two Arabic number formats write around a sign: LRM (Latin), ALM (Arabic-Indic). */
const LRM = '\u200E';
const ALM = '\u061C';
const ARABIC_INDIC_DIGIT = /[٠-٩]/u;

describe('the texts that carried a figure now take it from their screen', () => {
  it('names each of them once', () => {
    expect(new Set(FILLED.map(({ key }) => key)).size).toBe(FILLED.length);
    expect(FILLED).toHaveLength(20);
  });

  it('reads Latin digits for the default reader, with the Latin percent sign', () => {
    for (const { key, fill } of FILLED) {
      const text = translate('ar', key, fill('ar'));
      expect(text, key).toMatch(LATIN_DIGIT);
      expect(text, key).not.toMatch(WRITTEN_FIGURE);
      expect(text, key).not.toContain('{{');
    }
    expect(translate('ar', 'it.vehicleChecks.period.7', { n: 7 })).toBe('آخر 7 أيام');
    expect(translate('ar', 'atm.settlement.bags.two', { count: 4 })).toBe(
      'شوالان (4 كاسيتات في الشوال)',
    );
    expect(translate('ar', 'it.dashboard.percent', { value: formatPercent(57, 'ar') })).toBe(
      `57${LRM}%${LRM}`,
    );
  });

  it('reads Arabic-Indic digits, with «٪», for a reader who chose them', () => {
    withReaderDigits('arab', () => {
      for (const { key, fill } of FILLED) {
        const text = translate('ar', key, fill('ar'));
        expect(text, key).toMatch(ARABIC_INDIC_DIGIT);
        expect(text, key).not.toMatch(LATIN_DIGIT);
      }
      expect(translate('ar', 'it.vehicleChecks.period.7', { n: 7 })).toBe('آخر ٧ أيام');
      expect(translate('ar', 'employees.roster.sampled', { n: 200 })).toBe(
        'معروض أول ٢٠٠. الأرقام فوق شاملة كل الصفوف.',
      );
      expect(translate('ar', 'it.dashboard.percent', { value: formatPercent(57, 'ar') })).toBe(
        `٥٧٪${ALM}`,
      );
    });
  });

  it('keeps English in Latin with its own percent sign, under both choices', () => {
    const english = (): string[] => FILLED.map(({ key, fill }) => translate('en', key, fill('en')));
    const latin = english();
    expect(withReaderDigits('arab', english)).toEqual(latin);
    for (const text of latin) expect(text).not.toMatch(WRITTEN_FIGURE);
    expect(translate('en', 'it.vehicleChecks.period.30', { n: 30 })).toBe('Last 30 days');
  });
});

/**
 * The texts that set a figure WRITTEN in Latin beside a count that follows the reader — «٢ من 4
 * خطوات», «٥ بصمات خلال آخر 30 يومًا» — and now take that figure from the screen too (the round-2
 * review): one sentence, one digit system. Each as its screen fills it, and what it reads.
 */
const MIXED: readonly { key: string; fill: Record<string, number>; latin: string }[] = [
  { key: 'apply.progress', fill: { n: 2, total: 4 }, latin: '2 من 4 خطوات مكتملة' },
  {
    key: 'it.fp.m.enrol.progress.press',
    fill: { n: 2, total: 3 },
    latin: 'ضع الإصبع على الجهاز (2 من 3)',
  },
  {
    key: 'attendance.areas.punches.none',
    fill: { days: 30 },
    latin: 'لا توجد بصمات خلال آخر 30 يومًا',
  },
  {
    key: 'attendance.areas.punches.one',
    fill: { days: 30 },
    latin: 'بصمة واحدة خلال آخر 30 يومًا',
  },
  { key: 'attendance.areas.punches.two', fill: { days: 30 }, latin: 'بصمتان خلال آخر 30 يومًا' },
  {
    key: 'attendance.areas.punches.few',
    fill: { count: 5, days: 30 },
    latin: '5 بصمات خلال آخر 30 يومًا',
  },
  {
    key: 'attendance.areas.punches.many',
    fill: { count: 11, days: 30 },
    latin: '11 بصمة خلال آخر 30 يومًا',
  },
  {
    key: 'attendance.areas.punches.other',
    fill: { count: 100, days: 30 },
    latin: '100 بصمة خلال آخر 30 يومًا',
  },
  {
    key: 'atm.settlement.issue.NOT_MULTIPLE_OF_100',
    fill: { slot: 3, step: 100 },
    latin: 'عدد الورق في الكاسيت 3 ليس من مضاعفات 100.',
  },
  {
    key: 'atm.settings.move.merge.layoutImportRunsAbandoned',
    fill: { minutes: 30, count: 4 },
    latin: 'إنهاء عمليات استيراد من Full list متوقفة منذ أكثر من 30 دقيقة: 4',
  },
  { key: 'attendanceView.last7', fill: { n: 7 }, latin: 'آخر 7 أيام' },
  { key: 'attendanceView.last14', fill: { n: 14 }, latin: 'آخر 14 يومًا' },
];

describe('a figure written beside a count of the reader’s is the screen’s too', () => {
  it('reads as it always did for the default reader', () => {
    for (const { key, fill, latin } of MIXED) expect(translate('ar', key, fill), key).toBe(latin);
  });

  it('reads in ONE digit system for a reader who chose Arabic-Indic', () => {
    withReaderDigits('arab', () => {
      for (const { key, fill } of MIXED) {
        const text = translate('ar', key, fill);
        expect(text, key).not.toMatch(LATIN_DIGIT);
        expect(text, key).toMatch(ARABIC_INDIC_DIGIT);
      }
      expect(translate('ar', 'apply.progress', { n: 2, total: 4 })).toBe('٢ من ٤ خطوات مكتملة');
    });
  });

  it('keeps English in step — the same placeholders, Latin under both choices', () => {
    for (const { key, fill } of MIXED) {
      const text = withReaderDigits('arab', () => translate('en', key, fill));
      expect(text, key).not.toContain('{{');
      expect(text, key).not.toMatch(WRITTEN_FIGURE);
    }
  });
});

/** `apps/web/src`. */
const WEB = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
/** A source with every run of white space one space, so a site reads the same however it wraps. */
const flat = (file: string): string =>
  readFileSync(resolve(WEB, file), 'utf8').replace(/\s+/gu, ' ').replace(/\( /gu, '(');

/**
 * The screens that fill the rewritten texts, word for word: a count handed as a NUMBER (so
 * `translate` writes it in the reader's digits — a string would stay Latin), a percentage through
 * `formatPercent`. A site that drops back to a string, or to a written figure, fails here.
 */
const FILLED_SITES: Readonly<Record<string, readonly string[]>> = {
  'modules/hr/recruitment/recruitment-form/components/ApplyLayout.tsx': [
    "t('apply.aside.time', { minutes: APPLY_MINUTES })",
  ],
  'modules/hr/recruitment/recruitment-form/pages/PublicApplyPage.tsx': [
    "t('apply.rail.intro', { minutes: APPLY_MINUTES })",
    "t('apply.progress', { n: steps.filter((s) => s.done).length, total: steps.length })",
  ],
  'modules/hr/attendance/components/EmployeeQuickPanel.tsx': [
    "t('attendanceView.last7', { n: 7 })",
    "t('attendanceView.last14', { n: 14 })",
    "t('attendance.period.last30', { n: 30 })",
  ],
  // The period picker of the month page, the profile tab and «حضوري» — the round-2 pictures'
  // «{{n}} يومًا»: the preset was handed nothing.
  'modules/hr/attendance/components/EmployeePeriodView.tsx': [
    "t(`attendance.period.${key}`, key === 'last30' ? { n: LAST_N_DAYS } : undefined)",
  ],
  'modules/hr/employee-management/employees/components/RosterImportDialog.tsx': [
    "t('employees.roster.sampled', { n: Math.max(report.additions.length, report.recruitmentHires.length, report.updates.length, report.exits.length, report.history.length, ),",
  ],
  'modules/it/pages/VehicleChecksPage.tsx': [
    "`it.vehicleChecks.period.${period}`, period === 'today' ? undefined : { n: Number(period) },",
  ],
  'modules/gold/pages/GoldVaultsBoardPage.tsx': [
    "t('gold.vaults.legendLow', { from: formatNumber(0, locale), to: formatPercent(25, locale),",
    "t('gold.vaults.legendMid', { from: formatNumber(25, locale), to: formatPercent(75, locale),",
    "t('gold.vaults.legendHigh', { from: formatNumber(75, locale), to: formatPercent(100, locale),",
    "t('gold.vaults.legendOver', { value: formatPercent(100, locale) })",
  ],
  'modules/hr/recruitment/applicant-portal/pages/ApplicantPortalPage.tsx': [
    "t('hr.applicantPortal.documents.hint', { mb: DOCUMENT_MAX_MB })",
  ],
  'modules/atm/lib/settlement-view.ts': [
    "t('atm.settlement.bags.two', { count: ATM_BAG_CASSETTES })",
    '{ slot: issue.slot, step: ATM_NOTES_ROUNDING }',
  ],
  'modules/it/pages/ItHomePage.tsx': [
    "t('it.dashboard.percent', { value: formatPercent(share(part, total), locale) })",
    "t('it.dashboard.percent', { value: formatPercent(handedOver, locale) })",
  ],
  'modules/atm/components/settings/DisplaySettingsCard.tsx': [
    "t('atm.settings.display.sizeAsIs', { size: formatPercent(size, locale) })",
    "t('atm.settings.display.size', { size: formatPercent(size, locale) })",
  ],
  'modules/atm/components/settings/MoveBranchDataDialog.tsx': [
    'count: n(merges[merge]), minutes: LAYOUT_IMPORT_STALE_MINUTES,',
  ],
  'modules/it/components/EmployeeTaskImages.tsx': [
    "t('it.employeeTasks.images.uploading', { percent: formatPercent(image.percent, locale),",
    "t('it.employeeTasks.zoom.percent', { percent: formatPercent(zoomPercent(view), locale), })",
  ],
  'modules/it/components/fp-board.tsx': [
    "t('it.fp.att.memory', { pct: formatPercent(pct, locale) })",
  ],
  'modules/it/pages/FingerprintMachinePage.tsx': [
    "t('it.fp.m.enrol.progress.press', { n: Math.min(presses + 1, IT_FP_ENROLL_PRESSES), total: IT_FP_ENROLL_PRESSES,",
  ],
  'modules/hr/attendance/mobile/pages/AttendanceAreasPage.tsx': [
    "t('attendance.areas.punches.none', { days: PUNCH_WINDOW_DAYS })",
    'count: areaNumberText(n, locale), days: PUNCH_WINDOW_DAYS,',
  ],
  'modules/hr/payroll/components/CompensationCard.tsx': [
    "t('payroll.compensation.leaveAtRate', { type: l.leaveTypeCode ?? '', rate: formatPercent(l.leavePayRate ?? 0, locale, { maximumFractionDigits: 2 }),",
  ],
  // Fleet's own component, on Operations' screen (its Fleet path stays Latin).
  'modules/fleet/components/ZoomableImage.tsx': [
    "t('fleet.licenseImage.zoomLevel', { value: formatNumber(zoomPercent(zoom) / 100, locale, { style: 'percent', maximumFractionDigits: 0,",
  ],
};

describe('the screens that fill those texts', () => {
  it.each(Object.entries(FILLED_SITES))('%s', (file, sites) => {
    const code = flat(file);
    for (const site of sites) expect(code, site).toContain(site);
  });

  it('cover every rewritten text', () => {
    const named = Object.values(FILLED_SITES).flat().join(' ');
    // Two keys are built at their site, so the site names the param instead.
    const BUILT: Readonly<Record<string, string>> = {
      'atm.settlement.issue.NOT_MULTIPLE_OF_100': 'step: ATM_NOTES_ROUNDING',
      'atm.settings.move.merge.layoutImportRunsAbandoned': 'minutes: LAYOUT_IMPORT_STALE_MINUTES',
    };
    for (const key of [...FILLED.map((entry) => entry.key), ...MIXED.map((entry) => entry.key)]) {
      const family = key.replace(/\.(?:none|one|two|few|many|other|\d+)$/u, '');
      expect(named, key).toContain(BUILT[key] ?? family);
    }
  });
});

/** Every source under `apps/web/src` but the specs and the catalogue, relative to it. */
const sources = (dir = WEB): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sources(path);
    const file = relative(WEB, path).split(sep).join('/');
    return /\.tsx?$/u.test(entry.name) &&
      !/\.spec\.tsx?$/u.test(entry.name) &&
      file !== 'platform/localization/i18n.ts'
      ? [file]
      : [];
  });

/** The placeholders a text names, in either language. */
const placeholdersOf = (key: string): string[] => [
  ...new Set(
    (['ar', 'en'] as const).flatMap((locale) =>
      [...translate(locale, key).matchAll(/\{\{(\w+)\}?\}/gu)].map((m) => m[1] ?? ''),
    ),
  ),
];

/**
 * The translator call around `at` — from `t(` (or `x.t(`, `translate(`) to its closing parenthesis
 * — or null when `at` is not inside one.
 */
const callAround = (code: string, at: number): string | null => {
  let depth = 0;
  for (let i = at; i >= 0; i -= 1) {
    if (code[i] === ')') depth += 1;
    else if (code[i] === '(') {
      if (depth > 0) {
        depth -= 1;
        continue;
      }
      if (!/(?:^|[^\w$])(?:t|translate)\s*$/u.test(code.slice(Math.max(0, i - 20), i))) return null;
      for (let j = i, open = 0; j < code.length; j += 1) {
        if (code[j] === '(') open += 1;
        else if (code[j] === ')' && --open === 0) return code.slice(i, j + 1);
      }
      return null;
    }
  }
  return null;
};

/** Does a call hand `name` in its params — `name: …` or the shorthand `{ name }`? */
const names = (call: string, name: string): boolean =>
  new RegExp(`(?:\\b${name}\\s*:|[{,]\\s*${name}\\s*[,}])`, 'u').test(call);

/**
 * Where a text that takes its figure from the screen is called, and what each call fails to hand
 * it: by its key written out, or by a key built at the site from its family (`` `attendance.period.${key}` ``).
 * `forwards` names the one wrapper that passes its caller's params on — its callers are read in turn.
 */
const unfilledCalls = (
  keys: readonly string[],
  read: (file: string) => string,
  files: readonly string[],
  forwards: Readonly<Record<string, string>> = {},
): string[] => {
  const missing: string[] = [];
  for (const key of keys) {
    const family = key.slice(0, key.lastIndexOf('.') + 1);
    const wanted = placeholdersOf(key);
    for (const file of files) {
      const code = read(file);
      const sites = [
        ...[...code.matchAll(new RegExp(`'${key.replace(/\./gu, '\\.')}'`, 'gu'))].map(
          (m) => m.index,
        ),
        ...[...code.matchAll(new RegExp('`' + family.replace(/\./gu, '\\.') + '\\$\\{', 'gu'))].map(
          (m) => m.index,
        ),
      ];
      for (const at of sites) {
        if (forwards[file] === family) continue;
        const call = callAround(code, at);
        if (call === null) {
          missing.push(`${file}: ${key} outside a translator call`);
          continue;
        }
        for (const name of wanted)
          if (!names(call, name)) missing.push(`${file}: ${key} — ${name}`);
      }
    }
    // A key reached through the forwarding wrapper: its callers hand the params by the short key.
    for (const [file, prefix] of Object.entries(forwards)) {
      if (!key.startsWith(prefix)) continue;
      const short = key.slice(prefix.length);
      for (const other of files) {
        const code = read(other);
        for (const m of code.matchAll(new RegExp(`\\bt\\(\\s*'${short}'`, 'gu'))) {
          const call = callAround(code, m.index + 2) ?? '';
          for (const name of wanted)
            if (!names(call, name)) missing.push(`${other}: ${key} via ${file} — ${name}`);
        }
      }
    }
  }
  return missing;
};

/** `attendanceView.*` is reached through `useViewLabels().t`, which hands on its caller's params. */
const FORWARDS: Readonly<Record<string, string>> = {
  'modules/hr/attendance/views/view-labels.ts': 'attendanceView.',
};

describe('every call of a text that takes its figure from the screen hands it the figure', () => {
  const files = sources();
  const read = (file: string): string => readFileSync(resolve(WEB, file), 'utf8');
  const keys = [...FILLED, ...MIXED].map((entry) => entry.key);

  it('reads the whole app', () => {
    expect(files.length).toBeGreaterThan(1000);
    expect(files).toContain('modules/hr/attendance/components/EmployeePeriodView.tsx');
    expect(files).not.toContain('platform/localization/i18n.ts');
    expect(keys.every((key) => placeholdersOf(key).length > 0)).toBe(true);
  });

  it('finds no call that leaves a placeholder unfilled — «{{n}} يومًا» on the period picker', () => {
    expect(unfilledCalls(keys, read, files, FORWARDS)).toEqual([]);
  });

  it('bites — a call by its key, by its family, or through the wrapper, handed nothing', () => {
    const fake: Record<string, string> = {
      'a.tsx': "const a = t('attendance.period.last30');",
      'b.tsx': 'const b = options.map((key) => t(`attendance.period.${key}`));',
      'c.tsx': "const c = labels.t('last7');",
      'd.tsx': "const d = t('attendance.period.last30', { n: LAST_N_DAYS });",
      'e.tsx': "const e = t('attendance.period.last30', { n });",
      'f.tsx': "const f = { label: 'attendance.period.last30' };",
    };
    const files = Object.keys(fake);
    const found = unfilledCalls(
      ['attendance.period.last30', 'attendanceView.last7'],
      (file) => fake[file] ?? '',
      files,
      { 'w.tsx': 'attendanceView.' },
    );
    expect(found).toEqual([
      'a.tsx: attendance.period.last30 — n',
      'b.tsx: attendance.period.last30 — n',
      'f.tsx: attendance.period.last30 outside a translator call',
      'c.tsx: attendanceView.last7 via w.tsx — n',
    ]);
  });
});

/**
 * A count before its noun takes the dual, the plural (3–10) or the singular (11 and up), so a text
 * whose noun is written in one form is right only for the counts that form fits. The constants
 * that fill such texts are pinned to that range (the review's N2): «حوالي 15 دقائق» would fail.
 */
const constantOf = (file: string, name: string): number => {
  const match = new RegExp(`const ${name} = (\\d+);`, 'u').exec(flat(file));
  expect(match, `${file}: ${name}`).not.toBeNull();
  return Number(match?.[1]);
};

describe('the constants a written plural is right for', () => {
  it.each([
    // «حوالي {{minutes}} دقائق»: the plural, 3–10.
    ['modules/hr/recruitment/recruitment-form/components/ApplyLayout.tsx', 'APPLY_MINUTES', 3, 10],
    // «خلال آخر {{days}} يومًا»: the singular, 11–99.
    ['modules/hr/attendance/mobile/pages/AttendanceAreasPage.tsx', 'PUNCH_WINDOW_DAYS', 11, 99],
    // «منذ أكثر من {{minutes}} دقيقة»: the singular, 11–99.
    [
      'modules/atm/components/settings/MoveBranchDataDialog.tsx',
      'LAYOUT_IMPORT_STALE_MINUTES',
      11,
      99,
    ],
  ] as const)('%s: %s', (file, name, low, high) => {
    const value = constantOf(file, name);
    expect(value).toBeGreaterThanOrEqual(low);
    expect(value).toBeLessThanOrEqual(high);
  });

  it('and the literal counts the quick panel and the vehicle checks hand in', () => {
    // «آخر {{n}} أيام» takes 3–10, «آخر {{n}} يومًا» and «{{n}} يومًا» 11–99.
    expect(flat('modules/hr/attendance/components/EmployeeQuickPanel.tsx')).toContain(
      "{ value: '7', label: t('attendanceView.last7', { n: 7 }) }",
    );
    expect(translate('ar', 'it.vehicleChecks.period.7', { n: 7 })).toBe('آخر 7 أيام');
    expect(translate('ar', 'it.vehicleChecks.period.30', { n: 30 })).toBe('آخر 30 يومًا');
  });
});
