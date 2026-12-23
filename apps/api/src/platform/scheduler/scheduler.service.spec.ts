// What becomes of a scheduled task that fails: recorded and logged, and handed back to the job queue
// to retry — unless the task says its next run IS the retry (`retry: false`). 2026-11-13: the ATM
// mailbox poll, a per-minute task, was retried four more times over the next two minutes; the
// retries met those minutes' runs in the mailbox and every request queued behind the others until
// it timed out.
//
// And which of the tasks a worker's boot asks the queue to keep armed, what a pause and a resume ask.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  handlers: new Map<string, (payload?: unknown) => Promise<void>>(),
  updateOne: vi.fn(),
  rows: [] as { key: string; cron: string; status: string }[],
  removeRepeatable: vi.fn(async (..._args: unknown[]) => undefined),
  scheduleRepeatable: vi.fn(async (..._args: unknown[]) => undefined),
  syncRepeatables: vi.fn(async (..._args: unknown[]) => ({ kept: 1, removed: 2 })),
  info: vi.fn(),
}));

vi.mock('../../infrastructure/logging/logger', () => ({
  logger: { info: mocks.info, error: vi.fn() },
}));
vi.mock('../../infrastructure/queue/jobs', () => ({
  registerJobHandler: (
    _queue: string,
    name: string,
    handler: (payload?: unknown) => Promise<void>,
  ) => {
    mocks.handlers.set(name, handler);
  },
  enqueue: vi.fn(),
  removeRepeatable: mocks.removeRepeatable,
  scheduleRepeatable: mocks.scheduleRepeatable,
  syncRepeatables: mocks.syncRepeatables,
}));
vi.mock('./scheduled-task.model', () => ({
  ScheduledTaskModel: {
    updateOne: (...args: unknown[]) => {
      mocks.updateOne(...args);
      return { exec: async () => undefined };
    },
    find: () => ({ lean: () => ({ exec: async () => mocks.rows }) }),
    findOne: ({ key }: { key: string }) => ({
      lean: () => ({ exec: async () => mocks.rows.find((row) => row.key === key) ?? null }),
    }),
  },
}));
vi.mock('../audit', () => ({ auditService: { record: vi.fn() } }));

const { schedulerService } = await import('./scheduler.service');

/** The handler the queue would run for `key`. */
const queued = (key: string): ((payload?: unknown) => Promise<void>) => {
  const handler = mocks.handlers.get(key);
  if (handler === undefined) throw new Error(`no job handler for ${key}`);
  return handler;
};

const lastResult = (key: string): unknown => {
  const call = mocks.updateOne.mock.calls.findLast(
    ([filter]) => (filter as { key?: string }).key === key,
  );
  return (call?.[1] as { $set?: { lastResult?: unknown } } | undefined)?.$set?.lastResult;
};

beforeEach(() => {
  vi.clearAllMocks();
});

describe('a scheduled task that fails', () => {
  it('is handed back to the queue to retry — what every task has always done', async () => {
    schedulerService.declareTask({
      key: 'test.retried',
      description: 'fails',
      cron: '0 3 * * *',
      ownerService: 'test',
      handler: async () => {
        throw new Error('down');
      },
    });

    await expect(queued('test.retried')()).rejects.toThrow('down');
    expect(lastResult('test.retried')).toBe('failed');
  });

  it('is not retried when its next run is the retry — recorded failed all the same', async () => {
    schedulerService.declareTask({
      key: 'test.notRetried',
      description: 'fails, every minute',
      cron: '* * * * *',
      ownerService: 'test',
      retry: false,
      handler: async () => {
        throw new Error('This operation was aborted');
      },
    });

    await expect(queued('test.notRetried')()).resolves.toBeUndefined();
    expect(lastResult('test.notRetried')).toBe('failed');
  });

  it('records a run that succeeds as ok, retried or not', async () => {
    schedulerService.declareTask({
      key: 'test.ok',
      description: 'works',
      cron: '* * * * *',
      ownerService: 'test',
      retry: false,
      handler: async () => {},
    });

    await expect(queued('test.ok')()).resolves.toBeUndefined();
    expect(lastResult('test.ok')).toBe('ok');
  });
});

// A feature that queues its own task says why in the payload, so its handler can tell the runs it
// started by itself from the nightly run and a run-now (`{}`): «البرمجيات والإصدارات» skips the
// former while the task is paused (software-stack.check.ts).
describe('a scheduled task’s payload', () => {
  it('reaches the task, as the queue delivered it', async () => {
    const seen: unknown[] = [];
    schedulerService.declareTask({
      key: 'test.payload',
      description: 'reads its payload',
      cron: '0 4 * * *',
      ownerService: 'test',
      handler: async (payload) => {
        seen.push(payload);
      },
    });

    await queued('test.payload')({ trigger: 'deploy' });
    await queued('test.payload')({});
    expect(seen).toEqual([{ trigger: 'deploy' }, {}]);
    expect(lastResult('test.payload')).toBe('ok');
  });
});

describe('the armed schedules', () => {
  const declare = (key: string, cron: string) =>
    schedulerService.declareTask({
      key,
      description: 'armed',
      cron,
      ownerService: 'test',
      handler: async () => {},
    });

  it('at a worker’s boot are the active tasks the code declares, on the code’s cron', async () => {
    declare('test.active', '0 5 * * *');
    declare('test.paused', '0 6 * * *');
    mocks.rows = [
      { key: 'test.active', cron: '0 1 * * *', status: 'active' },
      { key: 'test.paused', cron: '0 6 * * *', status: 'paused' },
      // Another release's task: this one has no handler for it.
      { key: 'test.undeclared', cron: '0 7 * * *', status: 'active' },
    ];

    await schedulerService.startSchedules();

    // One call with the whole list, so the queue can disarm everything that is not on it.
    expect(mocks.syncRepeatables.mock.calls).toEqual([
      ['scheduled', [{ jobName: 'test.active', cron: '0 5 * * *', data: {} }]],
    ]);
    expect(mocks.info.mock.calls).toEqual([[{ count: 3, kept: 1, removed: 2 }, 'scheduler armed']]);
  });

  it('go by the registry again when a task was paused or resumed while they were being armed', async () => {
    declare('test.paused-meanwhile', '0 5 * * *');
    declare('test.resumed-meanwhile', '0 6 * * *');
    const rows = (paused: string, active: string) => [
      { key: paused, cron: '', status: 'paused' },
      { key: active, cron: '', status: 'active' },
    ];
    mocks.rows = rows('test.resumed-meanwhile', 'test.paused-meanwhile');
    mocks.syncRepeatables.mockImplementationOnce(async () => {
      mocks.rows = rows('test.paused-meanwhile', 'test.resumed-meanwhile');
      return { kept: 1, removed: 0 };
    });

    await schedulerService.startSchedules();

    // The list that was read first, then the one the registry holds; and no third.
    expect(mocks.syncRepeatables.mock.calls).toEqual([
      ['scheduled', [{ jobName: 'test.paused-meanwhile', cron: '0 5 * * *', data: {} }]],
      ['scheduled', [{ jobName: 'test.resumed-meanwhile', cron: '0 6 * * *', data: {} }]],
    ]);
    expect(mocks.info).toHaveBeenCalledTimes(2);
  });

  it('a pause disarms the task and a resume arms it again, and the registry says so', async () => {
    mocks.rows = [{ key: 'test.active', cron: '0 5 * * *', status: 'active' }];

    // The next boot arms by the registry's status, so a pause it does not hold would be undone.
    await schedulerService.pause('test.active');
    expect(mocks.updateOne.mock.calls).toEqual([
      [{ key: 'test.active' }, { $set: { status: 'paused' } }],
    ]);
    expect(mocks.removeRepeatable.mock.calls).toEqual([['scheduled', 'test.active', '0 5 * * *']]);
    expect(mocks.scheduleRepeatable).not.toHaveBeenCalled();

    await schedulerService.resume('test.active');
    expect(mocks.updateOne.mock.calls.slice(1)).toEqual([
      [{ key: 'test.active' }, { $set: { status: 'active' } }],
    ]);
    expect(mocks.scheduleRepeatable.mock.calls).toEqual([
      ['scheduled', 'test.active', '0 5 * * *', {}],
    ]);
  });
});
