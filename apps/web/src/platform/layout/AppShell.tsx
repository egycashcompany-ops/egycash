// The ECMS application shell: a fixed command bar (top) + navigation rail (start) around a scrolling
// content area, plus the global ⌘K command palette. One consistent frame for every screen. The shell
// is data-driven (nav from GET /platform/me/applications) and unchanged at the backend/route level.
import { useEffect, useState } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { Sidebar } from './Sidebar';
import { Topbar } from './Topbar';
import { CommandPalette } from '../navigation/CommandPalette';
import { NavPrefsProvider, useNavPrefs } from '../navigation/NavPrefs';
import { useMyApplications } from '../navigation/me-applications-queries';
import { flattenApps } from '../navigation/nav-model';
import { OfflineBanner } from '../offline/OfflineBanner';
import { InstallAppPrompt } from '../app/InstallAppPrompt';

// Record the current page into Recents (for the palette + future surfaces).
const RecentTracker = (): null => {
  const { pathname } = useLocation();
  const { data = [] } = useMyApplications();
  const { recordRecent } = useNavPrefs();
  useEffect(() => {
    const apps = flattenApps(data);
    let bestId: string | null = null;
    let bestLen = -1;
    for (const a of apps) {
      if (
        (pathname === a.route || pathname.startsWith(`${a.route}/`)) &&
        a.route.length > bestLen
      ) {
        bestLen = a.route.length;
        bestId = a.id;
      }
    }
    if (bestId !== null) recordRecent(bestId);
  }, [pathname, data, recordRecent]);
  return null;
};

const Shell = (): JSX.Element => {
  const [paletteOpen, setPaletteOpen] = useState(false);
  const { pathname } = useLocation();

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if ((e.metaKey || e.ctrlKey) && (e.key === 'k' || e.key === 'K')) {
        e.preventDefault();
        setPaletteOpen(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    // `h-screen` is a phone browser's height with its bars hidden: with them shown, the foot of the page
    // stands under them. The ATM crew cards pin «حفظ» there, so they ask for the height in sight.
    <div className="flex h-screen flex-col overflow-hidden bg-slate-50 has-[[data-atm-crew-touch]]:h-dvh dark:bg-slate-950" data-surface="canvas">
      <RecentTracker />
      <Topbar onOpenSearch={() => setPaletteOpen(true)} />
      {/* Not online: said once here rather than in a toast per screen (offline-mode §3.8). */}
      <OfflineBanner className="shrink-0 border-b border-amber-200 dark:border-amber-900" />
      <div className="flex min-h-0 flex-1">
        <Sidebar />
        {/* A FLEX COLUMN, so a page can ask to be exactly this tall.
            `main` gets its height from being stretched as a flex item, which gives it a used
            height but leaves its computed `height` at `auto` — and a percentage height on a child
            resolves against the COMPUTED value, so `h-full` inside here silently did nothing and
            the page grew instead. A flex column hands the give to the child that asks for it,
            which is what `PageContainer fullHeight` does. Every other page's container is
            `shrink-0`, so nothing that used to grow past this box stops doing so. */}
        <main className="flex min-w-0 flex-1 flex-col overflow-y-auto">
          {/* Keyed on the path so each navigation settles in with a subtle fade instead of a hard cut. */}
          <div key={pathname} className="flex min-h-0 flex-1 flex-col animate-fade-in">
            <Outlet />
          </div>
        </main>
      </div>
      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />
      {/* A phone with ECMS open in a browser tab is offered the install (`app/install-offer.ts`). */}
      <InstallAppPrompt />
    </div>
  );
};

export const AppShell = (): JSX.Element => (
  // NavPrefsProvider keeps pinned/recents in sync across the rail, panel, and palette.
  <NavPrefsProvider>
    <Shell />
  </NavPrefsProvider>
);
