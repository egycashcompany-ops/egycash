// «تعديل» on «انتهاء الخدمة»: who is offered it, what the window starts from, and the lines it leaves in
// the history.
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
import { EmployeeExitCard } from './components/EmployeeExitCard';
import { CorrectExitDialog } from './components/actions/ExitRehireDialogs';

(globalThis as Record<string, unknown>).document ??= { body: {} };
vi.mock('react-dom', async () => {
  const actual = await vi.importActual<Record<string, unknown>>('react-dom');
  return { ...actual, createPortal: (node: unknown) => node };
});

const HERE = dirname(fileURLToPath(import.meta.url));
const DIALOGS = readFileSync(join(HERE, 'components/actions/ExitRehireDialogs.tsx'), 'utf8');

const employee = {
  id: 'emp-1',
  hiredAt: '2026-03-10T00:00:00.000Z',
  exit: {
    type: 'termination',
    reason: 'left the post',
    effectiveDate: '2026-12-15T00:00:00.000Z',
    eligibleForRehire: true,
    by: null,
  },
  version: 4,
} as unknown as EmployeeDto;

const render = (
  node: JSX.Element,
  {
    locale = 'en',
    permissions = { 'employee.exit': 'organization' },
    seed,
  }: {
    locale?: Locale;
    permissions?: Record<string, string>;
    seed?: (qc: QueryClient) => void;
  } = {},
): string => {
  const qc = new QueryClient();
  seed?.(qc);
  const store = configureStore({
    reducer: { locale: localeSlice.reducer, auth: authSlice.reducer, ui: uiSlice.reducer },
    preloadedState: {
      locale: { locale, dir: (locale === 'ar' ? 'rtl' : 'ltr') as 'rtl' | 'ltr' },
      auth: { me: { id: 'u1', permissions } as unknown as MeDto, status: 'signedIn' as const },
      ui: { theme: 'light' as const, sidebarOpen: false },
    },
  });
  return renderToStaticMarkup(
    <Provider store={store}>
      <QueryClientProvider client={qc}>{node}</QueryClientProvider>
    </Provider>,
  );
};

describe('editing how somebody left', () => {
  it('is offered on the card to a holder of employee.exit, and to nobody else', () => {
    const card = <EmployeeExitCard employee={employee} />;
    expect(render(card, { locale: 'ar' })).toMatch(/<button[^>]*>[^<]*(<[^>]+>)*تعديل/);
    const reader = render(card, { permissions: { 'employee.view': 'organization' } });
    expect(reader).toContain('Termination');
    expect(reader).not.toContain('<button');
    expect(render(<EmployeeExitCard employee={{ ...employee, exit: null }} />)).toBe('');
  });

  it('starts from what is recorded, and takes no day outside the employment', () => {
    const markup = render(<CorrectExitDialog employee={employee} open onClose={vi.fn()} />);
    expect(markup).toMatch(/<option value="termination" selected=""/);
    expect(markup).toContain('value="2026-12-15"');
    expect(markup).toContain('min="2026-03-10"');
    expect(markup).toMatch(/max="\d{4}-\d{2}-\d{2}"/);
    expect(markup).toContain('left the post</textarea>');
    // The day has one name: on the card, in the window and in the history.
    expect(markup).toContain('Exit date');
    expect(render(<EmployeeExitCard employee={employee} />)).toContain('Exit date');
  });

  it('says its refusals in the reader’s words before anything is sent', () => {
    for (const key of [
      'exitCorrection.dateRequired',
      'exitCorrection.future',
      'exitCorrection.beforeHire',
      'exitCorrection.same',
      'reasonRequired',
    ]) {
      expect(DIALOGS).toContain(`'employees.actions.${key}'`);
      for (const locale of ['en', 'ar'] as const) {
        expect(translate(locale, `employees.actions.${key}`)).not.toBe(`employees.actions.${key}`);
      }
    }
  });

  it('leaves what it was and what it became in the history', () => {
    const action = {
      id: 'act-9',
      seq: 9,
      type: 'exitCorrection',
      status: 'applied',
      effectiveDate: '2026-12-30T00:00:00.000Z',
      changes: [
        { field: 'exit.type', from: 'resignation', to: 'termination' },
        {
          field: 'exit.effectiveDate',
          from: '2026-12-15T00:00:00.000Z',
          to: '2026-12-01T00:00:00.000Z',
        },
        { field: 'exit.reason', from: null, to: 'left the post' },
      ],
      reason: null,
      redacted: false,
      attachmentFileId: null,
    } as unknown as EmployeeActionDto;
    const historyOf = (item: EmployeeActionDto): string =>
      render(<ActionHistory employee={employee} />, {
        seed: (qc) =>
          qc.setQueryData(['hr', 'employees', 'actions', 'emp-1', { page: 1, pageSize: 50 }], {
            items: [item],
            meta: { page: 1, pageSize: 50, totalItems: 1, totalPages: 1 },
          }),
      });
    const markup = historyOf(action);
    expect(markup).toContain('Exit edited');
    expect(markup).toContain('Exit type: Resignation → Termination');
    expect(markup).toContain('Exit date: 15 Dec 2026 → 1 Dec 2026');
    expect(markup).toContain('Reason: — → left the post');
    // The exit itself changed nothing: it was the first to say how they left.
    const recorded = {
      ...action,
      type: 'termination',
      changes: [{ field: 'exit.type', from: null, to: 'termination' }],
    } as unknown as EmployeeActionDto;
    expect(historyOf(recorded)).not.toContain('Exit type:');
  });
});
