// How many people are in each state. The colours are the graph's and the rows'; pressing one lists its people.
import { bucketName, MEASURED, SHEET_BUCKETS } from '../sheet-buckets';
import { STATUS_LIGHT } from './status-light';
import { num } from './view-format';
import { useViewLabels } from './view-labels';
import type { SheetFilter, SheetSummary } from './view-types';

/** These stand even at zero: «nobody is absent» is an answer. The others are there when somebody is. */
const ALWAYS: readonly SheetFilter[] = ['onTime', 'late', 'lateDone', 'absent'];

export const StatusTabs = ({
  summary,
  measured,
  active,
  onPick,
}: {
  /** `null` while the counts are not known: a dash, never a zero. */
  summary: SheetSummary | null;
  /** Hours are in force, or the day still carries a lateness from when they were. */
  measured: boolean;
  active: SheetFilter;
  onPick: (filter: SheetFilter) => void;
}): JSX.Element => {
  const { t } = useViewLabels();
  const shown = SHEET_BUCKETS.filter(
    (key) =>
      (ALWAYS.includes(key) && (measured || !MEASURED.includes(key))) ||
      key === active ||
      (summary?.counts[key] ?? 0) > 0,
  );
  return (
    <div className="ds-tabs" role="group" aria-label={t('status')}>
      {shown.map((key) => (
        <button key={key} type="button" aria-pressed={active === key} onClick={() => onPick(key)}>
          <i style={{ background: STATUS_LIGHT[key] }} />
          {t(bucketName(key, measured))} <b>{summary === null ? '—' : num(summary.counts[key])}</b>
        </button>
      ))}
    </div>
  );
};
