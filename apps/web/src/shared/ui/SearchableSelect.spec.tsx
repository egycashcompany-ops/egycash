// A list's options under headings — a job form's «وظائف أخرى», the jobs not placed under the chosen
// department (ADR-038). `apps/web` has no DOM to open a searched list in, so the grouping itself is
// checked (`headingRuns`), and the short list, which renders closed, is checked as markup.
import { describe, expect, it } from 'vitest';
import { type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { store } from '../../store';
import { headingRuns, SearchableSelect } from './SearchableSelect';

const render = (node: ReactElement): string =>
  renderToStaticMarkup(<Provider store={store}>{node}</Provider>);

const OPTIONS = [
  { value: 'driver', label: 'سائق' },
  { value: 'mechanic', label: 'ميكانيكي' },
  { value: 'guard', label: 'حارس' },
];
const others = (value: string): string | undefined =>
  value === 'guard' ? 'وظائف أخرى' : undefined;

describe('headingRuns — options in runs of one heading', () => {
  it('keeps the options in order, the unheaded run apart from the headed one', () => {
    expect(headingRuns(OPTIONS, others)).toEqual([
      { heading: undefined, options: OPTIONS.slice(0, 2) },
      { heading: 'وظائف أخرى', options: OPTIONS.slice(2) },
    ]);
  });

  it('is one unheaded run when nothing has a heading', () => {
    expect(headingRuns(OPTIONS, undefined)).toEqual([{ heading: undefined, options: OPTIONS }]);
  });
});

describe('a short list under headings', () => {
  it('writes a headed run as an <optgroup>, the rest as plain options', () => {
    const html = render(
      <SearchableSelect
        value=""
        onChange={() => undefined}
        options={OPTIONS}
        optionHeading={others}
      />,
    );
    expect(html).toContain(
      '<optgroup label="وظائف أخرى"><option value="guard">حارس</option></optgroup>',
    );
    expect(html).toContain(
      '<option value="driver">سائق</option><option value="mechanic">ميكانيكي</option>',
    );
  });

  it('writes no <optgroup> without headings', () => {
    const html = render(<SearchableSelect value="" onChange={() => undefined} options={OPTIONS} />);
    expect(html).not.toContain('<optgroup');
  });
});
