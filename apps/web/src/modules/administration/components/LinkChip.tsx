// The chip of a list's filter bar for what an address asks and the bar has no box for (P4.W1; shared
// since P5.W1a): the document a link asked about, or a filter whose search the reader may not open. The
// list is narrowed by it, so it is said, and its own button takes it off.
import { CloseIcon } from '../../../shared/ui/icons';

/** What the link that opened the list asked for, and the way to stop asking. */
export const LinkChip = ({
  of,
  label,
  number,
  clearLabel,
  onClear,
}: {
  /** What it names, on `data-link-chip`: a bar may hold more than one. */
  of: string;
  label: string;
  /** The document's number after the label, kept whole where a phone breaks the line. */
  number?: string;
  clearLabel: string;
  onClear: () => void;
}): JSX.Element => (
  <span
    data-link-chip={of}
    className="inline-flex min-h-9 max-w-full items-center gap-1.5 rounded-lg border border-brand-200 bg-brand-50 py-1 pe-1 ps-3 text-sm text-brand-800 dark:border-brand-900 dark:bg-brand-950/40 dark:text-brand-200"
  >
    <span className="min-w-0">
      {label}
      {number !== undefined && (
        <>
          {' '}
          <span dir="ltr" className="whitespace-nowrap">
            {number}
          </span>
        </>
      )}
    </span>
    <button
      type="button"
      onClick={onClear}
      aria-label={clearLabel}
      title={clearLabel}
      className="rounded-md p-1 text-brand-700 hover:bg-brand-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40 dark:text-brand-300 dark:hover:bg-brand-900/60"
    >
      <CloseIcon className="h-3.5 w-3.5" />
    </button>
  </span>
);
