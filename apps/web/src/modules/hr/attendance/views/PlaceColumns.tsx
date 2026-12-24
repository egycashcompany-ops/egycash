// Where the people asked for are: a column to a branch, or to a department inside one branch. It is the
// wave's graph for the people who have no arrival to draw: the absent, and those on leave.
import type { CSSProperties } from 'react';
import type { AttendanceSheetPlaceDto } from '@ecms/contracts';
import { localized } from '../../../../shared/lib/format';
import { countScale } from './arrival-graph';
import { num } from './view-format';
import { useViewLabels } from './view-labels';

/** As many as a phone can name side by side; the rest are added up in one line. */
const MOST = 6;

export const PlaceColumns = ({
  places,
  color,
  label,
  onPick,
}: {
  /** The most first. */
  places: readonly AttendanceSheetPlaceDto[];
  color: string;
  label: string;
  onPick: (branchId: string) => void;
}): JSX.Element => {
  const { t, locale } = useViewLabels();
  if (places.length === 0) return <p className="aw-none">{t('nobodyInState')}</p>;
  const { top, marks } = countScale(places[0]?.count ?? 1);
  const rest = places.slice(MOST);
  return (
    <div
      className="aw pb"
      role="group"
      aria-label={label}
      style={{ '--c': color } as CSSProperties}
    >
      <div className="aw-plot">
        <div className="aw-scale" aria-hidden>
          {marks.map((mark) => (
            <span key={mark.count} style={{ '--y': mark.height } as CSSProperties}>
              {num(mark.count)}
            </span>
          ))}
        </div>
      </div>
      <div className="pb-columns">
        {places.slice(0, MOST).map((place) => {
          const { branchId } = place;
          const inside = (
            <>
              <i style={{ '--y': place.count / top } as CSSProperties}>
                <b>{num(place.count)}</b>
              </i>
              <span>
                {localized(place.name, locale)}
                <small>{t('ofEmployees', { n: num(place.total) })}</small>
              </span>
            </>
          );
          return branchId === null ? (
            <div key={place.name.ar}>{inside}</div>
          ) : (
            <button key={branchId} type="button" onClick={() => onPick(branchId)}>
              {inside}
            </button>
          );
        })}
      </div>
      {rest.length > 0 && (
        <p>{t('otherPlaces', { n: num(rest.reduce((sum, place) => sum + place.count, 0)) })}</p>
      )}
    </div>
  );
};
