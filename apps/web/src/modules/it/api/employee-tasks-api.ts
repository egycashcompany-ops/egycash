// IT › «مهمات الموظفين» (FR-23, docs/12-planning/it-employee-tasks-design.md §7.1, §7.4) — the calls,
// the query keys and the hooks, in one file of their own, as the fingerprint pages keep theirs.
// `employee-tasks-contract.spec.ts` checks every path here against the API's router.
//
// LIVE BY POLLING, NOT BY A TOPIC (§4, §7.5). The board and the task page read again every 30 seconds
// while the tab is visible — `refetchInterval`, which React Query pauses while the tab is hidden —
// and when the window gets the focus back. A person who taps a notification opens the task page,
// whose first read is fresh.
//
// IMAGES ARE PRIVATE FILES. Each is read with the reader's token (`fetchBlob`: an `<img src>` would
// send none) and shown from an object URL kept per file id OUTSIDE the polled queries
// (`components/EmployeeTaskImages.tsx`), so a refresh every 30 seconds never fetches one again.
// A person's photo (§13.2) is read the same way, once for the whole session
// (`components/PersonFace.tsx`).
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  IT_EMPLOYEE_TASK_PEOPLE_PAGE_MAX,
  IT_EMPLOYEE_TASK_THREAD_PAGE_MAX,
  type CancelItEmployeeTask,
  type ConfirmItEmployeeTask,
  type CreateItEmployeeTask,
  type CreateItEmployeeTaskComment,
  type ItEmployeeTaskBoardDto,
  type ItEmployeeTaskDto,
  type ItEmployeeTaskPeoplePageDto,
  type ItEmployeeTaskThreadEntryDto,
  type ListItEmployeeTasksQuery,
  type Paginated,
  type ReportItEmployeeTaskStep,
  type ReturnItEmployeeTask,
  type UpdateItEmployeeTask,
} from '@ecms/contracts';
import {
  buildQuery,
  del,
  fetchBlob,
  get,
  getPage,
  patch,
  post,
  unansweredAs,
  uploadWithProgress,
} from '../../../shared/lib/api-client';
import {
  keepTaskLoss,
  peopleAnswerStaleMs,
  taskPollEvery,
  taskReadIsLost,
  type TaskImageUpload,
} from '../lib/employee-tasks';

const BASE = '/it/employee-tasks';
const KEY = ['it', 'employeeTasks'] as const;

/** Every 30 seconds while the tab is visible (§7.4). */
export const EMPLOYEE_TASKS_POLL_MS = 30_000;

/** The thread is read whole, a page of 100 at a time, up to this many pages. */
const THREAD_PAGES_MAX = 20;

export const employeeTaskKeys = {
  all: KEY,
  board: (query: ListItEmployeeTasksQuery) => [...KEY, 'board', query] as const,
  task: (id: string) => [...KEY, 'task', id] as const,
  thread: (id: string) => [...KEY, 'thread', id] as const,
  people: (search: string) => [...KEY, 'people', search] as const,
  /** Every search of the picker — asked again when the IT departments change (§13.1). */
  peopleAll: [...KEY, 'people'] as const,
};

// ── Reads ───────────────────────────────────────────────────────────────────────────────────

/** The board: the cards, the count of every column and whether the 500 cards were cut short. */
export const getEmployeeTaskBoard = (
  query: ListItEmployeeTasksQuery,
): Promise<ItEmployeeTaskBoardDto> => get<ItEmployeeTaskBoardDto>(`${BASE}${buildQuery(query)}`);

/**
 * The people the assign key may give a task to (§13.1): the IT staff among the active employee
 * logins it reaches, names and codes only — and `configured: false`, with nobody, while no IT
 * department is chosen in «فنيو الدعم الفني».
 */
export const listEmployeeTaskPeople = (
  search: string,
  page = 1,
  pageSize: number = IT_EMPLOYEE_TASK_PEOPLE_PAGE_MAX,
): Promise<ItEmployeeTaskPeoplePageDto> =>
  get<ItEmployeeTaskPeoplePageDto>(`${BASE}/people${buildQuery({ search, page, pageSize })}`);

/**
 * One person's photo (§13.2), through the token — or null for a person without one (the route's
 * 204). A 404 is a person the reader may not see on this page. Kept once for the session
 * (`components/PersonFace.tsx`).
 */
export const fetchEmployeeTaskPersonPhoto = async (userId: string): Promise<Blob | null> => {
  const blob = await fetchBlob(`${BASE}/people/${userId}/photo`);
  // The route's 204: the person has no photo.
  return blob.size === 0 ? null : blob;
};

/** One task, with the reader's `abilities` and each assignee's `loginActive`. */
export const getEmployeeTask = (id: string): Promise<ItEmployeeTaskDto> =>
  get<ItEmployeeTaskDto>(`${BASE}/${id}`);

/** One page of the thread, oldest first. */
export const getEmployeeTaskThreadPage = (
  id: string,
  page: number,
  pageSize: number = IT_EMPLOYEE_TASK_THREAD_PAGE_MAX,
): Promise<Paginated<ItEmployeeTaskThreadEntryDto>> =>
  getPage<ItEmployeeTaskThreadEntryDto>(`${BASE}/${id}/thread${buildQuery({ page, pageSize })}`);

/** The whole thread, oldest first — page after page until the last one. */
export const getEmployeeTaskThread = async (
  id: string,
): Promise<ItEmployeeTaskThreadEntryDto[]> => {
  const entries: ItEmployeeTaskThreadEntryDto[] = [];
  for (let page = 1; page <= THREAD_PAGES_MAX; page += 1) {
    const answer = await getEmployeeTaskThreadPage(id, page);
    entries.push(...answer.items);
    if (page >= answer.meta.totalPages || answer.items.length === 0) break;
  }
  return entries;
};

/** One image's bytes, through the token; the answer is cached a year (a file id never changes). */
export const fetchEmployeeTaskImage = (id: string, fileId: string): Promise<Blob> =>
  fetchBlob(`${BASE}/${id}/images/${fileId}`);

// ── Writes ──────────────────────────────────────────────────────────────────────────────────

/** A repeated `clientRequestId` of the same creator returns the first task (a double tap). */
export const createEmployeeTask = (body: CreateItEmployeeTask): Promise<ItEmployeeTaskDto> =>
  post<ItEmployeeTaskDto>(BASE, body);

/** An edit, on the `version` the form was opened on: someone else's change since is a 409. */
export const updateEmployeeTask = (
  id: string,
  body: UpdateItEmployeeTask,
): Promise<ItEmployeeTaskDto> => patch<ItEmployeeTaskDto>(`${BASE}/${id}`, body);

/** The assignee's own step. */
export const reportEmployeeTaskStep = (
  id: string,
  body: ReportItEmployeeTaskStep,
): Promise<ItEmployeeTaskDto> => post<ItEmployeeTaskDto>(`${BASE}/${id}/step`, body);

export const confirmEmployeeTask = (
  id: string,
  body: ConfirmItEmployeeTask,
): Promise<ItEmployeeTaskDto> => post<ItEmployeeTaskDto>(`${BASE}/${id}/confirm`, body);

export const returnEmployeeTask = (
  id: string,
  body: ReturnItEmployeeTask,
): Promise<ItEmployeeTaskDto> => post<ItEmployeeTaskDto>(`${BASE}/${id}/return`, body);

export const cancelEmployeeTask = (
  id: string,
  body: CancelItEmployeeTask,
): Promise<ItEmployeeTaskDto> => post<ItEmployeeTaskDto>(`${BASE}/${id}/cancel`, body);

/** A comment; its thread row's id is the `commentId` its images go up under. */
export const commentOnEmployeeTask = (
  id: string,
  body: CreateItEmployeeTaskComment,
): Promise<ItEmployeeTaskThreadEntryDto> =>
  post<ItEmployeeTaskThreadEntryDto>(`${BASE}/${id}/comments`, body);

/**
 * One image onto the post (no `commentId`) or onto a comment, reporting its progress; answers with
 * the task. A repeated `clientFileId` adds nothing, so a retry after a lost answer never takes a
 * second place.
 */
export const uploadEmployeeTaskImage = (
  id: string,
  image: TaskImageUpload & { commentId: string | null },
  onProgress?: (percent: number) => void,
): Promise<ItEmployeeTaskDto> => {
  const form = new FormData();
  form.append('clientFileId', image.clientFileId);
  if (image.commentId !== null) form.append('commentId', image.commentId);
  form.append('file', image.blob, image.fileName);
  return uploadWithProgress<ItEmployeeTaskDto>(
    `${BASE}/${id}/images`,
    form,
    onProgress === undefined ? {} : { onProgress },
  );
};

/** An image posted by mistake: its place then reads «أُزيلت الصورة». Answers with the task. */
export const removeEmployeeTaskImage = (id: string, fileId: string): Promise<ItEmployeeTaskDto> =>
  del<ItEmployeeTaskDto>(`${BASE}/${id}/images/${fileId}`);

// ── Hooks ───────────────────────────────────────────────────────────────────────────────────

/** The board, every 30 seconds while visible and again on focus; the last answer stays while it reads. */
export const useEmployeeTaskBoard = (query: ListItEmployeeTasksQuery) =>
  useQuery({
    queryKey: employeeTaskKeys.board(query),
    queryFn: () => getEmployeeTaskBoard(query),
    placeholderData: keepPreviousData,
    refetchInterval: EMPLOYEE_TASKS_POLL_MS,
    refetchOnWindowFocus: true,
  });

/** The task page's two reads, on the same rhythm. A task the reader may not open answers 404. */
export const useEmployeeTask = (id: string) => {
  const qc = useQueryClient();
  return useQuery({
    queryKey: employeeTaskKeys.task(id),
    // A task lost to the reader stays lost until a read answers (`keepTaskLoss`).
    queryFn: () =>
      keepTaskLoss(
        () => getEmployeeTask(id),
        () => qc.getQueryCache().find({ queryKey: employeeTaskKeys.task(id), exact: true }),
      ),
    enabled: id !== '',
    // A task lost to the reader (403, 404) is not asked for again — not on a timer, on focus or on
    // reconnecting: the page says so once.
    refetchInterval: (query) => taskPollEvery(query.state.error, EMPLOYEE_TASKS_POLL_MS),
    refetchOnWindowFocus: (query) => !taskReadIsLost(query.state.error),
    refetchOnReconnect: (query) => !taskReadIsLost(query.state.error),
    // The page says a loss in its own words; the global handler adds no toast for it.
    meta: { pageShows: taskReadIsLost },
    // A first read is fresh: a person who taps a notification sees the task as it is now.
    staleTime: 0,
    retry: false,
  });
};

// The thread keeps no loss of its own, and keeps polling: the task's read decides whether the page
// leaves (it is read only while the task is on screen). A thread refused for good asks for the task
// at once (the task page), and a refusal that passes mends itself at the next poll.
export const useEmployeeTaskThread = (id: string, enabled: boolean) =>
  useQuery({
    queryKey: employeeTaskKeys.thread(id),
    queryFn: () => getEmployeeTaskThread(id),
    enabled: enabled && id !== '',
    refetchInterval: EMPLOYEE_TASKS_POLL_MS,
    refetchOnWindowFocus: true,
    // The page says a loss in its own words; the global handler adds no toast for it.
    meta: { pageShows: taskReadIsLost },
    staleTime: 0,
  });

/** The picker's search, on the server; nothing is asked until something is typed. */
export const useEmployeeTaskPeople = (search: string, enabled: boolean) =>
  useQuery({
    queryKey: employeeTaskKeys.people(search.trim()),
    queryFn: () => listEmployeeTaskPeople(search.trim()),
    enabled: enabled && search.trim() !== '',
    placeholderData: keepPreviousData,
    staleTime: (query) => peopleAnswerStaleMs(query.state.data),
  });

// THE PAGES OWN THESE ERRORS: each press's catch words it in the reader's language (a stale edit
// reloads; a refused drop is said by the board). Declaring `onError` keeps the global notifier quiet
// (shared/lib/query-client.ts), which would toast the same failure a second time.
const pageOwnsTheError = (): void => undefined;

/**
 * The page says a save's failure itself — but a save that met no answer once it had left may have
 * been made (ADR-044 decision 2), so the board and the task are read again to show it if it was.
 */
const readAgainWhenUnknown =
  (refresh: () => void) =>
  (error: unknown): void => {
    if (unansweredAs(error) === 'outcomeUnknown') refresh();
  };

/** After any write: the board, the task and its thread are read again. */
const useRefresh = () => {
  const qc = useQueryClient();
  return (): void => void qc.invalidateQueries({ queryKey: KEY });
};

export const useCreateEmployeeTask = () => {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: createEmployeeTask,
    onError: readAgainWhenUnknown(refresh),
    onSuccess: refresh,
  });
};

export const useUpdateEmployeeTask = () => {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: UpdateItEmployeeTask }) =>
      updateEmployeeTask(id, body),
    onError: readAgainWhenUnknown(refresh),
    onSuccess: refresh,
  });
};

export const useReportEmployeeTaskStep = () => {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: ReportItEmployeeTaskStep }) =>
      reportEmployeeTaskStep(id, body),
    onError: pageOwnsTheError,
    onSuccess: refresh,
  });
};

export const useConfirmEmployeeTask = () => {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: ConfirmItEmployeeTask }) =>
      confirmEmployeeTask(id, body),
    onError: pageOwnsTheError,
    onSuccess: refresh,
  });
};

export const useReturnEmployeeTask = () => {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: ReturnItEmployeeTask }) =>
      returnEmployeeTask(id, body),
    onError: pageOwnsTheError,
    onSuccess: refresh,
  });
};

export const useCancelEmployeeTask = () => {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: CancelItEmployeeTask }) =>
      cancelEmployeeTask(id, body),
    onError: pageOwnsTheError,
    onSuccess: refresh,
  });
};

export const useCommentOnEmployeeTask = () => {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: CreateItEmployeeTaskComment }) =>
      commentOnEmployeeTask(id, body),
    onError: pageOwnsTheError,
    onSuccess: refresh,
  });
};

export const useRemoveEmployeeTaskImage = () => {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: ({ id, fileId }: { id: string; fileId: string }) =>
      removeEmployeeTaskImage(id, fileId),
    onError: pageOwnsTheError,
    onSuccess: refresh,
  });
};

/** After a run of uploads: the cards' image counts and the task's images are read again. */
export const useRefreshEmployeeTasks = useRefresh;
