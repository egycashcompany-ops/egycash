// The leave list's «التواريخ» cell: the range is written in the page's own direction. An Arabic date
// carries right-to-left marks between its parts (U+200F), so a cell forced to `dir="ltr"` reorders
// them into «192026/12/20 → 2026/12/»; left in the page's direction it reads «من ← إلى». Every row
// here is invented.
import { type LeaveRequestDto } from '@ecms/contracts';
import { configureStore } from '@reduxjs/toolkit';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { formatDate } from '../../../../shared/lib/format';
import { localeSlice } from '../../../../store/localeSlice';
import { RequestsTable } from './RequestsTable';

const row = {
  id: 'r-1',
  employeeName: 'أحمد محمود',
  employeeCode: '0010002',
  typeCode: 'SICK',
  startDate: '2026-12-19',
  endDate: '2026-12-20',
  days: 2,
  status: 'pendingManager',
  createdAt: '2026-12-10T08:00:00.000Z',
} as unknown as LeaveRequestDto;

const render = (locale: 'ar' | 'en', over: Partial<LeaveRequestDto> = {}): string => {
  const store = configureStore({ reducer: { locale: localeSlice.reducer } });
  store.dispatch(localeSlice.actions.setLocale(locale));
  return renderToStaticMarkup(
    <Provider store={store}>
      <MemoryRouter>
        <RequestsTable rows={[{ ...row, ...over }]} />
      </MemoryRouter>
    </Provider>,
  );
};

describe('RequestsTable — the dates', () => {
  it('writes the Arabic range in the page direction, start then «←» then end', () => {
    const html = render('ar');
    const from = formatDate(row.startDate, 'ar');
    const to = formatDate(row.endDate, 'ar');
    expect(from).toContain('\u200F');
    expect(html).toContain(`<span class="text-xs">${from} ← ${to}</span>`);
    expect(html).not.toMatch(/dir="ltr"[^>]*>[^<]*\u200F/u);
  });

  it('writes the English range with «→»', () => {
    const html = render('en');
    expect(html).toContain(`${formatDate(row.startDate, 'en')} → ${formatDate(row.endDate, 'en')}`);
  });

  // «يقدر يقدم على أجازة بفترة سابقة عادي (بس تتكتبله كملحوظة)» (owner, 2026-12-23).
  it('notes a request filed after its first day as «فترة سابقة», and no other', () => {
    expect(render('ar', { createdAt: '2026-12-23T08:00:00.000Z' })).toContain('فترة سابقة');
    expect(render('ar', { createdAt: '2026-12-19T08:00:00.000Z' })).not.toContain('فترة سابقة');
    expect(render('ar')).not.toContain('فترة سابقة');
  });
});
