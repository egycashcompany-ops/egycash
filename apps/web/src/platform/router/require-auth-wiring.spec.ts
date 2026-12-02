// `RequireAuth`'s wiring, read from its source (offline-mode design §3.4, §6): it goes through
// `route-gate.ts` and draws the gate's answer; the session's inactivity guard and presence
// heartbeat are mounted only on the signed-in branch, and the copy's idle lock on none: it is
// `start.ts`'s, for as long as the status is `offline`, so a route this guard does not wrap (the
// sign-in page) never leaves an open copy unwatched (`start.spec.ts` holds that). A DOM-less suite
// cannot mount the tree and watch the effects run, so the shape that keeps them apart is what is
// held here. What each status draws is `route-gate.spec.ts`'s and `offline-screens.spec.tsx`'s.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/** The source without its comments, so a word in a comment never passes for code. */
const code = (relative: string): string =>
  readFileSync(fileURLToPath(new URL(relative, import.meta.url)), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');

const GUARD = code('./RequireAuth.tsx');

/**
 * The branch drawn for `gate.kind === kind`: from its test to the next `if (gate.kind`, or, for the
 * last one, to the end of its statement.
 */
const branch = (kind: string): string => {
  const start = GUARD.indexOf(`if (gate.kind === '${kind}')`);
  expect(start, `the ${kind} branch`).toBeGreaterThan(-1);
  const next = GUARD.indexOf('if (gate.kind', start + 1);
  return GUARD.slice(start, next === -1 ? GUARD.indexOf(';', start) + 1 : next);
};

/** What is drawn once every gate has been asked: the signed-in session's branch. */
const sessionBranch = (): string => {
  const lastGate = GUARD.lastIndexOf('if (gate.kind');
  return GUARD.slice(GUARD.indexOf('return', GUARD.indexOf(';', lastGate) + 1));
};

describe('RequireAuth goes through the route gate', () => {
  it('asks `routeGate` with the status, the path, the first-login flag and the offline routes', () => {
    expect(GUARD).toContain("import { routeGate } from '../offline/route-gate';");
    expect(GUARD).toMatch(
      /routeGate\(\{\s*status,\s*path: pathname,\s*mustChangePassword: mustChange,\s*routes: offlineRoutes\(\),\s*\}\)/,
    );
    expect(GUARD).toContain('const { pathname } = useLocation();');
  });

  it('decides nothing about the status itself', () => {
    // The status is read once and handed to the gate; nothing here compares it.
    expect(GUARD).not.toMatch(/status\s*[!=]==/);
    expect(GUARD.match(/\bstatus\b/g)).toHaveLength(3);
    for (const status of ['unknown', 'signedOut', 'signedIn', 'locked']) {
      expect(GUARD).not.toContain(`'${status}'`);
    }
  });

  it('draws every answer the gate can give', () => {
    expect(branch('wait')).toContain('return null;');
    expect(branch('unlock')).toContain('return <UnlockScreen />;');
    expect(branch('signIn')).toContain('return <Navigate to="/login" replace />;');
    expect(branch('changePassword')).toContain('return <ForcePasswordChangePage />;');
    expect(branch('offline')).toContain('return gate.open ? children : <OfflineRouteBlocked />;');
  });
});

describe('each branch keeps its own guard', () => {
  it('mounts the inactivity guard and the heartbeat only on the signed-in branch', () => {
    const session = sessionBranch();
    expect(session).toMatch(
      /<IdleSessionGuard>\s*<PresenceHeartbeat \/>\s*\{children\}\s*<\/IdleSessionGuard>/,
    );
    expect(GUARD.split('<IdleSessionGuard').length - 1).toBe(1);
    expect(GUARD.split('<PresenceHeartbeat').length - 1).toBe(1);
    for (const kind of ['wait', 'unlock', 'offline', 'signIn', 'changePassword']) {
      expect(branch(kind), kind).not.toContain('IdleSessionGuard');
      expect(branch(kind), kind).not.toContain('PresenceHeartbeat');
    }
  });

  it('mounts no idle lock of the copy: it is the start-up’s, whatever the route', () => {
    for (const name of ['OfflineIdleLock', 'watchOfflineLock', 'offline-lock']) {
      expect(GUARD, name).not.toContain(name);
    }
    // The offline branch draws the route or the blocked screen, and nothing beside them.
    expect(branch('offline').trim()).toBe(
      "if (gate.kind === 'offline') return gate.open ? children : <OfflineRouteBlocked />;",
    );
  });

  it('draws the unlock screen and the blocked route nowhere else', () => {
    expect(GUARD.split('<UnlockScreen').length - 1).toBe(1);
    expect(GUARD.split('<OfflineRouteBlocked').length - 1).toBe(1);
  });
});
