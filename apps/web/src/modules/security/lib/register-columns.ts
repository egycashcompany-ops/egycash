// EVEN GAPS BETWEEN A REGISTER'S COLUMNS — «و عاوزك تظبط المسافات بين ال columns … بس اظبط
// المسافات» (the owner, 2026-12-28).
//
// WHAT MAKES THE GAPS UNEVEN. `DataTable` draws `w-full` over a `min-width` floor, so on a screen
// wider than the register's own content the browser has width left over — and an auto-layout table
// hands that leftover to the columns IN PROPORTION TO WHAT THEY HOLD. Measured on «رخص مزاولة
// المهنة» in a 1 290px board: the content needs about 1 090px, and the 200px left over lands as
// 38px extra on «الموظف», 33px on «رقم الرخصة», 24px on «المرحلة», 17px on «الرخصة» and nothing at
// all on «تاريخ الانتهاء». Every column keeps its own 16px gutters, so what a reader actually sees
// between two columns ranges from 32px to about 70px, widest where the words are longest. Nothing
// is wrong with any one column; the spacing simply is not the same twice.
//
// THE FIX IS TO GIVE THE LEFTOVER TO ONE COLUMN instead of sharing it out. The last column — the
// buttons, or whatever ends the row where there are none — is told to take all the width that is
// going (`w-full` is `width: 100%`, which on a table cell means "the rest"). Every other column
// then sits at exactly the width of what it holds, with the same 32px between each pair, and the
// slack collects in one strip at the end of the row where nothing has to line up.
//
// IT CANNOT MAKE A CELL WRAP, which is the condition the owner attached to this — «بس ميكنش فيه
// حاجه مكتوبه سطر و تكملتو سطر تحت لا كله فسطر واحد». The column being widened is the only one
// whose width changes; the rest are left at their content width, which is what `nowrap` already
// asks the browser for. A register whose last column deliberately holds a sentence
// (`whitespace-normal`) is not one of these two and is left alone — widening its column is how it
// gets its room.
import { cn } from '../../../shared/lib/cn';
import { type Column } from '../../../shared/ui/DataTable';

/** `width: 100%` on a table cell: take whatever width the other columns did not need. */
const TAKES_THE_SLACK = 'w-full';

/**
 * The same columns, with the last one set to absorb the table's leftover width.
 *
 * The class goes on the header as well as the cells: a `<th>` that stayed at its own width would
 * be measured by the browser alongside the `<td>`s below it, and the widest of the two wins.
 *
 * ITS CONTENT IS PULLED BACK TO THE START, which is not a style preference but the other half of
 * the same decision. Four of these registers ended on `align: 'end'`, which was invisible while
 * the column was only as wide as its buttons. Widen that column by the 200px the table had
 * spare and the buttons travel 200px away from the row they belong to: one gap the size of three
 * columns, which is a worse answer to «اظبط المسافات» than the uneven gaps it replaced. At the
 * start they stay beside the last thing a reader read, and the empty strip collects at the edge
 * of the board where nothing has to line up with anything.
 */
export const evenGaps = <T>(columns: Column<T>[]): Column<T>[] =>
  columns.map((column, index) =>
    index === columns.length - 1
      ? {
          ...column,
          align: 'start' as const,
          className: cn(column.className, TAKES_THE_SLACK),
          headerClassName: cn(column.headerClassName, TAKES_THE_SLACK),
        }
      : column,
  );
