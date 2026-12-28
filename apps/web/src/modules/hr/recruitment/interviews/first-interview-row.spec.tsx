// The first-interview queue worked from the row — and the one thing it does that the second
// interview's queue does not.
//
// WHAT WAS ASKED FOR (owner, 2026-12-01). Pressing «Start now» on the first-interview queue used
// to navigate to the round's own page, which took the interviewer out of the queue they were
// working: start on one screen, decide on another. The second-interview queue has never done that
// — it starts and decides in the row — so the first one is to be worked the same way, with ONE
// difference: at the first interview the candidate's name is a link into their file, because that
// is where a rating is given, a suggested job and branch are changed, and the panel and the
// history are read. At the second interview there is nothing behind the name, and it stays plain.
//
// WHAT THIS FILE HOLDS DOWN, in the order it matters:
//   1. the name is a real link at the first interview, and is NOT one at the second;
//   2. starting does not navigate — the whole reason the task exists;
//   3. a started round shows Approve and Reject in its row, a closed one shows its outcome;
//   4. both stages decide through the SAME component, so «finish from the table» and «finish from
//      the file» cannot drift into two different APIs;
//   5. every new word exists in both languages.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  type InterviewDto,
  type InterviewStageDto,
  type InterviewStatus,
  type Locale,
  type MeDto,
} from '@ecms/contracts';
import { localeSlice } from '../../../../store/localeSlice';
import { authSlice } from '../../../../store/authSlice';
import { uiSlice } from '../../../../store/uiSlice';
import { listKey } from '../../../../shared/lib/query-keys';
import { translate } from '../../../../platform/localization/i18n';
import { InterviewStageQueuePage } from './pages/InterviewStageQueuePage';

const HERE = dirname(fileURLToPath(import.meta.url));
const PAGE_SOURCE = readFileSync(join(HERE, 'pages/InterviewStageQueuePage.tsx'), 'utf8');
const DIALOG_SOURCE = readFileSync(join(HERE, 'components/QuickDecide.tsx'), 'utf8');
const stripComments = (source: string): string =>
  source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '');
const PAGE = stripComments(PAGE_SOURCE);

const FIRST = 'stage-first';
const SECOND = 'stage-second';
const GRANTS = ['interview.view', 'interview.create', 'interview.decide'];

const stage = (id: string, mode: 'evaluation' | 'decisionOnly', order: number): InterviewStageDto =>
  ({
    id,
    key: id,
    name: { ar: id, en: id },
    order,
    mode,
    isActive: true,
  }) as unknown as InterviewStageDto;

const row = (over: Partial<InterviewDto> = {}): InterviewDto =>
  ({
    id: 'iv-1',
    applicantId: 'app-1',
    applicantCode: 'APP-2026-000001',
    applicantName: 'محمود حسن علي',
    branchId: null,
    stageId: FIRST,
    stageKey: 'first',
    stageOrder: 1,
    stageName: { ar: 'المقابلة الأولى', en: 'First interview' },
    status: 'waiting' as InterviewStatus,
    outcome: 'pending',
    scheduledAt: null,
    startedAt: null,
    startedBy: null,
    panel: [],
    location: null,
    notes: null,
    version: 0,
    ...over,
  }) as unknown as InterviewDto;

const store = (locale: Locale) =>
  configureStore({
    reducer: {
      locale: localeSlice.reducer,
      auth: authSlice.reducer,
      ui: uiSlice.reducer,
    },
    preloadedState: {
      // `dir` rides with the locale, which is how the shell knows to mirror — the Arabic case
      // below is a real right-to-left render, not an Arabic string in a left-to-right page.
      locale: { locale, dir: (locale === 'ar' ? 'rtl' : 'ltr') as 'rtl' | 'ltr' },
      auth: {
        me: {
          id: 'u1',
          permissions: Object.fromEntries(GRANTS.map((p) => [p, 'organization'])),
        } as unknown as MeDto,
        status: 'signedIn' as const,
      },
      ui: { theme: 'light' as const, sidebarOpen: false },
    },
  });

/** The queue as it renders for one stage, with the list and the stage catalog already answered. */
const queue = (
  stageId: string,
  mode: 'evaluation' | 'decisionOnly',
  rows: InterviewDto[],
  status: InterviewStatus = 'waiting',
  locale: Locale = 'en',
): string => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  qc.setQueryData(['hr', 'interviewStages', 'active'], {
    items: [stage(FIRST, 'evaluation', 1), stage(SECOND, 'decisionOnly', 2)],
    meta: { page: 1, pageSize: 100, totalItems: 2, totalPages: 1 },
  });
  qc.setQueryData(
    listKey('hr', 'interviews', {
      page: 1,
      pageSize: 25,
      stageId,
      status,
      outcome: [],
      applicantId: '',
      search: '',
      interviewerId: '',
      branchId: [],
      scheduledFrom: '',
      scheduledTo: '',
      sortBy: 'scheduledAt',
      sortDir: 'asc',
    }),
    { items: rows, meta: { page: 1, pageSize: 25, totalItems: rows.length, totalPages: 1 } },
  );
  const path = `/interviews/stage/${stageId}`;
  return renderToStaticMarkup(
    <Provider store={store(locale)}>
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={[`${path}?status=${status}`]}>
          <Routes>
            <Route path="/interviews/stage/:stageId" element={<InterviewStageQueuePage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    </Provider>,
  );
};

// ── 1. The name ─────────────────────────────────────────────────────────────

describe('the candidate’s name', () => {
  it('is a link to their file at the first interview', () => {
    const markup = queue(FIRST, 'evaluation', [row()]);
    expect(markup).toContain('href="/interviews/iv-1"');
    // The name itself is what carries the link, not an icon or the whole row.
    expect(markup).toMatch(/<a [^>]*href="\/interviews\/iv-1"[^>]*>محمود حسن علي<\/a>/);
  });

  it('looks and behaves like a link: pointer, hover underline, keyboard focus', () => {
    const markup = queue(FIRST, 'evaluation', [row()]);
    const anchor = /<a [^>]*href="\/interviews\/iv-1"[^>]*>/.exec(markup)?.[0] ?? '';
    expect(anchor).toContain('cursor-pointer');
    expect(anchor).toContain('hover:underline');
    expect(anchor).toContain('focus-visible:ring-2');
    // An anchor with an href is focusable and enter-activatable by the platform — no key handler
    // of our own, which is exactly why it must stay an anchor and not become a div.
    expect(anchor).not.toContain('onclick');
  });

  it('is NOT a link at the second interview — that queue is left as it was', () => {
    const markup = queue(SECOND, 'decisionOnly', [row({ stageId: SECOND, stageOrder: 2 })]);
    expect(markup).not.toContain('href="/interviews/iv-1"');
    expect(markup).toContain('محمود حسن علي');
  });

  it('names the destination, so the link is not a bare name', () => {
    const markup = queue(FIRST, 'evaluation', [row()]);
    expect(markup).toContain(translate('en', 'interviews.row.openFile'));
  });
});

// ── 2. Starting stays on the page ───────────────────────────────────────────

describe('starting the round', () => {
  it('does not navigate — the defect this change exists to remove', () => {
    const start = PAGE.slice(PAGE.indexOf('const startRow'), PAGE.indexOf('const columns'));
    expect(start).toContain('startScheduled.mutateAsync');
    expect(start).toContain('startNow.mutateAsync');
    expect(start).not.toContain('navigate(');
  });

  it('follows the row to «In progress», where its two buttons are', () => {
    const start = PAGE.slice(PAGE.indexOf('const startRow'), PAGE.indexOf('const columns'));
    expect(start).toContain("patch({ status: 'inProgress' })");
  });

  it('offers Start while the round is waiting, behind the grant starting has always needed', () => {
    const markup = queue(FIRST, 'evaluation', [row()]);
    expect(markup).toContain(translate('en', 'interviews.actions.start'));
    expect(PAGE).toContain('<Can permission="interview.create">');
  });

  it('leaves no row click behind at either stage', () => {
    expect(PAGE).not.toContain('onRowClick');
  });
});

// ── 3. Deciding in the row ──────────────────────────────────────────────────

describe('a started round', () => {
  const started = row({ status: 'inProgress', startedAt: '2026-12-01T09:00:00.000Z' });

  it('shows Approve and Reject in its row', () => {
    const markup = queue(FIRST, 'evaluation', [started], 'inProgress');
    expect(markup).toContain(translate('en', 'interviews.eval.approve'));
    expect(markup).toContain(translate('en', 'interviews.eval.reject'));
  });

  it('shows them only once started — a waiting row offers Start instead', () => {
    const waiting = queue(FIRST, 'evaluation', [row()]);
    expect(waiting).toContain(translate('en', 'interviews.actions.start'));
    expect(waiting).not.toContain(translate('en', 'interviews.eval.approve'));
  });

  it('puts them behind the same grant the candidate’s own page asks to decide with', () => {
    // So the table can never close a round the file would have refused.
    expect(PAGE).toContain('<Can permission="interview.decide">');
  });

  it('reads as its outcome once closed', () => {
    const markup = queue(
      FIRST,
      'evaluation',
      [row({ status: 'completed', outcome: 'passed' })],
      'completed',
    );
    expect(markup).toContain(translate('en', 'interviews.eval.approved'));
  });
});

describe('a rejected round', () => {
  const rejected = (stageId: string) => row({ stageId, status: 'completed', outcome: 'failed' });

  it('can have its decision changed from the row, at both stages', () => {
    const edit = translate('en', 'interviews.actions.editDecision');
    expect(queue(FIRST, 'evaluation', [rejected(FIRST)], 'completed')).toContain(edit);
    expect(queue(SECOND, 'decisionOnly', [rejected(SECOND)], 'completed')).toContain(edit);
    const passed = row({ status: 'completed', outcome: 'passed' });
    expect(queue(FIRST, 'evaluation', [passed], 'completed')).not.toContain(edit);
  });
});

// ── 4. One way to finish, whichever screen it was pressed on ────────────────

describe('the table and the file cannot drift apart', () => {
  it('decides through the one shared dialog, at both stages', () => {
    // Two call sites of DecideButtons (one per stage) and exactly one dialog for both.
    expect(PAGE.match(/<DecideButtons/g)?.length).toBe(2);
    expect(PAGE.match(/<QuickDecideDialog/g)?.length).toBe(1);
  });

  it('and that dialog closes the round through the same operations the file uses', () => {
    // `quickDecide` evaluates, skips and then calls the SAME `decide` the file's own dialog calls
    // — asserted on the API side; here it is enough that the table has no decide path of its own.
    expect(DIALOG_SOURCE).toContain('useQuickDecideInterviews');
    expect(PAGE).not.toContain('useDecideInterview');
    expect(PAGE).not.toContain('submitInterviewEvaluation');
  });

  it('warns that this way stores no rating, at the first interview only', () => {
    expect(PAGE).toContain('withoutRating={!decisionOnly}');
    expect(DIALOG_SOURCE).toContain("t('interviews.quick.noRating')");
  });
});

// ── 5. Both languages ───────────────────────────────────────────────────────

describe('every new word is written in both languages', () => {
  const ADDED = ['interviews.row.hint', 'interviews.row.openFile', 'interviews.quick.noRating'];

  it.each(ADDED)('%s resolves, and is not its own key', (key) => {
    for (const locale of ['en', 'ar'] as const) {
      const value = translate(locale, key);
      expect(value, `${key} @ ${locale}`).not.toBe(key);
      expect(value.trim().length).toBeGreaterThan(0);
    }
  });

  it('says something different in Arabic than in English', () => {
    for (const key of ADDED) {
      expect(translate('ar', key)).not.toBe(translate('en', key));
    }
  });

  it('shows the queue its own hint, not the decision-only one', () => {
    const first = queue(FIRST, 'evaluation', [row()]);
    expect(first).toContain(translate('en', 'interviews.row.hint'));
    expect(first).not.toContain(translate('en', 'interviews.quick.queueHint'));

    const second = queue(SECOND, 'decisionOnly', [row({ stageId: SECOND })]);
    expect(second).toContain(translate('en', 'interviews.quick.queueHint'));
  });

  it('renders the Arabic queue right-to-left with the Arabic words', () => {
    const markup = queue(FIRST, 'evaluation', [row()], 'waiting', 'ar');
    expect(markup).toContain(translate('ar', 'interviews.row.hint'));
    expect(markup).toContain(translate('ar', 'interviews.actions.start'));
  });
});
