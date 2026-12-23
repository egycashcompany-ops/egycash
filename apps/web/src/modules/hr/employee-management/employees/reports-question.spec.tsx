// «ما الذي يحدث لتبعيتهم؟» — the question a promotion, a transfer or an exit asks (P-ORG-4 §4.5).
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { type ManagerReportsDto } from '@ecms/contracts';
import { localeSlice } from '../../../../store/localeSlice';
import { ReportsPanel, decisionOf } from './components/actions/ReportsQuestion';

const person = (name: string) => ({
  employeeId: name,
  code: name,
  name,
  jobTitle: { ar: 'فني', en: 'Technician' },
  branch: { ar: 'القاهرة', en: 'Cairo' },
});
const reports = (over: Partial<ManagerReportsDto> = {}): ManagerReportsDto => ({
  sole: ['أ', 'ب', 'ج'].map(person),
  sharedCount: 0,
  otherHolders: [person('د')],
  ...over,
});
const panel = (over: Partial<Parameters<typeof ReportsPanel>[0]> = {}): string => {
  const store = configureStore({
    reducer: { locale: localeSlice.reducer },
    preloadedState: { locale: { locale: 'ar' as const, dir: 'rtl' as const } },
  });
  return renderToStaticMarkup(
    <Provider store={store}>
      <QueryClientProvider client={new QueryClient()}>
        <ReportsPanel
          employeeId="m"
          reports={reports()}
          leaving={false}
          answer={null}
          onAnswer={() => undefined}
          sameJobId=""
          onSameJob={() => undefined}
          other={null}
          onOther={() => undefined}
          {...over}
        />
      </QueryClientProvider>
    </Provider>,
  );
};

describe('the answer', () => {
  it('is one of the three the server takes, and none until a choice is complete', () => {
    const other = { id: 'x', code: 'X', name: 'س' };
    expect(decisionOf(null, '', null)).toBeUndefined();
    expect(decisionOf('follow', '', null)).toEqual({ follow: true });
    expect(decisionOf('vacant', '', null)).toEqual({ leaveVacant: true });
    expect(decisionOf('sameJob', '', other)).toBeUndefined();
    expect(decisionOf('sameJob', 'y', null)).toEqual({ toEmployeeId: 'y' });
    expect(decisionOf('other', 'y', null)).toBeUndefined();
    expect(decisionOf('other', 'y', other)).toEqual({ toEmployeeId: 'x' });
  });
});

describe('the question', () => {
  it('says how many, names them, and chooses nothing by itself', () => {
    const html = panel();
    expect(html).toContain('يتبع هذا الموظف 3 موظفين. ما الذي يحدث لتبعيتهم؟');
    expect(html).toContain('فني · القاهرة');
    expect(html.match(/type="radio"/g)).toHaveLength(4);
    expect(html).not.toContain('checked=""');
  });

  it('does not offer to follow somebody who leaves', () => {
    expect(panel()).toContain('تنتقل معه');
    const leaving = panel({ leaving: true });
    expect(leaving).not.toContain('تنتقل معه');
    expect(leaving.match(/type="radio"/g)).toHaveLength(3);
  });

  it('cannot choose another holder when there is none, and says so', () => {
    const html = panel({ reports: reports({ otherHolders: [] }) });
    expect(html).toContain('لا يوجد شاغل آخر لهذا المسمى الآن.');
    expect(html.match(/disabled=""/g)).toHaveLength(1);
  });

  it('says the people another manager shares stay with that manager', () => {
    expect(panel({ reports: reports({ sharedCount: 2 }) })).toContain('ويبقيان مع المدير الآخر');
    expect(panel()).not.toContain('المدير الآخر');
  });
});
