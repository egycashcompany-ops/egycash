// The rendered objects for React. They are drawn ahead of time (`terminal3d/props.ts`, by
// `scripts/render-fingerprint-art.mjs`) and shipped as small images, so a page has them at once: no
// three.js, no WebGL and no wait in the reader's browser.
import { useEffect, useState, type CSSProperties } from 'react';
import type { PropKey } from './terminal3d/props';
import type { MachineLight } from './terminal3d/machine-light';

export type { PropKey } from './terminal3d/props';
export type PropArt = Record<PropKey, string>;

const FILES = import.meta.glob<string>('./fp-art/*.webp', { eager: true, query: '?url', import: 'default' });
const file = (name: string): string => FILES[`./fp-art/${name}.webp`] ?? '';

const STILL = Object.fromEntries(
  Object.entries(FILES).map(([path, url]) => [path.slice(path.lastIndexOf('/') + 1, -'.webp'.length), url]),
);
const onDay = new Map<number, PropArt>();
/** Every object's picture, the calendar showing that day of the month. One object per day, reused. */
const artOn = (day: number): PropArt => {
  const made = onDay.get(day) ?? ({ ...STILL, calendar: file(`calendar-${String(day)}`) } as PropArt);
  onDay.set(day, made);
  return made;
};

/** The terminal in each state, for the machine cards. */
export const TERMINAL_ART: Record<MachineLight, string> = {
  live: file('terminal-live'),
  online: file('terminal-online'),
  busy: file('terminal-busy'),
  off: file('terminal-off'),
  offline: file('terminal-offline'),
};

/** Milliseconds until just after the next midnight, when the calendar's day number must change. */
const untilMidnight = (): number => {
  const n = new Date();
  return new Date(n.getFullYear(), n.getMonth(), n.getDate() + 1, 0, 0, 5).getTime() - n.getTime();
};

/** The pictures; the calendar turns its page at midnight, also on a page left open. */
export const usePropArt = (): { art: PropArt } => {
  const [day, setDay] = useState(() => new Date().getDate());
  useEffect(() => {
    const timer = setTimeout(() => setDay(new Date().getDate()), untilMidnight());
    return () => clearTimeout(timer);
  }, [day]);
  return { art: artOn(day) };
};

/** One rendered object at a fixed size. */
export const PropImg = ({
  art,
  name,
  size,
  className,
  style,
  alt = '',
}: {
  art: PropArt;
  name: PropKey;
  size: number;
  className?: string;
  style?: CSSProperties;
  alt?: string;
}): JSX.Element => (
  <img
    src={art[name]}
    alt={alt}
    width={size}
    height={size}
    draggable={false}
    decoding="async"
    className={className}
    style={{ width: size, height: size, objectFit: 'contain', ...style }}
  />
);
