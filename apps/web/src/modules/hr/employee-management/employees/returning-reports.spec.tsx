// «هل يعودون إليها؟» on the profile of whoever fills a job again (P-ORG-4 §4.5).
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { type Locale, type ReturningReportsDto } from '@ecms/contracts';
import { localeSlice } from '../../../../store/localeSlice';
import { ReturningQuestion } from './components/ReturningReports';

const person = (name: string) => ({
  employeeId: name,
  code: name,
  name,
  jobTitle: { ar: 'فني', en: 'Technician' },
  branch: { ar: 'القاهرة', en: 'Cairo' },
});
const html = (names: readonly string[], locale: Locale = 'ar', pending = false): string => {
  const store = configureStore({
    reducer: { locale: localeSlice.reducer },
    preloadedState: { locale: { locale, dir: 'rtl' as const } },
  });
  const reports: ReturningReportsDto = {
    people: names.map(person),
    managers: { count: 2, named: [person('سالم'), person('هاني')] },
  };
  return renderToStaticMarkup(
    <Provider store={store}>
      <ReturningQuestion reports={reports} pending={pending} onAnswer={() => undefined} />
    </Provider>,
  );
};

describe('a job filled again', () => {
  it('asks in the owner’s words, counting as Arabic does', () => {
    expect(html(['أ'])).toContain('كان موظف واحد يتبع هذه الوظيفة. هل يعود إليها؟');
    expect(html(['أ', 'ب'])).toContain('كان موظفان يتبعان هذه الوظيفة. هل يعودان إليها؟');
    expect(html(['أ', 'ب', 'ج'])).toContain('كان 3 موظفين يتبعون هذه الوظيفة. هل يعودون إليها؟');
    const twelve = Array.from({ length: 12 }, (_, index) => `م${String(index)}`);
    expect(html(twelve)).toContain('كان 12 موظفًا يتبعون هذه الوظيفة. هل يعودون إليها؟');
  });

  it('says whom they answer to now, and names them', () => {
    const shown = html(['أ', 'ب', 'ج']);
    expect(shown).toContain('المدير المباشر الآن: سالم، هاني');
    expect(shown).toMatch(/ب <span[^>]*>فني · القاهرة<\/span>/u);
  });

  it('offers both answers alike, and neither twice', () => {
    const shown = html(['أ']);
    const buttons = [...shown.matchAll(/<button[^>]*class="([^"]*)"/gu)].map((match) => match[1]);
    expect(buttons).toHaveLength(2);
    expect(buttons[0]).toBe(buttons[1]);
    expect(html(['أ'], 'ar', true).split('disabled=""')).toHaveLength(3);
  });

  it('is nothing when nobody was left behind, and reads in English', () => {
    expect(html([])).toBe('');
    expect(html(['A', 'B', 'C'], 'en')).toContain(
      '3 employees used to report to this job. Do they come back to it?',
    );
  });
});
