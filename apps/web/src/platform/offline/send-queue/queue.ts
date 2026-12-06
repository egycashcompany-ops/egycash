// The send queue's items and drafts (offline-mode design §3.5, §3.7, ADR-043 decision 9): the forms
// filled without a network, kept sealed in the copy until a session is live to send them
// («بانتظار الإرسال»). Sending them is `runner.ts`'s; which forms may wait here is `kinds.ts`'s.
//
// AN ITEM is one `queue:<uuid>` record of the copy, sealed like every record (`copy-crypto.ts`,
// HPKE to the copy's public half), so adding one needs no unlock:
//   · `id`, a UUID v4, IS the `clientRequestId` it is sent with: a send repeated after a lost reply
//     is answered with the request it filed, never a second one (§3.11);
//   · `kind` and `userId`, the copy's account (another account never adds to it);
//   · `createdAtDevice`, the phone's clock: a claim shown only to the person, and the queue's order;
//   · `body`, as the kind's schema parsed it, in its JSON form;
//   · `state` (`waiting`, `awaitingSignIn`, `refused`, `forbidden`), `attempts`, `lastError`.
// The header's count of queued forms is `copy-store.ts`'s to keep, in the transaction of every
// write and delete of a `queue:` record, so the plain header always says how many wait.
//
// WHAT THIS PAGE CAN READ. The plain text of an item ADDED IN THIS PAGE SESSION stays in memory, so
// it can be sent without an unlock (a short drop, the app left open: no step at all). Any other
// item is read only with the copy key in memory (`copy.ts` `heldCopyKey`: the copy open, or the one
// touch of a sign-in or of `PendingSendsSheet`), and only for as long as that key is held. An item
// this page cannot read is counted (`sealed`), never shown: the banner then offers the unlock
// (`queue.unlockToSend`). A wipe forgets everything held here (`forget`).
//
// WHAT IS HELD IS TRUSTED ONLY WHILE IT IS WHAT IS STORED. Another tab writes the same records (its
// runner marks an item `refused`, `forbidden`, or counts an attempt), and the channel carries
// nothing of an item. So each plain text held here is kept with the envelope it was read from or
// written as, and every read compares that with the record: the same envelope (each seal is a fresh
// HPKE encapsulation, so a write anywhere makes a new one), the plain text stands; another one, it
// is opened again with the copy key, and without the key the item is sealed to this page — never
// sent from a stale copy, and shown only as one that needs the unlock.
//
// A DRAFT is the `draft:<kind>` record of a form left open at a lock (§3.4): the lock awaits the
// form's `saveDraft` before the status changes, and the form takes it back when it opens again
// (`takeDraft`, which deletes it). The form says which draft is its own (`accept`: for the
// regularization, one of the day it was opened for); one it declines is another form's, and stays
// as stored for it. A draft is never sent, and goes once its own form takes it back, opening or
// filing.
//
// The other tabs are told of every change on the channel `ecms-send-queue`, and read the queue
// again; nothing of an item travels on it.
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { type Locale } from '@ecms/contracts';
import { ApiError } from '../../../shared/lib/api-client';
import { errorMessage } from '../../../shared/lib/errors';
import { useAppSelector } from '../../../store';
import { heldCopyKey } from '../copy';
import { openRecord, sealRecord, type CopyKey, type RecordEnvelope } from '../copy-crypto';
import {
  CopyStoreError,
  deleteQueueRecords,
  deleteRecords,
  listRecordKeys,
  readHeader,
  readRecord,
  recordKeys,
  writeQueueRecord,
  writeRecord,
  type CopyHeader,
  type RecordKey,
} from '../copy-store';

/** The shape version of a queued item's record (§3.6): raised with any change to `QueueItem`. */
export const QUEUE_ITEM_SHAPE = 1;
/** The shape version of a draft's record. */
export const DRAFT_SHAPE = 1;
/** The channel the tabs tell each other on that the queue changed. */
export const QUEUE_CHANNEL = 'ecms-send-queue';

export const QUEUE_ITEM_STATES = ['waiting', 'awaitingSignIn', 'refused', 'forbidden'] as const;
/**
 * Where an item stands (§3.7's answer table): `waiting` to be sent (no answer yet, or none heard);
 * `awaitingSignIn`, its send answered 401 (the session went); `refused` by the server (400, 404,
 * 409, 422 and any other refusal), never sent again by itself; `forbidden` (403).
 */
export type QueueItemState = (typeof QUEUE_ITEM_STATES)[number];

/** The server's answer to a refused send, as it gave it. */
export interface QueueError {
  code: string;
  message: string;
  status: number | null;
}

/** One queued form (see the top of this file). */
export interface QueueItem {
  id: string;
  kind: string;
  userId: string;
  createdAtDevice: number;
  body: unknown;
  state: QueueItemState;
  attempts: number;
  lastError: QueueError | null;
}

/**
 * A refused item's words (`queue.refused`'s `{{message}}`): the server's own message, as the
 * online form shows it; else what the app says for its code.
 */
export const refusalText = (error: QueueError | null, locale: Locale): string => {
  if (error === null) return '';
  if (error.message !== '') return error.message;
  return errorMessage(new ApiError(error.code, '', error.status ?? 0), locale);
};

/** What the screens read of the queue. */
export interface QueueSnapshot {
  /** The copy's account, or null when the phone holds no copy. */
  userId: string | null;
  /** How many forms wait in the copy. */
  count: number;
  /** The ones this page can read now (see the top of this file), oldest first. */
  items: readonly QueueItem[];
  /** The ones it cannot: they need the copy key (`queue.unlockToSend`). */
  sealed: number;
}

export const EMPTY_QUEUE: QueueSnapshot = { userId: null, count: 0, items: [], sealed: 0 };

export type SendQueueFailure =
  /** The copy on this phone is another account's: a form is never added to it. */
  'otherAccount';

export class SendQueueError extends Error {
  readonly failure: SendQueueFailure;

  constructor(failure: SendQueueFailure) {
    super('This phone holds the saved copy of another account.');
    this.name = 'SendQueueError';
    this.failure = failure;
  }
}

/** What the queue acts on: the app's own by default; the specs pass their own. */
export interface QueueEnv {
  readHeader: () => Promise<CopyHeader | null>;
  /** The `queue:` record keys, in key order. */
  listKeys: () => Promise<RecordKey[]>;
  readRecord: (key: RecordKey) => Promise<RecordEnvelope | null>;
  /** An item's record, written with the header's count of queued forms (`copy-store.ts`). */
  writeItem: (key: RecordKey, envelope: RecordEnvelope) => Promise<void>;
  /** Items' records, deleted with the header's count of queued forms (`copy-store.ts`). */
  deleteItems: (keys: readonly RecordKey[]) => Promise<void>;
  /** A draft's record. */
  writeRecord: (key: RecordKey, envelope: RecordEnvelope) => Promise<void>;
  deleteRecords: (keys: readonly RecordKey[]) => Promise<void>;
  /** The copy key, while this page holds it. */
  heldKey: () => CopyKey | null;
  /** The phone's clock, ms since the epoch. */
  now: () => number;
  /** A new UUID v4. */
  newId: () => string;
  /** Tell the other tabs that the queue changed. */
  announce: () => void;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** A new `clientRequestId`: a UUID v4, from the browser's own random source. */
export const newClientRequestId = (): string => {
  const { crypto } = globalThis;
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  // RFC 4122 version 4: the version nibble, then the variant bits.
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x40;
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
  const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
};

/** Whether `value` is a UUID v4: an item's id, and so a `clientRequestId`. */
export const isClientRequestId = (value: unknown): value is string =>
  typeof value === 'string' && UUID.test(value);

const isCount = (value: unknown): boolean =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;

const isQueueError = (value: unknown): value is QueueError => {
  if (typeof value !== 'object' || value === null) return false;
  const error = value as Record<string, unknown>;
  return (
    typeof error.code === 'string' &&
    typeof error.message === 'string' &&
    (error.status === null || isCount(error.status))
  );
};

/** Whether an opened record is an item of this build's shape. */
const isQueueItem = (value: unknown): value is QueueItem => {
  if (typeof value !== 'object' || value === null) return false;
  const item = value as Record<string, unknown>;
  return (
    isClientRequestId(item.id) &&
    typeof item.kind === 'string' &&
    item.kind !== '' &&
    typeof item.userId === 'string' &&
    item.userId !== '' &&
    typeof item.createdAtDevice === 'number' &&
    Number.isFinite(item.createdAtDevice) &&
    'body' in item &&
    (QUEUE_ITEM_STATES as readonly unknown[]).includes(item.state) &&
    isCount(item.attempts) &&
    (item.lastError === null || isQueueError(item.lastError))
  );
};

interface DraftRecord {
  kind: string;
  userId: string;
  values: unknown;
  savedAtDevice: number;
}

const isDraftRecord = (value: unknown, kind: string): value is DraftRecord => {
  if (typeof value !== 'object' || value === null) return false;
  const draft = value as Record<string, unknown>;
  return draft.kind === kind && typeof draft.userId === 'string' && 'values' in draft;
};

/** The JSON form of a body: what the record holds, and what this page keeps of it. */
const jsonOf = (body: unknown): unknown => JSON.parse(JSON.stringify(body)) as unknown;

const sameBytes = (a: Uint8Array, b: Uint8Array): boolean =>
  a.length === b.length && a.every((byte, index) => byte === b[index]);

/** Whether two envelopes are one write: the same encapsulation and the same sealed bytes. */
const sameEnvelope = (a: RecordEnvelope, b: RecordEnvelope): boolean =>
  a.shape === b.shape && sameBytes(a.enc, b.enc) && sameBytes(a.ct, b.ct);

/** An item's plain text held in memory, with the envelope it stands for (see the top of this file). */
interface Held {
  item: QueueItem;
  envelope: RecordEnvelope;
}

/** Oldest first, by the phone's own clock; ties by id, so the order is the same in every tab. */
const fifo = (a: QueueItem, b: QueueItem): number =>
  a.createdAtDevice - b.createdAtDevice || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

const QUEUE_PREFIX = 'queue:';
const idOf = (key: RecordKey): string => key.slice(QUEUE_PREFIX.length);

/** One queue, over `env`. */
export interface Queue {
  /**
   * Add a form for `userId`, under `id` (its `clientRequestId`, made when the form opened) or a
   * new one. Refused when the phone holds no copy (`CopyStoreError` `noCopy`), or holds another
   * account's (`SendQueueError` `otherAccount`). Answers the item as stored.
   */
  add: (input: { kind: string; userId: string; body: unknown; id?: string }) => Promise<QueueItem>;
  /** The items this page can read, oldest first; the snapshot is brought up to date with them. */
  list: () => Promise<QueueItem[]>;
  /** One item as stored now, when this page can read it; null once sent, removed or sealed. */
  read: (id: string) => Promise<QueueItem | null>;
  /** Store an item's new state; false, writing nothing, once it is no longer in the copy. */
  update: (item: QueueItem) => Promise<boolean>;
  /** Remove an item: sent, or deleted by the person. */
  remove: (id: string) => Promise<void>;
  /** Seal a form's draft (`draft:<kind>`), at a lock. False when the phone holds no copy. */
  saveDraft: (kind: string, values: unknown) => Promise<boolean>;
  /**
   * Take back the draft of `kind`, for `userId`'s copy, with the copy key in memory, when `accept`
   * takes its values (every draft, without one): its values, and the draft is deleted. A draft
   * `accept` declines is another form's: it stays as stored. Null when there is none, the key is
   * not held, it is not theirs, or `accept` declines it; one that does not open is deleted.
   */
  takeDraft: (
    kind: string,
    userId: string,
    accept?: (values: unknown) => boolean,
  ) => Promise<unknown>;
  /**
   * Delete the draft of `kind`, if there is one, whichever form's it is: no key needed. A form
   * that filed deletes only its own, through `takeDraft`'s `accept`.
   */
  dropDraft: (kind: string) => Promise<void>;
  /** Forget everything held in memory (a wipe). */
  forget: () => void;
  snapshot: () => QueueSnapshot;
  subscribe: (listener: () => void) => () => void;
}

/** Make one queue over `env`. The app has one (`sendQueue`); the specs make their own. */
export const createQueue = (env: QueueEnv): Queue => {
  /** Items added in this page session: their plain text, sendable without an unlock. */
  const added = new Map<string, Held>();
  /** Items opened with the copy key, for as long as that key is the one held. */
  let opened: { key: CopyKey; grantId: string; items: Map<string, Held> } | null = null;
  let current: QueueSnapshot = EMPTY_QUEUE;
  const listeners = new Set<() => void>();
  /** Counts each read of the whole queue: only the latest one started sets the snapshot. */
  let reads = 0;

  const publish = (turn: number, next: QueueSnapshot): void => {
    if (turn !== reads) return;
    current = next;
    for (const listener of [...listeners]) listener();
  };

  const binding = (header: CopyHeader, recordKey: RecordKey) => ({
    grantId: header.grantId,
    recordKey,
  });

  const seal = (header: CopyHeader, recordKey: RecordKey, shape: number, value: unknown) =>
    sealRecord(header.publicKeyJwk, binding(header, recordKey), shape, value);

  /** Opened items are kept only under the key that opened them. */
  const openedUnder = (header: CopyHeader): Map<string, Held> | null => {
    const key = env.heldKey();
    if (key === null) {
      opened = null;
      return null;
    }
    if (opened === null || opened.key !== key || opened.grantId !== header.grantId) {
      opened = { key, grantId: header.grantId, items: new Map() };
    }
    return opened.items;
  };

  /** What this page added under `id`, while the record is still the envelope it holds. */
  const addedAs = (id: string, envelope: RecordEnvelope): QueueItem | null => {
    const held = added.get(id);
    return held !== undefined && sameEnvelope(held.envelope, envelope) ? held.item : null;
  };

  /**
   * The item at `recordKey` as stored now (`envelope`, just read), if this page can read it: held
   * and still the record's own, or opened with the copy key. A record another tab has written
   * since is opened again, and is sealed to a page without the key (see the top of this file).
   */
  const readable = async (
    header: CopyHeader,
    recordKey: RecordKey,
    envelope: RecordEnvelope,
  ): Promise<QueueItem | null> => {
    const id = idOf(recordKey);
    const cache = openedUnder(header);
    if (cache === null || opened === null) return addedAs(id, envelope);
    const cached = cache.get(id);
    if (cached !== undefined && sameEnvelope(cached.envelope, envelope)) return cached.item;
    try {
      const { shape, value } = await openRecord(opened.key, binding(header, recordKey), envelope);
      if (shape !== QUEUE_ITEM_SHAPE || !isQueueItem(value) || value.id !== id) {
        cache.delete(id);
        return addedAs(id, envelope);
      }
      keep({ item: value, envelope });
      return value;
    } catch {
      // Not one this key opens (or this build reads): what this page added, if still stored.
      cache.delete(id);
      return addedAs(id, envelope);
    }
  };

  /** Hold `held` as the item's plain text: what this page added, and what the key opened. */
  const keep = (held: Held): void => {
    if (added.has(held.item.id)) added.set(held.item.id, held);
    opened?.items.set(held.item.id, held);
  };

  const drop = (id: string): void => {
    added.delete(id);
    opened?.items.delete(id);
  };

  /**
   * The record at `key` as stored now: null once it is gone, `unreadable` when it cannot be read
   * as an envelope (it is then neither shown nor sent, only counted).
   */
  const stored = (key: RecordKey): Promise<RecordEnvelope | null | 'unreadable'> =>
    env.readRecord(key).catch((): 'unreadable' => 'unreadable');

  const list = async (): Promise<QueueItem[]> => {
    reads += 1;
    const turn = reads;
    const header = await env.readHeader();
    if (header === null) {
      added.clear();
      opened = null;
      publish(turn, EMPTY_QUEUE);
      return [];
    }
    const keys = await env.listKeys();
    const ids = new Set(keys.map(idOf));
    // Sent or removed elsewhere (another tab, a wipe): nothing of it is kept here.
    for (const id of [...added.keys()]) if (!ids.has(id)) added.delete(id);
    if (opened !== null) for (const id of [...opened.items.keys()]) if (!ids.has(id)) drop(id);
    const items: QueueItem[] = [];
    let count = 0;
    for (const key of keys) {
      // Each record as stored now: what this page holds stands only while it is still that record.
      const envelope = await stored(key);
      if (envelope === null) {
        drop(idOf(key));
        continue;
      }
      count += 1;
      if (envelope === 'unreadable') continue;
      const item = await readable(header, key, envelope);
      if (item !== null && item.userId === header.userId) items.push(item);
    }
    items.sort(fifo);
    publish(turn, {
      userId: header.userId,
      count,
      items,
      sealed: count - items.length,
    });
    return items;
  };

  const changed = async (): Promise<void> => {
    env.announce();
    await list().catch(() => undefined);
  };

  const add: Queue['add'] = async ({ kind, userId, body, id = env.newId() }) => {
    const header = await env.readHeader();
    if (header === null) throw new CopyStoreError('noCopy');
    if (header.userId !== userId) throw new SendQueueError('otherAccount');
    if (!isClientRequestId(id)) throw new TypeError('An item id is a UUID v4');
    const item: QueueItem = {
      id,
      kind,
      userId,
      createdAtDevice: env.now(),
      body: jsonOf(body),
      state: 'waiting',
      attempts: 0,
      lastError: null,
    };
    const key = recordKeys.queue(id);
    const envelope = await seal(header, key, QUEUE_ITEM_SHAPE, item);
    await env.writeItem(key, envelope);
    added.set(id, { item, envelope });
    openedUnder(header)?.set(id, { item, envelope });
    await changed();
    return item;
  };

  const read: Queue['read'] = async (id) => {
    if (!isClientRequestId(id)) return null;
    const header = await env.readHeader();
    if (header === null) return null;
    const key = recordKeys.queue(id);
    const envelope = await stored(key);
    if (envelope === null) {
      drop(id);
      return null;
    }
    return envelope === 'unreadable' ? null : readable(header, key, envelope);
  };

  const update: Queue['update'] = async (item) => {
    const header = await env.readHeader();
    if (header === null || header.userId !== item.userId) return false;
    const key = recordKeys.queue(item.id);
    if ((await env.readRecord(key)) === null) {
      drop(item.id);
      return false;
    }
    const envelope = await seal(header, key, QUEUE_ITEM_SHAPE, item);
    await env.writeItem(key, envelope);
    keep({ item, envelope });
    await changed();
    return true;
  };

  const remove: Queue['remove'] = async (id) => {
    if (!isClientRequestId(id)) return;
    await env.deleteItems([recordKeys.queue(id)]);
    drop(id);
    await changed();
  };

  const saveDraft: Queue['saveDraft'] = async (kind, values) => {
    const header = await env.readHeader();
    if (header === null) return false;
    const key = recordKeys.draft(kind);
    const draft: DraftRecord = {
      kind,
      userId: header.userId,
      values: jsonOf(values),
      savedAtDevice: env.now(),
    };
    await env.writeRecord(key, await seal(header, key, DRAFT_SHAPE, draft));
    return true;
  };

  const takeDraft: Queue['takeDraft'] = async (kind, userId, accept = () => true) => {
    const header = await env.readHeader();
    if (header === null || header.userId !== userId) return null;
    const copyKey = env.heldKey();
    if (copyKey === null) return null;
    const key = recordKeys.draft(kind);
    const envelope = await env.readRecord(key);
    if (envelope === null) return null;
    let draft: DraftRecord | null = null;
    try {
      const { shape, value } = await openRecord(copyKey, binding(header, key), envelope);
      if (shape === DRAFT_SHAPE && isDraftRecord(value, kind) && value.userId === userId) {
        draft = value;
      }
    } catch {
      // A draft that does not open is of no use to anyone: it goes below all the same.
    }
    // A draft the form declines is another form's (a regularization of another day): it stays as
    // stored, untouched, for that form to take back.
    if (draft !== null && !accept(draft.values)) return null;
    await env.deleteRecords([key]);
    return draft === null ? null : draft.values;
  };

  const dropDraft: Queue['dropDraft'] = async (kind) => {
    await env.deleteRecords([recordKeys.draft(kind)]);
  };

  const forget = (): void => {
    added.clear();
    opened = null;
    reads += 1;
    publish(reads, EMPTY_QUEUE);
  };

  return {
    add,
    list,
    read,
    update,
    remove,
    saveDraft,
    takeDraft,
    dropDraft,
    forget,
    snapshot: () => current,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
};

// ── The channel between tabs ────────────────────────────────────────────────────────────────────

interface QueueChannel {
  post: () => void;
  listen: (handler: () => void) => () => void;
}

const openQueueChannel = (): QueueChannel | null => {
  if (typeof BroadcastChannel === 'undefined') return null;
  let channel: BroadcastChannel;
  try {
    channel = new BroadcastChannel(QUEUE_CHANNEL);
  } catch {
    return null;
  }
  return {
    post: () => {
      try {
        channel.postMessage({ kind: 'changed' });
      } catch {
        // A closed channel: there is no other tab to tell.
      }
    },
    listen: (handler) => {
      const onMessage = (event: MessageEvent): void => {
        const data: unknown = event.data;
        if (
          typeof data === 'object' &&
          data !== null &&
          (data as { kind?: unknown }).kind === 'changed'
        ) {
          handler();
        }
      };
      channel.addEventListener('message', onMessage);
      return () => channel.removeEventListener('message', onMessage);
    },
  };
};

let pageChannel: QueueChannel | null | undefined;

const queueChannel = (): QueueChannel | null => {
  if (pageChannel === undefined) pageChannel = openQueueChannel();
  return pageChannel;
};

// ── The app's own ───────────────────────────────────────────────────────────────────────────────

/** The app's queue. Nothing is read until something asks. */
export const sendQueue: Queue = createQueue({
  readHeader,
  listKeys: () => listRecordKeys('queue:'),
  readRecord,
  writeItem: writeQueueRecord,
  deleteItems: deleteQueueRecords,
  writeRecord,
  deleteRecords,
  heldKey: heldCopyKey,
  now: Date.now,
  newId: newClientRequestId,
  announce: () => queueChannel()?.post(),
});

/** Hear the other tabs' changes, and read the queue again at each. Answers the stop. */
export const listenToQueue = (queue: Queue = sendQueue): (() => void) =>
  queueChannel()?.listen(() => {
    void queue.list().catch(() => undefined);
  }) ?? (() => undefined);

/** Add a form to the app's queue (`Queue['add']`). */
export const addQueuedItem = (input: Parameters<Queue['add']>[0]): Promise<QueueItem> =>
  sendQueue.add(input);

/** Remove an item from the app's queue (`Queue['remove']`). */
export const removeQueuedItem = (id: string): Promise<void> => sendQueue.remove(id);

/** Seal a form's draft into the app's copy, at a lock (`Queue['saveDraft']`). */
export const saveDraft = (kind: string, values: unknown): Promise<boolean> =>
  sendQueue.saveDraft(kind, values);

/** Take back a form's own draft (`Queue['takeDraft']`). */
export const takeDraft = (
  kind: string,
  userId: string,
  accept?: (values: unknown) => boolean,
): Promise<unknown> => sendQueue.takeDraft(kind, userId, accept);

/** Forget what this page holds of the queue: the wipe's (`wipe.ts`). */
export const forgetQueuedItems = (): void => sendQueue.forget();

/** The queue's snapshot, read again when the component mounts. */
export const useQueue = (queue: Queue = sendQueue): QueueSnapshot => {
  const snapshot = useSyncExternalStore(queue.subscribe, queue.snapshot, queue.snapshot);
  useEffect(() => {
    void queue.list().catch(() => undefined);
  }, [queue]);
  return snapshot;
};

/**
 * The signed-in or unlocked account's queued forms of `kind` that this page can read, oldest
 * first: none when the copy is another account's (§3.7, My Attendance's table).
 */
export const useQueuedItems = (kind: string, queue: Queue = sendQueue): readonly QueueItem[] => {
  const snapshot = useQueue(queue);
  const userId = useAppSelector((state) => state.auth.me?.id ?? null);
  return useMemo(
    () =>
      userId !== null && snapshot.userId === userId
        ? snapshot.items.filter((item) => item.kind === kind)
        : [],
    [snapshot, userId, kind],
  );
};

/** How long a screen waits for the header's count before it says none. */
export const UNSENT_COUNT_WAIT_MS = 3_000;

/**
 * How many forms wait in the copy on this phone, read from its plain header when the screen mounts
 * (no unlock needed): what a wipe about to be confirmed would delete with it (`wipe.unsentWarning`).
 * `userId` names whose copy counts (null: whoever's is there, as the account switch asks). Zero
 * while it is read, when there is no copy, or when `enabled` is false.
 */
export const useUnsentCount = (userId: string | null, enabled = true): number => {
  const [count, setCount] = useState(0);
  useEffect(() => {
    if (!enabled) return undefined;
    let live = true;
    void new Promise<CopyHeader | null>((resolve) => {
      const timer = setTimeout(() => resolve(null), UNSENT_COUNT_WAIT_MS);
      readHeader().then(
        (header) => {
          clearTimeout(timer);
          resolve(header);
        },
        () => {
          clearTimeout(timer);
          resolve(null);
        },
      );
    }).then((header) => {
      if (!live || header === null) return;
      if (userId === null || header.userId === userId) setCount(header.queueCount);
    });
    return () => {
      live = false;
    };
  }, [userId, enabled]);
  return count;
};
