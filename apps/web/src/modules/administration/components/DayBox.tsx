// One day of a filter bar's period: an end of the period of the stock movements or of a stock card, of the
// days a request, an order or a stock adjustment was written in, or of the days an opening balance or a goods
// receipt was posted in.
//
// A browser gives a date still being typed as '', or as a day of the year 2, 20 and 202, and the address
// would answer each with another day under the reader's hands: so the box keeps what is typed until it is
// left, and hands over a day once its year is whole. Left empty, it hands over '' where there was a day to
// take off, and nothing where there was none; left with a date unfinished, it goes back to the day in force.
import { useState } from 'react';
import { Input } from '../../../shared/ui/form';

export const DayBox = ({
  label,
  name = label,
  value,
  onPick,
  ...bounds
}: {
  label: string;
  /** What the box is called where its label alone does not say it. */
  name?: string;
  value: string;
  min?: string;
  max?: string;
  onPick: (day: string) => void;
}): JSX.Element => {
  const [typed, setTyped] = useState<string | null>(null);
  // In a label, as HR's registers write theirs: the label sizes to the box rather than the box taking the
  // bar's width, and names it on screen from `sm`.
  return (
    <label className="flex items-center gap-1.5 text-sm text-slate-500">
      <span className="hidden whitespace-nowrap sm:inline">{label}</span>
      <Input
        type="date"
        dir="ltr"
        aria-label={name}
        value={typed ?? value}
        {...bounds}
        onChange={(e) => {
          setTyped(e.target.value);
          if (e.target.value >= '1000') onPick(e.target.value);
        }}
        onBlur={({ target }) => {
          setTyped(null);
          // Emptied by hand too: a date half typed is '' already, so drawing '' again would leave it there.
          if (target.validity.badInput) target.value = '';
          else if (target.value === '' && value !== '') onPick('');
        }}
        className="w-auto"
      />
    </label>
  );
};
