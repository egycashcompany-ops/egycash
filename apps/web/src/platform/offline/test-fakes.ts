// In-memory stand-ins for what Node does not have (offline-mode design §6, web test
// infrastructure): Web Locks, `Storage`, `navigator.credentials.get` and `matchMedia`. The offline
// code takes these as arguments, and its specs pass these fakes. ONLY SPECS IMPORT THIS FILE.
//
// Each fake keeps to the browser's behaviour as far as the offline code relies on it, and records
// what it was asked, so a spec can check the call as well as its effect.
import { base64URLStringToBuffer } from '@simplewebauthn/browser';

const abortReason = (signal: AbortSignal): unknown =>
  signal.reason ?? new DOMException('The lock request was aborted.', 'AbortError');

interface LockWaiter {
  mode: LockMode;
  grant: () => void;
}

/**
 * Web Locks (`navigator.locks.request`): exclusive and shared modes, granted in request order;
 * `ifAvailable` answers `null` at once when the lock is taken; `signal` gives up a wait. Set
 * `refuse` to answer every request as a browser that refuses locks does (a `SecurityError`).
 * `steal` is not played.
 */
export class FakeLocks implements Pick<LockManager, 'request'> {
  /** Every request, in order, with the options it named. */
  readonly requests: Array<{ name: string; options: LockOptions }> = [];
  refuse = false;
  private readonly held = new Map<string, { mode: LockMode; count: number }>();
  private readonly waiting = new Map<string, LockWaiter[]>();

  /** Whether `name` is held now. */
  isHeld(name: string): boolean {
    return this.held.has(name);
  }

  /** How many requests wait for `name`. */
  waitingFor(name: string): number {
    return this.waiting.get(name)?.length ?? 0;
  }

  request<T>(name: string, callback: LockGrantedCallback<T>): Promise<T>;
  request<T>(name: string, options: LockOptions, callback: LockGrantedCallback<T>): Promise<T>;
  async request<T>(
    name: string,
    optionsOrCallback: LockOptions | LockGrantedCallback<T>,
    maybeCallback?: LockGrantedCallback<T>,
  ): Promise<T> {
    const [options, callback] =
      typeof optionsOrCallback === 'function'
        ? [{}, optionsOrCallback]
        : [optionsOrCallback, maybeCallback];
    if (callback === undefined) throw new TypeError('A lock request needs a callback');
    this.requests.push({ name, options });
    if (this.refuse) throw new DOMException('Locks are not available here.', 'SecurityError');
    if (options.steal === true) throw new Error('FakeLocks does not play steal');
    const { signal } = options;
    if (signal?.aborted) throw abortReason(signal);
    const mode = options.mode ?? 'exclusive';

    if (this.waitingFor(name) === 0 && this.compatible(name, mode)) {
      this.take(name, mode);
    } else if (options.ifAvailable === true) {
      return await callback(null);
    } else {
      await new Promise<void>((resolve, reject) => {
        const waiter: LockWaiter = { mode, grant: resolve };
        const queue = this.waiting.get(name) ?? [];
        queue.push(waiter);
        this.waiting.set(name, queue);
        signal?.addEventListener(
          'abort',
          () => {
            const at = queue.indexOf(waiter);
            if (at === -1) return;
            queue.splice(at, 1);
            reject(abortReason(signal));
          },
          { once: true },
        );
      });
    }

    try {
      return await callback({ name, mode });
    } finally {
      this.release(name);
    }
  }

  private compatible(name: string, mode: LockMode): boolean {
    const holder = this.held.get(name);
    return holder === undefined || (holder.mode === 'shared' && mode === 'shared');
  }

  private take(name: string, mode: LockMode): void {
    const holder = this.held.get(name);
    this.held.set(name, { mode, count: (holder?.count ?? 0) + 1 });
  }

  private release(name: string): void {
    const holder = this.held.get(name);
    if (holder === undefined) return;
    if (holder.count > 1) this.held.set(name, { ...holder, count: holder.count - 1 });
    else this.held.delete(name);
    const queue = this.waiting.get(name) ?? [];
    while (queue.length > 0 && this.compatible(name, queue[0]?.mode ?? 'exclusive')) {
      const next = queue.shift();
      if (next === undefined) break;
      this.take(name, next.mode);
      next.grant();
    }
  }
}

/**
 * `Storage` (`localStorage`, `sessionStorage`) in memory: values are strings, keys in insertion
 * order. Set `full` to make every write throw as a full storage does (`QuotaExceededError`).
 */
export class FakeStorage implements Storage {
  [name: string]: unknown;
  full = false;
  private readonly items = new Map<string, string>();

  get length(): number {
    return this.items.size;
  }

  key(index: number): string | null {
    return [...this.items.keys()][index] ?? null;
  }

  getItem(key: string): string | null {
    return this.items.get(String(key)) ?? null;
  }

  setItem(key: string, value: string): void {
    if (this.full) throw new DOMException('The storage is full.', 'QuotaExceededError');
    this.items.set(String(key), String(value));
  }

  removeItem(key: string): void {
    this.items.delete(String(key));
  }

  clear(): void {
    this.items.clear();
  }

  /** Every item, for a spec to compare at once. */
  snapshot(): Record<string, string> {
    return Object.fromEntries(this.items);
  }
}

/** What one fake passkey answer carries. */
export interface FakeAssertion {
  /** The credential id, base64url. */
  id: string;
  /** `response.userHandle`; null as an authenticator that sends none. */
  userHandle: ArrayBuffer | null;
  /** `getClientExtensionResults().prf.results.first`; null as a phone that gives no PRF result. */
  prfFirst: ArrayBuffer | null;
}

/** A `PublicKeyCredential` as `navigator.credentials.get` answers it, as far as the code reads it. */
export const fakePasskeyCredential = ({ id, userHandle, prfFirst }: FakeAssertion): Credential => {
  const extensions = prfFirst === null ? {} : { prf: { results: { first: prfFirst } } };
  const credential = {
    id,
    rawId: base64URLStringToBuffer(id),
    type: 'public-key',
    authenticatorAttachment: 'platform',
    response: {
      clientDataJSON: new ArrayBuffer(8),
      authenticatorData: new ArrayBuffer(37),
      signature: new ArrayBuffer(70),
      userHandle,
    },
    getClientExtensionResults: () => extensions,
  };
  return credential as unknown as Credential;
};

/**
 * `navigator.credentials.get`: answers in the order queued, records each call's options, and
 * refuses with `NotAllowedError` (the person cancelled, or nothing was queued) otherwise.
 */
export const fakeCredentialsGet = () => {
  const calls: CredentialRequestOptions[] = [];
  const answers: Array<{ credential: Credential | null } | { error: unknown }> = [];
  const get = (options?: CredentialRequestOptions): Promise<Credential | null> => {
    calls.push(options ?? {});
    const next = answers.shift();
    if (next === undefined) {
      return Promise.reject(new DOMException('The request was not allowed.', 'NotAllowedError'));
    }
    return 'error' in next ? Promise.reject(next.error) : Promise.resolve(next.credential);
  };
  return {
    get,
    calls,
    /** Queue the answer to the next call. */
    answer(credential: Credential | null): void {
      answers.push({ credential });
    },
    /** Queue a refusal of the next call: `NotAllowedError` unless named. */
    refuse(name = 'NotAllowedError'): void {
      answers.push({ error: new DOMException('The request was refused.', name) });
    },
  };
};

class FakeMediaQueryList extends EventTarget implements MediaQueryList {
  onchange: ((this: MediaQueryList, event: MediaQueryListEvent) => unknown) | null = null;

  constructor(
    readonly media: string,
    private readonly read: () => boolean,
  ) {
    super();
  }

  get matches(): boolean {
    return this.read();
  }

  addListener(
    callback: ((this: MediaQueryList, event: MediaQueryListEvent) => unknown) | null,
  ): void {
    if (callback !== null) this.addEventListener('change', callback as EventListener);
  }

  removeListener(
    callback: ((this: MediaQueryList, event: MediaQueryListEvent) => unknown) | null,
  ): void {
    if (callback !== null) this.removeEventListener('change', callback as EventListener);
  }

  /** Tell the listeners, as the browser does when the answer changes. */
  changed(): void {
    const event = Object.assign(new Event('change'), { matches: this.matches, media: this.media });
    this.onchange?.call(this, event as MediaQueryListEvent);
    this.dispatchEvent(event);
  }
}

/**
 * `matchMedia` answering from a table of queries (a query not in it does not match). `set`
 * changes an answer and tells every list made for that query, as the browser does.
 */
export const fakeMatchMedia = (initial: Record<string, boolean> = {}) => {
  const answers = new Map(Object.entries(initial));
  const lists: FakeMediaQueryList[] = [];
  const matchMedia = (query: string): MediaQueryList => {
    const list = new FakeMediaQueryList(query, () => answers.get(query) === true);
    lists.push(list);
    return list;
  };
  return {
    matchMedia,
    /** The queries asked, in order. */
    queries: (): string[] => lists.map((list) => list.media),
    set(query: string, value: boolean): void {
      answers.set(query, value);
      for (const list of lists) if (list.media === query) list.changed();
    },
  };
};
