// What the «المسؤولون» picker SAYS beside each chosen officer (design §4.9): green «لديه حساب مفعل»
// for one who can sign in now, red «ليس لديه حساب مفعل» for one who cannot yet, and «ليس على رأس
// العمل» — no account badge — for one who has stopped serving since.
//
// No DOM here, as in every web spec: the editor is rendered once with `renderToStaticMarkup`, and
// each chip is read from its name to its remove button.
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { type Locale, type StatusOfficerOfficerDto } from '@ecms/contracts';
import { localeSlice } from '../../../store/localeSlice';
import { authSlice } from '../../../store/authSlice';
import { uiSlice } from '../../../store/uiSlice';
import { GroupEditor, emptyDraft, type GroupDraft } from './components/GroupEditor';

const officer = (over: Partial<StatusOfficerOfficerDto>): StatusOfficerOfficerDto => ({
  employeeId: 'e-0',
  code: 'E-0000',
  name: { ar: 'م', en: 'M' },
  hasActiveAccount: true,
  isServing: true,
  ...over,
});

const draft: GroupDraft = {
  ...emptyDraft(),
  officers: [
    officer({ employeeId: 'e-1', code: 'E-0001', name: { ar: 'منى حسن', en: 'Mona Hassan' } }),
    officer({
      employeeId: 'e-2',
      code: 'E-0002',
      name: { ar: 'كريم سعد', en: 'Karim Saad' },
      hasActiveAccount: false,
    }),
    officer({
      employeeId: 'e-3',
      code: 'E-0003',
      name: { ar: 'هالة نبيل', en: 'Hala Nabil' },
      isServing: false,
    }),
  ],
};

const render = (locale: Locale): string => {
  const store = configureStore({
    reducer: { locale: localeSlice.reducer, auth: authSlice.reducer, ui: uiSlice.reducer },
    preloadedState: {
      locale: { locale, dir: locale === 'ar' ? ('rtl' as const) : ('ltr' as const) },
      auth: { me: null, status: 'signedOut' as const },
      ui: { theme: 'light' as const, sidebarOpen: false },
    },
  });
  return renderToStaticMarkup(
    <Provider store={store}>
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter initialEntries={['/hr-settings/status-officers']}>
          <GroupEditor
            draft={draft}
            options={{ branches: [], departments: [], sections: [], jobTitles: [] }}
            onChange={() => undefined}
          />
        </MemoryRouter>
      </QueryClientProvider>
    </Provider>,
  );
};

/** One chosen officer's chip, from their name to its remove button. */
const chipOf = (markup: string, name: string): string => {
  const start = markup.indexOf(`<span>${name}</span>`);
  expect(start, name).toBeGreaterThanOrEqual(0);
  return markup.slice(start, markup.indexOf('<button', start));
};

describe('the officers picker’s chips', () => {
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

  it('marks one who has stopped serving as such, with no account badge', () => {
    const chip = chipOf(markup, 'هالة نبيل');
    expect(chip).toContain('ليس على رأس العمل');
    expect(chip).not.toContain('حساب مفعل');
  });

  it('writes the employee code left to right beside the name', () => {
    expect(chipOf(markup, 'منى حسن')).toContain('dir="ltr">E-0001</span>');
  });

  it('reads in English too', () => {
    const english = render('en');
    expect(chipOf(english, 'Mona Hassan')).toContain('Has an active account');
    expect(chipOf(english, 'Karim Saad')).toContain('No active account');
    expect(chipOf(english, 'Hala Nabil')).toContain('Not in service');
  });
});
