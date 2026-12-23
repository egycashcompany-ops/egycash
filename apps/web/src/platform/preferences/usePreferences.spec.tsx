// One way to change a preference (`usePreferences`): applied at once, then asked of the account —
// and put back when the account refuses.
//
// The put-back is the part a screen cannot show without a server: a refused save that left the
// local value in place would keep the screen (and `ecms.digits`, `ecms.theme`, `ecms.locale`) in a
// preference the account never stored — during a rolling deploy, an older API refuses the unknown
// `digits` field with a 400. This suite has no DOM, so the hook is rendered once with
// `renderToStaticMarkup` to take its `save`, and the save is then called against a real store.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { type MeDto, type UpdateMyPreferences } from '@ecms/contracts';
import { authSlice } from '../../store/authSlice';
import { digitsSlice } from '../../store/digitsSlice';
import { localeSlice } from '../../store/localeSlice';
import { uiSlice } from '../../store/uiSlice';
import { toast } from '../../shared/ui/toast/toast-store';
import { updateMyPreferencesRequest } from '../auth/api';
import { usePreferences, type PreferencesApi } from './usePreferences';

vi.mock('../auth/api', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  updateMyPreferencesRequest: vi.fn(),
}));

const request = vi.mocked(updateMyPreferencesRequest);

const ME = {
  id: 'u-1',
  locale: 'ar',
  navLayout: 'launchpad',
  theme: 'system',
  digits: 'latn',
  permissions: {},
} as unknown as MeDto;

const makeStore = (me: MeDto | null) =>
  configureStore({
    reducer: {
      locale: localeSlice.reducer,
      ui: uiSlice.reducer,
      auth: authSlice.reducer,
      digits: digitsSlice.reducer,
    },
    preloadedState: {
      locale: { locale: 'ar' as const, dir: 'rtl' as const },
      ui: { theme: 'system' as const, sidebarOpen: false },
      digits: { system: 'latn' as const },
      auth: {
        me,
        status: me === null ? ('signedOut' as const) : ('signedIn' as const),
      },
    },
  });

type Store = ReturnType<typeof makeStore>;

/** The hook's `save`, as a control on the page would hold it. */
const saveOf = (store: Store): PreferencesApi['save'] => {
  let api: PreferencesApi | null = null;
  const Probe = (): null => {
    api = usePreferences();
    return null;
  };
  renderToStaticMarkup(
    <Provider store={store}>
      <Probe />
    </Provider>,
  );
  if (api === null) throw new Error('the hook did not render');
  return (api as PreferencesApi).save;
};

/** What the three client-side preferences read now. */
const local = (store: Store) => ({
  locale: store.getState().locale.locale,
  theme: store.getState().ui.theme,
  digits: store.getState().digits.system,
});

/** Let the request's promise settle and its handlers run. */
const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

afterEach(() => {
  request.mockReset();
  vi.resetAllMocks().restoreAllMocks();
});

describe('a preference saved by the reader', () => {
  it.each<[string, UpdateMyPreferences, ReturnType<typeof local>]>([
    ['the digits', { digits: 'arab' }, { locale: 'ar', theme: 'system', digits: 'arab' }],
    ['the theme', { theme: 'dark' }, { locale: 'ar', theme: 'dark', digits: 'latn' }],
    ['the language', { locale: 'en' }, { locale: 'en', theme: 'system', digits: 'latn' }],
  ])(
    '%s: applied at once, and put back — with a toast — when the account refuses',
    async (_, next, applied) => {
      const store = makeStore(ME);
      const error = vi.spyOn(toast, 'error').mockReturnValue('t-1');
      request.mockRejectedValue(new Error('refused'));

      saveOf(store)(next);
      expect(local(store)).toEqual(applied);
      expect(request).toHaveBeenCalledWith(next);

      await settle();
      expect(local(store)).toEqual({ locale: 'ar', theme: 'system', digits: 'latn' });
      expect(error).toHaveBeenCalledTimes(1);
    },
  );

  it('keeps the digits and takes the account back when the save is stored', async () => {
    const store = makeStore(ME);
    const error = vi.spyOn(toast, 'error').mockReturnValue('t-1');
    request.mockResolvedValue({ ...ME, digits: 'arab' });

    saveOf(store)({ digits: 'arab' });
    await settle();
    expect(local(store).digits).toBe('arab');
    expect(store.getState().auth.me?.digits).toBe('arab');
    expect(error).not.toHaveBeenCalled();
  });

  it('before sign-in, changes this browser only and asks no account', () => {
    const store = makeStore(null);
    saveOf(store)({ digits: 'arab' });
    expect(local(store).digits).toBe('arab');
    expect(request).not.toHaveBeenCalled();
  });
});
