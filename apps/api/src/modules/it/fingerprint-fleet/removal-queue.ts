// How a machine's removals are paced, pure: when its queue stands still, and how long is left.
//
// WHY THERE IS A QUEUE AT ALL. About 500 people were removed at once from two machines
// (2026-12-24) and most of them failed. ECMS had made one command per person on the spot and
// handed them over as fast as the reports came; a machine does one person at a time, several
// seconds each, and the branch program gave up on whatever had waited more than two minutes. So
// ECMS keeps the queue: a few people per machine are with the branch server at once
// (`itFpRemovalsAtOnce`), the rest wait here, where nothing expires, and start as those finish.
import { type ItFpQueuePause } from '@ecms/contracts';

/** A paused machine is tried again this often, with one person. */
export const PROBE_MS = 2 * 60_000;
/** Dropped unread by the branch server this many times in a row, a removal fails and says so. */
export const MISSES_MAX = 5;
/** Two finishes further apart than this had a pause between them, which says nothing about speed. */
const GAP_MAX_MS = 5 * 60_000;
/** How many of the last finished ones the time left is worked out from. */
export const PACE_SAMPLE = 20;

/** States a branch server gives a live connection that is not up (`machine-light.ts` reads the same). */
const LIVE_DOWN: readonly string[] = ['reconnecting', 'offline', 'error', 'disconnected', 'failed'];

export interface QueueMachineFacts {
  enabled: boolean;
  live: { state: string; message: string | null; at: string } | null;
  removalsPausedAt?: Date | null;
  removalsPausedWhy?: string | null;
  removalsTryAt?: Date | null;
  removalsAnsweredAt?: Date | null;
}
export interface QueueServerFacts {
  online: boolean;
  connectorOnline: boolean;
  lastReportAt: Date | null;
}

export interface QueuePause {
  reason: ItFpQueuePause;
  since: Date | null;
  detail: string | null;
  /**
   * One person may be tried now. A pause read off a signal can be wrong (a machine whose live
   * connection never comes up still answers), and one read off a failure has to end somehow.
   */
  probe: boolean;
}

/** A branch server's own clock and format: a time that cannot be read is no time. */
const timeOf = (at: string | null | undefined): Date | null => {
  const d = new Date(at ?? '');
  return Number.isNaN(d.getTime()) ? null : d;
};

/**
 * Whether this machine's queue is standing still, and why. Null = it is running.
 *
 * NOBODY IS FAILED FOR A MACHINE BEING AWAY. The queue waits, and goes on where it stopped.
 */
export const queuePause = (
  m: QueueMachineFacts,
  server: QueueServerFacts,
  now: Date,
): QueuePause | null => {
  if (!server.online)
    return { reason: 'branchOffline', since: server.lastReportAt, detail: null, probe: false };
  if (!m.enabled) return { reason: 'machineOff', since: null, detail: null, probe: false };
  const pausedAt = m.removalsPausedAt ?? null;
  const tryAt = m.removalsTryAt ?? null;
  const probe = tryAt === null || tryAt <= now;
  const answeredAt = m.removalsAnsweredAt ?? null;
  // It answered a removal a moment ago: that is better evidence than any light.
  const answering =
    answeredAt !== null &&
    now.getTime() - answeredAt.getTime() < PROBE_MS &&
    (pausedAt === null || answeredAt > pausedAt);
  if (answering) return null;
  if (!server.connectorOnline)
    return { reason: 'connectorOff', since: pausedAt, detail: null, probe };
  const down = m.live !== null && LIVE_DOWN.includes(m.live.state);
  if (pausedAt !== null) {
    // Listening to the machine again since the failure: it is back.
    const back = m.live?.state === 'listening' && (timeOf(m.live.at) ?? pausedAt) > pausedAt;
    return back
      ? null
      : { reason: 'machineOffline', since: pausedAt, detail: m.removalsPausedWhy ?? null, probe };
  }
  if (down)
    return {
      reason: 'machineOffline',
      since: timeOf(m.live?.at),
      detail: m.live?.message ?? null,
      probe,
    };
  return null;
};

/**
 * How long the rest should take, from when the last ones finished. Null while fewer than three
 * have: two finishes in one report say nothing.
 */
export const secondsLeft = (finishedAt: readonly Date[], remaining: number): number | null => {
  if (remaining === 0) return 0;
  const at = finishedAt
    .map((d) => d.getTime())
    .sort((a, b) => a - b)
    .slice(-PACE_SAMPLE);
  if (at.length < 3) return null;
  let spent = 0;
  let steps = 0;
  for (let i = 1; i < at.length; i += 1) {
    const gap = (at[i] as number) - (at[i - 1] as number);
    if (gap > GAP_MAX_MS) continue;
    spent += gap;
    steps += 1;
  }
  return steps < 2 || spent === 0 ? null : Math.round(((spent / steps) * remaining) / 1000);
};
