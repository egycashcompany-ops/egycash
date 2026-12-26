// The rounds of approval a return archived (P2 plan §8.6), beside the chain that reads the current
// one alone: on the record of a purchase request, of a purchase order (P4.W1) and of a stock adjustment
// (P5.W1b). Its words name no document.
import { type AdministrationApprovalRoundDto, type Locale } from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { Badge } from '../../../shared/ui/Badge';
import { Card, CardBody, CardHeader } from '../../../shared/ui/Card';
import { formatDate, formatNumber } from '../../../shared/lib/format';
import { ROUND_OUTCOME_TONE, roundStepCaption } from '../lib/purchase-request-view';

const P = 'administration.purchaseRequests';

export const EarlierRounds = ({
  rounds,
}: {
  rounds: readonly AdministrationApprovalRoundDto[];
}): JSX.Element | null => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  if (rounds.length === 0) return null;
  return (
    <Card>
      <CardHeader title={t(`${P}.sections.rounds`)} />
      <CardBody className="space-y-4">
        {rounds.map((round) => (
          <section key={round.round} data-approval-round={round.round}>
            <h4 className="mb-2 text-xs font-semibold text-slate-600 dark:text-slate-300">
              {t(`${P}.round`, {
                n: formatNumber(round.round, locale),
                date: formatDate(round.at, locale),
              })}
            </h4>
            <ol className="space-y-3">
              {round.steps.map((entry) => (
                <li key={entry.stepIndex} className="text-sm">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">
                      {roundStepCaption(entry, locale) ??
                        t('approvals.step', { n: formatNumber(entry.stepIndex + 1, locale) })}
                    </span>
                    <Badge size="sm" tone={ROUND_OUTCOME_TONE[entry.outcome]}>
                      {t(`approvals.outcome.${entry.outcome}`)}
                    </Badge>
                  </div>
                  {/* Every entry has its date; one somebody decided has its decider too, isolated so
                      a name stored in Arabic never pulls the date's digits across it on an English
                      screen. */}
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
