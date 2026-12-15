// A row's logo, or its lettered badge.
//
// The marks are loaded lazily, in a chunk of their own (`AttendanceAreasPage`'s idiom for Leaflet):
// the System Administration chunk carries the page, not forty brand paths. While that chunk loads
// — and if it cannot, offline or after a deploy renamed it — every row shows its lettered badge,
// so the page never waits on a logo and never fails for one. A failed load is still announced to
// the app (`vite:preloadError`, `platform/app/stale-build.ts`), which reloads into the new build
// when that is what happened.
import { lazy, Suspense, type ComponentType, type ReactNode } from 'react';
import { type SoftwareCategory, type SoftwareLogoKey } from '@ecms/contracts';
import { LetterBadge } from './LetterBadge';

interface BrandIconProps {
  logoKey: SoftwareLogoKey;
  /** What stands in when the logo chunk could not be loaded. */
  fallback: ReactNode;
}

const Unavailable = ({ fallback }: BrandIconProps): JSX.Element => <>{fallback}</>;

const BrandIcon = lazy(async (): Promise<{ default: ComponentType<BrandIconProps> }> => {
  try {
    return await import('./SoftwareBrandIcon');
  } catch {
    return { default: Unavailable };
  }
});

export const SoftwareLogo = ({
  logoKey,
  name,
  category,
}: {
  logoKey: SoftwareLogoKey | null;
  name: string;
  category: SoftwareCategory;
}): JSX.Element => {
  const badge = <LetterBadge name={name} category={category} />;
  if (logoKey === null) return badge;
  return (
    <Suspense fallback={badge}>
      <BrandIcon logoKey={logoKey} fallback={badge} />
    </Suspense>
  );
};
