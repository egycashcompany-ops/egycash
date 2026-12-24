// The approval of a contract or an annex: the platform's panel over the round that runs, with the
// decision in it, and the rounds that ended with the document a draft again (§7.1), after Administrative
// Affairs' earlier rounds.
import { useState } from 'react';
import {
  type Locale,
  type MarketingAgreementKind,
  type MarketingApprovalRoundDto,
} from '@ecms/contracts';
import { ApprovalChainPanel } from '../../../platform/approvals/ApprovalChainPanel';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { Badge } from '../../../shared/ui/Badge';
import { Button } from '../../../shared/ui/Button';
import { Card, CardBody, CardHeader } from '../../../shared/ui/Card';
import { cn } from '../../../shared/lib/cn';
import { formatDate, formatNumber } from '../../../shared/lib/format';
import { type AgreementDetail } from '../api/agreements-api';
import { ROUND_OUTCOME_TONE, hasApproval } from '../lib/agreement-view';
import { DecideDialog } from './AgreementActDialogs';

const P = 'marketing.agreements';

const EarlierRounds = ({
  rounds,
}: {
  rounds: readonly MarketingApprovalRoundDto[];
}): JSX.Element | null => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  if (rounds.length === 0) return null;
  return (
    <Card>
      <CardHeader title={t(`${P}.rounds.title`)} />
      <CardBody className="space-y-4">
        {rounds.map((round) => (
          <section key={round.round} data-approval-round={round.round}>
            <h4 className="mb-2 text-xs font-semibold text-slate-600 dark:text-slate-300">
              {t(`${P}.rounds.${round.endedBy}`, {
                n: formatNumber(round.round, locale),
                date: formatDate(round.at, locale),
              })}
            </h4>
            <ol className="space-y-3">
              {round.steps.map((entry) => (
                <li key={entry.stepIndex} className="text-sm">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">
                      {t('approvals.step', { n: formatNumber(entry.stepIndex + 1, locale) })}
                    </span>
                    <Badge size="sm" tone={ROUND_OUTCOME_TONE[entry.outcome]}>
                      {t(`approvals.outcome.${entry.outcome}`)}
                    </Badge>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {entry.deciderName !== null && (
                      <>
                        <span dir="auto">
                          {t('approvals.decidedBy', { name: entry.deciderName })}
                        </span>
                        {' · '}
                      </>
                    )}
                    <span className="whitespace-nowrap">{formatDate(entry.decidedAt, locale)}</span>
                  </p>
                  {entry.comment !== null && entry.comment !== '' && (
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      <span dir="auto">{entry.comment}</span>
                    </p>
                  )}
                </li>
              ))}
            </ol>
          </section>
        ))}
      </CardBody>
    </Card>
  );
};

export const AgreementApproval = ({
  kind,
  document,
  about,
  className,
}: {
  kind: MarketingAgreementKind;
  document: AgreementDetail;
  about: string;
  className?: string;
}): JSX.Element | null => {
  const t = useT();
  const [deciding, setDeciding] = useState(false);
  if (!hasApproval(document)) return null;
  return (
    <div className={cn('space-y-4', className)}>
      <ApprovalChainPanel
        trail={document.trail}
        actions={
          document.acts.includes('decide') ? (
            <Button size="sm" data-agreement-act="decide" onClick={() => setDeciding(true)}>
              {t(`${P}.acts.decide`)}
            </Button>
          ) : undefined
        }
      />
      <EarlierRounds rounds={document.rounds} />
      <DecideDialog
        open={deciding}
        onClose={() => setDeciding(false)}
        of={{ kind, id: document.id, version: document.version }}
        about={about}
      />
    </div>
  );
};
