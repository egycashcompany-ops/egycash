// The way to the punch corrections waiting for a direct manager, on the pages a manager already has: the
// sidebar offers that queue to HR alone, whose key opens its other tabs. Drawn only while something waits:
// a group's officer opens the same pages and decides no corrections.
import { Link } from 'react-router-dom';
import { useT } from '../../../../platform/localization/useT';

export const CorrectionsShortcut = ({ waiting }: { waiting: number }): JSX.Element | null => {
  const t = useT();
  if (waiting === 0) return null;
  return (
    <div className="mb-4 flex flex-wrap gap-2">
      <Link
        to="/attendance/regularizations"
        className="rounded-full border border-slate-200 px-3 py-1 text-sm text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
      >
        {t('attendance.queue.shortcutWaiting', { n: waiting })}
      </Link>
    </div>
  );
};
