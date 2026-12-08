// The app's one door to IndexedDB (offline-mode design §3.5).
//
// Two databases go through it: the phone's attendance key (`ecms-attendance`,
// `modules/hr/attendance/mobile/lib/device-key.ts`) and, from S3a.2, the offline copy
// (`ecms-offline`). It is the only file that names the browser's factory (the guard of §6), so
// what a connection does when another tab upgrades or deletes its database, and what a refusal
// looks like, is decided once, here. It knows no database, store or key of its own: each caller
// names its own and keeps its own schema.
//
// - Every connection opened here closes itself when another tab asks for a newer version or for a
//   delete (`versionchange`), so a connection of this app never holds up an upgrade or a wipe.
// - An open that the browser reports `blocked` (another connection, not opened here, holds an older
//   version open) waits, as the browser makes it wait, and goes on once that connection closes.
// - A delete that is blocked answers `blocked` at once rather than waiting; the browser keeps the
//   delete pending and runs it once the other connections close (`deleteDatabase`).
//
// Errors. A browser error this file has to hand is passed on as it is (a `DOMException`:
// `VersionError`, `ConstraintError`, `QuotaExceededError`…): an open's or a delete's, an aborted
// transaction's, and the error of the request a transaction's `run` returned. Otherwise the
// rejection is an `IdbError` naming the step that failed: no IndexedDB at all, an open, a delete or
// an abort with no error, and a failed request `run` did not return (`refused`: a transaction's own
// `error` is set only at its abort, after the promise has settled). A caller that needs that
// request's own error returns that request, or reads its `.error` in its own handler. `IdbError`
// lets a caller put a failure in its own words: `device-key.ts` keeps the messages it had before
// it moved here.
//
// Nothing here runs at import: every function reads browser globals when it is called.

/** The step that failed, where no browser error is passed on (see Errors, above). */
export type IdbFailure = 'unavailable' | 'open' | 'refused' | 'aborted';

const FAILURE_MESSAGES: Record<IdbFailure, string> = {
  unavailable: 'This browser offers no IndexedDB storage.',
  open: 'Opening the database failed.',
  refused: 'The database refused the request.',
  aborted: 'The database request was aborted.',
};

/** A failure with no browser error to pass on (see Errors, above), or no IndexedDB at all. */
export class IdbError extends Error {
  readonly failure: IdbFailure;

  constructor(failure: IdbFailure) {
    super(FAILURE_MESSAGES[failure]);
    this.name = 'IdbError';
    this.failure = failure;
  }
}

/** Whether this browser offers IndexedDB at all: the test eligibility makes (§3.2). */
export const idbAvailable = (): boolean => typeof indexedDB !== 'undefined';

/**
 * The upgrade, run inside the browser's version-change transaction when the database is new
 * (`oldVersion` 0) or older than the version asked for. It makes or changes stores, never deletes
 * what an older version holds unless it means to: whatever it throws aborts the upgrade, leaves the
 * database as it was, and rejects the open with what was thrown.
 */
export type IdbUpgrade = (db: IDBDatabase, oldVersion: number) => void;

/**
 * A connection to `name` at `version`, upgraded first when it is older. The connection closes
 * itself on `versionchange`; the caller closes it when done.
 */
export const openDatabase = (
  name: string,
  version: number,
  upgrade: IdbUpgrade,
): Promise<IDBDatabase> =>
  new Promise((resolve, reject) => {
    if (!idbAvailable()) {
      reject(new IdbError('unavailable'));
      return;
    }
    const request = indexedDB.open(name, version);
    request.onupgradeneeded = (event) => {
      try {
        upgrade(request.result, event.oldVersion);
      } catch (error) {
        reject(error);
        request.transaction?.abort();
      }
    };
    request.onsuccess = () => {
      const db = request.result;
      // A newer version, or a delete, asked for in another tab must not wait on this connection.
      db.addEventListener('versionchange', () => db.close());
      resolve(db);
    };
    request.onerror = () => reject(request.error ?? new IdbError('open'));
  });

const requestError = (value: unknown): DOMException | null =>
  typeof IDBRequest !== 'undefined' && value instanceof IDBRequest && value.readyState === 'done'
    ? value.error
    : null;

/**
 * One transaction over `stores`: `run` makes its requests (synchronously, as IndexedDB requires),
 * and the promise settles when the transaction does, so a write is durable once it resolves and a
 * read and a conditional write can share one transaction. It resolves with what `run` returned;
 * a request `run` returns can be read (`.result`) once it has.
 *
 * It rejects at the first failed request or at an abort: with the transaction's error, else with
 * the error of the request `run` returned, else with an `IdbError` (`refused` for a failed request,
 * `aborted` for an abort). A failed request rejects it even when its own handler calls
 * `preventDefault()` to let the transaction go on. What `run` throws aborts the transaction and is
 * the rejection.
 */
export const inTransaction = <T>(
  db: IDBDatabase,
  stores: string | string[],
  mode: IDBTransactionMode,
  run: (tx: IDBTransaction) => T,
): Promise<T> =>
  new Promise<T>((resolve, reject) => {
    const tx = db.transaction(stores, mode);
    let answer: T;
    tx.addEventListener('complete', () => resolve(answer));
    tx.addEventListener('error', () =>
      reject(tx.error ?? requestError(answer) ?? new IdbError('refused')),
    );
    tx.addEventListener('abort', () => reject(tx.error ?? new IdbError('aborted')));
    try {
      answer = run(tx);
    } catch (error) {
      reject(error);
      tx.abort();
    }
  });

/**
 * Delete `name`: `deleted` once it is gone (or when it never existed), `blocked` when another
 * connection holds it open and did not close on `versionchange`. A blocked delete is not dropped:
 * the browser runs it once those connections close, and opens of `name` wait behind it. The caller
 * asks them to close (the wipe's broadcast, §3.8) and asks again to learn that it is done.
 */
export const deleteDatabase = (name: string): Promise<'deleted' | 'blocked'> =>
  new Promise((resolve, reject) => {
    if (!idbAvailable()) {
      reject(new IdbError('unavailable'));
      return;
    }
    const request = indexedDB.deleteDatabase(name);
    request.onsuccess = () => resolve('deleted');
    request.onblocked = () => resolve('blocked');
    request.onerror = () => reject(request.error ?? new IdbError('refused'));
  });

/**
 * Ask the browser to keep this site's storage through cleanup, and answer what it said: true when
 * the storage is persisted. Never rejects: no Storage API, a refusal and a failure all answer
 * false. The request is made synchronously, so a caller that does not await it (a tap's handler
 * whose browser answers with a prompt, as Firefox does) still makes it.
 */
export const requestPersist = async (): Promise<boolean> => {
  try {
    const storage = typeof navigator === 'undefined' ? undefined : navigator.storage;
    if (typeof storage?.persist !== 'function') return false;
    return (await storage.persist()) === true;
  } catch {
    return false;
  }
};
