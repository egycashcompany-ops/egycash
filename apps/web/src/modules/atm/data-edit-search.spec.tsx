// «تعديل البيانات»'s machine search box as the API takes it (2026-12 DB review, DB-8): the server
// trims the machine list's `search` and refuses one longer than 100 characters. The box's text is
// the remembered `q`, so a longer paste sent as it is would replay that refusal every time the page
// opened. The page sends it trimmed and capped, as «سجل الماكينات» does (RegisterPage.tsx), and the
// box takes no more than that. Rendered from a pre-filled query cache, as data-edit-gating.spec.tsx
// renders the page: a row on screen proves the list asked under exactly that key.
//
// Every code and name below is synthetic.
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { type AtmMachineDto, type Locale, type MeDto, type Paginated } from '@ecms/contracts';
import { localeSlice } from '../../store/localeSlice';
import { authSlice } from '../../store/authSlice';
import { uiSlice } from '../../store/uiSlice';
import { translate } from '../../platform/localization/i18n';
import { listKey } from '../../shared/lib/query-keys';
import { DataEditPage } from './pages/DataEditPage';

const STAMP = '2026-01-12T08:00:00.000Z';

const MACHINE: AtmMachineDto = {
  id: '650000000000000000000b01',
  branchId: '650000000000000000000104',
  bankName: 'SYN BANK',
  machineCode: '99990001',
  name: 'Synthetic ATM 01',
  zone: '',
  area: 'SYN AREA NORTH',
  isActive: true,
  version: 1,
  createdAt: STAMP,
  updatedAt: STAMP,
};

const page = (rows: AtmMachineDto[]): Paginated<AtmMachineDto> => ({
  items: rows,
  meta: { page: 1, pageSize: 25, totalItems: rows.length, totalPages: 1 },
});

const store = () =>
  configureStore({
    reducer: { locale: localeSlice.reducer, auth: authSlice.reducer, ui: uiSlice.reducer },
    preloadedState: {
      locale: { locale: 'ar' as Locale, dir: 'rtl' as const },
      auth: {
        me: { id: 'u1', permissions: { 'atmMachine.view': 'organization' } } as unknown as MeDto,
        status: 'signedIn' as const,
      },
      ui: { theme: 'light' as const, sidebarOpen: false },
    },
  });

/** The machines tab at `?q=<typed>`, its list answered only for the search sent as `sent`. */
const renderWith = (typed: string, sent: string | undefined): string => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  qc.setQueryData(
    listKey('atm', 'machines', {
      page: 1,
      pageSize: 25,
      sortBy: 'machineCode',
      sortDir: 'asc',
      ...(sent === undefined ? {} : { search: sent }),
    }),
    page([MACHINE]),
  );
  return renderToStaticMarkup(
    <Provider store={store()}>
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={[`/atm/data-edit?q=${encodeURIComponent(typed)}`]}>
          <DataEditPage />
        </MemoryRouter>
      </QueryClientProvider>
    </Provider>,
  );
};

/** The opening tag of the machine search box. */
const searchBox = (markup: string): string =>
  new RegExp(
    `<input[^>]*aria-label="${translate('ar', 'atm.dataEdit.searchMachines')}"[^>]*>`,
  ).exec(markup)?.[0] ?? '';

describe('the machine search box', () => {
  it('sends a remembered search trimmed, as typed otherwise', () => {
    expect(renderWith('  SYN ATM ', 'SYN ATM')).toContain(MACHINE.machineCode);
  });

  it('sends no more than the 100 characters the API takes', () => {
    const pasted = ` ${'x'.repeat(120)} `;
    expect(renderWith(pasted, 'x'.repeat(100))).toContain(MACHINE.machineCode);
    // Asked under the whole paste, the list would have nothing to show.
    expect(renderWith(pasted, pasted)).not.toContain(MACHINE.machineCode);
  });

  it('sends no search for spaces alone', () => {
    expect(renderWith('   ', undefined)).toContain(MACHINE.machineCode);
  });

  it('takes no more than 100 characters', () => {
    const box = searchBox(renderWith('', undefined));
    expect(box).not.toBe('');
    expect(box).toContain('maxLength="100"');
  });
});
