// How the module's registers search: what was typed, in either language, and the same folded, so that
// «اكتوبر» finds «أكتوبر». Null when nothing is left to look for.
import { foldName } from '@ecms/contracts';
import { registerSearchPattern } from '../../../shared/utils/register-search';

/** The `$or` a stored list filters on: its typed `paths`, and its `nameKey` by the list's own fold. */
export const searchClause = (
  typed: string | undefined,
  fold: (name: string) => string,
  paths: readonly string[],
): Record<string, RegExp>[] | null => {
  const asTyped = typed === undefined ? null : registerSearchPattern(typed);
  if (typed === undefined || asTyped === null) return null;
  const folded = registerSearchPattern(fold(typed));
  return [
    ...paths.map((path) => ({ [path]: asTyped })),
    ...(folded === null ? [] : [{ nameKey: folded }]),
  ];
};

/** The same question of a row read whole from another module, which keeps no folded name. */
export const searchMatcher = (
  typed: string | undefined,
): ((texts: readonly (string | null)[]) => boolean) => {
  const asTyped = typed === undefined ? null : registerSearchPattern(typed);
  if (typed === undefined || asTyped === null) return () => true;
  const folded = foldName(typed);
  return (texts) =>
    texts.some(
      (text) =>
        text !== null && (asTyped.test(text) || (folded !== '' && foldName(text).includes(folded))),
    );
};
