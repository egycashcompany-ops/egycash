// Where a contract or an annex stands, and what a contract's end asks for (§7.1).
import { type MarketingAgreementStatus, type MarketingContractStanding } from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { Badge, StatusBadge } from '../../../shared/ui/Badge';
import { AGREEMENT_STATUS_TONE, STANDING_TONE } from '../lib/agreement-view';

export const AgreementStatus = ({
  status,
  standing = null,
}: {
  status: MarketingAgreementStatus;
  standing?: MarketingContractStanding | null;
}): JSX.Element => {
  const t = useT();
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      <StatusBadge
        tone={AGREEMENT_STATUS_TONE[status]}
        label={t(`marketing.agreements.status.${status}`)}
      />
      {standing !== null && (
        <Badge size="sm" tone={STANDING_TONE[standing]}>
          {t(`marketing.agreements.standing.${standing}`)}
        </Badge>
      )}
    </span>
  );
};
