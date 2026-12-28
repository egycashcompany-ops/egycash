// Everything the register knows about the person a licence belongs to «بيانات صاحب الرخصة».
//
// The owner asked for it in as many words (2026-12-28): «عاوز اعرض ليهم كل حاجتهم مش اسم بس او كود
// بس». A licence row prints the holder's name and code, which is enough to know WHOSE licence it is
// and not enough to answer anything about him — and the question he actually has is about the
// people who have LEFT: «لو عاوز ارجع استفسر او اشوف معلومات عن حد فيهم».
//
// NOTHING NEW IS FETCHED OR STORED. `GET /security/employees/:employeeId` already serves this
// person, `SecurityEmployeesPage` already prints every one of these facts as a column, and every
// label below is that page's own translation key. This is the same data at a different altitude:
// one person, reachable from the licence instead of found by searching another screen for his code.
//
// A LEAVER IS THE POINT, not an edge case. 1 134 of the 2 985 people on file have left, and the
// register is read-only by design (`security-api.ts`: «a person is changed in HR, never from
// here»), so showing a man who no longer works here costs nothing and loses nothing.
//
// THE NATIONAL ID STAYS MASKED unless the reader's own grant unmasked it: `nationalIdUnmasked` is
// the server having decided that, and this dialog never second-guesses it.
import { type JSX, type ReactNode } from 'react';
import { type Locale, type SecurityEmployeeDto } from '@ecms/contracts';
import { useAppSelector } from '../../../store';
import { useT } from '../../../platform/localization/useT';
import { Dialog } from '../../../shared/ui/Dialog';
import { Button } from '../../../shared/ui/Button';
import { localized } from '../../../shared/lib/format';
import { securityDate } from '../lib/security-date';
import { SecurityStatusBadge } from './SecurityStatusBadge';
import {
  useSecurityBranchOptions,
  useSecurityDepartmentOptions,
  useSecurityEmployee,
  useSecurityJobTitleOptions,
} from '../api/security-queries';

const DASH = '—';

/** One fact, with its label, laid out so a long Arabic value wraps under its own heading. */
const Fact = ({ label, children }: { label: string; children: ReactNode }): JSX.Element => (
  <div className="min-w-0">
    <dt className="text-xs text-slate-500 dark:text-slate-400">{label}</dt>
    <dd className="mt-0.5 break-words text-sm text-slate-900 dark:text-slate-100">{children}</dd>
  </div>
);

export const HolderDetailsDialog = ({
  open,
  onClose,
  employeeId,
  /** Printed while the person loads, and if HR can no longer name them at all. */
  fallbackCode,
}: {
  open: boolean;
  onClose: () => void;
  employeeId: string | null;
  fallbackCode?: string | undefined;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const person = useSecurityEmployee(employeeId ?? '', open && employeeId !== null);
  const branches = useSecurityBranchOptions();
  const departments = useSecurityDepartmentOptions();
  const jobTitles = useSecurityJobTitleOptions();

  const nameOf = (
    options: { data?: readonly { id: string; name: { ar: string; en: string } }[] | undefined },
    id: string | null,
  ): string => {
    if (id === null) return DASH;
    const found = (options.data ?? []).find((option) => option.id === id);
    return found === undefined ? DASH : localized(found.name, locale);
  };

  const row: SecurityEmployeeDto | undefined = person.data;

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={t('security.holderDetails.title')}
      {...(() => {
        const subtitle = row?.fullNameAr ?? fallbackCode;
        return subtitle === undefined ? {} : { description: subtitle };
      })()}
      size="lg"
      footer={
        <Button variant="secondary" onClick={onClose}>
          {t('common.close')}
        </Button>
      }
    >
      {person.isPending ? (
        <p className="text-sm text-slate-500">{t('common.loading')}</p>
      ) : row === undefined ? (
        // HR has no record under this id any more. The code is still the truth of the licence row.
        <p className="text-sm text-slate-500">
          {t('security.holderDetails.notFound')}
          {fallbackCode === undefined ? '' : ` — ${fallbackCode}`}
        </p>
      ) : (
        <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Fact label={t('security.employees.columns.name')}>{row.fullNameAr}</Fact>
          <Fact label={t('security.employees.columns.code')}>
            <span className="font-mono text-xs" dir="ltr">
              {row.code}
            </span>
          </Fact>
          <Fact label={t('security.employees.columns.status')}>
            <SecurityStatusBadge status={row.status} />
          </Fact>
          <Fact label={t('security.employees.columns.branch')}>
            {nameOf(branches, row.branchId)}
          </Fact>
          <Fact label={t('security.employees.columns.department')}>
            {nameOf(departments, row.departmentId)}
          </Fact>
          <Fact label={t('security.employees.columns.jobTitle')}>
            {nameOf(jobTitles, row.jobTitleId)}
          </Fact>
          <Fact label={t('security.employees.columns.nationalId')}>
            <span className="font-mono text-xs" dir="ltr">
              {row.nationalId ?? DASH}
            </span>
            {row.nationalId !== null && !row.nationalIdUnmasked ? (
              <span className="ms-2 text-xs text-slate-400">
                {t('security.employees.nationalIdMaskedHint')}
              </span>
            ) : null}
          </Fact>
          <Fact label={t('security.employees.columns.birthDate')}>
            {row.birthDate === null ? DASH : securityDate(row.birthDate)}
          </Fact>
          <Fact label={t('security.employees.columns.hiredAt')}>
            {row.hiredAt === null ? DASH : securityDate(row.hiredAt)}
          </Fact>
          <Fact label={t('security.employees.columns.education')}>
            {row.educationLevel === null ? DASH : t(`applicants.education.${row.educationLevel}`)}
          </Fact>
          <Fact label={t('security.employees.columns.military')}>
            {row.militaryStatus === null ? DASH : t(`applicants.military.${row.militaryStatus}`)}
          </Fact>
          <div className="sm:col-span-2">
            <Fact label={t('security.employees.columns.address')}>{row.address ?? DASH}</Fact>
          </div>
        </dl>
      )}
    </Dialog>
  );
};
