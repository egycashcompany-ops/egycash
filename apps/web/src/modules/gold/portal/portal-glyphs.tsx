// The old portal overview's remaining glyphs — lucide-react 0.408 (ISC licence), the set the old
// `PortalApp.jsx` imported: KeyRound, Users, ArrowDownToLine, ArrowUpFromLine, Repeat. Gem, Boxes
// and Scale are already drawn beside `GoldStatCard`, for the vault dashboard, and are reused from
// there. Drawn inline because ECMS does not ship lucide; kept in the portal because nothing outside
// the overview's tiles means them.
import { type SVGProps } from 'react';

const Glyph = ({ children, className, ...props }: SVGProps<SVGSVGElement>): JSX.Element => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={2}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
    className={className ?? 'h-5 w-5'}
    {...props}
  >
    {children}
  </svg>
);

export const KeyRoundGlyph = (props: SVGProps<SVGSVGElement>): JSX.Element => (
  <Glyph {...props}>
    <path d="M2 18v3c0 .6.4 1 1 1h4v-3h3v-3h2l1.4-1.4a6.5 6.5 0 1 0-4-4Z" />
    <circle cx="16.5" cy="7.5" r=".5" fill="currentColor" />
  </Glyph>
);

export const UsersGlyph = (props: SVGProps<SVGSVGElement>): JSX.Element => (
  <Glyph {...props}>
    <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
    <circle cx="9" cy="7" r="4" />
    <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
    <path d="M16 3.13a4 4 0 0 1 0 7.75" />
  </Glyph>
);

export const ArrowDownToLineGlyph = (props: SVGProps<SVGSVGElement>): JSX.Element => (
  <Glyph {...props}>
    <path d="M12 17V3" />
    <path d="m6 11 6 6 6-6" />
    <path d="M19 21H5" />
  </Glyph>
);

export const ArrowUpFromLineGlyph = (props: SVGProps<SVGSVGElement>): JSX.Element => (
  <Glyph {...props}>
    <path d="m18 9-6-6-6 6" />
    <path d="M12 3v14" />
    <path d="M5 21h14" />
  </Glyph>
);

export const RepeatGlyph = (props: SVGProps<SVGSVGElement>): JSX.Element => (
  <Glyph {...props}>
    <path d="m17 2 4 4-4 4" />
    <path d="M3 11v-1a4 4 0 0 1 4-4h14" />
    <path d="m7 22-4-4 4-4" />
    <path d="M21 13v1a4 4 0 0 1-4 4H3" />
  </Glyph>
);
