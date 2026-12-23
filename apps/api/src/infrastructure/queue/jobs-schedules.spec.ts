// The recurring jobs, with BullMQ mocked: what each call asks of it, and what a worker's boot decides
// for each schedule it finds. That the ids, the jobs and the runs behave so in Redis itself is
// tests/integration/queue-schedules.spec.ts.
import { createHash } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as EnvModule from '../config/env';

const mode = vi.hoisted(() => ({ isTest: false }));
const queue = vi.hoisted(() => ({
  options: [] as unknown[],
  upsertJobScheduler: vi.fn(async (..._args: unknown[]) => undefined),
  removeJobScheduler: vi.fn(async (..._args: unknown[]) => true),
  /** What Redis holds: read whole by a boot, one at a time by whoever arms one. */
  entries: [] as ({ key: string } | undefined)[],
  getJobSchedulers: vi.fn(),
  getJobScheduler: vi.fn(),
  getJobState: vi.fn(async (_jobId: string) => 'unknown'),
}));
const logged = vi.hoisted(() => ({ error: vi.fn(), info: vi.fn() }));

// The real env, but `isTest` switchable: off, the schedules go to (the mocked) BullMQ.
vi.mock('../config/env', async (importOriginal) => ({
  ...(await importOriginal<typeof EnvModule>()),
  get isTest() {
    return mode.isTest;
  },
}));
vi.mock('../logging/logger', () => ({ logger: logged }));
vi.mock('bullmq', () => ({
  Queue: class {
    constructor(_name: string, options: unknown) {
      queue.options.push(options);
    }
    upsertJobScheduler = queue.upsertJobScheduler;
    removeJobScheduler = queue.removeJobScheduler;
    getJobSchedulers = queue.getJobSchedulers;
    getJobScheduler = queue.getJobScheduler;
    getJobState = queue.getJobState;
  },
  Worker: class {},
}));

const { DEFAULT_ATTEMPTS, removeRepeatable, scheduleRepeatable, syncRepeatables } =
  await import('./jobs');

/** The key BullMQ's old repeat API gave our schedules: `name:jobId:endDate:tz:pattern`, hashed. */
const idOf = (name: string, cron: string): string =>
  createHash('md5').update(`${name}:repeat:${name}:::${cron}`).digest('hex');

const CRON = '0 3 * * *';
const wanted = (jobName: string, cron = CRON) => ({ jobName, cron, data: {} });
const HOUR = 3_600_000;

/** An armed schedule as BullMQ reads it back; `template` is what only the scheduler API stores. */
const armed = (name: string, { cron = CRON, next = Date.now() + HOUR, legacy = false } = {}) => ({
  key: idOf(name, cron),
  name,
  pattern: cron,
  next,
  // The old API's entry holds the data once a worker has run it, never the options.
  template: legacy ? { data: {} } : { data: {}, opts: { attempts: DEFAULT_ATTEMPTS } },
});

const counts = (over: Record<string, number>) => ({
  kept: 0,
  armed: 0,
  busy: 0,
  removed: 0,
  failed: 0,
  ...over,
});

beforeEach(() => {
  mode.isTest = false;
  queue.upsertJobScheduler.mockReset();
  queue.removeJobScheduler.mockReset();
  queue.entries = [];
  queue.getJobSchedulers.mockReset().mockImplementation(async () => queue.entries);
  queue.getJobScheduler
    .mockReset()
    .mockImplementation(async (id: string) => queue.entries.find((entry) => entry?.key === id));
  queue.getJobState.mockReset().mockResolvedValue('unknown');
  logged.error.mockReset();
  logged.info.mockReset();
});

describe('arming and disarming one schedule', () => {
  it('arms under the old API’s own key, with the envelope a cron run has always carried', async () => {
    await scheduleRepeatable('scheduled', 'spec.nightly', CRON, { some: 'payload' });

    expect(queue.upsertJobScheduler.mock.calls).toEqual([
      [
        idOf('spec.nightly', CRON),
        { pattern: CRON },
        {
          name: 'spec.nightly',
          data: { requestId: 'cron_spec.nightly', data: { some: 'payload' } },
        },
      ],
    ]);
    // No options of its own: attempts, backoff and retention are the queue's defaults, which BullMQ
    // puts in the schedule's template.
    expect(queue.options.at(-1)).toMatchObject({
      defaultJobOptions: { attempts: DEFAULT_ATTEMPTS, backoff: { type: 'exponential' } },
    });
  });

  it('disarms the same id', async () => {
    await removeRepeatable('scheduled', 'spec.nightly', CRON);
    expect(queue.removeJobScheduler.mock.calls).toEqual([[idOf('spec.nightly', CRON)]]);
  });
});

describe('syncRepeatables — what a worker’s boot does with each schedule', () => {
  it('arms one that is not there', async () => {
    expect(await syncRepeatables('scheduled', [wanted('spec.new')])).toEqual(counts({ armed: 1 }));
    expect(queue.upsertJobScheduler.mock.calls.map(([id]) => id)).toEqual([idOf('spec.new', CRON)]);
  });

  it.each(['delayed', 'waiting', 'prioritized', 'active'])(
    'leaves one alone while its next job is %s, overdue or not',
    async (state) => {
      const next = Date.now() - HOUR;
      queue.entries = [armed('spec.kept', { next })];
      queue.getJobState.mockResolvedValue(state);

      expect(await syncRepeatables('scheduled', [wanted('spec.kept')])).toEqual(
        counts({ kept: 1 }),
      );
      expect(queue.getJobState.mock.calls).toEqual([[`repeat:${idOf('spec.kept', CRON)}:${next}`]]);
      // A resume of a task that is armed all the same: its pending run is not replaced either.
      await scheduleRepeatable('scheduled', 'spec.kept', CRON, {});
      expect(queue.upsertJobScheduler).not.toHaveBeenCalled();
      expect(queue.removeJobScheduler).not.toHaveBeenCalled();
    },
  );

  it.each(['unknown', 'completed', 'failed'])(
    'arms one again when its next job is %s: nothing is left to queue the one after it',
    async (state) => {
      queue.entries = [armed('spec.broken')];
      queue.getJobState.mockResolvedValue(state);
      expect(await syncRepeatables('scheduled', [wanted('spec.broken')])).toEqual(
        counts({ armed: 1 }),
      );
    },
  );

  it('converts one an older release armed, while its next run is still ahead', async () => {
    queue.entries = [armed('spec.legacy', { legacy: true })];
    queue.getJobState.mockResolvedValue('delayed');
    expect(await syncRepeatables('scheduled', [wanted('spec.legacy')])).toEqual(
      counts({ armed: 1 }),
    );
  });

  // Arming would remove the job that is due: a nightly run missed because the worker was down for it.
  it.each([
    ['waiting', HOUR],
    ['active', HOUR],
    ['delayed', -1],
  ])('leaves an older release’s alone when its run is due (%s)', async (state, ahead) => {
    queue.entries = [armed('spec.due', { legacy: true, next: Date.now() + ahead })];
    queue.getJobState.mockResolvedValue(state);
    expect(await syncRepeatables('scheduled', [wanted('spec.due')])).toEqual(counts({ busy: 1 }));
    expect(queue.upsertJobScheduler).not.toHaveBeenCalled();
  });

  it('removes what is no longer wanted: a changed cron’s old entry, a paused or deleted task', async () => {
    queue.entries = [armed('spec.moved', { cron: '0 1 * * *' }), armed('spec.gone')];
    expect(await syncRepeatables('scheduled', [wanted('spec.moved', '0 2 * * *')])).toEqual(
      counts({ removed: 2, armed: 1 }),
    );
    expect(queue.removeJobScheduler.mock.calls).toEqual([
      [idOf('spec.moved', '0 1 * * *')],
      [idOf('spec.gone', CRON)],
    ]);
    // By name: once an entry is gone nothing in Redis says what it was.
    expect(logged.info.mock.calls.map(([fields]) => fields)).toEqual([
      { queue: 'scheduled', job: 'spec.moved', cron: '0 1 * * *' },
      { queue: 'scheduled', job: 'spec.gone', cron: CRON },
    ]);
    expect(queue.upsertJobScheduler.mock.calls.map(([id]) => id)).toEqual([
      idOf('spec.moved', '0 2 * * *'),
    ]);
  });

  it('an entry BullMQ cannot read is no entry', async () => {
    queue.entries = [undefined];
    expect(await syncRepeatables('scheduled', [wanted('spec.unreadable')])).toEqual(
      counts({ armed: 1 }),
    );
  });

  it('one that fails is logged with its key and counted; the others are still seen to', async () => {
    const refused = new Error('job id collision');
    queue.entries = [armed('spec.stuck'), armed('spec.gone')];
    queue.removeJobScheduler.mockRejectedValueOnce(refused);
    queue.upsertJobScheduler.mockRejectedValueOnce(refused);

    expect(
      await syncRepeatables('scheduled', [wanted('spec.first'), wanted('spec.second')]),
    ).toEqual(counts({ failed: 2, removed: 1, armed: 1 }));
    expect(logged.error.mock.calls.map(([fields]) => fields)).toEqual([
      { err: refused, queue: 'scheduled', job: 'spec.stuck' },
      { err: refused, queue: 'scheduled', job: 'spec.first' },
    ]);
  });
});

it('under test, none of them touches Redis', async () => {
  mode.isTest = true;
  await scheduleRepeatable('scheduled', 'spec.none', CRON, {});
  await removeRepeatable('scheduled', 'spec.none', CRON);
  expect(await syncRepeatables('scheduled', [wanted('spec.none')])).toEqual(counts({}));
  expect(queue.getJobSchedulers).not.toHaveBeenCalled();
  expect(queue.getJobScheduler).not.toHaveBeenCalled();
  expect(queue.upsertJobScheduler).not.toHaveBeenCalled();
  expect(queue.removeJobScheduler).not.toHaveBeenCalled();
});
