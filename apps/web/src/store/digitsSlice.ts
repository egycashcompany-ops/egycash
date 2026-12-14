// «الأرقام» — how the reader's figures are written in the Arabic UI (the owner's decision of
// 8 December 2026): Latin digits (`latn`, 0123456789) by default, Arabic-Indic (`arab`,
// ٠١٢٣٤٥٦٧٨٩) on request. Mirrored from the account (`me.digits`) like the theme and the language,
// and kept in `localStorage` (best-effort) so the first paint and the screens before sign-in use
// the last choice. It is its own slice, not a field of `locale` or `ui`, so the many test stores
// that preload those two slices keep their shape.
//
// The shared formatters (`shared/lib/format`) read it at call time; money amounts and the Fleet
// module never do — they are Latin whatever this says.
import { createSlice, type PayloadAction } from '@reduxjs/toolkit';
import { type DigitSystem } from '@ecms/contracts';

export const DIGITS_STORAGE_KEY = 'ecms.digits';

export interface DigitsState {
  system: DigitSystem;
}

/** Anything but a known value — absent, junk, unreadable storage — reads as Latin, the default. */
export const readStoredDigits = (): DigitSystem => {
  try {
    const stored =
      typeof localStorage === 'undefined' ? null : localStorage.getItem(DIGITS_STORAGE_KEY);
    return stored === 'arab' ? 'arab' : 'latn';
  } catch {
    return 'latn';
  }
};

const initialState: DigitsState = { system: readStoredDigits() };

export const digitsSlice = createSlice({
  name: 'digits',
  initialState,
  reducers: {
    setDigits(state, action: PayloadAction<DigitSystem>) {
      state.system = action.payload;
    },
  },
});

export const { setDigits } = digitsSlice.actions;

/** The reader's digits, from any store that carries the slice. */
export const selectDigits = (state: { digits: DigitsState }): DigitSystem => state.digits.system;
