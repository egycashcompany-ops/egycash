// The facts a day is judged by: arrived, left, the hours, and how those stand against the hours due. The
// list and the person's pop-up draw the same ones, so they cannot disagree.
import { RecordedBy } from './RecordedBy';
import { clock, shortDuration } from './view-format';
import { useViewLabels } from './view-labels';
import type { SheetRow } from './view-types';

/** The engine's status decides: under flexible hours, leaving early costs nothing once the hours are done. */
const earlyBy = (r: SheetRow): number =>
  r.status === 'earlyLeave' || r.status === 'lateAndEarly' ? (r.earlyLeaveMinutes ?? 0) : 0;
/** Somebody was due and one end of the day is missing. */
const wasDue = (r: SheetRow): boolean =>
  r.inAt !== null || r.outAt !== null || r.status === 'absent' || r.status === 'notYetIn';

export const Arrived = ({ row: r }: { row: SheetRow }): JSX.Element => {
  const { t } = useViewLabels();
  const late = r.lateMinutes ?? 0;
  return (
    <div className="ds-fact" data-tone={late > 0 ? 'warn' : undefined}>
      <b>{clock(r.inAt)}</b>
      <RecordedBy by={r.inBy} />
      {late > 0 ? (
        <small>{t('lateBy', { time: shortDuration(late) })}</small>
      ) : r.inAt === null && r.outAt !== null ? (
        <small data-tone="warn">{t('noCheckIn')}</small>
      ) : (
        r.inAt === null &&
        wasDue(r) &&
        r.expected !== null && <small>{t('dueAt', { time: clock(r.expected.start) })}</small>
      )}
    </div>
  );
};

export const Left = ({ row: r, live }: { row: SheetRow; live: boolean }): JSX.Element => {
  const { t } = useViewLabels();
  const early = earlyBy(r);
  return (
    <div className="ds-fact" data-tone={early > 0 ? 'warn' : undefined}>
      <b>{clock(r.outAt)}</b>
      <RecordedBy by={r.outBy} />
      {early > 0 ? (
        <small>{t('earlyBy', { time: shortDuration(early) })}</small>
      ) : r.outAt === null && r.inAt !== null ? (
        !live && <small data-tone="warn">{t('noCheckOut')}</small>
      ) : null}
    </div>
  );
};

/** Hours and minutes worked, as a timesheet writes them; quieter while the day is still running. */
export const Hours = ({ row: r }: { row: SheetRow }): JSX.Element => {
  const { t } = useViewLabels();
  const done = r.worked ?? r.soFar;
  return (
    <div className="ds-fact" data-open={r.worked === null}>
      <b title={r.worked === null && done !== null ? t('soFar') : undefined}>
        {done === null ? '—' : shortDuration(done)}
      </b>
    </div>
  );
};

/** The day against the hours it was to hold, in one signed figure: what is missing, or what is over. */
export const Balance = ({ row: r }: { row: SheetRow }): JSX.Element => {
  const { t } = useViewLabels();
  const short = r.shortfallMinutes ?? 0;
  const over = r.overtimeDerived;
  if (r.worked === null || r.required === null) {
    return (
      <div className="ds-fact" data-open>
        <b>—</b>
      </div>
    );
  }
  return (
    <div className="ds-fact" data-tone={short > 0 ? 'warn' : undefined}>
      <b>
        <bdi dir="ltr">
          {short > 0
            ? `−${shortDuration(short)}`
            : over > 0
              ? `+${shortDuration(over)}`
              : shortDuration(0)}
        </bdi>
      </b>
      {r.overtimeApproved > 0 && <small>{t('approved')}</small>}
    </div>
  );
};
