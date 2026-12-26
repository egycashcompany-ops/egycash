// The switch over the chart, «بدء العمل بالتبعية» (P-ORG-4 §4.8): what it says before anybody turns it.
import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { type Locale, type ReportingStateDto } from '@ecms/contracts';
import { localeSlice } from '../../../../store/localeSlice';
import { ReportingNotice, ReportingSwitchDialog } from './ReportingNotice';

(globalThis as Record<string, unknown>).document ??= { body: {} };
vi.mock('react-dom', async () => {
  const actual = await vi.importActual<Record<string, unknown>>('react-dom');
  return { ...actual, createPortal: (node: unknown) => node };
});

const state = (over: Partial<ReportingStateDto> = {}): ReportingStateDto => ({
  active: false,
  boxesWithoutLine: 3,
  employeesWithoutManager: 12,
  employeesToHr: 4,
  ...over,
});
const text = (element: JSX.Element, locale: Locale = 'ar'): string => {
  const store = configureStore({
    reducer: { locale: localeSlice.reducer },
    preloadedState: { locale: { locale, dir: 'rtl' as const } },
  });
  return renderToStaticMarkup(
    <Provider store={store}>
      <QueryClientProvider client={new QueryClient()}>{element}</QueryClientProvider>
    </Provider>,
  )
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
};
const notice = (over?: Partial<ReportingStateDto>): string =>
  text(<ReportingNotice state={state(over)} locale="ar" />);
const question = (over?: Partial<ReportingStateDto>): string =>
  text(
    <ReportingSwitchDialog
      state={state(over)}
      locale="ar"
      pending={false}
      onClose={() => undefined}
      onConfirm={() => undefined}
    />,
  );

const MISSING = 'على مستوى الشركة: 3 وظائف بدون تبعية، و12 موظفًا بدون مدير مباشر.';
const UP = 'إذا كان المسمى الأعلى شاغرًا، تصل الطلبات إلى المستوى الذي فوقه.';
const TO_HR = '4 موظفين لا يوجد فوقهم من يبتّ في طلباتهم، فتُرسل إلى الموارد البشرية.';

describe('the notice over the chart', () => {
  it('says what is left and offers to start, and to stop once started', () => {
    expect(notice()).toContain('ولا تؤثر في أي طلب بعد');
    expect(notice()).toContain(MISSING);
    expect(notice()).toMatch(/بدء العمل بالتبعية$/u);
    expect(notice({ active: true })).toContain('تُرسل طلبات الموظفين حسب التبعية');
    expect(notice({ active: true })).toMatch(/إيقاف العمل بالتبعية$/u);
  });

  it('says nothing is left when nothing is', () => {
    expect(notice({ boxesWithoutLine: 0, employeesWithoutManager: 0 })).not.toContain(
      'على مستوى الشركة',
    );
  });
});

describe('the question before it is turned', () => {
  it('names what is still missing, and where those people’s requests go', () => {
    expect(question()).toContain('بدء العمل بالتبعية؟');
    // Not the ones already at HR's step: they were filed while no manager was known.
    expect(question()).toContain('أما الطلبات التي وصلت إلى الموارد البشرية فتبقى لديها.');
    expect(question()).toContain(`${MISSING} ${UP} ${TO_HR}`);
    expect(question({ employeesWithoutManager: 0 })).not.toContain(UP);
    expect(question({ employeesToHr: 0 })).not.toContain('الموارد البشرية.');
    // Everybody has a manager, and some of the managers cannot sign in.
    const complete = question({ boxesWithoutLine: 0, employeesWithoutManager: 0 });
    expect(complete).not.toContain('على مستوى الشركة');
    expect(complete).toContain(TO_HR);
  });

  it('says that stopping keeps the lines, and nothing about what is missing', () => {
    const stopping = question({ active: true });
    expect(stopping).toContain('إيقاف العمل بالتبعية؟');
    expect(stopping).toContain('تبقى التبعية المحددة هنا كما هي.');
    expect(stopping).not.toContain('على مستوى الشركة');
  });
});
