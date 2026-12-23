// A position a phone sent, as the refused-attempt dialog and an accepted punch's place both show it:
// the coordinates with their Google Maps link, and the point on a map with its accuracy circle, the
// company's areas around it and the key to the colours.
//
// The map is Leaflet, which reads `window` the moment it loads: `AttemptPointMap` is imported
// lazily, and only after this has mounted in a browser — a render outside one (the specs) draws the
// placeholder and never asks for the chunk.
import { Suspense, lazy, useEffect, useState } from 'react';
import { type AttendanceAreaDto } from '@ecms/contracts';
import { useT } from '../../../../../platform/localization/useT';
import { ErrorBoundary } from '../../../../../platform/app/ErrorBoundary';
import { AlertIcon, ExternalLinkIcon } from '../../../../../shared/ui/icons';
import { googleMapsUrl } from '../../../../../shared/lib/google-maps-url';
import { cn } from '../../../../../shared/lib/cn';

const AttemptPointMap = lazy(async () => import('./AttemptPointMap'));

interface Position {
  lat: number;
  lng: number;
  accuracyMeters: number;
}

export const PhoneCoordinates = ({ position }: { position: Position }): JSX.Element => {
  const t = useT();
  return (
    <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <span className="font-mono text-xs tabular-nums" dir="ltr">
        {position.lat.toFixed(6)}, {position.lng.toFixed(6)}
      </span>
      <a
        href={googleMapsUrl(position)}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex items-center gap-1 text-xs font-medium text-brand-600 hover:underline dark:text-brand-400"
      >
        {t('attendance.attempts.detail.openInGoogleMaps')}
        <ExternalLinkIcon className="h-3.5 w-3.5" />
      </a>
    </span>
  );
};

const MapPlaceholder = (): JSX.Element => (
  <div className="h-72 w-full animate-pulse rounded-lg bg-slate-100 dark:bg-slate-800" />
);

const Swatch = ({ className }: { className: string }): JSX.Element => (
  <span aria-hidden="true" className={cn('inline-block shrink-0', className)} />
);

export const PhonePositionMap = ({
  label,
  position,
  areas,
  areasFailed = false,
  areaId,
}: {
  /** What the map is of, for a screen reader. */
  label: string;
  position: Position;
  /**
   * The company's areas; undefined while they load (the point is drawn meanwhile), null when the
   * reader may not see them — the point stands alone and the key does not mention them.
   */
  areas: readonly AttendanceAreaDto[] | undefined | null;
  areasFailed?: boolean;
  /** The area the point belongs to or was measured against: drawn heavier and kept in the frame. */
  areaId: string | null;
}): JSX.Element => {
  const t = useT();
  // Leaflet is asked for only once this has mounted in a browser.
  const [inBrowser, setInBrowser] = useState(false);
  useEffect(() => setInBrowser(true), []);
  return (
    <div className="space-y-2">
      {inBrowser ? (
        <ErrorBoundary
          fallback={
            <p className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-4 text-sm text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
              <AlertIcon className="mt-0.5 h-4 w-4 shrink-0" />
              {t('attendance.attempts.detail.mapFailed')}
            </p>
          }
        >
          <Suspense fallback={<MapPlaceholder />}>
            <AttemptPointMap
              label={label}
              point={position}
              areas={areas ?? []}
              nearestAreaId={areaId}
            />
          </Suspense>
        </ErrorBoundary>
      ) : (
        <MapPlaceholder />
      )}
      <ul className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600 dark:text-slate-300">
        <li className="inline-flex items-center gap-1.5">
          <Swatch className="h-3 w-3 rounded-full border-2 border-white bg-red-600 shadow ring-1 ring-red-600" />
          {t('attendance.attempts.detail.legend.point')}
        </li>
        <li className="inline-flex items-center gap-1.5">
          <Swatch className="h-3 w-3 rounded-full border border-dashed border-red-500 bg-red-500/10" />
          {t('attendance.attempts.detail.legend.accuracy')}
        </li>
        {areas !== null && (
          <li className="inline-flex items-center gap-1.5">
            <Swatch className="h-3 w-3 rounded-sm border-2 border-emerald-600 bg-emerald-600/20" />
            {t('attendance.attempts.detail.legend.areas')}
          </li>
        )}
      </ul>
      {areasFailed && (
        <p className="text-xs text-amber-700 dark:text-amber-300">
          {t('attendance.attempts.detail.areasFailed')}
        </p>
      )}
    </div>
  );
};
