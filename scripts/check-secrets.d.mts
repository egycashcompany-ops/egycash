// Types for the secrets and personal-data guard, so the web spec that runs it typechecks with the
// rest. The script itself is plain ESM, like every other check under `scripts/`.

/** Absolute path of the repository root the scan reads by default. */
export const ROOT: string;

/** The reviewed exceptions (`check-secrets.allowlist.json`). */
export const ALLOWLIST_PATH: string;

/** Arabic-Indic and Persian digits as ASCII; a space or a dash between two digits dropped. */
export function normaliseDigits(text: string): string;

/**
 * The numbers a line writes in dotted, underscored or bracketed groups, joined — only 10–20 digits,
 * never a decimal, a list of decimals or an IPv4 address.
 */
export function groupedNumbers(line: string): string[];

/** Every run of six or more digits (Arabic-Indic, spaced or grouped included) as `<N digits>`. */
export function maskDigits(text: string): string;

/** The Luhn check every payment card number passes. */
export function luhnValid(digits: string): boolean;

/** The national-ID validator's structural check (century, birth date, governorate code). */
export function nationalIdShaped(digits: string): boolean;

/** The Egyptian mobile a run of digits writes, in its local 11-digit form, or null. */
export function egyptianMobile(digits: string): string | null;

/** The one PIN a spec, a fixture or a document may write. */
export const RESERVED_PIN: string;

/** The reserved card shape: issuer prefix + 000000 + one index digit (16 digits). */
export function isReservedCard(digits: string): boolean;

/** The reserved mobile range, local form: 0100000XXXX. */
export function isReservedMobile(local: string): boolean;

/** The reserved SIM serial: 8920 + at least ten zeros + an index of up to five digits, 19–20 long. */
export function isReservedSim(digits: string): boolean;

/** The reserved national ID: born 1990-01-01, a known governorate, serial 000S. */
export function isReservedNationalId(digits: string): boolean;

/** The personal-data rules, by name, with what each catches. */
export const PERSONAL_RULES: Readonly<Record<string, string>>;

/** One personal-data finding. `value` never leaves the script's own output path unprinted. */
export interface PersonalHit {
  rule: 'card-number' | 'pin-field' | 'mobile' | 'national-id' | 'sim-serial';
  /** 1-based line. */
  line: number;
  value: string;
  /** Fails a tree scan (true), or is judged only when a change adds it (false). */
  tree: boolean;
}

/** The personal-data findings in one text. */
export function findPersonalData(text: string): PersonalHit[];

/** Where an image or a PDF may be tracked. */
export const APPROVED_IMAGE_FOLDERS: readonly string[];

/** Every other approved image, SVG or PDF, by its exact path. */
export const APPROVED_IMAGE_FILES: readonly string[];

/** Git object ids denied under any path (the signed ID-card artwork), with the rule they break. */
export const DENIED_BLOBS: ReadonlyMap<string, string>;

/** The git object id of a file's bytes, as `git hash-object` computes it. */
export function blobId(bytes: Uint8Array): string;

/** The path rules a repo-relative path breaks, by name; with its blob id, a denied blob too. */
export function pathFindings(path: string, blob?: string): string[];

export interface AllowlistEntry {
  reason: string;
  fingerprint?: string;
  path?: string;
  rules?: string[];
}

export interface Allowlist {
  fingerprints: Map<string, AllowlistEntry>;
  paths: AllowlistEntry[];
}

/**
 * The allowlist, validated: every entry has a reason; a fingerprint, or a path (a folder ending in
 * `/`, or one exact file under `root`) and its rules.
 */
export function parseAllowlist(entries: unknown, options?: { root?: string }): Allowlist;

export interface Finding {
  kind: 'secret' | 'personal' | 'path';
  rule: string;
  /** The repo-relative path; absent for a commit message, which no path entry covers. */
  path?: string;
  /** A repo-relative path, a path and blob, or `commit <sha> message`. */
  where: string;
  /** 1-based line; 0 for a path rule. */
  line: number;
  /** What the log prints — never a digit of personal data. */
  shown: string;
  fingerprint?: string;
}

export interface ScanResult {
  files: number;
  commits?: number;
  findings: Finding[];
  /** Tree scans: values judged only when a change adds them, counted by rule. */
  counted: Record<string, number>;
  used: Set<string>;
  allowlist: Allowlist;
}

/** One finding as the log prints it; the fingerprint only with `report`. */
export function formatFinding(finding: Finding, options?: { report?: boolean }): string;

/** The tree: every tracked file and every new file git does not ignore. */
export function scanTree(options?: {
  root?: string;
  strict?: boolean;
  allowlist?: Allowlist;
}): ScanResult;

/** Diff mode: every blob added by any commit in base..head, and every commit message there. */
export function scanRange(options: {
  root?: string;
  base: string;
  head?: string;
  allowlist?: Allowlist;
}): ScanResult;
