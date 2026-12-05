// The send queue's items and drafts (offline-mode design §3.5, §3.7, §6 `send-queue/queue.spec.ts`),
// on a real copy (`fake-indexeddb`):
//   · add, list and remove; each item sealed in the copy as its own `queue:<uuid>` record, whose id
//     is the `clientRequestId`, and nothing of it in plain text;
//   · `header.queueCount` kept by every add and remove, in the copy's own transaction;
//   · what a page can read: the plain text of what it added, without an unlock; anything else only
//     with the copy key in memory, and only while it is held (a reload, then the unlock);
//   · nothing added without a copy, or to another account's; and the expiry keeps the queue;
//   · `useQueuedItems` shows the signed-in account's own items only;
//   · a draft saved through `onBeforeLock` at a lock, restored once with `takeDraft`, and never
//     taken without the key; one its form declines (`accept`: another day's) stays as stored.
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { type MeDto } from '@ecms/contracts';
import { configureStore } from '@reduxjs/toolkit';
import { QueryClient } from '@tanstack/react-query';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { authSlice, copyLocked, copyUnlocked, signedIn } from '../../../store/authSlice';
import { expireCopy } from '../copy';
import { kekFromPrf, makeCopyKey, type Bytes, type CopyKey } from '../copy-crypto';
import {
  CopyStoreError,
  createCopy,
  deleteQueueRecords,
  deleteRecords,
  listRecordKeys,
  readHeader,
  readRecord,
  recordKeys,
  writeQueueRecord,
  writeRecord,
  type CopyHeader,
} from '../copy-store';
import { lockCopy, onBeforeLock } from '../offline-lock';
import {
  QUEUE_ITEM_SHAPE,
  SendQueueError,
  createQueue,
  isClientRequestId,
  newClientRequestId,
  useQueuedItems,
  type Queue,
  type QueueEnv,
} from './queue';

const NOW = Date.parse('2026-12-15T10:00:00.000Z');
const MINUTE = 60_000;
const GRANT = '65f0c0ffee0000000000abcd';
const SECRET = 'c2VjcmV0LXNlY3JldC1zZWNyZXQtc2VjcmV0LXNlY3I';
const KIND = 'attendanceRegularization';
const ID_A = '0b6f9e2a-3c4d-4e5f-8a9b-0c1d2e3f4a5b';
const ID_B = '1c7a0f3b-4d5e-4f60-9b0c-1d2e3f4a5b6c';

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

const FILING = {
  workDate: '2026-12-14T00:00:00.000Z',
  proposedInAt: '2026-12-14T07:00:00.000Z',
  proposedOutAt: '2026-12-14T15:00:00.000Z',
  reason: 'MARKER-REASON forgot the reader',
};

let copyKey: CopyKey;
let held: CopyKey | null;
let clock: number;
let ids: string[];
let announced: number;

const makeTestCopy = async (change: Partial<CopyHeader> = {}): Promise<CopyHeader> => {
  const kek = await kekFromPrf(
    crypto.getRandomValues(new Uint8Array(32)),
    crypto.getRandomValues(new Uint8Array(32)) as Bytes,
  );
  const made = await makeCopyKey(kek);
  copyKey = made.copyKey;
  const header: CopyHeader = {
    v: 1,
    grantId: GRANT,
    checkSecret: SECRET,
    userId: ME.id,
    rpId: 'ecms.example.com',
    chunksBuild: null,
    unlockMethod: 'passkey',
    boundCredentialId: 'Y3JlZGVudGlhbC1pZA',
    prfSalt: crypto.getRandomValues(new Uint8Array(32)) as Bytes,
    ...made.wrapped,
    lastContactServerAt: NOW,
    lastContactDeviceAt: NOW,
    expiresAt: NOW + 72 * 60 * MINUTE,
    highWaterDeviceAt: NOW,
    expired: false,
    idleMinutes: 30,
    failedPinAttempts: 0,
    pinRetryNotBefore: null,
    queueCount: 0,
    ...change,
  };
  await createCopy(header);
  return header;
};

/** One page's queue: a new one is a reload (nothing it added is in memory). */
const pageQueue = (change: Partial<QueueEnv> = {}): Queue =>
  createQueue({
    readHeader,
    listKeys: () => listRecordKeys('queue:'),
    readRecord,
    writeItem: writeQueueRecord,
    deleteItems: deleteQueueRecords,
    writeRecord,
    deleteRecords,
    heldKey: () => held,
    now: () => clock,
    newId: () => ids.shift() ?? newClientRequestId(),
    announce: () => {
      announced += 1;
    },
    ...change,
  });

/** Every raw value of the copy's database, as stored. */
const rawRecords = async (): Promise<unknown[]> => {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('ecms-offline');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  try {
    return await new Promise<unknown[]>((resolve, reject) => {
      const read = db.transaction('records').objectStore('records').getAll();
      read.onsuccess = () => resolve(read.result);
      read.onerror = () => reject(read.error);
    });
  } finally {
    db.close();
  }
};

beforeEach(() => {
  vi.stubGlobal('indexedDB', new IDBFactory());
  held = null;
  clock = NOW;
  ids = [ID_A, ID_B];
  announced = 0;
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('add, list and remove', () => {
  it('adds a form as one sealed queue:<uuid> record whose id is its clientRequestId', async () => {
    await makeTestCopy();
    const queue = pageQueue();
    const item = await queue.add({ kind: KIND, userId: ME.id, body: FILING });

    expect(item).toEqual({
      id: ID_A,
      kind: KIND,
      userId: ME.id,
      createdAtDevice: NOW,
      body: FILING,
      state: 'waiting',
      attempts: 0,
      lastError: null,
    });
    expect(isClientRequestId(item.id)).toBe(true);
    expect(await listRecordKeys('queue:')).toEqual([recordKeys.queue(ID_A)]);
    const stored = await readRecord(recordKeys.queue(ID_A));
    expect(stored?.shape).toBe(QUEUE_ITEM_SHAPE);
    // Sealed: nothing of the form is in the copy in plain text.
    const raw = JSON.stringify(await rawRecords(), (_key, value: unknown) =>
      value instanceof Uint8Array ? new TextDecoder().decode(value) : value,
    );
    expect(raw).not.toContain('MARKER-REASON');
    expect(announced).toBe(1);
  });

  it('keeps the body’s JSON form: dates go in as the strings they are sent as', async () => {
    await makeTestCopy();
    const queue = pageQueue();
    const item = await queue.add({
      kind: KIND,
      userId: ME.id,
      body: { ...FILING, workDate: new Date(FILING.workDate) },
    });
    expect(item.body).toEqual(FILING);
  });

  it('lists oldest first, by the phone’s clock, and removes an item', async () => {
    await makeTestCopy();
    const queue = pageQueue();
    clock = NOW + 5 * MINUTE;
    await queue.add({ kind: KIND, userId: ME.id, body: FILING });
    clock = NOW;
    await queue.add({ kind: KIND, userId: ME.id, body: { ...FILING, reason: 'second' } });

    expect((await queue.list()).map((item) => item.id)).toEqual([ID_B, ID_A]);
    await queue.remove(ID_B);
    expect((await queue.list()).map((item) => item.id)).toEqual([ID_A]);
    expect(await readRecord(recordKeys.queue(ID_B))).toBeNull();
  });

  it('keeps header.queueCount with every add and remove', async () => {
    await makeTestCopy();
    const queue = pageQueue();
    await queue.add({ kind: KIND, userId: ME.id, body: FILING });
    expect((await readHeader())?.queueCount).toBe(1);
    await queue.add({ kind: KIND, userId: ME.id, body: FILING });
    expect((await readHeader())?.queueCount).toBe(2);
    // The same id again is the same form: one record, the count unmoved.
    await queue.add({ kind: KIND, userId: ME.id, body: FILING, id: ID_A });
    expect((await readHeader())?.queueCount).toBe(2);
    await queue.remove(ID_A);
    expect((await readHeader())?.queueCount).toBe(1);
    expect(queue.snapshot()).toMatchObject({ userId: ME.id, count: 1 });
  });

  it('stores a new state, and writes nothing for an item no longer in the copy', async () => {
    await makeTestCopy();
    const queue = pageQueue();
    const item = await queue.add({ kind: KIND, userId: ME.id, body: FILING });
    const refused = {
      ...item,
      state: 'refused' as const,
      attempts: 1,
      lastError: { code: 'BUSINESS_RULE', message: 'already pending', status: 422 },
    };
    expect(await queue.update(refused)).toBe(true);
    expect(await queue.read(ID_A)).toEqual(refused);

    // Sent from another tab meanwhile: the update brings nothing back.
    await pageQueue().remove(ID_A);
    expect(await queue.update({ ...refused, attempts: 2 })).toBe(false);
    expect(await listRecordKeys('queue:')).toEqual([]);
    expect((await readHeader())?.queueCount).toBe(0);
    expect(await queue.read(ID_A)).toBeNull();
  });
});

describe('what a page can read', () => {
  it('sends what it added in this session without an unlock: its plain text stays in memory', async () => {
    await makeTestCopy();
    const queue = pageQueue();
    await queue.add({ kind: KIND, userId: ME.id, body: FILING });
    expect(held).toBeNull();
    expect((await queue.list()).map((item) => item.id)).toEqual([ID_A]);
    expect(queue.snapshot().sealed).toBe(0);
  });

  it('after a reload, reads an item only with the copy key, and only while it is held', async () => {
    await makeTestCopy();
    await pageQueue().add({ kind: KIND, userId: ME.id, body: FILING });

    const reloaded = pageQueue();
    expect(await reloaded.list()).toEqual([]);
    expect(reloaded.snapshot()).toEqual({ userId: ME.id, count: 1, items: [], sealed: 1 });
    expect(await reloaded.read(ID_A)).toBeNull();

    held = copyKey;
    expect((await reloaded.list()).map((item) => item.body)).toEqual([FILING]);
    expect(reloaded.snapshot().sealed).toBe(0);

    // Locked again: what the key opened is no longer readable.
    held = null;
    expect(await reloaded.list()).toEqual([]);
    expect(reloaded.snapshot().sealed).toBe(1);
  });

  it('forgets everything at a wipe, and reads nothing once the copy is gone', async () => {
    await makeTestCopy();
    const queue = pageQueue();
    await queue.add({ kind: KIND, userId: ME.id, body: FILING });
    queue.forget();
    expect(queue.snapshot()).toEqual({ userId: null, count: 0, items: [], sealed: 0 });
    expect(await queue.list()).toEqual([]);
    expect(queue.snapshot().sealed).toBe(1);
  });
});

describe('where a form may be added', () => {
  it('nowhere without a copy, and never to another account’s', async () => {
    const queue = pageQueue();
    await expect(queue.add({ kind: KIND, userId: ME.id, body: FILING })).rejects.toBeInstanceOf(
      CopyStoreError,
    );
    await makeTestCopy();
    await expect(queue.add({ kind: KIND, userId: OTHER.id, body: FILING })).rejects.toBeInstanceOf(
      SendQueueError,
    );
    expect(await listRecordKeys('queue:')).toEqual([]);
  });

  it('keeps the queue at expiry: the reads go, the forms stay to be sent after a sign-in', async () => {
    await makeTestCopy();
    await pageQueue().add({ kind: KIND, userId: ME.id, body: FILING });
    expect(await expireCopy()).toBe(true);
    expect(await listRecordKeys('queue:')).toEqual([recordKeys.queue(ID_A)]);
    expect(await readHeader()).toMatchObject({ expired: true, queueCount: 1 });
  });
});

describe('useQueuedItems', () => {
  const Items = ({ queue }: { queue: Queue }): JSX.Element =>
    createElement(
      'ul',
      null,
      useQueuedItems(KIND, queue).map((item) => createElement('li', { key: item.id }, item.id)),
    );

  const render = (queue: Queue, me: MeDto): string => {
    const store = configureStore({ reducer: { auth: authSlice.reducer } });
    store.dispatch(signedIn(me));
    return renderToStaticMarkup(
      createElement(Provider, { store, children: createElement(Items, { queue }) }),
    );
  };

  it('shows the signed-in account’s own queued forms, and another account none', async () => {
    await makeTestCopy();
    const queue = pageQueue();
    await queue.add({ kind: KIND, userId: ME.id, body: FILING });
    expect(render(queue, ME)).toContain(ID_A);
    expect(render(queue, OTHER)).not.toContain(ID_A);
  });
});

describe('a draft', () => {
  it('is saved through onBeforeLock at a lock, and restored once with takeDraft', async () => {
    await makeTestCopy();
    const queue = pageQueue();
    const store = configureStore({ reducer: { auth: authSlice.reducer } });
    store.dispatch(copyLocked());
    store.dispatch(copyUnlocked(ME));
    expect(store.getState().auth.status).toBe('offline');
    const values = { inAt: '2026-12-14T09:00', outAt: '2026-12-14T17:00', reason: 'half typed' };
    const unregister = onBeforeLock(() => queue.saveDraft(KIND, values).then(() => undefined));
    try {
      expect(
        await lockCopy('lockNow', { store, client: new QueryClient(), broadcast: () => undefined }),
      ).toBe(true);
    } finally {
      unregister();
    }
    expect(store.getState().auth.status).toBe('locked');
    expect(await readRecord(recordKeys.draft(KIND))).not.toBeNull();

    // Without the key nothing is taken, and the draft stays for the unlock.
    expect(await queue.takeDraft(KIND, ME.id)).toBeNull();
    expect(await readRecord(recordKeys.draft(KIND))).not.toBeNull();

    held = copyKey;
    expect(await queue.takeDraft(KIND, OTHER.id)).toBeNull();
    expect(await queue.takeDraft(KIND, ME.id)).toEqual(values);
    // Taken once: the draft is gone, never sent.
    expect(await readRecord(recordKeys.draft(KIND))).toBeNull();
    expect(await queue.takeDraft(KIND, ME.id)).toBeNull();
    expect(await listRecordKeys('queue:')).toEqual([]);
  });

  it('is taken only by the form it belongs to: one the form declines stays as stored', async () => {
    await makeTestCopy();
    const queue = pageQueue();
    const values = { workDate: '2026-12-03', reason: 'typed for another day' };
    expect(await queue.saveDraft(KIND, values)).toBe(true);
    const ofDay =
      (day: string) =>
      (taken: unknown): boolean =>
        (taken as { workDate?: unknown } | null)?.workDate === day;
    const before = await readRecord(recordKeys.draft(KIND));

    // Without the key the form is never asked, and the draft stays for the unlock.
    expect(await queue.takeDraft(KIND, ME.id, ofDay('2026-12-03'))).toBeNull();
    held = copyKey;
    // Declined (a dialog of another day): nothing taken, and the record is the one saved.
    expect(await queue.takeDraft(KIND, ME.id, ofDay('2026-12-05'))).toBeNull();
    expect(await readRecord(recordKeys.draft(KIND))).toEqual(before);
    // Taken by its own form: its values, and the draft is gone.
    expect(await queue.takeDraft(KIND, ME.id, ofDay('2026-12-03'))).toEqual(values);
    expect(await readRecord(recordKeys.draft(KIND))).toBeNull();
  });

  it('is dropped once the form is sent', async () => {
    await makeTestCopy();
    const queue = pageQueue();
    expect(await queue.saveDraft(KIND, { reason: 'x' })).toBe(true);
    await queue.dropDraft(KIND);
    expect(await readRecord(recordKeys.draft(KIND))).toBeNull();
  });

  it('is not saved without a copy', async () => {
    expect(await pageQueue().saveDraft(KIND, { reason: 'x' })).toBe(false);
  });
});
