// The day's people as the cards of a punch clock: the two times stamped on each, and a red-ink stamp
// across it only when something was not as it should be. Pressing a card opens the person.
import type { CSSProperties, PointerEvent } from 'react';
import { PersonAvatar, RowMenu } from './view-parts';
import { RecordedBy } from './RecordedBy';
import { STATUS_LIGHT } from './status-light';
import { shiftDone, useStamps } from './stamps';
import { clock, shortDuration } from './view-format';
import { useViewLabels } from './view-labels';
import type { SheetRow } from './view-types';

/** The card leans toward the pointer, as one held in the hand does. */
const lean = (e: PointerEvent<HTMLLIElement>): void => {
  if (e.pointerType !== 'mouse') return;
  const r = e.currentTarget.getBoundingClientRect();
  e.currentTarget.style.setProperty(
    '--ry',
    `${(((e.clientX - r.left) / r.width - 0.5) * 12).toFixed(1)}deg`,
  );
  e.currentTarget.style.setProperty(
    '--rx',
    `${((0.5 - (e.clientY - r.top) / r.height) * 10).toFixed(1)}deg`,
  );
};
const rest = (e: PointerEvent<HTMLLIElement>): void => {
  e.currentTarget.style.removeProperty('--ry');
  e.currentTarget.style.removeProperty('--rx');
};

const Card = ({
  row: r,
  live,
  onOpen,
}: {
  row: SheetRow;
  live: boolean;
  onOpen: (id: string) => void;
}): JSX.Element => {
  const words = useViewLabels();
  const { t } = words;
  const stamps = useStamps(live)(r);
  const done = r.worked ?? r.soFar;
  const short = r.completedShift ? 0 : (r.shortfallMinutes ?? 0);
  const completed = shiftDone(r, words);
  return (
    <li
      className="pc"
      style={{ '--lamp': STATUS_LIGHT[r.bucket ?? 'onTime'] } as CSSProperties}
      onPointerMove={lean}
      onPointerLeave={rest}
    >
      <div className="pc-card">
        <button type="button" className="pc-who" onClick={() => onOpen(r.id)}>
          <span className="pc-face">
            {r.avatar ?? <PersonAvatar name={r.name} photoUrl={r.photoUrl} />}
          </span>
          <span className="min-w-0">
            <b>{r.name}</b>
            <small>
              <bdi>{r.code}</bdi>
              {r.branch != null && ` · ${r.branch}`}
            </small>
          </span>
        </button>
        <div className="pc-times">
          <div data-empty={r.inAt === null}>
            <span>{t('arrived')}</span>
            <b>{clock(r.inAt)}</b>
            <RecordedBy by={r.inBy} />
          </div>
          <div data-empty={r.outAt === null}>
            <span>{t('left')}</span>
            <b>{clock(r.outAt)}</b>
            <RecordedBy by={r.outBy} />
          </div>
          {stamps.map((stamp) => (
            <em key={stamp.text} className="pc-stamp" data-tone={stamp.tone} data-at={stamp.at}>
              {stamp.short ?? stamp.text}
            </em>
          ))}
        </div>
        <div className="pc-foot">
          {done === null ? (
            <span />
          ) : (
            <span>
              {t(live && r.worked === null ? 'hoursSoFar' : 'hoursWorked')}{' '}
              <b>{shortDuration(done)}</b>
              {short > 0 && r.worked !== null && (
                <bdi dir="ltr" data-tone="warn">
                  −{shortDuration(short)}
                </bdi>
              )}
            </span>
          )}
          {completed !== null && (
            <small className="pc-done">
              <b>{t('shiftDoneWord')}</b> {completed}
            </small>
          )}
          {r.tags.map((tag) => (
            <small key={tag}>{tag}</small>
          ))}
          <div className="pc-act">
            {r.needs}
            {r.actions !== undefined && <RowMenu label={t('actions')}>{r.actions}</RowMenu>}
          </div>
        </div>
      </div>
    </li>
  );
};

export const PunchCards = ({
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
}): JSX.Element => (
  <ul className="pc-rack flex-1" data-stale={stale}>
    {rows.map((row) => (
      <Card key={row.id} row={row} live={live} onOpen={onOpen} />
    ))}
  </ul>
);
