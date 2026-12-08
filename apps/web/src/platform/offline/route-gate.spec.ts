// What `RequireAuth` renders for a status and a path (offline-mode design §3.1, §3.4, §3.6, §6):
// `locked` the unlock screen on every protected route; `offline` a registered route, and any other
// as blocked; `unknown`, `signedOut` and `signedIn` as before the offline mode. The routes are the ones the app registers: the platform's `/` and HR's.
//
// The rendered trees are `offline-screens.spec.tsx`'s; `RequireAuth`'s wiring is
// `platform/router/require-auth-wiring.spec.ts`'s.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { type AuthStatus } from '../../store/authSlice';
import { registerOffline } from '../../modules/hr/offline';
import { offlineRoutes, resetOfflineRegistry } from './allow-list';
import { isOfflinePath, routeGate, type RouteGate } from './route-gate';

/** Every protected area App.tsx mounts, and a few of their screens. */
const PROTECTED = [
  '/',
  '/attendance',
  '/attendance/me',
  '/attendance/daily',
  '/attendance/employees/e-1',
  '/leave',
  '/leave/approvals',
  '/employees/me',
  '/employees',
  '/employees/e-1',
  '/payroll/payslips/me',
  '/fleet',
  '/system/settings',
  '/account/security',
  '/notifications',
  '/recruitment',
];

/** The routes that open from the copy (§3.6). */
const OPEN = ['/', '/attendance', '/attendance/me', '/leave', '/employees/me'];

const gate = (status: AuthStatus, path: string, mustChangePassword = false): RouteGate =>
  routeGate({ status, path, mustChangePassword, routes: offlineRoutes() });

beforeEach(() => {
  resetOfflineRegistry();
  registerOffline();
});

afterEach(() => {
  resetOfflineRegistry();
});

describe('the registered offline routes', () => {
  it('are the platform’s `/` and HR’s four, and nothing else', () => {
    expect(offlineRoutes().map((route) => route.path)).toEqual(OPEN);
  });
});

describe('without a copy, as before the offline mode', () => {
  it.each(PROTECTED)('`unknown` waits on %s', (path) => {
    expect(gate('unknown', path)).toEqual({ kind: 'wait' });
  });

  it.each(PROTECTED)('`signedOut` goes to the sign-in page from %s', (path) => {
    expect(gate('signedOut', path)).toEqual({ kind: 'signIn' });
  });

  it.each(PROTECTED)('`signedIn` draws %s with its session', (path) => {
    expect(gate('signedIn', path)).toEqual({ kind: 'session' });
  });

  it.each(PROTECTED)(
    '`signedIn` with a password to change draws the change screen on %s',
    (path) => {
      expect(gate('signedIn', path, true)).toEqual({ kind: 'changePassword' });
    },
  );

  it('the first-login gate is the signed-in branch’s alone', () => {
    expect(gate('unknown', '/', true)).toEqual({ kind: 'wait' });
    expect(gate('signedOut', '/', true)).toEqual({ kind: 'signIn' });
  });
});

describe('`locked`: the unlock screen', () => {
  it.each(PROTECTED)('on %s, whatever the path', (path) => {
    expect(gate('locked', path)).toEqual({ kind: 'unlock' });
  });

  it('with a password to change too: nothing is decrypted, so nothing else is drawn', () => {
    expect(gate('locked', '/attendance/me', true)).toEqual({ kind: 'unlock' });
  });
});

describe('`offline`: the copy is open', () => {
  it.each(OPEN)('draws %s, which opens from the copy', (path) => {
    expect(gate('offline', path)).toEqual({ kind: 'offline', open: true });
  });

  it.each(PROTECTED.filter((path) => !OPEN.includes(path)))('blocks %s, which does not', (path) => {
    expect(gate('offline', path)).toEqual({ kind: 'offline', open: false });
  });

  it('matches a path exactly, never as a prefix', () => {
    expect(gate('offline', '/attendance/daily')).toEqual({ kind: 'offline', open: false });
    expect(gate('offline', '/attendance/me/extra')).toEqual({ kind: 'offline', open: false });
    expect(gate('offline', '/leave/requests')).toEqual({ kind: 'offline', open: false });
    expect(gate('offline', '/employees/me2')).toEqual({ kind: 'offline', open: false });
  });

  it('as the router matches it: a trailing slash and the letter case do not matter', () => {
    expect(gate('offline', '/attendance/me/')).toEqual({ kind: 'offline', open: true });
    expect(gate('offline', '/Leave')).toEqual({ kind: 'offline', open: true });
    expect(gate('offline', '//')).toEqual({ kind: 'offline', open: true });
  });

  it('the first-login gate does not apply: it is a session’s rule, and there is none', () => {
    expect(gate('offline', '/attendance/me', true)).toEqual({ kind: 'offline', open: true });
  });

  it('opens nothing but `/` before a module registers', () => {
    resetOfflineRegistry();
    expect(gate('offline', '/')).toEqual({ kind: 'offline', open: true });
    expect(gate('offline', '/attendance/me')).toEqual({ kind: 'offline', open: false });
  });
});

describe('isOfflinePath', () => {
  it('compares whole paths only', () => {
    const routes = [{ path: '/leave' }];
    expect(isOfflinePath('/leave', routes)).toBe(true);
    expect(isOfflinePath('/leave/', routes)).toBe(true);
    expect(isOfflinePath('/leav', routes)).toBe(false);
    expect(isOfflinePath('/leave/types', routes)).toBe(false);
    expect(isOfflinePath('/', routes)).toBe(false);
  });
});
