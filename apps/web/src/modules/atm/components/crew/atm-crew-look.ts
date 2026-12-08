// «لوحة تشغيلة الصراف الآلي» — the shift's look (docs/12-planning/atm-crew-board.md §10.9).
//
// An evening row wears no tone of its own any more: every row, whatever its shift, is coloured by the
// colour picked on it, or not at all — the owner (2026-12-08): «عاوز انا اللى احدد اللون بتاع مسائى او
// الصباحى او المسائى والصباحى كل صف فى العربيه لما يكونه مع بعض او محطش الوان خالص». An evening row is
// told by its shift chip (☾, below) and its place under its van's main row.

/**
 * The shift chip on a row's second line (§10.9): «صباحي» on the day's sky, «مسائي» in the night's
 * indigo, «صباحي ومسائي» between — each with its icon (☀ · ☾ · ☀☾) and its word in the label and the
 * tip, never by colour alone.
 */
export const SHIFT_CHIP_TONE = {
  morning:
    'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-400/50 dark:bg-amber-400/10 dark:text-amber-200',
  evening:
    'border-indigo-400 bg-indigo-50 text-indigo-800 dark:border-indigo-400/60 dark:bg-indigo-500/15 dark:text-indigo-200',
  both: 'border-sky-400 bg-sky-50 text-sky-800 dark:border-sky-400/60 dark:bg-sky-500/15 dark:text-sky-200',
} as const;
