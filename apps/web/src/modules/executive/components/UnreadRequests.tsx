// Said above a list of requests that may be short: a module could not be asked, and a list that
// says nothing would read as «there is nothing else».
import { useT } from '../../../platform/localization/useT';

export const UnreadRequests = (): JSX.Element => {
  const t = useT();
  return (
    <p
      role="status"
      className="mb-4 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:bg-amber-950/40 dark:text-amber-300"
    >
      {t('executive.decisions.unavailable')}
    </p>
  );
};
