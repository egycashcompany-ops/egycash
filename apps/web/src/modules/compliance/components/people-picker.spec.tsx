// What the «من يطّلع على هذا المجلد» picker SAYS beside each person (design §4.3): their job title —
// on a result a second line under the name, on a chosen chip after the name; green «لديه حساب مفعل»
// for one who can sign in now, red «ليس لديه حساب مفعل» for one who cannot yet, and «ترك العمل» — no
// account badge — for one on the list who has left since. And `personLabel`, a name as a sentence
// lists it — «الاسم (المسمى)», the name alone with no title on file (a folder's «مشارك مع» is drawn
// in `name-lines.spec.tsx`).
//
// No DOM here, as in every web spec: the picker is rendered with `renderToStaticMarkup`, and each
// chip is read from its name to its remove button. Nothing can be typed, so what was typed is
// seeded, as `reference-picker.spec.tsx` does: React's `useState` starts an empty string as
// `state.typed` (the picker's one state is its search), and the results are put in the query cache.
import { describe, expect, it, vi } from 'vitest';
import type * as ReactModule from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { type CompliancePersonDto, type Locale } from '@ecms/contracts';
import { localeSlice } from '../../../store/localeSlice';
import { peopleSearchKey } from '../api/compliance-keys';
import { PeoplePicker, personLabel } from './PeoplePicker';

const state = vi.hoisted(() => ({ typed: '' }));
vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<typeof ReactModule>();
  return {
    ...actual,
    useState: (initial: unknown) => actual.useState(initial === '' ? state.typed : initial),
  };
});

const person = (over: Partial<CompliancePersonDto>): CompliancePersonDto => ({
  employeeId: 'e-0',
  code: 'E-0000',
  name: 'م',
  jobTitle: null,
  hasActiveAccount: true,
  isEmployed: true,
  ...over,
});

const CHOSEN = [
  person({
    employeeId: 'e-1',
    code: 'E-0001',
    name: 'منى حسن',
    jobTitle: { ar: 'مديرة فرع', en: 'Branch manager' },
    hasActiveAccount: true,
  }),
  person({
    employeeId: 'e-2',
    code: 'E-0002',
    name: 'كريم سعد',
    // No English on file: the Arabic is shown in both languages.
    jobTitle: { ar: 'أمين خزينة', en: ' ' },
    hasActiveAccount: false,
  }),
  // No job title on file: nothing is written for it.
  person({ employeeId: 'e-3', code: 'E-0003', name: 'هالة نبيل', isEmployed: false }),
];

const render = (
  locale: Locale,
  {
    chosen = CHOSEN,
    typed = '',
    results = [],
  }: {
    chosen?: CompliancePersonDto[];
    typed?: string;
    results?: CompliancePersonDto[];
  } = {},
): string => {
  const store = configureStore({
    reducer: { locale: localeSlice.reducer },
    preloadedState: {
      locale: { locale, dir: locale === 'ar' ? ('rtl' as const) : ('ltr' as const) },
    },
  });
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity, refetchOnMount: false } },
  });
  if (typed !== '') {
    qc.setQueryData(peopleSearchKey(typed), {
      items: results,
      meta: { page: 1, pageSize: 20, totalItems: results.length, totalPages: 1 },
    });
  }
  state.typed = typed;
  try {
    return renderToStaticMarkup(
      <Provider store={store}>
        <QueryClientProvider client={qc}>
          <PeoplePicker value={chosen} onChange={() => undefined} />
        </QueryClientProvider>
      </Provider>,
    );
  } finally {
    state.typed = '';
  }
};

/** One chosen person's chip, from their name to its remove button. */
const chipOf = (markup: string, name: string): string => {
  const start = markup.indexOf(`<span>${name}</span>`);
  expect(start, name).toBeGreaterThanOrEqual(0);
  return markup.slice(start, markup.indexOf('<button', start));
};

describe('the people picker’s chips', () => {
  const markup = render('ar');

  it('marks one who can sign in green', () => {
    const chip = chipOf(markup, 'منى حسن');
    expect(chip).toContain('لديه حساب مفعل');
    expect(chip).not.toContain('ليس لديه حساب مفعل');
    expect(chip).toContain('bg-emerald-100');
  });

  it('marks one with no active account red', () => {
    const chip = chipOf(markup, 'كريم سعد');
    expect(chip).toContain('ليس لديه حساب مفعل');
    expect(chip).toContain('bg-red-100');
  });

  it('marks one who has left as such, with no account badge', () => {
    const chip = chipOf(markup, 'هالة نبيل');
    expect(chip).toContain('ترك العمل');
    expect(chip).not.toContain('حساب مفعل');
  });

  it('writes the employee code left to right beside the name', () => {
    expect(chipOf(markup, 'منى حسن')).toContain('dir="ltr">E-0001</span>');
  });

  it('writes the job title after the name, before the code, in the chip’s quieter tone', () => {
    const chip = chipOf(markup, 'منى حسن');
    expect(chip).toContain(
      '<span class="text-xs text-brand-700/80 dark:text-brand-300/80">مديرة فرع</span>',
    );
    expect(chip.indexOf('مديرة فرع')).toBeLessThan(chip.indexOf('E-0001'));
  });

  it('writes nothing for a job title that is not on file', () => {
    const chip = chipOf(markup, 'هالة نبيل');
    expect(chip).not.toContain('<span class="text-xs text-brand-700/80 dark:text-brand-300/80">');
  });

  it('reads in English too', () => {
    const english = render('en');
    expect(chipOf(english, 'منى حسن')).toContain('Has an active account');
    expect(chipOf(english, 'منى حسن')).toContain('>Branch manager</span>');
    expect(chipOf(english, 'كريم سعد')).toContain('No active account');
    // A title with no English is written in Arabic rather than left blank.
    expect(chipOf(english, 'كريم سعد')).toContain('>أمين خزينة</span>');
  });
});

describe('the people picker’s results', () => {
  const RESULTS = CHOSEN.slice(0, 2).concat(
    person({ employeeId: 'e-4', code: 'E-0004', name: 'سامي فؤاد' }),
  );
  const rows = (locale: Locale): string =>
    render(locale, { chosen: [], typed: 'م', results: RESULTS });

  it('writes the job title as a second line under the name and its badge', () => {
    expect(rows('ar')).toMatch(
      /<span class="flex min-w-0 flex-col gap-0\.5"><span class="flex items-center gap-2"><span>منى حسن<\/span><span[^>]*>لديه حساب مفعل<\/span><\/span><span class="text-xs text-slate-500 dark:text-slate-400">مديرة فرع<\/span><\/span>/u,
    );
  });

  it('keeps the code at the far end of the row, after the title', () => {
    const markup = rows('ar');
    const row = markup.slice(markup.indexOf('<span>منى حسن</span>'));
    expect(row.indexOf('مديرة فرع')).toBeGreaterThan(0);
    expect(row.indexOf('مديرة فرع')).toBeLessThan(row.indexOf('dir="ltr">E-0001</span>'));
    expect(row.indexOf('dir="ltr">E-0001</span>')).toBeLessThan(row.indexOf('</button>'));
  });

  it('writes no second line for a person with no title on file', () => {
    expect(rows('ar')).toMatch(
      /<span class="flex min-w-0 flex-col gap-0\.5"><span class="flex items-center gap-2"><span>سامي فؤاد<\/span><span[^>]*>لديه حساب مفعل<\/span><\/span><\/span>/u,
    );
  });

  it('writes the English title in English, and the Arabic where there is no English', () => {
    const english = rows('en');
    expect(english).toContain(
      '<span class="text-xs text-slate-500 dark:text-slate-400">Branch manager</span>',
    );
    expect(english).toContain(
      '<span class="text-xs text-slate-500 dark:text-slate-400">أمين خزينة</span>',
    );
  });
});

// ── A person's name, as a sentence lists it ─────────────────────────────────

describe('personLabel', () => {
  const [titled, arabicOnly, untitled] = CHOSEN as [
    CompliancePersonDto,
    CompliancePersonDto,
    CompliancePersonDto,
  ];

  it('writes a titled person as «الاسم (المسمى)»', () => {
    expect(personLabel(titled, 'ar')).toBe('منى حسن (مديرة فرع)');
  });

  it('writes the name alone for one with no title on file, in either language', () => {
    expect(personLabel(untitled, 'ar')).toBe('هالة نبيل');
    expect(personLabel(untitled, 'en')).toBe('هالة نبيل');
  });

  it('writes the English title for an English reader', () => {
    expect(personLabel(titled, 'en')).toBe('منى حسن (Branch manager)');
  });

  it('writes the Arabic title for an English reader when the English is blank', () => {
    expect(personLabel(arabicOnly, 'en')).toBe('كريم سعد (أمين خزينة)');
    expect(personLabel({ ...arabicOnly, jobTitle: { ar: 'أمين خزينة', en: '' } }, 'en')).toBe(
      'كريم سعد (أمين خزينة)',
    );
    expect(personLabel(arabicOnly, 'ar')).toBe('كريم سعد (أمين خزينة)');
  });
});
