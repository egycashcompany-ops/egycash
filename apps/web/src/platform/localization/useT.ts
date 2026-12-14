import { useAppSelector } from '../../store';
import { useFigureDigits } from '../../shared/lib/figure-scope';
import { translate } from './i18n';

/**
 * Translator bound to the current locale, with optional `{{name}}` interpolation. A number param
 * is written in the reader's digits — or Latin inside `<LatinFigures>` (Fleet's pages); a string
 * param as it is (`translate`).
 */
export const useT = (): ((key: string, params?: Record<string, string | number>) => string) => {
  const locale = useAppSelector((state) => state.locale.locale);
  const digits = useFigureDigits();
  return (key: string, params?: Record<string, string | number>) =>
    translate(locale, key, params, digits);
};
