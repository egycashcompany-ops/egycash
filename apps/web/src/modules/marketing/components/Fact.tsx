// One label and its value on a record's page. An empty value is a dash; a code or an English name reads
// left to right inside a line that keeps the page's side; a text somebody typed reads in its own direction.
export const Fact = ({
  label,
  value,
  mono = false,
  ltr = false,
  auto = false,
  wide = false,
}: {
  label: string;
  value: string | null;
  mono?: boolean;
  ltr?: boolean;
  /** In its own direction, its line breaks kept: a text a person typed. */
  auto?: boolean;
  /** Across both columns. */
  wide?: boolean;
}): JSX.Element => {
  const empty = value === null || value === '';
  return (
    <div className={wide ? 'py-2 sm:col-span-2' : 'py-2'}>
      <dt className="text-xs text-slate-500 dark:text-slate-400">{label}</dt>
      <dd
        className={`mt-0.5 text-sm text-slate-800 dark:text-slate-100 ${mono ? 'font-mono' : ''}`}
      >
        {empty ? (
          '—'
        ) : mono || ltr ? (
          <span dir="ltr">{value}</span>
        ) : auto ? (
          <span dir="auto" className="whitespace-pre-line">
            {value}
          </span>
        ) : (
          value
        )}
      </dd>
    </div>
  );
};
