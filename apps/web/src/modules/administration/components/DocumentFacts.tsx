// A document's facts (P4 plan §13.2): one label and its value, as the records of a purchase request, a
// request for quotation and a purchase order lay them out inside a `<dl>`. It lays out alone: the
// value comes already formatted, worded and in the reader's language. The records of master data, a
// supplier's and an item's, keep their own.
import { Link } from 'react-router-dom';

/**
 * One label/value row. An empty value is a dash in the page's own direction; a code reads left to
 * right, and free text or a name stored in Arabic in its own direction, each isolated inside a cell
 * that keeps the page's side (D-22).
 */
export const Fact = ({
  label,
  value,
  note,
  to,
  mono = false,
  auto = false,
  wide = false,
}: {
  label: string;
  value: string | null;
  /** What the value is, where its name does not say it. */
  note?: string;
  /** The record the value names, for a reader who may open it. */
  to?: string;
  mono?: boolean;
  /** A person's name or free text: read in its own direction, in either language. */
  auto?: boolean;
  /** Takes both columns of the facts' grid. */
  wide?: boolean;
}): JSX.Element => {
  const empty = value === null || value === '';
  const shown = mono || auto ? <span dir={mono ? 'ltr' : 'auto'}>{value}</span> : value;
  return (
    <div className={`py-2 ${wide ? 'sm:col-span-2' : ''}`}>
      <dt className="text-xs text-slate-500 dark:text-slate-400">{label}</dt>
      <dd
        // A supplier's own reference may be a hundred characters with no space in it.
        className={`mt-0.5 text-sm text-slate-800 dark:text-slate-100 ${mono ? 'break-all font-mono' : ''}`}
      >
        {empty ? (
          '—'
        ) : to === undefined ? (
          shown
        ) : (
          <Link to={to} className="text-brand-700 hover:underline dark:text-brand-300">
            {shown}
          </Link>
        )}
      </dd>
      {note !== undefined && (
        <dd className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{note}</dd>
      )}
    </div>
  );
};
