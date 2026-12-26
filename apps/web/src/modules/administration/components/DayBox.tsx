// One day of a filter bar's period: an end of the stock movements' period, or of the days a stock
// adjustment was written in.
//
// A browser gives a date still being typed as '', or as a day of the year 2, 20 and 202, and the address
// would answer each with another day under the reader's hands: so the box keeps what is typed until it is
// left, and hands over a day once its year is whole, or '' when left empty.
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
        onBlur={(e) => {
          setTyped(null);
          if (e.target.value === '') onPick('');
        }}
        className="w-auto"
      />
    </label>
  );
};
