// The recurring jobs in a real Redis (`infrastructure/queue/jobs.ts`): what an older release armed
// through BullMQ's old repeat API is taken over without a run lost or doubled, a rollback to that
// release and the return are harmless, and a worker runs a schedule's jobs and queues the next.
//
// Redis: `helpers/test-redis.ts`. The queue is the real one, `scheduled`, in a database of the
// spec's own that is emptied before every test.
//
// `legacyAdd` is the old API, which BullMQ 6 no longer has: the move to 6 takes out the tests that
// use it, the whole first group (the takeover they hold is over by then), and keeps the others. So
// what must still hold on 6 is checked outside that group, on schedules this code armed.
import { Queue, type Worker } from 'bullmq';
import { Redis } from 'ioredis';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as EnvModule from '../../src/infrastructure/config/env';
import { getRequestId } from '../../src/infrastructure/http/request-context';
import {
  closeQueues,
  registerJobHandler,
  removeRepeatable,
  scheduleRepeatable,
  startWorkers,
  syncRepeatables,
} from '../../src/infrastructure/queue/jobs';
import { startTestRedis, type TestRedis } from './helpers/test-redis';

const redisUrl = vi.hoisted(() => ({ value: '' }));

// The real env, but for what makes the queue real: not «under test», and the spec's own Redis.
vi.mock('../../src/infrastructure/config/env', async (importOriginal) => {
  const real = await importOriginal<typeof EnvModule>();
  return {
    ...real,
    isTest: false,
    env: {
      ...real.env,
      LOG_LEVEL: 'fatal',
      get REDIS_URL() {
        return redisUrl.value;
      },
    },
  };
});

/** Once a year, so nothing comes due while a test looks; `comeDue` brings a job forward. */
const YEARLY = '0 3 1 1 *';
const EVERY_SECOND = '*/1 * * * * *';

let redis: TestRedis | undefined;
/** The database itself, for what BullMQ has no call for. */
let database: Redis;
/** The same queue, looked at from outside `jobs.ts`. */
let scheduled: Queue;
let workers: Worker[] = [];

beforeAll(async () => {
  redis = await startTestRedis();
  redisUrl.value = redis.url;
  database = new Redis(redis.url);
  scheduled = new Queue('scheduled', {
    connection: { url: redis.url, maxRetriesPerRequest: null },
    // What the older release's queue had, for `legacyAdd`.
    defaultJobOptions: {
      attempts: 5,
      backoff: { type: 'exponential', delay: 2_000 },
      removeOnComplete: { count: 1_000 },
      removeOnFail: false,
    },
  });
});

beforeEach(async () => {
  await database.flushdb();
});

afterEach(async () => {
  await Promise.all(workers.map((worker) => worker.close()));
  workers = [];
});

afterAll(async () => {
  // Undefined when there was no Redis to start: the failure to show is that one, not this hook's.
  if (redis === undefined) return;
  await closeQueues();
  await scheduled.close();
  await database.flushdb();
  database.disconnect();
  await redis.stop();
});

/** Arms a schedule exactly as `scheduleRepeatable` did before it used job schedulers. */
const legacyAdd = async (name: string, cron: string): Promise<void> => {
  await scheduled.add(
    name,
    { requestId: `cron_${name}`, data: {} },
    { repeat: { pattern: cron }, jobId: `repeat:${name}` },
  );
};

const wanted = (jobName: string, cron = YEARLY) => ({ jobName, cron, data: {} });
const sync = (...jobs: ReturnType<typeof wanted>[]) => syncRepeatables('scheduled', jobs);
const counts = (over: Record<string, number>) => ({
  kept: 0,
  armed: 0,
  busy: 0,
  removed: 0,
  failed: 0,
  ...over,
});

/** Every job still to run, or running, under this name. */
const pending = async (name: string) =>
  (await scheduled.getJobs(['delayed', 'waiting', 'prioritized', 'active'])).filter(
    (job) => job.name === name,
  );

const entries = async () => {
  const all = await scheduled.getJobSchedulers();
  return all.map(({ key, name, pattern, next }) => ({ key, name, pattern, next }));
};

/** Moves a schedule's one pending job to the waiting list, as if its time had come. */
const comeDue = async (name: string) => {
  const [job] = await pending(name);
  if (job === undefined) throw new Error(`nothing pending for ${name}`);
  await job.promote();
  return job;
};

const until = <T>(check: () => Promise<T> | T): Promise<T> =>
  vi.waitFor(check, { timeout: 10_000, interval: 25 });

describe('taking over what an older release armed', () => {
  it('uses the very key the old API stores, so both arm one entry and one job', async () => {
    await legacyAdd('spec.key', YEARLY);
    const before = { entries: await entries(), job: (await pending('spec.key'))[0]?.id };
    await database.flushdb();
    await scheduleRepeatable('scheduled', 'spec.key', YEARLY, {});

    expect(before.entries).toHaveLength(1);
    expect(await entries()).toEqual(before.entries);
    expect((await pending('spec.key')).map((job) => job.id)).toEqual([before.job]);
  });

  it('converts an entry in place: still one pending job, at the same time', async () => {
    await legacyAdd('spec.convert', YEARLY);
    const [before] = await pending('spec.convert');
    expect((await scheduled.getJobSchedulers())[0]?.template).toBeUndefined();

    expect(await sync(wanted('spec.convert'))).toEqual(counts({ armed: 1 }));

    const after = await pending('spec.convert');
    expect(after.map((job) => job.id)).toEqual([before?.id]);
    expect(after[0]?.data).toEqual({ requestId: 'cron_spec.convert', data: {} });
    expect((await scheduled.getJobSchedulers())[0]?.template).toMatchObject({
      data: { requestId: 'cron_spec.convert', data: {} },
      opts: { attempts: 5, backoff: { type: 'exponential', delay: 2_000 } },
    });
    // And the next boot has nothing to do.
    expect(await sync(wanted('spec.convert'))).toEqual(counts({ kept: 1 }));
  });

  it('a rollback to that release and the return never leave two pending jobs', async () => {
    await sync(wanted('spec.rollback'));
    const [armed] = await pending('spec.rollback');

    await legacyAdd('spec.rollback', YEARLY); // the older release's boot
    expect((await pending('spec.rollback')).map((job) => job.id)).toEqual([armed?.id]);

    expect(await sync(wanted('spec.rollback'))).toEqual(counts({ kept: 1 }));
    expect((await pending('spec.rollback')).map((job) => job.id)).toEqual([armed?.id]);
    expect(await entries()).toHaveLength(1);
  });

  it('a pause or a changed cron reaches it too', async () => {
    await legacyAdd('spec.legacy-paused', YEARLY);
    await removeRepeatable('scheduled', 'spec.legacy-paused', YEARLY);
    expect(await entries()).toEqual([]);
    expect(await pending('spec.legacy-paused')).toEqual([]);

    await legacyAdd('spec.legacy-moved', YEARLY);
    expect(await sync(wanted('spec.legacy-moved', '0 4 1 1 *'))).toEqual(
      counts({ removed: 1, armed: 1 }),
    );
    expect(await pending('spec.legacy-moved')).toHaveLength(1);
  });

  it('lets a due run go first, and converts at a later boot', async () => {
    let runs = 0;
    registerJobHandler('scheduled', 'spec.due-legacy', async () => {
      runs += 1;
    });
    await legacyAdd('spec.due-legacy', YEARLY);
    const due = await comeDue('spec.due-legacy');

    expect(await sync(wanted('spec.due-legacy'))).toEqual(counts({ busy: 1 }));
    expect(await due.getState()).toBe('waiting');

    workers = startWorkers();
    await until(async () => expect(await due.getState()).toBe('completed'));
    expect(runs).toBe(1);

    expect(await sync(wanted('spec.due-legacy'))).toEqual(counts({ armed: 1 }));
    expect(await pending('spec.due-legacy')).toHaveLength(1);
  });

  it('a run that came due while no worker was up is due as well', async () => {
    await legacyAdd('spec.overdue', EVERY_SECOND);
    const [job] = await pending('spec.overdue');
    await until(async () => {
      expect((await entries())[0]?.next).toBeLessThan(Date.now());
    });
    // Still where it was: only a worker moves it to the waiting list.
    expect(await job?.getState()).toBe('delayed');
    expect(await sync(wanted('spec.overdue', EVERY_SECOND))).toEqual(counts({ busy: 1 }));
    expect((await pending('spec.overdue')).map(({ id }) => id)).toEqual([job?.id]);
  });

  it('two workers taking one over at once leave one entry and one job', async () => {
    await legacyAdd('spec.twice-legacy', YEARLY);
    const both = await Promise.all([
      sync(wanted('spec.twice-legacy')),
      sync(wanted('spec.twice-legacy')),
    ]);

    expect(both.map(({ failed }) => failed)).toEqual([0, 0]);
    expect(await entries()).toHaveLength(1);
    expect(await pending('spec.twice-legacy')).toHaveLength(1);
  });
});

describe('a worker’s boot', () => {
  it('leaves a run that is due to go first', async () => {
    let runs = 0;
    registerJobHandler('scheduled', 'spec.due', async () => {
      runs += 1;
    });
    await scheduleRepeatable('scheduled', 'spec.due', YEARLY, {});
    const due = await comeDue('spec.due');

    expect(await sync(wanted('spec.due'))).toEqual(counts({ kept: 1 }));
    expect(await due.getState()).toBe('waiting');

    workers = startWorkers();
    await until(async () => expect(await due.getState()).toBe('completed'));
    expect(runs).toBe(1);
    expect(await sync(wanted('spec.due'))).toEqual(counts({ kept: 1 }));
    expect(await pending('spec.due')).toHaveLength(1);
  });

  it('cleans up a changed cron’s old entry and a task gone from the code, with their jobs', async () => {
    await sync(wanted('spec.moved'), wanted('spec.gone'), wanted('spec.stays'));

    expect(await sync(wanted('spec.moved', '0 4 1 1 *'), wanted('spec.stays'))).toEqual(
      counts({ removed: 2, armed: 1, kept: 1 }),
    );
    expect((await entries()).map(({ name, pattern }) => [name, pattern]).sort()).toEqual([
      ['spec.moved', '0 4 1 1 *'],
      ['spec.stays', YEARLY],
    ]);
    expect(await pending('spec.gone')).toEqual([]);
    expect(await pending('spec.moved')).toHaveLength(1);
  });

  it('arms again a schedule whose next job is gone', async () => {
    await sync(wanted('spec.broken'));
    const [job] = await pending('spec.broken');
    await database.zrem(scheduled.toKey('delayed'), `${job?.id}`);
    await database.del(scheduled.toKey(`${job?.id}`));
    expect(await pending('spec.broken')).toEqual([]);

    expect(await sync(wanted('spec.broken'))).toEqual(counts({ armed: 1 }));
    expect((await pending('spec.broken')).map(({ id }) => id)).toEqual([job?.id]);
  });

  it('two workers booting at once leave one entry and one job for each task', async () => {
    // One already armed, one new.
    await scheduleRepeatable('scheduled', 'spec.twice-a', YEARLY, {});
    const jobs = [wanted('spec.twice-a'), wanted('spec.twice-b')];
    const both = await Promise.all([sync(...jobs), sync(...jobs)]);

    expect(both.map(({ failed }) => failed)).toEqual([0, 0]);
    expect(await entries()).toHaveLength(2);
    expect(await pending('spec.twice-a')).toHaveLength(1);
    expect(await pending('spec.twice-b')).toHaveLength(1);
  });

  it('a schedule that cannot be armed does not stop the others', async () => {
    expect(await sync(wanted('spec.bad', 'not a cron'), wanted('spec.good'))).toEqual(
      counts({ failed: 1, armed: 1 }),
    );
    expect((await entries()).map(({ name }) => name)).toEqual(['spec.good']);
  });
});

describe('pause and resume', () => {
  it('a pause leaves nothing armed or pending; a resume arms one job again', async () => {
    await scheduleRepeatable('scheduled', 'spec.pause', YEARLY, {});
    const [before] = await pending('spec.pause');

    await removeRepeatable('scheduled', 'spec.pause', YEARLY);
    expect(await entries()).toEqual([]);
    expect(await pending('spec.pause')).toEqual([]);

    await scheduleRepeatable('scheduled', 'spec.pause', YEARLY, {});
    expect((await pending('spec.pause')).map((job) => job.id)).toEqual([before?.id]);
  });

  it('a resume of a task that is still armed keeps its run that is due', async () => {
    await scheduleRepeatable('scheduled', 'spec.resume-due', YEARLY, {});
    const due = await comeDue('spec.resume-due');

    await scheduleRepeatable('scheduled', 'spec.resume-due', YEARLY, {});

    expect(await due.getState()).toBe('waiting');
    expect((await pending('spec.resume-due')).map((job) => job.id)).toEqual([due.id]);
  });

  it('a run already due when the pause comes finishes, and queues no other', async () => {
    let runs = 0;
    registerJobHandler('scheduled', 'spec.pause-due', async () => {
      runs += 1;
    });
    await scheduleRepeatable('scheduled', 'spec.pause-due', YEARLY, {});
    const due = await comeDue('spec.pause-due');
    await removeRepeatable('scheduled', 'spec.pause-due', YEARLY);

    workers = startWorkers();
    await until(async () => expect(await due.getState()).toBe('completed'));
    expect(runs).toBe(1);
    expect(await entries()).toEqual([]);
    expect(await pending('spec.pause-due')).toEqual([]);
  });
});

describe('a worker', () => {
  it('runs the schedule’s jobs with our envelope, each queueing the next', async () => {
    const seen: unknown[] = [];
    registerJobHandler('scheduled', 'spec.tick', async (data) => {
      seen.push([data, getRequestId()]);
    });
    await scheduleRepeatable('scheduled', 'spec.tick', EVERY_SECOND, { some: 'payload' });
    workers = startWorkers();

    await until(() => expect(seen.length).toBeGreaterThanOrEqual(2));
    expect(seen.slice(0, 2)).toEqual([
      [{ some: 'payload' }, 'cron_spec.tick'],
      [{ some: 'payload' }, 'cron_spec.tick'],
    ]);
    expect(await entries()).toHaveLength(1);
  });

  it('retries a run that fails with the queue’s attempts and backoff, beside the next one', async () => {
    registerJobHandler('scheduled', 'spec.fails', async () => {
      throw new Error('down');
    });
    await scheduleRepeatable('scheduled', 'spec.fails', YEARLY, {});
    const due = await comeDue('spec.fails');
    workers = startWorkers();

    const retried = await until(async () => {
      const job = await scheduled.getJob(`${due.id}`);
      expect(job?.attemptsMade).toBe(1);
      expect(await job?.getState()).toBe('delayed');
      return job;
    });
    const next = (await pending('spec.fails')).filter((job) => job.id !== due.id);
    expect(next).toHaveLength(1);
    // The run that was armed, and the one the worker queued after it.
    for (const job of [retried, next[0]]) {
      expect(job?.opts).toMatchObject({
        attempts: 5,
        backoff: { type: 'exponential', delay: 2_000 },
        removeOnComplete: { count: 1_000 },
        removeOnFail: false,
      });
    }
  });
});
