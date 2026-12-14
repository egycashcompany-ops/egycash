// What the «من يطّلع على هذا المجلد» picker SAYS beside each chosen person (design §4.3): their job
// title, after the name; green «لديه حساب مفعل» for one who can sign in now, red «ليس لديه حساب مفعل»
// for one who cannot yet, and «ترك العمل» — no account badge — for one on the list who has left
// since.
//
// No DOM here, as in every web spec: the picker is rendered once with `renderToStaticMarkup`, and
// each chip is read from its name to its remove button.
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { type CompliancePersonDto, type Locale } from '@ecms/contracts';
import { localeSlice } from '../../../store/localeSlice';
import { PeoplePicker } from './PeoplePicker';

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

const render = (locale: Locale): string => {
  const store = configureStore({
    reducer: { locale: localeSlice.reducer },
    preloadedState: {
      locale: { locale, dir: locale === 'ar' ? ('rtl' as const) : ('ltr' as const) },
    },
  });
  return renderToStaticMarkup(
    <Provider store={store}>
      <QueryClientProvider client={new QueryClient()}>
        <PeoplePicker value={CHOSEN} onChange={() => undefined} />
      </QueryClientProvider>
    </Provider>,
  );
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
