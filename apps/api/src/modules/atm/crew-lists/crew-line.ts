// What a row's «الاتجاه» may be — the ONE rule both crew saves and the standing crew's projection ask
// (docs/12-planning/atm-crew-lists.md §5.4). Pure: it answers, it never throws, so a direction it
// refuses can never fail a board's read.
import { atmLineKey, normalizeOperationsDirection } from '@ecms/contracts';

/** A line as the rule reads it. */
export interface LineFacts {
  name: string;
  nameKey: string;
  formerKeys: readonly string[];
  isActive: boolean;
}
/** Sector id → its lines, stopped ones included; a sector that has none is absent. */
export type LinesBySector = ReadonlyMap<string, readonly LineFacts[]>;

export type LineRefusal = 'NOT_A_LINE' | 'NOT_ACTIVE';
export type DirectionVerdict =
  /** Store this text. */
  | { kind: 'store'; direction: string | null }
  | { kind: 'refuse'; code: LineRefusal }
  /** No line decides: the store rule both boards had before there were lines (`directionResolver`). */
  | { kind: 'free' };

interface Written {
  sectorId: string | null;
  direction: string | null;
}

/** The line a text names: by its name first, then by one it went by before (a page not yet reloaded). */
const lineNamed = (lines: readonly LineFacts[], text: string): LineFacts | undefined => {
  const key = atmLineKey(text);
  return (
    lines.find((line) => line.nameKey === key) ??
    lines.find((line) => line.formerKeys.includes(key))
  );
};

/**
 * 1. nothing written → nothing;
 * 2. kept — the saved row's own sector and text → as stored, a stopped line's too; the same line by
 *    another of its names → the line's name, so a pick of the line a typed text named is a change, and
 *    a row left on a name the line no longer has takes the new one;
 * 3. the row's sector has lines → an active one, stored by its name; else refused;
 * 4. no sector, or one with no line yet (CL-6) → free.
 */
export const judgeDirection = (
  row: Written,
  saved: Written | null,
  linesOf: LinesBySector,
): DirectionVerdict => {
  if (row.direction === null) return { kind: 'store', direction: null };
  const lines = row.sectorId === null ? [] : (linesOf.get(row.sectorId) ?? []);
  const line = lineNamed(lines, row.direction);
  if (saved !== null && saved.direction !== null && saved.sectorId === row.sectorId) {
    const sameText =
      normalizeOperationsDirection(saved.direction) === normalizeOperationsDirection(row.direction);
    if (sameText && (line === undefined || line.nameKey === atmLineKey(row.direction))) {
      return { kind: 'store', direction: saved.direction };
    }
    if (line !== undefined && line === lineNamed(lines, saved.direction)) {
      return { kind: 'store', direction: line.name };
    }
  }
  if (lines.length === 0) return { kind: 'free' };
  if (line === undefined) return { kind: 'refuse', code: 'NOT_A_LINE' };
  return line.isActive
    ? { kind: 'store', direction: line.name }
    : { kind: 'refuse', code: 'NOT_ACTIVE' };
};
