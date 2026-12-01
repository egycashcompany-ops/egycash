// Where the platform's sign-out is called, and where it is not (offline-mode design §3.4, §3.8,
// S1 item 4). A source spec: a DOM-less suite cannot click the buttons, so the shape that routes
// each one is what is held here. What `useSignOut` does is `useSignOut.spec.ts`.
//
// - The inactivity countdown's `endSession` stays a plain `logoutRequest()`: it is not a sign-out
//   the person asked for. «Sign out now» in its warning is, and calls `useSignOut`.
// - The Topbar and each portal's button call `useSignOut` with their own sign-in path, and every
//   caller renders its `confirmation`.
// - The pending sign-out is started before the first render, and nothing resumes a session while
//   it is pending; every answer that opens a session is sent in its turn.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const HERE = dirname(fileURLToPath(import.meta.url));
const SRC = resolve(HERE, '../..');
/** A source with its line comments taken out, so a comment can neither pass nor fail a check. */
const code = (path: string): string =>
  readFileSync(resolve(SRC, path), 'utf8').replace(/^\s*\/\/.*$/gm, '');

const GUARD = code('platform/auth/IdleSessionGuard.tsx');
const TOPBAR = code('platform/layout/Topbar.tsx');
const GOLD_PORTAL = code('modules/gold/portal/PortalShell.tsx');
const APPLICANT_PORTAL = code('modules/hr/recruitment/applicant-portal/ApplicantPortalShell.tsx');
const MAIN = code('main.tsx');
const AUTH_API = code('platform/auth/api.ts');

/** From `start` to the first `end` after it. */
const between = (source: string, start: string, end: string): string => {
  const from = source.indexOf(start);
  expect(from, start).toBeGreaterThan(-1);
  const to = source.indexOf(end, from);
  expect(to, end).toBeGreaterThan(from);
  return source.slice(from, to);
};

/** Every app source file, specs left out, relative to `src/`. */
const sources = (dir: string = SRC): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sources(path);
    return /\.tsx?$/.test(entry.name) && !/\.spec\.tsx?$/.test(entry.name)
      ? [relative(SRC, path)]
      : [];
  });

describe('the inactivity guard: the countdown and «Sign out now» are two exits', () => {
  const endSession = between(
    GUARD,
    'const endSession = useCallback(',
    '}, [dispatch, navigate, signedOutPath]);',
  );

  it('the countdown’s endSession keeps its plain logoutRequest(), and no wipe or pending sign-out', () => {
    expect(endSession).toContain('void logoutRequest()');
    for (const other of ['signOut(', 'useSignOut', 'leavePendingSignOut', 'endSessionHere']) {
      expect(endSession).not.toContain(other);
    }
  });

  it('only the countdown calls endSession', () => {
    expect(GUARD.split('endSession();').length - 1).toBe(1);
    expect(between(GUARD, "if (state.phase === 'expired') {", '}')).toContain('endSession();');
  });

  it('«Sign out now» calls useSignOut, never endSession', () => {
    const button = GUARD.slice(
      GUARD.lastIndexOf('<Button', GUARD.indexOf("t('auth.idle.signOutNow')")),
      GUARD.indexOf("t('auth.idle.signOutNow')"),
    );
    expect(button).toContain('onClick={signOutNow}');
    const signOutNow = between(GUARD, 'const signOutNow = (): void => {', '\n  };');
    expect(signOutNow).toContain('void signOut().then(');
    expect(signOutNow).not.toContain('endSession');
  });

  it('a sign-out the person cancels hands the countdown back, and only that', () => {
    const signOutNow = between(GUARD, 'const signOutNow = (): void => {', '\n  };');
    expect(signOutNow).toMatch(
      /void signOut\(\)\.then\(\(done\) => \{\s+if \(!done\) signingOut\.current = false;\s+\}\);/,
    );
  });

  it('with the guard’s signedOutPath less ?reason=idle, so a portal’s people land on its own sign-in', () => {
    expect(GUARD).toContain('useSignOut(withoutIdleReason(signedOutPath))');
    expect(GUARD.split('useSignOut(').length - 1).toBe(1);
  });

  it('stops the tick once a sign-out is under way, so the warning does not come back over it', () => {
    expect(GUARD).toMatch(/const tick = \(\): void => \{\s+if \(signingOut\.current\) return;/);
  });

  it('renders the hook’s confirmation', () => {
    expect(GUARD).toContain('{confirmation}');
  });
});

describe.each([
  { surface: 'the Topbar', source: TOPBAR, signIn: '/login' },
  { surface: 'the gold customer portal', source: GOLD_PORTAL, signIn: '/portal/login' },
  { surface: 'the applicant portal', source: APPLICANT_PORTAL, signIn: '/applicant-portal/login' },
])('$surface signs out through the platform', ({ source, signIn }) => {
  it(`uses useSignOut('${signIn}')`, () => {
    expect(source).toContain(`const { signOut, confirmation } = useSignOut('${signIn}');`);
  });

  it('keeps no sign-out of its own', () => {
    for (const own of ['logoutRequest', 'dispatch(signedOut())', 'const signOut = async']) {
      expect(source).not.toContain(own);
    }
    expect(source).toMatch(/void signOut\(\)/);
  });

  it('renders the hook’s confirmation', () => {
    expect(source).toContain('{confirmation}');
  });
});

describe('the hook, once the page is signed out', () => {
  const HOOK = code('platform/auth/useSignOut.ts');
  const signOut = between(HOOK, 'const signOut = useCallback(', '}, [dispatch, navigate');

  it('tries a sign-out it left pending once more at once while the page is online', () => {
    // A logout refused while the api still answers changes no connectivity, so no return to
    // `online` would complete it on this page.
    const retry = signOut.indexOf(
      "if (outcome === 'pending' && isOnline()) void completePendingSignOut();",
    );
    expect(retry).toBeGreaterThan(signOut.indexOf('navigate(signInPath, { replace: true });'));
    expect(signOut.indexOf('return true;')).toBeGreaterThan(retry);
  });
});

describe('nothing else ends a session by hand', () => {
  it('logoutRequest() is called by the platform sign-out and the inactivity countdown only', () => {
    const callers = sources()
      .filter((file) => file !== 'platform/auth/api.ts')
      .filter((file) => /\blogoutRequest\(\)/.test(code(file)));
    expect(callers.sort()).toEqual([
      'platform/auth/IdleSessionGuard.tsx',
      'platform/auth/useSignOut.ts',
    ]);
  });

  it('only pending-sign-out.ts touches the pending sign-out’s key', () => {
    const touching = sources().filter((file) => code(file).includes("'ecms.pendingSignOut'"));
    expect(touching).toEqual(['platform/auth/pending-sign-out.ts']);
  });
});

describe('the pending sign-out comes before any session is resumed', () => {
  it('is started in main.tsx after connectivity and before the first render', () => {
    const start = MAIN.indexOf('startPendingSignOut({ signedOutHere: signOutHere });');
    expect(start).toBeGreaterThan(MAIN.indexOf('startConnectivity();'));
    expect(start).toBeLessThan(MAIN.indexOf('createRoot('));
  });

  it('signs the page out the way a lost session does: the store and the cache', () => {
    const here = between(MAIN, 'const signOutHere = (): void => {', '};');
    expect(here).toContain('store.dispatch(signedOut());');
    expect(here).toContain('queryClient.clear();');
    expect(MAIN).toContain('setOnAuthLost(signOutHere);');
  });

  it('the bootstrap resumes nothing while it is pending, before it renews anything', () => {
    const bootstrap = between(AUTH_API, 'export const bootstrapSession = async', '\n};');
    const pending = bootstrap.indexOf('if (hasPendingSignOut()) return null;');
    expect(pending).toBeGreaterThan(-1);
    expect(pending).toBeLessThan(bootstrap.indexOf('refreshAtBootstrap()'));
  });

  it.each([
    '/auth/login',
    '/auth/totp/challenge',
    '/auth/portal/verify',
    '/auth/passkeys/authentication/verify',
  ])('the answer of %s, which sets the refresh cookie, is sent in its turn', (path) => {
    expect(AUTH_API).toMatch(
      new RegExp(`signInTurn\\(\\(\\) =>\\s+post<LoginResponse>\\('${path.replace(/\//g, '\\/')}'`),
    );
  });

  it('and those are every answer that opens a session here', () => {
    const opened = AUTH_API.match(/setAccessToken\((response|result)\.accessToken\)/g) ?? [];
    expect(opened).toHaveLength(4);
    expect(AUTH_API.match(/signInTurn\(\(\) =>/g)).toHaveLength(4);
  });
});
