// The in-memory fakes the offline specs pass for what Node lacks (offline-mode design §6): they
// behave as the browser does where the offline code relies on it.
import { describe, expect, it } from 'vitest';
import {
  FakeLocks,
  FakeStorage,
  fakeCredentialsGet,
  fakeMatchMedia,
  fakePasskeyCredential,
} from './test-fakes';

const deferred = () => {
  let resolve: () => void = () => undefined;
  const promise = new Promise<void>((settle) => {
    resolve = settle;
  });
  return { promise, resolve };
};

describe('FakeLocks', () => {
  it('grants an exclusive lock to one holder at a time, in request order', async () => {
    const locks = new FakeLocks();
    const order: string[] = [];
    const first = deferred();
    const a = locks.request('ecms-auth-refresh', async () => {
      order.push('a');
      await first.promise;
      order.push('a done');
      return 'a';
    });
    const b = locks.request('ecms-auth-refresh', () => {
      order.push('b');
      return 'b';
    });
    await Promise.resolve();
    expect(locks.isHeld('ecms-auth-refresh')).toBe(true);
    expect(locks.waitingFor('ecms-auth-refresh')).toBe(1);
    expect(order).toEqual(['a']);
    first.resolve();
    await expect(Promise.all([a, b])).resolves.toEqual(['a', 'b']);
    expect(order).toEqual(['a', 'a done', 'b']);
    expect(locks.isHeld('ecms-auth-refresh')).toBe(false);
  });

  it('lets shared holders in together, and an exclusive one after them', async () => {
    const locks = new FakeLocks();
    const gate = deferred();
    const held: string[] = [];
    const one = locks.request('x', { mode: 'shared' }, async () => {
      held.push('one');
      await gate.promise;
    });
    const two = locks.request('x', { mode: 'shared' }, () => {
      held.push('two');
    });
    const three = locks.request('x', () => {
      held.push('three');
    });
    await Promise.resolve();
    expect(held).toEqual(['one', 'two']);
    gate.resolve();
    await Promise.all([one, two, three]);
    expect(held).toEqual(['one', 'two', 'three']);
  });

  it('answers ifAvailable with null while the lock is taken', async () => {
    const locks = new FakeLocks();
    const gate = deferred();
    const holding = locks.request('x', () => gate.promise);
    await expect(locks.request('x', { ifAvailable: true }, (lock) => lock)).resolves.toBeNull();
    gate.resolve();
    await holding;
    await expect(
      locks.request('x', { ifAvailable: true }, (lock) => lock?.name ?? null),
    ).resolves.toBe('x');
  });

  it('gives up a wait when its signal aborts, and releases a lock whose callback throws', async () => {
    const locks = new FakeLocks();
    const gate = deferred();
    const holding = locks.request('x', () => gate.promise);
    const controller = new AbortController();
    const waiting = locks.request('x', { signal: controller.signal }, () => 'never');
    controller.abort();
    await expect(waiting).rejects.toThrow();
    expect(locks.waitingFor('x')).toBe(0);
    gate.resolve();
    await holding;

    await expect(
      locks.request('x', () => {
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
    expect(locks.isHeld('x')).toBe(false);
  });

  it('refuses every request when told to, and records each one', async () => {
    const locks = new FakeLocks();
    locks.refuse = true;
    await expect(locks.request('x', () => 'never')).rejects.toMatchObject({
      name: 'SecurityError',
    });
    expect(locks.requests).toEqual([{ name: 'x', options: {} }]);
  });
});

describe('FakeStorage', () => {
  it('keeps strings by key, and throws on a write while full', () => {
    const storage = new FakeStorage();
    storage.setItem('ecms.theme', 'dark');
    storage.setItem('ecms.locale', 'ar');
    expect(storage.length).toBe(2);
    expect(storage.key(0)).toBe('ecms.theme');
    expect(storage.key(5)).toBeNull();
    expect(storage.getItem('missing')).toBeNull();
    storage.removeItem('ecms.theme');
    expect(storage.snapshot()).toEqual({ 'ecms.locale': 'ar' });
    storage.full = true;
    expect(() => storage.setItem('a', 'b')).toThrow(DOMException);
    storage.clear();
    expect(storage.length).toBe(0);
  });
});

describe('fakeCredentialsGet', () => {
  it('answers in order, records the options, and refuses when nothing is queued', async () => {
    const credentials = fakeCredentialsGet();
    const prfFirst = new Uint8Array(32).fill(9).buffer;
    credentials.answer(
      fakePasskeyCredential({ id: 'Y3JlZA', userHandle: new ArrayBuffer(32), prfFirst }),
    );
    credentials.refuse('AbortError');
    const options: CredentialRequestOptions = {
      publicKey: { challenge: new Uint8Array(32), userVerification: 'required' },
    };
    const answer = (await credentials.get(options)) as PublicKeyCredential;
    expect(answer.id).toBe('Y3JlZA');
    expect(answer.getClientExtensionResults().prf?.results?.first).toBe(prfFirst);
    await expect(credentials.get()).rejects.toMatchObject({ name: 'AbortError' });
    await expect(credentials.get()).rejects.toMatchObject({ name: 'NotAllowedError' });
    expect(credentials.calls).toEqual([options, {}, {}]);
  });

  it('an answer with no PRF result has no prf extension', () => {
    const credential = fakePasskeyCredential({ id: 'Y3JlZA', userHandle: null, prfFirst: null });
    expect((credential as PublicKeyCredential).getClientExtensionResults()).toEqual({});
  });
});

describe('fakeMatchMedia', () => {
  it('answers from its table and tells listeners of a change', () => {
    const media = fakeMatchMedia({ '(pointer: coarse)': true });
    const list = media.matchMedia('(pointer: coarse)');
    expect(list.matches).toBe(true);
    expect(media.matchMedia('(display-mode: standalone)').matches).toBe(false);
    const seen: boolean[] = [];
    list.addEventListener('change', (event) => seen.push(event.matches));
    media.set('(pointer: coarse)', false);
    expect(list.matches).toBe(false);
    expect(seen).toEqual([false]);
  });
});
