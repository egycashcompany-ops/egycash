// «ما الذي يحدث لتبعيتهم؟» — the question a promotion, a transfer or an exit asks (P-ORG-4 §4.5).
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { type ManagerReportsDto } from '@ecms/contracts';
import { localeSlice } from '../../../../store/localeSlice';
import { ReportsPanel, decisionOf, useReportsQuestion } from './components/actions/ReportsQuestion';

const person = (name: string) => ({
  employeeId: name,
  code: name,
  name,
  jobTitle: { ar: 'فني', en: 'Technician' },
  branch: { ar: 'القاهرة', en: 'Cairo' },
});
const NOBODY = { count: 0, named: [] };
const some = (...names: string[]) => ({ count: names.length, named: names.map(person) });
const reports = (over: Partial<ManagerReportsDto> = {}): ManagerReportsDto => ({
  asked: ['أ', 'ب', 'ج'].map(person),
  keptCount: 0,
  sharedCount: 0,
  otherHolders: [person('د')],
  ifVacant: { managers: NOBODY, receivers: NOBODY, toHrCount: 3 },
  elsewhereCount: 0,
  isInUse: true,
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

/** What a dialog is told, for a read in this state. */
const asked = (
  state: { data: ManagerReportsDto } | { error: Error } | null,
  asks = true,
): { problem: string | null; html: string } => {
  const client = new QueryClient({ defaultOptions: { queries: { retryOnMount: false } } });
  const queryKey = ['hr', 'employees', 'manager-reports', 'm', null];
  if (state !== null) {
    client
      .getQueryCache()
      .build(client, { queryKey })
      .setState('data' in state ? { status: 'success', ...state } : { status: 'error', ...state });
  }
  const store = configureStore({
    reducer: { locale: localeSlice.reducer },
    preloadedState: { locale: { locale: 'ar' as const, dir: 'rtl' as const } },
  });
  let problem: string | null = null;
  const Dialog = (): JSX.Element | null => {
    const question = useReportsQuestion('m', { asks, move: null });
    problem = question.problem;
    return question.panel;
  };
  const html = renderToStaticMarkup(
    <Provider store={store}>
      <QueryClientProvider client={client}>
        <Dialog />
      </QueryClientProvider>
    </Provider>,
  );
  return { problem, html };
};

describe('before the answer', () => {
  it('waits for the read, and for a choice when somebody answers to them', () => {
    expect(asked(null)).toEqual({ problem: 'employees.reports.loading', html: '' });
    expect(asked({ data: reports() }).problem).toBe('employees.reports.required');
  });

  it('asks nothing when nobody does, or when the action moves nobody', () => {
    expect(asked({ data: reports({ asked: [] }) })).toEqual({ problem: null, html: '' });
    expect(asked(null, false)).toEqual({ problem: null, html: '' });
  });

  it('says who loses a manager in another branch, and holds nothing back for it', () => {
    const { problem, html } = asked({ data: reports({ asked: [], elsewhereCount: 5 }) });
    expect(problem).toBeNull();
    expect(html).toContain('فيبقى 5 موظفين في فروع أخرى بدون مدير مباشر. وتصل الطلبات عندئذ');
    expect(html).not.toContain('type="radio"');
  });

  it('says that the read failed, offers it again, and leaves the refusal to the server', () => {
    const { problem, html } = asked({ error: new Error('down') });
    expect(problem).toBeNull();
    expect(html).toContain('تعذّر التحقق من الموظفين التابعين لهذا الموظف');
    expect(html).toContain('<button');
  });
});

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
    expect(html).toContain('بهذا الإجراء يبقى 3 موظفين بدون مديرهم المباشر.');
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

  it('names who answers for them if the job is left vacant, whoever that is', () => {
    const vacant = (ifVacant: Partial<ManagerReportsDto['ifVacant']>): string =>
      panel({
        reports: reports({
          ifVacant: { managers: NOBODY, receivers: NOBODY, toHrCount: 0, ...ifVacant },
        }),
      });
    expect(panel()).toContain('تصل طلباتهم إلى الموارد البشرية حتى يُعيَّن شاغل جديد.');
    expect(vacant({ receivers: some('هـ') })).toContain(
      'تصل طلباتهم إلى هـ حتى يُعيَّن شاغل جديد.',
    );
    // The one other branch that holds the job takes them: not «the job above».
    const taken = vacant({ managers: some('و'), receivers: some('ز', 'ح'), toHrCount: 1 });
    expect(taken).toContain(
      'يصبح مديرهم المباشر حسب الشجرة: و. وتصل طلبات الباقين إلى ز أو ح. وتصل طلبات الباقين إلى الموارد البشرية.',
    );
  });

  it('says nothing of where requests go by the lines while they are not in use', () => {
    const off = { isInUse: false, elsewhereCount: 5 };
    const vacant = { managers: NOBODY, receivers: some('هـ'), toHrCount: 0 };
    const html = panel({ reports: reports({ ...off, ifVacant: vacant }) });
    expect(html).not.toContain('هـ');
    expect(html).toContain('يبقون بدون مدير مباشر على الشجرة حتى يُعيَّن شاغل جديد. لم يبدأ العمل');
    expect(asked({ data: reports({ ...off, asked: [] }) }).html).not.toContain('المستوى الأعلى');
  });

  it('says who stays with the manager in the new place', () => {
    expect(panel({ reports: reports({ keptCount: 3 }) })).toContain(
      'ويبقى معه في موقعه الجديد 3 موظفين آخرين.',
    );
  });

  it('says the people another manager shares stay with that manager', () => {
    expect(panel({ reports: reports({ sharedCount: 2 }) })).toContain('ويبقيان مع المدير الآخر');
    expect(panel()).not.toContain('المدير الآخر');
  });
});
