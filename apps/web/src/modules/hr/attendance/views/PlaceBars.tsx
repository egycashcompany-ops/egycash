// Where the people asked for are, one bar to a branch, or to a department inside one branch. It stands
// where the wave does for the people who have no arrival to draw: the absent, and those on leave.
import type { CSSProperties } from 'react';
import type { AttendanceSheetPlaceDto } from '@ecms/contracts';
import { localized } from '../../../../shared/lib/format';
import { num } from './view-format';
import { useViewLabels } from './view-labels';

/** As many as the card holds; the rest are added up in one line. */
const MOST = 6;

export const PlaceBars = ({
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
  const most = places[0]?.count ?? 1;
  const rest = places.slice(MOST);
  return (
    <div className="pb" role="group" aria-label={label} style={{ '--c': color } as CSSProperties}>
      {places.slice(0, MOST).map((place) => {
        const { branchId } = place;
        const inside = (
          <>
            <span>{localized(place.name, locale)}</span>
            <i style={{ '--w': place.count / most } as CSSProperties} />
            <em>
              <b>{num(place.count)}</b> {t('ofEmployees', { n: num(place.total) })}
            </em>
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
      {places.length === 0 && <p>{t('nobodyInState')}</p>}
      {rest.length > 0 && (
        <p>{t('otherPlaces', { n: num(rest.reduce((sum, place) => sum + place.count, 0)) })}</p>
      )}
    </div>
  );
};
