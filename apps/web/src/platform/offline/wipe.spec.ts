// The one wipe of the copy, and the report of a wipe the phone decided itself (offline-mode design
// §3.8, §6 `wipe.spec.ts`), on `fake-indexeddb`:
//   · only the database, the copy key and the cache go: never `ecms-attendance`, the theme, the
//     language or the account's `localStorage` keys; a wipe decided on the phone leaves the report
//     `{grantId, checkSecret}`, sent at once when asked and never awaited by the wipe;
//   · a delete another connection blocks still leaves nothing readable;
//   · the deliberate sign-out: online, the logout, then the wipe, with its report sent at once; not
//     online, asked first, then the wipe and a report beside the platform's pending sign-out; it
//     fails closed (a header that cannot be read is the account's copy, for one that can hold it),
//     and a header slower than the wipe still leaves its report when it answers;
//   · online with forms not yet sent in this account's copy (the owner's decision of 2026-12-06):
//     asked first, with their count, before anything is sent; a cancel does nothing at all, and with
//     none waiting, another account's copy or a header that cannot be read nothing is asked;
//   · the account switch: confirm wipes and sends its report.
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { QueryClient } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getAccessToken, setAccessToken } from '../../shared/lib/api-client';
import { cancelAccountSwitch, endSessionAndCopy } from '../auth/useSignOut';
import { dropCopyKey, heldCopyKey, makeCopy, unwrapKey } from './copy';
import { kekFromPrf, type Bytes } from './copy-crypto';
import {
  COPY_DATABASE,
  readHeader,
  recordKeys,
  writeQueueRecord,
  writeRecord,
  type CopyHeader,
} from './copy-store';
import { sealRecord } from './copy-crypto';
import { type SignOutQuestion } from './SignOutOfflineDialog';
import { FakeStorage } from './test-fakes';
import {
  BLOCKED_RETRY_WAIT_MS,
  WIPE_REPORT_KEY,
  confirmAccountSwitch,
  copyOfAccount,
  hasWipeReport,
  readWipeReport,
  sendWipeReport,
  wipeDeviceCopy,
  type WipeEnv,
} from './wipe';

const NOW = Date.parse('2026-12-15T10:00:00.000Z');
const HOUR = 3_600_000;
const GRANT = '65f0c0ffee0000000000abcd';
const SECRET = 'c2VjcmV0LXNlY3JldC1zZWNyZXQtc2VjcmV0LXNlY3I';
const USER = 'user-1';

let storage: FakeStorage;
let client: QueryClient;
let posted: Array<{ kind: string }>;

/** Enrol this phone: a copy of `USER`'s, with one record in it. Answers the header and the KEK. */
const enrol = async (userId = USER): Promise<{ header: CopyHeader; kek: CryptoKey }> => {
  const salt: Bytes = crypto.getRandomValues(new Uint8Array(32));
  const kek = await kekFromPrf(crypto.getRandomValues(new Uint8Array(32)), salt);
  const header = await makeCopy({
    grant: {
      grantId: GRANT,
      checkSecret: SECRET,
      serverTime: new Date(NOW).toISOString(),
      expiresAt: new Date(NOW + 72 * HOUR).toISOString(),
    },
    userId,
    rpId: 'ecms.example.com',
    boundCredentialId: 'Ym91bmQ',
    prfSalt: salt,
    kek,
    idleMinutes: 30,
    deviceNow: NOW,
  });
  await writeRecord(
    recordKeys.me,
    await sealRecord(header.publicKeyJwk, { grantId: GRANT, recordKey: recordKeys.me }, 1, {
      id: userId,
    }),
  );
  return { header, kek };
};

/** Seal `count` forms into the send queue of the copy `header` heads: its `queueCount` follows. */
const queueForms = async (header: CopyHeader, count: number): Promise<void> => {
  for (let form = 0; form < count; form += 1) {
    const key = recordKeys.queue(crypto.randomUUID());
    await writeQueueRecord(
      key,
      await sealRecord(header.publicKeyJwk, { grantId: header.grantId, recordKey: key }, 1, {
        form,
      }),
    );
  }
};

/** The phone's attendance key's database, which the wipe must never touch. */
const makeAttendanceDatabase = (): Promise<void> =>
  new Promise((resolve, reject) => {
    const open = indexedDB.open('ecms-attendance', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('keys');
    open.onsuccess = () => {
      open.result.close();
      resolve();
    };
    open.onerror = () => reject(open.error);
  });

const databaseNames = async (): Promise<string[]> =>
  (await indexedDB.databases()).map((database) => database.name ?? '').sort();

/** The wipe's environment, with this spec's storage, cache and channel, and the real database. */
const env = (change: Partial<WipeEnv> = {}): Partial<WipeEnv> => ({
  client,
  storage: () => storage,
  broadcast: (message) => posted.push(message),
  wait: async () => undefined,
  ...change,
});

beforeEach(() => {
  vi.stubGlobal('indexedDB', new IDBFactory());
  storage = new FakeStorage();
  client = new QueryClient();
  posted = [];
});

afterEach(() => {
  dropCopyKey();
  vi.unstubAllGlobals();
});

describe('wipeDeviceCopy', () => {
  it('takes the database, the copy key and the cache, and nothing else', async () => {
    const { kek } = await enrol();
    await makeAttendanceDatabase();
    await unwrapKey(kek);
    expect(heldCopyKey()).not.toBeNull();
    client.setQueryData(['me', 'applications'], [{ id: 'hr' }]);
    for (const [key, value] of [
      ['ecms.theme', 'dark'],
      ['ecms.locale', 'ar'],
      ['ecms.digits', 'arab'],
      [`ecms.nav.recent.${USER}`, '[]'],
      [`ecms.offlineOffer.${USER}`, '1'],
      ['ecms.session.lastActivityAt', String(NOW)],
    ]) {
      storage.setItem(key ?? '', value ?? '');
    }
    const before = storage.snapshot();

    const outcome = await wipeDeviceCopy({}, env());

    expect(outcome).toEqual({ database: 'deleted', reported: false });
    expect(await databaseNames()).toEqual(['ecms-attendance']);
    expect(await readHeader()).toBeNull();
    expect(heldCopyKey()).toBeNull();
    expect(client.getQueryCache().getAll()).toEqual([]);
    // The theme, the language, the digits and the account's keys are the sign-out's, not the
    // wipe's.
    expect(storage.snapshot()).toEqual(before);
    // Every other tab is told.
    expect(posted).toContainEqual({ kind: 'wipe' });
  });

  it('a wipe decided on the phone leaves the report {grantId, checkSecret}, and nothing personal', async () => {
    await enrol();
    const check = vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    });

    const outcome = await wipeDeviceCopy({ report: true }, env({ check }));

    expect(outcome).toEqual({ database: 'deleted', reported: true });
    expect(JSON.parse(storage.getItem(WIPE_REPORT_KEY) ?? 'null')).toEqual({
      grantId: GRANT,
      checkSecret: SECRET,
    });
    // Not asked to send it now (not online): it waits for the next trigger.
    expect(check).not.toHaveBeenCalled();
  });

  it('a wipe the server answered leaves no report: the grant is already revoked', async () => {
    await enrol();
    await wipeDeviceCopy({}, env());
    expect(storage.getItem(WIPE_REPORT_KEY)).toBeNull();
  });

  it('sends the report at once when asked, never awaited by the wipe, and clears it once answered', async () => {
    await enrol();
    let answer: (value: never) => void = () => undefined;
    const check = vi.fn(
      () =>
        new Promise<never>((resolve) => {
          answer = resolve;
        }),
    );

    const outcome = await wipeDeviceCopy({ report: true, sendReport: true }, env({ check }));

    // The wipe is done while the check is still out.
    expect(outcome.database).toBe('deleted');
    expect(check).toHaveBeenCalledWith({ grantId: GRANT, checkSecret: SECRET, wiped: true });
    expect(hasWipeReport({ storage: () => storage })).toBe(true);
    answer({
      action: 'wipe',
      reason: 'closed',
      serverTime: new Date(NOW).toISOString(),
      expiresAt: null,
      expired: false,
      permissionsChanged: false,
    } as never);
    await vi.waitFor(() => expect(storage.getItem(WIPE_REPORT_KEY)).toBeNull());
  });

  it('a phone with no copy is left with no database, and no report', async () => {
    const outcome = await wipeDeviceCopy({ report: true, sendReport: true }, env());
    expect(outcome).toEqual({ database: 'deleted', reported: false });
    expect(await databaseNames()).toEqual([]);
    expect(storage.getItem(WIPE_REPORT_KEY)).toBeNull();
  });

  it('a delete another connection blocks still leaves nothing readable', async () => {
    await enrol();
    // A connection that does not close on `versionchange`, as a tab of no build of this app holds.
    const blocker = await new Promise<IDBDatabase>((resolve, reject) => {
      const open = indexedDB.open(COPY_DATABASE, 1);
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
    });
    const waits: number[] = [];

    const outcome = await wipeDeviceCopy(
      { report: true },
      env({ wait: async (ms) => void waits.push(ms) }),
    );

    expect(outcome).toEqual({ database: 'blocked', reported: true });
    // The other tabs were told, and told again before the delete was asked for again.
    expect(waits).toEqual([BLOCKED_RETRY_WAIT_MS]);
    expect(posted).toEqual([{ kind: 'wipe' }, { kind: 'wipe' }]);
    // Through the connection that blocks it, the copy is empty.
    const rows = await new Promise<{ header: number; records: number }>((resolve, reject) => {
      const tx = blocker.transaction(['header', 'records'], 'readonly');
      const header = tx.objectStore('header').count();
      const records = tx.objectStore('records').count();
      tx.oncomplete = () => resolve({ header: header.result, records: records.result });
      tx.onerror = () => reject(tx.error);
    });
    expect(rows).toEqual({ header: 0, records: 0 });
    expect(heldCopyKey()).toBeNull();
    // The report was read before the header went.
    expect(readWipeReport({ storage: () => storage })).toEqual({
      grantId: GRANT,
      checkSecret: SECRET,
    });
    // Once that connection closes, the delete the browser kept pending finishes.
    blocker.close();
    expect(await readHeader()).toBeNull();
    await vi.waitFor(async () => expect(await databaseNames()).toEqual([]));
  });

  it('two wipes at once are one', async () => {
    await enrol();
    const deleteDatabase = vi.fn(async () => 'deleted' as const);
    const [first, second] = await Promise.all([
      wipeDeviceCopy({}, env({ deleteDatabase })),
      wipeDeviceCopy({}, env({ deleteDatabase })),
    ]);
    expect(first).toBe(second);
    expect(deleteDatabase).toHaveBeenCalledTimes(1);
  });
});

describe('the wipe report', () => {
  const report = (grantId = GRANT): void =>
    storage.setItem(WIPE_REPORT_KEY, JSON.stringify({ grantId, checkSecret: SECRET }));

  it('is only a check with wiped: true, cleared once answered', async () => {
    report();
    const check = vi.fn(async () => ({}) as never);
    expect(await sendWipeReport(env({ check }))).toBe('sent');
    expect(check).toHaveBeenCalledWith({ grantId: GRANT, checkSecret: SECRET, wiped: true });
    expect(storage.getItem(WIPE_REPORT_KEY)).toBeNull();
  });

  it('stays when no answer came, for the next trigger', async () => {
    report();
    const failing = async (): Promise<never> => {
      throw new TypeError('Failed to fetch');
    };
    expect(await sendWipeReport(env({ check: failing }))).toBe('kept');
    expect(readWipeReport({ storage: () => storage })).toEqual({
      grantId: GRANT,
      checkSecret: SECRET,
    });
  });

  it('a report replaced by another grant’s while it was out is not cleared', async () => {
    report();
    const check = vi.fn(async () => {
      report('65f0c0ffee0000000000ffff');
      return {} as never;
    });
    expect(await sendWipeReport(env({ check }))).toBe('sent');
    expect(readWipeReport({ storage: () => storage })?.grantId).toBe('65f0c0ffee0000000000ffff');
  });

  it('one that cannot be read is dropped: it never could be sent', async () => {
    storage.setItem(WIPE_REPORT_KEY, '{"grantId":"x","name":"Sara"}');
    const check = vi.fn();
    expect(await sendWipeReport(env({ check }))).toBe('none');
    expect(check).not.toHaveBeenCalled();
    expect(storage.getItem(WIPE_REPORT_KEY)).toBeNull();
  });
});

describe('a header slower than the wipe', () => {
  it('still leaves the report when it answers, so the grant is revoked at the next contact', async () => {
    const { header } = await enrol();
    let answerHeader: (value: CopyHeader | null) => void = () => undefined;
    const slow = new Promise<CopyHeader | null>((resolve) => {
      answerHeader = resolve;
    });
    vi.useFakeTimers();
    try {
      const wiping = wipeDeviceCopy(
        { report: true },
        env({
          readHeader: () => slow,
          clearCopy: async () => undefined,
          deleteDatabase: async () => 'deleted',
        }),
      );
      await vi.advanceTimersByTimeAsync(3_000);
      // The wipe went on without it: nothing could be reported yet.
      expect(await wiping).toEqual({ database: 'deleted', reported: false });
      expect(readWipeReport({ storage: () => storage })).toBeNull();

      answerHeader(header);
      await vi.advanceTimersByTimeAsync(0);
      expect(readWipeReport({ storage: () => storage })).toEqual({
        grantId: GRANT,
        checkSecret: SECRET,
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it('never replaces another report already waiting', async () => {
    const { header } = await enrol();
    let answerHeader: (value: CopyHeader | null) => void = () => undefined;
    const slow = new Promise<CopyHeader | null>((resolve) => {
      answerHeader = resolve;
    });
    vi.useFakeTimers();
    try {
      const wiping = wipeDeviceCopy(
        { report: true },
        env({
          readHeader: () => slow,
          clearCopy: async () => undefined,
          deleteDatabase: async () => 'deleted',
        }),
      );
      await vi.advanceTimersByTimeAsync(3_000);
      await wiping;
      const waiting = { grantId: 'another-grant', checkSecret: 'another-secret' };
      storage.setItem(WIPE_REPORT_KEY, JSON.stringify(waiting));
      answerHeader(header);
      await vi.advanceTimersByTimeAsync(0);
      expect(readWipeReport({ storage: () => storage })).toEqual(waiting);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('whose copy', () => {
  it('answers the header only for the account that holds it', async () => {
    await enrol();
    expect(await copyOfAccount(USER)).toMatchObject({ grantId: GRANT });
    expect(await copyOfAccount('user-2')).toBeNull();
    expect(await copyOfAccount(null)).toBeNull();
  });

  it('a header that cannot be read, or not in time, is `unreadable`, never no copy', async () => {
    const lost = async (): Promise<CopyHeader | null> => {
      throw new Error('Connection to Indexed Database server lost');
    };
    expect(await copyOfAccount(USER, { readHeader: lost })).toBe('unreadable');
    vi.useFakeTimers();
    try {
      const slow = copyOfAccount(USER, {
        readHeader: () => new Promise<CopyHeader | null>(() => undefined),
      });
      await vi.advanceTimersByTimeAsync(3_000);
      expect(await slow).toBe('unreadable');
    } finally {
      vi.useRealTimers();
    }
  });

  it('a browser with no IndexedDB at all holds no copy', async () => {
    vi.stubGlobal('indexedDB', undefined);
    expect(await copyOfAccount(USER)).toBeNull();
  });
});

// ── The deliberate sign-out and the account switch, through the app's own modules ──

/** The api, as far as the sign-out and the report reach it. */
const serve = () => {
  const log: string[] = [];
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = String(input).replace(/^.*\/api\/v1/, '');
    const body = typeof init?.body === 'string' ? (JSON.parse(init.body) as object) : {};
    log.push(`${path} ${JSON.stringify(body)}`);
    if (path === '/auth/logout') return new Response(null, { status: 204 });
    return new Response(
      JSON.stringify({
        success: true,
        data: {
          action: 'wipe',
          reason: 'closed',
          serverTime: new Date(NOW).toISOString(),
          expiresAt: null,
          expired: false,
          permissionsChanged: false,
        },
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );
  });
  return log;
};

describe('the deliberate sign-out (useSignOut)', () => {
  beforeEach(() => {
    vi.stubGlobal('window', { localStorage: storage });
    // No channel to the other tabs in this suite.
    vi.stubGlobal('BroadcastChannel', undefined);
    setAccessToken('token-1');
  });

  it('online: the logout, then the wipe, with its report sent at once', async () => {
    await enrol();
    const log = serve();
    const confirm = vi.fn(async () => true);

    expect(await endSessionAndCopy(USER, confirm, () => true)).toBe('loggedOut');

    expect(confirm).not.toHaveBeenCalled();
    expect(await readHeader()).toBeNull();
    await vi.waitFor(() =>
      expect(log).toEqual([
        '/auth/logout {}',
        `/auth/offline/check ${JSON.stringify({ grantId: GRANT, checkSecret: SECRET, wiped: true })}`,
      ]),
    );
    await vi.waitFor(() => expect(storage.getItem(WIPE_REPORT_KEY)).toBeNull());
    expect(storage.getItem('ecms.pendingSignOut')).toBeNull();
  });

  it('not online: asked first; confirmed, the wipe and its report beside the pending sign-out', async () => {
    await enrol();
    const log = serve();
    const confirm = vi.fn(async () => true);

    expect(await endSessionAndCopy(USER, confirm, () => false)).toBe('pending');

    expect(confirm).toHaveBeenCalledTimes(1);
    expect(await readHeader()).toBeNull();
    expect(storage.getItem('ecms.pendingSignOut')).not.toBeNull();
    expect(readWipeReport({ storage: () => storage })).toEqual({
      grantId: GRANT,
      checkSecret: SECRET,
    });
    // Nothing was sent: the next contact sends both.
    expect(log).toEqual([]);
  });

  it('not online, cancelled: nothing at all is done', async () => {
    const { header } = await enrol();
    const log = serve();

    expect(
      await endSessionAndCopy(
        USER,
        async () => false,
        () => false,
      ),
    ).toBeNull();

    expect(await readHeader()).toEqual(header);
    expect(storage.snapshot()).toEqual({});
    expect(log).toEqual([]);
  });

  it('another account’s copy is not this sign-out’s: no question, no wipe', async () => {
    const { header } = await enrol('user-2');
    const log = serve();
    const confirm = vi.fn(async () => true);

    expect(await endSessionAndCopy(USER, confirm, () => false)).toBe('pending');

    expect(confirm).not.toHaveBeenCalled();
    expect(await readHeader()).toEqual(header);
    expect(storage.getItem(WIPE_REPORT_KEY)).toBeNull();
    expect(log).toEqual([]);
  });
});

describe('the deliberate sign-out online, with forms not yet sent (the owner, 2026-12-06)', () => {
  beforeEach(() => {
    vi.stubGlobal('window', { localStorage: storage });
    vi.stubGlobal('BroadcastChannel', undefined);
    setAccessToken('token-1');
  });

  it('asks first, with the count its header holds, before anything is sent; confirmed, the logout, then the wipe', async () => {
    const { header } = await enrol();
    await queueForms(header, 2);
    const log = serve();
    const asked: Array<{ question: SignOutQuestion; sent: string[] }> = [];
    const confirm = vi.fn(async (question: SignOutQuestion) => {
      asked.push({ question, sent: [...log] });
      return true;
    });

    expect(await endSessionAndCopy(USER, confirm, () => true)).toBe('loggedOut');

    expect(asked).toEqual([{ question: { variant: 'unsent', unsent: 2 }, sent: [] }]);
    expect(await readHeader()).toBeNull();
    await vi.waitFor(() =>
      expect(log).toEqual([
        '/auth/logout {}',
        `/auth/offline/check ${JSON.stringify({ grantId: GRANT, checkSecret: SECRET, wiped: true })}`,
      ]),
    );
    await vi.waitFor(() => expect(storage.getItem(WIPE_REPORT_KEY)).toBeNull());
    expect(storage.getItem('ecms.pendingSignOut')).toBeNull();
  });

  it('cancelled: nothing at all is done (no logout, no wipe, nothing forgotten or announced)', async () => {
    const { header } = await enrol();
    await queueForms(header, 1);
    const held = await readHeader();
    expect(held?.queueCount).toBe(1);
    const log = serve();
    storage.setItem(`ecms.nav.recent.${USER}`, '[]');
    storage.setItem(`ecms.offlineOffer.${USER}`, '1');
    storage.setItem('ecms.session.lastActivityAt', String(NOW));
    const before = storage.snapshot();
    const setItem = vi.spyOn(storage, 'setItem');
    const removeItem = vi.spyOn(storage, 'removeItem');

    expect(
      await endSessionAndCopy(
        USER,
        async () => false,
        () => true,
      ),
    ).toBeNull();

    expect(log).toEqual([]);
    expect(await readHeader()).toEqual(held);
    expect(storage.snapshot()).toEqual(before);
    // Neither the pending sign-out's mark nor the word to the other tabs, written or removed.
    expect(setItem).not.toHaveBeenCalled();
    expect(removeItem).not.toHaveBeenCalled();
    expect(getAccessToken()).toBe('token-1');
  });

  it('the order: read, asked, the logout, read again, then the wipe', async () => {
    const { header } = await enrol();
    const log = serve();
    const order: string[] = [];
    const copyOf = vi.fn(async () => {
      order.push(`read after ${log.join(',')}`);
      return { ...header, queueCount: 3 };
    });
    const confirm = vi.fn(async (question: SignOutQuestion) => {
      order.push(`asked ${JSON.stringify(question)} after ${log.join(',')}`);
      return true;
    });
    const wipe = vi.fn(async () => {
      order.push(`wipe after ${log.join(',')}`);
    });

    expect(await endSessionAndCopy(USER, confirm, () => true, true, { copyOf, wipe })).toBe(
      'loggedOut',
    );

    expect(order).toEqual([
      'read after ',
      'asked {"variant":"unsent","unsent":3} after ',
      'read after /auth/logout {}',
      'wipe after /auth/logout {}',
    ]);
    expect(wipe).toHaveBeenCalledWith({ report: true, sendReport: true });
  });

  it('confirmed once the network went meanwhile: no logout is tried; it is left pending, the report beside it', async () => {
    const { header } = await enrol();
    await queueForms(header, 1);
    const log = serve();
    let online = true;
    const confirm = vi.fn(async () => {
      online = false;
      return true;
    });

    expect(await endSessionAndCopy(USER, confirm, () => online)).toBe('pending');

    expect(confirm).toHaveBeenCalledTimes(1);
    expect(log).toEqual([]);
    expect(await readHeader()).toBeNull();
    expect(storage.getItem('ecms.pendingSignOut')).not.toBeNull();
    expect(readWipeReport({ storage: () => storage })).toEqual({
      grantId: GRANT,
      checkSecret: SECRET,
    });
  });

  it('with none waiting, the network gone during the read: no logout is tried; it is left pending, the report beside it', async () => {
    // The read can take up to 3 s, on a network that only says it is there: connectivity is asked
    // again after it, never taken from before it.
    await enrol();
    const log = serve();
    let online = true;
    const copyOf = vi.fn(async (id: string | null) => {
      const copy = await copyOfAccount(id);
      online = false;
      return copy;
    });
    const confirm = vi.fn(async () => true);

    expect(await endSessionAndCopy(USER, confirm, () => online, true, { copyOf })).toBe('pending');

    expect(confirm).not.toHaveBeenCalled();
    expect(log).toEqual([]);
    expect(await readHeader()).toBeNull();
    expect(storage.getItem('ecms.pendingSignOut')).not.toBeNull();
    expect(readWipeReport({ storage: () => storage })).toEqual({
      grantId: GRANT,
      checkSecret: SECRET,
    });
  });

  it('with none waiting nothing is asked: the logout follows the read, then the wipe', async () => {
    await enrol();
    expect((await readHeader())?.queueCount).toBe(0);
    const log = serve();
    const confirm = vi.fn(async () => false);

    expect(await endSessionAndCopy(USER, confirm, () => true)).toBe('loggedOut');

    expect(confirm).not.toHaveBeenCalled();
    expect(await readHeader()).toBeNull();
    await vi.waitFor(() => expect(log[0]).toBe('/auth/logout {}'));
  });

  it('another account’s copy, its forms included, is not this sign-out’s: no question, no wipe', async () => {
    const { header } = await enrol('user-2');
    await queueForms(header, 2);
    const held = await readHeader();
    expect(held?.queueCount).toBe(2);
    const log = serve();
    const confirm = vi.fn(async () => false);

    expect(await endSessionAndCopy(USER, confirm, () => true)).toBe('loggedOut');

    expect(confirm).not.toHaveBeenCalled();
    expect(log).toEqual(['/auth/logout {}']);
    expect(await readHeader()).toEqual(held);
    expect(storage.getItem(WIPE_REPORT_KEY)).toBeNull();
  });

  it('an account that can hold no copy: nothing is read before the logout, and nothing is asked', async () => {
    const { header } = await enrol();
    const log = serve();
    const order: string[] = [];
    const copyOf = vi.fn(async () => {
      order.push(`read after ${log.join(',')}`);
      return { ...header, queueCount: 2 };
    });
    const confirm = vi.fn(async () => false);
    const wipe = vi.fn(async () => undefined);

    expect(await endSessionAndCopy(USER, confirm, () => true, false, { copyOf, wipe })).toBe(
      'loggedOut',
    );

    expect(order).toEqual(['read after /auth/logout {}']);
    expect(confirm).not.toHaveBeenCalled();
    // After the logout, as every online sign-out: its own copy found there goes.
    expect(wipe).toHaveBeenCalledWith({ report: true, sendReport: true });
  });

  it('not online, with forms waiting: the offline question, as before, never the online one', async () => {
    const { header } = await enrol();
    await queueForms(header, 2);
    const log = serve();
    const confirm = vi.fn(async (_question: SignOutQuestion) => true);

    expect(await endSessionAndCopy(USER, confirm, () => false)).toBe('pending');

    expect(confirm).toHaveBeenCalledTimes(1);
    expect(confirm).toHaveBeenCalledWith({ variant: 'offline' });
    expect(log).toEqual([]);
    expect(await readHeader()).toBeNull();
    expect(storage.getItem('ecms.pendingSignOut')).not.toBeNull();
  });
});

describe('the deliberate sign-out fails closed', () => {
  beforeEach(() => {
    vi.stubGlobal('window', { localStorage: storage });
    vi.stubGlobal('BroadcastChannel', undefined);
    setAccessToken('token-1');
  });

  const unreadable = async (): Promise<'unreadable'> => 'unreadable';

  it('not online: a header that cannot be read is asked about and wiped, beside the pending sign-out', async () => {
    const log = serve();
    const wipe = vi.fn(async () => undefined);
    const confirm = vi.fn(async () => true);

    expect(
      await endSessionAndCopy(USER, confirm, () => false, true, { copyOf: unreadable, wipe }),
    ).toBe('pending');

    expect(confirm).toHaveBeenCalledTimes(1);
    expect(wipe).toHaveBeenCalledWith({ report: true, sendReport: false });
    expect(storage.getItem('ecms.pendingSignOut')).not.toBeNull();
    expect(log).toEqual([]);
  });

  it('not online, cancelled: nothing at all is done', async () => {
    const wipe = vi.fn(async () => undefined);
    expect(
      await endSessionAndCopy(
        USER,
        async () => false,
        () => false,
        true,
        { copyOf: unreadable, wipe },
      ),
    ).toBeNull();
    expect(wipe).not.toHaveBeenCalled();
    expect(storage.snapshot()).toEqual({});
  });

  it('online: a header that cannot be read asks nothing (its count is unknown); the logout, then it is read again and wiped', async () => {
    // Read before the logout since the owner's decision of 2026-12-06 (forms waiting are asked
    // about first), for an account that can hold a copy; unreadable, nothing is asked.
    const log = serve();
    const order: string[] = [];
    const copyOf = vi.fn(async () => {
      order.push(`read after ${log.join(',')}`);
      return 'unreadable' as const;
    });
    const wipe = vi.fn(async () => {
      order.push('wipe');
    });
    const confirm = vi.fn();

    expect(await endSessionAndCopy(USER, confirm, () => true, true, { copyOf, wipe })).toBe(
      'loggedOut',
    );

    expect(confirm).not.toHaveBeenCalled();
    expect(order).toEqual(['read after ', 'read after /auth/logout {}', 'wipe']);
    expect(wipe).toHaveBeenCalledWith({ report: true, sendReport: true });
  });

  it('an account that can hold no copy: not online, nothing is read and the mark is left at the tap', async () => {
    const { header } = await enrol();
    const copyOf = vi.fn(unreadable);
    const wipe = vi.fn(async () => undefined);
    const confirm = vi.fn(async () => true);

    const signingOut = endSessionAndCopy(USER, confirm, () => false, false, { copyOf, wipe });
    // Left in the tap's own turn, before anything is awaited: S1 item 4, as it always was.
    expect(storage.getItem('ecms.pendingSignOut')).not.toBeNull();
    expect(await signingOut).toBe('pending');

    expect(copyOf).not.toHaveBeenCalled();
    expect(confirm).not.toHaveBeenCalled();
    expect(wipe).not.toHaveBeenCalled();
    expect(await readHeader()).toEqual(header);
  });

  it('an account that can hold no copy: online, a header that cannot be read is no copy of its own', async () => {
    serve();
    const wipe = vi.fn(async () => undefined);
    expect(
      await endSessionAndCopy(USER, vi.fn(), () => true, false, { copyOf: unreadable, wipe }),
    ).toBe('loggedOut');
    expect(wipe).not.toHaveBeenCalled();
  });
});

describe('the account switch', () => {
  it('cancelled: the new session is logged out, and the copy stays', async () => {
    vi.stubGlobal('window', { localStorage: storage });
    vi.stubGlobal('BroadcastChannel', undefined);
    vi.stubGlobal('navigator', { onLine: true });
    const { header } = await enrol();
    const log = serve();
    setAccessToken('token-2');

    expect(await cancelAccountSwitch('user-2')).toBe('loggedOut');

    expect(log).toEqual(['/auth/logout {}']);
    expect(await readHeader()).toEqual(header);
    expect(storage.getItem(WIPE_REPORT_KEY)).toBeNull();
  });

  it('confirmed: the copy goes, and its report is sent at once', async () => {
    await enrol();
    const check = vi.fn(async () => ({}) as never);
    const outcome = await confirmAccountSwitch(env({ check }));
    expect(outcome).toEqual({ database: 'deleted', reported: true });
    expect(await readHeader()).toBeNull();
    expect(check).toHaveBeenCalledWith({ grantId: GRANT, checkSecret: SECRET, wiped: true });
    await vi.waitFor(() => expect(storage.getItem(WIPE_REPORT_KEY)).toBeNull());
  });
});
