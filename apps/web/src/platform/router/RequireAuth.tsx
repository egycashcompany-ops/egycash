// Auth route guard: holds render while the session bootstrap is still resolving (`unknown`),
// then either renders the protected subtree or redirects to /login. The server is the real
// authority; this only shapes navigation. FIRST-LOGIN GATE (auth design 4.2): while the
// account is flagged `mustChangePassword`, every protected route renders the change screen
// instead — the API enforces the same rule server-side.
//
// What it renders for a status and a path is `platform/offline/route-gate.ts`'s answer; this only
// draws it. Without a copy on the phone the answers are the ones above. With one (offline-mode
// design §3.1, §3.4): `locked` draws the unlock screen on every protected route, and `offline` (the
// copy open, no session) draws only the routes that open from it, and blocks every other one. The
// copy's own idle lock is not mounted here: it runs from `start.ts` whenever the status is
// `offline`, on the routes this guard does not wrap too.
import { type ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useAppSelector } from '../../store';
import { ForcePasswordChangePage } from '../auth/ForcePasswordChangePage';
import { IdleSessionGuard } from '../auth/IdleSessionGuard';
import { PresenceHeartbeat } from '../presence/PresenceHeartbeat';
import { offlineRoutes } from '../offline/allow-list';
import { OfflineRouteBlocked } from '../offline/OfflineRouteBlocked';
import { routeGate } from '../offline/route-gate';
import { UnlockScreen } from '../offline/UnlockScreen';

export const RequireAuth = ({ children }: { children: ReactNode }): ReactNode => {
  const status = useAppSelector((state) => state.auth.status);
  const mustChange = useAppSelector((state) => state.auth.me?.mustChangePassword ?? false);
  const { pathname } = useLocation();
  const gate = routeGate({
    status,
    path: pathname,
    mustChangePassword: mustChange,
    routes: offlineRoutes(),
  });
  if (gate.kind === 'wait') return null;
  // The copy, locked: nothing decrypted, no name, one action.
  if (gate.kind === 'unlock') return <UnlockScreen />;
  // The copy, open, and no session: no inactivity guard and no heartbeat, which keep a session.
  // The copy's own lock is `start.ts`'s, for as long as the status is `offline`, whatever the route.
  if (gate.kind === 'offline') return gate.open ? children : <OfflineRouteBlocked />;
  if (gate.kind === 'signIn') return <Navigate to="/login" replace />;
  if (gate.kind === 'changePassword') return <ForcePasswordChangePage />;
  // Mounted HERE rather than higher up, and as its own component rather than hooks in this one:
  // the inactivity count belongs to a session, so it starts when one exists and is torn down
  // with it — and this component's early returns above make it no place for a hook.
  //
  // The presence heartbeat lives beside it for the same reason: «who is working now» is asked of
  // a staff session, and only while one exists.
  return (
    <IdleSessionGuard>
      <PresenceHeartbeat />
      {children}
    </IdleSessionGuard>
  );
};
