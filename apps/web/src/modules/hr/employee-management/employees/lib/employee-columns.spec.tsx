// The column order is the request, so it is the assertion.
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { type EmployeeDto } from '@ecms/contracts';
import { localeSlice } from '../../../../../store/localeSlice';
import { translate } from '../../../../../platform/localization/i18n';
import { EMPLOYEE_COLUMN_ORDER, employeeColumns } from './employee-columns';

const t = (key: string): string => key;
const columns = employeeColumns(t, 'ar');

const employee = (placement: Partial<EmployeeDto['placement']> = {}): EmployeeDto =>
  ({
    id: 'e1',
    code: '0910004',
    status: 'active',
    personal: { fullNameAr: 'أحمد محمد' },
    hiredAt: '2019-03-01T00:00:00.000Z',
    employment: { branchId: 'b' },
    placement: {
      branch: { id: 'b', code: '010', name: { ar: 'المهندسين', en: 'Mohandessin' } },
      operatingBranch: { id: 'b', code: '010', name: { ar: 'المهندسين', en: 'Mohandessin' } },
      department: { id: 'd', code: 'DEP-0001', name: { ar: 'العمليات', en: 'Operations' } },
      section: null,
      jobTitle: { id: 'j', code: 'JOB-0001', name: { ar: 'سائق', en: 'Driver' } },
      ...placement,
    },
  }) as unknown as EmployeeDto;

describe('the employees list columns', () => {
  it('are, in order: code, name, appointment branch, operating branch, department, section, job title, account, activation, ID card, hire date, status', () => {
    expect(columns.map((c) => c.key)).toEqual([...EMPLOYEE_COLUMN_ORDER]);
    // «قبل الكارنيه»: the owner named the place.
    expect(EMPLOYEE_COLUMN_ORDER.slice(7, 10)).toEqual(['account', 'activation', 'idCard']);
  });

  it('no longer carry the hiring origin', () => {
    expect(columns.map((c) => c.key)).not.toContain('origin');
  });

  it('name a unit in the reader’s language', () => {
    const branch = columns.find((c) => c.key === 'branch');
    expect(renderToStaticMarkup(<>{branch?.render(employee(), 0)}</>)).toContain('المهندسين');
    const en = employeeColumns(t, 'en').find((c) => c.key === 'branch');
    expect(renderToStaticMarkup(<>{en?.render(employee(), 0)}</>)).toContain('Mohandessin');
  });

  /** «فرع التشغيل» names a branch only while the person works away from their appointment. */
  it('name the operating branch only for a seconded person', () => {
    const operating = columns.find((c) => c.key === 'operatingBranch');
    const same = renderToStaticMarkup(<>{operating?.render(employee(), 0)}</>);
    expect(same).toContain('employees.placement.sameAsAppointment');
    const seconded = employee({
      operatingBranch: { id: 'm', code: '020', name: { ar: 'المعادي', en: 'Maadi' } },
    });
    expect(renderToStaticMarkup(<>{operating?.render(seconded, 0)}</>)).toContain('المعادي');
  });

  /** 7% of the workforce has no section; the cell says so quietly rather than breaking. */
  it('show a dash for an unresolved or absent unit', () => {
    const section = columns.find((c) => c.key === 'section');
    expect(renderToStaticMarkup(<>{section?.render(employee(), 0)}</>)).toContain('—');
  });

  /** «تعرفنى الراجل دا ليه حساب ومفعل ولا لأ» — two questions, answered apart. */
  it('say who has an account, and who activated it', () => {
    const store = configureStore({
      reducer: { locale: localeSlice.reducer },
      preloadedState: { locale: { locale: 'ar' as const, dir: 'rtl' as const } },
    });
    const cells = (over: Pick<EmployeeDto, 'account'>): string[] =>
      ['account', 'activation'].map((key) =>
        renderToStaticMarkup(
          <Provider store={store}>
            {columns.find((c) => c.key === key)?.render({ ...employee(), ...over }, 0)}
          </Provider>,
        ),
      );
    const ar = (key: string): string => translate('ar', key);

    const [none, nothing] = cells({ account: { state: 'noAccount', accountStatus: null } });
    expect(none).toContain(ar('employees.accountState.noAccount'));
    expect(nothing).toContain('—');

    const [has, waiting] = cells({ account: { state: 'notActivated', accountStatus: 'expired' } });
    expect(has).toContain(ar('employees.accountState.hasAccount'));
    expect(waiting).toContain(ar('employees.accountState.notActivated'));
    expect(waiting).toContain(ar('employees.account.status.expired'));

    const [, active] = cells({ account: { state: 'activated', accountStatus: 'activated' } });
    expect(active).toContain(ar('employees.account.status.activated'));
    expect(active).toContain('emerald');

    // Suspended was activated, and does not open: said, and not in green.
    const [, suspended] = cells({ account: { state: 'activated', accountStatus: 'locked' } });
    expect(suspended).toContain(ar('employees.account.status.activated'));
    expect(suspended).toContain(ar('employees.account.status.locked'));
    expect(suspended).not.toContain('emerald');

    // An answer that does not carry it claims neither.
    for (const cell of cells({})) expect(cell).toContain('—');
  });

  it('keep code, ID card prints and hire date sortable, and nothing derived sortable', () => {
    const sortable = columns.filter((c) => c.sortable === true).map((c) => c.key);
    expect(sortable).toEqual(['code', 'idCard', 'hiredAt']);
  });

  /** «الأكثر طباعة» — the ID card column sorts on the server's print counter, not on its own key. */
  it('sort the ID card column on how many times it was printed', () => {
    expect(columns.find((c) => c.key === 'idCard')?.sortKey).toBe('idCard.receivedCount');
  });
});
