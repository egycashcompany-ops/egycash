// One line of the old sheet, read out: what they applied for, how each phase went, how it ended.
import {
  type PastApplicationDto,
  type PastApplicationOutcome,
  type PastApplicationPhaseResult,
} from '@ecms/contracts';
import { useT } from '../../../../../platform/localization/useT';
import { Badge, StatusBadge, type Tone } from '../../../../../shared/ui/Badge';

const OUTCOME_TONE: Record<PastApplicationOutcome, Tone> = {
  rejected: 'danger',
  hired: 'success',
  readyToHire: 'info',
  notHired: 'neutral',
};

const RESULT_TONE: Record<PastApplicationPhaseResult, Tone> = {
  passed: 'success',
  rejected: 'danger',
  other: 'neutral',
};

/** How it ended, and at which phase when a phase said no. */
export const PastOutcome = ({
  outcome,
  rejectedAt,
}: Pick<PastApplicationDto, 'outcome' | 'rejectedAt'>): JSX.Element => {
  const t = useT();
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <StatusBadge tone={OUTCOME_TONE[outcome]} label={t(`pastApplications.outcome.${outcome}`)} />
      {rejectedAt !== null && (
        <span className="text-xs text-slate-600 dark:text-slate-300">
          {t('pastApplications.rejectedAt', { phase: t(`pastApplications.phase.${rejectedAt}`) })}
        </span>
      )}
    </span>
  );
};

/** Each phase with the word that was typed for it. */
export const PastPhases = ({ record }: { record: PastApplicationDto }): JSX.Element => {
  const t = useT();
  return (
    <span className="flex flex-wrap gap-1.5">
      {record.phases.map(({ phase, result, text }) => (
        <Badge key={phase} tone={RESULT_TONE[result]} size="sm">
          {t(`pastApplications.phase.${phase}`)}: {text}
        </Badge>
      ))}
    </span>
  );
};

/** What else the sheet says of them; a line with nothing typed is not drawn. */
export const PastRemarks = ({ record }: { record: PastApplicationDto }): JSX.Element => {
  const t = useT();
  const lines: [string, string | null][] = [
    [t('pastApplications.columns.hiring'), record.hiringText],
    [t('pastApplications.columns.armament'), record.armamentText],
    [t('pastApplications.columns.notes'), record.notes],
  ];
  return (
    <>
      {lines
        .filter(([, value]) => value !== null)
        .map(([label, value]) => (
          <p key={label} className="text-xs text-slate-600 dark:text-slate-300">
            <span className="text-slate-400 dark:text-slate-500">{label}: </span>
            <span dir="auto">{value}</span>
          </p>
        ))}
    </>
  );
};
