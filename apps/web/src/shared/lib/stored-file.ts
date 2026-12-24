// How a screen shows a file filed on a record: pure, so a spec proves each rule without a browser.
// Administrative Affairs' (administration-module-design §11.5), shared since Marketing files papers.
//
// A FILE'S SCAN STATE decides what it offers: a clean or unscanned file opens; one still being
// scanned waits, and the page reads again with backoff, because no signal is sent when the scanner
// answers; a blocked file never opens; a file gone or archived (no state) says «الملف غير متاح». Any
// of them can be removed by a writer.
import { type Locale, type ScanStatus } from '@ecms/contracts';
import { formatNumber } from './format';

/** What a paper's scan state says beside it: nothing, or one of these chips. */
export type PaperChip = 'pending' | 'blocked' | 'unavailable';

/** Whether a paper opens, and the chip beside it (§11.5's table). */
export const paperState = (
  scanStatus: ScanStatus | null,
): { opens: boolean; chip: PaperChip | null } => {
  if (scanStatus === null) return { opens: false, chip: 'unavailable' };
  if (scanStatus === 'pending') return { opens: false, chip: 'pending' };
  if (scanStatus === 'blocked') return { opens: false, chip: 'blocked' };
  return { opens: true, chip: null };
};

/** Every chip a paper can wear — what the module's i18n spec checks. */
export const PAPER_CHIPS: readonly PaperChip[] = ['pending', 'blocked', 'unavailable'];

/** The first wait, and the longest, while a paper is still being scanned. */
const SCAN_WAIT_FIRST_MS = 5_000;
const SCAN_WAIT_MAX_MS = 60_000;

/**
 * How long the record waits before reading again while a paper is still being scanned, given how
 * long ago that paper was first seen pending (`elapsedMs`): about as long again, from five seconds
 * up to a minute, so the waits roughly double (5, 5, 10, 20, 40, 60 s). It is measured in time, not
 * counted in reads, so a write's own re-read and its realtime echo, a moment apart, do not skip a
 * step. `false` when nothing is pending, so a page with no pending paper never polls.
 */
export const scanRecheckDelay = (
  papers: readonly { scanStatus: ScanStatus | null }[] | undefined,
  elapsedMs: number,
): number | false => {
  if (papers === undefined || !papers.some((paper) => paper.scanStatus === 'pending')) {
    return false;
  }
  return Math.min(Math.max(SCAN_WAIT_FIRST_MS, elapsedMs), SCAN_WAIT_MAX_MS);
};

/** Where a record's scan wait stands: the papers it saw pending, and when it first saw one. */
export interface ScanWait {
  readonly pending: readonly string[];
  readonly since: number;
}

/**
 * The scan wait after a read at `now` (ms). It starts over when a newly pending paper appears — a
 * paper filed late in a session waits five seconds, not the minute an earlier one had reached — and
 * ends with `undefined` once none is pending.
 */
export const nextScanWait = (
  papers: readonly { id: string; scanStatus: ScanStatus | null }[] | undefined,
  now: number,
  wait: ScanWait | undefined,
): ScanWait | undefined => {
  const pending = (papers ?? [])
    .filter((paper) => paper.scanStatus === 'pending')
    .map((paper) => paper.id);
  if (pending.length === 0) return undefined;
  if (wait === undefined || pending.some((id) => !wait.pending.includes(id))) {
    return { pending, since: now };
  }
  return { pending, since: wait.since };
};

/** A paper's size in the reader's digits: kilobytes under a megabyte, else megabytes. */
export const paperSize = (bytes: number, locale: Locale): { unit: 'kb' | 'mb'; size: string } => {
  const kb = bytes / 1024;
  if (kb < 1024) return { unit: 'kb', size: formatNumber(Math.max(1, Math.round(kb)), locale) };
  return { unit: 'mb', size: formatNumber(Math.round((kb / 1024) * 10) / 10, locale) };
};
