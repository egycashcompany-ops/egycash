// One row's logo: the brand's mark in its own colour, on a fixed tile (the mobile lines' idiom,
// `it/components/MobileNetworkLogo.tsx`). The default export is what `SoftwareLogo` loads lazily —
// this file is the door to the logo chunk, and nothing else in the app imports it.
//
// The colour is an ATTRIBUTE (`fill`), never a class: Tailwind builds classes from the literals it
// reads in the source, and forty brand colours are data, not styles.
import { type SoftwareLogoKey } from '@ecms/contracts';
import { cn } from '../../../../shared/lib/cn';
import { STACK_LOGOS, tileFor } from '../lib/stack-logos';

const TILE = {
  light: 'border-slate-200 bg-white dark:border-slate-700',
  dark: 'border-slate-700 bg-slate-800',
} as const;

/** Decorative: the row's name sits beside it, and a screen reader would read it twice. */
const SoftwareBrandIcon = ({ logoKey }: { logoKey: SoftwareLogoKey }): JSX.Element => {
  const icon = STACK_LOGOS[logoKey];
  return (
    <span
      aria-hidden="true"
      data-logo={logoKey}
      className={cn(
        'inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border p-1 shadow-sm',
        TILE[tileFor(icon.hex)],
      )}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" className="h-full w-full">
        <path d={icon.path} fill={`#${icon.hex}`} />
      </svg>
    </span>
  );
};

export default SoftwareBrandIcon;
