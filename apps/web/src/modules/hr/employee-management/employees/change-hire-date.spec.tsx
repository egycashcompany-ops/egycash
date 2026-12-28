// «تغيير تاريخ التعيين» in the employee's actions: who is offered it, what the window shows, and the
// line it leaves in the history.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { type EmployeeActionDto, type EmployeeDto, type Locale, type MeDto } from '@ecms/contracts';
import { authSlice } from '../../../../store/authSlice';
import { localeSlice } from '../../../../store/localeSlice';
import { uiSlice } from '../../../../store/uiSlice';
import { translate } from '../../../../platform/localization/i18n';
import { ActionHistory } from './components/ActionHistory';
import { HireDateDialog } from './components/actions/LifecycleDialogs';

(globalThis as Record<string, unknown>).document ??= { body: {} };
vi.mock('react-dom', async () => {
  const actual = await vi.importActual<Record<string, unknown>>('react-dom');
  return { ...actual, createPortal: (node: unknown) => node };
});

const HERE = dirname(fileURLToPath(import.meta.url));
const MENU = readFileSync(join(HERE, 'components/actions/ActionsMenu.tsx'), 'utf8');
const DIALOGS = readFileSync(join(HERE, 'components/actions/LifecycleDialogs.tsx'), 'utf8');

const employee = {
  id: 'emp-1',
  hiredAt: '2026-03-10T00:00:00.000Z',
  employmentPeriods: [{ hiredAt: '2026-03-10T00:00:00.000Z', exitedAt: null, exitType: null }],
  version: 4,
} as unknown as EmployeeDto;

const render = (node: JSX.Element, locale: Locale, seed?: (qc: QueryClient) => void): string => {
  const qc = new QueryClient();
  seed?.(qc);
  const store = configureStore({
    reducer: { locale: localeSlice.reducer, auth: authSlice.reducer, ui: uiSlice.reducer },
    preloadedState: {
      locale: { locale, dir: (locale === 'ar' ? 'rtl' : 'ltr') as 'rtl' | 'ltr' },
      auth: {
        me: {
          id: 'u1',
          permissions: { 'employee.manageActions': 'organization' },
        } as unknown as MeDto,
        status: 'signedIn' as const,
      },
      ui: { theme: 'light' as const, sidebarOpen: false },
    },
  });
  return renderToStaticMarkup(
    <Provider store={store}>
      <QueryClientProvider client={qc}>{node}</QueryClientProvider>
    </Provider>,
  );
};

describe('changing the hire date', () => {
  it('is offered for whoever is employed, to a holder of employee.manageActions', () => {
    expect(MENU).toMatch(/if \(employed && manage\) \{\s*items\.push\(\{ kind: 'hireDate'/);
  });

  it('shows the date it has now, and says what moves with it', () => {
    const markup = render(<HireDateDialog employee={employee} open onClose={vi.fn()} />, 'en');
    expect(markup).toContain('10 Mar 2026');
    expect(markup).toContain('leave balance is worked out again');
    expect(markup).toContain('type="date"');
    // No effective date: a hire date is not true from a day on.
    expect(markup).not.toContain(translate('en', 'employees.actions.effectiveDate'));
  });

  it('says its refusals in the reader’s words before anything is sent', () => {
    for (const key of [
      'hireDate.dateRequired',
      'hireDate.same',
      'hireDate.beforeExit',
      'reasonRequired',
    ]) {
      expect(DIALOGS).toContain(`'employees.actions.${key}'`);
      for (const locale of ['en', 'ar'] as const) {
        expect(translate(locale, `employees.actions.${key}`)).not.toBe(`employees.actions.${key}`);
      }
    }
  });

  it('leaves the old date and the new one in the history', () => {
    const action = {
      id: 'act-2',
      seq: 2,
      type: 'dataCorrection',
      status: 'applied',
      effectiveDate: '2026-12-28T00:00:00.000Z',
      changes: [
        { field: 'hiredAt', from: '2026-03-10T00:00:00.000Z', to: '2026-02-01T00:00:00.000Z' },
        {
          field: 'probation.endDate',
          from: '2026-06-10T00:00:00.000Z',
          to: '2026-05-01T00:00:00.000Z',
        },
      ],
      reason: 'recorded wrong',
      redacted: false,
      attachmentFileId: null,
    } as unknown as EmployeeActionDto;
    const seed = (qc: QueryClient): void => {
      qc.setQueryData(['hr', 'employees', 'actions', 'emp-1', { page: 1, pageSize: 50 }], {
        items: [action],
        meta: { page: 1, pageSize: 50, totalItems: 1, totalPages: 1 },
      });
    };
    const markup = render(<ActionHistory employee={employee} />, 'en', seed);
    expect(markup).toContain('Hired: 10 Mar 2026 → 1 Feb 2026');
    expect(markup).toContain('Probation end: 10 Jun 2026 → 1 May 2026');
    // A rehire's own date has nothing before it, so it is not a change of one.
    const rehired = {
      ...action,
      type: 'rehire',
      changes: [{ field: 'hiredAt', from: null, to: '2026-02-01' }],
    };
    const again = render(<ActionHistory employee={employee} />, 'en', (qc) =>
      qc.setQueryData(['hr', 'employees', 'actions', 'emp-1', { page: 1, pageSize: 50 }], {
        items: [rehired],
        meta: { page: 1, pageSize: 50, totalItems: 1, totalPages: 1 },
      }),
    );
    expect(again).not.toContain('Hired:');
  });
});
