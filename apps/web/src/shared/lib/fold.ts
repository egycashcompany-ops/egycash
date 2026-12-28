// Matching text the way an Arabic typist actually types it: hamza forms, final ya and ta marbuta,
// diacritics and Arabic digits folded. The fold itself is `foldText` in `@ecms/contracts`.
import { foldText as fold } from '@ecms/contracts';

export { fold };

/** Does `haystack` contain `query`, both folded? An empty query matches everything. */
export const foldIncludes = (haystack: string, query: string): boolean => {
  const q = fold(query);
  return q === '' || fold(haystack).includes(q);
};
