// The jobs one choice of a line names (P-ORG-4 §4.8): its rows, and what each change leaves.
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { REPORTING_TARGETS_MAX } from '@ecms/contracts';
import { localeSlice } from '../../../../store/localeSlice';
import { JobsAbove, TOP, chosen, rowsOf, withRow } from './JobsAbove';

const options = ['a', 'b', 'c'].map((value) => ({ value, label: `job-${value}` }));
const draw = (rows: string[], canBeTop = true, offered = options): string => {
  const store = configureStore({
    reducer: { locale: localeSlice.reducer },
    preloadedState: { locale: { locale: 'ar' as const, dir: 'rtl' as const } },
  });
  return renderToStaticMarkup(
    <Provider store={store}>
      <JobsAbove
        rows={rows}
        options={offered}
        canBeTop={canBeTop}
        placeholder="بدون تبعية"
        onChange={() => undefined}
      />
    </Provider>,
  );
};
const lists = (html: string): string[] => html.split('<select').slice(1);
const ADD = 'إضافة مسمى آخر';

describe('the rows of a choice', () => {
  it('are the jobs stored, or one blank', () => {
    expect(rowsOf([])).toEqual(['']);
    expect(rowsOf(['a', 'b'])).toEqual(['a', 'b']);
  });

  it('name nothing while blank, and «أعلى الهيكل» is no job', () => {
    expect(chosen(['a', '', 'b'])).toEqual(['a', 'b']);
    expect(chosen([TOP])).toEqual([]);
  });

  it('take a job each, and lose the row that is cleared unless it is the only one', () => {
    expect(withRow(['a', ''], 1, 'b')).toEqual(['a', 'b']);
    expect(withRow(['a', 'b'], 0, 'c')).toEqual(['c', 'b']);
    expect(withRow(['a', 'b'], 0, '')).toEqual(['b']);
    expect(withRow(['a'], 0, '')).toEqual(['']);
  });

  it('go when the top of the structure is chosen: it stands alone', () => {
    expect(withRow(['a', 'b'], 0, TOP)).toEqual([TOP]);
    expect(withRow([TOP], 0, 'a')).toEqual(['a']);
  });
});

describe('the lists', () => {
  it('offer one more job once every row has one, and never beside the top', () => {
    expect(draw([''])).not.toContain(ADD);
    expect(draw(['a'])).toContain(ADD);
    expect(draw(['a', ''])).not.toContain(ADD);
    expect(draw([TOP])).not.toContain(ADD);
    // Nothing left to add.
    expect(draw(['a', 'b', 'c'])).not.toContain(ADD);
  });

  it('stop at the most a line may name', () => {
    const many = Array.from({ length: REPORTING_TARGETS_MAX + 2 }, (_, i) => `j${String(i)}`);
    const offered = many.map((value) => ({ value, label: value }));
    expect(draw(many.slice(0, REPORTING_TARGETS_MAX - 1), true, offered)).toContain(ADD);
    expect(draw(many.slice(0, REPORTING_TARGETS_MAX), true, offered)).not.toContain(ADD);
  });

  it('do not offer in one row what another has, and offer the top in the first alone', () => {
    const [first = '', second = ''] = lists(draw(['a', 'b']));
    expect(first).toContain('job-a');
    expect(first).not.toContain('job-b');
    expect(first).toContain('أعلى الهيكل');
    expect(second).toContain('job-b');
    expect(second).not.toContain('job-a');
    expect(second).not.toContain('أعلى الهيكل');
    expect(second).toContain('aria-label="يتبع أيضًا المسمى"');
    // A branch's exception never says the top.
    expect(draw(['a'], false)).not.toContain('أعلى الهيكل');
  });
});
