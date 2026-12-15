// «مهمات الموظفين» — the board and the task page, proven against what they render, in both locales
// (docs/12-planning/it-employee-tasks-design.md §3): the six columns and their counts; a card's step
// button; «بانتظار تأكيدك»; the views by the reader's keys; the «المسندة إليّ» empty state; the post,
// the people and «الحساب موقوف»; the actions by abilities; the comment box absent for a reader;
// «المهمة مغلقة» on a closed task; a failed background read that leaves the page as it is; and a
// thumbnail that could not be shown, offered again. What a drop means and the image rule are
// `lib/employee-tasks.spec.ts`. After go-live (§13): the card's three people with their first names
// and «+N», a face's photo or initials, the picker while no IT department is chosen, and the zoom's
// buttons in the full-size view.
import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  type DataScope,
  type ItEmployeeTaskAbilitiesDto,
  type ItEmployeeTaskBoardDto,
  type ItEmployeeTaskCardDto,
  type ItEmployeeTaskDto,
  type ItEmployeeTaskStatus,
  type ItEmployeeTaskThreadEntryDto,
  type ListItEmployeeTasksQuery,
  type Locale,
  type MeDto,
} from '@ecms/contracts';
import { localeSlice } from '../../../store/localeSlice';
import { authSlice } from '../../../store/authSlice';
import { uiSlice } from '../../../store/uiSlice';
import { translate } from '../../../platform/localization/i18n';
import { ApiError } from '../../../shared/lib/api-client';
import { employeeTaskKeys } from '../api/employee-tasks-api';
import { BOARD_COLUMNS } from '../lib/employee-tasks';
import { FullSizeImage, PendingImageList, TaskImageThumbs } from '../components/EmployeeTaskImages';
import { FaceView } from '../components/PersonFace';
import { TaskPeopleResults } from '../components/TaskPeoplePicker';
import { EmployeeTasksPage } from './EmployeeTasksPage';
import { EmployeeTaskPage } from './EmployeeTaskPage';
import { formatNumber, formatPercent } from '../../../shared/lib/format';
import { withReaderDigits } from '../../../shared/lib/reader-digits-fixture';

(globalThis as Record<string, unknown>).document ??= { body: {} };
vi.mock('react-dom', async () => {
  const actual = await vi.importActual<Record<string, unknown>>('react-dom');
  return { ...actual, createPortal: (node: unknown) => node };
});

const LOCALES: Locale[] = ['ar', 'en'];
const ME = 'u-me';
const TASK = '65b000000000000000000101';

const me = (permissions: Record<string, DataScope>): MeDto =>
  ({
    id: ME,
    email: null,
    username: '01-00042',
    mustChangePassword: false,
    name: { firstName: { ar: 'سامي', en: 'Sami' }, lastName: { ar: 'فؤاد', en: 'Fouad' } },
    locale: 'ar',
    theme: 'system',
    navLayout: 'rail',
    branchId: null,
    branchIds: [],
    employeeId: 'e-42',
    permissions,
    isPrivileged: false,
    flags: {},
    totpEnabled: false,
    external: null,
  }) as unknown as MeDto;

/** An employee login: the view key through self-service, at `own`. */
const EMPLOYEE: Record<string, DataScope> = { 'itEmployeeTask.view': 'own' };
/** A department manager who gives tasks. */
const MANAGER: Record<string, DataScope> = {
  'itEmployeeTask.view': 'own',
  'itEmployeeTask.assign': 'department',
};

const abilities = (over: Partial<ItEmployeeTaskAbilitiesDto> = {}): ItEmployeeTaskAbilitiesDto => ({
  report: false,
  manage: false,
  comment: false,
  confirm: false,
  addPostImages: false,
  ...over,
});

const card = (over: Partial<ItEmployeeTaskCardDto>): ItEmployeeTaskCardDto => ({
  id: 't-1',
  code: 'TSK-00001',
  title: 'تحديث برنامج الخزينة',
  program: { id: 'p-1', name: 'نظام الخزينة' },
  dueDate: '2026-01-10',
  status: 'new',
  assignees: [{ userId: ME, name: { ar: 'سامي فؤاد', en: 'Sami Fouad' }, step: 'pending' }],
  createdBy: { userId: 'u-boss', name: { ar: 'نادر حلمي', en: 'Nader Helmy' } },
  commentCount: 2,
  imageCount: 1,
  lastActivityAt: '2026-12-07T08:00:00.000Z',
  abilities: abilities({ report: true, comment: true }),
  ...over,
});

const counts = (over: Partial<Record<ItEmployeeTaskStatus, number>> = {}) => ({
  new: 0,
  received: 0,
  inProgress: 0,
  postponed: 0,
  awaitingConfirmation: 0,
  confirmed: 0,
  cancelled: 0,
  ...over,
});

const BOARD: ItEmployeeTaskBoardDto = {
  cards: [
    card({}),
    card({
      id: 't-2',
      code: 'TSK-00002',
      title: 'مراجعة صلاحيات البرنامج',
      status: 'inProgress',
      dueDate: '2999-12-31',
      assignees: [
        { userId: ME, name: { ar: 'سامي فؤاد', en: 'Sami Fouad' }, step: 'working' },
        { userId: 'u-2', name: { ar: 'هالة منير', en: 'Hala Mounir' }, step: 'postponed' },
      ],
    }),
    card({
      id: 't-3',
      code: 'TSK-00003',
      title: 'تجهيز تقرير الشهر',
      status: 'awaitingConfirmation',
      program: null,
      dueDate: null,
      assignees: [
        { userId: 'u-2', name: { ar: 'هالة منير', en: 'Hala Mounir' }, step: 'finished' },
      ],
      createdBy: { userId: ME, name: { ar: 'سامي فؤاد', en: 'Sami Fouad' } },
      abilities: abilities({ manage: true, comment: true, confirm: true }),
    }),
  ],
  // The server's counts — more than the cards, as when the 500 are cut short.
  counts: counts({ new: 4, inProgress: 7, awaitingConfirmation: 1, confirmed: 12 }),
  truncated: false,
};

/** A background read that failed with the last answer still held: status `error`, data kept. */
const failRead = (
  qc: QueryClient,
  queryKey: readonly unknown[],
  error: ApiError,
  fetching = false,
): void => {
  const query = qc.getQueryCache().find({ queryKey });
  if (query === undefined) throw new Error(`no query ${JSON.stringify(queryKey)}`);
  query.setState({
    ...query.state,
    fetchStatus: fetching ? 'fetching' : 'idle',
    status: 'error',
    error,
    // After the last good read, as a later poll's failure is.
    errorUpdatedAt: query.state.dataUpdatedAt + 1,
    fetchFailureCount: 1,
  });
};

const renderBoard = (
  locale: Locale,
  permissions: Record<string, DataScope>,
  query: ListItEmployeeTasksQuery,
  board: ItEmployeeTaskBoardDto,
  path = '/it/employee-tasks',
  failed?: ApiError,
): string => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  qc.setQueryData(employeeTaskKeys.board(query), board);
  if (failed !== undefined) failRead(qc, employeeTaskKeys.board(query), failed);
  return wrap(locale, permissions, path, '/it/employee-tasks', <EmployeeTasksPage />, qc);
};

const wrap = (
  locale: Locale,
  permissions: Record<string, DataScope>,
  path: string,
  pattern: string,
  node: JSX.Element,
  qc: QueryClient,
): string => {
  const store = configureStore({
    reducer: { locale: localeSlice.reducer, auth: authSlice.reducer, ui: uiSlice.reducer },
    preloadedState: {
      locale: { locale, dir: locale === 'ar' ? ('rtl' as const) : ('ltr' as const) },
      auth: { me: me(permissions), status: 'signedIn' as const },
      ui: { theme: 'light' as const, sidebarOpen: false },
    },
  });
  return renderToStaticMarkup(
    <Provider store={store}>
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path={pattern} element={node} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    </Provider>,
  );
};

const text = (markup: string): string =>
  markup
    .replace(/<[^>]*>/gu, ' ')
    .replaceAll('&quot;', '"')
    .replaceAll('&#x27;', "'")
    .replace(/\s+/gu, ' ');

/** The markup of the element carrying `attr`, to ITS closing tag — nested ones counted. */
const block = (html: string, attr: string, tag: string): string => {
  const start = html.indexOf(attr);
  expect(start, attr).toBeGreaterThan(-1);
  const open = html.lastIndexOf(`<${tag}`, start);
  const tags = new RegExp(`<${tag}[\\s>]|</${tag}>`, 'gu');
  tags.lastIndex = open;
  let depth = 0;
  for (let m = tags.exec(html); m !== null; m = tags.exec(html)) {
    depth += m[0].startsWith('</') ? -1 : 1;
    if (depth === 0) return html.slice(open, m.index + m[0].length);
  }
  return html.slice(open);
};

describe.each(LOCALES)('the board — %s', (locale) => {
  const tr = (key: string, params?: Record<string, string | number>): string =>
    translate(locale, key, params);
  const employee = (): string => renderBoard(locale, EMPLOYEE, { view: 'assignedToMe' }, BOARD);

  it('keeps each card’s screen-reader text inside the card, so the page never scrolls sideways', () => {
    const html = employee();
    const cards = [...html.matchAll(/<article[^>]*data-task-card="[^"]*"[^>]*>/gu)].map(
      (m) => m[0],
    );
    expect(cards.length).toBeGreaterThan(0);
    for (const card of cards) expect(card).toMatch(/class="relative /u);
    expect(html).toContain('class="sr-only"');
  });

  it('draws the six columns in order, each with the server’s count', () => {
    const html = employee();
    const columns = [...html.matchAll(/data-task-column="([^"]+)"/gu)].map((m) => m[1]);
    expect(columns).toEqual([...BOARD_COLUMNS]);
    const count = (status: string): string =>
      text(block(html, `data-column-count="${status}"`, 'span')).trim();
    // The reader's digits («الأرقام»), Latin by default, through the shared helper.
    const digits = (n: number): string => formatNumber(n, locale);
    expect(count('new')).toBe(digits(4));
    expect(count('inProgress')).toBe(digits(7));
    expect(count('confirmed')).toBe(digits(12));
    expect(count('postponed')).toBe(digits(0));
    for (const status of BOARD_COLUMNS) {
      expect(text(block(html, `data-task-column="${status}"`, 'section'))).toContain(
        tr(`it.employeeTasks.status.${status}`),
      );
    }
    // «ملغاة» only with «عرض الملغاة».
    expect(html).not.toContain('data-task-column="cancelled"');
  });

  it('adds «ملغاة» as a seventh column at the end with «عرض الملغاة»', () => {
    const html = renderBoard(
      locale,
      EMPLOYEE,
      { view: 'assignedToMe', includeCancelled: true },
      BOARD,
      '/it/employee-tasks?cancelled=true',
    );
    const columns = [...html.matchAll(/data-task-column="([^"]+)"/gu)].map((m) => m[1]);
    expect(columns).toEqual([...BOARD_COLUMNS, 'cancelled']);
  });

  it('puts each card in its column, with the code, the title and the program', () => {
    const html = employee();
    const first = text(block(html, 'data-task-card="t-1"', 'article'));
    expect(first).toContain('TSK-00001');
    expect(first).toContain('تحديث برنامج الخزينة');
    expect(first).toContain('نظام الخزينة');
    expect(block(html, 'data-task-column="new"', 'section')).toContain('data-task-card="t-1"');
    expect(block(html, 'data-task-column="inProgress"', 'section')).toContain(
      'data-task-card="t-2"',
    );
  });

  it('offers an assignee the step after their own on the card', () => {
    const html = employee();
    const first = block(html, 'data-task-card="t-1"', 'article');
    expect(first).toContain('data-next-step="received"');
    expect(text(first)).toContain(tr('it.employeeTasks.stepAction.received'));
    const second = block(html, 'data-task-card="t-2"', 'article');
    expect(second).toContain('data-next-step="finished"');
    expect(text(second)).toContain(tr('it.employeeTasks.stepAction.finished'));
    // A manager's card offers no step — and says «بانتظار تأكيدك».
    const third = block(html, 'data-task-card="t-3"', 'article');
    expect(third).not.toContain('data-next-step');
    expect(text(third)).toContain(tr('it.employeeTasks.awaitingYou'));
  });

  it('reds a due date whose Cairo day has passed, flags «مؤجلة», and draws initials with a step dot', () => {
    const html = employee();
    expect(block(html, 'data-task-card="t-1"', 'article')).toContain('data-task-due="overdue"');
    const second = block(html, 'data-task-card="t-2"', 'article');
    expect(second).toContain('data-task-due="due"');
    expect(second).toContain('data-task-postponed=""');
    expect(second).toContain('data-card-assignee="working"');
    expect(second).toContain('data-card-assignee="postponed"');
    expect(text(second)).toContain(locale === 'ar' ? 'سف' : 'SF');
  });

  it('makes every card draggable, onto a board that is one drop target', () => {
    const html = employee();
    expect(block(html, 'data-task-card="t-1"', 'article')).toContain('draggable="true"');
    expect(html).toContain('data-task-board=""');
  });

  it('offers an employee only «المسندة إليّ», and no «مهمة جديدة»', () => {
    const theirs = BOARD.cards.filter((c) => c.createdBy.userId !== ME);
    const html = renderBoard(
      locale,
      EMPLOYEE,
      { view: 'assignedToMe' },
      { ...BOARD, cards: theirs },
    );
    const views = [...html.matchAll(/data-task-view="([^"]+)"/gu)].map((m) => m[1]);
    expect(views).toEqual(['assignedToMe']);
    expect(html).not.toContain('data-new-task');
    // The assignee filter is off «المسندة إليّ».
    expect(html).not.toContain(`aria-label="${tr('it.employeeTasks.filters.assignee')}"`);
  });

  it('offers «التي أسندتها» to someone the board shows a task they created', () => {
    // The key since taken away: what they gave is still theirs to find.
    const html = employee();
    const views = [...html.matchAll(/data-task-view="([^"]+)"/gu)].map((m) => m[1]);
    expect(views).toEqual(['assignedToMe', 'createdByMe']);
  });

  it('opens an assigner on «كل المهام», with «مهمة جديدة» and the three views', () => {
    const html = renderBoard(locale, MANAGER, { view: 'all' }, BOARD);
    const views = [...html.matchAll(/data-task-view="([^"]+)"/gu)].map((m) => m[1]);
    expect(views).toEqual(['assignedToMe', 'createdByMe', 'all']);
    expect(block(html, 'data-task-view="all"', 'button')).toContain('aria-pressed="true"');
    expect(html).toContain('data-new-task=""');
    expect(text(html)).toContain(tr('it.employeeTasks.new'));
    expect(html).toContain(`aria-label="${tr('it.employeeTasks.filters.assignee')}"`);
  });

  it('lists the programs and the assignees from the cards themselves', () => {
    const html = renderBoard(locale, MANAGER, { view: 'all' }, BOARD);
    const program = block(html, `aria-label="${tr('it.employeeTasks.fields.program')}"`, 'select');
    expect(text(program)).toContain('نظام الخزينة');
    const assignee = block(
      html,
      `aria-label="${tr('it.employeeTasks.filters.assignee')}"`,
      'select',
    );
    expect(text(assignee)).toContain(locale === 'ar' ? 'هالة منير' : 'Hala Mounir');
  });

  it('says «لا توجد مهام مسندة إليك» on an empty «المسندة إليّ»', () => {
    const html = renderBoard(
      locale,
      EMPLOYEE,
      { view: 'assignedToMe' },
      {
        cards: [],
        counts: counts(),
        truncated: false,
      },
    );
    expect(text(html)).toContain(tr('it.employeeTasks.empty.assignedToMe'));
    expect(html).not.toContain('data-task-board');
  });

  it('says «لم تُسند مهام بعد» on an empty «التي أسندتها»', () => {
    const html = renderBoard(
      locale,
      MANAGER,
      { view: 'createdByMe' },
      { cards: [], counts: counts(), truncated: false },
      '/it/employee-tasks?view=createdByMe',
    );
    expect(text(html)).toContain(tr('it.employeeTasks.empty.createdByMe'));
  });

  it('keeps the board on screen when a background read fails', () => {
    const html = renderBoard(
      locale,
      EMPLOYEE,
      { view: 'assignedToMe' },
      BOARD,
      '/it/employee-tasks',
      new ApiError('INTERNAL', 'Bad gateway', 502),
    );
    expect(html).toContain('data-task-board=""');
    expect(html).toContain('data-task-card="t-1"');
    expect(text(html)).not.toContain(tr('common.error.title'));
  });

  it('says when the 500 cards were cut short', () => {
    const html = renderBoard(
      locale,
      EMPLOYEE,
      { view: 'assignedToMe' },
      { ...BOARD, truncated: true },
    );
    expect(html).toContain('data-task-truncated=""');
  });
});

// ── The task page ─────────────────────────────────────────────────────────────────────────────

const task = (over: Partial<ItEmployeeTaskDto> = {}): ItEmployeeTaskDto => ({
  id: TASK,
  code: 'TSK-00007',
  title: 'تحديث برنامج الخزينة',
  description: 'يُرجى تحديث البرنامج على أجهزة الفرع.',
  program: { id: 'p-1', name: 'نظام الخزينة', publisher: 'شركة البرمجيات' },
  dueDate: '2999-01-31',
  status: 'inProgress',
  version: 3,
  creatorScope: 'department',
  assignees: [
    {
      userId: ME,
      name: { ar: 'سامي فؤاد', en: 'Sami Fouad' },
      code: '01-00042',
      step: 'working',
      note: null,
      stepAt: '2026-12-07T09:00:00.000Z',
      loginActive: true,
    },
    {
      userId: 'u-2',
      name: { ar: 'هالة منير', en: 'Hala Mounir' },
      code: '01-00077',
      step: 'postponed',
      note: 'بانتظار قطعة الغيار',
      stepAt: '2026-12-07T10:00:00.000Z',
      loginActive: false,
    },
  ],
  images: [
    {
      fileId: 'f-post',
      commentId: null,
      fileName: 'screen.png',
      mime: 'image/png',
      size: 1000,
      uploadedBy: 'u-boss',
      uploadedAt: '2026-12-07T08:00:00.000Z',
      removed: false,
    },
    {
      fileId: 'f-gone',
      commentId: 'c-1',
      fileName: 'oops.png',
      mime: 'image/png',
      size: 1000,
      uploadedBy: 'u-2',
      uploadedAt: '2026-12-07T08:30:00.000Z',
      removed: true,
    },
  ],
  confirmed: null,
  cancelled: null,
  createdAt: '2026-12-07T08:00:00.000Z',
  createdBy: { userId: 'u-boss', name: { ar: 'نادر حلمي', en: 'Nader Helmy' } },
  commentCount: 1,
  imageCount: 1,
  lastActivityAt: '2026-12-07T10:00:00.000Z',
  abilities: abilities({ report: true, comment: true }),
  ...over,
});

const entry = (over: Partial<ItEmployeeTaskThreadEntryDto>): ItEmployeeTaskThreadEntryDto => ({
  id: 'e-1',
  type: 'created',
  at: '2026-12-07T08:00:00.000Z',
  actor: { userId: 'u-boss', name: { ar: 'نادر حلمي', en: 'Nader Helmy' } },
  assignee: null,
  fromStep: null,
  toStep: null,
  body: null,
  note: null,
  fileId: null,
  ...over,
});

const THREAD: ItEmployeeTaskThreadEntryDto[] = [
  entry({}),
  entry({
    id: 'e-2',
    type: 'stepReported',
    at: '2026-12-07T09:00:00.000Z',
    actor: { userId: ME, name: { ar: 'سامي فؤاد', en: 'Sami Fouad' } },
    assignee: { userId: ME, name: { ar: 'سامي فؤاد', en: 'Sami Fouad' } },
    fromStep: 'received',
    toStep: 'working',
  }),
  entry({
    id: 'c-1',
    type: 'commented',
    at: '2026-12-07T09:30:00.000Z',
    actor: { userId: 'u-2', name: { ar: 'هالة منير', en: 'Hala Mounir' } },
    body: 'تم رفع لقطة الشاشة.',
  }),
  // A manager's note in the other language, inside an Arabic or an English line.
  entry({
    id: 'e-3',
    type: 'returned',
    at: '2026-12-07T10:00:00.000Z',
    actor: { userId: 'u-boss', name: { ar: 'نادر حلمي', en: 'Nader Helmy' } },
    assignee: { userId: ME, name: { ar: 'سامي فؤاد', en: 'Sami Fouad' } },
    note: 'Installed on 4 PCs only',
  }),
];

const renderTask = (
  locale: Locale,
  permissions: Record<string, DataScope>,
  data: ItEmployeeTaskDto,
  failed?: ApiError,
  threadFailed?: ApiError,
  readingAgain = false,
): string => {
  // A page already open: its reads are as they stand, not read again for this render.
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, refetchOnMount: false } },
  });
  qc.setQueryData(employeeTaskKeys.task(TASK), data);
  qc.setQueryData(employeeTaskKeys.thread(TASK), THREAD);
  if (failed !== undefined) failRead(qc, employeeTaskKeys.task(TASK), failed, readingAgain);
  if (threadFailed !== undefined) failRead(qc, employeeTaskKeys.thread(TASK), threadFailed);
  return wrap(
    locale,
    permissions,
    `/it/employee-tasks/${TASK}`,
    '/it/employee-tasks/:id',
    <EmployeeTaskPage />,
    qc,
  );
};

describe.each(LOCALES)('the task page — %s', (locale) => {
  const tr = (key: string, params?: Record<string, string | number>): string =>
    translate(locale, key, params);

  it('reads as a post: the creator, the code, the title, the description, the program', () => {
    const html = renderTask(locale, EMPLOYEE, task());
    const post = text(block(html, `data-task-post="${TASK}"`, 'article'));
    expect(post).toContain(locale === 'ar' ? 'نادر حلمي' : 'Nader Helmy');
    expect(post).toContain('TSK-00007');
    expect(post).toContain('يُرجى تحديث البرنامج على أجهزة الفرع.');
    expect(post).toContain('نظام الخزينة');
    expect(post).toContain(tr('it.employeeTasks.status.inProgress'));
    // The post's image, as a thumbnail; a comment's removed one in its place says so.
    expect(html).toContain('data-task-image="f-post"');
    expect(html).toContain('data-task-image-removed="f-gone"');
    expect(text(html)).toContain(tr('it.employeeTasks.imageRemoved'));
  });

  it('lists the people with their steps, codes and «الحساب موقوف»', () => {
    const html = renderTask(locale, EMPLOYEE, task());
    const people = block(html, 'data-task-assignees=""', 'ul');
    expect(text(block(people, 'data-task-assignee="u-2"', 'li'))).toContain(
      tr('it.employeeTasks.suspended'),
    );
    expect(text(block(people, 'data-task-assignee="u-2"', 'li'))).toContain('بانتظار قطعة الغيار');
    expect(text(block(people, `data-task-assignee="${ME}"`, 'li'))).not.toContain(
      tr('it.employeeTasks.suspended'),
    );
    expect(text(people)).toContain('01-00077');
    expect(people).toContain('data-task-step="postponed"');
    expect(people).toContain('data-task-step="working"');
  });

  it('gives an assignee their step buttons and the comment box — no manager’s act', () => {
    const html = renderTask(locale, EMPLOYEE, task());
    const steps = [...html.matchAll(/data-step-button="([^"]+)"/gu)].map((m) => m[1]);
    expect(steps).toEqual(['received', 'postponed', 'finished']);
    expect(html).not.toContain('data-manager-actions');
    expect(html).toContain('data-task-composer=""');
  });

  it('gives a manager «تأكيد الإنجاز», «لم تنتهِ — إعادة», «تعديل» and «إلغاء المهمة»', () => {
    const html = renderTask(
      locale,
      MANAGER,
      task({
        status: 'awaitingConfirmation',
        abilities: abilities({ manage: true, comment: true, confirm: true }),
      }),
    );
    const actions = text(block(html, 'data-manager-actions=""', 'div'));
    for (const key of ['confirm', 'return', 'edit', 'cancel']) {
      expect(actions).toContain(tr(`it.employeeTasks.${key}`));
    }
    expect(html).not.toContain('data-step-button');
  });

  it('shows the thread oldest first: one line for a step, the comment with its author and text', () => {
    const html = renderTask(locale, EMPLOYEE, task());
    const thread = block(html, 'data-thread=""', 'ol');
    const order = [
      'data-thread-line="created"',
      'data-thread-line="stepReported"',
      'data-thread-comment="c-1"',
    ].map((mark) => thread.indexOf(mark));
    expect(order.every((at) => at > -1)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(text(block(thread, 'data-thread-line="stepReported"', 'li'))).toContain(
      tr('it.employeeTasks.step.working'),
    );
    const comment = text(block(thread, 'data-thread-comment="c-1"', 'li'));
    expect(comment).toContain('تم رفع لقطة الشاشة.');
    expect(comment).toContain(locale === 'ar' ? 'هالة منير' : 'Hala Mounir');
  });

  it('keeps a note in the other language in its place: isolated inside the line', () => {
    const html = renderTask(locale, EMPLOYEE, task());
    const line = block(html, 'data-thread-line="returned"', 'li');
    expect(line).toContain('«<bdi>Installed on 4 PCs only</bdi>»');
  });

  it('offers no removal of an image already on its way', () => {
    const image = {
      clientFileId: '6f1c2b8e-3a4d-4c5e-9f60-7a8b9c0d1e2f',
      blob: new Blob([new Uint8Array(8)], { type: 'image/png' }),
      fileName: 'screen.png',
      previewUrl: 'blob:screen',
      state: 'ready' as const,
      percent: 0,
      code: null,
    };
    const list = (locked: boolean): string =>
      wrap(
        locale,
        EMPLOYEE,
        '/',
        '/',
        <PendingImageList images={[image]} onRemove={() => undefined} locked={locked} />,
        new QueryClient(),
      );
    expect(list(false)).toContain(`${tr('common.remove')} — screen.png`);
    expect(list(true)).not.toContain(`${tr('common.remove')} — screen.png`);
    expect(list(true)).toContain('screen.png');
  });

  it('shows no comment box to a reader who is not on the task', () => {
    const html = renderTask(
      locale,
      { 'itEmployeeTask.view': 'branch' },
      task({ abilities: abilities() }),
    );
    expect(html).not.toContain('data-task-composer');
    expect(html).not.toContain('data-task-closed');
    expect(html).not.toContain('data-step-button');
    expect(html).not.toContain('data-task-actions');
  });

  it('replaces the comment box by «المهمة مغلقة» on a closed task, and says who closed it', () => {
    const html = renderTask(
      locale,
      MANAGER,
      task({
        status: 'confirmed',
        abilities: abilities({ manage: true }),
        confirmed: {
          by: 'u-boss',
          name: { ar: 'نادر حلمي', en: 'Nader Helmy' },
          at: '2026-12-07T12:00:00.000Z',
          note: 'عمل ممتاز',
        },
      }),
    );
    expect(html).toContain('data-task-closed=""');
    expect(text(html)).toContain(tr('it.employeeTasks.closed'));
    expect(html).not.toContain('data-task-composer');
    // Closed: no step, no manager's act — only an image can still be removed by a manager.
    expect(html).not.toContain('data-manager-actions');
    expect(text(block(html, 'data-task-closing="confirmed"', 'div'))).toContain('عمل ممتاز');
  });

  it('keeps the page — the post, the thread and the comment box with its draft — when a background read fails', () => {
    // The 30-second poll answered 502 during a deploy. The comment box stays mounted, so what was
    // typed in it, its images and any open dialog stay too; the global handling says what failed.
    const html = renderTask(locale, EMPLOYEE, task(), new ApiError('INTERNAL', 'Bad gateway', 502));
    expect(html).toContain(`data-task-post="${TASK}"`);
    expect(html).toContain('data-thread=""');
    expect(html).toContain('data-task-composer=""');
    expect(text(html)).not.toContain(tr('common.error.title'));
    expect(text(html)).not.toContain(tr('it.employeeTasks.unavailable'));
  });

  it('says «هذه المهمة لم تعد متاحة لك» when a later read answers 404, the task still on screen', () => {
    // Removed from the task while it was open: the reader lost it.
    const html = renderTask(locale, EMPLOYEE, task(), new ApiError('NOT_FOUND', 'Not found', 404));
    expect(text(html)).toContain(tr('it.employeeTasks.unavailable'));
    expect(html).not.toContain('data-task-composer');
    expect(html).not.toContain('data-task-post');
  });

  it('waits for the answer when a task lost before is read again, rather than say the old loss first', () => {
    // Added back, the reader opens the task again: the cached 404 is being read afresh.
    const gone = new ApiError('NOT_FOUND', 'Not found', 404);
    const html = renderTask(locale, EMPLOYEE, task(), gone, undefined, true);
    expect(html).toContain('data-task-checking=""');
    expect(text(html)).not.toContain(tr('it.employeeTasks.unavailable'));
    expect(html).not.toContain('data-task-post');
    // Not being read: the loss is said.
    expect(text(renderTask(locale, EMPLOYEE, task(), gone))).toContain(
      tr('it.employeeTasks.unavailable'),
    );
  });

  it('takes the task off the page when a later read answers 403 — no live buttons left behind', () => {
    // The reader lost both task keys while the page was open (a role change, HR-only confinement).
    const html = renderTask(locale, EMPLOYEE, task(), new ApiError('FORBIDDEN', 'Forbidden', 403));
    expect(text(html)).toContain(tr('common.error.title'));
    expect(html).not.toContain('data-task-post');
    expect(html).not.toContain('data-task-composer');
    expect(html).not.toContain('data-thread=""');
  });

  it('keeps the thread — and an image open in it — when a background read of the thread fails', () => {
    const html = renderTask(
      locale,
      EMPLOYEE,
      task(),
      undefined,
      new ApiError('INTERNAL', 'Bad gateway', 502),
    );
    expect(html).toContain('data-thread=""');
    expect(html).toContain('data-task-composer=""');
    expect(text(html)).not.toContain(tr('common.error.title'));
  });

  it('offers a thumbnail that could not be shown again, at a click; one on its way waits', () => {
    const image = task().images[0];
    if (image === undefined) throw new Error('no image');
    const thumbs = (url: string | null | undefined): string =>
      block(
        wrap(
          locale,
          EMPLOYEE,
          '/',
          '/',
          <TaskImageThumbs
            images={[image]}
            urls={url === undefined ? new Map() : new Map([[image.fileId, url]])}
            onRetry={() => undefined}
            canRemove={() => false}
            onRemove={() => undefined}
          />,
          new QueryClient(),
        ),
        `data-task-image="${image.fileId}"`,
        'li',
      );
    const failed = thumbs(null);
    expect(failed).toContain('data-task-image-failed=""');
    expect(block(failed, 'type="button"', 'button')).not.toContain('disabled=""');
    expect(failed).toContain(tr('common.retry'));
    expect(text(failed)).toContain(tr('it.employeeTasks.images.failedToShow'));
    expect(block(thumbs(undefined), 'type="button"', 'button')).toContain('disabled=""');
  });
});

// ── After go-live (§13) ───────────────────────────────────────────────────────────────────────

describe.each(LOCALES)('the people’s faces and first names (§13.2) — %s', (locale) => {
  const tr = (key: string, params?: Record<string, string | number>): string =>
    translate(locale, key, params);
  // The reader's digits («الأرقام»), Latin by default, through the shared helper.
  const digits = (n: number): string => formatNumber(n, locale);

  const FIVE = card({
    id: 't-5',
    code: 'TSK-00005',
    assignees: [
      { userId: 'u-1', name: { ar: 'عبد الله سالم', en: 'Abdel Rahman Salem' }, step: 'working' },
      { userId: 'u-2', name: { ar: 'هالة منير', en: 'Hala Mounir' }, step: 'postponed' },
      { userId: 'u-3', name: { ar: 'نور الدين فهمي', en: 'Nour Eldin Fahmy' }, step: 'received' },
      { userId: 'u-4', name: { ar: 'سامح رأفت', en: 'Sameh Raafat' }, step: 'pending' },
      { userId: 'u-5', name: { ar: 'منى عادل', en: 'Mona Adel' }, step: 'finished' },
    ],
  });

  it('shows up to three people on a card, each with a face and a first name, then «+N»', () => {
    const html = renderBoard(locale, MANAGER, { view: 'all' }, { ...BOARD, cards: [FIVE] });
    const one = block(html, 'data-task-card="t-5"', 'article');
    expect([...one.matchAll(/data-card-assignee="([^"]+)"/gu)].map((m) => m[1])).toEqual([
      'working',
      'postponed',
      'received',
    ]);
    const firsts = [...one.matchAll(/<span[^>]*data-card-first-name=""[^>]*>([^<]*)</gu)].map(
      (m) => m[1],
    );
    expect(firsts).toEqual(
      locale === 'ar' ? ['عبد الله', 'هالة', 'نور الدين'] : ['Abdel Rahman', 'Hala', 'Nour Eldin'],
    );
    // The fourth and fifth are counted, not drawn.
    expect(text(one)).not.toContain(locale === 'ar' ? 'سامح' : 'Sameh');
    expect(text(block(one, 'data-card-more=""', 'li'))).toContain(`+${digits(2)}`);
    expect(digits(2)).toBe('2');
    // A reader who chose Arabic-Indic digits counts the rest in them, in Arabic.
    const arabic = withReaderDigits('arab', () =>
      text(
        block(
          block(
            renderBoard(locale, MANAGER, { view: 'all' }, { ...BOARD, cards: [FIVE] }),
            'data-task-card="t-5"',
            'article',
          ),
          'data-card-more=""',
          'li',
        ),
      ),
    );
    expect(arabic).toContain(locale === 'ar' ? '+٢' : '+2');
    // The full name and step stay for a screen reader and on hover.
    expect(one).toContain(
      `${locale === 'ar' ? 'هالة منير' : 'Hala Mounir'} — ${tr('it.employeeTasks.step.postponed')}`,
    );
    // No photo is known yet: the initials, as before.
    expect(one).not.toContain('data-face-photo');
    expect(text(one)).toContain(locale === 'ar' ? 'هم' : 'HM');
  });

  it('draws no «+N» for three people or fewer', () => {
    const three = card({ id: 't-3p', assignees: FIVE.assignees.slice(0, 3) });
    const html = renderBoard(locale, MANAGER, { view: 'all' }, { ...BOARD, cards: [three] });
    const one = block(html, 'data-task-card="t-3p"', 'article');
    expect([...one.matchAll(/data-card-first-name=""/gu)]).toHaveLength(3);
    expect(one).not.toContain('data-card-more');
  });

  it('keeps the card inside its column: the chips wrap and a long first name is cut', () => {
    const html = renderBoard(locale, MANAGER, { view: 'all' }, { ...BOARD, cards: [FIVE] });
    const one = block(html, 'data-task-card="t-5"', 'article');
    expect(one).toContain('class="flex min-w-0 flex-1 flex-wrap items-center gap-1"');
    for (const name of one.matchAll(/<span[^>]*data-card-first-name=""[^>]*>/gu)) {
      expect(name[0]).toContain('truncate');
      expect(name[0]).toContain('max-w-[6rem]');
    }
  });

  it('draws a face as the photo once known, and as the initials otherwise', () => {
    const face = (photo: string | null): string =>
      wrap(
        locale,
        EMPLOYEE,
        '/',
        '/',
        <FaceView name="هالة منير" photo={photo} className="h-8 w-8" />,
        new QueryClient(),
      );
    const shown = face('blob:hala');
    expect(shown).toContain('data-face-photo=""');
    expect(shown).toContain('src="blob:hala"');
    expect(shown).toContain('alt=""');
    expect(shown).toContain('aria-hidden="true"');
    expect(text(shown)).not.toContain('هم');
    const none = face(null);
    expect(none).not.toContain('<img');
    expect(text(none)).toContain('هم');
  });

  it('keeps the initials on the task page and the thread while no photo is known', () => {
    const html = renderTask(locale, EMPLOYEE, task());
    const people = block(html, 'data-task-assignees=""', 'ul');
    expect(text(block(people, 'data-task-assignee="u-2"', 'li'))).toContain(
      locale === 'ar' ? 'هم' : 'HM',
    );
    expect(text(block(html, 'data-thread-comment="c-1"', 'li'))).toContain(
      locale === 'ar' ? 'هم' : 'HM',
    );
    expect(html).not.toContain('data-face-photo');
  });
});

describe.each(LOCALES)('the people picker (§13.1) — %s', (locale) => {
  const tr = (key: string, params?: Record<string, string | number>): string =>
    translate(locale, key, params);
  const results = (
    permissions: Record<string, DataScope>,
    configured: boolean,
    names: { ar: string; en: string }[] = [],
  ): string =>
    wrap(
      locale,
      permissions,
      '/',
      '/',
      <TaskPeopleResults
        pending={false}
        answer={{
          configured,
          items: names.map((name, i) => ({
            userId: `u-${String(i)}`,
            name,
            code: `01-0000${String(i)}`,
          })),
          meta: { page: 1, pageSize: 20, totalItems: names.length, totalPages: 1 },
        }}
        chosen={new Set()}
        full={false}
        onToggle={() => undefined}
      />,
      new QueryClient(),
    );

  it('says no IT department is chosen yet, instead of «لا توجد نتائج»', () => {
    const html = results(MANAGER, false);
    expect(html).toContain('data-task-people-unconfigured=""');
    expect(text(html)).toContain(tr('it.employeeTasks.people.notConfigured'));
    expect(text(html)).not.toContain(tr('it.employeeTasks.people.noResults'));
    // It names the settings card as the help-desk settings page shows it.
    expect(tr('it.employeeTasks.people.notConfigured')).toContain(
      `«${tr('it.technicians.title')}»`,
    );
  });

  it('links to the help-desk settings only for a reader who may choose the departments', () => {
    expect(results(MANAGER, false)).not.toContain('href="/it/helpdesk-settings"');
    // The page asks `itSlaPolicy.manage`; its «فنيو الدعم الفني» card asks `setting.edit`.
    const admin = results(
      { ...MANAGER, 'itSlaPolicy.manage': 'organization', 'setting.edit': 'organization' },
      false,
    );
    expect(admin).toContain('href="/it/helpdesk-settings"');
    expect(text(admin)).toContain(tr('it.employeeTasks.people.openSettings'));
    expect(admin).not.toContain('data-task-people-ask-admin');
  });

  it('tells anyone who cannot choose them to ask an administrator — the page alone is not enough', () => {
    for (const permissions of [
      MANAGER,
      { ...MANAGER, 'itSlaPolicy.manage': 'organization' },
      { ...MANAGER, 'setting.edit': 'organization' },
    ] as Record<string, DataScope>[]) {
      const html = results(permissions, false);
      expect(html).not.toContain('href="/it/helpdesk-settings"');
      expect(html).toContain('data-task-people-ask-admin=""');
      expect(text(html)).toContain(tr('it.employeeTasks.people.askAdmin'));
    }
  });

  it('says «لا توجد نتائج» for a search that matches no IT staff', () => {
    const html = results(MANAGER, true);
    expect(text(html)).toContain(tr('it.employeeTasks.people.noResults'));
    expect(html).not.toContain('data-task-people-unconfigured');
  });

  it('marks the reader’s own row «أنت» — a creator may give a task to themselves (§14)', () => {
    const html = (wrapResults: { userId: string; name: { ar: string; en: string } }[]): string =>
      wrap(
        locale,
        MANAGER,
        '/',
        '/',
        <TaskPeopleResults
          pending={false}
          answer={{
            configured: true,
            items: wrapResults.map((row, i) => ({ ...row, code: `01-0000${String(i)}` })),
            meta: { page: 1, pageSize: 20, totalItems: wrapResults.length, totalPages: 1 },
          }}
          chosen={new Set()}
          full={false}
          onToggle={() => undefined}
        />,
        new QueryClient(),
      );
    const rows = html([
      { userId: ME, name: { ar: 'سامي فؤاد', en: 'Sami Fouad' } },
      { userId: 'u-2', name: { ar: 'هالة منير', en: 'Hala Mounir' } },
    ]);
    expect(rows.split('data-task-person-me=""').length - 1).toBe(1);
    const mine = block(rows, 'aria-pressed="false"', 'button');
    expect(text(mine)).toContain(locale === 'ar' ? 'سامي فؤاد' : 'Sami Fouad');
    expect(text(mine)).toContain(tr('it.employeeTasks.people.you'));
  });

  it('leaves the reader out on an edit of a task someone else gave (§14)', () => {
    const rows = wrap(
      locale,
      MANAGER,
      '/',
      '/',
      <TaskPeopleResults
        pending={false}
        answer={{
          configured: true,
          items: [
            { userId: ME, name: { ar: 'سامي فؤاد', en: 'Sami Fouad' }, code: '01-00000' },
            { userId: 'u-2', name: { ar: 'هالة منير', en: 'Hala Mounir' }, code: '01-00001' },
          ],
          meta: { page: 1, pageSize: 20, totalItems: 2, totalPages: 1 },
        }}
        chosen={new Set()}
        full={false}
        onToggle={() => undefined}
        offerSelf={false}
      />,
      new QueryClient(),
    );
    expect(rows).not.toContain(locale === 'ar' ? 'سامي فؤاد' : 'Sami Fouad');
    expect(rows).not.toContain('data-task-person-me');
    expect(text(rows)).toContain(locale === 'ar' ? 'هالة منير' : 'Hala Mounir');
  });

  it('shows each person found with a face, the name and the code', () => {
    const html = results(MANAGER, true, [{ ar: 'هالة منير', en: 'Hala Mounir' }]);
    const row = block(html, 'aria-pressed="false"', 'button');
    expect(text(row)).toContain(locale === 'ar' ? 'هالة منير' : 'Hala Mounir');
    expect(text(row)).toContain('01-00000');
    expect(text(row)).toContain(locale === 'ar' ? 'هم' : 'HM');
    expect(row).toContain('rounded-full');
  });
});

describe.each(LOCALES)('the zoom of the full-size view (§13.3) — %s', (locale) => {
  const tr = (key: string, params?: Record<string, string | number>): string =>
    translate(locale, key, params);
  const view = (): string =>
    wrap(
      locale,
      EMPLOYEE,
      '/',
      '/',
      <FullSizeImage open url="blob:screen" title="screen" onClose={() => undefined} />,
      new QueryClient(),
    );

  it('opens at 100%, with «تكبير», «تصغير» and «ملاءمة الشاشة» around the percentage', () => {
    const html = view();
    const tools = block(html, 'data-zoom-tools=""', 'div');
    const order = ['data-zoom-out', 'data-zoom-percent', 'data-zoom-in', 'data-zoom-fit'].map(
      (mark) => tools.indexOf(mark),
    );
    expect(order.every((at) => at > -1)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    // The reader's digits and percent sign («الأرقام»): «100%» by default, «١٠٠٪» for a reader
    // who chose Arabic-Indic; the catalogue text writes no sign of its own.
    const percent = formatPercent(100, locale);
    expect(text(block(tools, 'data-zoom-percent=""', 'output'))).toContain(
      tr('it.employeeTasks.zoom.percent', { percent }),
    );
    expect(text(block(tools, 'data-zoom-percent=""', 'output'))).toContain('100');
    const arabic = withReaderDigits('arab', () =>
      text(block(block(view(), 'data-zoom-tools=""', 'div'), 'data-zoom-percent=""', 'output')),
    );
    expect(arabic).toContain(locale === 'ar' ? '١٠٠٪' : '100%');
    expect(block(tools, 'data-zoom-in=""', 'button')).toContain(
      `aria-label="${tr('it.employeeTasks.zoom.in')}"`,
    );
    expect(block(tools, 'data-zoom-out=""', 'button')).toContain(
      `aria-label="${tr('it.employeeTasks.zoom.out')}"`,
    );
    expect(text(block(tools, 'data-zoom-fit=""', 'button'))).toContain(
      tr('it.employeeTasks.zoom.fit'),
    );
    // At 100% there is nothing to zoom out of, and nothing to fit.
    expect(block(tools, 'data-zoom-out=""', 'button')).toContain('disabled=""');
    expect(block(tools, 'data-zoom-fit=""', 'button')).toContain('disabled=""');
    expect(block(tools, 'data-zoom-in=""', 'button')).not.toContain('disabled=""');
  });

  it('draws the image fitted, in a zoom area that takes the fingers and the keys', () => {
    const html = view();
    const area = block(html, 'data-zoom-area=""', 'div');
    expect(area).toContain('touch-none');
    expect(area).toContain('overflow-hidden');
    expect(area).toContain('tabindex="0"');
    expect(area).toContain(`aria-label="${tr('it.employeeTasks.zoom.area')}"`);
    expect(area).toContain('max-h-[calc(70vh-2rem)]');
    expect(area).toContain('transform:translate(0px, 0px) scale(1)');
  });
});
