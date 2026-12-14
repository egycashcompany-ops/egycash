// Field-level rules for personal data, written once and used by both sides: the browser turns
// them into on-blur feedback, the API turns them into schema refinements. A rule that lives only
// in the form is decoration — the same predicate has to be what the server enforces.
//
// Each rule is a plain predicate over a TRIMMED, non-empty string. Whether a field is required is
// the schema's business, not the rule's, so an empty value is never this file's concern.
import { z } from 'zod';
import { validBeforeTransform } from './zod-compat.js';
import { asciiDigits } from './value-objects.js';

// ── Names ───────────────────────────────────────────────────────────────────
// The Arabic range is deliberately assembled from letter/diacritic blocks rather than the whole
// ؀-ۿ block, because that block also contains the Arabic-Indic digits ٠-٩ — and a name
// with digits in it is exactly what this rule exists to reject.
const ARABIC_LETTERS = '\\u0621-\\u0652\\u0670-\\u06D3'; // hamza→sukun, superscript alef→ye barree
const NAME_PUNCTUATION = " '\\u2019.\\-";

export const ARABIC_NAME_RE = new RegExp(`^[${ARABIC_LETTERS}${NAME_PUNCTUATION}]+$`);
export const ENGLISH_NAME_RE = new RegExp(`^[A-Za-z${NAME_PUNCTUATION}]+$`);

/** Arabic letters only — no digits (Arabic or Latin), no Latin letters. */
export const isArabicName = (value: string): boolean => ARABIC_NAME_RE.test(value.trim());
/** Latin letters only — no digits, no Arabic. */
export const isEnglishName = (value: string): boolean => ENGLISH_NAME_RE.test(value.trim());

/**
 * Tokens that bind to the word AFTER them to form ONE name part.
 *
 * Without these, counting parts by counting spaces is wrong in both directions: «عبد الرحمن محمد
 * علي حسن» is five words and four parts, while «محمد عبد الله علي» is four words and three. An
 * Egyptian quadruple name is four PARTS — the person, the father, the grandfather, the family —
 * and compound parts are ordinary, not exceptional.
 */
const NAME_BINDERS = new Set(['عبد', 'أبو', 'ابو', 'أبا', 'ابا', 'ابن', 'بن', 'آل']);

/**
 * Tokens that bind to the word BEFORE them — the other half of the same rule: «نور الدين», «فتح
 * الله», «زين العابدين», «سيف الإسلام» are each ONE part. («عبد الله» is already one by the binder
 * above.)
 */
const NAME_SUFFIX_BINDERS = new Set(['الدين', 'الله', 'الإسلام', 'الاسلام', 'العابدين']);

/**
 * A full name split into its PARTS — person, father, grandfather, family — with a compound part
 * kept whole. The one tokenizer every name rule below reads, so they cannot disagree on what a
 * part is.
 */
export const nameParts = (value: string): string[] => {
  const tokens = value.trim().split(/\s+/).filter((t) => t.length > 0);
  const parts: string[] = [];
  for (let i = 0; i < tokens.length; i += 1) {
    let part = tokens[i] as string;
    // A binder swallows the word that follows it — but never the last word, or a trailing «عبد»
    // would count as a part that has no name attached to it.
    if (NAME_BINDERS.has(part) && i + 1 < tokens.length) {
      i += 1;
      part = `${part} ${tokens[i] as string}`;
    }
    while (i + 1 < tokens.length && NAME_SUFFIX_BINDERS.has(tokens[i + 1] as string)) {
      i += 1;
      part = `${part} ${tokens[i] as string}`;
    }
    parts.push(part);
  }
  return parts;
};

/**
 * How many name PARTS a full name carries.
 *
 * A HEURISTIC, and used only to advise (never to reject): the binder lists cannot be complete, and
 * a name it counts short is still a name somebody is entitled to. Callers warn on the result; none
 * of them refuse a save because of it.
 */
export const countNameParts = (value: string): number => nameParts(value).length;

/**
 * The first `count` PARTS of a name — «الاسم الثلاثي» for three — compound parts kept whole:
 * «محمد عبد الله علي حسن» gives «محمد عبد الله علي», never «محمد عبد الله». A shorter name is
 * returned whole.
 */
export const leadingNameParts = (value: string, count: number): string =>
  nameParts(value).slice(0, count).join(' ');

/** The Egyptian convention every official form is filled in with: person, father, grandfather, family. */
export const QUADRUPLE_NAME_PARTS = 4;

export const isQuadrupleName = (value: string): boolean =>
  countNameParts(value) >= QUADRUPLE_NAME_PARTS;

// ── A full name, as a login profile stores it ────────────────────────────────
//
// An employee record holds ONE full name per language; a login profile holds a first name and a
// last name. Somewhere that gap has to be crossed, and it was being crossed in two places at once:
// the server derived the two parts when it auto-provisions an account at hire, and the manual
// "create login" dialog asked a human to retype them into four empty boxes — for a person whose
// name the system already knew. Two answers to one question, and only one of them was ever right.
//
// So the rule lives here, once, and both sides read it.

/**
 * The FIRST part of a name, and everything after it.
 *
 * Deliberately simpler than `countNameParts`: that one advises on whether a name is quadruple and
 * has to understand compound parts to do it. This one only has to answer "what does this person go
 * by, and what is the rest" — the first word and the remainder — which no binder rule changes.
 *
 * A single-word name repeats itself rather than leaving the last name empty, because the profile
 * requires both and half a name is not an improvement on a repeated one.
 */
export const splitFullName = (full: string): { first: string; last: string } => {
  const parts = full.trim().split(/\s+/).filter((part) => part !== '');
  const first = parts[0] ?? full.trim();
  return { first, last: parts.slice(1).join(' ') || first };
};

/**
 * The `firstName` / `lastName` pair a login profile carries, derived from an employee's full names.
 *
 * The English side falls back to the ARABIC name when the record has no English one. That looks
 * odd written down and is right in practice: the profile requires both languages, most records
 * carry only the Arabic name, and a profile that says «محمد» under English is readable — where an
 * empty one is a form that cannot be submitted at all.
 */
export const loginProfileNames = (
  fullNameAr: string,
  fullNameEn: string | null,
): { firstName: { ar: string; en: string }; lastName: { ar: string; en: string } } => {
  const ar = splitFullName(fullNameAr);
  const en = splitFullName(fullNameEn ?? fullNameAr);
  return {
    firstName: { ar: ar.first, en: en.first },
    lastName: { ar: ar.last, en: en.last },
  };
};

// ── Email ───────────────────────────────────────────────────────────────────
// One `@`, a dotted domain, ASCII only. Stricter than `z.string().email()`, which accepts a
// dotless domain like `a@b` — valid by the RFC, never valid as a contact address on a job form.
export const EMAIL_RE = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}$/;
export const isEmail = (value: string): boolean => EMAIL_RE.test(value.trim());

// ── Postal code ─────────────────────────────────────────────────────────────
/** Egypt Post codes are exactly five digits — typed in either script, stored in ASCII. */
export const POSTAL_CODE_RE = /^\d{5}$/;
export const isPostalCode = (value: string): boolean =>
  POSTAL_CODE_RE.test(asciiDigits(value.trim()));

// ── Religion ────────────────────────────────────────────────────────────────
// Stored in Arabic, which is what the National-ID card carries and what the OCR reads back, so a
// scanned card and a hand-picked value are the same string rather than two encodings of it.
export const RELIGIONS = ['مسلم', 'مسيحي'] as const;
export type Religion = (typeof RELIGIONS)[number];

/** Fold the spellings a card/OCR produces onto the catalog value; undefined when unrecognised. */
export const normalizeReligion = (value: string): Religion | undefined => {
  const v = value.trim().replace(/[ً-ْ]/g, ''); // drop harakat
  if (v.startsWith('مسلم')) return 'مسلم'; // مسلم / مسلمة
  if (v.startsWith('مسيح')) return 'مسيحي'; // مسيحي / مسيحى / مسيحية
  return undefined;
};

// ── Nationality ─────────────────────────────────────────────────────────────
/** Stored canonically in English; the UI renders the Arabic label. */
export const NATIONALITY_EGYPTIAN = 'Egyptian';
export const NATIONALITY_LABELS: Readonly<Record<string, { ar: string; en: string }>> = {
  Egyptian: { ar: 'مصري', en: 'Egyptian' },
};

// ── Zod refinements ─────────────────────────────────────────────────────────
// Named messages, so an API failure names the same rule the field showed.

export const arabicName = (schema: z.ZodString): z.ZodString =>
  schema.refine((v) => v.trim() === '' || isArabicName(v), {
    message: 'must contain Arabic letters only',
  });

export const englishName = (schema: z.ZodString): z.ZodString =>
  schema.refine((v) => v.trim() === '' || isEnglishName(v), {
    message: 'must contain Latin letters only',
  });

export const PostalCodeSchema = z
  .string()
  .check(validBeforeTransform())
  .transform((v) => asciiDigits(v.trim()))
  .refine((v) => isPostalCode(v), { message: 'must be a 5-digit Egyptian postal code' });

export const EmailSchema = z.string().refine((v) => isEmail(v), { message: 'invalid email' });
