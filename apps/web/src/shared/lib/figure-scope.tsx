// «الأرقام» inside a React tree: where the reader's digits apply, and where they do not.
//
// The reader's choice — Latin by default, Arabic-Indic on request — governs every count, page
// number and badge the Arabic interface writes, but the Fleet module («الحركة») is Latin whatever
// the reader chose (the owner's decisions of 8 December 2026). Fleet's pages render shared
// components too — the pickers' count badges, the table's sort order, the pager, `bulk.selected`
// — so a shared component cannot tell from its own props which rule it is under. This scope tells
// it: Fleet's routes wrap every page in `<LatinFigures>`, and `useT` (the catalogue's number
// params) and `useReaderNumeral` read it. Outside the scope they follow the reader.
//
// A file the browser makes is a different matter, and not React's: it is built inside
// `withLatinFigures` (`format.ts`), which every helper honours.
import { createContext, useContext, useSyncExternalStore, type ReactNode } from 'react';
import { ReactReduxContext } from 'react-redux';
import { type DigitSystem, type Locale } from '@ecms/contracts';
import { store as appStore } from '../../store';
import { toReaderNumeral } from './format';

/** `'latn'` inside `<LatinFigures>`; `undefined` = the reader's own digits, read at call time. */
const FigureDigitsContext = createContext<DigitSystem | undefined>(undefined);

/** Everything rendered inside writes Latin figures, whatever the reader chose — Fleet's pages. */
export const LatinFigures = ({ children }: { children: ReactNode }): JSX.Element => (
  <FigureDigitsContext.Provider value="latn">{children}</FigureDigitsContext.Provider>
);

/** `'latn'` inside `<LatinFigures>`, else `undefined` (the reader's digits, read at call time). */
export const useFigureDigits = (): DigitSystem | undefined => useContext(FigureDigitsContext);

/**
 * The interface language, from the store the component is rendered under — or the app's own when
 * there is none: a shared table that never asked for a translation could be rendered without one,
 * and must not start to need one for its sort-order number.
 */
const useInterfaceLocale = (): Locale => {
  const context = useContext(ReactReduxContext);
  const source = context?.store ?? appStore;
  const read = (): Locale =>
    (source.getState() as { locale?: { locale?: Locale } }).locale?.locale ??
    appStore.getState().locale.locale;
  return useSyncExternalStore(source.subscribe, read, read);
};

/**
 * A count in the reader's digits, or Latin inside `<LatinFigures>` — for the shared and platform
 * components (a pager, a badge, a count) that Fleet may render as well as every other module.
 * Shape only: `toReaderNumeral`, never grouped.
 */
export const useReaderNumeral = (): ((value: number) => string) => {
  const locale = useInterfaceLocale();
  const digits = useFigureDigits();
  return (value: number) => toReaderNumeral(value, locale, digits);
};
