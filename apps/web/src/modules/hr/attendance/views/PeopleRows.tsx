// The day's people, one to a row: who, when they came and left and how each was recorded, the hours, how
// the day stands, and what waits on somebody. Pressing a row opens the person.
import type { CSSProperties } from 'react';
import { RecordedBy } from './RecordedBy';
import { shiftDone, useStamps } from './stamps';
import { STATUS_LIGHT } from './status-light';
import { clock, shortDuration } from './view-format';
import { useViewLabels } from './view-labels';
import { PersonAvatar, RowMenu } from './view-parts';
import type { SheetRow } from './view-types';

const Row = ({
  row: r,
  live,
  onOpen,
}: {
  row: SheetRow;
  live: boolean;
  onOpen: (id: string) => void;
}): JSX.Element => {
  const words = useViewLabels();
  const { t, status } = words;
  const stamps = useStamps(live)(r);
  const done = r.worked ?? r.soFar;
  const short = r.completedShift ? 0 : (r.shortfallMinutes ?? 0);
  const completed = shiftDone(r, words);
  const bucket = r.bucket ?? 'onTime';
  /** How much of the hours due was done: the ring round the face closes when all of it was. */
  const share =
    done === null || r.required === null || r.required === 0
      ? 0
      : Math.min(100, Math.round((done / r.required) * 100));
  return (
    <li className="pr" style={{ '--lamp': STATUS_LIGHT[bucket] } as CSSProperties}>
      <button type="button" className="pr-who" onClick={() => onOpen(r.id)}>
        <span className="pr-face" style={{ '--done': `${String(share)}%` } as CSSProperties}>
          {r.avatar ?? <PersonAvatar name={r.name} photoUrl={r.photoUrl} />}
        </span>
        <span>
          <b>{r.name}</b>
          <small>
            <bdi>{r.code}</bdi>
            {r.branch != null && ` · ${r.branch}`}
          </small>
        </span>
      </button>
      <div className="pr-time" data-label={t('arrived')} data-empty={r.inAt === null}>
        <b>{clock(r.inAt)}</b>
        <RecordedBy by={r.inBy} />
      </div>
      <div className="pr-time" data-label={t('left')} data-empty={r.outAt === null}>
        <b>{clock(r.outAt)}</b>
        <RecordedBy by={r.outBy} />
      </div>
      <div className="pr-hours" data-label={t(live ? 'hoursSoFar' : 'hoursWorked')}>
        <b>{done === null ? '—' : shortDuration(done)}</b>
        {short > 0 && r.worked !== null && <bdi dir="ltr">−{shortDuration(short)}</bdi>}
      </div>
      <div className="pr-state">
        <em>
          <i />
          {stamps.length === 0
            ? bucket === 'onTime' && r.expected === null
              ? status('present')
              : t(bucket)
            : stamps.map((stamp) => stamp.text).join(' · ')}
        </em>
        {completed !== null && <small>{completed}</small>}
        {r.tags.length > 0 && <small>{r.tags.join(' · ')}</small>}
      </div>
      <div className="pr-act">
        {r.needs}
        {r.actions !== undefined && <RowMenu label={t('actions')}>{r.actions}</RowMenu>}
      </div>
    </li>
  );
};

export const PeopleRows = ({
  rows,
  live,
  stale,
  onOpen,
}: {
  rows: SheetRow[];
  /** The day shown is not over yet. */
  live: boolean;
  /** The rows of the question before this one, still on screen while the new ones load. */
  stale: boolean;
  onOpen: (id: string) => void;
}): JSX.Element => {
  const { t } = useViewLabels();
  return (
    <div className="pr-sheet flex-1" data-stale={stale}>
      <div className="pr-head" aria-hidden>
        <span>{t('employee')}</span>
        <span>{t('arrived')}</span>
        <span>{t('left')}</span>
        <span>{t(live ? 'hoursSoFar' : 'hoursWorked')}</span>
        <span>{t('status')}</span>
        <span />
      </div>
      <ul>
        {rows.map((row) => (
          <Row key={row.id} row={row} live={live} onOpen={onOpen} />
        ))}
      </ul>
    </div>
  );
};
