// The jobs one choice of a reporting line names, for the whole company or in one branch: a searchable
// list for each, and a button for one more. «عايزك تسمح بإن المسمي الوظيفي يتبع أكثر من مسمي أخر».
import { useEffect, useRef, useState } from 'react';
import { REPORTING_TARGETS_MAX } from '@ecms/contracts';
import { useT } from '../../../../platform/localization/useT';
import { Button } from '../../../../shared/ui/Button';
import { SearchableSelect, type SearchableOption } from '../../../../shared/ui/SearchableSelect';

/** The choice «أعلى الهيكل», beside the boxes' ids. It stands alone. */
export const TOP = 'top';

/** The rows of the control: the boxes, a blank row while there is none. */
export const rowsOf = (placeIds: readonly string[]): string[] =>
  placeIds.length === 0 ? [''] : [...placeIds];

/** The boxes chosen. A row added and left blank names nothing. */
export const chosen = (rows: readonly string[]): string[] =>
  rows.filter((id) => id !== '' && id !== TOP);

/** The rows after one is given a box, or cleared: a cleared row goes, unless it is the only one. */
export const withRow = (rows: readonly string[], index: number, id: string): string[] => {
  if (id === TOP) return [TOP];
  if (id === '') return rowsOf(rows.filter((_, i) => i !== index));
  return rows.map((row, i) => (i === index ? id : row));
};

export const JobsAbove = ({
  rows,
  options,
  canBeTop = false,
  placeholder,
  onChange,
}: {
  rows: readonly string[];
  options: readonly SearchableOption[];
  /** Offer «أعلى الهيكل: لا يتبع أحدًا» too. */
  canBeTop?: boolean;
  /** What the first list says while nothing is chosen. */
  placeholder: string;
  onChange: (rows: string[]) => void;
}): JSX.Element => {
  const t = useT();
  const boxRef = useRef<HTMLDivElement>(null);
  const adding = useRef(false);
  // Counts the rows taken away: the rows below move up, and a list left open over the one that went
  // would otherwise stay open over the next, and give the next choice to the wrong job.
  const [removals, setRemovals] = useState(0);
  // The button goes when its row comes, and would take the keyboard's place on the page with it.
  useEffect(() => {
    if (!adding.current) return;
    adding.current = false;
    const lists = boxRef.current?.querySelectorAll<HTMLElement>('[role="combobox"], select');
    lists?.[lists.length - 1]?.focus();
  }, [rows.length]);
  const change = (index: number, id: string): void => {
    const next = withRow(rows, index, id);
    if (next.length < rows.length) setRemovals((n) => n + 1);
    onChange(next);
  };
  const top = canBeTop ? [{ value: TOP, label: t('organization.chart.reporting.topChoice') }] : [];
  const full =
    rows.includes('') ||
    rows.includes(TOP) ||
    rows.length >= Math.min(options.length, REPORTING_TARGETS_MAX);
  return (
    <div ref={boxRef} className="space-y-2">
      {rows.map((row, index) => (
        <SearchableSelect
          key={`${String(removals)}:${String(index)}`}
          value={row}
          onChange={(id) => change(index, id)}
          ariaLabel={t(`organization.chart.reporting.${index === 0 ? 'job' : 'alsoJob'}`)}
          options={[
            ...(index === 0 ? top : []),
            // A job chosen in one row is not offered in the others.
            ...options.filter(({ value }) => value === row || !rows.includes(value)),
          ]}
          placeholder={index === 0 ? placeholder : t('organization.chart.reporting.alsoJob')}
        />
      ))}
      {!full && (
        <Button
          size="sm"
          variant="ghost-brand"
          onClick={() => {
            adding.current = true;
            onChange([...rows, '']);
          }}
        >
          + {t('organization.chart.reporting.addJob')}
        </Button>
      )}
    </div>
  );
};
