// Where one scan came from, as both scan logs print it: the device's name, or who wrote it when it
// has no device — and for a phone's, the attendance area it was made in and a button that shows the
// point on a map. The page owns the map (`place.onOpen`); this only draws.
import { cn } from '../../../../shared/lib/cn';
import { PinIcon } from '../../../../shared/ui/icons';
import { useT } from '../../../../platform/localization/useT';
import { INK3 } from './view-parts';
import type { ScanEntry } from './view-types';

export const ScanOrigin = ({ scan }: { scan: ScanEntry }): JSX.Element => {
  const t = useT();
  const { place } = scan;
  return (
    <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-0.5">
      <span className={INK3}>
        {scan.device ?? t(`attendanceView.source.${scan.source}`)}
        {place != null && place.area !== null && (
          <>
            {' · '}
            <bdi>{place.area}</bdi>
          </>
        )}
      </span>
      {place?.onOpen !== undefined && (
        <button
          type="button"
          onClick={place.onOpen}
          className={cn(
            'inline-flex items-center gap-1 rounded font-medium text-[color:var(--att-accent)] hover:underline',
            'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--att-accent)]',
          )}
        >
          <PinIcon className="h-3.5 w-3.5" />
          {t('attendance.attempts.viewOnMap')}
        </button>
      )}
    </span>
  );
};
