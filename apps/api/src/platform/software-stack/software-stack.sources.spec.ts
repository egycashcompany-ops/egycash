// The three public sources, through the real outbound door with a stubbed `fetch` and an injected
// DNS: the deadline, the capped read, the one retry and when it is NOT taken, the schemas that keep
// only what is used, and that nothing but package names and versions ever leaves.
//
// The endoflife.date answers below are SYNTHETIC: the build sandbox could not reach the site, so
// they follow the shape its v1 API documents (and the older array shape the parser also reads).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type SoftwareStackManifest } from './software-stack.manifest';
import { advisoryChunks } from './software-stack.check';
import {
  MAX_ADVISORIES_PER_PACKAGE,
  MAX_ADVISORY_LIST,
  MAX_RECORDS,
  callSource,
  encodeNpmName,
  eolReleasesOf,
  fetchEolProduct,
  fetchNpmAdvisories,
  fetchNpmLatest,
  fetchPypiRelease,
  mergePypiVulnerabilities,
  npmSeverity,
  retryAfterMs,
  safeAdvisoryUrl,
  type SourceDeps,
} from './software-stack.sources';
import { z } from 'zod';

type FetchCall = { url: string; init: RequestInit };
let calls: FetchCall[] = [];
let answers: ((call: FetchCall) => Promise<Response>)[] = [];

const json = (body: unknown, init: ResponseInit = {}): Response =>
  new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json' },
    ...init,
  });

/** A fetch that never answers, except by rejecting when its signal aborts — as real fetch does. */
const hang = (call: FetchCall): Promise<Response> =>
  new Promise((_, reject) => {
    call.init.signal?.addEventListener('abort', () =>
      reject(new DOMException('The operation was aborted', 'AbortError')),
    );
  });

const sleeps: number[] = [];
const deps = (over: Partial<SourceDeps> = {}): SourceDeps => ({
  lookup: async () => ['104.16.1.34'],
  now: () => 1_000,
  sleep: async (ms) => {
    sleeps.push(ms);
  },
  deadlineAt: 1_000 + 300_000,
  ...over,
});

beforeEach(() => {
  calls = [];
  answers = [];
  sleeps.length = 0;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit) => {
      const call = { url, init };
      calls.push(call);
      const next = answers.shift();
      if (next === undefined) throw new Error(`unexpected fetch ${url}`);
      return next(call);
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const answer = (...responses: ((call: FetchCall) => Promise<Response>)[]): void => {
  answers.push(...responses);
};

const ANY = z.object({ version: z.string() });
const spec = {
  url: 'https://registry.npmjs.org/express/latest',
  timeoutMs: 8_000,
  maxBytes: 1024,
  schema: ANY,
};

describe('one call', () => {
  it('answers with the parsed body', async () => {
    answer(async () => json({ version: '5.3.0', readme: 'dropped' }));
    expect(await callSource(spec, deps())).toEqual({ ok: true, value: { version: '5.3.0' } });
  });

  it('times out on the global clock and tries once more', async () => {
    vi.useFakeTimers();
    answer(hang, hang);
    const pending = callSource(spec, deps());
    await vi.advanceTimersByTimeAsync(8_000);
    await vi.advanceTimersByTimeAsync(8_000);
    expect(await pending).toMatchObject({ ok: false, failure: 'timeout' });
    expect(calls).toHaveLength(2);
    expect(sleeps).toEqual([1_000]);
  });

  it('does not let a DNS lookup outlive the deadline — a timeout, tried once more', async () => {
    vi.useFakeTimers();
    const pending = callSource(spec, deps({ lookup: () => new Promise(() => undefined) }));
    await vi.advanceTimersByTimeAsync(8_000);
    await vi.advanceTimersByTimeAsync(8_000);
    // The door refuses a host it could not resolve — before any socket, and so before `fetch`. A
    // slow resolver is the network's trouble, not the policy's: a timeout, retried like one.
    expect(await pending).toMatchObject({ ok: false, failure: 'timeout' });
    expect(calls).toHaveLength(0);
    expect(sleeps).toEqual([1_000]);
  });

  it('reads a host that did not resolve as unreachable, and tries once more', async () => {
    let lookups = 0;
    const flaky = async (): Promise<string[]> => {
      lookups += 1;
      if (lookups === 1)
        throw Object.assign(new Error('getaddrinfo EAI_AGAIN'), { code: 'EAI_AGAIN' });
      return ['104.16.1.34'];
    };
    answer(async () => json({ version: '5.3.0' }));
    expect(await callSource(spec, deps({ lookup: flaky }))).toEqual({
      ok: true,
      value: { version: '5.3.0' },
    });
    expect(sleeps).toEqual([1_000]);

    // Twice in a row: «unreachable», never «blocked» — nothing refused it.
    sleeps.length = 0;
    const result = await callSource(
      spec,
      deps({
        lookup: async () => {
          throw new Error('getaddrinfo ENOTFOUND');
        },
      }),
    );
    expect(result).toMatchObject({ ok: false, failure: 'unreachable' });
    expect(sleeps).toEqual([1_000]);
    expect(await callSource(spec, deps({ lookup: async () => [] }))).toMatchObject({
      ok: false,
      failure: 'unreachable',
    });
  });

  it('refuses a body over the cap by its declared length, and does not retry', async () => {
    answer(async () => json({ version: 'x' }, { headers: { 'content-length': '4096' } }));
    expect(await callSource(spec, deps())).toMatchObject({ ok: false, failure: 'tooLarge' });
    expect(calls).toHaveLength(1);
  });

  it('refuses a body that grows past the cap while it streams', async () => {
    answer(async () => new Response(JSON.stringify({ version: 'x'.repeat(5_000) })));
    expect(await callSource(spec, deps())).toMatchObject({ ok: false, failure: 'tooLarge' });
  });

  it('refuses a redirect to another host before it is followed, and does not retry', async () => {
    answer(
      async () =>
        new Response(null, { status: 302, headers: { location: 'https://evil.example/x' } }),
    );
    expect(await callSource(spec, deps())).toMatchObject({ ok: false, failure: 'blocked' });
    expect(calls).toHaveLength(1);
  });

  it('refuses a listed host that resolves to a private address', async () => {
    expect(await callSource(spec, deps({ lookup: async () => ['10.0.0.7'] }))).toMatchObject({
      ok: false,
      failure: 'blocked',
    });
    expect(calls).toHaveLength(0);
  });

  it('retries a 429 once, after the Retry-After it was given', async () => {
    answer(
      async () => new Response('slow down', { status: 429, headers: { 'retry-after': '2' } }),
      async () => json({ version: '5.3.0' }),
    );
    expect(await callSource(spec, deps())).toMatchObject({ ok: true });
    expect(sleeps).toEqual([2_000]);
  });

  it('does not wait out a Retry-After longer than ten seconds', async () => {
    answer(async () => new Response('', { status: 429, headers: { 'retry-after': '60' } }));
    expect(await callSource(spec, deps())).toMatchObject({ ok: false, failure: 'rateLimited' });
    expect(calls).toHaveLength(1);
    expect(retryAfterMs('Wed, 21 Oct 2015 07:28:00 GMT', Date.parse('2015-10-21T07:27:58Z'))).toBe(
      2_000,
    );
  });

  it('retries a 5xx once, and gives up after the second', async () => {
    answer(
      async () => new Response('', { status: 503 }),
      async () => new Response('', { status: 502 }),
    );
    expect(await callSource(spec, deps())).toEqual({ ok: false, failure: 'http', status: 502 });
    expect(calls).toHaveLength(2);
  });

  it('never retries a 404', async () => {
    answer(async () => new Response('', { status: 404 }));
    expect(await callSource(spec, deps())).toMatchObject({ ok: false, failure: 'notFound' });
    expect(calls).toHaveLength(1);
  });

  it('reads a body that is not JSON, or not the expected shape, as invalid — and does not retry', async () => {
    answer(async () => new Response('<html>'));
    expect(await callSource(spec, deps())).toMatchObject({ ok: false, failure: 'invalid' });
    answer(async () => json({ name: 'no version' }));
    expect(await callSource(spec, deps())).toMatchObject({ ok: false, failure: 'invalid' });
    expect(calls).toHaveLength(2);
  });

  it('starts nothing once the run’s budget is spent', async () => {
    expect(await callSource(spec, deps({ now: () => 500_000 }))).toMatchObject({
      ok: false,
      failure: 'budget',
    });
    expect(calls).toHaveLength(0);
  });
});

describe('the npm registry', () => {
  it('asks for a scoped name in the registry’s own %2f form', async () => {
    answer(async () => json({ version: '22.10.1' }));
    expect(await fetchNpmLatest('@types/node', deps())).toEqual({
      ok: true,
      value: { version: '22.10.1', deprecated: false },
    });
    expect(calls[0]?.url).toBe('https://registry.npmjs.org/@types%2fnode/latest');
    expect(encodeNpmName('../etc')).toBeNull();
  });

  it('reads a deprecation message as deprecated', async () => {
    answer(async () => json({ version: '2.0.0', deprecated: 'use something else' }));
    expect(await fetchNpmLatest('old-thing', deps())).toMatchObject({
      value: { deprecated: true },
    });
  });

  it('sends no cookie and no authorization, and a body of names and versions only', async () => {
    answer(async () => json({}));
    await fetchNpmAdvisories(new Map([['debug', ['2.6.9', '4.4.3']]]), deps());
    const call = calls[0] as FetchCall;
    const headers = new Headers(call.init.headers);
    expect(headers.get('cookie')).toBeNull();
    expect(headers.get('authorization')).toBeNull();
    expect(headers.get('user-agent')).toBe('ecms-software-stack-check');
    expect(call.init.method).toBe('POST');
    expect(JSON.parse(String(call.init.body))).toEqual({ debug: ['2.6.9', '4.4.3'] });
  });

  it('keeps an advisory only for the versions its range matches, with every string capped', async () => {
    answer(async () =>
      json({
        debug: [
          {
            id: 1096471,
            url: 'https://github.com/advisories/GHSA-2222-3333-4444',
            title: 't'.repeat(1_000),
            severity: 'info',
            vulnerable_versions: '<2.6.9',
            cwe: ['CWE-400'],
            cvss: { score: 3.1 },
          },
        ],
        unasked: [{ id: 1, severity: 'high', vulnerable_versions: '*' }],
      }),
    );
    const result = await fetchNpmAdvisories(new Map([['debug', ['2.6.8', '2.6.9']]]), deps());
    expect(result.answered).toBe(true);
    expect(result.pairs).toEqual([
      { name: 'debug', version: '2.6.8' },
      { name: 'debug', version: '2.6.9' },
    ]);
    expect(result.advisories).toHaveLength(1);
    const [found] = result.advisories;
    expect(found).toMatchObject({
      package: 'debug',
      version: '2.6.8',
      id: 'GHSA-2222-3333-4444',
      aliases: ['1096471'],
      severity: 'low',
      range: '<2.6.9',
      url: 'https://github.com/advisories/GHSA-2222-3333-4444',
    });
    expect(found?.title).toHaveLength(300);
    expect(Object.keys(found ?? {}).sort()).toEqual([
      'aliases',
      'ecosystem',
      'fixedIn',
      'id',
      'package',
      'range',
      'severity',
      'title',
      'url',
      'version',
    ]);
  });

  it('matches the whole range, however long, and stores only its first 300 characters', async () => {
    // A multi-branch range of more than 300 characters whose matching branch comes after the 300th.
    const early = Array.from({ length: 30 }, (_, i) => `>=${String(i)}.0.0 <${String(i)}.0.5`);
    const range = [...early, '>=2.0.0 <2.5.3'].join(' || ');
    expect(range.indexOf('>=2.0.0 <2.5.3')).toBeGreaterThan(300);
    answer(async () =>
      json({
        undici: [{ id: 7, severity: 'high', title: 'long range', vulnerable_versions: range }],
      }),
    );
    const result = await fetchNpmAdvisories(new Map([['undici', ['2.5.2', '2.5.3']]]), deps());
    expect(result.advisories.map((a) => a.version)).toEqual(['2.5.2']);
    expect(result.advisories[0]?.range).toBe(range.slice(0, 300));
    expect(result.checked).toHaveLength(2);
  });

  it('does not call a package checked when one of its advisories has a range it cannot read', async () => {
    answer(async () =>
      json({
        debug: [{ id: 1, severity: 'high', vulnerable_versions: '>=2.0.0 <2.' }],
        ms: [{ id: 2, severity: 'low', vulnerable_versions: '<0.0.1' }],
        qs: [{ id: 3, severity: 'low' }],
      }),
    );
    const result = await fetchNpmAdvisories(
      new Map([
        ['debug', ['2.6.9']],
        ['ms', ['2.1.3']],
        ['qs', ['6.16.0']],
      ]),
      deps(),
    );
    expect(result.answered).toBe(true);
    // An unreadable range and a missing one leave their packages «not checked», never «none».
    expect(result.checked).toEqual([{ name: 'ms', version: '2.1.3' }]);
    expect(result.advisories).toEqual([]);
  });

  it('keeps at most fifty advisories per package, the worst first', async () => {
    const many = Array.from({ length: 80 }, (_, i) => ({
      id: 100 + i,
      severity: i === 79 ? 'critical' : 'low',
      vulnerable_versions: '<9.0.0',
    }));
    answer(async () => json({ debug: many }));
    const result = await fetchNpmAdvisories(new Map([['debug', ['2.6.9']]]), deps());
    expect(result.advisories).toHaveLength(MAX_ADVISORIES_PER_PACKAGE);
    expect(result.advisories[0]?.severity).toBe('critical');
  });

  it('reports a chunk that did not answer, so none of its pairs counts as checked', async () => {
    answer(
      async () => new Response('', { status: 500 }),
      async () => new Response('', { status: 500 }),
    );
    const result = await fetchNpmAdvisories(new Map([['debug', ['2.6.9']]]), deps());
    expect(result).toMatchObject({ answered: false, advisories: [], failure: 'http' });
  });

  it('asks in chunks of 200 names', () => {
    const names = Array.from({ length: 450 }, (_, i) => `pkg-${String(i).padStart(3, '0')}`);
    const manifest = {
      directNames: [],
      direct: [],
      packages: names.map((name) => [name, '1.0.0', 0, []]),
    } as unknown as SoftwareStackManifest;
    expect(advisoryChunks(manifest).map((chunk) => chunk.size)).toEqual([200, 200, 50]);
  });

  it('maps npm’s severities onto the page’s scale', () => {
    expect(npmSeverity('critical')).toBe('critical');
    expect(npmSeverity('moderate')).toBe('moderate');
    expect(npmSeverity('info')).toBe('low');
    expect(npmSeverity(undefined)).toBe('unrated');
  });
});

describe('advisory links', () => {
  it('keeps https links to the advisory databases only', () => {
    expect(safeAdvisoryUrl('https://github.com/advisories/GHSA-2222-3333-4444')).toBe(
      'https://github.com/advisories/GHSA-2222-3333-4444',
    );
    expect(safeAdvisoryUrl('https://osv.dev/vulnerability/PYSEC-2024-1')).not.toBeNull();
    expect(safeAdvisoryUrl('http://github.com/advisories/x')).toBeNull();
    expect(safeAdvisoryUrl('https://github.com.evil.example/x')).toBeNull();
    expect(safeAdvisoryUrl('javascript:alert(1)')).toBeNull();
    expect(safeAdvisoryUrl('https://user:pass@github.com/x')).toBeNull();
    expect(safeAdvisoryUrl(`https://github.com/${'a'.repeat(600)}`)).toBeNull();
  });
});

describe('PyPI', () => {
  const records = [
    {
      id: 'PYSEC-2025-61',
      aliases: ['CVE-2025-48379', 'GHSA-xg8h-j46f-w952'],
      summary: null,
      details: 'Heap buffer overflow when writing a large image.\nMore text.',
      fixed_in: ['11.3.0'],
      link: 'https://osv.dev/vulnerability/PYSEC-2025-61',
      withdrawn: null,
    },
    {
      id: 'GHSA-xg8h-j46f-w952',
      aliases: ['CVE-2025-48379'],
      summary: 'Pillow heap buffer overflow',
      details: null,
      fixed_in: ['11.3.0'],
      link: 'https://github.com/advisories/GHSA-xg8h-j46f-w952',
      withdrawn: null,
    },
    {
      id: 'PYSEC-2020-1',
      aliases: [],
      summary: 'Withdrawn',
      details: null,
      fixed_in: [],
      link: null,
      withdrawn: '2021-01-01T00:00:00Z',
    },
  ];

  it('merges records that share an id or alias into one unrated advisory, and drops withdrawn ones', () => {
    const merged = mergePypiVulnerabilities('Pillow', '11.1.0', records);
    expect(merged).toEqual([
      {
        ecosystem: 'pypi',
        package: 'Pillow',
        version: '11.1.0',
        id: 'GHSA-xg8h-j46f-w952',
        aliases: ['CVE-2025-48379', 'PYSEC-2025-61'],
        title: 'Pillow heap buffer overflow',
        severity: 'unrated',
        url: 'https://osv.dev/vulnerability/PYSEC-2025-61',
        range: null,
        fixedIn: ['11.3.0'],
      },
    ]);
  });

  it('caps every list a release sends: records, aliases and fixed versions', async () => {
    const record = (i: number) => ({
      id: `PYSEC-2026-${String(i)}`,
      aliases: Array.from({ length: 60 }, (_, j) => `CVE-2026-${String(i * 100 + j)}`),
      summary: 'flaw',
      fixed_in: Array.from({ length: 60 }, (_, j) => `1.${String(j)}.0`),
      withdrawn: null,
    });
    answer(async () =>
      json({
        info: { version: '1.0.0' },
        vulnerabilities: Array.from({ length: 400 }, (_, i) => record(i)),
      }),
    );
    const result = await fetchPypiRelease('numpy', '1.0.0', deps());
    if (!result.ok) throw new Error('expected an answer');
    expect(result.value.advisories).toHaveLength(MAX_ADVISORIES_PER_PACKAGE);
    for (const found of result.value.advisories) {
      expect(found.aliases.length).toBeLessThanOrEqual(MAX_ADVISORY_LIST);
      expect(found.fixedIn.length).toBeLessThanOrEqual(MAX_ADVISORY_LIST);
    }
  });

  it('reads a release’s yank flag and its records', async () => {
    answer(async () =>
      json({
        info: { version: '11.1.0', yanked: true, description: 'long' },
        vulnerabilities: records,
      }),
    );
    const result = await fetchPypiRelease('Pillow', '11.1.0', deps());
    expect(result.ok && result.value.yanked).toBe(true);
    expect(result.ok && result.value.advisories).toHaveLength(1);
    expect(calls[0]?.url).toBe('https://pypi.org/pypi/Pillow/11.1.0/json');
  });
});

describe('endoflife.date (synthetic answers — see the header)', () => {
  const v1 = {
    schema_version: '1.2.0',
    result: {
      name: 'nodejs',
      releases: [
        {
          name: '24',
          isLts: true,
          eolFrom: '2028-04-30',
          isEol: false,
          latest: { name: '24.11.1', date: '2026-11-11' },
        },
        {
          name: '23',
          isLts: false,
          eolFrom: '2025-06-01',
          isEol: true,
          latest: { name: '23.11.1' },
        },
        { name: 22, isLts: true, eolFrom: '2027-04-30', latest: null },
      ],
    },
  };

  it('reads the v1 shape leniently', async () => {
    answer(async () => json(v1));
    const result = await fetchEolProduct('nodejs', '2026-12-14', deps());
    expect(calls[0]?.url).toBe('https://endoflife.date/api/v1/products/nodejs/');
    expect(result).toEqual({
      ok: true,
      value: [
        { cycle: '24', eolFrom: '2028-04-30', isEol: false, isLts: true, latest: '24.11.1' },
        { cycle: '23', eolFrom: '2025-06-01', isEol: true, isLts: false, latest: '23.11.1' },
        { cycle: '22', eolFrom: '2027-04-30', isEol: false, isLts: true, latest: null },
      ],
    });
  });

  it('reads the older array shape too', () => {
    expect(
      eolReleasesOf(
        [
          { cycle: '3.13', eol: '2029-10-31', latest: '3.13.1' },
          { cycle: '3.8', eol: '2024-10-07', latest: '3.8.20' },
          { cycle: '7.0', eol: true, lts: '2023-01-01', latest: '7.0.26' },
        ],
        '2026-12-14',
      ),
    ).toEqual([
      { cycle: '3.13', eolFrom: '2029-10-31', isEol: false, isLts: false, latest: '3.13.1' },
      { cycle: '3.8', eolFrom: '2024-10-07', isEol: true, isLts: false, latest: '3.8.20' },
      { cycle: '7.0', eolFrom: null, isEol: true, isLts: true, latest: '7.0.26' },
    ]);
  });

  it('reads at most two hundred release lines of a product', async () => {
    answer(async () =>
      json({
        result: {
          releases: Array.from({ length: 5_000 }, (_, i) => ({ name: String(i), isEol: true })),
        },
      }),
    );
    const result = await fetchEolProduct('nodejs', '2026-12-14', deps());
    expect(result.ok && result.value).toHaveLength(MAX_RECORDS);
  });

  it('reads anything else as invalid — "not checked", never a crash', async () => {
    answer(async () => json({ result: { releases: 'none' } }));
    expect(await fetchEolProduct('nodejs', '2026-12-14', deps())).toMatchObject({
      ok: false,
      failure: 'invalid',
    });
    expect(await fetchEolProduct('../admin', '2026-12-14', deps())).toMatchObject({
      ok: false,
      failure: 'invalid',
    });
  });
});
