// The small figures on the four doors, drawn as lit solid shapes in SVG: sharp at any size, no image
// to load. An applicant holds a paper, an employee wears a badge, a past applicant stands by a clock.
import { useId } from 'react';
import { type InquiryGroup } from '@ecms/contracts';

type Shade = 'indigo' | 'lilac' | 'slate';
/** [lit, base, dark side]. */
const SHADES: Record<Shade, readonly [string, string, string]> = {
  indigo: ['#a5a6ff', '#4f46e5', '#312e81'],
  lilac: ['#dfe1ff', '#8b8cf8', '#5a55c9'],
  slate: ['#d5daf0', '#7c84b0', '#444a78'],
};

const Bust = ({
  id,
  shade,
  x,
  y,
  scale = 1,
}: {
  id: string;
  shade: Shade;
  x: number;
  y: number;
  scale?: number;
}): JSX.Element => {
  const [lit, base, side] = SHADES[shade];
  return (
    <g transform={`translate(${String(x)} ${String(y)}) scale(${String(scale)})`}>
      <defs>
        <radialGradient id={`${id}-h`} cx=".34" cy=".28" r=".85">
          <stop offset="0" stopColor="#fff" />
          <stop offset=".3" stopColor={lit} />
          <stop offset="1" stopColor={base} />
        </radialGradient>
        <linearGradient id={`${id}-b`} x1=".1" y1="0" x2=".7" y2="1">
          <stop offset="0" stopColor={lit} />
          <stop offset=".55" stopColor={base} />
          <stop offset="1" stopColor={side} />
        </linearGradient>
      </defs>
      <path d="M-23 46c0-19 9-28 23-28s23 9 23 28c0 4-46 4-46 0z" fill={`url(#${id}-b)`} />
      <circle cy="0" r="14" fill={`url(#${id}-h)`} />
    </g>
  );
};

const Paper = (): JSX.Element => (
  <g transform="translate(56 46) rotate(8)">
    <rect x="1" y="3" width="26" height="33" rx="5" fill="#312e81" opacity=".45" />
    <rect width="26" height="33" rx="5" fill="#fff" stroke="#bfc6f3" />
    <path d="M6 9h14M6 15h14M6 21h9" stroke="#6366f1" strokeWidth="2.6" strokeLinecap="round" />
  </g>
);
const Badge = (): JSX.Element => (
  <g>
    <path d="M38 47l8 14 8-14" fill="none" stroke="#fff" strokeWidth="2.6" strokeLinejoin="round" />
    <rect x="35.5" y="61" width="21" height="16" rx="4" fill="#fff" />
    <circle cx="42" cy="68" r="2.8" fill="#6366f1" />
    <path d="M48 67h5M48 71h5" stroke="#6366f1" strokeWidth="2" strokeLinecap="round" />
    <circle cx="70" cy="68" r="12" fill="#047857" />
    <circle cx="70" cy="66" r="12" fill="#10b981" />
    <path
      d="M64.5 66l4 4 7-8"
      fill="none"
      stroke="#fff"
      strokeWidth="3"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </g>
);
const Clock = (): JSX.Element => (
  <g>
    <circle cx="67" cy="65" r="15" fill="#444a78" />
    <circle cx="67" cy="62" r="15" fill="#fff" stroke="#bfc6f3" />
    <path
      d="M67 53v9l6 4"
      fill="none"
      stroke="#4f46e5"
      strokeWidth="3"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </g>
);

export const Figure = ({ of }: { of: InquiryGroup | 'all' }): JSX.Element => {
  const id = `iq${useId().replace(/:/g, '')}`;
  return (
    <svg viewBox="0 0 92 88" width="66" height="63" aria-hidden>
      <ellipse cx="46" cy="80" rx="36" ry="6" fill="#312e81" opacity=".16" />
      {of === 'all' ? (
        <>
          <Bust id={`${id}a`} shade="lilac" x={22} y={27} scale={0.85} />
          <Bust id={`${id}b`} shade="lilac" x={70} y={27} scale={0.85} />
          <Bust id={`${id}c`} shade="indigo" x={46} y={31} />
        </>
      ) : (
        <Bust
          id={id}
          shade={of === 'past' ? 'slate' : 'indigo'}
          x={of === 'employees' ? 46 : 38}
          y={25}
          scale={1.12}
        />
      )}
      {of === 'applicants' && <Paper />}
      {of === 'employees' && <Badge />}
      {of === 'past' && <Clock />}
    </svg>
  );
};
