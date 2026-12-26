// Secret and personal-data scanning as a CI stop (Security Architecture §4, "Secrets leakage").
//
// It began as a credential scan: every tracked file matched against the shapes real credentials
// have. That gate could not see what actually leaked from this repository in 2026: fuel-card
// numbers and PINs, drivers' phones, SIM serials and scans, committed as go-live data, copied into
// specs and docs, named in file names and quoted in commit messages. So it now looks for three
// things, and it reads more than the tip:
//
// 1. CREDENTIALS — the high-confidence shapes below (a private key block, an AWS key id, a
//    connection string carrying a password …). The one loose rule, a URL with `user:password@`, is
//    validated against the obvious placeholders.
//
// 2. PERSONAL AND COMPANY DATA, after the digits are NORMALISED: Arabic-Indic and Persian digits
//    become ASCII, and a space or a dash between two digits is dropped, so «٠١٠ ٠٠٠٠ ٠٠١٢» and
//    `5480-1234-…` are read as the one number they are. A dated `2026-10-04` keeps its dashes.
//    Groups written with dots, underscores or brackets (`(010) 0000-0012`, `010.0000.0012`,
//    `card_5480_1234_…`) are read joined too when the joined number has 10–20 digits — but never a
//    decimal (one dot) or an IPv4 address (four groups of at most three digits).
//      card-number   16 digits.
//      pin-field     a `password`, `pin`, `passcode` or «الرقم السري» key holding 4–8 digits —
//                    after `:`, `=`, `==`/`===`/`!==`, or as `expect(card.pin).toBe('…')`.
//      mobile        an Egyptian mobile — 01[0125] + 8 digits, also as +20 / 0020 / without the 0.
//      national-id   14 digits the national-ID validator would accept (century, date, governorate).
//      sim-serial    19–20 digits starting 89 (an ICCID).
//    Each is a finding only OUTSIDE its reserved synthetic shape (below). Nothing found is ever
//    printed — not a digit of it, not a hash of it: a public repository's CI log is public too.
//    The log names the rule, the file and the line, and a run of six or more digits in a printed
//    path is shown as `<N digits>`.
//
// 3. PATHS that must never be tracked, whatever they hold: anything under `apps/api/assets/` or in
//    a `*-go-live/` folder, the agents' `.wip-notes/`, an owner's file — sheets (`xlsx`, `csv`,
//    `ods` …), documents (`docx`, `pptx`, `odt`, `rtf` …), mail (`msg`, `eml`, `pst`), archives
//    (`zip`, `rar`, `7z`, `tar`, `gz` …) and database exports (`bson`, `sql`, `rdb`, `sqlite`,
//    `db`, mongodump `archive`, `dump`, `parquet`, `mdb` …) —, any FILE NAME with 11 or more
//    consecutive digits (a card or a phone used as a name), an image, SVG or PDF that is not one of
//    the approved files (or in the generated OCR fixtures), the signed ID-card artwork under any
//    name (by its git object id), `.env` files and key files.
//
// RESERVED SYNTHETIC SHAPES — the only values a spec, fixture, comment, document or commit message
// may use for these kinds of data (the remediation plan, PR-1 §2.4):
//   card number   the issuer's public 9-digit prefix + `000000` + one index digit (16 digits)
//   PIN           `0000`
//   mobile        `0100000` + 4 digits (also written +20 / 0020 / without the leading 0)
//   SIM serial    `8920` + a block of at least ten zeros + an index of up to five digits, 19–20
//                 digits in all
//   national ID   `2` `900101` GG `000` S K — born 1990-01-01, any governorate code the validator
//                 knows (`EGYPT_GOVERNORATE_CODES`), serial `000S`; e.g. `29001010100001`
//                 (Cairo, serial 0000, check digit 1)
//   names         plainly invented Arabic names that keep what a test needs (word count, «عبد»
//                 compounds, alef / ya variants) — not a name copied from any sheet
//   employee code outside the live range, e.g. `99000xx`
//   plate         an obvious test pattern
//   IT serial     a `TEST-` prefix; ATM terminal: the `9999xxxx` convention the ATM specs use
// Names, codes, plates and serials have no shape a regex can judge; they are checked against the
// real data offline, never here (see "never a hash" below).
//
// TWO MODES.
//   node scripts/check-secrets.mjs                  the TREE: every tracked file (and every new,
//                                                   not-ignored one) as it is now.
//   node scripts/check-secrets.mjs --diff BASE HEAD every blob ADDED by any commit in BASE..HEAD,
//                                                   and every commit MESSAGE in that range. A
//                                                   value added and removed again inside a pull
//                                                   request is still in its history; this sees it.
// In the tree, `mobile`, `national-id` and a 16-digit number that fails the Luhn check are COUNTED,
// not failed: hundreds of synthetic test numbers were written before the reserved shapes existed,
// and a rule that fails on all of them is a rule that gets switched off. A real card passes Luhn,
// so a Luhn-valid one fails the tree. In diff mode every rule fails — on a value the change
// ADDS: one the base version of the same file did not already hold. `--strict` makes the tree
// judge every rule; `--report` prints everything and never fails.
//
// THE ALLOWLIST (`check-secrets.allowlist.json`) is reviewed by a maintainer (.github/CODEOWNERS).
// Each entry carries a `reason`, and is either one finding's `fingerprint` (printed with it by
// `--report`) or a `path` with the `rules` it may break — a folder ending in `/`, or one exact
// tracked file — for generated fixtures such as the National-ID OCR spike's. A path entry never
// covers a commit message. NEVER A HASH OF A REAL VALUE: a phone or a PIN is small enough to
// recover from its hash by trying them all, so the fingerprint is built from the file, the rule
// and the SHAPE of the line (every digit blanked) — nothing of the value — and a real value is
// removed (and rotated where it can be), never allowlisted. A fingerprint is for a value that only
// looks like one.
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, lstatSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));

/** Absolute path of the repository root the scan reads by default. */
export const ROOT = resolve(HERE, '..');

/** The reviewed exceptions. */
export const ALLOWLIST_PATH = join(HERE, 'check-secrets.allowlist.json');

/** Files that are bytes, not text — matching a JPEG against regexes is noise and time. */
const BINARY =
  /\.(?:jpe?g|png|gif|webp|bmp|tiff?|heic|heif|avif|ico|pdf|woff2?|ttf|otf|zip|gz|tgz|tar|bz2|xz|rar|7z|xlsx?|xlsm|ods|docx?|docm|pptx?|odt|odp|sqlite3?|db|parquet|mdb|accdb|pst|mp[34]|mov|bin|wasm)$/i;

// ── Digits ────────────────────────────────────────────────────────────────────────────────────────

const EASTERN_DIGIT = /[\u0660-\u0669\u06F0-\u06F9]/g;
/** A dated `2026-10-04` is not one eight-digit number. */
const ISO_DATE = /(?<![0-9])(\d{4})-(\d{2})-(\d{2})(?![0-9])/g;
/** A space, a no-break or thin space, or a hyphen, BETWEEN two digits. An en dash is a range. */
const DIGIT_JOINER = /(?<=\d)[ \u00A0\u2009\u202F\u2010\u2011-](?=\d)/g;

/**
 * Arabic-Indic and Persian digits as ASCII, and the separators people type inside a number
 * removed — the same number reads the same whichever way it was written. Line breaks are kept, so
 * a line number still points at the line.
 */
export const normaliseDigits = (text) => asciiDigits(text).replace(DIGIT_JOINER, '');

/**
 * Digit groups with dots, underscores or brackets among their separators — `(010) 0000-0012`,
 * `010.0000.0012`, `card_5480_1234_…` — which the plain joining above leaves apart.
 */
const GROUPED_DIGITS =
  /(?<![0-9A-Za-z])\d+(?:[ \u00A0\u2009\u202F\u2010\u2011._()-]{1,2}\d+)+(?![0-9A-Za-z])/g;
/** Only dots between the groups, and at least two of them: not a decimal, not prose. */
const DOTTED_GROUPS = /^\d+(?:\.\d+){2,}$/;
/** An IPv4 address: four groups of at most three digits. */
const IPV4 = /^\d{1,3}(?:\.\d{1,3}){3}$/;

/**
 * The numbers a line writes in dotted, underscored or bracketed groups, joined — only when the
 * joined number has 10–20 digits (a phone, a card, a national ID, a SIM serial), never a decimal
 * (one dot), a list of decimals (dots mixed with spaces) or an IPv4 address.
 */
export const groupedNumbers = (line) => {
  const out = [];
  GROUPED_DIGITS.lastIndex = 0;
  for (const match of asciiDigits(line).matchAll(GROUPED_DIGITS)) {
    const text = match[0];
    if (!/[._()]/.test(text)) continue; // spaces and dashes alone: the plain joining reads it
    if (text.includes('.') && (!DOTTED_GROUPS.test(text) || IPV4.test(text))) continue;
    const digits = text.replace(/\D/g, '');
    if (digits.length >= 10 && digits.length <= 20) out.push(digits);
  }
  return out;
};

/**
 * A printed path or place with every run of six or more digits (Arabic-Indic, spaced or grouped
 * included) shown as `<N digits>`: a card or a phone used as a file name is never written to the
 * log. A commit id stays readable — its digits sit next to letters.
 */
export const maskDigits = (text) =>
  asciiDigits(text).replace(
    /(?<![0-9A-Za-z])\d(?:[ \u00A0\u2009\u202F\u2010\u2011._()-]{0,2}\d){5,}(?![0-9A-Za-z])/g,
    (run) => `<${String(run.replace(/\D/g, '').length)} digits>`,
  );

/** Arabic-Indic and Persian digits as ASCII, a dated `2026-10-04` as `2026/10/04`; nothing joined. */
const asciiDigits = (text) =>
  text
    .replace(EASTERN_DIGIT, (digit) => {
      const code = digit.codePointAt(0) ?? 0;
      return String(code - (code >= 0x06f0 ? 0x06f0 : 0x0660));
    })
    .replace(ISO_DATE, '$1/$2/$3');

/** The Luhn check every payment card number passes — every real fuel card did too. */
export const luhnValid = (digits) => {
  let sum = 0;
  for (let i = 0; i < digits.length; i += 1) {
    let digit = Number(digits[digits.length - 1 - i]);
    if (i % 2 === 1) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
  }
  return sum % 10 === 0;
};

/** The governorate codes the national-ID validator accepts (contracts `EGYPT_GOVERNORATE_CODES`). */
const GOVERNORATES = new Set(
  '01 02 03 04 11 12 13 14 15 16 17 18 19 21 22 23 24 25 26 27 28 29 31 32 33 34 35 88'.split(' '),
);

/** The validator's structural check (contracts `parseNationalId`), on ASCII digits. */
export const nationalIdShaped = (digits) => {
  if (!/^[23]\d{13}$/.test(digits)) return false;
  const year = (digits[0] === '2' ? 1900 : 2000) + Number(digits.slice(1, 3));
  const month = Number(digits.slice(3, 5));
  const day = Number(digits.slice(5, 7));
  const born = new Date(Date.UTC(year, month - 1, day));
  if (
    born.getUTCFullYear() !== year ||
    born.getUTCMonth() !== month - 1 ||
    born.getUTCDate() !== day ||
    born.getTime() > Date.now()
  ) {
    return false;
  }
  return GOVERNORATES.has(digits.slice(7, 9));
};

/** The Egyptian mobile a run of digits writes, in its local 11-digit form, or null. */
export const egyptianMobile = (digits) => {
  const match = /^(?:0020|20|0)?(1[0125]\d{8})$/.exec(digits);
  return match === null ? null : `0${match[1]}`;
};

// ── Reserved synthetic shapes ─────────────────────────────────────────────────────────────────────

/** The one PIN a spec, a fixture or a document may write. */
export const RESERVED_PIN = '0000';

/** Is this 16-digit number the reserved card shape: issuer prefix + 000000 + one index digit? */
export const isReservedCard = (digits) => /^\d{9}000000\d$/.test(digits);

/** Is this local mobile (01XXXXXXXXX) in the reserved range 0100000XXXX? */
export const isReservedMobile = (local) => /^0100000\d{4}$/.test(local);

/** Is this SIM serial the reserved shape: 8920 + ≥ 10 zeros + an index of ≤ 5 digits, 19–20 long? */
export const isReservedSim = (digits) =>
  (digits.length === 19 || digits.length === 20) && /^89200{10,}\d{0,5}$/.test(digits);

/** Is this national ID the reserved shape: born 1990-01-01, a known governorate, serial 000S? */
export const isReservedNationalId = (digits) =>
  /^2900101\d{2}000\d{2}$/.test(digits) && GOVERNORATES.has(digits.slice(7, 9));

// ── Rules ─────────────────────────────────────────────────────────────────────────────────────────

/** A `user:password@` where the password is plainly a stand-in, not a credential. */
const PLACEHOLDER_PASSWORD =
  /^(?:<[^>]*>|\$\{[^}]*\}|\$[A-Z_]+|p|pass|password|passwd|pwd|secret|changeme|change-me|example|xxx+|\*+|\.{3}|your[-_]?password|redacted)$/i;

/**
 * Credential shapes. Each rule: a name, a regex (global), and an optional `verify(match)` that
 * turns a loose regex into a precise rule. Match group 1, when present, is the part that must be
 * real.
 */
const CREDENTIAL_RULES = [
  {
    name: 'private-key',
    pattern: /-----BEGIN (?:RSA |EC |DSA |OPENSSH |PGP |ENCRYPTED )?PRIVATE KEY(?: BLOCK)?-----/g,
  },
  { name: 'aws-access-key-id', pattern: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g },
  {
    name: 'aws-secret-access-key',
    pattern: /aws[_-]?secret[_-]?access[_-]?key["']?\s*[:=]\s*["']?([A-Za-z0-9/+=]{40})\b/gi,
  },
  {
    name: 'github-token',
    pattern: /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{80,})\b/g,
  },
  { name: 'slack-token', pattern: /\bxox[baprs]-[0-9A-Za-z-]{10,}\b/g },
  {
    name: 'slack-webhook',
    pattern: /https:\/\/hooks\.slack\.com\/services\/T[A-Z0-9]+\/B[A-Z0-9]+\/[A-Za-z0-9]+/g,
  },
  { name: 'google-api-key', pattern: /\bAIza[0-9A-Za-z_-]{35}\b/g },
  { name: 'stripe-key', pattern: /\b(?:sk|rk)_(?:live|test)_[0-9a-zA-Z]{24,}\b/g },
  { name: 'sendgrid-key', pattern: /\bSG\.[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{43}\b/g },
  { name: 'twilio-api-key', pattern: /\bSK[0-9a-fA-F]{32}\b/g },
  { name: 'meta-access-token', pattern: /\bEAA[A-Za-z0-9]{80,}\b/g },
  { name: 'azure-storage-key', pattern: /AccountKey=([A-Za-z0-9+/=]{60,})/g },
  {
    name: 'sentry-dsn',
    pattern: /https:\/\/[0-9a-f]{32}@[a-z0-9.-]*ingest(?:\.[a-z]{2})?\.sentry\.io\/\d+/g,
  },
  // A signed JWT. n8n API keys and many OAuth tokens are exactly this shape.
  { name: 'jwt', pattern: /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g },
  {
    name: 'connection-string-password',
    pattern:
      /\b(?:mongodb(?:\+srv)?|redis|rediss|amqps?|postgres(?:ql)?|mysql|smtps?):\/\/[^:/\s'"@]+:([^@\s'"]+)@/g,
    verify: (password) => password.length >= 6 && !PLACEHOLDER_PASSWORD.test(password),
  },
];

/** The personal-data rules, by name. `tree: false` = counted, not failed, in a tree scan. */
export const PERSONAL_RULES = Object.freeze({
  'card-number': 'a 16-digit card number outside the reserved shape',
  'pin-field': `a PIN or password field holding 4–8 digits other than ${RESERVED_PIN}`,
  mobile: 'an Egyptian mobile outside the reserved range',
  'national-id': 'a national ID outside the reserved shape',
  'sim-serial': 'a SIM serial (ICCID) outside the reserved shape',
});

/**
 * A run of digits standing on its own: not inside a word or a hex id, not a decimal's fraction or
 * whole part. `_` and `.` around it still count as edges (`card_5480….jpg`).
 */
const DIGIT_RUN = /(?<![0-9A-Za-z])(?<!\d\.)\d+(?![0-9A-Za-z])(?!\.\d)/g;

/** A PIN or password key, then `:` or `=`, then 4–8 digits (quoted or not). */
const PIN_FIELD = new RegExp(
  [
    '(?:',
    // password / passcode / pin / pinCode / PIN_CODE, standing alone or ending a camelCase name.
    '(?:(?<![A-Za-z])(?:[Pp]ass(?:word|code)|PASS(?:WORD|CODE)|[Pp]in(?:[Cc]ode)?|PIN(?:_?CODE)?|pin_code)',
    '|(?<=[a-z0-9_])(?:Pass(?:word|code)|Pin(?:Code)?|PIN))(?![a-z])',
    // `:`, `=`, a comparison, or an assertion: `expect(card.pin).toBe('…')`.
    '\\s*["\'`]?\\s*(?:!==?|===?|[:=]|\\)\\s*\\.\\s*to(?:Be|Equal|StrictEqual)\\(\\s*)',
    // «الرقم السري» and its spellings; a dash or nothing may stand for the colon in prose.
    '|(?:الرقم السر[يى]|رقم سر[يى]|كلمة السر|كلمة المرور|الباسورد)\\s*["\'`»]?\\s*[:=\\-–]?',
    // Not the year of a date, a time, a decimal or a range of line numbers.
    ')\\s*["\'`«]?(\\d{4,8})(?![\\d/.:-])',
  ].join(''),
  'g',
);

/**
 * The personal-data findings in one text: `{ rule, line, value, tree }`. The VALUE stays inside
 * this script (it decides the fingerprint and whether a change added it) and is never printed.
 */
/** What one run of digits is, outside its reserved shape: `{ rule, value, tree }`, or null. */
const classifyDigits = (digits) => {
  if (digits.length === 16) {
    return isReservedCard(digits)
      ? null
      : { rule: 'card-number', value: digits, tree: luhnValid(digits) };
  }
  if ((digits.length === 19 || digits.length === 20) && digits.startsWith('89')) {
    return isReservedSim(digits) ? null : { rule: 'sim-serial', value: digits, tree: true };
  }
  if (digits.length === 14 && nationalIdShaped(digits)) {
    return isReservedNationalId(digits)
      ? null
      : { rule: 'national-id', value: digits, tree: false };
  }
  const local = egyptianMobile(digits);
  return local === null || isReservedMobile(local)
    ? null
    : { rule: 'mobile', value: local, tree: false };
};

export const findPersonalData = (text) => {
  const found = [];
  // A PIN is read with its digits as typed (a joined `:334-341` is a line range, not a PIN); a
  // number is read with the separators inside it dropped.
  const typed = asciiDigits(text).split('\n');
  typed.forEach((line, index) => {
    const at = index + 1;
    PIN_FIELD.lastIndex = 0;
    for (const match of line.matchAll(PIN_FIELD)) {
      const digits = match[1] ?? '';
      if (digits !== RESERVED_PIN) {
        found.push({ rule: 'pin-field', line: at, value: digits, tree: true });
      }
    }
    const seen = new Set();
    const judge = (digits) => {
      const hit = classifyDigits(digits);
      if (hit === null || seen.has(`${hit.rule}:${hit.value}`)) return;
      seen.add(`${hit.rule}:${hit.value}`);
      found.push({ ...hit, line: at });
    };
    DIGIT_RUN.lastIndex = 0;
    for (const match of line.replace(DIGIT_JOINER, '').matchAll(DIGIT_RUN)) judge(match[0]);
    for (const digits of groupedNumbers(line)) judge(digits);
  });
  return found;
};

/** Credential findings in one text: `{ rule, line, match }` (the match is shown redacted). */
const findCredentials = (text) => {
  const found = [];
  for (const rule of CREDENTIAL_RULES) {
    rule.pattern.lastIndex = 0;
    for (const match of text.matchAll(rule.pattern)) {
      const secret = match[1] ?? match[0];
      if (rule.verify !== undefined && !rule.verify(secret)) continue;
      const line = text.slice(0, match.index).split('\n').length;
      found.push({ rule: rule.name, line, match: match[0] });
    }
  }
  return found;
};

// ── Paths ─────────────────────────────────────────────────────────────────────────────────────────

// An SVG can carry a photograph as an embedded raster, so it is approved one file at a time too.
const IMAGE_OR_PDF = /\.(?:jpe?g|png|gif|webp|bmp|tiff?|heic|heif|avif|svg|pdf)$/i;
/** An owner's file: sheets, documents, mail, archives and database exports. */
const DATA_FILE =
  /\.(?:xlsx|xlsm|xls|ods|csv|docx?|docm|pptx?|odt|odp|rtf|msg|eml|pst|rar|zip|7z|tar|gz|tgz|bz2|xz|bson|sql|rdb|sqlite3?|db|archive|dump|parquet|mdb|accdb)$/i;

/** The one folder whose images are all approved: the OCR spike's GENERATED card images. */
export const APPROVED_IMAGE_FOLDERS = Object.freeze(['spikes/national-id-ocr/fixtures/synthetic/']);

/**
 * Every other approved image, by its exact path: product art, the issuers' and carriers' logos,
 * the notices' letterheads, the company logo and the UNSIGNED ID-card artwork. A new picture is a
 * line here, which a maintainer reviews (.github/CODEOWNERS).
 */
export const APPROVED_IMAGE_FILES = Object.freeze([
  'apps/web/public/apple-touch-icon.png',
  'apps/web/public/favicon.svg',
  'apps/web/public/icons/badge-96.png',
  'apps/web/public/icons/icon-192.png',
  'apps/web/public/icons/icon-512.png',
  'apps/web/public/icons/icon-maskable-512.png',
  'apps/web/public/fleet-fuel-cards/chillout-red-square.png',
  'apps/web/public/fleet-fuel-cards/chillout-red-wide.png',
  'apps/web/public/fleet-fuel-cards/chillout.png',
  'apps/web/public/fleet-fuel-cards/wataniya.png',
  'apps/web/public/fleet-notices/delta-insurance-1.jpg',
  'apps/web/public/fleet-notices/misr-insurance-1.jpg',
  'apps/web/public/fleet-notices/misr-insurance-2.jpg',
  'apps/web/public/it-mobile-lines/etisalat.png',
  'apps/web/public/it-mobile-lines/orange.png',
  'apps/web/public/it-mobile-lines/vodafone.png',
  // The banks' own marks (apps/web/src/modules/gold/lib/bank-logos.ts).
  'apps/web/public/bank-logos/aaib.webp',
  'apps/web/public/bank-logos/abc.webp',
  'apps/web/public/bank-logos/abe.webp',
  'apps/web/public/bank-logos/abk.webp',
  'apps/web/public/bank-logos/adcb.webp',
  'apps/web/public/bank-logos/adib.webp',
  'apps/web/public/bank-logos/aib.webp',
  'apps/web/public/bank-logos/alex.webp',
  'apps/web/public/bank-logos/arab.webp',
  'apps/web/public/bank-logos/attijari.webp',
  'apps/web/public/bank-logos/baraka.webp',
  'apps/web/public/bank-logos/bdc.webp',
  'apps/web/public/bank-logos/bm.webp',
  'apps/web/public/bank-logos/ca.webp',
  'apps/web/public/bank-logos/cib.webp',
  'apps/web/public/bank-logos/citi.webp',
  'apps/web/public/bank-logos/ealb.webp',
  'apps/web/public/bank-logos/ebank.webp',
  'apps/web/public/bank-logos/egbank.webp',
  'apps/web/public/bank-logos/enbd.webp',
  'apps/web/public/bank-logos/fab.webp',
  'apps/web/public/bank-logos/faisal.webp',
  'apps/web/public/bank-logos/hdb.webp',
  'apps/web/public/bank-logos/hsbc.webp',
  'apps/web/public/bank-logos/idb.webp',
  'apps/web/public/bank-logos/mashreq.webp',
  'apps/web/public/bank-logos/nasser.webp',
  'apps/web/public/bank-logos/nbe.webp',
  'apps/web/public/bank-logos/nbk.webp',
  'apps/web/public/bank-logos/nib.webp',
  'apps/web/public/bank-logos/nxt.webp',
  'apps/web/public/bank-logos/onebank.webp',
  'apps/web/public/bank-logos/qnb.webp',
  'apps/web/public/bank-logos/saib.webp',
  'apps/web/public/bank-logos/scb.webp',
  'apps/web/public/bank-logos/tub.webp',
  // The fingerprint pages' 3D objects, rendered from code by scripts/render-fingerprint-art.mjs.
  'apps/web/src/modules/it/components/fp-art/beacon.webp',
  'apps/web/src/modules/it/components/fp-art/beaconCalm.webp',
  'apps/web/src/modules/it/components/fp-art/beaconWarn.webp',
  'apps/web/src/modules/it/components/fp-art/building.webp',
  'apps/web/src/modules/it/components/fp-art/buildingDark.webp',
  'apps/web/src/modules/it/components/fp-art/calendar-1.webp',
  'apps/web/src/modules/it/components/fp-art/calendar-10.webp',
  'apps/web/src/modules/it/components/fp-art/calendar-11.webp',
  'apps/web/src/modules/it/components/fp-art/calendar-12.webp',
  'apps/web/src/modules/it/components/fp-art/calendar-13.webp',
  'apps/web/src/modules/it/components/fp-art/calendar-14.webp',
  'apps/web/src/modules/it/components/fp-art/calendar-15.webp',
  'apps/web/src/modules/it/components/fp-art/calendar-16.webp',
  'apps/web/src/modules/it/components/fp-art/calendar-17.webp',
  'apps/web/src/modules/it/components/fp-art/calendar-18.webp',
  'apps/web/src/modules/it/components/fp-art/calendar-19.webp',
  'apps/web/src/modules/it/components/fp-art/calendar-2.webp',
  'apps/web/src/modules/it/components/fp-art/calendar-20.webp',
  'apps/web/src/modules/it/components/fp-art/calendar-21.webp',
  'apps/web/src/modules/it/components/fp-art/calendar-22.webp',
  'apps/web/src/modules/it/components/fp-art/calendar-23.webp',
  'apps/web/src/modules/it/components/fp-art/calendar-24.webp',
  'apps/web/src/modules/it/components/fp-art/calendar-25.webp',
  'apps/web/src/modules/it/components/fp-art/calendar-26.webp',
  'apps/web/src/modules/it/components/fp-art/calendar-27.webp',
  'apps/web/src/modules/it/components/fp-art/calendar-28.webp',
  'apps/web/src/modules/it/components/fp-art/calendar-29.webp',
  'apps/web/src/modules/it/components/fp-art/calendar-3.webp',
  'apps/web/src/modules/it/components/fp-art/calendar-30.webp',
  'apps/web/src/modules/it/components/fp-art/calendar-31.webp',
  'apps/web/src/modules/it/components/fp-art/calendar-4.webp',
  'apps/web/src/modules/it/components/fp-art/calendar-5.webp',
  'apps/web/src/modules/it/components/fp-art/calendar-6.webp',
  'apps/web/src/modules/it/components/fp-art/calendar-7.webp',
  'apps/web/src/modules/it/components/fp-art/calendar-8.webp',
  'apps/web/src/modules/it/components/fp-art/calendar-9.webp',
  'apps/web/src/modules/it/components/fp-art/clock.webp',
  'apps/web/src/modules/it/components/fp-art/fingerprint.webp',
  'apps/web/src/modules/it/components/fp-art/hub.webp',
  'apps/web/src/modules/it/components/fp-art/hubDim.webp',
  'apps/web/src/modules/it/components/fp-art/memoryCard.webp',
  'apps/web/src/modules/it/components/fp-art/monitor.webp',
  'apps/web/src/modules/it/components/fp-art/people.webp',
  'apps/web/src/modules/it/components/fp-art/records.webp',
  'apps/web/src/modules/it/components/fp-art/server.webp',
  'apps/web/src/modules/it/components/fp-art/serverDown.webp',
  'apps/web/src/modules/it/components/fp-art/terminal-busy.webp',
  'apps/web/src/modules/it/components/fp-art/terminal-live.webp',
  'apps/web/src/modules/it/components/fp-art/terminal-off.webp',
  'apps/web/src/modules/it/components/fp-art/terminal-offline.webp',
  'apps/web/src/modules/it/components/fp-art/terminal-online.webp',
  'apps/web/public/id-card/card-front-unsigned-template.png',
  'apps/web/public/id-card/egycash-logo.png',
  'spikes/national-id-ocr/profiles/egycash-logo.png',
  'spikes/national-id-ocr/tools/ui/egycash-logo-white.svg',
  'spikes/national-id-ocr/tools/ui/egycash-logo.svg',
  'spikes/national-id-ocr/tools/ui/poster-army.svg',
  'spikes/national-id-ocr/tools/ui/poster-egyid.svg',
  'spikes/national-id-ocr/tools/ui/poster-nid.svg',
]);

/**
 * The staff ID card's artwork carried a real signature. Its old path stays forbidden, and so does
 * its git object id under ANY path — an image's id is a hash nobody can reverse, unlike a PIN's.
 */
const SIGNED_ID_CARD_TEMPLATE = 'apps/web/public/id-card/card-front-template.png';
export const DENIED_BLOBS = Object.freeze(
  new Map([['d7bb21242474019166d7cccf8473dc50ac18c809', 'signed-id-card-template']]),
);

/** The git object id of a file's bytes, as `git hash-object` computes it. */
export const blobId = (bytes) =>
  createHash('sha1')
    .update(`blob ${String(bytes.length)}\0`)
    .update(bytes)
    .digest('hex');

const PATH_RULES = [
  {
    name: 'env-file-tracked',
    test: (p) => /(?:^|\/)\.env(?:\.[^/]+)?$/.test(p) && !/\.(?:example|sample|template)$/.test(p),
  },
  {
    name: 'key-file-tracked',
    test: (p) =>
      /\.(?:pem|key|p12|pfx|jks|keystore)$/i.test(p) ||
      /(?:^|\/)id_(?:rsa|dsa|ecdsa|ed25519)$/.test(p),
  },
  // Owner files are imported from a private volume or an upload, never from git.
  {
    name: 'go-live-data',
    test: (p) => p.startsWith('apps/api/assets/') || /(?:^|\/)[^/]+-go-live\//.test(p),
  },
  { name: 'notes-folder', test: (p) => /(?:^|\/)\.wip-notes\//.test(p) },
  { name: 'data-file', test: (p) => DATA_FILE.test(p) },
  {
    name: 'digit-file-name',
    test: (p) => /\d{11,}/.test(normaliseDigits(p.slice(p.lastIndexOf('/') + 1))),
  },
  { name: 'signed-id-card-template', test: (p) => p === SIGNED_ID_CARD_TEMPLATE },
  {
    name: 'image-outside-approved',
    test: (p) =>
      IMAGE_OR_PDF.test(p) &&
      p !== SIGNED_ID_CARD_TEMPLATE &&
      !APPROVED_IMAGE_FILES.includes(p) &&
      !APPROVED_IMAGE_FOLDERS.some((folder) => p.startsWith(folder)),
  },
];

/**
 * The path rules a repo-relative path breaks, by name — and, given the file's git object id, the
 * rule a denied blob breaks under any name.
 */
export const pathFindings = (path, blob) => {
  const rules = PATH_RULES.filter((rule) => rule.test(path)).map((rule) => rule.name);
  const denied = blob === undefined ? undefined : DENIED_BLOBS.get(blob);
  if (denied !== undefined && !rules.includes(denied)) rules.push(denied);
  return rules;
};

// ── Allowlist ─────────────────────────────────────────────────────────────────────────────────────

const RULE_NAMES = new Set([
  ...CREDENTIAL_RULES.map((rule) => rule.name),
  ...Object.keys(PERSONAL_RULES),
  ...PATH_RULES.map((rule) => rule.name),
]);

/**
 * The allowlist, validated: every entry has a reason, and is a fingerprint or a path with the rules
 * it may break. A path is a folder (ending in `/`) or one exact tracked file — never empty, never a
 * bare word that would prefix-match half the tree. A malformed entry stops the run — an exception
 * nobody can read the reason for is not reviewed.
 */
export const parseAllowlist = (entries, { root = ROOT } = {}) => {
  if (!Array.isArray(entries)) throw new Error('the allowlist must be a JSON array');
  const fingerprints = new Map();
  const paths = [];
  entries.forEach((entry, index) => {
    const where = `allowlist entry ${String(index + 1)}`;
    if (typeof entry !== 'object' || entry === null) throw new Error(`${where} is not an object`);
    if (typeof entry.reason !== 'string' || entry.reason.trim().length < 10) {
      throw new Error(`${where} has no reason (a sentence a reviewer can check)`);
    }
    const hasPrint = typeof entry.fingerprint === 'string';
    const hasPath = typeof entry.path === 'string';
    if (hasPrint === hasPath) throw new Error(`${where} needs a fingerprint OR a path`);
    if (hasPrint) {
      fingerprints.set(entry.fingerprint, entry);
      return;
    }
    const path = entry.path;
    const isFolder = path.endsWith('/') && path.length > 1 && !path.startsWith('/');
    const isFile =
      !path.endsWith('/') &&
      path.includes('/') &&
      existsSync(join(root, path)) &&
      lstatSync(join(root, path)).isFile();
    if (path.trim() !== path || path.includes('..') || (!isFolder && !isFile)) {
      throw new Error(`${where}: a path is a folder ending in "/" or one exact tracked file`);
    }
    if (
      !Array.isArray(entry.rules) ||
      entry.rules.length === 0 ||
      !entry.rules.every((rule) => RULE_NAMES.has(rule))
    ) {
      throw new Error(`${where}: a path entry names the rules it may break, by their names`);
    }
    paths.push(entry);
  });
  return { fingerprints, paths };
};

const loadAllowlist = () => parseAllowlist(JSON.parse(readFileSync(ALLOWLIST_PATH, 'utf8')));

/**
 * A finding's fingerprint: the file (its digit runs masked), the rule, and a hash of the SHAPE of
 * the line — every digit blanked, so nothing of the value goes into it. It survives the line
 * moving, and it is the same in the tree and in a pull request.
 */
const fingerprintOf = (path, rule, lineText) =>
  `${maskDigits(path)}#${rule}-${createHash('sha1')
    .update(`${rule}:${asciiDigits(lineText).replace(/\d/g, '#').trim()}`)
    .digest('hex')
    .slice(0, 12)}`;

/** Enough to recognise a credential, never enough to use. */
const redact = (match) =>
  match.length <= 8
    ? `${match.slice(0, 2)}…`
    : `${match.slice(0, 5)}…${match.slice(-2)} (${String(match.length)} chars)`;

// ── Reading ───────────────────────────────────────────────────────────────────────────────────────

const git = (root, args) =>
  execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 512 * 1024 * 1024 });

/** Many blobs in one `git cat-file --batch`: spec → Buffer, or null when git has no such object. */
const readBlobs = (root, specs) => {
  const out = new Map();
  if (specs.length === 0) return out;
  const run = spawnSync('git', ['cat-file', '--batch'], {
    cwd: root,
    input: `${specs.join('\n')}\n`,
    maxBuffer: 1024 * 1024 * 1024,
  });
  if (run.status !== 0) throw new Error(`git cat-file failed: ${String(run.stderr)}`);
  const bytes = run.stdout;
  let offset = 0;
  for (const spec of specs) {
    const end = bytes.indexOf(0x0a, offset);
    const header = bytes.subarray(offset, end).toString('utf8');
    offset = end + 1;
    if (header.endsWith(' missing') || header.endsWith(' ambiguous')) {
      out.set(spec, null);
      continue;
    }
    const size = Number(header.split(' ')[2]);
    out.set(spec, bytes.subarray(offset, offset + size));
    offset += size + 1;
  }
  return out;
};

/** Text, or null for a binary file (by its name, or by a NUL in its bytes). */
const asText = (path, bytes) => {
  if (bytes === null || BINARY.test(path)) return null;
  const text = bytes.toString('utf8');
  return text.includes('\0') ? null : text;
};

// ── Scanning ──────────────────────────────────────────────────────────────────────────────────────

/**
 * The findings of one text at one place. `isNew(rule, value)` says whether a personal-data value
 * counts in this scan: in the tree every tree rule counts; in a diff, only what the change added.
 */
const scanText = (path, text, isNew) => {
  const findings = [];
  const lines = text.split('\n');
  for (const hit of findCredentials(text)) {
    findings.push({
      kind: 'secret',
      rule: hit.rule,
      path,
      where: path,
      line: hit.line,
      shown: redact(hit.match),
      fingerprint: fingerprintOf(path, hit.rule, lines[hit.line - 1] ?? ''),
    });
  }
  for (const hit of findPersonalData(text)) {
    findings.push({
      kind: 'personal',
      rule: hit.rule,
      path,
      where: path,
      line: hit.line,
      shown: `${String(hit.value.length)} digits, never printed`,
      fingerprint: fingerprintOf(path, hit.rule, lines[hit.line - 1] ?? ''),
      counts: isNew(hit),
    });
  }
  return findings;
};

const pathFindingsAt = (path, blob) =>
  pathFindings(path, blob).map((rule) => ({
    kind: 'path',
    rule,
    path,
    where: path,
    line: 0,
    shown: 'a path git must never track',
  }));

/**
 * Apply the allowlist: drop what it covers, and note which entries were used. A path entry covers
 * its folder or its one file, and never a commit message (a message has no path).
 */
const applyAllowlist = (findings, allowlist, used) =>
  findings.filter((finding) => {
    if (finding.fingerprint !== undefined && allowlist.fingerprints.has(finding.fingerprint)) {
      used.add(finding.fingerprint);
      return false;
    }
    const path = finding.path;
    const byPath =
      path === undefined
        ? undefined
        : allowlist.paths.find(
            (entry) =>
              (entry.path.endsWith('/') ? path.startsWith(entry.path) : path === entry.path) &&
              entry.rules.includes(finding.rule),
          );
    if (byPath !== undefined) {
      used.add(`path:${byPath.path}`);
      return false;
    }
    return true;
  });

/**
 * The TREE: every tracked file and every new file git does not ignore, as the working tree holds
 * it. A file deleted from the working tree is not read.
 */
export const scanTree = ({ root = ROOT, strict = false, allowlist = loadAllowlist() } = {}) => {
  const paths = [
    ...new Set(
      git(root, ['ls-files', '-z', '--cached', '--others', '--exclude-standard'])
        .split('\0')
        .filter((path) => path !== ''),
    ),
  ];
  const findings = [];
  const counted = {};
  let files = 0;
  for (const path of paths) {
    const absolute = join(root, path);
    if (!existsSync(absolute) || !lstatSync(absolute).isFile()) continue;
    files += 1;
    const bytes = readFileSync(absolute);
    // Only a picture can be the denied artwork; hashing every file would be time for nothing.
    findings.push(...pathFindingsAt(path, IMAGE_OR_PDF.test(path) ? blobId(bytes) : undefined));
    const text = asText(path, bytes);
    if (text === null) continue;
    for (const finding of scanText(path, text, (hit) => strict || hit.tree)) {
      if (finding.counts === false) {
        counted[finding.rule] = (counted[finding.rule] ?? 0) + 1;
        continue;
      }
      findings.push(finding);
    }
  }
  const used = new Set();
  return { files, findings: applyAllowlist(findings, allowlist, used), counted, used, allowlist };
};

/** `git diff-tree -r -z -M` entries: { blob, path, from } for every added, modified or renamed file. */
const changedBlobs = (root, args) => {
  const tokens = git(root, ['diff-tree', '-r', '-z', '-M', '--diff-filter=AMR', ...args]).split(
    '\0',
  );
  const entries = [];
  for (let i = 0; i < tokens.length; i += 1) {
    const meta = tokens[i];
    if (!meta.startsWith(':')) continue;
    const [, , , blob, status] = meta.slice(1).split(' ');
    if (status.startsWith('R')) {
      entries.push({ blob, from: tokens[i + 1], path: tokens[i + 2] });
      i += 2;
    } else {
      entries.push({ blob, from: tokens[i + 1], path: tokens[i + 1] });
      i += 1;
    }
  }
  return entries;
};

/**
 * What a merge commit's OWN resolution added: the blobs that differ from every one of its parents
 * (what `git diff --cc` shows). Blobs a parent brought are its own commits' business.
 */
const mergeResolutionBlobs = (root, merge) => {
  const parents = git(root, ['rev-list', '--parents', '-n', '1', merge]).trim().split(' ').slice(1);
  const perParent = parents.map((parent) => changedBlobs(root, [parent, merge]));
  const inEvery = (entry) =>
    perParent.every((entries) =>
      entries.some((other) => other.path === entry.path && other.blob === entry.blob),
    );
  return (perParent[0] ?? []).filter(inEvery);
};

/**
 * DIFF mode: every blob added by any commit in BASE..HEAD — a merge's own resolution included —
 * and by the range as a whole, and every commit message in the range.
 */
export const scanRange = ({ root = ROOT, base, head = 'HEAD', allowlist = loadAllowlist() }) => {
  const mergeBase = git(root, ['merge-base', base, head]).trim();
  const commits = git(root, ['rev-list', '--no-merges', `${mergeBase}..${head}`])
    .split('\n')
    .filter((sha) => sha !== '');
  const merges = git(root, ['rev-list', '--merges', `${mergeBase}..${head}`])
    .split('\n')
    .filter((sha) => sha !== '');
  const added = new Map();
  const collect = (entries) => {
    for (const entry of entries) {
      const key = `${entry.path}\0${entry.blob}`;
      const known = added.get(key);
      if (known === undefined) added.set(key, { ...entry, from: new Set([entry.from]) });
      else known.from.add(entry.from);
    }
  };
  for (const commit of commits) collect(changedBlobs(root, ['--no-commit-id', '--root', commit]));
  for (const merge of merges) collect(mergeResolutionBlobs(root, merge));
  collect(changedBlobs(root, [mergeBase, head]));

  const items = [...added.values()];
  const blobs = readBlobs(
    root,
    items.map((item) => item.blob),
  );
  // What the base already held, per path: a value there before the change is not the change's.
  const basePaths = [...new Set(items.flatMap((item) => [item.path, ...item.from]))];
  const baseBlobs = readBlobs(
    root,
    basePaths.map((path) => `${mergeBase}:${path}`),
  );
  const baseValues = new Map();
  const valuesAtBase = (path) => {
    let values = baseValues.get(path);
    if (values === undefined) {
      const text = asText(path, baseBlobs.get(`${mergeBase}:${path}`) ?? null);
      values = new Set(
        text === null ? [] : findPersonalData(text).map((hit) => `${hit.rule}:${hit.value}`),
      );
      baseValues.set(path, values);
    }
    return values;
  };

  const findings = [];
  for (const item of items) {
    findings.push(...pathFindingsAt(item.path, item.blob));
    const text = asText(item.path, blobs.get(item.blob) ?? null);
    if (text === null) continue;
    const before = [item.path, ...item.from];
    const isNew = (hit) =>
      hit.tree || !before.some((path) => valuesAtBase(path).has(`${hit.rule}:${hit.value}`));
    // A blob judged once per path is enough; its line numbers are the blob's own.
    const where = `${item.path} (blob ${item.blob.slice(0, 8)})`;
    for (const finding of scanText(item.path, text, isNew)) {
      if (finding.counts === false) continue;
      findings.push({ ...finding, where });
    }
  }

  const log = git(root, ['log', '-z', '--format=%H%n%B', `${mergeBase}..${head}`])
    .split('\0')
    .filter((entry) => entry.trim() !== '');
  for (const entry of log) {
    const newline = entry.indexOf('\n');
    const sha = entry.slice(0, newline);
    const message = entry.slice(newline + 1);
    for (const finding of scanText('commit-message', message, () => true)) {
      findings.push({ ...finding, path: undefined, where: `commit ${sha.slice(0, 8)} message` });
    }
  }

  // The fingerprint names the file's own path, as the tree's does, and `where` still starts with
  // it, so one allowlist entry covers a value in the tree and in a pull request alike.
  const used = new Set();
  const kept = applyAllowlist(findings, allowlist, used);
  return { files: items.length, commits: log.length, findings: kept, counted: {}, used, allowlist };
};

// ── Command line ──────────────────────────────────────────────────────────────────────────────────

/**
 * One finding as the log prints it: the rule, the place (digit runs in it masked) and what is
 * shown — never a digit of the value. The fingerprint, needed only to allowlist a value that just
 * looks real, is printed by `--report` alone.
 */
export const formatFinding = (finding, { report = false } = {}) => {
  const place = maskDigits(finding.where);
  const where = finding.line === 0 ? place : `${place}:${String(finding.line)}`;
  const label =
    finding.kind === 'secret' ? 'SECRET' : finding.kind === 'path' ? 'FORBIDDEN PATH' : 'DATA';
  const hint =
    finding.fingerprint === undefined
      ? ''
      : report
        ? `\n    a synthetic value that only looks real may be allowlisted, with a reason: ${finding.fingerprint}`
        : '\n    (a value that only looks real: run with --report for its allowlist fingerprint)';
  return `${label} (${finding.rule}) at ${where}: ${finding.shown}${hint}`;
};

const main = (argv) => {
  const report = argv.includes('--report');
  const strict = argv.includes('--strict');
  const diffAt = argv.indexOf('--diff');
  const base = diffAt === -1 ? undefined : argv[diffAt + 1];
  const head = diffAt === -1 ? undefined : argv[diffAt + 2];
  let result;
  try {
    if (diffAt !== -1 && (base === undefined || base.startsWith('--'))) {
      throw new Error('--diff needs a base revision: --diff BASE [HEAD]');
    }
    result =
      base === undefined
        ? scanTree({ strict })
        : scanRange({ base, head: head === undefined || head.startsWith('--') ? 'HEAD' : head });
  } catch (error) {
    process.stderr.write(
      `check-secrets: ${error instanceof Error ? error.message : String(error)}\n`,
    );
    process.exit(2);
  }

  if (diffAt === -1) {
    // A path entry is used only when a change adds to its files, so only fingerprints go stale.
    for (const fingerprint of result.allowlist.fingerprints.keys()) {
      if (!result.used.has(fingerprint)) {
        process.stdout.write(
          `::warning::check-secrets allowlist entry no longer matches anything — remove it: ${fingerprint}\n`,
        );
      }
    }
  }

  const scope =
    diffAt === -1
      ? `${String(result.files)} files`
      : `${String(result.files)} added blobs, ${String(result.commits)} commit messages`;
  const counted = Object.entries(result.counted)
    .map(([rule, count]) => `${String(count)} ${rule}`)
    .join(', ');
  const countedNote =
    counted === '' ? '' : `; judged only when a change adds them: ${counted} in the tree`;

  if (result.findings.length === 0) {
    process.stdout.write(`secret and personal-data scan OK (${scope}${countedNote})\n`);
    return;
  }
  for (const finding of result.findings) {
    process.stderr.write(`${formatFinding(finding, { report })}\n`);
  }
  const byRule = {};
  for (const finding of result.findings) byRule[finding.rule] = (byRule[finding.rule] ?? 0) + 1;
  process.stderr.write(
    `\n${String(result.findings.length)} finding(s) in ${scope}: ${Object.entries(byRule)
      .map(([rule, count]) => `${String(count)} ${rule}`)
      .join(', ')}${countedNote}.\n` +
      'A real credential must be ROTATED, not just removed — it is in the history now. Real ' +
      'personal or company data is removed and replaced by a reserved synthetic shape (see the ' +
      'header of scripts/check-secrets.mjs), never allowlisted.\n',
  );
  if (!report) process.exit(1);
};

if (process.argv[1] === fileURLToPath(import.meta.url)) main(process.argv.slice(2));
