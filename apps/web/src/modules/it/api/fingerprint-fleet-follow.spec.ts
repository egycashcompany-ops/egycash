// «مزامنة» pressed: the open sync is followed every 2 seconds and left alone once it has ended — run
// against TanStack's own observer and a fake clock, not read from the source. And the press writes
// the sync into what the pages hold at once, so its button is off before the next refresh.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// TanStack runs no `refetchInterval` where it finds no `window` (it takes that for a server render),
// and decides so as it loads: give it one first, as the browser does.
vi.hoisted(() => {
  (globalThis as Record<string, unknown>).window ??= globalThis;
});
const { QueryClient, QueryObserver } = await import('@tanstack/react-query');
import {
  type ItFpCommandDto,
  type ItFpMachineDetailDto,
  type ItFpMachineDto,
  type ItFpSyncRequestDto,
} from '@ecms/contracts';
import { syncBlocked } from '../lib/fp-sync';

vi.mock('../../../shared/lib/api-client', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  get: vi.fn(),
}));
const { get } = await import('../../../shared/lib/api-client');
const { syncFollowOptions, withSync } = await import('./fingerprint-fleet-api');

const KEY = '3c7d2a90-5e1b-4f2a-8c6d-0b9e4f1a7c33:1';
const machine = (over: Partial<ItFpMachineDto> = {}): ItFpMachineDto =>
  ({
    key: KEY,
    serverId: '3c7d2a90-5e1b-4f2a-8c6d-0b9e4f1a7c33',
    name: 'K40 - door 1',
    ip: '10.0.0.21',
    busy: 0,
    clock: null,
    syncRequest: null,
    ...over,
  }) as ItFpMachineDto;
const sync = (status: ItFpSyncRequestDto['status']): ItFpSyncRequestDto => ({
  id: 'c1',
  status,
  message: null,
  createdAt: '2026-12-01T11:59:30.000Z',
  finishedAt: status === 'succeeded' ? '2026-12-01T12:00:10.000Z' : null,
});
const detail = (r: ItFpSyncRequestDto): ItFpMachineDetailDto =>
  ({
    machine: machine({ busy: r.status === 'succeeded' ? 0 : 1, syncRequest: r }),
    server: { schedule: null },
    transfersAvailable: false,
  }) as unknown as ItFpMachineDetailDto;

describe('following an open sync', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.mocked(get).mockReset();
  });
  afterEach(() => vi.useRealTimers());

  it('reads the machine every 2 seconds while its sync is open, and stops once it has ended', async () => {
    const answers = [sync('sent'), sync('running'), sync('running'), sync('succeeded')];
    vi.mocked(get).mockImplementation(async () => detail(answers.shift() ?? sync('succeeded')));
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const observer = new QueryObserver(qc, syncFollowOptions(KEY, true));
    const stop = observer.subscribe(() => undefined);

    await vi.advanceTimersByTimeAsync(0);
    expect(get).toHaveBeenCalledTimes(1); // at once: «sent»
    await vi.advanceTimersByTimeAsync(1_999);
    expect(get).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(get).toHaveBeenCalledTimes(2); // 2 s: «running»
    await vi.advanceTimersByTimeAsync(4_000);
    expect(get).toHaveBeenCalledTimes(4); // 4 s and 6 s: «running», then «succeeded»
    expect(observer.getCurrentResult().data?.machine.syncRequest?.status).toBe('succeeded');
    await vi.advanceTimersByTimeAsync(20_000);
    expect(get).toHaveBeenCalledTimes(4); // ended: left alone
    stop();
  });

  it('starts from a fresh reading even over one cached a moment ago, and reads nothing while closed', async () => {
    vi.mocked(get).mockImplementation(async () => detail(sync('running')));
    const qc = new QueryClient({
      defaultOptions: { queries: { retry: false, staleTime: 30_000 } },
    });
    // The machine's page was open a moment ago: its reading, from before this sync, is cached.
    qc.setQueryData(syncFollowOptions(KEY, true).queryKey, detail(sync('succeeded')));
    const closed = new QueryObserver(qc, syncFollowOptions(KEY, false));
    const stopClosed = closed.subscribe(() => undefined);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(get).not.toHaveBeenCalled();
    stopClosed();

    const observer = new QueryObserver(qc, syncFollowOptions(KEY, true));
    const stop = observer.subscribe(() => undefined);
    await vi.advanceTimersByTimeAsync(0);
    expect(get).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(get).toHaveBeenCalledTimes(2);
    stop();
  });
});

describe('the press, written into what the pages hold', () => {
  const pressed = {
    id: 'c9',
    kind: 'sync',
    machineKey: KEY,
    status: 'waiting',
    message: null,
    createdAt: '2026-12-01T12:00:00.000Z',
    finishedAt: null,
  } as ItFpCommandDto;

  it('turns the button off at once, before the next refresh reads it from the API', () => {
    const before = machine();
    expect(syncBlocked(before, false)).toBe(false);
    const after = withSync(before, pressed);
    expect(after.syncRequest).toEqual({
      id: 'c9',
      status: 'waiting',
      message: null,
      createdAt: '2026-12-01T12:00:00.000Z',
      finishedAt: null,
    });
    expect(after.busy).toBe(1);
    expect(syncBlocked(after, false)).toBe(true);
  });

  it('leaves other machines, and a reading that already has this sync, as they are', () => {
    const other = machine({ key: '3c7d2a90-5e1b-4f2a-8c6d-0b9e4f1a7c33:2' });
    expect(withSync(other, pressed)).toBe(other);
    const already = machine({ busy: 1, syncRequest: { ...sync('running'), id: 'c9' } });
    expect(withSync(already, pressed)).toBe(already);
  });
});
