// The registry's columns, as a pure function of the translator and locale — so the ORDER, which
// is what this screen's readers actually asked for, can be pinned by a test without mounting the
// page.
//
// Identity first (code, name), then where the person is (site → department → section → job), then
// when they came, and status LAST — the reader asked for it at the end, where the coloured badge
// closes the row rather than opening it. Origin is gone: whether somebody was hired through
// recruitment or registered directly is a fact about the hiring process, not about the person,
// and it earned its width on no reader's screen. The login's two answers stand before the ID card,
// which is where the owner asked for them (2026-12-28).
import { type ReactNode } from 'react';
import { type EmployeeDto, type EmployeePlacementUnitDto, type Locale } from '@ecms/contracts';
import { type Column } from '../../../../../shared/ui/DataTable';
import { formatDate } from '../../../../../shared/lib/format';
import { AccountActivation, AccountBadge } from '../components/AccountState';
import { EmployeeStatusBadge } from '../components/EmployeeStatusBadge';
import { IdCardStatusButton } from '../id-card/IdCardStatusButton';

type Translate = (key: string, params?: Record<string, string | number>) => string;

const DASH = <span className="text-slate-400">—</span>;

/** A unit's name in the reader's language; a dash when the reference did not resolve. */
const unitName = (unit: EmployeePlacementUnitDto | null, locale: Locale): ReactNode =>
  unit === null ? DASH : unit.name[locale];

export const EMPLOYEE_COLUMN_ORDER = [
  'code',
  'name',
  'branch',
  'operatingBranch',
  'department',
  'section',
  'jobTitle',
  'account',
  'activation',
  'idCard',
  'hiredAt',
  'status',
] as const;

/**
 * `onIdCard` opens the person's company ID card. The column sorts on how many cards the person
 * received («الأكثر استلاماً»), the server's `idCard.receivedCount` — printing alone never counts.
 */
export const employeeColumns = (
  t: Translate,
  locale: Locale,
  onIdCard: (e: EmployeeDto) => void = () => undefined,
): Column<EmployeeDto>[] => [
  {
    key: 'code',
    header: t('employees.columns.code'),
    sortable: true,
    render: (e) => (
      <span className="font-mono text-xs" dir="ltr">
        {e.code}
      </span>
    ),
  },
  {
    key: 'name',
    header: t('employees.columns.name'),
    render: (e) => <span>{e.personal.fullNameAr}</span>,
  },
  {
    key: 'branch',
    header: t('employees.columns.branch'),
    render: (e) => unitName(e.placement.branch, locale),
  },
  {
    // «فرع التشغيل»: named only while it differs from the appointment branch beside it.
    key: 'operatingBranch',
    header: t('employees.columns.operatingBranch'),
    render: (e) =>
      e.placement.operatingBranch === null || e.placement.operatingBranch.id === e.employment.branchId ? (
        <span className="text-slate-400">{t('employees.placement.sameAsAppointment')}</span>
      ) : (
        unitName(e.placement.operatingBranch, locale)
      ),
  },
  {
    key: 'department',
    header: t('employees.columns.department'),
    render: (e) => unitName(e.placement.department, locale),
  },
  {
    key: 'section',
    header: t('employees.columns.section'),
    render: (e) => unitName(e.placement.section, locale),
  },
  {
    key: 'jobTitle',
    header: t('employees.columns.jobTitle'),
    render: (e) => unitName(e.placement.jobTitle, locale),
  },
  {
    // «ليه حساب ومفعل ولا لأ»: two questions, two columns. Nobody without an account can have
    // activated one, so the second is a dash for them.
    key: 'account',
    header: t('employees.columns.account'),
    render: (e) => (e.account === undefined ? DASH : <AccountBadge account={e.account} />),
  },
  {
    key: 'activation',
    header: t('employees.columns.activation'),
    render: (e) =>
      e.account === undefined || e.account.state === 'noAccount' ? (
        DASH
      ) : (
        <AccountActivation account={e.account} />
      ),
  },
  {
    key: 'idCard',
    header: t('employees.columns.idCard'),
    sortable: true,
    sortKey: 'idCard.receivedCount',
    align: 'center',
    render: (e) => <IdCardStatusButton employee={e} onOpen={() => onIdCard(e)} />,
  },
  {
    key: 'hiredAt',
    header: t('employees.columns.hired'),
    sortable: true,
    render: (e) => formatDate(e.hiredAt, locale),
  },
  {
    key: 'status',
    header: t('employees.columns.status'),
    // One line: the account's chips keep theirs, and would break this one to make their room.
    className: 'whitespace-nowrap',
    render: (e) => <EmployeeStatusBadge status={e.status} />,
  },
];
