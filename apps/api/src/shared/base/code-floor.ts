// The floor of a master code's counter («ITM-00001», «CL-00001»): the highest number already used.
//
// A counter that went missing must come back there, never at 0, where every create would meet the
// unique index on number 1 for ever (`counter.ts`). The floor is read from the codes themselves,
// retired rows included, since a code is never reused. Read the plain way — newest code first — it
// breaks past the formatter's width: «ITM-99999» sorts after «ITM-100000». So the read groups the
// codes by length and takes the greatest of the longest, which is the highest number at any width,
// through the anchored prefix that the unique index on `code` serves.
//
// Only the formatter's spelling is grouped — its width exactly, or wider with no leading zero — so a
// hand-typed «ITM-000042» must not outgrow «ITM-00500» and floor the counter at 0.
//
// Moved from Administrative Affairs' `document-number.ts` when Marketing numbered its clients.
import { type PipelineStage } from 'mongoose';

/** The aggregation that finds the highest code of `prefix` in a collection's `code` field. */
export const highestCodePipeline = (prefix: string, digits: number): PipelineStage[] => [
  {
    $match: {
      code: { $regex: `^${prefix}-(?:[0-9]{${String(digits)}}|[1-9][0-9]{${String(digits)},})$` },
    },
  },
  { $group: { _id: { $strLenCP: '$code' }, top: { $max: '$code' } } },
  { $sort: { _id: -1 } },
  { $limit: 1 },
];

/**
 * The floor that pipeline's answer gives: the number of the highest code, or 0 when there is none.
 * `parse` is the module's own reader of a code, null for one it does not write. The match keeps
 * every wider misspelling out, so a code typed into the database by hand hides no real one; a top
 * that still does not parse — number 0, or one past the safe integers — counts as none, rather than
 * raising the counter to a number no row was ever given.
 */
export const codeFloorFrom = (
  rows: readonly { top?: unknown }[],
  parse: (code: string) => number | null,
): number => {
  const top = rows[0]?.top;
  return typeof top === 'string' ? (parse(top) ?? 0) : 0;
};
