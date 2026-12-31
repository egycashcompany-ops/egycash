// One end of the lists' period. A browser hands over a date still being typed as '', or as a day of
// the year 2, 20 and 202, and the address would answer each with another day under the reader's
// hands: so the box keeps what is typed until it is left, and passes a day on once its year is whole.
// Administrative Affairs' filter bars write theirs the same way.
import { useState } from 'react';
import { Input } from '../../../shared/ui/form';

export const DayFilter = ({
  label,
  name,
  value,
  onPick,
  ...bounds
}: {
  label: string;
  /** What the box is called to a screen reader: its label alone says only «من» or «إلى». */
  name: string;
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
        onChange={(event) => {
          setTyped(event.target.value);
          if (event.target.value >= '1000') onPick(event.target.value);
        }}
        onBlur={({ target }) => {
          setTyped(null);
          // Half typed is '' to React already, so drawing '' again would leave it on the screen.
          if (target.validity.badInput) target.value = '';
          else if (target.value === '' && value !== '') onPick('');
        }}
        className="w-auto"
      />
    </label>
  );
};
