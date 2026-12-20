// The years the violations screen OFFERS in its «السنة» pickers — both halves the same list.
//
// The company half had the only picker; «عاوز فلتر السنه عند السواقيين كمان» gave the drivers'
// half one too, and two lists written twice are two lists that drift.

/** How many years back a picker reaches: this year and the nineteen before it. */
export const VIOLATION_YEAR_SPAN = 20;

/** The offered years, newest first. */
export const offeredViolationYears = (thisYear: number): number[] =>
  Array.from({ length: VIOLATION_YEAR_SPAN }, (_, i) => thisYear - i);

/**
 * A `year` / `dyear` list from the address bar, keeping only real years (2000–2100, the server's
 * bounds) — a hand-typed «abc» is no narrowing at all rather than a 400 that empties the board.
 */
export const validViolationYears = (raw: readonly string[]): string[] =>
  raw.filter((y) => /^\d{4}$/u.test(y) && Number(y) >= 2000 && Number(y) <= 2100);
