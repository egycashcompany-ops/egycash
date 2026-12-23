import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { Provider } from 'react-redux';
import { QueryClientProvider } from '@tanstack/react-query';
import { store } from './store';
import { signedOut } from './store/authSlice';
import { queryClient } from './shared/lib/query-client';
import { setActiveBranch, setOnAuthLost, setOnRequestOutcome } from './shared/lib/api-client';
import { ThemeProvider } from './platform/theme/ThemeProvider';
import { PreferenceSync } from './platform/preferences/PreferenceSync';
import { ErrorBoundary } from './platform/app/ErrorBoundary';
import { Toaster } from './shared/ui/toast/Toaster';
import { App } from './platform/app/App';
import { readStoredBranch } from './platform/layout/BranchSwitcher';
import { reloadIntoNewBuild } from './platform/app/stale-build';
import { reportRequestOutcome, startConnectivity } from './platform/offline/connectivity';
import { reconnect } from './platform/offline/reconnect';
import { startOffline } from './platform/offline/start';
import { startPendingSignOut } from './platform/auth/pending-sign-out';
import { startInstallOffer } from './platform/app/install-offer';
import './styles.css';

// This page signs out: the store and the cache. One state flip — RequireAuth then renders a single
// redirect to /login.
//
// The offline copy (offline-mode design §3.8): a page showing it (`offline`, `locked`) holds no
// session, so there is none to lose: it keeps what it shows, and nothing is started. The refresh
// refused there was made for that page (the reconnect sequence's own step 1, or the pending
// sign-out's completion), and the trigger that made it runs the sequence; starting it again here
// would refresh again, be refused again, and loop. A page with a session signs out, and then, with
// a copy on the phone, the reconnect sequence decides what the copy does
// (`platform/offline/reconnect.ts`): an auth loss never wipes it by itself (an inactivity close and
// a stolen-cookie check keep it), the grant check answers. With no copy on the phone the sequence
// does nothing, and this is the sign-out it was.
const signOutHere = (): void => {
  const { status } = store.getState().auth;
  if (status !== 'offline' && status !== 'locked') {
    store.dispatch(signedOut());
    queryClient.clear();
    void reconnect.run();
  }
};

// Organized sign-out on definitive auth loss (failed silent refresh). Fired once per failed refresh
// by the api-client's shared single-flight promise, never once per waiting request. On a page that
// had a session it starts the reconnect sequence too (above).
setOnAuthLost(signOutHere);

// Whether this page is online (offline-mode design §3.8): the browser's own word, every request's
// outcome, and a probe of `/health/live` while not online. It drives TanStack's online manager, so
// queries pause on their data instead of failing, and started before anything is fetched, so a page
// opened with no network pauses from its first query. Mutations never pause (ADR-044).
startConnectivity();
setOnRequestOutcome(reportRequestOutcome);

// The offline copy's own triggers (offline-mode design §3.1, `platform/offline/start.ts`): another
// tab's lock, the clock rules at boot and on `visibilitychange`, the copy key dropped when the
// session or the open copy ends, the warm of the offline screens' code, `persist()`, the persister,
// the prefetch, and the reconnect sequence on the return to `online` and after each move to
// `signedIn`. On a phone holding no copy each finds none and does nothing. After the connectivity
// store, which the warm and the reconnect wait on.
startOffline();

// The command bar's branch narrowing, restored before anything is fetched — otherwise the session
// bootstrap and the first screen would both answer unnarrowed and then quietly change under the
// user once the switcher mounted.
setActiveBranch(readStoredBranch());

// A sign-out made without the network is still owed (offline-mode design §3.8): the page then starts
// signed out, before the first render, so the session bootstrap never runs and the sign-in page
// shows at once, offline too. The sign-out is completed now when online (a renewal with
// `presence: false`, then the logout), and again at every return to `online`
// (`platform/auth/pending-sign-out.ts`). After the connectivity store, which says whether this
// page is online.
startPendingSignOut({ signedOutHere: signOutHere });

// `beforeinstallprompt` can fire before the first render: the install offer keeps it from here.
startInstallOffer();

// A tab opened before a deploy asks for chunks that deploy removed (`platform/app/stale-build.ts`).
// Vite announces EVERY failed dynamic import with this event — the screens React lazy-loads and the
// libraries loaded on demand alike — so this is the one place that sees them all. The error is
// left to travel on: the boundary it reaches shows the updating notice until the reload lands.
window.addEventListener('vite:preloadError', () => {
  reloadIntoNewBuild();
});

// The installed-app service worker (see `public/sw.js` for what it does and refuses to do).
//
// Production only. On the dev server a worker would sit in front of Vite's module graph and serve
// HMR yesterday's modules, which is a confusing failure to debug and buys nothing — nobody
// installs localhost. Registration is fire-and-forget and its failure is not the app's problem:
// a browser without service workers, a private window that refuses them, or a deployment served
// without `sw.js` all still run ECMS exactly as before.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    void navigator.serviceWorker
      .register(`${import.meta.env.BASE_URL}sw.js`, { scope: import.meta.env.BASE_URL })
      .catch(() => undefined);
  });
}

const container = document.getElementById('root');
if (container === null) throw new Error('missing #root');

createRoot(container).render(
  <StrictMode>
    <Provider store={store}>
      {/* Outside ThemeProvider on purpose: this decides WHICH theme and locale are in the store,
          and ThemeProvider/useDirection then apply whatever it decided. */}
      <PreferenceSync>
        <ThemeProvider>
          <QueryClientProvider client={queryClient}>
            <ErrorBoundary>
              <App />
            </ErrorBoundary>
            <Toaster />
          </QueryClientProvider>
        </ThemeProvider>
      </PreferenceSync>
    </Provider>
  </StrictMode>,
);
