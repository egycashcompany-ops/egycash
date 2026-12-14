// The specs' way to read the app as a reader who chose particular digits («الأرقام»).
//
// Not a spec, so it can be shared between specs; nothing in the app imports it. The shared
// formatters read the digits from the APP's store at call time (`currentDigits`), so this sets them
// there — a spec that renders with a store of its own still formats in the digits set here, which
// is exactly what the app does (one store, one reader).
//
// Latin (`latn`) is the default for every reader; a spec that means the Arabic-Indic reader says
// so with `withReaderDigits('arab', …)`, and the store is put back however the callback ends.
import { type DigitSystem } from '@ecms/contracts';
import { store } from '../../store';
import { setDigits } from '../../store/digitsSlice';

/** Run `run` with the reader's digits set to `system`, then put back what was there. */
export const withReaderDigits = <T>(system: DigitSystem, run: () => T): T => {
  const before = store.getState().digits.system;
  store.dispatch(setDigits(system));
  try {
    return run();
  } finally {
    store.dispatch(setDigits(before));
  }
};

/** The same for an async callback: the digits stay set until its promise settles. */
export const withReaderDigitsAsync = async <T>(
  system: DigitSystem,
  run: () => Promise<T>,
): Promise<T> => {
  const before = store.getState().digits.system;
  store.dispatch(setDigits(system));
  try {
    return await run();
  } finally {
    store.dispatch(setDigits(before));
  }
};

/**
 * Set the reader's digits for a whole block of tests; call the returned function to put back what
 * was there (`beforeAll(() => { restore = setReaderDigits('arab'); })`, `afterAll(() => restore())`).
 */
export const setReaderDigits = (system: DigitSystem): (() => void) => {
  const before = store.getState().digits.system;
  store.dispatch(setDigits(system));
  return () => {
    store.dispatch(setDigits(before));
  };
};

/** An Arabic-Indic digit, the Arabic decimal or thousands mark, or «٪» — what a file never holds. */
export const ARABIC_INDIC_FIGURE = /[٠-٩٫٬٪]/u;

/**
 * A file the browser makes, built twice: once for the default reader, once for a reader who chose
 * Arabic-Indic. A file is Latin for everyone, whoever makes it (the owner's answer C of
 * 8 December 2026), so a writer's spec expects the two to be equal and the second to hold no
 * {@link ARABIC_INDIC_FIGURE}.
 */
export const builtForBothReaders = <T>(build: () => T): { latin: T; arabic: T } => ({
  latin: withReaderDigits('latn', build),
  arabic: withReaderDigits('arab', build),
});
