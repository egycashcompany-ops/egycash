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

/**
 * «احتياطي» — the reserve's tone (docs/12-planning/atm-crew-board.md §21.6, RT-11): the owner,
 * 2026-12-08, «الاحتياطى يظهر مكان القائد بس فى الاخر خالص لون مختلف عن القادة». Purple, in light and
 * dark: not the «مسائي» chip's indigo above, not a role's green, blue or red (`CrewPlanChip`), not the
 * roles screen's amber leader or sky specialist. White text stays at or above 4.5:1 at rest and under
 * the hover (purple-600 5.4:1, -700 7.0:1, -800 8.7:1), so the hover darkens. Never colour alone: the
 * pool's heading «الاحتياطي · N», the chip's accessible name and the card's word say it (P9's keys).
 * The shared pieces draw it through `CrewPlanExtraRoleProvider`; `toggle` is the roles screen's.
 */
export const RESERVE_LOOK = {
  fill: 'bg-purple-600 hover:bg-purple-700 dark:bg-purple-700 dark:hover:bg-purple-800',
  pale: 'bg-purple-600/[0.12] text-purple-900/70 ring-1 ring-inset ring-purple-600/25 dark:bg-purple-400/[0.08] dark:text-purple-100/55 dark:ring-purple-400/20',
  flat: 'bg-purple-700 dark:bg-purple-800',
  dot: 'bg-purple-600 dark:bg-purple-500',
  mark: 'bg-purple-600 dark:bg-purple-600',
  pill: 'bg-purple-600 dark:bg-purple-700',
  toggle: 'bg-purple-600 text-white shadow-sm dark:bg-purple-600/90',
} as const;
