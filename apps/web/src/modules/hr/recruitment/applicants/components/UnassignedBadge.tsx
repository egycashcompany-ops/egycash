// «غير مُسنَد إلى فرع» — the mark on a candidate no branch has picked up yet.
//
// A candidate who applies on the public page picks no branch, because the form has nothing to pick:
// they arrive filed nowhere and wait for HR to place them during screening. Until the read fix those
// candidates were invisible to every branch-scoped recruiter; now they are visible to all of them,
// which makes «nobody owns this one yet» a thing the row has to SAY. Otherwise the same candidate
// appears on several recruiters' dashboards looking exactly like their own work.
//
// Its own component so it can be rendered in a test in both languages, rather than living inline in
// a page that needs a router and a query client before it will render at all.
import { type JSX } from 'react';
import { useT } from '../../../../../platform/localization/useT';

export interface UnassignedBadgeProps {
  /** The candidate's branch. Anything other than `null` means somebody owns them: no mark. */
  branchId: string | null;
  /** How they reached us — `web` is the public Apply page, and worth naming on the mark. */
  intakeChannel: string;
}

export const UnassignedBadge = ({ branchId, intakeChannel }: UnassignedBadgeProps): JSX.Element | null => {
  const t = useT();
  if (branchId !== null) return null;
  return (
    <span
      data-testid="applicant-unassigned"
      title={t('applicants.unassigned.hint')}
      className="mt-1 inline-flex items-center rounded-full bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-800 ring-1 ring-inset ring-amber-200 dark:bg-amber-950/40 dark:text-amber-200 dark:ring-amber-900"
    >
      {t(intakeChannel === 'web' ? 'applicants.unassigned.viaLink' : 'applicants.unassigned.mark')}
    </span>
  );
};
