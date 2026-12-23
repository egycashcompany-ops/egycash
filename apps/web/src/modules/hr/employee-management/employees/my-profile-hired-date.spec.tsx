// «ملفي» writes «تاريخ التعيين» as a date in the reader's language, never as the value the API sends
// («2021-11-08T00:00:00.000Z», reported by the owner on 2026-12-23).
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { type EmployeeDto, type Locale, type MeDto } from '@ecms/contracts';
import { localeSlice } from '../../../../store/localeSlice';
import { authSlice } from '../../../../store/authSlice';
import { translate } from '../../../../platform/localization/i18n';
import { detailKey } from '../../../../shared/lib/query-keys';
import { formatDate } from '../../../../shared/lib/format';
import { MyProfilePage } from './pages/MyProfilePage';

const HIRED_AT = '2021-11-08T00:00:00.000Z';

const EMPLOYEE = {
  id: 'e-1',
  code: 'EMP-0007',
  status: 'active',
  hiredAt: HIRED_AT,
  compensationVisible: false,
  personal: {
    fullNameAr: 'سارة أحمد',
    fullNameEn: 'Sara Ahmed',
    nationalIdMasked: null,
    birthDate: '1990-05-02T00:00:00.000Z',
    gender: null,
    nationality: 'EG',
    placeOfBirth: null,
    maritalStatus: null,
    religion: null,
    nationalIdExpiry: null,
    dependentsCount: null,
    contact: { primaryPhone: '01000000000' },
    officialAddress: null,
    currentAddress: null,
    military: null,
    education: null,
    experience: [],
    drivingLicenses: [],
    certifications: [],
    references: [],
  },
  employment: {
    branchId: 'b-1',
    managerId: null,
    employmentType: 'fullTime',
    salary: null,
    probationMonths: 3,
    startDate: '2021-11-10T00:00:00.000Z',
    allowances: [],
    benefits: [],
  },
  placement: {
    jobTitle: null,
    department: null,
    section: null,
    branch: null,
    operatingBranch: null,
  },
} as unknown as EmployeeDto;

const page = (locale: Locale): string => {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity, refetchOnMount: false } },
  });
  qc.setQueryData(detailKey('hr', 'employees', 'me'), EMPLOYEE);
  const store = configureStore({
    reducer: { locale: localeSlice.reducer, auth: authSlice.reducer },
    preloadedState: {
      locale: { locale, dir: locale === 'ar' ? ('rtl' as const) : ('ltr' as const) },
      auth: {
        me: { id: 'u-1', employeeId: 'e-1', permissions: {} } as unknown as MeDto,
        status: 'signedIn' as const,
      },
    },
  });
  return renderToStaticMarkup(
    <Provider store={store}>
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <MyProfilePage />
        </MemoryRouter>
      </QueryClientProvider>
    </Provider>,
  );
};

describe('the hire date on «ملفي»', () => {
  it.each(['ar', 'en'] as const)('is a date in the reader’s language (%s)', (locale) => {
    const html = page(locale);
    const label = translate(locale, 'employees.detail.hiredAt');
    const value = html.slice(html.indexOf(label)).match(/<dd[^>]*>([^<]*)<\/dd>/)?.[1];
    expect(value).toBe(formatDate(HIRED_AT, locale));
  });

  it.each(['ar', 'en'] as const)(
    'no value on the page is the raw one the API sends (%s)',
    (locale) => {
      expect(page(locale)).not.toMatch(/\d{4}-\d{2}-\d{2}T/);
    },
  );
});
