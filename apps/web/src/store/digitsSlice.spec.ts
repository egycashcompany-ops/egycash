// «الأرقام» in the client store: where the first paint gets the reader's digits from before the
// account has answered, and what is kept for the next visit.
//
// Latin (`latn`) unless this browser holds exactly `arab`: nothing stored, junk, or storage that
// throws all read as Latin, the owner's default for every reader.
import { afterEach, describe, expect, it, vi } from 'vitest';

/** A `localStorage` holding `entries`; `setItem` records what the store writes back. */
const storageWith = (entries: Record<string, string>): Storage => {
  const data = new Map(Object.entries(entries));
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (key: string) => data.get(key) ?? null,
    key: (index: number) => [...data.keys()][index] ?? null,
    removeItem: (key: string) => {
      data.delete(key);
    },
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
  };
};

/** The slice and the app's store, loaded fresh against whatever `localStorage` is now. */
const loadFresh = async () => {
  vi.resetModules();
  const slice = await import('./digitsSlice');
  const { store } = await import('./index');
  return { ...slice, store };
};

/** The slice alone, loaded fresh — its first value is read when the module loads. */
const loadSlice = async () => {
  vi.resetModules();
  return import('./digitsSlice');
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe('the first value', () => {
  it('is Latin with no storage at all (the specs, a locked-down browser)', async () => {
    vi.stubGlobal('localStorage', undefined);
    const { readStoredDigits, store } = await loadFresh();
    expect(readStoredDigits()).toBe('latn');
    expect(store.getState().digits.system).toBe('latn');
  });

  it('is Latin with nothing stored', async () => {
    vi.stubGlobal('localStorage', storageWith({}));
    const { store } = await loadFresh();
    expect(store.getState().digits.system).toBe('latn');
  });

  it('is what this browser kept, when it kept Arabic-Indic', async () => {
    vi.stubGlobal('localStorage', storageWith({ 'ecms.digits': 'arab' }));
    const { store } = await loadFresh();
    expect(store.getState().digits.system).toBe('arab');
  });

  it.each(['', 'ARAB', 'arabic', 'deva', '١'])('is Latin for a stored %j', async (junk) => {
    vi.stubGlobal('localStorage', storageWith({ 'ecms.digits': junk }));
    const { store } = await loadFresh();
    expect(store.getState().digits.system).toBe('latn');
  });

  it('is Latin when reading storage throws (private mode)', async () => {
    vi.stubGlobal('localStorage', {
      ...storageWith({}),
      getItem: () => {
        throw new Error('SecurityError');
      },
    });
    const { digitsSlice, readStoredDigits } = await loadSlice();
    expect(readStoredDigits()).toBe('latn');
    expect(digitsSlice.getInitialState().system).toBe('latn');
  });
});

describe('a change', () => {
  it('is kept in this browser for the next visit, both ways', async () => {
    const storage = storageWith({});
    vi.stubGlobal('localStorage', storage);
    const { setDigits, selectDigits, store } = await loadFresh();

    store.dispatch(setDigits('arab'));
    expect(selectDigits(store.getState())).toBe('arab');
    expect(storage.getItem('ecms.digits')).toBe('arab');

    store.dispatch(setDigits('latn'));
    expect(selectDigits(store.getState())).toBe('latn');
    expect(storage.getItem('ecms.digits')).toBe('latn');
  });

  it('leaves the language and the colour scheme where they were', async () => {
    const storage = storageWith({ 'ecms.locale': 'en', 'ecms.theme': 'dark' });
    vi.stubGlobal('localStorage', storage);
    const { setDigits, store } = await loadFresh();
    store.dispatch(setDigits('arab'));
    expect(store.getState().locale.locale).toBe('en');
    expect(store.getState().ui.theme).toBe('dark');
    expect(storage.getItem('ecms.locale')).toBe('en');
    expect(storage.getItem('ecms.theme')).toBe('dark');
  });
});
