// Step 7 of both crew saves (docs/12-planning/atm-crew-lists.md §5.4): what each row's «الاتجاه» is
// stored as. A line decides where the row's sector has lines (`judgeDirection`); elsewhere the store
// rule both boards had (`directionResolver`). Every row a line refuses is named in one 422.
import { ErrorCodes, type ApiErrorDetail } from '@ecms/contracts';
import { AppError } from '../../../shared/errors';
import { directionResolver } from '../operations-boundary';
import { judgeDirection, type LinesBySector } from './crew-line';

interface Written {
  sectorId: string | null;
  direction: string | null;
}

/** One text a row, in the rows' order. `savedOf`: the row's saved row, or null for a new one. */
export const directionsToStore = async <R extends Written>(
  rows: readonly R[],
  savedOf: (row: R) => Written | null,
  linesOf: LinesBySector,
): Promise<(string | null)[]> => {
  const verdicts = rows.map((row) => judgeDirection(row, savedOf(row), linesOf));
  const refused = verdicts.flatMap((verdict, index): ApiErrorDetail[] =>
    verdict.kind === 'refuse'
      ? [
          {
            field: `body.rows.${index}.direction`,
            code: verdict.code,
            message: rows[index]?.direction ?? '',
          },
        ]
      : [],
  );
  if (refused.length > 0) {
    throw new AppError(
      ErrorCodes.ATM_CREW_DIRECTION_NOT_A_LINE,
      422,
      'a direction newly written is not an active line of its row’s sector',
      { details: refused },
    );
  }
  const resolve = directionResolver();
  const stored: (string | null)[] = [];
  for (const [index, row] of rows.entries()) {
    const verdict = verdicts[index];
    stored.push(
      verdict?.kind === 'store'
        ? verdict.direction
        : await resolve(row.direction, [savedOf(row)?.direction], index),
    );
  }
  return stored;
};
