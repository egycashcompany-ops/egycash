// «مواعيد العمل غير مفعّلة حاليًا» — on the pages that set hours nobody is measured against for now:
// shifts, their assignment and the departments' working hours. What is set there is kept, and
// applies again when working times are switched on, so the pages stay and say so. Said only once the
// server has answered: a sentence that states a fact does not go by the figures' default.
import { useT } from '../../../../platform/localization/useT';
import { useWorkingTimes } from '../api/attendance-queries';

export const WorkingTimesNotice = (): JSX.Element | null => {
  const t = useT();
  if (useWorkingTimes().data?.enabled !== false) return null;
  return (
    <p
      role="status"
      className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200"
    >
      {t('attendance.workingTimes.off')}
    </p>
  );
};
