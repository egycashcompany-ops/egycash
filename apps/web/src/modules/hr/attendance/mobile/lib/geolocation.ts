// Where the phone is, for a punch: the browser's location, read the way a check-in needs it.
//
// A punch is accepted only inside an area the company drew, so the fix it carries has to be a
// real, current one: high accuracy (the GPS, not the cell tower), never a cached answer, and
// watched rather than read once — the first fix after the location turns on is often hundreds of
// metres off and settles within seconds, and the card shows the person when it has.
//
// Nothing here runs at import: every function reads browser globals and is called from effects and
// handlers only.
import { MOBILE_PUNCH_DEFAULT_MAX_ACCURACY_M } from '@ecms/contracts';

export type LocationPermission = 'granted' | 'prompt' | 'denied' | 'unsupported';

/** How long the browser's permission answer may take before it counts as «not asked yet». */
const PERMISSION_QUERY_TIMEOUT_MS = 3_000;

const hasGeolocation = (): boolean =>
  typeof navigator !== 'undefined' && typeof navigator.geolocation !== 'undefined';

/**
 * Whether the location may be read, without asking for it. Never throws.
 *
 * Where the browser cannot say (iOS before 16, some in-app browsers, a query that never answers)
 * the answer is `prompt`: the real question is asked when the fix is first watched, and its own
 * answer is what counts.
 */
export const locationPermission = async (): Promise<LocationPermission> => {
  try {
    if (!hasGeolocation()) return 'unsupported';
    const permissions = navigator.permissions as Permissions | undefined;
    if (typeof permissions?.query !== 'function') return 'prompt';
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<'prompt'>((resolve) => {
      timer = setTimeout(() => resolve('prompt'), PERMISSION_QUERY_TIMEOUT_MS);
    });
    try {
      const answer = await Promise.race([
        permissions.query({ name: 'geolocation' }).then((status) => status.state),
        late,
      ]);
      return answer === 'granted' || answer === 'denied' ? answer : 'prompt';
    } finally {
      clearTimeout(timer);
    }
  } catch {
    return 'prompt';
  }
};

export interface Fix {
  lat: number;
  lng: number;
  /** The radius, in metres, the phone says the true position lies within. */
  accuracyMeters: number;
  /** When the phone took the fix (the phone's clock). */
  fixedAt: Date;
}

export type FixResult =
  { ok: true; fix: Fix } | { ok: false; reason: 'locationDenied' | 'locationUnavailable' };

/** GeolocationPositionError.PERMISSION_DENIED — the number, since not every engine has the name. */
const PERMISSION_DENIED = 1;

const WATCH_OPTIONS: PositionOptions = {
  enableHighAccuracy: true,
  maximumAge: 0,
  timeout: 20_000,
};

/**
 * Follow the phone's position until `stop()` is called. Every new fix, and every failure, is
 * reported; a failure is not the end — the watch keeps going and a later fix still arrives (the
 * person turns the location on, walks out from under a roof).
 */
export const watchFix = (onUpdate: (result: FixResult) => void): (() => void) => {
  let active = true;
  const report = (result: FixResult): void => {
    if (active) onUpdate(result);
  };

  // No location to watch: said asynchronously like every real answer, so a caller never hears it
  // during its own setup.
  const unavailable = (): (() => void) => {
    const timer = setTimeout(() => report({ ok: false, reason: 'locationUnavailable' }), 0);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  };

  if (!hasGeolocation()) return unavailable();

  let watchId: number | null = null;
  try {
    watchId = navigator.geolocation.watchPosition(
      (position) => {
        const { latitude, longitude, accuracy } = position.coords;
        if (
          !Number.isFinite(latitude) ||
          !Number.isFinite(longitude) ||
          !Number.isFinite(accuracy)
        ) {
          report({ ok: false, reason: 'locationUnavailable' });
          return;
        }
        report({
          ok: true,
          fix: {
            lat: latitude,
            lng: longitude,
            accuracyMeters: accuracy,
            fixedAt: new Date(position.timestamp),
          },
        });
      },
      (error) => {
        report({
          ok: false,
          reason: error.code === PERMISSION_DENIED ? 'locationDenied' : 'locationUnavailable',
        });
      },
      WATCH_OPTIONS,
    );
  } catch {
    return unavailable();
  }

  return () => {
    active = false;
    if (watchId !== null) navigator.geolocation.clearWatch(watchId);
  };
};

/** A fix older than this is not sent: the person may have walked since. */
export const FIX_MAX_AGE_MS = 60_000;
/** A fix stamped a little ahead of `now` is the two clocks disagreeing, not a fix from the future. */
const FIX_CLOCK_SKEW_MS = 5_000;

export const fixIsFresh = (fix: Fix, now: Date): boolean => {
  const age = now.getTime() - fix.fixedAt.getTime();
  return Number.isFinite(age) && age >= -FIX_CLOCK_SKEW_MS && age <= FIX_MAX_AGE_MS;
};

/** Close enough to say inside or outside an area (the setting may ask for tighter). */
export const fixIsPrecise = (
  fix: Fix,
  maxAccuracyMeters: number = MOBILE_PUNCH_DEFAULT_MAX_ACCURACY_M,
): boolean =>
  Number.isFinite(fix.accuracyMeters) &&
  fix.accuracyMeters >= 0 &&
  fix.accuracyMeters <= maxAccuracyMeters;
