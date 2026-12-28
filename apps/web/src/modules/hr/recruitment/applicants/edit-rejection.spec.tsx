// Changing the decision that rejected a candidate: who is offered it, what the window says before
// the press, and what it does to the pages that were showing them as rejected.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  type ApplicantDto,
  type Locale,
  type MeDto,
  type StageRejectionDto,
  type WorkflowStateDto,
} from '@ecms/contracts';
import { authSlice } from '../../../../store/authSlice';
import { localeSlice } from '../../../../store/localeSlice';
import { uiSlice } from '../../../../store/uiSlice';
import { translate } from '../../../../platform/localization/i18n';
import { LiftRejectionDialog } from '../shared/LiftRejectionDialog';
import { refreshAfterLift, workflowStateKey } from '../shared/workflow-cache';
import { ApplicantLifecycleActions } from './components/ApplicantLifecycleActions';
import { EditRejectionAction } from './components/EditRejectionAction';

(globalThis as Record<string, unknown>).document ??= { body: {} };
vi.mock('react-dom', async () => {
  const actual = await vi.importActual<Record<string, unknown>>('react-dom');
  return { ...actual, createPortal: (node: unknown) => node };
});

const rejection = (over: Partial<StageRejectionDto> = {}): StageRejectionDto => ({
  kind: 'screening',
  refId: null,
  key: 'screening',
  name: null,
  recordId: 'scr-1',
  version: 3,
  ...over,
});
const SECURITY = rejection({
  kind: 'evaluation',
  recordId: 'ev-1',
  name: { ar: 'الفحص الأمني', en: 'Security check' },
});

const applicant = (status: string): ApplicantDto =>
  ({
    id: 'app-1',
    code: 'APP-1',
    fullNameAr: 'مُرشَّح',
    status,
    version: 1,
  }) as unknown as ApplicantDto;

const render = (
  node: JSX.Element,
  opts: { grants?: string[]; rejections?: StageRejectionDto[]; locale?: Locale } = {},
): string => {
  const locale = opts.locale ?? 'en';
  const store = configureStore({
    reducer: { locale: localeSlice.reducer, auth: authSlice.reducer, ui: uiSlice.reducer },
    preloadedState: {
      locale: { locale, dir: (locale === 'ar' ? 'rtl' : 'ltr') as 'rtl' | 'ltr' },
      auth: {
        me: {
          id: 'u1',
          permissions: Object.fromEntries((opts.grants ?? []).map((p) => [p, 'organization'])),
        } as unknown as MeDto,
        status: 'signedIn' as const,
      },
      ui: { theme: 'light' as const, sidebarOpen: false },
    },
  });
  const qc = new QueryClient();
  if (opts.rejections !== undefined) {
    qc.setQueryData(workflowStateKey('app-1'), {
      applicantId: 'app-1',
      applicantStatus: 'rejected',
      rejections: opts.rejections,
    } as unknown as WorkflowStateDto);
  }
  return renderToStaticMarkup(
    <Provider store={store}>
      <QueryClientProvider client={qc}>{node}</QueryClientProvider>
    </Provider>,
  );
};

const EDIT = translate('en', 'screening.actions.editDecision');

describe('the button on a rejected candidate’s page', () => {
  const page = <EditRejectionAction applicant={applicant('rejected')} />;

  it.each([
    ['screening.decide', rejection()],
    ['interview.decide', rejection({ kind: 'interview', recordId: 'iv-1' })],
    ['evaluation.manage', SECURITY],
  ])('asks for %s, the grant of the stage that rejected them', (grant, row) => {
    expect(render(page, { grants: [grant], rejections: [row] })).toContain(EDIT);
    expect(render(page, { grants: ['applicant.edit'], rejections: [row] })).toBe('');
  });

  it('is not there for anybody else', () => {
    const grants = ['screening.decide', 'interview.decide', 'evaluation.manage'];
    // Their state is not even asked for: an active candidate has nothing keeping them out.
    const active = <EditRejectionAction applicant={applicant('new')} />;
    expect(render(active, { grants, rejections: [rejection()] })).toBe('');
    expect(render(page, { grants, rejections: [] })).toBe('');
    expect(render(page, { grants })).toBe('');
  });
});

describe('a rejected candidate with no rejection left to edit', () => {
  const page = <ApplicantLifecycleActions applicantId="app-1" applicant={applicant('rejected')} />;
  const RESTORE = translate('en', 'applicants.actions.restore');

  it('is offered «استعادة», and only then', () => {
    expect(render(page, { grants: ['applicant.edit'], rejections: [] })).toContain(RESTORE);
    expect(render(page, { grants: ['applicant.edit'], rejections: [rejection()] })).toBe('');
    // Before the state has answered, nothing is offered: it might still be a standing rejection.
    expect(render(page, { grants: ['applicant.edit'] })).toBe('');
  });
});

describe('the window', () => {
  const open = (rejections: StageRejectionDto[], locale: Locale = 'en'): string =>
    render(
      <LiftRejectionDialog applicantId="app-1" rejection={rejections[0]!} onClose={vi.fn()} />,
      {
        rejections,
        locale,
      },
    );

  it('names the stage that rejected them, in both languages', () => {
    expect(open([SECURITY])).toContain('Security check');
    expect(open([SECURITY], 'ar')).toContain('الفحص الأمني');
    // Screening has no name of its own in the catalogue; the pipeline's word for it is used.
    expect(open([rejection()], 'ar')).toContain(translate('ar', 'recruitment.step.screening'));
  });

  it('waits for a reason', () => {
    expect(open([SECURITY])).toMatch(
      /<button[^>]*disabled=""[^>]*>[^<]*(<[^>]*>)*Approve applicant/,
    );
  });

  it('promises their return only when no other stage has rejected them', () => {
    expect(open([SECURITY])).toContain('and they return to the recruitment pipeline.');
    const twice = open([SECURITY, rejection()]);
    expect(twice).toContain('rejected at “Security check” and at “Screening”');
    expect(twice).toContain('only once the second is edited too');
  });

  it('has the step bar and the stage queues read again', () => {
    const qc = new QueryClient();
    const mine = ['applicant-stage-records', '/hr/interviews', 'app-1'];
    const others = ['applicant-stage-records', '/hr/interviews', 'app-2'];
    const queue = ['hr', 'evaluations', 'list', {}];
    for (const key of [mine, others, queue]) qc.setQueryData(key, { items: [] });
    const answered = (applicantStatus: string): void => {
      qc.setQueryData(workflowStateKey('app-1'), { applicantId: 'app-1', applicantStatus });
    };
    answered('new');
    expect(refreshAfterLift(qc, 'app-1')).toBe(true);
    expect(qc.getQueryState(mine)?.isInvalidated).toBe(true);
    expect(qc.getQueryState(others)?.isInvalidated).toBe(false);
    expect(qc.getQueryState(queue)?.isInvalidated).toBe(true);
    // Another stage still rejects them: the closing message must not say they are back.
    answered('rejected');
    expect(refreshAfterLift(qc, 'app-1')).toBe(false);
  });
});

describe('where else the decision can be changed', () => {
  const HERE = dirname(fileURLToPath(import.meta.url));
  it.each([
    'screening/pages/ScreeningDetailPage.tsx',
    'interviews/pages/InterviewDetailPage.tsx',
    'interviews/pages/InterviewStageQueuePage.tsx',
  ])('%s opens the same window', (page) => {
    expect(readFileSync(join(HERE, '..', page), 'utf8')).toContain('<LiftRejectionDialog');
  });
});
