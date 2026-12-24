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
import { ROUND_OUTCOME_TONE, hasApproval, rejectedRound } from '../lib/agreement-view';
import { DecideDialog } from './AgreementActDialogs';

const P = 'marketing.agreements';

const EarlierRounds = ({
  rounds,
  commentsShown,
}: {
  rounds: readonly MarketingApprovalRoundDto[];
  /** A comment may state an amount, so a reader without prices gets none (§8), and is told so. */
  commentsShown: boolean;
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
                      {(entry.stepLabel?.[locale] ?? '') ||
                        t('approvals.step', { n: formatNumber(entry.stepIndex + 1, locale) })}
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
        {!commentsShown && (
          <p className="text-sm text-slate-500 dark:text-slate-400">{t(`${P}.commentsWithheld`)}</p>
        )}
      </CardBody>
    </Card>
  );
};

/** Why a draft came back from its approval, over the page of whoever corrects it. */
export const RejectedNotice = ({ document }: { document: AgreementDetail }): JSX.Element | null => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const round = rejectedRound(document);
  if (round === null) return null;
  const reason = round.steps.find((step) => step.outcome === 'rejected')?.comment ?? '';
  return (
    <div
      role="status"
      data-agreement-rejected=""
      className="mb-4 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:bg-amber-950/40 dark:text-amber-200"
    >
      <p className="font-medium">
        {t(`${P}.rejectedNotice`, { date: formatDate(round.at, locale) })}
      </p>
      {reason !== '' && (
        <p className="mt-0.5">
          <span dir="auto">{reason}</span>
        </p>
      )}
    </div>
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
  // The version being decided: the one read when the dialog opened, never one that came in behind it.
  const [deciding, setDeciding] = useState<number | null>(null);
  if (!hasApproval(document)) return null;
  return (
    <div className={cn('space-y-4', className)}>
      <ApprovalChainPanel
        trail={document.trail}
        actions={
          document.acts.includes('decide') ? (
            <Button
              size="sm"
              data-agreement-act="decide"
              onClick={() => setDeciding(document.version)}
            >
              {t(`${P}.acts.decide`)}
            </Button>
          ) : undefined
        }
      />
      <EarlierRounds rounds={document.rounds} commentsShown={document.pricesShown} />
      <DecideDialog
        open={deciding !== null}
        onClose={() => setDeciding(null)}
        of={{ kind, id: document.id, version: deciding ?? document.version }}
        about={about}
      />
    </div>
  );
};
