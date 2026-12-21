// The column order is the request, so it is the assertion.
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { type EmployeeDto } from '@ecms/contracts';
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
  it('are, in order: code, name, appointment branch, operating branch, department, section, job title, ID card, hire date, status', () => {
    expect(columns.map((c) => c.key)).toEqual([...EMPLOYEE_COLUMN_ORDER]);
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

  it('keep code, ID card prints and hire date sortable, and nothing derived sortable', () => {
    const sortable = columns.filter((c) => c.sortable === true).map((c) => c.key);
    expect(sortable).toEqual(['code', 'idCard', 'hiredAt']);
  });

  /** «الأكثر طباعة» — the ID card column sorts on the server's print counter, not on its own key. */
  it('sort the ID card column on how many times it was printed', () => {
    expect(columns.find((c) => c.key === 'idCard')?.sortKey).toBe('idCard.receivedCount');
  });
});
