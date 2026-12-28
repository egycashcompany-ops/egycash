// The requests awaiting a decision, a row each. Whoever may decide a request decides it here;
// everybody else who reads the page writes its decider a note. The server says which (`mayDecide`)
// and refuses the other whatever this draws.
import { Link } from 'react-router-dom';
import { type ExecutiveDecisionDto, type Locale } from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useCan } from '../../../platform/rbac/Can';
import { useAppSelector } from '../../../store';
import { Button } from '../../../shared/ui/Button';
import { formatDateTime } from '../../../shared/lib/format';
import { decisionMeta, decisionName, decisionTitle, waitedFor } from '../lib/decision-view';
import { type PendingDecision } from './DecisionDialogs';

export const DecisionList = ({
  rows,
  branchName,
  onDecide,
  onNote,
}: {
  rows: readonly ExecutiveDecisionDto[];
  branchName: (branchId: string | null) => string | null;
  onDecide: (pending: PendingDecision) => void;
  onNote: (request: ExecutiveDecisionDto) => void;
}): JSX.Element => {
  const t = useT();
  const can = useCan();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const now = new Date();
  if (rows.length === 0) {
    return (
      <p className="py-6 text-center text-sm text-slate-500 dark:text-slate-400">
        {t('executive.decisions.none')}
      </p>
    );
  }
  return (
    <ul className="divide-y divide-slate-100 dark:divide-slate-800">
      {rows.map((request) => {
        const title = decisionTitle(t, locale, request);
        const name = decisionName(t, locale, request);
        return (
          <li
            key={`${request.requestType}:${request.id}`}
            data-decision={request.id}
            className="flex flex-wrap items-center gap-3 py-3 first:pt-0 last:pb-0"
          >
            <div className="min-w-0 flex-1 basis-48">
              <p className="text-sm font-medium text-slate-800 dark:text-slate-100">
                {request.mayDecide ? (
                  <Link to={request.path} className="hover:underline">
                    {title}
                  </Link>
                ) : (
                  title
                )}
              </p>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                {decisionMeta(t, locale, request, branchName(request.branchId))}
              </p>
              {request.notes.map((note) => (
                <p
                  key={note.id}
                  title={formatDateTime(note.at, locale)}
                  className="mt-2 rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-700 dark:bg-slate-800/60 dark:text-slate-200"
                >
                  <span className="font-medium">{note.byName}: </span>
                  {note.note}
                </p>
              ))}
            </div>
            <span className="shrink-0 text-xs text-slate-500 dark:text-slate-400">
              {waitedFor(request.waitingSince, now, locale)}
            </span>
            <div className="flex shrink-0 items-center gap-2">
              {request.mayDecide ? (
                <>
                  <Button
                    size="sm"
                    aria-label={`${t('common.approve')}: ${name}`}
                    onClick={() => onDecide({ request, decision: 'approved' })}
                  >
                    {t('common.approve')}
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    aria-label={`${t('common.reject')}: ${name}`}
                    onClick={() => onDecide({ request, decision: 'rejected' })}
                  >
                    {t('common.reject')}
                  </Button>
                </>
              ) : (
                can('executiveDecision.note') && (
                  <Button
                    size="sm"
                    variant="secondary"
                    aria-label={`${t('executive.note.write')}: ${name}`}
                    onClick={() => onNote(request)}
                  >
                    {t('executive.note.write')}
                  </Button>
                )
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
};
