// The stand-in for a row with no logo (no Simple Icons mark exists for it — BullMQ, Helmet,
// Nodemailer …) and for every row while the logo chunk loads or if it cannot: the first letter of
// the name, on the same tile, in its category's colour.
//
// The colours are LITERAL class strings in a map: Tailwind builds only the classes it reads in the
// source, so `bg-${colour}-100` would build nothing.
import { type SoftwareCategory } from '@ecms/contracts';
import { cn } from '../../../../shared/lib/cn';
import { initialOf } from '../../../../shared/ui/Portrait';

export const CATEGORY_BADGE: Readonly<Record<SoftwareCategory, string>> = {
  runtime: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-200',
  data: 'bg-green-100 text-green-800 dark:bg-green-900/50 dark:text-green-200',
  server: 'bg-sky-100 text-sky-800 dark:bg-sky-900/50 dark:text-sky-200',
  security: 'bg-rose-100 text-rose-800 dark:bg-rose-900/50 dark:text-rose-200',
  files: 'bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-200',
  messaging: 'bg-violet-100 text-violet-800 dark:bg-violet-900/50 dark:text-violet-200',
  observability: 'bg-teal-100 text-teal-800 dark:bg-teal-900/50 dark:text-teal-200',
  ui: 'bg-cyan-100 text-cyan-800 dark:bg-cyan-900/50 dark:text-cyan-200',
  ocr: 'bg-orange-100 text-orange-800 dark:bg-orange-900/50 dark:text-orange-200',
  build: 'bg-indigo-100 text-indigo-800 dark:bg-indigo-900/50 dark:text-indigo-200',
  quality: 'bg-fuchsia-100 text-fuchsia-800 dark:bg-fuchsia-900/50 dark:text-fuchsia-200',
  infra: 'bg-stone-200 text-stone-800 dark:bg-stone-800 dark:text-stone-200',
};

/** Decorative, as the logo it stands in for: the name is written beside it. */
export const LetterBadge = ({
  name,
  category,
}: {
  name: string;
  category: SoftwareCategory;
}): JSX.Element => (
  <span
    aria-hidden="true"
    data-letter-badge={category}
    className={cn(
      'inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-transparent text-xs font-semibold uppercase',
      CATEGORY_BADGE[category],
    )}
  >
    {initialOf(name)}
  </span>
);
