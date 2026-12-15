// The parts of the inactivity rule that are wiring rather than arithmetic.
//
// The arithmetic is `idle-session.spec.ts`. What is left is the things a pure function cannot
// hold and a DOM-less suite cannot click: that the dialog's words exist in BOTH languages, that
// the guard is actually mounted on the signed-in route, and — the one worth a test of its own —
// that the browser's countdown is fed by the server rather than by a number written here.
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { translate } from '../localization/i18n';
import { RENEW_AT_MOST_EVERY_MS } from './idle-session';

const HERE = dirname(fileURLToPath(import.meta.url));
const read = (path: string): string => readFileSync(resolve(HERE, path), 'utf8');

const GUARD = read('IdleSessionGuard.tsx');
const REQUIRE_AUTH = read('../router/RequireAuth.tsx');
const GOLD_PORTAL_GUARD = read('../../modules/gold/portal/RequirePortal.tsx');
const GOLD_PORTAL_LOGIN = read('../../modules/gold/portal/PortalLoginPage.tsx');
const APPLICANT_PORTAL_GUARD = read(
  '../../modules/hr/recruitment/applicant-portal/RequireApplicantPortal.tsx',
);
const APPLICANT_PORTAL_LOGIN = read(
  '../../modules/hr/recruitment/applicant-portal/ApplicantPortalLoginPage.tsx',
);
const API_CLIENT = read('../../shared/lib/api-client.ts');
const AUTH_API = read('api.ts');

describe('the inactivity dialog speaks both languages', () => {
  const KEYS = [
    'auth.idle.warningTitle',
    'auth.idle.warningBody',
    'auth.idle.warningHint',
    'auth.idle.staySignedIn',
    'auth.idle.signOutNow',
    'auth.idle.signedOutNotice',
  ];

  it.each(KEYS)('%s is translated in ar and en', (key) => {
    for (const locale of ['ar', 'en'] as const) {
      const text = translate(locale, key);
      // `translate` hands back the KEY when it has no entry, which on screen is the raw
      // `auth.idle.warningTitle` a user once met on a recruitment badge.
      expect(text, `${key} in ${locale}`).not.toBe(key);
      expect(text.trim()).not.toBe('');
    }
  });

  it('counts the seconds down in the sentence itself, in both languages', () => {
    expect(translate('en', 'auth.idle.warningBody', { seconds: 42 })).toContain('42');
    expect(translate('ar', 'auth.idle.warningBody', { seconds: 42 })).toContain('42');
  });

  it('every key the dialog asks for is one of the keys above', () => {
    const asked = [...GUARD.matchAll(/t\('(auth\.idle\.[a-zA-Z.]+)'/g)].map((m) => m[1]);
    expect(asked.length).toBeGreaterThan(0);
    for (const key of asked) expect(KEYS).toContain(key);
  });
});

describe('the guard is wired where a session exists', () => {
  it('is mounted on the signed-in branch of the route guard', () => {
    expect(REQUIRE_AUTH).toContain('IdleSessionGuard');
    // AFTER the redirect and the first-login gate: mounting it above them would start counting
    // for somebody who is not signed in at all.
    const mount = REQUIRE_AUTH.indexOf('<IdleSessionGuard>');
    expect(mount).toBeGreaterThan(REQUIRE_AUTH.indexOf("Navigate to=\"/login\""));
    expect(mount).toBeGreaterThan(REQUIRE_AUTH.indexOf('ForcePasswordChangePage />'));
  });

  it('sends the person to the sign-in screen with a reason, not a bare form', () => {
    expect(GUARD).toContain("'/login?reason=idle'");
  });

  it('lands where the caller says, so a portal can send its own people to its own sign-in', () => {
    expect(GUARD).toContain('navigate(signedOutPath');
    expect(GUARD).not.toContain("navigate('/login?reason=idle'");
  });

  it('signs out and navigates in one synchronous update, so the reason survives the gates', () => {
    // Two separate updates let the route gate render first on the old location and redirect to
    // a bare sign-in path AFTER this one, which dropped `?reason=idle` on every surface. A DOM-less
    // suite cannot replay that ordering, so the shape that prevents it is what is held here.
    const flush = GUARD.indexOf('flushSync(() => {');
    expect(flush).toBeGreaterThan(-1);
    const body = GUARD.slice(flush, GUARD.indexOf('});', GUARD.indexOf('navigate(signedOutPath')));
    expect(body).toContain('dispatch(signedOut())');
    expect(body).toContain('navigate(signedOutPath');
    // …and nowhere outside it.
    expect(GUARD.split('dispatch(signedOut())').length - 1).toBe(1);
    expect(GUARD.split('navigate(signedOutPath').length - 1).toBe(1);
  });

  it('keeps the router out of transitions, so the flushSync above also carries the navigation', () => {
    // React Router 7 wraps location updates in React.startTransition unless the router says
    // useTransitions={false}. flushSync does not flush a transition, so the gate would render
    // first on the old location and drop ?reason=idle again.
    expect(read('../app/App.tsx')).toContain(
      '<BrowserRouter basename={BASENAME} useTransitions={false}>',
    );
  });
});

// A portal session renews through the same rule as a staff one. Without the guard nothing renewed
// it while the person worked, so it was renewed only when the 15-minute access token ran out —
// later than the 10-minute window — and the server closed it as abandoned in the middle of use.
describe.each([
  {
    portal: 'the gold customer portal',
    guard: GOLD_PORTAL_GUARD,
    login: GOLD_PORTAL_LOGIN,
    signIn: '/portal/login',
    lastGate: "t('gold.portal.notACustomer')",
  },
  {
    portal: 'the applicant portal',
    guard: APPLICANT_PORTAL_GUARD,
    login: APPLICANT_PORTAL_LOGIN,
    signIn: '/applicant-portal/login',
    lastGate: "t('hr.applicantPortal.notACandidate')",
  },
])('$portal keeps a working session open', ({ guard, login, signIn, lastGate }) => {
  it('mounts the inactivity guard', () => {
    expect(guard).toContain(`<IdleSessionGuard signedOutPath="${signIn}?reason=idle">`);
  });

  it('mounts it only on the signed-in branch, after every gate that turns a visitor away', () => {
    const mount = guard.indexOf('<IdleSessionGuard');
    expect(mount).toBeGreaterThan(guard.indexOf(`Navigate to="${signIn}"`));
    expect(mount).toBeGreaterThan(guard.indexOf(lastGate));
    // Exactly once: a second mount would double every renewal and race the single-use token.
    expect(guard.split('<IdleSessionGuard').length - 1).toBe(1);
  });

  it('tells the person why they are on the sign-in screen again', () => {
    expect(login).toContain("searchParams.get('reason') === 'idle'");
    expect(login).toContain("t('auth.idle.signedOutNotice')");
  });
});

describe('the window is the SERVER’s number', () => {
  it('is read from the api client, never hard-coded in the component', () => {
    expect(GUARD).toContain('getIdleMinutes()');
    // A literal window here would drift from `auth.session.idleMinutes` the first time an
    // administrator changed it on the settings page, and the two failure modes are both bad:
    // signing a live session out, or leaving a dead one on screen until the next save fails.
    expect(GUARD).not.toMatch(/idleM(s|inutes)\s*=\s*\d/);
  });

  it('is relearned on every renewal and at every way in', () => {
    // The refresh response carries it, so a change on the settings page is obeyed within one
    // cycle rather than at the next full page load.
    expect(API_CLIENT).toContain('setIdleMinutes(data.idleMinutes)');
    // …and login, TOTP and the portal all learn it at the same moment they learn the token.
    expect(AUTH_API.match(/setIdleMinutes\(/g)?.length ?? 0).toBeGreaterThanOrEqual(3);
    // The page-load way in resumes through the shared renewal, which is the one that learns it
    // (asserted above) — so it is learned there too, not restated beside it.
    expect(AUTH_API).toContain('if ((await refreshAtBootstrap()) !== \'renewed\') return null;');
    expect(API_CLIENT).toContain('export const refreshAtBootstrap = (): Promise<RenewOutcome> => refreshWithRetry(true);');
  });

  it('renews through the shared single-flight, so it cannot race the lazy refresh', () => {
    // Two rotations of a single-use refresh token read as replay server-side, which revokes the
    // session — the exact opposite of what this feature is for.
    expect(GUARD).toContain('renewSession()');
    expect(API_CLIENT).toContain('export const renewSession = (): Promise<RenewOutcome> => sharedRefresh(true);');
    expect(API_CLIENT).toContain("const tryRefresh = async (): Promise<boolean> => (await sharedRefresh(false)) === 'renewed';");
  });

  it('signs out only on a refusal, and retries soon when the renewal got no answer', () => {
    // A dropped connection, a deploy or a rate limit says nothing about the session. Treating it
    // as a lost session signed people out mid-work; the guard now stops only on `signedOut`.
    expect(GUARD).toContain("if (outcome === 'signedOut') signingOut.current = true;");
    expect(GUARD).toMatch(
      /else if \(outcome === 'unavailable'\)\s+lastRenewAt\.current = lastRenewForRetry\(Date\.now\(\), idleMs\);/,
    );
    expect(GUARD).not.toMatch(/if \(!ok\) signingOut/);
  });

  it('treats «stay signed in» the same way as the tick, so its renewal is retried too', () => {
    // The person said they are here, often in the last minute before the server closes the
    // session. A renewal from that button that got no answer must be asked again shortly, not
    // after a full cadence, which can land after the server has already closed it.
    expect(GUARD.match(/renewSession\(\)/g)?.length, 'one renewal call, shared').toBe(1);
    expect(GUARD).toMatch(/noteActivity\(\);\s+renewNow\(getIdleMinutes\(\) \* 60_000\);/);
    expect(GUARD).toMatch(/shouldRenew\([^)]*\)\) \{\s+renewNow\(idleMs\);/);
  });
});

describe('the settings page cannot set a window shorter than two renewal cadences', () => {
  // The window is `auth.session.idleMinutes`, set on the settings page. A working browser renews
  // every half window, but never less often than `RENEW_AT_MOST_EVERY_MS`, so with the floor at two
  // of those every allowed window gets the same five-minute cadence, and the server's clock for a
  // person at work is never more than one cadence old against a window of at least two. (Lowering
  // the setting is made safe separately: a renewal is judged by the window its screen was told,
  // ADR-039.) The floor lives in the api (`auth.settings.ts`); this reads it from there so neither
  // side can move alone.
  const SETTINGS = read('../../../../api/src/platform/auth/auth.settings.ts');
  const declared = /SESSION_IDLE_MINUTES = \{ min: (\d+), max: ([\d *]+), default: (\d+) \}/.exec(
    SETTINGS,
  );

  it('keeps the floor at two renewal cadences or more', () => {
    expect(declared, 'SESSION_IDLE_MINUTES in auth.settings.ts').not.toBeNull();
    const floorMinutes = Number(declared?.[1]);
    expect(floorMinutes * 60_000).toBeGreaterThanOrEqual(2 * RENEW_AT_MOST_EVERY_MS);
  });

  it('declares the window with that floor and the 30-minute default', () => {
    expect(SETTINGS).toContain('key: SettingKeys.SessionIdleMinutes,');
    // Read as one line: the declaration wraps its chain.
    expect(SETTINGS.replace(/\n\s*\./g, '.')).toContain(
      'schema: zod3Number().check(integer()).min(SESSION_IDLE_MINUTES.min).max(SESSION_IDLE_MINUTES.max),',
    );
    expect(Number(declared?.[3])).toBe(30);
  });

  it('names the setting and its range in both languages', () => {
    for (const locale of ['ar', 'en'] as const) {
      for (const kind of ['keys', 'descriptions'] as const) {
        const id = `systemAdmin.settings.${kind}.auth.session.idleMinutes`;
        expect(translate(locale, id), `${locale} ${kind}`).not.toBe(id);
      }
      // The range the description states is the declared one, so moving either end without the
      // words fails here.
      const min = Number(declared?.[1]);
      const max = (declared?.[2] ?? '').split('*').reduce((product, n) => product * Number(n), 1);
      const text = translate(
        locale,
        'systemAdmin.settings.descriptions.auth.session.idleMinutes',
      ).replace(/,/g, '');
      expect(text).toContain(`${min} `);
      expect(text).toContain(String(max));
    }
  });
});
