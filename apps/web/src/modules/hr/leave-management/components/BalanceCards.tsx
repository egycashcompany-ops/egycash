// Balance cards per banked type (My Leave + the profile Leave tab + HR balances view).
import { type ReactNode } from 'react';
import { type LeaveBalanceDto } from '@ecms/contracts';
import { useT } from '../../../../platform/localization/useT';
import { Card, CardBody, ErrorState } from '../../../../shared/ui';
import { useEmployeeLeaveBalances } from '../api/leave-queries';
import { typeLabel } from './typeLabel';
import { useReaderNumeral } from '../../../../shared/lib/figure-scope';

export const BalanceCards = ({
  employeeId,
  year,
  note,
}: {
  employeeId: string;
  year?: number;
  /** A line under one balance's figures: what the reader's own proposal would leave of it. */
  note?: (balance: LeaveBalanceDto) => ReactNode;
}): JSX.Element => {
  const t = useT();
  const numeral = useReaderNumeral();
  const { data, isError, error, refetch } = useEmployeeLeaveBalances(employeeId, year);
  if (isError) {
    return <ErrorState error={error} onRetry={() => void refetch()} />;
  }
  const rows: LeaveBalanceDto[] = data ?? [];
  if (rows.length === 0) {
    return <p className="text-sm text-slate-500">{t('leave.balances.none')}</p>;
  }
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {rows.map((b) => (
        <Card key={`${b.typeId}:${String(b.year)}`}>
          <CardBody>
            <div className="flex items-baseline justify-between">
              <span className="text-sm font-medium">{typeLabel(t, b.typeCode)}</span>
              <span className="text-xs text-slate-500">{numeral(b.year)}</span>
            </div>
            <div className="mt-2 text-2xl font-semibold">
              {numeral(b.available)}
              <span className="ms-1 text-xs font-normal text-slate-500">{t('leave.balances.days')}</span>
            </div>
            <div className="mt-1 flex flex-wrap gap-3 text-xs text-slate-500">
              <span>{t('leave.balances.granted')}: {numeral(b.granted + b.carriedOver + b.adjusted)}</span>
              <span>{t('leave.balances.reserved')}: {numeral(b.reserved)}</span>
              <span>{t('leave.balances.consumed')}: {numeral(b.consumed)}</span>
            </div>
            {note?.(b)}
          </CardBody>
        </Card>
      ))}
    </div>
  );
};
