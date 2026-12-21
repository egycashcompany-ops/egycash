// «مرفوض سابقًا» / «سبق له التقديم» — the mark on an applicant who applied before.
//
// It never claims more than is known. The old sheet has names and nothing else, so a same-name row
// reads «قد يكون», and only the same national ID — or HR saying so — reads as a fact.
import { type ApplicationHistorySummaryDto } from '@ecms/contracts';
import { useT } from '../../../../../platform/localization/useT';
import { Badge, type Tone } from '../../../../../shared/ui/Badge';

type Mark = 'rejected' | 'maybeRejected' | 'applied' | 'maybeApplied';

const TONE: Record<Mark, Tone> = {
  rejected: 'danger',
  maybeRejected: 'warning',
  applied: 'info',
  maybeApplied: 'neutral',
};

const markOf = (summary: ApplicationHistorySummaryDto): Mark => {
  if (summary.rejected === 'certain') return 'rejected';
  if (summary.rejected === 'possible') return 'maybeRejected';
  return summary.certain ? 'applied' : 'maybeApplied';
};

export const AppliedBeforeBadge = ({
  summary,
}: {
  summary: ApplicationHistorySummaryDto | undefined;
}): JSX.Element | null => {
  const t = useT();
  if (summary === undefined) return null;
  const mark = markOf(summary);
  return (
    <span className="mt-1 block" title={t(`pastApplications.mark.${mark}.hint`)}>
      <Badge tone={TONE[mark]} size="sm">
        {t(`pastApplications.mark.${mark}`)}
      </Badge>
    </span>
  );
};
