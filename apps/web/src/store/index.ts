import { configureStore } from '@reduxjs/toolkit';
import { useDispatch, useSelector, type TypedUseSelectorHook } from 'react-redux';
import { authSlice } from './authSlice';
import { DIGITS_STORAGE_KEY, digitsSlice } from './digitsSlice';
import { localeSlice } from './localeSlice';
import { uiSlice } from './uiSlice';

export const store = configureStore({
  reducer: {
    auth: authSlice.reducer,
    locale: localeSlice.reducer,
    ui: uiSlice.reducer,
    digits: digitsSlice.reducer,
  },
});

export type RootState = ReturnType<typeof store.getState>;
export type AppDispatch = typeof store.dispatch;
export const useAppDispatch: () => AppDispatch = useDispatch;
export const useAppSelector: TypedUseSelectorHook<RootState> = useSelector;

// Best-effort persistence of client preferences (theme + locale + digits). The access token is
// never persisted (ADR-006); only these three UI choices are.
const persist = (key: string, value: string): void => {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(key, value);
  } catch {
    // storage may be unavailable (private mode) — preference is best-effort
    return;
  }
};

let lastTheme = store.getState().ui.theme;
let lastLocale = store.getState().locale.locale;
let lastDigits = store.getState().digits.system;
store.subscribe(() => {
  const state = store.getState();
  if (state.ui.theme !== lastTheme) {
    lastTheme = state.ui.theme;
    persist('ecms.theme', lastTheme);
  }
  if (state.locale.locale !== lastLocale) {
    lastLocale = state.locale.locale;
    persist('ecms.locale', lastLocale);
  }
  if (state.digits.system !== lastDigits) {
    lastDigits = state.digits.system;
    persist(DIGITS_STORAGE_KEY, lastDigits);
  }
});
