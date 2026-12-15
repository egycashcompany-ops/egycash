// The rendered objects (`terminal3d/props.ts`) for React: one hook that renders them once and
// shares them, and one <img> that holds its place while they are being made.
import { useEffect, useState, type CSSProperties } from 'react';
import { type PropKey } from './terminal3d/props';

export type { PropKey } from './terminal3d/props';
export type PropArt = Record<PropKey, string>;

let shared: PropArt | null = null;
let sharedDay = '';

const today = (): string => new Date().toDateString();
/** Milliseconds until just after the next midnight, when the calendar's day number must change. */
const untilMidnight = (): number => {
  const n = new Date();
  return new Date(n.getFullYear(), n.getMonth(), n.getDate() + 1, 0, 0, 5).getTime() - n.getTime();
};

/**
 * The pictures (null while rendering), and whether this browser cannot render them at all.
 * Drawn again when the day changes — also while the page stays open past midnight — so the
 * calendar always shows today's date.
 */
export const usePropArt = (): { art: PropArt | null; failed: boolean } => {
  const [art, setArt] = useState<PropArt | null>(sharedDay === today() ? shared : null);
  const [failed, setFailed] = useState(false);
  const [day, setDay] = useState(today);
  useEffect(() => {
    const timer = setTimeout(() => setDay(today()), untilMidnight());
    return () => clearTimeout(timer);
  }, [day]);
  useEffect(() => {
    if (shared !== null && sharedDay === day) {
      setArt(shared);
      return undefined;
    }
    let live = true;
    void import('./terminal3d/props')
      .then((m) => m.propImages())
      .then((r) => {
        shared = r;
        sharedDay = day;
        if (live) setArt(r);
      })
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [day]);
  return { art, failed };
};

/** One rendered object at a fixed size; an empty, softly pulsing well until it is ready. */
export const PropImg = ({
  art,
  name,
  size,
  className,
  style,
  alt = '',
}: {
  art: PropArt | null;
  name: PropKey;
  size: number;
  className?: string;
  style?: CSSProperties;
  alt?: string;
}): JSX.Element =>
  art === null ? (
    <span
      aria-hidden
      className={`fpo-well ${className ?? ''}`}
      style={{ width: size, height: size, ...style }}
    />
  ) : (
    <img
      src={art[name]}
      alt={alt}
      width={size}
      height={size}
      draggable={false}
      className={className}
      style={{ width: size, height: size, objectFit: 'contain', ...style }}
    />
  );
