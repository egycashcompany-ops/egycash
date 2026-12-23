// «البديل في الإجازات» — every department beside who names a substitute in it, and what the popup
// saves. Every department and job here is invented.
import {
  HR_SETTINGS_HUB,
  type LeaveSubstituteDepartmentDto,
  type LeaveSubstituteDepartmentsDto,
  type Locale,
} from '@ecms/contracts';
import { configureStore } from '@reduxjs/toolkit';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { translate } from '../../../../platform/localization/i18n';
import { localeSlice } from '../../../../store/localeSlice';
import { SETTINGS_SCREENS } from '../../settings/routes';
import { LeaveSubstitutesPage, canSave, matchesSearch, requestOf } from './LeaveSubstitutesPage';

const row = (over: Partial<LeaveSubstituteDepartmentDto>): LeaveSubstituteDepartmentDto => ({
  departmentCatalogId: 'd-1',
  name: { ar: 'الحسابات', en: 'Accounts' },
  choosers: 'nobody',
  jobTitleIds: [],
  jobs: [
    { id: 'j-1', name: { ar: 'أمين خزينة', en: 'Cashier' } },
    { id: 'j-2', name: { ar: 'محاسب', en: 'Accountant' } },
  ],
  ...over,
});
const some = row({ choosers: 'jobs', jobTitleIds: ['j-2'] });

const kept = vi.hoisted(() => ({ data: undefined as LeaveSubstituteDepartmentsDto | undefined }));
vi.mock('../api/leave-queries', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  useLeaveSubstituteDepartments: () => ({
    data: kept.data,
    isLoading: false,
    isError: false,
    error: null,
    refetch: () => undefined,
  }),
}));

const render = (rows: LeaveSubstituteDepartmentDto[], locale: Locale = 'ar', url = '/'): string => {
  kept.data = { rows };
  const store = configureStore({ reducer: { locale: localeSlice.reducer } });
  store.dispatch(localeSlice.actions.setLocale(locale));
  return renderToStaticMarkup(
    <Provider store={store}>
      <MemoryRouter initialEntries={[url]}>
        <LeaveSubstitutesPage />
      </MemoryRouter>
    </Provider>,
  );
};

describe('«البديل في الإجازات»', () => {
  it('is a tab of «الإعدادات», on the key that sets the leave types', () => {
    const tab = HR_SETTINGS_HUB.tabs.find((t) => t.key === 'leave-substitutes');
    expect(tab?.permission).toBe('leave.manageTypes');
    expect(SETTINGS_SCREENS['leave-substitutes']).toBe(LeaveSubstitutesPage);
  });

  it('says beside each department who names a substitute: nobody, everybody, or the chosen jobs', () => {
    const html = render([
      row({}),
      row({ departmentCatalogId: 'd-2', choosers: 'everybody' }),
      row({ departmentCatalogId: 'd-3', choosers: 'jobs', jobTitleIds: ['j-2', 'j-1'] }),
    ]);
    expect(html).toContain('—');
    expect(html).toContain('الإدارة كلها');
    expect(html).toContain('أمين خزينة، محاسب');
    expect(render([some], 'en')).toContain('Accountant');
  });

  it('finds a department by its name or its chosen jobs', () => {
    expect(matchesSearch(some, 'ar', 'الحسابات')).toBe(true);
    expect(matchesSearch(some, 'ar', 'محاسب')).toBe(true);
    // A job of the department that names no substitute is not what the row says.
    expect(matchesSearch(some, 'ar', 'خزينة')).toBe(false);
    expect(render([some], 'ar', '/?q=zzz')).toContain(translate('ar', 'leave.substitutes.noMatch'));
    expect(render([])).toContain(translate('ar', 'leave.substitutes.empty'));
  });
});

describe('the popup', () => {
  it('sends the jobs only with particular jobs', () => {
    expect(requestOf('jobs', ['j-1'])).toEqual({ choosers: 'jobs', jobTitleIds: ['j-1'] });
    expect(requestOf('everybody', ['j-1'])).toEqual({ choosers: 'everybody', jobTitleIds: [] });
  });

  it('saves only a change, and never particular jobs with none chosen', () => {
    expect(canSave(row({}), 'nobody', [])).toBe(false);
    expect(canSave(row({}), 'everybody', [])).toBe(true);
    expect(canSave(row({}), 'jobs', [])).toBe(false);
    expect(canSave(some, 'jobs', ['j-2'])).toBe(false);
    expect(canSave(some, 'jobs', ['j-1', 'j-2'])).toBe(true);
    expect(canSave(some, 'nobody', ['j-2'])).toBe(true);
  });
});
