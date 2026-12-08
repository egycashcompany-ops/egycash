// What a protected route renders, from the session's status and the path asked for (offline-mode
// design §3.1, §3.4, §3.6). `RequireAuth` asks this and draws the answer; it decides nothing itself.
//
// The statuses that exist without a copy answer exactly as before the offline mode:
//   · `unknown`   — `wait`: the bootstrap is still resolving, nothing is drawn;
//   · `signedOut` — `signIn`: a redirect to the sign-in page;
//   · `signedIn`  — `changePassword` while the account must change its password (the first-login
//                   gate), otherwise `session`: the route, with the inactivity guard and the
//                   presence heartbeat.
// The copy's two:
//   · `locked`    — `unlock`: the unlock screen, on every protected route, whatever the path;
//   · `offline`   — `offline`: the copy is open and no session is live. Only the routes that
//                   registered as offline routes open (`allow-list.ts`, the platform's `/` and
//                   HR's); every other one is blocked (`OfflineRouteBlocked`, never a spinner or a
//                   reload). Either way the session's guard and heartbeat are not mounted: there
//                   is no session to keep. The copy's own lock is `start.ts`'s, on every route.
//
// A path is matched as the router matches it: exactly (never a prefix, so `/attendance/daily` is
// not `/attendance`), case-insensitively, and with a trailing slash ignored. The first-login gate
// does not apply offline: it is the server's rule for a session, and offline there is none.
import { type AuthStatus } from '../../store/authSlice';
import { type OfflineRoute } from './allow-list';

export type RouteGate =
  | { kind: 'wait' }
  | { kind: 'signIn' }
  | { kind: 'unlock' }
  /** The copy is open: `open` says whether this path is one that opens from it. */
  | { kind: 'offline'; open: boolean }
  | { kind: 'changePassword' }
  | { kind: 'session' };

/** A path as the router compares it: lower case, without a trailing slash (`/` stays `/`). */
const normalized = (path: string): string => {
  const lower = path.toLowerCase();
  const trimmed = lower.replace(/\/+$/, '');
  return trimmed === '' ? '/' : trimmed;
};

/** Whether `path` is exactly one of the registered offline routes. */
export const isOfflinePath = (
  path: string,
  routes: readonly Pick<OfflineRoute, 'path'>[],
): boolean => {
  const asked = normalized(path);
  return routes.some((route) => normalized(route.path) === asked);
};

export interface RouteGateInput {
  status: AuthStatus;
  /** The location's pathname, below the router's basename. */
  path: string;
  mustChangePassword: boolean;
  /** The routes that open from the copy (`offlineRoutes()`). */
  routes: readonly Pick<OfflineRoute, 'path'>[];
}

/** What `RequireAuth` renders for this status and path. */
export const routeGate = ({
  status,
  path,
  mustChangePassword,
  routes,
}: RouteGateInput): RouteGate => {
  switch (status) {
    case 'unknown':
      return { kind: 'wait' };
    case 'signedOut':
      return { kind: 'signIn' };
    case 'locked':
      return { kind: 'unlock' };
    case 'offline':
      return { kind: 'offline', open: isOfflinePath(path, routes) };
    case 'signedIn':
      return mustChangePassword ? { kind: 'changePassword' } : { kind: 'session' };
  }
};
