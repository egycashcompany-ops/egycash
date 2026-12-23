// Sending the queue (offline-mode design §3.7, §3.8, §6 `send-queue/runner.spec.ts`), on a real
// copy (`fake-indexeddb`) and a fake server that files a regularization once per
// `clientRequestId`, as the API does (§3.11: a repeat answers 200 with the request it filed):
//   · never without a live session for the copy's account, nor while not online;
//   · oldest first, one item at a time, each under its own id;
//   · the answer table: 201 and a 200 replay remove the item and make its queries stale; a refusal
//     is kept with the server's own message and never sent again by itself; 403 is `forbidden`;
//     401 waits for the sign-in; no answer keeps the item, with the same id, and tries again after
//     30 s, 2 min, then every 5 min while in view;
//   · one tab at a time: two tabs sending at once send each item once (the lock);
//   · the done-when cases of S4, through the real reconnect sequence: a form filed in airplane mode
//     arrives exactly once after reconnecting, within the inactivity window and beyond it (one
//     touch first), after a reload too (the unlock to send); a lost reply then a resend files no
//     second request; and changed permissions keep the queue.
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import {
  ErrorCodes,
  QueuedAttendanceRegularizationSchema,
  type MeDto,
  type OfflineGrantStatusDto,
  type QueuedAttendanceRegularization,
} from '@ecms/contracts';
import { configureStore } from '@reduxjs/toolkit';
import { QueryClient, type QueryKey } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../../shared/lib/api-client';
import { authSlice, copyLocked, copyUnlocked, signedIn, signedOut } from '../../../store/authSlice';
import { dropCopyKey, expireCopy, heldCopyKey, makeCopy, unwrapKey } from '../copy';
import { kekFromPrf, type Bytes } from '../copy-crypto';
import {
  deleteQueueRecords,
  deleteRecords,
  listRecordKeys,
  readHeader,
  readRecord,
  recordKeys,
  updateHeader,
  writeQueueRecord,
  writeRecord,
} from '../copy-store';
import {
  createReconnect,
  type AnswerChannel,
  type AnswerMessage,
  type ReconnectEnv,
} from '../reconnect';
import { FakeLocks } from '../test-fakes';
import { type QueueKind } from './kinds';
import { createQueue, newClientRequestId, refusalText, type Queue, type QueueEnv } from './queue';
import {
  RETRY_DELAYS_MS,
  SEND_QUEUE_LOCK,
  createRunner,
  failureOf,
  type RunnerEnv,
} from './runner';

const NOW = Date.parse('2026-12-15T10:00:00.000Z');
const HOUR = 3_600_000;
const GRANT = '65f0c0ffee0000000000abcd';
const SECRET = 'c2VjcmV0LXNlY3JldC1zZWNyZXQtc2VjcmV0LXNlY3I';
const KIND = 'attendanceRegularization';
const INVALIDATES: QueryKey[] = [['hr', 'attendanceMyRegularizations']];

const ME = {
  id: 'user-1',
  email: null,
  username: 'person',
  mustChangePassword: false,
  name: { firstName: { ar: 'أ', en: 'A' }, lastName: { ar: 'ب', en: 'B' } },
  locale: 'ar',
  navLayout: 'launchpad',
  theme: 'system',
  branchId: null,
  branchIds: [],
  employeeId: 'emp-1',
  permissions: {},
  isPrivileged: false,
  flags: {},
  totpEnabled: false,
  external: null,
  offlineEnabled: true,
} satisfies MeDto;
const OTHER: MeDto = { ...ME, id: 'user-2', username: 'colleague' };

const filing = (day: number): QueuedAttendanceRegularization => ({
  workDate: new Date(Date.UTC(2026, 11, day)),
  proposedInAt: new Date(Date.UTC(2026, 11, day, 7)),
  proposedOutAt: new Date(Date.UTC(2026, 11, day, 15)),
  reason: `forgot the reader on the ${day}th`,
});

// ── The server ──────────────────────────────────────────────────────────────────────────────────

type Planned = 'ok' | 'lost' | Error;

/**
 * The regularization endpoint, as §3.11 builds it: a request id files once; the same filer sending
 * it again gets 200 with the request it filed. `plan` answers the next sends: `lost` files and then
 * loses the reply (no answer reaches the phone); an error is answered without filing anything.
 */
const fakeServer = () => {
  const filed = new Map<string, unknown>();
  const sends: string[] = [];
  const answers: number[] = [];
  const plan: Planned[] = [];
  let busy = 0;
  let overlapped = false;
  const send = async (body: QueuedAttendanceRegularization, id: string): Promise<unknown> => {
    sends.push(id);
    busy += 1;
    if (busy > 1) overlapped = true;
    try {
      await Promise.resolve();
      const planned = plan.shift() ?? 'ok';
      if (planned instanceof Error) throw planned;
      const replay = filed.has(id);
      if (!replay) filed.set(id, body);
      if (planned === 'lost') throw new TypeError('Failed to fetch');
      answers.push(replay ? 200 : 201);
      return { id: `reg-${id}` };
    } finally {
      busy -= 1;
    }
  };
  return { filed, sends, answers, plan, send, overlapped: () => overlapped };
};

const refusal = (status: number, code = 'BUSINESS_RULE', message = 'already pending') =>
  new ApiError(code, message, status);

// ── The copy and the page ───────────────────────────────────────────────────────────────────────

let kek: CryptoKey;

const enrol = async (): Promise<void> => {
  const salt: Bytes = crypto.getRandomValues(new Uint8Array(32));
  kek = await kekFromPrf(crypto.getRandomValues(new Uint8Array(32)), salt);
  await makeCopy({
    grant: {
      grantId: GRANT,
      checkSecret: SECRET,
      serverTime: new Date(NOW).toISOString(),
      expiresAt: new Date(NOW + 72 * HOUR).toISOString(),
    },
    userId: ME.id,
    rpId: 'ecms.example.com',
    boundCredentialId: 'Ym91bmQ',
    prfSalt: salt,
    kek,
    idleMinutes: 30,
    deviceNow: NOW,
  });
};

let clock: number;

/** A page's queue (a new one is a reload): the app's copy, this page's memory. */
const pageQueue = (change: Partial<QueueEnv> = {}): Queue =>
  createQueue({
    readHeader,
    listKeys: () => listRecordKeys('queue:'),
    readRecord,
    writeItem: writeQueueRecord,
    deleteItems: deleteQueueRecords,
    writeRecord,
    deleteRecords,
    heldKey: heldCopyKey,
    now: () => {
      clock += 1;
      return clock;
    },
    newId: newClientRequestId,
    announce: () => undefined,
    ...change,
  });

/** One page: its store, queue and runner, over the browser's locks and the one server. */
const openPage = (
  server: ReturnType<typeof fakeServer>,
  shared: { locks: FakeLocks | null } = { locks: new FakeLocks() },
  change: Partial<RunnerEnv> = {},
  queue: Queue = pageQueue(),
) => {
  const store = configureStore({ reducer: { auth: authSlice.reducer } });
  let online = true;
  let visible = true;
  const timers: Array<{ ms: number; work: () => void; cancelled: boolean }> = [];
  const kind: QueueKind<QueuedAttendanceRegularization> = {
    kind: KIND,
    schema: QueuedAttendanceRegularizationSchema,
    send: server.send,
    invalidates: INVALIDATES,
    editPath: (id) => `/attendance/me?resend=${id}`,
    titleKey: 'attendance.reg.title',
  };
  const spies = {
    invalidate: vi.fn((_keys: readonly QueryKey[]) => undefined),
    announceSent: vi.fn((_count: number) => undefined),
  };
  const env: RunnerEnv = {
    store,
    locks: shared.locks,
    readHeader,
    queue,
    kindOf: (name) => (name === KIND ? (kind as unknown as QueueKind<unknown>) : null),
    isOnline: () => online,
    visible: () => visible,
    schedule: (work, ms) => {
      // A timer that fired, or was cancelled, is no longer set.
      const timer = {
        ms,
        work: () => {
          timer.cancelled = true;
          work();
        },
        cancelled: false,
      };
      timers.push(timer);
      return () => {
        timer.cancelled = true;
      };
    },
    ...spies,
    ...change,
  };
  const runner = createRunner(env);
  return {
    store,
    queue,
    runner,
    ...spies,
    timers: () => timers.filter((timer) => !timer.cancelled),
    setOnline: (value: boolean) => {
      online = value;
    },
    setVisible: (value: boolean) => {
      visible = value;
    },
    isOnline: () => online,
    file: (day: number) => queue.add({ kind: KIND, userId: ME.id, body: filing(day) }),
  };
};

const queued = async (): Promise<number> => (await listRecordKeys('queue:')).length;

beforeEach(() => {
  vi.stubGlobal('indexedDB', new IDBFactory());
  clock = NOW;
});

afterEach(() => {
  dropCopyKey();
  vi.unstubAllGlobals();
});

describe('where it sends from', () => {
  it('never without a live session: the open copy, the unlock screen, the sign-in page', async () => {
    await enrol();
    const server = fakeServer();
    const page = openPage(server);
    await page.file(14);
    for (const move of [copyLocked(), copyUnlocked(ME), signedOut()]) {
      page.store.dispatch(move);
      expect((await page.runner.run()).outcome).toBe('noSession');
    }
    expect(server.sends).toEqual([]);
    expect(await queued()).toBe(1);
  });

  it('never under another account’s session, nor while not online, nor with no copy', async () => {
    const server = fakeServer();
    const page = openPage(server);
    page.store.dispatch(signedIn(ME));
    expect((await page.runner.run()).outcome).toBe('noCopy');

    await enrol();
    await page.file(14);
    page.store.dispatch(signedIn(OTHER));
    expect((await page.runner.run()).outcome).toBe('otherAccount');

    page.store.dispatch(signedIn(ME));
    page.setOnline(false);
    expect((await page.runner.run()).outcome).toBe('notOnline');
    expect(server.sends).toEqual([]);
    expect(page.timers()).toEqual([]);
  });
});

describe('the sending', () => {
  it('sends oldest first, one at a time, each under its own id as the clientRequestId', async () => {
    await enrol();
    const server = fakeServer();
    const page = openPage(server);
    const first = await page.file(13);
    const second = await page.file(14);
    page.store.dispatch(signedIn(ME));

    const outcome = await page.runner.run();

    expect(outcome).toMatchObject({ outcome: 'ran', sent: 2, refused: 0, waiting: 0, sealed: 0 });
    expect(server.sends).toEqual([first.id, second.id]);
    expect(server.overlapped()).toBe(false);
    expect(server.answers).toEqual([201, 201]);
    expect(await queued()).toBe(0);
    expect((await readHeader())?.queueCount).toBe(0);
    expect(page.invalidate).toHaveBeenCalledWith(INVALIDATES);
    expect(page.announceSent).toHaveBeenCalledWith(2);
  });

  it('a refusal is kept with the server’s message, and never sent again by itself', async () => {
    await enrol();
    const server = fakeServer();
    const page = openPage(server);
    const refused = await page.file(13);
    const next = await page.file(14);
    page.store.dispatch(signedIn(ME));
    server.plan.push(
      refusal(422, 'BUSINESS_RULE', 'a regularization for this day is already pending'),
    );

    expect(await page.runner.run()).toMatchObject({ sent: 1, refused: 1 });
    // The refusal stops nothing behind it.
    expect(server.sends).toEqual([refused.id, next.id]);
    expect(await page.queue.read(refused.id)).toMatchObject({
      state: 'refused',
      attempts: 1,
      lastError: {
        code: 'BUSINESS_RULE',
        message: 'a regularization for this day is already pending',
        status: 422,
      },
    });

    // Every trigger after it: nothing is sent, and no retry is set.
    expect(await page.runner.run()).toMatchObject({ sent: 0, refused: 0, waiting: 0 });
    expect(await page.runner.run()).toMatchObject({ sent: 0 });
    expect(server.sends).toEqual([refused.id, next.id]);
    expect(page.timers()).toEqual([]);
    expect(await queued()).toBe(1);
  });

  it.each([
    [400, 'refused'],
    [404, 'refused'],
    [409, 'refused'],
    [422, 'refused'],
    [403, 'forbidden'],
  ] as const)('answered %i: the item is %s, and kept', async (status, state) => {
    await enrol();
    const server = fakeServer();
    const page = openPage(server);
    const item = await page.file(14);
    page.store.dispatch(signedIn(ME));
    server.plan.push(refusal(status));

    await page.runner.run();

    expect(await page.queue.read(item.id)).toMatchObject({ state, attempts: 1 });
    await page.runner.run();
    expect(server.sends).toEqual([item.id]);
  });

  it('answered 401: kept for the sign-in, and the run stops there', async () => {
    await enrol();
    const server = fakeServer();
    const page = openPage(server);
    const first = await page.file(13);
    await page.file(14);
    page.store.dispatch(signedIn(ME));
    server.plan.push(refusal(401, 'AUTH_SESSION_REVOKED'));

    await page.runner.run();

    expect(server.sends).toEqual([first.id]);
    expect(await page.queue.read(first.id)).toMatchObject({ state: 'awaitingSignIn' });
    expect(page.timers()).toEqual([]);
    // Signed in again: it is sent, with the same id.
    expect(await page.runner.run()).toMatchObject({ sent: 2 });
    expect(server.sends[1]).toBe(first.id);
  });

  it.each([
    ['no answer', new TypeError('Failed to fetch')],
    ['a 5xx', refusal(503, 'UNAVAILABLE')],
    ['a 408', refusal(408, 'TIMEOUT')],
    ['a 429', refusal(429, 'RATE_LIMITED')],
  ])(
    '%s: kept with the same id, and tried again after 30 s, 2 min, then 5 min',
    async (_name, error) => {
      await enrol();
      const server = fakeServer();
      const page = openPage(server);
      const item = await page.file(14);
      await page.file(15);
      page.store.dispatch(signedIn(ME));
      server.plan.push(error, error, error, error);

      const delays: number[] = [];
      await page.runner.run();
      for (let round = 0; round < 3; round += 1) {
        // The send is seen before the run has kept the item and set its timer.
        await vi.waitFor(() => expect(page.timers()).toHaveLength(1));
        const [timer] = page.timers();
        if (timer === undefined) throw new Error('a retry is set');
        delays.push(timer.ms);
        timer.work();
        await vi.waitFor(() => expect(server.sends).toHaveLength(round + 2));
      }
      await vi.waitFor(() => expect(page.timers()).toHaveLength(1));
      delays.push(page.timers()[0]?.ms ?? 0);

      expect(delays).toEqual([...RETRY_DELAYS_MS, 300_000]);
      // The run stops at the first: the item behind it waits too. Always the same id.
      expect(new Set(server.sends)).toEqual(new Set([item.id]));
      expect(await page.queue.read(item.id)).toMatchObject({ state: 'waiting', attempts: 4 });
      expect(await queued()).toBe(2);
    },
  );

  it('out of view, a retry waits: coming back into view runs it', async () => {
    await enrol();
    const server = fakeServer();
    // Every run starts by reading the header, at once: counting the reads tells whether one began.
    const headerReads = vi.fn(readHeader);
    const page = openPage(server, undefined, { readHeader: headerReads });
    await page.file(14);
    page.store.dispatch(signedIn(ME));
    server.plan.push(new TypeError('Failed to fetch'));
    await page.runner.run();
    expect(server.sends).toHaveLength(1);
    const [retry] = page.timers();
    if (retry === undefined) throw new Error('a retry is set');

    page.setVisible(false);
    const readsBefore = headerReads.mock.calls.length;
    retry.work();
    // No run began, and none sends however long the page waits out of view.
    expect(headerReads.mock.calls.length).toBe(readsBefore);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(headerReads.mock.calls.length).toBe(readsBefore);
    expect(server.sends).toHaveLength(1);
    expect(page.timers()).toEqual([]);

    // Back in view, the page's own trigger (`start.ts`, `visibilitychange`) runs it.
    page.setVisible(true);
    expect(await page.runner.run()).toMatchObject({ sent: 1 });
    expect(server.sends).toHaveLength(2);
  });

  it('a body this build no longer takes is refused without a send, worded as fields to check', async () => {
    await enrol();
    const server = fakeServer();
    const page = openPage(server);
    // Queued by an earlier build whose schema took it: this one's refuses it.
    const old = await page.queue.add({ kind: KIND, userId: ME.id, body: { reason: 'old shape' } });
    page.store.dispatch(signedIn(ME));

    expect(await page.runner.run()).toMatchObject({ sent: 0, refused: 1, waiting: 0 });

    expect(server.sends).toEqual([]);
    const refused = await page.queue.read(old.id);
    expect(refused).toMatchObject({
      state: 'refused',
      attempts: 1,
      lastError: { code: ErrorCodes.VALIDATION_FAILED, message: '', status: null },
    });
    // Never «try again»: nothing will, and the person edits it (`queue.editResend`).
    expect(refusalText(refused?.lastError ?? null, 'en')).toBe('Some fields need your attention.');
    expect(refusalText(refused?.lastError ?? null, 'ar')).toBe('بعض الحقول تحتاج إلى مراجعة.');
    await page.runner.run();
    expect(server.sends).toEqual([]);
  });

  it('passes over what this page cannot read without the copy key, and counts it', async () => {
    await enrol();
    const server = fakeServer();
    await openPage(server).file(14);
    // A reload: nothing added on this page, and no key in memory.
    const page = openPage(server, { locks: new FakeLocks() }, {}, pageQueue());
    page.store.dispatch(signedIn(ME));

    expect(await page.runner.run()).toMatchObject({ sent: 0, waiting: 0, sealed: 1 });
    expect(server.sends).toEqual([]);

    // The one unlock to send: the key in memory, and the run sends it.
    await unwrapKey(kek);
    expect(await page.runner.run()).toMatchObject({ sent: 1, sealed: 0 });
  });
});

describe('one tab at a time', () => {
  it('holds the lock, so two tabs sending at once send each item once', async () => {
    await enrol();
    await unwrapKey(kek);
    const server = fakeServer();
    const locks = new FakeLocks();
    const one = openPage(server, { locks });
    const two = openPage(server, { locks });
    const first = await one.file(13);
    const second = await one.file(14);
    one.store.dispatch(signedIn(ME));
    two.store.dispatch(signedIn(ME));

    const [a, b] = await Promise.all([one.runner.run(), two.runner.run()]);

    expect(a.sent + b.sent).toBe(2);
    expect(server.sends.sort()).toEqual([first.id, second.id].sort());
    expect(server.overlapped()).toBe(false);
    expect(locks.requests.map((request) => request.name)).toEqual([
      SEND_QUEUE_LOCK,
      SEND_QUEUE_LOCK,
    ]);
    expect(await queued()).toBe(0);
  });

  it('sees another tab’s refusal: a tab without the key never sends from its stale copy', async () => {
    await enrol();
    await unwrapKey(kek);
    const server = fakeServer();
    const locks = new FakeLocks();
    // The tab the form was filed in holds its plain text, and no key.
    const filedIn = openPage(server, { locks }, {}, pageQueue({ heldKey: () => null }));
    // Another tab holds the copy key (unlocked there), and has read the queue already.
    const other = openPage(server, { locks });
    const watching = openPage(server, { locks });
    const item = await filedIn.file(14);
    expect(await watching.queue.list()).toMatchObject([{ id: item.id, state: 'waiting' }]);
    for (const page of [filedIn, other, watching]) page.store.dispatch(signedIn(ME));

    server.plan.push(
      refusal(422, 'BUSINESS_RULE', 'a regularization for this day is already pending'),
    );
    expect(await other.runner.run()).toMatchObject({ sent: 0, refused: 1 });
    expect(server.sends).toEqual([item.id]);

    // The tab that filed it hears of the change: what it holds is no longer what is stored, and
    // without the key it cannot read the new state, so the item is sealed to it — never sent.
    expect(await filedIn.queue.list()).toEqual([]);
    expect(filedIn.queue.snapshot()).toMatchObject({ count: 1, sealed: 1 });
    expect(await filedIn.queue.read(item.id)).toBeNull();
    expect(await filedIn.runner.run()).toMatchObject({ sent: 0, sealed: 1 });
    expect(server.sends).toEqual([item.id]);

    // A tab with the key opens the record again, and reads the refusal.
    expect(await watching.queue.read(item.id)).toMatchObject({
      state: 'refused',
      lastError: { message: 'a regularization for this day is already pending', status: 422 },
    });
    await watching.runner.run();
    expect(server.sends).toEqual([item.id]);
    expect(await queued()).toBe(1);
  });

  it('sends in its own turn where the browser has no Web Locks', async () => {
    await enrol();
    const server = fakeServer();
    const page = openPage(server, { locks: null });
    await page.file(14);
    page.store.dispatch(signedIn(ME));
    expect(await page.runner.run()).toMatchObject({ sent: 1 });
  });
});

describe('the answer table', () => {
  it.each([
    [new TypeError('Failed to fetch'), 'retry'],
    [refusal(500, 'INTERNAL'), 'retry'],
    [refusal(502, 'GATEWAY'), 'retry'],
    [refusal(408, 'TIMEOUT'), 'retry'],
    [refusal(429, 'RATE_LIMITED'), 'retry'],
    [refusal(401, 'UNAUTHENTICATED'), 'signIn'],
    [refusal(403, 'FORBIDDEN'), 'forbidden'],
    [refusal(400, 'VALIDATION_ERROR'), 'refused'],
    [refusal(404, 'NOT_FOUND'), 'refused'],
    [refusal(409, 'ATTENDANCE_REGULARIZATION_REQUEST_REUSED'), 'refused'],
    [refusal(422, 'BUSINESS_RULE'), 'refused'],
  ])('%o is %s', (error, failure) => {
    expect(failureOf(error)).toBe(failure);
  });
});

// ── S4's done-when, through the reconnect sequence ──────────────────────────────────────────────

const keep = (change: Partial<OfflineGrantStatusDto> = {}): OfflineGrantStatusDto => ({
  action: 'keep',
  reason: null,
  serverTime: new Date(NOW + HOUR).toISOString(),
  expiresAt: new Date(NOW + 71 * HOUR).toISOString(),
  expired: false,
  permissionsChanged: false,
  ...change,
});

/** The page's reconnect sequence, its queue the runner (`setRunQueue`, as start.ts registers). */
const sequenceOf = (page: ReturnType<typeof openPage>, change: Partial<ReconnectEnv> = {}) => {
  const spies = {
    refresh: vi.fn(async (): Promise<'renewed' | 'signedOut' | 'unavailable'> => 'signedOut'),
    check: vi.fn(async () => keep()),
    renew: vi.fn(async () => keep()),
  };
  const env: ReconnectEnv = {
    store: page.store,
    client: new QueryClient(),
    locks: new FakeLocks(),
    channel: () => null,
    isOnline: page.isOnline,
    now: () => NOW + HOUR,
    readHeader,
    updateHeader,
    expireCopy,
    deleteReads: async () => {
      await deleteRecords([recordKeys.me, ...(await listRecordKeys('query:'))]);
    },
    holdsKey: () => heldCopyKey() !== null,
    dropKey: dropCopyKey,
    fetchMe: async () => ME,
    hasPendingSignOut: () => false,
    dropToken: () => undefined,
    dropBootstrapToken: () => undefined,
    idleMinutes: () => 30,
    persistMe: async () => true,
    prefetch: async () => undefined,
    runQueue: async () => {
      await page.runner.run();
    },
    wipe: async () => ({ database: 'deleted', reported: false }),
    sendReport: async () => 'none',
    hasReport: () => false,
    markRealtimeStale: () => undefined,
    confirmSwitch: async () => undefined,
    cancelSwitch: async () => undefined,
    ...spies,
    ...change,
  };
  return { reconnect: createReconnect(env), ...spies };
};

describe('done when: filed in airplane mode, it arrives exactly once after reconnecting', () => {
  it('within the inactivity window, the app left open: no step at all', async () => {
    await enrol();
    const server = fakeServer();
    const page = openPage(server);
    page.store.dispatch(signedIn(ME));
    page.setOnline(false);
    // Filed with no network: queued, and nothing sent.
    const item = await page.file(14);
    expect((await page.runner.run()).outcome).toBe('notOnline');

    page.setOnline(true);
    const sequence = sequenceOf(page);
    expect(await sequence.reconnect.run()).toBe('keep');

    expect(sequence.renew).toHaveBeenCalledTimes(1);
    expect(server.sends).toEqual([item.id]);
    expect([...server.filed.keys()]).toEqual([item.id]);
    expect(await queued()).toBe(0);
    // Another trigger sends nothing more.
    await page.runner.run();
    expect(server.sends).toEqual([item.id]);
  });

  it('beyond it: nothing goes before the one touch, then it goes once', async () => {
    await enrol();
    const server = fakeServer();
    const page = openPage(server);
    // The copy open offline, its key in memory.
    await unwrapKey(kek);
    page.store.dispatch(copyLocked());
    page.store.dispatch(copyUnlocked(ME));
    page.setOnline(false);
    const item = await page.file(14);

    // The network back: the server closed the session for inactivity, the check says keep.
    page.setOnline(true);
    const sequence = sequenceOf(page);
    expect(await sequence.reconnect.run()).toBe('keep');
    expect(page.store.getState().auth.status).toBe('offline');
    expect(sequence.reconnect.sheet.get()).toBe(true);
    expect(server.sends).toEqual([]);

    // The one fingerprint touch of the sheet signs in; the move to `signedIn` runs the sequence.
    expect(await sequence.reconnect.afterSignIn(ME)).toBe('signedIn');
    expect(await sequence.reconnect.run()).toBe('keep');

    expect(server.sends).toEqual([item.id]);
    expect([...server.filed.keys()]).toEqual([item.id]);
    expect(await queued()).toBe(0);
  });

  it('after a reload and a password sign-in: the unlock to send, then once', async () => {
    await enrol();
    const server = fakeServer();
    const filedBefore = await openPage(server).file(14);
    // A reload: this page added nothing, and holds no key.
    const page = openPage(server, { locks: new FakeLocks() }, {}, pageQueue());
    page.store.dispatch(signedIn(ME));
    const sequence = sequenceOf(page);
    expect(await sequence.reconnect.run()).toBe('keep');
    expect(server.sends).toEqual([]);
    expect(page.queue.snapshot()).toMatchObject({ count: 1, sealed: 1 });

    // `queue.unlockToSend`: the copy's own unlock, then the run.
    await unwrapKey(kek);
    expect(await page.runner.run()).toMatchObject({ sent: 1 });
    expect([...server.filed.keys()]).toEqual([filedBefore.id]);
  });

  it('a lost reply, then a resend, files no second request: the server’s 200 replay', async () => {
    await enrol();
    const server = fakeServer();
    const page = openPage(server);
    page.store.dispatch(signedIn(ME));
    const item = await page.file(14);
    server.plan.push('lost');

    await page.runner.run();
    // Filed on the server; the phone never heard, so the item stays, with its id.
    expect(server.filed.size).toBe(1);
    expect(await page.queue.read(item.id)).toMatchObject({ state: 'waiting', attempts: 1 });

    page.timers()[0]?.work();
    await vi.waitFor(() => expect(server.answers).toEqual([200]));
    await vi.waitFor(async () => expect(await queued()).toBe(0));
    expect(server.sends).toEqual([item.id, item.id]);
    expect(server.filed.size).toBe(1);
  });

  it('a wipe answered with the session live: what can go goes first, the rest is counted', async () => {
    await enrol();
    await unwrapKey(kek);
    const server = fakeServer();
    const page = openPage(server);
    page.store.dispatch(signedIn(ME));
    page.setOnline(false);
    const sent = await page.file(13);
    await page.file(14);
    page.setOnline(true);
    server.plan.push('ok', refusal(422));
    const sequence = sequenceOf(page);
    sequence.renew.mockResolvedValueOnce(
      keep({ action: 'wipe', reason: 'closed', expiresAt: null }),
    );

    expect(await sequence.reconnect.run()).toBe('wipe');

    // The switch turned off, say: the session stays, so the queue was sent before the wipe.
    expect([...server.filed.keys()]).toEqual([sent.id]);
    expect(sequence.reconnect.notice.get()).toEqual({ reason: 'closed' });
    // The refused one goes with the copy: the reason screen says how many, never what.
    expect(sequence.reconnect.discarded.get()).toBe(1);
  });

  it('a wipe answered with the session live and no key held still sends what this page filed', async () => {
    await enrol();
    const server = fakeServer();
    const page = openPage(server);
    // Signed in with a password: no key in memory.
    page.store.dispatch(signedIn(ME));
    page.setOnline(false);
    const item = await page.file(14);
    page.setOnline(true);
    const sequence = sequenceOf(page);
    sequence.renew.mockResolvedValueOnce(
      keep({ action: 'wipe', reason: 'closed', expiresAt: null }),
    );

    expect(await sequence.reconnect.run()).toBe('wipe');

    expect(heldCopyKey()).toBeNull();
    expect(server.sends).toEqual([item.id]);
    expect([...server.filed.keys()]).toEqual([item.id]);
    // Nothing went with the copy.
    expect(sequence.reconnect.discarded.get()).toBe(0);
  });

  it('two tabs reconnecting at once: the one that takes the other’s renew answer sends its own', async () => {
    await enrol();
    const server = fakeServer();
    const queueLocks = new FakeLocks();
    const one = openPage(server, { locks: queueLocks });
    const two = openPage(server, { locks: queueLocks });
    for (const page of [one, two]) {
      page.store.dispatch(signedIn(ME));
      page.setOnline(false);
    }
    // Filed in the second tab: its plain text is in that tab's memory alone, and no key is held.
    const item = await two.file(14);
    for (const page of [one, two]) page.setOnline(true);

    // The two sequences share the reconnect lock and hear each other's answers.
    const reconnectLocks = new FakeLocks();
    const listeners: Array<Set<(message: AnswerMessage) => void>> = [];
    const hub = (): AnswerChannel => {
      const mine = new Set<(message: AnswerMessage) => void>();
      listeners.push(mine);
      return {
        post: (message) => {
          for (const tab of listeners) if (tab !== mine) for (const hear of tab) hear(message);
        },
        listen: (hear) => {
          mine.add(hear);
          return () => mine.delete(hear);
        },
      };
    };
    const channels = [hub(), hub()];
    const first = sequenceOf(one, { locks: reconnectLocks, channel: () => channels[0] ?? null });
    const second = sequenceOf(two, { locks: reconnectLocks, channel: () => channels[1] ?? null });
    const stops = [first.reconnect.listen(), second.reconnect.listen()];

    const outcomes = await Promise.all([first.reconnect.run(), second.reconnect.run()]);
    for (const stop of stops) stop();

    expect(outcomes).toEqual(['keep', 'keep']);
    expect(first.renew.mock.calls.length + second.renew.mock.calls.length).toBe(1);
    expect(server.sends).toEqual([item.id]);
    expect(await queued()).toBe(0);
  });

  it('changed permissions keep the queue: the reads go, the form goes once at the sign-in', async () => {
    await enrol();
    const server = fakeServer();
    const page = openPage(server);
    page.store.dispatch(copyLocked());
    const item = await page.file(14);
    const sequence = sequenceOf(page);
    sequence.check.mockResolvedValueOnce(keep({ permissionsChanged: true }));

    expect(await sequence.reconnect.run()).toBe('keep');
    expect(page.store.getState().auth.status).toBe('signedOut');
    expect(await readRecord(recordKeys.me)).toBeNull();
    expect(await listRecordKeys('queue:')).toEqual([recordKeys.queue(item.id)]);
    expect((await readHeader())?.queueCount).toBe(1);
    expect(server.sends).toEqual([]);

    // The sign-in: the server re-checks the form under the permissions it holds now.
    page.store.dispatch(signedIn(ME));
    expect(await sequence.reconnect.run()).toBe('keep');
    expect(server.sends).toEqual([item.id]);
    expect(await queued()).toBe(0);
  });
});
