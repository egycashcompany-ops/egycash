// Overtime approval (D5) — a QUANTITY release, never a valuation. The dialog offers a number of
// minutes bounded by what the engine derived; the server holds the same ceiling and refuses a
// frozen day outright. There is no rate, no multiplier and no total anywhere in this component,
// because Attendance does not know what a minute costs (§1).
import { useState } from 'react';
import { type AttendanceDayDto, type Locale } from '@ecms/contracts';
import { useT } from '../../../../platform/localization/useT';
import { useAppSelector } from '../../../../store';
import { Button } from '../../../../shared/ui';
import { Dialog } from '../../../../shared/ui/Dialog';
import { Field, Input } from '../../../../shared/ui/form';
import { useApproveOvertime } from '../api/attendance-queries';
import { formatMinutes } from './minutes';

export const OvertimeApprovalDialog = ({
  day,
  onClose,
}: {
  day: AttendanceDayDto;
  onClose: () => void;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const approve = useApproveOvertime();
  const [minutes, setMinutes] = useState(String(day.approvedOvertimeMinutes));

  // The server's ceiling: what was approved before working times were switched off, on a day nothing
  // is derived for any more, can be lowered and not raised.
  const ceiling = Math.max(day.overtimeMinutes, day.approvedOvertimeMinutes);
  const lowerOnly = day.approvedOvertimeMinutes > day.overtimeMinutes;
  const parsed = Number(minutes);
  const invalid = Number.isNaN(parsed) || parsed < 0 || parsed > ceiling;

  const submit = (): void => {
    if (invalid) return;
    approve.mutate(
      { id: day.id, body: { approvedMinutes: parsed, version: day.version } },
      { onSuccess: onClose },
    );
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title={t('attendance.overtime.title')}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button onClick={submit} loading={approve.isPending} disabled={invalid}>
            {t('attendance.overtime.approve')}
          </Button>
        </div>
      }
    >
      <div className="space-y-3">
        <p className="text-sm text-slate-600 dark:text-slate-300">
          {t(lowerOnly ? 'attendance.overtime.lowerOnly' : 'attendance.overtime.derived', {
            minutes: formatMinutes(ceiling, locale),
          })}
        </p>
        <Field label={t('attendance.overtime.minutes')}>
          <Input
            type="number"
            min={0}
            max={ceiling}
            value={minutes}
            onChange={(e) => setMinutes(e.target.value)}
            aria-label={t('attendance.overtime.minutes')}
          />
        </Field>
        {invalid && (
          <p role="alert" className="text-sm text-red-600">
            {t(lowerOnly ? 'attendance.overtime.lowerCeiling' : 'attendance.overtime.ceiling')}
          </p>
        )}
        {approve.isError && (
          <p role="alert" className="text-sm text-red-600">
            {(approve.error as Error).message}
          </p>
        )}
      </div>
    </Dialog>
  );
};
