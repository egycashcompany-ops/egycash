// The worker's software check: single-flight behind its lease, skipped when nobody asked and the
// same manifest was checked minutes ago, a partial answer stored as partial, an answer from nobody
// stored and THEN thrown — and the leases released whichever way it ends. A paused scheduled task
// stops every run the feature starts by itself; each host is asked on its own lanes, so one that
// does not answer cannot spend the others' share of the budget.
import { Types } from 'mongoose';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SOFTWARE_STACK_TASK_KEY } from '@ecms/contracts';
import { getCache } from '../../infrastructure/redis/cache';
import type * as Sources from './software-stack.sources';

const h = vi.hoisted(() => ({
  newest: null as null | { manifestHash: string; finishedAt: Date },
  created: [] as Record<string, unknown>[],
  fail: new Set<string>(),
  taskStatus: 'active' as 'active' | 'paused',
  /** A host that black-holes: each call to it costs 17 s of the run's clock and fails. */
  slow: null as null | 'npm',
  clock: 0,
}));

vi.mock('./software-stack-check.model', () => ({
  SoftwareStackCheckModel: {
    findOne: () => ({ sort: () => ({ lean: () => ({ exec: async () => h.newest }) }) }),
    create: async (doc: Record<string, unknown>) => {
      h.created.push(doc);
      return doc;
    },
  },
}));
vi.mock('../scheduler/scheduled-task.model', () => ({
  ScheduledTaskModel: {
    findOne: () => ({ lean: () => ({ exec: async () => ({ status: h.taskStatus }) }) }),
  },
}));
vi.mock('../realtime', () => ({ publishAuditedChange: vi.fn() }));
vi.mock('../../infrastructure/queue/jobs', () => ({ enqueue: vi.fn(async () => undefined) }));
vi.mock('./software-stack.probes', () => ({
  workerProbes: async () => ({
    node: '22.12.0',
    chromium: null,
    chromiumConfigured: false,
    clamav: null,
    clamavConfigured: false,
  }),
}));
vi.mock('./software-stack.sources', async (original) => {
  const real = await original<typeof Sources>();
  type Deps = { now(): number; deadlineAt: number };
  /** What `callSource` does first: nothing starts once the run's budget is spent. */
  const spent = (deps: Deps) => deps.now() >= deps.deadlineAt;
  const answer = async <T>(source: string, value: T, deps: Deps) => {
    if (spent(deps)) return { ok: false as const, failure: 'budget' as const, status: null };
    if (h.slow === source) {
      h.clock += 17_000;
      await Promise.resolve();
      return { ok: false as const, failure: 'timeout' as const, status: null };
    }
    return h.fail.has(source)
      ? { ok: false as const, failure: 'unreachable' as const, status: null }
      : { ok: true as const, value };
  };
  return {
    ...real,
    fetchNpmLatest: vi.fn(async (_name: string, deps: Deps) =>
      answer('npm', { version: '99.0.0', deprecated: false }, deps),
    ),
    fetchNpmVersion: vi.fn(async (_name: string, _version: string, deps: Deps) =>
      answer('npm', { version: '1.0.0', deprecated: false }, deps),
    ),
    fetchNpmAdvisories: vi.fn(async (chunk: Map<string, string[]>, deps: Deps) => {
      const pairs = [...chunk].flatMap(([name, versions]) =>
        versions.map((version) => ({ name, version })),
      );
      const failed = { pairs, checked: [], answered: false, advisories: [] };
      const result = await answer('advisories', null, deps);
      if (h.slow === 'npm') {
        h.clock += 17_000;
        return { ...failed, failure: 'timeout' };
      }
      return result.ok
        ? { pairs, checked: pairs, answered: true, advisories: [], failure: null }
        : { ...failed, failure: result.failure };
    }),
    fetchPypiLatest: vi.fn(async (_name: string, deps: Deps) => answer('pypi', '99.0.0', deps)),
    fetchPypiRelease: vi.fn(async (_name: string, _version: string, deps: Deps) =>
      answer('pypi', { yanked: false, advisories: [] }, deps),
    ),
    fetchEolProduct: vi.fn(async (_product: string, _today: string, deps: Deps) =>
      answer('eol', [], deps),
    ),
  };
});

const { publishAuditedChange } = await import('../realtime');
const { enqueue } = await import('../../infrastructure/queue/jobs');
const sources = await import('./software-stack.sources');
const {
  SOFTWARE_STACK_REQUESTED_KEY,
  SOFTWARE_STACK_RUN_BUDGET_MS,
  SOFTWARE_STACK_RUNNING_KEY,
  capAdvisories,
  everySourceFailed,
  gatherSoftwareStackFacts,
  runSoftwareStackCheck,
  softwareStackTriggerOf,
  startSoftwareStackCheckAfterDeploy,
} = await import('./software-stack.check');
const { SOFTWARE_COMPONENTS } = await import('@ecms/contracts');
const { SOFTWARE_STACK_MANIFEST } = await import('./software-stack.manifest');

const NOW = Date.parse('2026-12-14T01:20:00Z');
const deps = { now: () => NOW, sleep: async () => undefined };

beforeEach(async () => {
  h.newest = null;
  h.created = [];
  h.fail = new Set();
  h.taskStatus = 'active';
  h.slow = null;
  h.clock = 0;
  vi.clearAllMocks();
  await getCache().del(SOFTWARE_STACK_REQUESTED_KEY, SOFTWARE_STACK_RUNNING_KEY);
});

describe('one run at a time', () => {
  it('returns without asking anything while another run holds the lease', async () => {
    await getCache().setIfAbsent(SOFTWARE_STACK_RUNNING_KEY, 'someone-else', 600);
    await runSoftwareStackCheck(deps);
    expect(sources.fetchNpmLatest).not.toHaveBeenCalled();
    expect(h.created).toEqual([]);
    // …and the other run's lease is not touched.
    expect(await getCache().get(SOFTWARE_STACK_RUNNING_KEY)).toBe('someone-else');
  });

  it('skips when nobody asked and this manifest was checked minutes ago', async () => {
    h.newest = {
      manifestHash: SOFTWARE_STACK_MANIFEST.hash,
      finishedAt: new Date(NOW - 5 * 60_000),
    };
    await runSoftwareStackCheck(deps);
    expect(sources.fetchNpmLatest).not.toHaveBeenCalled();
    expect(h.created).toEqual([]);
    expect(await getCache().get(SOFTWARE_STACK_RUNNING_KEY)).toBeNull();
  });

  it('runs anyway when somebody asked, and records who', async () => {
    h.newest = {
      manifestHash: SOFTWARE_STACK_MANIFEST.hash,
      finishedAt: new Date(NOW - 5 * 60_000),
    };
    const userId = new Types.ObjectId().toHexString();
    await getCache().setIfAbsent(
      SOFTWARE_STACK_REQUESTED_KEY,
      `2026-12-14T01:19:00.000Z|${userId}|u`,
      900,
    );
    await runSoftwareStackCheck(deps);
    expect(h.created).toHaveLength(1);
    expect(String(h.created[0]?.['requestedBy'])).toBe(userId);
    // Any finished run answers the request.
    expect(await getCache().get(SOFTWARE_STACK_REQUESTED_KEY)).toBeNull();
  });

  it('runs when the newest check saw another manifest', async () => {
    h.newest = { manifestHash: '0000000000000000', finishedAt: new Date(NOW - 60_000) };
    await runSoftwareStackCheck(deps);
    expect(h.created).toHaveLength(1);
  });
});

describe('what a run stores', () => {
  it('stores the facts, the tallies and the manifest it checked, and signals the page', async () => {
    await runSoftwareStackCheck(deps);
    const doc = h.created[0] as Record<string, unknown>;
    expect(doc['manifestHash']).toBe(SOFTWARE_STACK_MANIFEST.hash);
    expect(doc['requestedBy']).toBeNull();
    expect((doc['expiresAt'] as Date).getTime() - (doc['finishedAt'] as Date).getTime()).toBe(
      90 * 24 * 60 * 60_000,
    );
    const tallies = doc['sources'] as Record<
      string,
      { asked: number; answered: number; failed: number }
    >;
    expect(tallies['npmAdvisories']?.failed).toBe(0);
    expect(tallies['npmAdvisories']?.answered).toBeGreaterThan(0);
    // Every installed npm pair was covered by an answering chunk.
    const checked = doc['checked'] as string[];
    expect(checked).toContain('npm:express@4.22.3');
    // The OCR's pin, read from the manifest so a Pillow bump does not break a test about storage.
    const pillow = SOFTWARE_STACK_MANIFEST.python.packages.find((p) => p.name === 'Pillow');
    expect(pillow?.version).toMatch(/^\d+\.\d+\.\d+$/);
    expect(checked).toContain(`pypi:Pillow@${pillow?.version ?? ''}`);
    expect(publishAuditedChange).toHaveBeenCalledWith({
      entityRef: { moduleId: 'platform', entityType: 'softwareStack', entityId: 'default' },
      action: 'update',
      at: new Date(NOW).toISOString(),
    });
    expect(await getCache().get(SOFTWARE_STACK_RUNNING_KEY)).toBeNull();
  });

  it('stores a partial answer as partial: the failed source counted, its items not covered', async () => {
    h.fail = new Set(['pypi']);
    await runSoftwareStackCheck(deps);
    const doc = h.created[0] as Record<string, unknown>;
    const tallies = doc['sources'] as Record<
      string,
      { answered: number; failed: number; lastError: string }
    >;
    expect(tallies['pypi']).toMatchObject({ answered: 0, lastError: 'unreachable' });
    expect(tallies['pypi']?.failed).toBeGreaterThan(0);
    expect(tallies['npmRegistry']?.failed).toBe(0);
    expect((doc['checked'] as string[]).some((key) => key.startsWith('pypi:'))).toBe(false);
  });

  it('stores the run when every source failed, THEN throws — and releases both leases', async () => {
    h.fail = new Set(['npm', 'advisories', 'pypi', 'eol']);
    await getCache().setIfAbsent(SOFTWARE_STACK_REQUESTED_KEY, `2026-12-14T01:19:00.000Z|x|u`, 900);
    await expect(runSoftwareStackCheck(deps)).rejects.toThrow('no source answered');
    expect(h.created).toHaveLength(1);
    expect(await getCache().get(SOFTWARE_STACK_RUNNING_KEY)).toBeNull();
    expect(await getCache().get(SOFTWARE_STACK_REQUESTED_KEY)).toBeNull();
  });

  it('counts "every source failed" only when something was asked', () => {
    const tally = (answered: number, asked = 1) => ({
      asked,
      answered,
      failed: asked - answered,
      lastError: null,
    });
    expect(
      everySourceFailed({
        npmRegistry: tally(0),
        npmAdvisories: tally(0),
        pypi: tally(0),
        endoflife: tally(0),
      }),
    ).toBe(true);
    expect(
      everySourceFailed({
        npmRegistry: tally(0),
        npmAdvisories: tally(1),
        pypi: tally(0),
        endoflife: tally(0),
      }),
    ).toBe(false);
  });
});

describe('after a deploy', () => {
  const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

  it('queues one check two minutes out when the newest run saw another manifest', async () => {
    h.newest = { manifestHash: '0000000000000000', finishedAt: new Date(NOW) };
    startSoftwareStackCheckAfterDeploy();
    await settle();
    expect(enqueue).toHaveBeenCalledWith(
      'scheduled',
      SOFTWARE_STACK_TASK_KEY,
      { trigger: 'deploy' },
      { delay: 120_000, attempts: 1 },
    );
  });

  it('queues nothing while the scheduled task is paused', async () => {
    h.newest = { manifestHash: '0000000000000000', finishedAt: new Date(NOW) };
    h.taskStatus = 'paused';
    startSoftwareStackCheckAfterDeploy();
    await settle();
    expect(enqueue).not.toHaveBeenCalled();
  });

  it('queues nothing when the newest run already checked this manifest', async () => {
    h.newest = { manifestHash: SOFTWARE_STACK_MANIFEST.hash, finishedAt: new Date(NOW) };
    startSoftwareStackCheckAfterDeploy();
    await settle();
    expect(enqueue).not.toHaveBeenCalled();
  });
});

describe('a paused scheduled task', () => {
  it('reads what queued a job from its payload — an empty one is the schedule or a run-now', () => {
    expect(softwareStackTriggerOf({ trigger: 'request' })).toBe('request');
    expect(softwareStackTriggerOf({ trigger: 'deploy' })).toBe('deploy');
    expect(softwareStackTriggerOf({})).toBe('scheduled');
    expect(softwareStackTriggerOf(undefined)).toBe('scheduled');
    expect(softwareStackTriggerOf({ trigger: 'anything' })).toBe('scheduled');
  });

  for (const trigger of ['request', 'deploy'] as const) {
    it(`stops a ${trigger} run queued before the pause, asks nothing, and clears «فحص الآن»`, async () => {
      h.taskStatus = 'paused';
      await getCache().setIfAbsent(
        SOFTWARE_STACK_REQUESTED_KEY,
        `2026-12-14T01:19:00.000Z|x|u`,
        900,
      );
      await runSoftwareStackCheck(deps, trigger);
      expect(sources.fetchNpmLatest).not.toHaveBeenCalled();
      expect(sources.fetchNpmAdvisories).not.toHaveBeenCalled();
      expect(sources.fetchPypiLatest).not.toHaveBeenCalled();
      expect(sources.fetchEolProduct).not.toHaveBeenCalled();
      expect(h.created).toEqual([]);
      expect(await getCache().get(SOFTWARE_STACK_REQUESTED_KEY)).toBeNull();
      expect(await getCache().get(SOFTWARE_STACK_RUNNING_KEY)).toBeNull();
    });
  }

  it('still lets an explicit run-now through: the operator asked for that one', async () => {
    h.taskStatus = 'paused';
    await runSoftwareStackCheck(deps, 'scheduled');
    expect(h.created).toHaveLength(1);
  });
});

describe('each host on its own lanes', () => {
  it('still asks PyPI and endoflife.date when the npm registry spends the whole budget', async () => {
    h.slow = 'npm';
    h.clock = NOW;
    const facts = await gatherSoftwareStackFacts(
      SOFTWARE_STACK_MANIFEST,
      SOFTWARE_COMPONENTS,
      {
        now: () => h.clock,
        sleep: async () => undefined,
        deadlineAt: NOW + SOFTWARE_STACK_RUN_BUDGET_MS,
      },
      '2026-12-14',
    );
    // The npm registry did not answer and ran the clock past the budget…
    expect(h.clock).toBeGreaterThan(NOW + SOFTWARE_STACK_RUN_BUDGET_MS);
    expect(facts.sources.npmRegistry.answered).toBe(0);
    expect(facts.sources.npmAdvisories.answered).toBe(0);
    // …and the other two hosts were asked and answered all the same.
    expect(facts.sources.pypi).toMatchObject({ failed: 0 });
    expect(facts.sources.pypi.answered).toBeGreaterThan(0);
    expect(facts.sources.endoflife).toMatchObject({ failed: 0 });
    expect(facts.sources.endoflife.answered).toBeGreaterThan(0);
    expect(facts.checked.some((key) => key.startsWith('pypi:'))).toBe(true);
  });
});

describe('the advisories one run keeps', () => {
  const advisory = (name: string, severity: 'critical' | 'moderate' | 'low') => ({
    ecosystem: 'npm' as const,
    package: name,
    version: '1.0.0',
    id: `GHSA-${name}`,
    aliases: [],
    title: name,
    severity,
    url: null,
    range: '<2.0.0',
    fixedIn: [],
  });

  it('keeps the worst when there are too many, and un-checks the pairs it had to drop', () => {
    const checked = new Set(['npm:a@1.0.0', 'npm:b@1.0.0', 'npm:c@1.0.0']);
    const kept = capAdvisories(
      [advisory('a', 'low'), advisory('b', 'critical'), advisory('c', 'moderate')],
      checked,
      2,
    );
    expect(kept.map((a) => a.package)).toEqual(['b', 'c']);
    // «a» had an advisory the run could not keep: it reads «not checked», never «no advisories».
    expect([...checked].sort()).toEqual(['npm:b@1.0.0', 'npm:c@1.0.0']);
  });

  it('changes nothing under the limit', () => {
    const checked = new Set(['npm:a@1.0.0']);
    expect(capAdvisories([advisory('a', 'low')], checked, 2)).toHaveLength(1);
    expect(checked.size).toBe(1);
  });
});
