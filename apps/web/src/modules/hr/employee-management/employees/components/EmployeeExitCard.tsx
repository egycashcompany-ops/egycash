// «انتهاء الخدمة» on the profile of somebody who has left, with «تعديل» for whoever may record an exit
// (owner, 2026-12-30: «يعدل السبب والنوع والتاريخ»).
import { useState } from 'react';
import { type EmployeeDto, type Locale } from '@ecms/contracts';
import { useT } from '../../../../../platform/localization/useT';
import { Can } from '../../../../../platform/rbac/Can';
import { useAppSelector } from '../../../../../store';
import { Button } from '../../../../../shared/ui/Button';
import { Card, CardBody, CardHeader } from '../../../../../shared/ui/Card';
import { formatDate } from '../../../../../shared/lib/format';
import { CorrectExitDialog } from './actions/ExitRehireDialogs';

export const EmployeeExitCard = ({ employee }: { employee: EmployeeDto }): JSX.Element | null => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const [editing, setEditing] = useState(false);
  const { exit } = employee;
  if (exit === null) return null;

  const facts: { label: string; value: string }[] = [
    { label: t('employees.actions.exit.type'), value: t(`employees.exitType.${exit.type}`) },
    { label: t('employees.actions.effectiveDate'), value: formatDate(exit.effectiveDate, locale) },
    { label: t('employees.actions.reason'), value: exit.reason ?? '—' },
    {
      label: t('employees.actions.exit.eligibleForRehire'),
      value: exit.eligibleForRehire ? t('common.yes') : t('common.no'),
    },
  ];

  return (
    <Card>
      <CardHeader
        title={t('employees.exit.title')}
        actions={
          <Can permission="employee.exit">
            <Button variant="secondary" onClick={() => setEditing(true)}>
              {t('common.edit')}
            </Button>
          </Can>
        }
      />
      <CardBody>
        <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {facts.map(({ label, value }) => (
            <div key={label}>
              <dt className="text-xs text-slate-400">{label}</dt>
              <dd className="mt-0.5 text-sm">{value}</dd>
            </div>
          ))}
        </dl>
      </CardBody>
      {/* Mounted only while open, so it starts from the exit as it is now. */}
      {editing && <CorrectExitDialog employee={employee} open onClose={() => setEditing(false)} />}
    </Card>
  );
};
