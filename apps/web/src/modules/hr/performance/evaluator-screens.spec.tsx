// What an evaluator with no key sees on «أدائي», and who is offered the form. Nothing can be pressed
// (no DOM). Every name here is invented.
import {
  notificationTargetPath,
  type PerformanceReviewDto,
  type PerformanceReviewToWriteDto,
} from '@ecms/contracts';
import { configureStore } from '@reduxjs/toolkit';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { translate } from '../../../platform/localization/i18n';
import { localeSlice } from '../../../store/localeSlice';
import { AssessmentDialog } from './components/AssessmentDialog';
import { MyPerformancePage } from './pages/MyPerformancePage';

(globalThis as Record<string, unknown>).document ??= { body: {} };
vi.mock('react-dom', async () => {
  const actual = await vi.importActual<Record<string, unknown>>('react-dom');
  return { ...actual, createPortal: (node: unknown) => node };
});

const answers = vi.hoisted(() => ({
  toWrite: undefined as PerformanceReviewToWriteDto[] | undefined,
  failed: false,
}));
vi.mock('./api/performance-queries', () => {
  const mutation = { mutateAsync: async () => undefined, isPending: false };
  return {
    usePerformanceReviewsToWrite: () => ({
      data: answers.toWrite,
      isError: answers.failed,
      error: answers.failed ? new Error('x') : null,
      refetch: () => undefined,
    }),
    useMyPerformanceReviews: () => ({ data: undefined, isLoading: false }),
    useSubmitPerformanceReview: () => mutation,
    useReturnPerformanceReview: () => mutation,
    useFinalizePerformanceReview: () => mutation,
    useExcusePerformanceReview: () => mutation,
  };
});

const ar = (key: string): string => translate('ar', key);
const HEAD = 'employee-head';

const render = (node: JSX.Element, permissions: string[] = []): string => {
  const me = {
    employeeId: HEAD,
    permissions: Object.fromEntries(permissions.map((key) => [key, 'organization'])),
  };
  const store = configureStore({
    reducer: { locale: localeSlice.reducer, auth: () => ({ me, status: 'authenticated' }) },
  });
  store.dispatch(localeSlice.actions.setLocale('ar'));
  return renderToStaticMarkup(
    <Provider store={store}>
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter>{node}</MemoryRouter>
      </QueryClientProvider>
    </Provider>,
  );
};

const review = (over: Partial<PerformanceReviewDto> = {}): PerformanceReviewToWriteDto => ({
  id: 'r1',
  cycleId: 'c1',
  cycleName: { ar: 'تقييم أول', en: 'First round' },
  employeeId: 'employee-1',
  employeeCode: 'EG-7001',
  employeeName: 'فني أول',
  evaluatorId: HEAD,
  evaluatorName: 'رئيس',
  status: 'draft',
  rating: null,
  strengths: null,
  improvements: null,
  returnedReason: null,
  branchId: null,
  departmentId: null,
  submittedAt: null,
  finalizedAt: null,
  excusedAt: null,
  excusedReason: null,
  version: 0,
  scale: { min: 1, max: 10 },
  ...over,
});

beforeEach(() => {
  answers.toWrite = [];
  answers.failed = false;
});

describe('the reviews waiting on «أدائي»', () => {
  it('are listed for a login that holds no key, each with its button', () => {
    answers.toWrite = [review(), review({ id: 'r2', returnedReason: 'اذكر مثالًا' })];
    const html = render(<MyPerformancePage />);
    expect(html).toContain(ar('performance.mine.toWrite'));
    expect(html).toContain('فني أول');
    expect(html.split(ar('performance.mine.write'))).toHaveLength(3);
    expect(html).toContain(ar('performance.review.sentBack'));
  });

  it('take no room when there is none, and say so when they could not be read', () => {
    expect(render(<MyPerformancePage />)).not.toContain(ar('performance.mine.toWrite'));
    answers.toWrite = undefined;
    answers.failed = true;
    expect(render(<MyPerformancePage />)).toContain(ar('common.error.title'));
  });

  it('stay on the page when reading them again fails: somebody may be writing one', () => {
    answers.toWrite = [review()];
    answers.failed = true;
    const html = render(<MyPerformancePage />);
    expect(html).toContain('فني أول');
    expect(html).not.toContain(ar('common.error.title'));
  });

  it('are where the notice lands', () => {
    const entityRef = { moduleId: 'hr', entityType: 'performanceReviewsToWrite', entityId: 'c1' };
    expect(notificationTargetPath(entityRef, 'n1')).toBe('/performance/me');
  });
});

describe('the form belongs to the evaluator the review names', () => {
  const dialog = (over: Partial<PerformanceReviewDto>, permissions: string[] = []): string =>
    render(
      <AssessmentDialog review={review(over)} cycle={review()} onClose={() => undefined} />,
      permissions,
    );

  it('is offered to them with no key, on the round’s own scale', () => {
    const html = dialog({});
    expect(html).toContain(ar('performance.review.submit'));
    expect(html).toContain('max="10"');
  });

  it('is offered to nobody else, whatever they hold', () => {
    const html = dialog({ evaluatorId: 'somebody-else' }, [
      'performanceReview.view',
      'performanceReview.finalize',
    ]);
    expect(html).not.toContain(ar('performance.review.submit'));
    expect(html).toContain(ar('performance.review.excuse'));
  });

  it('gives HR the submitted words to read before deciding', () => {
    const html = dialog(
      {
        evaluatorId: 'somebody-else',
        status: 'submitted',
        rating: 9,
        strengths: 'يلتزم بالمواعيد',
        improvements: 'توثيق العمل',
      },
      ['performanceReview.finalize'],
    );
    expect(html).toContain('يلتزم بالمواعيد');
    expect(html).toContain('توثيق العمل');
    expect(html).toContain(ar('performance.review.finalize'));
  });
});
