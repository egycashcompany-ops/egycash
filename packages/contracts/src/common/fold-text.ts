// Matching text the way an Arabic typist actually types it.
//
// Arabic has several ways to write the same word: hamza forms (أ إ آ ا), final ya vs alef maqsura
// (ي ى), ta marbuta vs ha (ة ه), and optional diacritics nobody types when searching. A filter that
// compares raw strings finds nothing for "الاسماعيليه" when the catalog says "الإسماعيلية", and the
// user concludes the list is broken.
//
// Shared so every search box in the app, and what tells the pound from the dollar, agree on what
// "matches" means — one definition, not one per control. Digits fold too: «١٥٠» and «150» are the same number whichever keyboard typed it.
import { asciiDigits } from './value-objects.js';

export const foldText = (value: string): string =>
  asciiDigits(value)
    .trim()
    .toLowerCase()
    .replace(/[ً-ْٰ]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/[^\p{L}\p{N} ]/gu, '');
