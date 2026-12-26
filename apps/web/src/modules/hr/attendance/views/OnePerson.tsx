// The page narrowed to one person: a graph of one arrival says nothing, so their own day stands in its place.
import type { CSSProperties } from 'react';
import { RecordedBy } from './RecordedBy';
import { useDayState } from './stamps';
import { STATUS_ON_CARD } from './status-light';
import { clock, shortDuration } from './view-format';
import { useViewLabels } from './view-labels';
import { PersonAvatar } from './view-parts';
import type { SheetRow } from './view-types';

export const OnePerson = ({ row: r, live }: { row: SheetRow; live: boolean }): JSX.Element => {
  const { t } = useViewLabels();
  const state = useDayState(live)(r);
  const done = r.worked ?? r.soFar;
  return (
    <div className="d1" style={{ '--lamp': STATUS_ON_CARD[r.bucket ?? 'onTime'] } as CSSProperties}>
      <div className="d1-who">
        <span>{r.avatar ?? <PersonAvatar name={r.name} photoUrl={r.photoUrl} />}</span>
        <div>
          <b>{r.name}</b>
          <small>{[r.code, r.branch, r.department].filter(Boolean).join(' · ')}</small>
        </div>
        <em>
          <i />
          {state}
        </em>
      </div>
      {(r.inAt !== null || r.outAt !== null) && (
        <dl>
          <div>
            <dt>{t('arrived')}</dt>
            <dd data-empty={r.inAt === null}>{clock(r.inAt)}</dd>
            <RecordedBy by={r.inBy} />
          </div>
          <div>
            <dt>{t('left')}</dt>
            <dd data-empty={r.outAt === null}>{clock(r.outAt)}</dd>
            <RecordedBy by={r.outBy} />
          </div>
          {done !== null && (
            <div>
              <dt>{t(live && r.worked === null ? 'hoursSoFar' : 'hoursWorked')}</dt>
              <dd>{shortDuration(done)}</dd>
            </div>
          )}
        </dl>
      )}
    </div>
  );
};
