// The session bootstrap runs whatever the connection (offline-mode design §3.8, ADR-044), after
// step 0 of the open, and its answer is step 1 of the reconnect sequence (S3a.4).
//
// Connectivity drives TanStack's online manager, and a page opened with no network is offline from
// its first moment. Under the default network mode the bootstrap query would pause there, and
// `RequireAuth` would wait at `unknown` on a blank screen for as long as the network stayed away.
// The query handles a missing network itself — `refreshAtBootstrap` rides out about 4 s of retries
// and ends `unavailable`, and the page goes to sign-in — so it must run. A source spec: the app
// root cannot be mounted in node.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const APP = readFileSync(fileURLToPath(new URL('./App.tsx', import.meta.url)), 'utf8').replace(
  /^\s*\/\/.*$/gm,
  '',
);

/** The `useQuery({ … })` call whose key is the bootstrap's. */
const bootstrapQuery = (): string => {
  const key = APP.indexOf("queryKey: ['platform', 'auth', 'bootstrap']");
  expect(key, 'the bootstrap query is where the app root says it is').toBeGreaterThan(-1);
  const start = APP.lastIndexOf('useQuery({', key);
  const end = APP.indexOf('});', key);
  return APP.slice(start, end);
};

describe('the session bootstrap query', () => {
  it('is the one that resumes the session', () => {
    expect(bootstrapQuery()).toContain('queryFn: bootstrapSession');
  });

  it("runs with networkMode 'always', so a page opened offline still reaches sign-in", () => {
    expect(bootstrapQuery()).toMatch(/\bnetworkMode: 'always',/);
  });

  it('is still asked once per page and never retried by the cache: the renewal retries itself', () => {
    const query = bootstrapQuery();
    expect(query).toContain("enabled: status === 'unknown'");
    expect(query).toContain('retry: false');
    expect(query).toContain('staleTime: Infinity');
  });
});

describe('the open, with the offline copy (S3a.4)', () => {
  it('waits for step 0: a wipe this phone made itself is reported first, when one waits', () => {
    expect(APP).toContain('const stepZeroSettled = useStepZeroAtOpen();');
    expect(bootstrapQuery()).toContain("enabled: status === 'unknown' && stepZeroSettled,");
  });

  it('hands its answer, once, to step 1 of the sequence, which decides the status', () => {
    const effect = APP.slice(APP.indexOf('const settling = useRef(false);'));
    expect(effect).toMatch(
      /if \(status !== 'unknown' \|\| !isFetched \|\| settling\.current\) return;\s+settling\.current = true;\s+void reconnect\.afterBootstrap\(data \?\? null\);/,
    );
    // No status is set beside it: `afterBootstrap` sets it, `signedOut` as always without a copy.
    expect(APP).not.toContain('dispatch(signedOut())');
    expect(APP).not.toContain('dispatch(signedIn(');
  });

  it('draws the reason screen of a wipe and the sign-in-again sheet inside the router', () => {
    const router = APP.slice(APP.indexOf('<BrowserRouter'), APP.indexOf('<Routes>'));
    expect(router).toContain('<WipeNotice />');
    expect(router).toContain('<SignInAgainSheet />');
  });
});
