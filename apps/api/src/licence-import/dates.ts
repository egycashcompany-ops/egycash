// Reading a date cell off the owner's licence sheets.
//
// THE PARSING IS NOT HERE. `workforce-import/cell.ts` already reads a `d/m/yyyy` cell day-first and
// refuses a rolled date, and it carries the reasoning for day-first from the workforce workbooks.
// This file calls it. What it adds is the one judgement those workbooks never had to make.
//
// «إعفاء ق . م» IS NOT A MISSING DATE. Of the 251 rows on the four «بيان كشف السلاح» sheets, 52
// carry «إعفاء ق . م» — or «إعفاء شرطة», or «إعفاء ق م» — in the EXPIRY column: the holder is
// exempted, so no expiry exists to record. `cell.date` answers null for it, the same answer it
// gives a blank cell, and on a register of expiring licences those two mean opposite things: one
// says «this never expires», the other says «nobody wrote the date down». So they are told apart
// here, before anything downstream can confuse them.
//
// «-» IS AN EMPTY CELL. 16 cells across the practice sheets hold it, written by a clerk who wanted
// the column to look filled; the owner confirmed it records nothing (2026-12-24).
//
// DAY FIRST, AND THESE SHEETS PROVED IT AGAIN. The same date is written four ways — `9/9/2021`,
// `09/09/2021`, `9/09/2021`, `09/9/2021` — which looks like carelessness and is not: across all
// 1 025 rows, 1 534 date cells have a first number above 12, so they can only be day-first, and NOT
// ONE cell has a second number above 12. Nothing argues for month-first, so the ~389 cells whose
// numbers are both twelve or under are day-first too. Only the padding varies, and that is cosmetic.
import { date as dateCell } from '../workforce-import/cell';

/** What one date cell turned out to be. */
export type DateCell =
  | { kind: 'date'; ymd: string }
  /** «إعفاء ق . م» / «إعفاء شرطة» — exempted, so there is no expiry. */
  | { kind: 'exemption'; wording: string }
  /** Blank, or «-». */
  | { kind: 'empty' }
  /** Neither a date nor a known wording: reported, never guessed at. */
  | { kind: 'unreadable'; text: string };

const EXEMPTION = /إعفاء|اعفاء/u;

/** A UTC date as the Cairo business day it names. */
const ymdOf = (at: Date): string =>
  `${at.getUTCFullYear()}-${String(at.getUTCMonth() + 1).padStart(2, '0')}-${String(
    at.getUTCDate(),
  ).padStart(2, '0')}`;

/**
 * Read one cell of «تاريخ الاصدار» or «تاريخ الانتهاء».
 *
 * The caller decides what each answer means for its register: the weapon register turns an
 * exemption into `militaryExemption` with no expiry, and the practice register — which has no
 * exemption to turn it into — reports it for a person to look at.
 */
export const readDateCell = (raw: string | null | undefined): DateCell => {
  const text = (raw ?? '').trim();
  if (text === '' || text === '-' || text === '—') return { kind: 'empty' };
  if (EXEMPTION.test(text)) return { kind: 'exemption', wording: text };

  const at = dateCell(text);
  return at === null ? { kind: 'unreadable', text } : { kind: 'date', ymd: ymdOf(at) };
};
