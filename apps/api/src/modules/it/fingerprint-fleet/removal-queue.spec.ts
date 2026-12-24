import { describe, expect, it } from 'vitest';
import { PROBE_MS, queuePause, secondsLeft, type QueueMachineFacts } from './removal-queue';

const now = new Date('2026-12-24T10:00:00.000Z');
const ago = (seconds: number): Date => new Date(now.getTime() - seconds * 1000);
const machine = (over: Partial<QueueMachineFacts> = {}): QueueMachineFacts => ({
  enabled: true,
  live: null,
  ...over,
});
const server = { online: true, connectorOnline: true, lastReportAt: ago(3) };
const live = (state: string, at: Date | string = now) => ({
  state,
  message: null,
  at: typeof at === 'string' ? at : at.toISOString(),
});

describe('when a machine’s queue stands still', () => {
  it('runs while its branch server is up and nothing says otherwise', () => {
    expect(queuePause(machine(), server, now)).toBeNull();
    expect(queuePause(machine({ live: live('listening') }), server, now)).toBeNull();
  });

  it('waits for a branch that stopped reporting, and tries nobody meanwhile', () => {
    expect(queuePause(machine(), { ...server, online: false }, now)).toMatchObject({
      reason: 'branchOffline',
      probe: false,
    });
  });

  it('waits for a machine turned off, and tries nobody meanwhile', () => {
    expect(queuePause(machine({ enabled: false }), server, now)).toMatchObject({
      reason: 'machineOff',
      probe: false,
    });
  });

  it('tries one person of a machine that did not answer, once its two minutes are over', () => {
    const paused = { removalsPausedAt: ago(200), removalsPausedWhy: 'Could not reach it' };
    expect(
      queuePause(
        machine({ ...paused, removalsTryAt: new Date(now.getTime() + 1000) }),
        server,
        now,
      ),
    ).toMatchObject({
      reason: 'machineOffline',
      detail: 'Could not reach it',
      probe: false,
    });
    expect(queuePause(machine({ ...paused, removalsTryAt: ago(1) }), server, now)).toMatchObject({
      probe: true,
    });
  });

  it('goes on when the branch server listens to the machine again, or it answers a removal', () => {
    const paused = {
      removalsPausedAt: ago(200),
      removalsTryAt: new Date(now.getTime() + PROBE_MS),
    };
    expect(
      queuePause(machine({ ...paused, live: live('listening', ago(20)) }), server, now),
    ).toBeNull();
    expect(
      queuePause(machine({ ...paused, live: live('listening', ago(900)) }), server, now),
    ).not.toBeNull();
    expect(queuePause(machine({ ...paused, removalsAnsweredAt: ago(5) }), server, now)).toBeNull();
  });

  it('a live light that is down pauses it, unless the machine is answering removals all the same', () => {
    expect(queuePause(machine({ live: live('reconnecting') }), server, now)).toMatchObject({
      reason: 'machineOffline',
      probe: true,
    });
    expect(
      queuePause(machine({ live: live('reconnecting'), removalsAnsweredAt: ago(10) }), server, now),
    ).toBeNull();
    // A time the branch server wrote its own way is no time, and breaks nothing.
    expect(
      queuePause(machine({ live: live('offline', '24/12 at noon') }), server, now),
    ).toMatchObject({ since: null });
  });
});

describe('how long is left', () => {
  const every = (seconds: number, n: number): Date[] =>
    Array.from({ length: n }, (_, i) => ago(i * seconds));

  it('says nothing until a few have finished', () => {
    expect(secondsLeft([], 100)).toBeNull();
    expect(secondsLeft(every(10, 2), 100)).toBeNull();
    expect(secondsLeft([now, now, now], 100)).toBeNull();
  });

  it('is what the last ones took, times what is left', () => {
    expect(secondsLeft(every(10, 20), 30)).toBe(300);
    expect(secondsLeft(every(10, 20), 0)).toBe(0);
  });

  it('leaves a pause in the middle out of it', () => {
    const before = every(10, 5).map((d) => new Date(d.getTime() - 3_600_000));
    expect(secondsLeft([...before, ...every(10, 5)], 6)).toBe(60);
  });
});
