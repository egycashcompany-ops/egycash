// Comparing two Arabic names typed by different people on different days. PURE.
//
// Spelling is folded first (`normalizeArabic`), then the two habits that split one name two ways:
// a space inside a compound («عبد الله» / «عبدالله», «نور الدين» / «نورالدين») and a dropped hamza
// («علاء» / «علا»). What is left is compared word by word. One name may stop earlier than the other
// — people give four names one day and five the next — but never before the fourth word: three
// names in common is a family, not a person.
import { type NameMatch } from '@ecms/contracts';
import { normalizeArabic } from '../../shared/arabic';

const JOINS_NEXT = new Set(['عبد', 'ابو']);
const JOINS_PREVIOUS = new Set(['الله', 'الدين']);
const MIN_SHARED_WORDS = 4;

export const nameWords = (name: string): string[] => {
  const raw = normalizeArabic(name)
    .replace(/ء/g, '')
    .split(/[^\p{L}]+/u)
    .filter((word) => word !== '');
  const words: string[] = [];
  let joinNext = false;
  for (const word of raw) {
    const last = words.length - 1;
    if (last >= 0 && (joinNext || JOINS_PREVIOUS.has(word))) words[last] = `${words[last]}${word}`;
    else words.push(word);
    joinNext = JOINS_NEXT.has(word);
  }
  return words;
};

/** The whole name, folded. */
export const nameKey = (name: string): string => nameWords(name).join(' ');

/** What two matching names always share — the key both sides are looked up by. */
export const nameLookupKey = (name: string): string =>
  nameWords(name).slice(0, MIN_SHARED_WORDS).join(' ');

export const matchNames = (a: string, b: string): NameMatch | null => {
  const [left, right] = [nameWords(a), nameWords(b)];
  // One word is a first name; it says nothing about who this is.
  if (left.length < 2 || right.length < 2) return null;
  const shared = Math.min(left.length, right.length);
  for (let i = 0; i < shared; i += 1) if (left[i] !== right[i]) return null;
  if (left.length === right.length) return 'fullName';
  return shared >= MIN_SHARED_WORDS ? 'firstNames' : null;
};
