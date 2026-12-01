// The IndexedDB helper (offline-mode design §3.5, §6): its promises settle when the browser's
// transaction does, a connection opened here never holds up another tab's upgrade or delete, a
// blocked delete is answered at once, the persistence request returns the browser's answer, the
// browser's errors that the helper has to hand pass through as they are, and a failed request it
// did not hand back rejects as `refused`.
//
// IndexedDB is `fake-indexeddb`, a fresh factory per test. What the browser would do on its own
// (another tab's connection, an older build's) is played with the factory directly.
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  IdbError,
  deleteDatabase,
  idbAvailable,
  inTransaction,
  openDatabase,
  requestPersist,
  type IdbUpgrade,
} from './idb';

const NAME = 'idb-spec';
const STORE = 'things';

beforeEach(() => {
  vi.stubGlobal('indexedDB', new IDBFactory());
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const makeStore: IdbUpgrade = (db) => {
  if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
};

/** A connection the way another tab or an older build holds one: it ignores `versionchange`. */
const rawOpen = (name: string, version: number): Promise<IDBDatabase> =>
  new Promise((resolve, reject) => {
    const request = indexedDB.open(name, version);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE)) {
        request.result.createObjectStore(STORE);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

/** What `key` holds, read in a connection and transaction of its own. */
const readBack = async (key: string): Promise<unknown> => {
  const db = await openDatabase(NAME, 1, makeStore);
  try {
    const read = await inTransaction(db, STORE, 'readonly', (tx) => tx.objectStore(STORE).get(key));
    return read.result as unknown;
  } finally {
    db.close();
  }
};

const put = async (key: string, value: unknown): Promise<void> => {
  const db = await openDatabase(NAME, 1, makeStore);
  try {
    await inTransaction(db, STORE, 'readwrite', (tx) => tx.objectStore(STORE).put(value, key));
  } finally {
    db.close();
  }
};

const failureOf = async (promise: Promise<unknown>): Promise<unknown> =>
  promise.then(
    () => {
      throw new Error('expected a rejection');
    },
    (error: unknown) => error,
  );

describe('idbAvailable', () => {
  it('is true where the browser offers IndexedDB', () => {
    expect(idbAvailable()).toBe(true);
  });

  it('is false where it offers none, and opening or deleting then says so', async () => {
    vi.stubGlobal('indexedDB', undefined);
    expect(idbAvailable()).toBe(false);
    const open = await failureOf(openDatabase(NAME, 1, makeStore));
    expect(open).toBeInstanceOf(IdbError);
    expect(open).toMatchObject({ failure: 'unavailable', name: 'IdbError' });
    const removal = await failureOf(deleteDatabase(NAME));
    expect(removal).toMatchObject({ failure: 'unavailable' });
  });
});

describe('openDatabase', () => {
  it('runs the upgrade for a new database from version 0, and not again at the same version', async () => {
    const upgrade = vi.fn(makeStore);
    const first = await openDatabase(NAME, 1, upgrade);
    expect(upgrade).toHaveBeenCalledTimes(1);
    expect(upgrade.mock.calls[0]?.[1]).toBe(0);
    expect(first.version).toBe(1);
    expect([...first.objectStoreNames]).toEqual([STORE]);
    first.close();

    const again = await openDatabase(NAME, 1, upgrade);
    expect(upgrade).toHaveBeenCalledTimes(1);
    again.close();
  });

  it('upgrades an older database from the version it had, keeping what it holds', async () => {
    await put('kept', 'still here');
    const upgrade = vi.fn<IdbUpgrade>((db) => db.createObjectStore('more'));
    const db = await openDatabase(NAME, 2, upgrade);
    expect(upgrade.mock.calls[0]?.[1]).toBe(1);
    expect([...db.objectStoreNames].sort()).toEqual(['more', STORE]);
    const read = await inTransaction(db, STORE, 'readonly', (tx) =>
      tx.objectStore(STORE).get('kept'),
    );
    expect(read.result).toBe('still here');
    db.close();
  });

  it('passes the browser’s own error as it is', async () => {
    (await openDatabase(NAME, 2, makeStore)).close();
    const error = await failureOf(openDatabase(NAME, 1, makeStore));
    expect(error).toBeInstanceOf(DOMException);
    expect(error).toMatchObject({ name: 'VersionError' });
  });

  it('rejects with what the upgrade threw and leaves the database as it was', async () => {
    await put('kept', 'still here');
    const thrown = new Error('upgrade went wrong');
    const error = await failureOf(
      openDatabase(NAME, 2, (db) => {
        db.createObjectStore('half-made');
        throw thrown;
      }),
    );
    expect(error).toBe(thrown);

    const upgrade = vi.fn(makeStore);
    const db = await openDatabase(NAME, 1, upgrade);
    expect(upgrade).not.toHaveBeenCalled();
    expect(db.version).toBe(1);
    expect([...db.objectStoreNames]).toEqual([STORE]);
    db.close();
    expect(await readBack('kept')).toBe('still here');
  });

  it('closes on versionchange, so another tab’s upgrade is never blocked by it', async () => {
    const ours = await openDatabase(NAME, 1, makeStore);
    const blocked = vi.fn();
    const theirs = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(NAME, 2);
      request.onblocked = blocked;
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    expect(blocked).not.toHaveBeenCalled();
    expect(theirs.version).toBe(2);
    expect(() => ours.transaction(STORE, 'readonly')).toThrow(
      expect.objectContaining({ name: 'InvalidStateError' }),
    );
    theirs.close();
  });
});

describe('inTransaction', () => {
  it('settles when the transaction completes, with what run answered', async () => {
    const db = await openDatabase(NAME, 1, makeStore);
    const answer = await inTransaction(db, STORE, 'readwrite', (tx) =>
      tx.objectStore(STORE).put('a value', 'k'),
    );
    expect(answer.readyState).toBe('done');
    expect(answer.result).toBe('k');
    db.close();
    expect(await readBack('k')).toBe('a value');
  });

  it('does not settle on a request’s success when the transaction then aborts', async () => {
    const db = await openDatabase(NAME, 1, makeStore);
    const error = await failureOf(
      inTransaction(db, STORE, 'readwrite', (tx) => {
        const write = tx.objectStore(STORE).put('never kept', 'k');
        write.onsuccess = () => tx.abort();
        return write;
      }),
    );
    expect(error).toBeInstanceOf(IdbError);
    expect(error).toMatchObject({ failure: 'aborted' });
    db.close();
    expect(await readBack('k')).toBeUndefined();
  });

  it('lets a read and a conditional write share one transaction: of two, both keep the first', async () => {
    const keepFirst = async (value: string): Promise<string> => {
      const db = await openDatabase(NAME, 1, makeStore);
      try {
        const outcome = await inTransaction(db, STORE, 'readwrite', (tx) => {
          const store = tx.objectStore(STORE);
          const held = { kept: value };
          const read = store.get('slot');
          read.onsuccess = () => {
            if (typeof read.result === 'string') held.kept = read.result;
            else store.put(value, 'slot');
          };
          return held;
        });
        return outcome.kept;
      } finally {
        db.close();
      }
    };
    const [first, second] = await Promise.all([keepFirst('first'), keepFirst('second')]);
    expect(first).toBe('first');
    expect(second).toBe('first');
    expect(await readBack('slot')).toBe('first');
  });

  it('rejects with the browser’s error of the request run returned, and keeps nothing', async () => {
    await put('taken', 'before');
    const db = await openDatabase(NAME, 1, makeStore);
    const error = await failureOf(
      inTransaction(db, STORE, 'readwrite', (tx) => {
        const store = tx.objectStore(STORE);
        store.put('undone', 'other');
        return store.add('again', 'taken');
      }),
    );
    expect(error).toBeInstanceOf(DOMException);
    expect(error).toMatchObject({ name: 'ConstraintError' });
    db.close();
    expect(await readBack('taken')).toBe('before');
    expect(await readBack('other')).toBeUndefined();
  });

  it('rejects as refused when a request it did not return fails', async () => {
    await put('taken', 'before');
    const db = await openDatabase(NAME, 1, makeStore);
    const error = await failureOf(
      inTransaction(db, STORE, 'readwrite', (tx) => {
        tx.objectStore(STORE).add('again', 'taken');
        return 'not a request';
      }),
    );
    expect(error).toBeInstanceOf(IdbError);
    expect(error).toMatchObject({ failure: 'refused' });
    db.close();
  });

  it('rejects with what run threw and aborts what it had written', async () => {
    const db = await openDatabase(NAME, 1, makeStore);
    const thrown = new Error('run went wrong');
    const error = await failureOf(
      inTransaction(db, STORE, 'readwrite', (tx) => {
        tx.objectStore(STORE).put('never kept', 'k');
        throw thrown;
      }),
    );
    expect(error).toBe(thrown);
    db.close();
    expect(await readBack('k')).toBeUndefined();
  });

  it('rejects with the browser’s error for a store the database does not have', async () => {
    const db = await openDatabase(NAME, 1, makeStore);
    const error = await failureOf(
      inTransaction(db, 'missing', 'readonly', (tx) => tx.objectStore('missing').get('k')),
    );
    expect(error).toMatchObject({ name: 'NotFoundError' });
    db.close();
  });
});

describe('deleteDatabase', () => {
  it('answers deleted once the database is gone, and for one that never existed', async () => {
    await put('k', 'v');
    expect(await deleteDatabase(NAME)).toBe('deleted');
    const upgrade = vi.fn(makeStore);
    (await openDatabase(NAME, 1, upgrade)).close();
    expect(upgrade.mock.calls[0]?.[1]).toBe(0);
    expect(await deleteDatabase('never-made')).toBe('deleted');
  });

  it('is not held up by a connection opened here, which closes on versionchange', async () => {
    const ours = await openDatabase(NAME, 1, makeStore);
    expect(await deleteDatabase(NAME)).toBe('deleted');
    expect(() => ours.transaction(STORE, 'readonly')).toThrow(
      expect.objectContaining({ name: 'InvalidStateError' }),
    );
  });

  it('answers blocked at once while another connection holds it, and deletes once it closes', async () => {
    const theirs = await rawOpen(NAME, 1);
    await new Promise<void>((resolve, reject) => {
      const tx = theirs.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put('v', 'k');
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    expect(await deleteDatabase(NAME)).toBe('blocked');

    theirs.close();
    // The blocked delete was kept: an open waits behind it and finds a new database.
    const upgrade = vi.fn(makeStore);
    (await openDatabase(NAME, 1, upgrade)).close();
    expect(upgrade.mock.calls[0]?.[1]).toBe(0);
    expect(await readBack('k')).toBeUndefined();
  });
});

describe('requestPersist', () => {
  it('returns the browser’s answer', async () => {
    vi.stubGlobal('navigator', { storage: { persist: () => Promise.resolve(true) } });
    expect(await requestPersist()).toBe(true);
    vi.stubGlobal('navigator', { storage: { persist: () => Promise.resolve(false) } });
    expect(await requestPersist()).toBe(false);
  });

  it('asks at once, before anything is awaited', () => {
    const persist = vi.fn(() => new Promise<boolean>(() => undefined));
    vi.stubGlobal('navigator', { storage: { persist } });
    void requestPersist();
    expect(persist).toHaveBeenCalledTimes(1);
  });

  it('answers false, and never rejects, where it cannot ask or the asking fails', async () => {
    vi.stubGlobal('navigator', undefined);
    expect(await requestPersist()).toBe(false);
    vi.stubGlobal('navigator', {});
    expect(await requestPersist()).toBe(false);
    vi.stubGlobal('navigator', { storage: {} });
    expect(await requestPersist()).toBe(false);
    vi.stubGlobal('navigator', {
      storage: { persist: () => Promise.reject(new Error('refused')) },
    });
    expect(await requestPersist()).toBe(false);
    vi.stubGlobal('navigator', {
      storage: {
        persist: () => {
          throw new Error('not here');
        },
      },
    });
    expect(await requestPersist()).toBe(false);
  });
});
