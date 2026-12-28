// Inline SVG icon set (dependency-free, currentColor, stroke-based). Directional icons flip
// under RTL via the `rtl:-scale-x-100` utility. Default size is 1.25rem; pass className to resize.
import { type SVGProps } from 'react';

export type IconProps = SVGProps<SVGSVGElement>;

const Base = ({ className, children, ...props }: IconProps): JSX.Element => (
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

export const MenuIcon = (p: IconProps): JSX.Element => (
  <Base {...p}>
    <line x1="3" y1="6" x2="21" y2="6" />
    <line x1="3" y1="12" x2="21" y2="12" />
    <line x1="3" y1="18" x2="21" y2="18" />
  </Base>
);

export const CloseIcon = (p: IconProps): JSX.Element => (
  <Base {...p}>
    <line x1="18" y1="6" x2="6" y2="18" />
    <line x1="6" y1="6" x2="18" y2="18" />
  </Base>
);

export const SunIcon = (p: IconProps): JSX.Element => (
  <Base {...p}>
    <circle cx="12" cy="12" r="4" />
    <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
  </Base>
);

export const MoonIcon = (p: IconProps): JSX.Element => (
  <Base {...p}>
    <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" />
  </Base>
);

export const MonitorIcon = (p: IconProps): JSX.Element => (
  <Base {...p}>
    <rect x="2" y="3" width="20" height="14" rx="2" />
    <path d="M8 21h8M12 17v4" />
  </Base>
);

export const BellIcon = (p: IconProps): JSX.Element => (
  <Base {...p}>
    <path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" />
    <path d="M13.7 21a2 2 0 0 1-3.4 0" />
  </Base>
);

export const SearchIcon = (p: IconProps): JSX.Element => (
  <Base {...p}>
    <circle cx="11" cy="11" r="8" />
    <line x1="21" y1="21" x2="16.65" y2="16.65" />
  </Base>
);

export const GlobeIcon = (p: IconProps): JSX.Element => (
  <Base {...p}>
    <circle cx="12" cy="12" r="10" />
    <path d="M2 12h20M12 2a15 15 0 0 1 0 20 15 15 0 0 1 0-20" />
  </Base>
);

export const LogOutIcon = (p: IconProps): JSX.Element => (
  <Base {...p}>
    <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
    <path d="M16 17l5-5-5-5M21 12H9" />
  </Base>
);

export const UserIcon = (p: IconProps): JSX.Element => (
  <Base {...p}>
    <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
    <circle cx="12" cy="7" r="4" />
  </Base>
);

export const ChevronIcon = (p: IconProps): JSX.Element => (
  <Base {...p}>
    <polyline points="6 9 12 15 18 9" />
  </Base>
);

/** Points toward the reading direction's end (flips under RTL). */
export const ChevronEndIcon = ({ className, ...p }: IconProps): JSX.Element => (
  <Base className={className ?? 'h-4 w-4 rtl:-scale-x-100'} {...p}>
    <polyline points="9 18 15 12 9 6" />
  </Base>
);

/** Points toward the reading direction's start (flips under RTL). */
export const ChevronStartIcon = ({ className, ...p }: IconProps): JSX.Element => (
  <Base className={className ?? 'h-4 w-4 rtl:-scale-x-100'} {...p}>
    <polyline points="15 18 9 12 15 6" />
  </Base>
);

export const UsersIcon = (p: IconProps): JSX.Element => (
  <Base {...p}>
    <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
    <circle cx="9" cy="7" r="4" />
    <path d="M23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" />
  </Base>
);

export const ClipboardIcon = (p: IconProps): JSX.Element => (
  <Base {...p}>
    <path d="M9 2h6a1 1 0 0 1 1 1v1H8V3a1 1 0 0 1 1-1z" />
    <path d="M8 4H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2h-2" />
    <path d="m9 14 2 2 4-4" />
  </Base>
);

export const ChatIcon = (p: IconProps): JSX.Element => (
  <Base {...p}>
    <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
  </Base>
);

export const OfferIcon = (p: IconProps): JSX.Element => (
  <Base {...p}>
    <path d="M4 4h16v4H4z" />
    <path d="M4 8v12h16V8M9 12h6M9 16h6" />
  </Base>
);

export const BadgeIcon = (p: IconProps): JSX.Element => (
  <Base {...p}>
    <path d="M12 2 4 5v6c0 5 3.5 8 8 11 4.5-3 8-6 8-11V5z" />
    <path d="m9 12 2 2 4-4" />
  </Base>
);

export const FolderIcon = (p: IconProps): JSX.Element => (
  <Base {...p}>
    <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
  </Base>
);

export const FileIcon = (p: IconProps): JSX.Element => (
  <Base {...p}>
    <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
    <path d="M14 2v6h6M9 13h6M9 17h6" />
  </Base>
);

export const HomeIcon = (p: IconProps): JSX.Element => (
  <Base {...p}>
    <path d="M3 10.5 12 3l9 7.5" />
    <path d="M5 9.5V21h14V9.5" />
  </Base>
);

export const UploadIcon = (p: IconProps): JSX.Element => (
  <Base {...p}>
    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
    <path d="M17 8l-5-5-5 5M12 3v12" />
  </Base>
);

export const ShieldIcon = (p: IconProps): JSX.Element => (
  <Base {...p}>
    <path d="M12 3l7 3v5c0 4.5-3 8.5-7 10-4-1.5-7-5.5-7-10V6l7-3z" />
    <path d="M9.5 12l2 2 3.5-3.5" />
  </Base>
);

/** A fingerprint — signing in with the device's own check (passkeys: fingerprint, face, PIN). */
export const FingerprintIcon = (p: IconProps): JSX.Element => (
  <Base {...p}>
    <path d="M6.5 5.5A8 8 0 0 1 20 11.5v1" />
    <path d="M4 10a8 8 0 0 1 1-3" />
    <path d="M4.5 15.5A8 8 0 0 0 4 12.5" />
    <path d="M8 19.5c1-2 1.5-4.5 1.5-7a2.5 2.5 0 0 1 5 0c0 1 0 2-.2 3" />
    <path d="M12 12.5c0 3.5-.8 6.5-2.5 9" />
    <path d="M7.5 12.5a4.5 4.5 0 0 1 9 0c0 3-.4 5.5-1.3 8" />
    <path d="M19.5 16.5c-.2 1.3-.5 2.5-1 3.5" />
  </Base>
);

/** A padlock — a stop the sequential lock is holding shut. */
export const LockIcon = (p: IconProps): JSX.Element => (
  <Base {...p}>
    <rect x="4" y="10" width="16" height="11" rx="2" />
    <path d="M8 10V7a4 4 0 0 1 8 0v3" />
  </Base>
);

/** A map pin — a branch that has a location on it. */
export const PinIcon = (p: IconProps): JSX.Element => (
  <Base {...p}>
    <path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0z" />
    <circle cx="12" cy="10" r="3" />
  </Base>
);

/** A push pin — keeps the navigation panel open over the page (floating-nav.ts). */
export const PushPinIcon = (p: IconProps): JSX.Element => (
  <Base {...p}>
    <path d="M12 17v5" />
    <path d="M5 17h14v-1.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V6h1a2 2 0 0 0 0-4H8a2 2 0 0 0 0 4h1v4.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24z" />
  </Base>
);

export const AlertIcon = (p: IconProps): JSX.Element => (
  <Base {...p}>
    <path d="M10.3 3.3 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.3a2 2 0 0 0-3.4 0z" />
    <path d="M12 9v4M12 17h.01" />
  </Base>
);

/** A question mark in a circle: help that opens in place. The mark turns with the reading direction. */
export const HelpIcon = ({ className, ...p }: IconProps): JSX.Element => (
  <Base className={className ?? 'h-5 w-5 rtl:-scale-x-100'} {...p}>
    <circle cx="12" cy="12" r="10" />
    <path d="M9.1 9a3 3 0 0 1 5.8 1c0 2-2.9 2.6-2.9 4M12 17.5h.01" />
  </Base>
);

/** No connection: the offline banner, and a screen not saved on this phone. */
export const WifiOffIcon = (p: IconProps): JSX.Element => (
  <Base {...p}>
    <path d="M12 20h.01" />
    <path d="M8.5 16.43a5 5 0 0 1 7 0" />
    <path d="M5 12.86a10 10 0 0 1 5.17-2.69" />
    <path d="M19 12.86a10 10 0 0 0-2-1.52" />
    <path d="M2 8.82a15 15 0 0 1 4.18-2.64" />
    <path d="M22 8.82a15 15 0 0 0-11.29-3.76" />
    <path d="m2 2 20 20" />
  </Base>
);

export const InboxIcon = (p: IconProps): JSX.Element => (
  <Base {...p}>
    <path d="M22 12h-6l-2 3h-4l-2-3H2" />
    <path d="M5.5 5.5 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.5-6.5A2 2 0 0 0 16.8 5H7.2a2 2 0 0 0-1.7.5z" />
  </Base>
);

export const CheckIcon = (p: IconProps): JSX.Element => (
  <Base {...p}>
    <polyline points="20 6 9 17 4 12" />
  </Base>
);

export const ImageIcon = (p: IconProps): JSX.Element => (
  <Base {...p}>
    <rect x="3" y="3" width="18" height="18" rx="2" />
    <circle cx="8.5" cy="8.5" r="1.5" />
    <polyline points="21 15 16 10 5 21" />
  </Base>
);

export const PlusIcon = (p: IconProps): JSX.Element => (
  <Base {...p}>
    <line x1="12" y1="5" x2="12" y2="19" />
    <line x1="5" y1="12" x2="19" y2="12" />
  </Base>
);

/** The counterpart of `PlusIcon`, for a pair of zoom controls that must read as one pair. */
export const MinusIcon = (p: IconProps): JSX.Element => (
  <Base {...p}>
    <line x1="5" y1="12" x2="19" y2="12" />
  </Base>
);

export const DownloadIcon = (p: IconProps): JSX.Element => (
  <Base {...p}>
    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
    <path d="M7 10l5 5 5-5M12 15V3" />
  </Base>
);

export const EditIcon = (p: IconProps): JSX.Element => (
  <Base {...p}>
    <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
    <path d="M18.5 2.5a2.12 2.12 0 0 1 3 3L12 15l-4 1 1-4z" />
  </Base>
);

export const TrashIcon = (p: IconProps): JSX.Element => (
  <Base {...p}>
    <polyline points="3 6 5 6 21 6" />
    <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
  </Base>
);

/** Two arrows passing each other — the two seats of one car trading places. */
export const SwapIcon = (p: IconProps): JSX.Element => (
  <Base {...p}>
    <path d="M7 7h13" />
    <polyline points="16 3 20 7 16 11" />
    <path d="M17 17H4" />
    <polyline points="8 13 4 17 8 21" />
  </Base>
);

/** A clock with its hand turned back — the record of what already happened. */
export const HistoryIcon = (p: IconProps): JSX.Element => (
  <Base {...p}>
    <path d="M3 12a9 9 0 1 0 3-6.7" />
    <polyline points="3 3 3 8 8 8" />
    <polyline points="12 7 12 12 15 14" />
  </Base>
);

/** Six dots in two columns — "grab here to move this row". */
export const GripIcon = (p: IconProps): JSX.Element => (
  <Base {...p}>
    <circle cx="9" cy="6" r="1" />
    <circle cx="15" cy="6" r="1" />
    <circle cx="9" cy="12" r="1" />
    <circle cx="15" cy="12" r="1" />
    <circle cx="9" cy="18" r="1" />
    <circle cx="15" cy="18" r="1" />
  </Base>
);

export const LinkIcon = (p: IconProps): JSX.Element => (
  <Base {...p}>
    <path d="M10 13a5 5 0 0 0 7.07 0l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
    <path d="M14 11a5 5 0 0 0-7.07 0l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
  </Base>
);

export const BuildingIcon = (p: IconProps): JSX.Element => (
  <Base {...p}>
    <rect x="4" y="2" width="16" height="20" rx="1" />
    <path d="M9 22v-4h6v4M8 6h.01M12 6h.01M16 6h.01M8 10h.01M12 10h.01M16 10h.01M8 14h.01M12 14h.01M16 14h.01" />
  </Base>
);

export const SitemapIcon = (p: IconProps): JSX.Element => (
  <Base {...p}>
    <rect x="9" y="2" width="6" height="5" rx="1" />
    <rect x="2" y="17" width="6" height="5" rx="1" />
    <rect x="16" y="17" width="6" height="5" rx="1" />
    <path d="M12 7v5M5 17v-2a1 1 0 0 1 1-1h12a1 1 0 0 1 1 1v2" />
  </Base>
);

export const LayersIcon = (p: IconProps): JSX.Element => (
  <Base {...p}>
    <polygon points="12 2 22 8.5 12 15 2 8.5 12 2" />
    <polyline points="2 15.5 12 22 22 15.5" />
  </Base>
);

export const TagIcon = (p: IconProps): JSX.Element => (
  <Base {...p}>
    <path d="M20.59 13.41 12 22l-9-9V3h10l7.59 7.59a2 2 0 0 1 0 2.82z" />
    <circle cx="7.5" cy="7.5" r="1.5" />
  </Base>
);

export const StarIcon = (p: IconProps): JSX.Element => (
  <Base {...p}>
    <path d="m12 17.27 6.18 3.73-1.64-7.03L22 9.24l-7.19-.61L12 2 9.19 8.63 2 9.24l5.46 4.73L5.82 21z" />
  </Base>
);

/** A page with a navigation column down its start edge — the rail shell, in one glyph. */
export const SidebarIcon = (p: IconProps): JSX.Element => (
  <Base {...p}>
    <rect x="3" y="4" width="18" height="16" rx="2" />
    <path d="M9 4v16" />
  </Base>
);

export const GridIcon = (p: IconProps): JSX.Element => (
  <Base {...p}>
    <rect x="3" y="3" width="7" height="7" rx="1" />
    <rect x="14" y="3" width="7" height="7" rx="1" />
    <rect x="14" y="14" width="7" height="7" rx="1" />
    <rect x="3" y="14" width="7" height="7" rx="1" />
  </Base>
);

/** Scope B1 — the payroll reports row. Bars over an axis: a grouped total, which is what it opens. */
export const ChartIcon = (p: IconProps): JSX.Element => (
  <Base {...p}>
    <path d="M3 3v18h18" />
    <rect x="7" y="12" width="3" height="6" rx="1" />
    <rect x="12" y="8" width="3" height="10" rx="1" />
    <rect x="17" y="5" width="3" height="13" rx="1" />
  </Base>
);

export const EyeIcon = (p: IconProps): JSX.Element => (
  <Base {...p}>
    <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
    <circle cx="12" cy="12" r="3" />
  </Base>
);

/** The revealed state's counterpart: the same eye, struck through. */
export const EyeOffIcon = (p: IconProps): JSX.Element => (
  <Base {...p}>
    <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72 1.07A9.12 9.12 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94" />
    <path d="M14.12 14.12a3 3 0 1 1-4.24-4.24" />
    <line x1="1" y1="1" x2="23" y2="23" />
  </Base>
);

export const CornerDownIcon = (p: IconProps): JSX.Element => (
  <Base {...p}>
    <polyline points="9 10 4 15 9 20" />
    <path d="M20 4v7a4 4 0 0 1-4 4H4" />
  </Base>
);

// ── Fleet glyphs (FW-1) — same stroke style, registered in the sidebar icon registry ─────────

export const TruckIcon = (p: IconProps): JSX.Element => (
  <Base {...p}>
    <path d="M1 6a1 1 0 0 1 1-1h11v11H2a1 1 0 0 1-1-1V6z" />
    <path d="M13 9h4l4 4v2a1 1 0 0 1-1 1h-1" />
    <circle cx="6.5" cy="17.5" r="2" />
    <circle cx="16.5" cy="17.5" r="2" />
    <path d="M8.5 17.5H13M13 16v1.5" />
  </Base>
);

export const GaugeIcon = (p: IconProps): JSX.Element => (
  <Base {...p}>
    <path d="M20.5 15.5a9 9 0 1 0-17 0" />
    <path d="M12 13l4-4" />
    <circle cx="12" cy="14" r="1.5" />
    <path d="M5 19h14" />
  </Base>
);

export const WrenchIcon = (p: IconProps): JSX.Element => (
  <Base {...p}>
    <path d="M14.7 6.3a4.5 4.5 0 0 0-6 5.4L3 17.4a2 2 0 0 0 0 2.9l.7.7a2 2 0 0 0 2.9 0l5.7-5.7a4.5 4.5 0 0 0 5.4-6l-3 3-2.8-.7-.7-2.8 3-3z" />
  </Base>
);

export const CalendarIcon = (p: IconProps): JSX.Element => (
  <Base {...p}>
    <rect x="3" y="4" width="18" height="18" rx="2" />
    <line x1="16" y1="2" x2="16" y2="6" />
    <line x1="8" y1="2" x2="8" y2="6" />
    <line x1="3" y1="10" x2="21" y2="10" />
  </Base>
);

export const BriefcaseIcon = (p: IconProps): JSX.Element => (
  <Base {...p}>
    <rect x="2" y="7" width="20" height="14" rx="2" />
    <path d="M9 7V5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2M2 13h20" />
  </Base>
);

export const CogIcon = (p: IconProps): JSX.Element => (
  <Base {...p}>
    <circle cx="12" cy="12" r="3" />
    <path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1.04 1.56V21a2 2 0 1 1-4 0v-.09a1.7 1.7 0 0 0-1.04-1.56 1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.7 1.7 0 0 0 4.6 15a1.7 1.7 0 0 0-1.56-1.04H3a2 2 0 1 1 0-4h.09A1.7 1.7 0 0 0 4.65 8.9a1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.7 1.7 0 0 0 1.87.34h.09A1.7 1.7 0 0 0 10.14 3V3a2 2 0 1 1 4 0v.09a1.7 1.7 0 0 0 1.04 1.56 1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.7 1.7 0 0 0-.34 1.87v.09a1.7 1.7 0 0 0 1.56 1.04H21a2 2 0 1 1 0 4h-.09a1.7 1.7 0 0 0-1.56 1.04z" />
  </Base>
);

/** Circular arrow with a start tick — "put this back the way it was", for the filter reset. */
export const ResetIcon = (p: IconProps): JSX.Element => (
  <Base {...p}>
    <path d="M3 12a9 9 0 1 0 3-6.7" />
    <path d="M3 4v5h5" />
  </Base>
);

/**
 * An arrow turning back on itself — "undo that decision", for a record put back where it was. Not
 * `ResetIcon`: that one already means "clear the filters" on the same screens. Points back along
 * the reading direction, so flip it under RTL.
 */
export const UndoIcon = (p: IconProps): JSX.Element => (
  <Base {...p}>
    <path d="M9 14 4 9l5-5" />
    <path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" />
  </Base>
);

/** Goods that go back where they came from: the undo arrow, turned with the reading direction. */
export const ReturnIcon = ({ className = 'h-5 w-5', ...p }: IconProps): JSX.Element => (
  <UndoIcon className={`${className} rtl:-scale-x-100`} {...p} />
);

/** The "more actions" affordance — three dots, no direction, so it does not flip under RTL. */
export const MoreIcon = (p: IconProps): JSX.Element => (
  <Base {...p}>
    <circle cx="12" cy="5" r="1" />
    <circle cx="12" cy="12" r="1" />
    <circle cx="12" cy="19" r="1" />
  </Base>
);

/** A scannable code: three finder squares and a scatter of modules. Symmetric, so RTL leaves it. */
export const QrIcon = (p: IconProps): JSX.Element => (
  <Base {...p}>
    <rect x="3" y="3" width="7" height="7" rx="1" />
    <rect x="14" y="3" width="7" height="7" rx="1" />
    <rect x="3" y="14" width="7" height="7" rx="1" />
    <path d="M14 14h3v3h-3z" />
    <path d="M21 14v3M14 21h3M20 20h1" />
  </Base>
);

/** Leaves this console — an arrow out of its frame. Points "away", which is not a reading direction. */
export const ExternalLinkIcon = (p: IconProps): JSX.Element => (
  <Base {...p}>
    <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
    <path d="M15 3h6v6" />
    <path d="M10 14 21 3" />
  </Base>
);

/**
 * Suspend / resume, for a record taken out of use rather than deleted. Two glyphs rather than one
 * power symbol: the button shows what pressing it DOES, and "pause" and "play" say that where a
 * single on/off mark only says what the record currently is.
 */
export const PauseIcon = (p: IconProps): JSX.Element => (
  <Base {...p}>
    <rect x="6" y="4" width="4" height="16" rx="1" />
    <rect x="14" y="4" width="4" height="16" rx="1" />
  </Base>
);

export const PlayIcon = (p: IconProps): JSX.Element => (
  <Base {...p}>
    <path d="M7 4.5v15l12-7.5z" />
  </Base>
);

/** Print. The paper-out-of-a-printer glyph, for an action that produces a physical page. */
export const PrinterIcon = (p: IconProps): JSX.Element => (
  <Base {...p}>
    <path d="M6 9V3h12v6" />
    <path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" />
    <rect x="6" y="14" width="12" height="7" rx="1" />
  </Base>
);

/** A mobile phone — the handset with its speaker slot and button, for the SIM lines' register. */
export const PhoneIcon = (p: IconProps): JSX.Element => (
  <Base {...p}>
    <rect x="6" y="2" width="12" height="20" rx="2.5" />
    <path d="M10.5 5h3M12 18h.01" />
  </Base>
);

/** A receipt — the torn-edged slip with its lines, for a screen of money written on paper. */
export const ReceiptIcon = (p: IconProps): JSX.Element => (
  <Base {...p}>
    <path d="M5 2h14v20l-2.5-1.5L14 22l-2-1.5L10 22l-2.5-1.5L5 22z" />
    <path d="M9 7h6M9 11h6M9 15h4" />
  </Base>
);

/**
 * A banknote — the Operations module (العمليات), which moves cash. «العمليات تبقي ايقونة فلوس».
 * One note and nothing under it: a line beneath turned it into a screen on a stand, i.e. IT's monitor.
 */
export const CashIcon = (p: IconProps): JSX.Element => (
  <Base {...p}>
    <rect x="2" y="6" width="20" height="12" rx="2" />
    <circle cx="12" cy="12" r="2" />
    <path d="M6 12h.01M18 12h.01" />
  </Base>
);

/**
 * A cash machine — the ATM module (الصراف الآلي): a body with its screen and keypad, the ledge, and
 * a note coming out under it. «الصراف الآلى تبقي Machine». The keypad is what keeps it from reading as
 * a printer, which a screen over a sheet of paper otherwise is; every gap stays open at 16px.
 */
export const AtmIcon = (p: IconProps): JSX.Element => (
  <Base {...p}>
    <path d="M4 15V4a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v11" />
    <path d="M2 15h20" />
    <rect x="8" y="5.5" width="8" height="3" rx="1" />
    <path d="M9 11.5h.01M12 11.5h.01M15 11.5h.01" />
    <path d="M7 15v5a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1v-5" />
  </Base>
);

/**
 * Stacked bars with a glint — the Gold Vault module (خزائن الذهب). Bars rather than a safe: a safe
 * with a dial is a rectangle with a circle, which at sidebar size is the banknote again.
 */
export const GoldIcon = (p: IconProps): JSX.Element => (
  <Base {...p}>
    <path d="M2 21l2-6.5h6l2 6.5z" />
    <path d="M12 21l2-6.5h6l2 6.5z" />
    <path d="M7 12.5L9 6h6l2 6.5z" />
    <path d="M19 2v3M17.5 3.5h3" />
  </Base>
);

/**
 * A clipboard with its tick and a warning sign at its corner — the Compliance and Risks module
 * (الالتزام والمخاطر): the tick is the compliance, the sign is the risk. One tick and no ruled lines,
 * and a mark in the sign a little finer than the rest: at rail size more than that closes up.
 */
export const ComplianceIcon = (p: IconProps): JSX.Element => (
  <Base {...p}>
    <path d="M15.5 4H19a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-3" />
    <path d="M9 4H6a2 2 0 0 0-2 2v4" />
    <rect x="9" y="1.8" width="6.5" height="4" rx="1" />
    <path d="m13 11.5 1.5 1.5 2.5-2.7" />
    <path d="M7.5 12.5 2 22h11z" />
    <path strokeWidth={1.7} d="M7.5 16.5v1.8M7.5 20v.01" />
  </Base>
);

/**
 * A guard in a peaked cap inside a shield — the Security Administration module (إدارة الأمن). The cap
 * is solid and the lines inside the shield finer than the set's 2: a whole figure has to stay
 * readable in half the box, and the solid cap is what says guard and not merely a person.
 */
export const GuardIcon = (p: IconProps): JSX.Element => (
  <Base {...p}>
    <path strokeWidth={1.9} d="M12 1.5 3 4.7v6.5c0 5.5 3.9 9 9 11.3 5.1-2.3 9-5.8 9-11.3V4.7z" />
    <path strokeWidth={1} fill="currentColor" d="M7.2 8.6 12 6l4.8 2.6-1.6 2H8.8z" />
    <path strokeWidth={1.5} d="M9.3 10.8h5.4v.7a2.7 2.7 0 0 1-5.4 0z" />
    <path strokeWidth={1.7} d="M6.3 18.2A3 3 0 0 1 9.2 16h5.6a3 3 0 0 1 2.9 2.2" />
  </Base>
);

/**
 * A packed carton, its flaps closed and its seam down the middle — an item the stores keep. The
 * Administrative Affairs module tile (OD-62.1 A) and its Items row.
 */
export const BoxIcon = (p: IconProps): JSX.Element => (
  <Base {...p}>
    <path d="M21 7.5 12 3 3 7.5v9L12 21l9-4.5z" />
    <path d="M3 7.5 12 12l9-4.5" />
    <path d="M12 12v9" />
    <path d="m7.5 5.25 9 4.5" />
  </Base>
);

/**
 * A store shed: a wide pitched roof over a roller door — a warehouse, not a home (no door of a
 * house, and the roof runs the whole width). The Warehouses row of Administrative Affairs.
 */
export const WarehouseIcon = (p: IconProps): JSX.Element => (
  <Base {...p}>
    <path d="M2 21V8.5L12 3l10 5.5V21" />
    <path d="M6 21V11h12v10" />
    <path d="M6 14.5h12M6 18h12" />
  </Base>
);

/** A trolley on two wheels — what is bought: the Purchase orders row of Administrative Affairs. */
export const CartIcon = (p: IconProps): JSX.Element => (
  <Base {...p}>
    <circle cx="9" cy="20" r="1.5" />
    <circle cx="18" cy="20" r="1.5" />
    <path d="M2 3h3l2.6 11.5a1.5 1.5 0 0 0 1.5 1.2h8.3a1.5 1.5 0 0 0 1.5-1.2L21 7H6" />
  </Base>
);

/** A cake with a candle — a birthday. */
export const CakeIcon = (p: IconProps): JSX.Element => (
  <Base {...p}>
    <path d="M20 21v-8a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8" />
    <path d="M4 16s.5-1 2-1 2.5 2 4 2 2.5-2 4-2 2.5 2 4 2 2-1 2-1" />
    <path d="M2 21h20" />
    <path d="M7 8v3" />
    <path d="M12 8v3" />
    <path d="M17 8v3" />
    <path d="M7 4h.01" />
    <path d="M12 4h.01" />
    <path d="M17 4h.01" />
  </Base>
);

/** A camera — take or change a photo. */
export const CameraIcon = (p: IconProps): JSX.Element => (
  <Base {...p}>
    <path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z" />
    <circle cx="12" cy="13" r="3" />
  </Base>
);

/** Rotate a quarter turn clockwise. */
export const RotateCwIcon = (p: IconProps): JSX.Element => (
  <Base {...p}>
    <path d="M21 12a9 9 0 1 1-3-6.7L21 8" />
    <path d="M21 3v5h-5" />
  </Base>
);

/** Rotate a quarter turn counter-clockwise. */
export const RotateCcwIcon = (p: IconProps): JSX.Element => (
  <Base {...p}>
    <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
    <path d="M3 3v5h5" />
  </Base>
);

/** Crop. */
export const CropIcon = (p: IconProps): JSX.Element => (
  <Base {...p}>
    <path d="M6 2v14a2 2 0 0 0 2 2h14" />
    <path d="M18 22V8a2 2 0 0 0-2-2H2" />
  </Base>
);

/** A magic wand: something the system does by itself (the ID card's automatic cut and turn). */
export const WandIcon = (p: IconProps): JSX.Element => (
  <Base {...p}>
    <path d="m15 4 5 5" />
    <path d="M17.5 6.5 4 20" />
    <path d="M9 3v2M8 4h2M4 8v2M3 9h2M20 14v2M19 15h2" />
  </Base>
);

/** An identity card: a photo square and two lines of text. */
export const IdCardIcon = (p: IconProps): JSX.Element => (
  <Base {...p}>
    <rect x="2" y="5" width="20" height="14" rx="2" />
    <circle cx="8" cy="11" r="2" />
    <path d="M5 16c.6-1.4 1.7-2 3-2s2.4.6 3 2" />
    <path d="M14 10h5M14 14h3" />
  </Base>
);

/** Two hands shaking: Marketing and Contracts, the department that makes the company's contracts. */
export const HandshakeIcon = (p: IconProps): JSX.Element => (
  <Base {...p}>
    <path d="m11 17 2 2a1 1 0 1 0 3-3" />
    <path d="m14 14 2.5 2.5a1 1 0 1 0 3-3l-3.88-3.88a3 3 0 0 0-4.24 0l-.88.88a1 1 0 1 1-3-3l2.81-2.81a5.79 5.79 0 0 1 7.06-.87l.47.28a2 2 0 0 0 1.42.25L21 4" />
    <path d="m21 3 1 11h-2" />
    <path d="M3 3 2 14l6.5 6.5a1 1 0 1 0 3-3" />
    <path d="M3 4h8" />
  </Base>
);
