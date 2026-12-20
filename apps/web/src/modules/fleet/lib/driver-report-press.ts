// One press of «طباعة» or «Excel» on the drivers' half of «المخالفات».
//
// The document holds EVERY fine the filter finds — «ما انا عاوز كل حاجه تظهر على حسب الفلاتر اللى
// انا عاملها» — and the board loads its answer a hundred at a time («تحميل المزيد»). It used to be
// built from the pages LOADED, so a reader who had not pressed «تحميل المزيد» to the end got a file
// silently short of the rest, and nothing on it said so.
//
// So a press first makes sure it has every page (`everyFilteredRow`), and only then builds. What
// that costs, and the rules around it, are the same for both buttons and live here:
//
//   · ALREADY WHOLE — every page in hand — and the press is what it always was: no request, the
//     document built inside the click.
//   · NOT WHOLE — the missing pages are fetched first; with NO page in hand yet (the first has not
//     landed, or failed) that is the whole filter, from page 1 — never an empty document. The
//     print tab is opened BEFORE that, inside the click, with a waiting line in it: a tab opened
//     after an await is one a popup blocker eats. It is written into when the rows are in, and
//     closed if they never come.
//   · ONE AT A TIME — while a press is preparing, both buttons are busy and another press does
//     nothing; a second file or a second tab of the same thing is not something anyone asked for.
//   · ONE FILTER — the filter is read at the press and again when the rows are in. If the reader
//     changed it meanwhile, nothing is built: a document of the old filter handed over after the
//     screen moved on would not be «على حسب الفلاتر اللى انا عاملها». The board's ORDER is part of
//     that key — the document lists the fines in the order the board shows them — so a re-sort
//     meanwhile stops it too, and the toast names both («الفلاتر أو ترتيب الجدول»).
//
// No React here, so a test reaches all of it without a DOM; the panel passes its own pieces in.
import { holdsEveryPage, everyFilteredRow } from './violations-paging';
import { type FleetViolationDto, type Paginated } from '@ecms/contracts';

export interface DriverReportPress<Into> {
  /** The pages the board holds now, in its order — the infinite query's `data.pages`. */
  pages: readonly Paginated<FleetViolationDto>[];
  /** One more page of the SAME question: the list call with the board's params, bound at the press. */
  fetchPage: (page: number) => Promise<Paginated<FleetViolationDto>>;
  /** The filter on screen, as one string — read at the press and again once the rows are in. */
  filterKey: () => string;
  /**
   * What the document goes INTO, opened inside the click — the print tab. Throws when the browser
   * refuses it (`onBlocked` is told). Left out for the workbook, which needs nothing opened first.
   */
  open?: () => Into;
  /**
   * Build the document from `rows` — every fine of the filter — and hand it over: into what `open`
   * opened, or, on a board that was already whole, `undefined`, and the caller does what it always
   * did.
   */
  deliver: (rows: FleetViolationDto[], into: Into | undefined) => void;
  /** Put away what `open` opened: the rows never came. */
  discard?: (into: Into) => void;
  /** Whether a press is preparing — a ref, so two presses in one tick see the same answer. */
  busy: { current: boolean };
  /** Told when preparing starts and ends — the buttons' disabled / aria-busy state. */
  onBusy: (busy: boolean) => void;
  onBlocked?: () => void;
  onFailed: (error: unknown) => void;
  onFilterChanged: () => void;
}

/**
 * Run one press. Everything up to the fetch happens synchronously, inside the click — which is
 * what lets the print tab open at all; the promise settles once the document is handed over (or
 * not), and never rejects: every way it can end is told to the caller.
 */
export const pressDriverReport = async <Into>(press: DriverReportPress<Into>): Promise<void> => {
  if (press.busy.current) return;
  if (holdsEveryPage(press.pages)) {
    press.deliver(
      press.pages.flatMap((page) => page.items),
      undefined,
    );
    return;
  }
  let into: Into | undefined;
  if (press.open !== undefined) {
    try {
      into = press.open();
    } catch {
      press.onBlocked?.();
      return;
    }
  }
  const asked = press.filterKey();
  press.busy.current = true;
  press.onBusy(true);
  const putAway = (): void => {
    if (into !== undefined) press.discard?.(into);
  };
  try {
    const rows = await everyFilteredRow(press.pages, press.fetchPage);
    if (press.filterKey() !== asked) {
      putAway();
      press.onFilterChanged();
      return;
    }
    press.deliver(rows, into);
  } catch (error) {
    putAway();
    press.onFailed(error);
  } finally {
    press.busy.current = false;
    press.onBusy(false);
  }
};
