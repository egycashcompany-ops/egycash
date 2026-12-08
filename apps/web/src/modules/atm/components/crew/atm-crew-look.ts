// «لوحة تشغيلة الصراف الآلي» — the evening row's look (docs/12-planning/atm-crew-board.md §10.9, DA-10,
// App. B.7). The owner, A3: «… يبقى يعتبر فيها صفين الاول الصباحى والتانى المسائى بلون مختلف».
//
// The night tone of an evening row (DA-10): hatched, so it is distinguishable from every palette tint
// without relying on colour. The bar is CIT's ROW_BAR (shift-type-look.tsx), drawn in indigo through
// `--row-bar`; the row's class is cn(EVENING_ROW, ROW_BAR), as `rowTint` combines a tint with the bar.
// On evening rows only, the tone replaces the type's colour and any hand-picked colour; the type still
// shows in its «النوع» cell. Morning and «صباحي ومسائي» rows keep the CIT colour rules.
export const EVENING_ROW =
  '[&>td]:!bg-[repeating-linear-gradient(135deg,rgb(30_27_75/0.10)_0_6px,rgb(30_27_75/0.04)_6px_12px)] ' +
  'dark:[&>td]:!bg-[repeating-linear-gradient(135deg,rgb(165_180_252/0.10)_0_6px,rgb(165_180_252/0.04)_6px_12px)] ' +
  '[--row-bar:theme(colors.indigo.950)] dark:[--row-bar:theme(colors.indigo.300)]';

/**
 * The shift chip on a row's second line (§10.9): «صباحي» on the day's sky, «مسائي» in the night's
 * indigo, «صباحي ومسائي» between — each with its word, never by colour alone.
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
 * dark: not the evening row's indigo above, not a role's green, blue or red (`CrewPlanChip`), not the
 * roles screen's amber leader or sky specialist. White text stays at or above 4.5:1 at rest and under
 * the hover (purple-600 5.4:1, -700 7.0:1, -800 8.7:1), so the hover darkens. Never colour alone: the
 * pool's heading «الاحتياطي · N», the chip's accessible name and the card's word say it (P7's keys).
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
