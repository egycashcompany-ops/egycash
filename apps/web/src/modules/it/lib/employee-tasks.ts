// «مهمات الموظفين» (FR-23, docs/12-planning/it-employee-tasks-design.md §3, §7.3, §7.4) — the board's
// and the task page's rules, pure, so `employee-tasks.spec.ts` pins every one of them.
//
//   · THE COLUMNS are the task's status (§2.2): six, and «ملغاة» as a seventh at the end only while
//     «عرض الملغاة» is on.
//   · THE NEXT-STEP BUTTON on a card is the assignee's own step after the one they are on:
//     «استلمت المهمة» → «أعمل عليها» → «أنهيتها»; a postponed assignee is offered «أعمل عليها».
//   · A DROP HAS ONE MEANING (§3.3): nobody is both an assignee and a manager of one task, so an
//     assignee's drop sets their own step, a manager's drop from «بانتظار التأكيد» confirms or
//     returns, and anything else is refused, out loud. What a drop means is read off the card's
//     `abilities`, which the server works out: the web has no reach data (§7.2).
//   · THE DRAG follows `operations/lib/crew-drag.ts` (Round 22): the dragged card's id is kept in a
//     ref the page holds, never in React state; the whole board accepts our drag; the move is
//     decided at the drop, from the column mark under the pointer; and nothing is gated on the
//     drag's custom type, which a hook on a Windows PC may strip.
//   · AN IMAGE before it goes up (§7.3): a PNG or WebP of up to 3 MB as it is, so a screenshot's
//     text stays sharp; a JPEG always drawn again, which leaves a camera photo's location behind;
//     anything over 3 MB drawn again as a JPEG whose longest side is at most 2,560 px; an image the
//     browser cannot decode refused with «تعذّرت قراءة الصورة».
//   · IMAGES GO UP ONE AT A TIME after the task or the comment is saved, each with its own
//     progress; a failure is an outcome, never a throw, and is offered again for 30 minutes.
import {
  IT_EMPLOYEE_TASK_IMAGE_MAX_MB,
  IT_EMPLOYEE_TASK_UPLOAD_WINDOW_MINUTES,
  IT_EMPLOYEE_TASK_VIEWS,
  cairoYmd,
  isItEmployeeTaskClosed,
  type ItEmployeeTaskCardDto,
  type ItEmployeeTaskReportableStep,
  type ItEmployeeTaskStatus,
  type ItEmployeeTaskStep,
  type ItEmployeeTaskView,
  type ListItEmployeeTasksQuery,
  type Locale,
  type LocalizedString,
} from '@ecms/contracts';
import { ApiError } from '../../../shared/lib/api-client';
import { downscaleToJpeg } from '../../../shared/lib/image-downscale';

// ── The board ─────────────────────────────────────────────────────────────────────────────────

/** The six columns, in their order (§3.2). */
export const BOARD_COLUMNS = [
  'new',
  'received',
  'inProgress',
  'postponed',
  'awaitingConfirmation',
  'confirmed',
] as const satisfies readonly ItEmployeeTaskStatus[];

/** The columns drawn: the six, and «ملغاة» at the end while «عرض الملغاة» is on. */
export const boardColumns = (includeCancelled: boolean): ItEmployeeTaskStatus[] =>
  includeCancelled ? [...BOARD_COLUMNS, 'cancelled'] : [...BOARD_COLUMNS];

/** The cards of each column, in the order the server sent them (newest activity first). */
export const cardsByColumn = (
  cards: readonly ItEmployeeTaskCardDto[],
  columns: readonly ItEmployeeTaskStatus[],
): Map<ItEmployeeTaskStatus, ItEmployeeTaskCardDto[]> => {
  const out = new Map<ItEmployeeTaskStatus, ItEmployeeTaskCardDto[]>(
    columns.map((column) => [column, []]),
  );
  for (const card of cards) out.get(card.status)?.push(card);
  return out;
};

/** A name in the reader's language; the Arabic when the English is empty. */
export const personName = (name: LocalizedString, locale: Locale): string =>
  locale === 'en' && name.en.trim() !== '' ? name.en : name.ar;

/** Up to two letters: the first of the first two words. «أحمد علي» → «أع». */
export const initialsOf = (name: string): string => {
  const words = name
    .trim()
    .split(/\s+/u)
    .filter((word) => word !== '');
  const letter = (word: string | undefined): string =>
    word === undefined ? '' : ([...word][0] ?? '');
  return `${letter(words[0])}${letter(words[1])}`.toLocaleUpperCase();
};

/** The due date is red once its Cairo day has passed and the task is not closed (§3.2). */
export const isOverdue = (
  task: { dueDate: string | null; status: ItEmployeeTaskStatus },
  today: string = cairoYmd(new Date()),
): boolean => task.dueDate !== null && task.dueDate < today && !isItEmployeeTaskClosed(task.status);

/** The reader's own place on a task, or null when they are not one of its assignees. */
export const myAssignee = <A extends { userId: string }>(
  task: { assignees: readonly A[] },
  userId: string | null,
): A | null =>
  userId === null ? null : (task.assignees.find((assignee) => assignee.userId === userId) ?? null);

/** The step after each one, as the card's small button offers it (§3.2). */
export const NEXT_STEP: Readonly<Record<ItEmployeeTaskStep, ItEmployeeTaskReportableStep | null>> =
  {
    pending: 'received',
    received: 'working',
    working: 'finished',
    postponed: 'working',
    finished: null,
  };

/** The card's next-step button for this reader — null for anyone but an assignee of an open task. */
export const nextStepFor = (
  card: Pick<ItEmployeeTaskCardDto, 'status' | 'abilities' | 'assignees'>,
  userId: string | null,
): ItEmployeeTaskReportableStep | null => {
  if (!card.abilities.report || isItEmployeeTaskClosed(card.status)) return null;
  const mine = myAssignee(card, userId);
  return mine === null ? null : NEXT_STEP[mine.step];
};

/** The order the task page offers the steps in; the one the reader is on is left out. */
export const STEP_CHOICES = [
  'received',
  'working',
  'postponed',
  'finished',
] as const satisfies readonly ItEmployeeTaskReportableStep[];

export const stepChoices = (current: ItEmployeeTaskStep): ItEmployeeTaskReportableStep[] =>
  STEP_CHOICES.filter((step) => step !== current);

/** Postponing asks for the reason (1–500); finishing offers an optional note (§1.3 item 3). */
export const stepNeedsDialog = (step: ItEmployeeTaskReportableStep): 'reason' | 'note' | null =>
  step === 'postponed' ? 'reason' : step === 'finished' ? 'note' : null;

/**
 * The toast after a step: «سُجّل أنك أنهيتها — بانتظار الباقين» when one of several finished and the
 * task still waits on the others (§3.3).
 */
export const waitsOnOthers = (
  step: ItEmployeeTaskReportableStep,
  task: { status: ItEmployeeTaskStatus; assignees: readonly { step: ItEmployeeTaskStep }[] },
): boolean =>
  step === 'finished' && task.assignees.length > 1 && task.status !== 'awaitingConfirmation';

// ── Drag and drop (§3.3) ──────────────────────────────────────────────────────────────────────

/** The column each drop of an assignee sets their own step to. */
export const COLUMN_STEP: Readonly<
  Partial<Record<ItEmployeeTaskStatus, ItEmployeeTaskReportableStep>>
> = {
  received: 'received',
  inProgress: 'working',
  postponed: 'postponed',
  awaitingConfirmation: 'finished',
};

/**
 * Why a drop is refused, each said in its own words (`it.employeeTasks.drop.*`):
 *   · `notAssignee` — «لا يمكن نقل مهمة لست مكلَّفًا بها», a reader who is neither;
 *   · `managerFromAwaiting` — «يؤكّد المسؤول المهمة أو يعيدها من «بانتظار التأكيد» فقط», a manager
 *     dropping anywhere else, or an assignee dropping on «مكتملة» or «ملغاة»;
 *   · `notBack` — an assignee dropping on «جديدة»: nobody moves back to «لم تُستلم بعد»;
 *   · `closed` — the card is confirmed or cancelled: «المهمة مغلقة».
 */
export type TaskDropRefusal = 'notAssignee' | 'managerFromAwaiting' | 'notBack' | 'closed';

export const TASK_DROP_REFUSALS = [
  'notAssignee',
  'managerFromAwaiting',
  'notBack',
  'closed',
] as const satisfies readonly TaskDropRefusal[];

/**
 * What a drop does — the drag's, and the same answer as the buttons:
 *   · `step` — the assignee's own step (postponed asks for the reason, finished offers the note);
 *   · `confirm` / `return` — a manager's, from «بانتظار التأكيد» only (return asks for the note and
 *     for who goes back);
 *   · `stay` — dropped where it already is, nothing to do and nothing to say;
 *   · `refuse` — said, never only a card that springs back.
 */
export type TaskDrop =
  | { kind: 'step'; step: ItEmployeeTaskReportableStep }
  | { kind: 'confirm' }
  | { kind: 'return' }
  | { kind: 'stay' }
  | { kind: 'refuse'; reason: TaskDropRefusal };

const refuse = (reason: TaskDropRefusal): TaskDrop => ({ kind: 'refuse', reason });

export const resolveTaskDrop = (
  card: Pick<ItEmployeeTaskCardDto, 'status' | 'abilities' | 'assignees'>,
  column: ItEmployeeTaskStatus,
  userId: string | null,
): TaskDrop => {
  if (isItEmployeeTaskClosed(card.status)) {
    return column === card.status ? { kind: 'stay' } : refuse('closed');
  }
  if (card.abilities.report) {
    const step = COLUMN_STEP[column];
    // The card may sit in a column the others moved it to: a drop there still sets the reader's
    // own step, unless they are already on it.
    if (step === undefined) {
      if (column === card.status) return { kind: 'stay' };
      return refuse(column === 'new' ? 'notBack' : 'managerFromAwaiting');
    }
    return myAssignee(card, userId)?.step === step ? { kind: 'stay' } : { kind: 'step', step };
  }
  if (column === card.status) return { kind: 'stay' };
  if (card.abilities.manage) {
    if (card.status !== 'awaitingConfirmation') return refuse('managerFromAwaiting');
    if (column === 'confirmed' && card.abilities.confirm) return { kind: 'confirm' };
    if (column === 'inProgress') return { kind: 'return' };
    return refuse('managerFromAwaiting');
  }
  return refuse('notAssignee');
};

/** The board's own drag type: narrow, so a file or a link dragged over the board is told apart. */
export const TASK_DRAG_TYPE = 'application/x-ecms-employee-task';

/** The part of a `DataTransfer` a drag source writes. */
export interface TaskDragSourceData {
  setData: (format: string, data: string) => void;
  effectAllowed: DataTransfer['effectAllowed'];
}

/**
 * What a card's `dragstart` writes, and only that — no React state (`crew-drag.ts` `beginDrag`): the
 * id under the board's type and as `text/plain`, the one format every browser and hook carries, and
 * `copyMove`, so a hook that takes MOVE away still leaves the drag an effect.
 */
export const beginTaskDrag = (data: TaskDragSourceData, taskId: string): void => {
  data.setData(TASK_DRAG_TYPE, taskId);
  data.setData('text/plain', taskId);
  data.effectAllowed = 'copyMove';
};

/** Which card a drop carries: our own drag's id (the page's ref) first, then the type, then text. */
export const droppedTask = (
  carried: { own: string | null; custom: string; text: string },
  known: (taskId: string) => boolean,
): string | null => {
  for (const candidate of [carried.own ?? '', carried.custom, carried.text]) {
    const taskId = candidate.trim();
    if (taskId !== '' && known(taskId)) return taskId;
  }
  return null;
};

/** The board takes a dragover exactly when it is our own drag — wherever the pointer is. */
export const acceptsTaskDragOver = (draggedId: string | null): draggedId is string =>
  draggedId !== null;

/** The column a `data-task-column` mark names, or null for anything else under the pointer. */
export const columnFromMark = (
  mark: string | null | undefined,
  columns: readonly ItEmployeeTaskStatus[],
): ItEmployeeTaskStatus | null =>
  mark !== null && mark !== undefined && (columns as readonly string[]).includes(mark)
    ? (mark as ItEmployeeTaskStatus)
    : null;

// ── Views and filters (§3.1) ──────────────────────────────────────────────────────────────────

/** «كل المهام» for a holder of the assign key, so a stand-in sees «بانتظار تأكيدك»; else «المسندة إليّ». */
export const defaultView = (canAssign: boolean): ItEmployeeTaskView =>
  canAssign ? 'all' : 'assignedToMe';

/**
 * The views offered: «المسندة إليّ» to everyone; «التي أسندتها» to an assigner or anyone the board
 * shows a task they created; «كل المهام» to an assigner or a reader whose view key is above `own`.
 */
export const offeredViews = ({
  canAssign,
  viewAboveOwn,
  createdSome,
}: {
  canAssign: boolean;
  viewAboveOwn: boolean;
  createdSome: boolean;
}): ItEmployeeTaskView[] =>
  IT_EMPLOYEE_TASK_VIEWS.filter(
    (view) =>
      view === 'assignedToMe' ||
      (view === 'createdByMe' && (canAssign || createdSome)) ||
      (view === 'all' && (canAssign || viewAboveOwn)),
  );

/** The view the URL names, when it is one offered; the default otherwise. */
export const readView = (
  raw: string | null,
  offered: readonly ItEmployeeTaskView[],
  fallback: ItEmployeeTaskView,
): ItEmployeeTaskView =>
  raw !== null && (offered as readonly string[]).includes(raw)
    ? (raw as ItEmployeeTaskView)
    : fallback;

/** What the board asks the server: a search of at least 2 characters; the assignee off «المسندة إليّ». */
export const boardQuery = (filters: {
  view: ItEmployeeTaskView;
  search: string;
  programId: string;
  assigneeUserId: string;
  includeCancelled: boolean;
}): ListItEmployeeTasksQuery => {
  const search = filters.search.trim();
  return {
    view: filters.view,
    ...(search.length >= 2 ? { search } : {}),
    ...(filters.programId !== '' ? { programId: filters.programId } : {}),
    ...(filters.assigneeUserId !== '' && filters.view !== 'assignedToMe'
      ? { assigneeUserId: filters.assigneeUserId }
      : {}),
    ...(filters.includeCancelled ? { includeCancelled: true } : {}),
  };
};

/**
 * The program and assignee lists, from the cards the board returned (§3.1) — so neither needs a
 * software or people grant. `known` keeps the names already seen, so the option a filter narrowed
 * to stays listed when the board then holds no card that names it.
 */
export const boardFilterOptions = (
  cards: readonly ItEmployeeTaskCardDto[],
  locale: Locale,
  known: { programs: ReadonlyMap<string, string>; people: ReadonlyMap<string, LocalizedString> } = {
    programs: new Map(),
    people: new Map(),
  },
): { programs: { id: string; name: string }[]; assignees: { userId: string; name: string }[] } => {
  const programs = new Map(known.programs);
  const people = new Map(known.people);
  for (const card of cards) {
    if (card.program !== null) programs.set(card.program.id, card.program.name);
    for (const assignee of card.assignees) people.set(assignee.userId, assignee.name);
  }
  const collator = new Intl.Collator(locale === 'ar' ? 'ar' : 'en');
  return {
    programs: [...programs]
      .map(([id, name]) => ({ id, name }))
      .sort((a, b) => collator.compare(a.name, b.name)),
    assignees: [...people]
      .map(([userId, name]) => ({ userId, name: personName(name, locale) }))
      .sort((a, b) => collator.compare(a.name, b.name)),
  };
};

// ── Images (§7.3) ─────────────────────────────────────────────────────────────────────────────

const MB = 1024 * 1024;

/** A PNG or WebP up to this size goes up as it is. */
export const TASK_IMAGE_KEEP_MAX_BYTES = 3 * MB;
/** The longest side of an image drawn again. */
export const TASK_IMAGE_MAX_SIDE = 2560;
/** The server's own cap per image (the file category's 10 MB). */
export const TASK_IMAGE_MAX_BYTES = IT_EMPLOYEE_TASK_IMAGE_MAX_MB * MB;
/** The device's picker offers images; the rule below decides what goes up. */
export const TASK_IMAGE_ACCEPT = 'image/*';

/** Kept as it is, or drawn again as a JPEG. */
export type TaskImageRoute = 'keep' | 'redraw';

export const taskImageRoute = (file: Pick<Blob, 'type' | 'size'>): TaskImageRoute =>
  (file.type === 'image/png' || file.type === 'image/webp') &&
  file.size <= TASK_IMAGE_KEEP_MAX_BYTES
    ? 'keep'
    : 'redraw';

export type TaskImageRefusal = 'unreadable' | 'tooLarge';

export type PreparedTaskImage =
  | { ok: true; blob: Blob; fileName: string; redrawn: boolean }
  | { ok: false; reason: TaskImageRefusal };

/** Whether the browser can decode it. Without `createImageBitmap` (a test, an old browser) it cannot tell. */
export const browserDecodes = async (file: Blob): Promise<boolean> => {
  if (typeof createImageBitmap !== 'function') return true;
  try {
    const bitmap = await createImageBitmap(file);
    bitmap.close();
    return true;
  } catch {
    return false;
  }
};

/** The name a file goes up under: its own, with the extension of what is actually sent. */
export const taskImageFileName = (original: string, type: string): string => {
  const base = original
    .replace(/\.[^./\\]*$/u, '')
    .replace(/[\\/]/gu, '')
    .trim()
    .slice(0, 100);
  const ext = type === 'image/png' ? 'png' : type === 'image/webp' ? 'webp' : 'jpg';
  return `${base === '' ? 'image' : base}.${ext}`;
};

/** One picked, dropped or pasted image, made ready to send by the rule above. Never throws. */
export const prepareTaskImage = async (
  file: Blob & { name?: string },
  {
    redraw = (blob: Blob) => downscaleToJpeg(blob, { maxSide: TASK_IMAGE_MAX_SIDE, quality: 0.85 }),
    decodes = browserDecodes,
  }: {
    redraw?: (blob: Blob) => Promise<Blob | null>;
    decodes?: (blob: Blob) => Promise<boolean>;
  } = {},
): Promise<PreparedTaskImage> => {
  const name = file.name ?? '';
  if (taskImageRoute(file) === 'keep') {
    if (!(await decodes(file))) return { ok: false, reason: 'unreadable' };
    return { ok: true, blob: file, fileName: taskImageFileName(name, file.type), redrawn: false };
  }
  const drawn = await redraw(file);
  if (drawn === null) return { ok: false, reason: 'unreadable' };
  if (drawn.size > TASK_IMAGE_MAX_BYTES) return { ok: false, reason: 'tooLarge' };
  return { ok: true, blob: drawn, fileName: taskImageFileName(name, 'image/jpeg'), redrawn: true };
};

/** The images among picked, dropped or pasted files, up to the room left; the rest are counted. */
export const takeImageFiles = <F extends { type: string }>(
  files: readonly F[],
  room: number,
): { taken: F[]; overflow: number } => {
  const images = files.filter((file) => file.type === '' || file.type.startsWith('image/'));
  const fit = Math.max(0, room);
  return { taken: images.slice(0, fit), overflow: Math.max(0, images.length - fit) };
};

/** The post's or the comment's 30 minutes to add images in (§5.2). */
export const UPLOAD_WINDOW_MS = IT_EMPLOYEE_TASK_UPLOAD_WINDOW_MINUTES * 60 * 1000;

export const withinUploadWindow = (
  postedAt: string | number,
  now: number = Date.now(),
): boolean => {
  const at = typeof postedAt === 'number' ? postedAt : Date.parse(postedAt);
  return Number.isFinite(at) && now - at < UPLOAD_WINDOW_MS;
};

/** One image on its way: its own id (a repeat adds nothing), the bytes and the name. */
export interface TaskImageUpload {
  clientFileId: string;
  blob: Blob;
  fileName: string;
}

/**
 * What became of one image:
 *   · `uploaded` — it is on the post or the comment;
 *   · `failed` — no answer, a network error or a 5xx: offered again with «إضافة صورة»;
 *   · `refused` — a 4xx, with its code: sending it again would be refused again.
 */
export type TaskImageOutcome<P> =
  | { image: P; status: 'uploaded' }
  | { image: P; status: 'failed' }
  | { image: P; status: 'refused'; code: string };

const outcomeOf = <P>(image: P, error: unknown): TaskImageOutcome<P> =>
  error instanceof ApiError && error.status >= 400 && error.status < 500
    ? { image, status: 'refused', code: error.code }
    : { image, status: 'failed' };

/**
 * Send the images in the order they were added, ONE AT A TIME, each reporting its progress. The
 * task or the comment stands whatever becomes of them, so this never throws: every image gets
 * exactly one outcome.
 */
export const uploadTaskImagesInOrder = async <P extends { clientFileId: string }>(
  images: readonly P[],
  upload: (image: P, onProgress: (percent: number) => void) => Promise<unknown>,
  onProgress: (clientFileId: string, percent: number) => void = () => undefined,
): Promise<TaskImageOutcome<P>[]> => {
  const outcomes: TaskImageOutcome<P>[] = [];
  for (const image of images) {
    try {
      onProgress(image.clientFileId, 0);
      await upload(image, (percent) => onProgress(image.clientFileId, percent));
      outcomes.push({ image, status: 'uploaded' });
    } catch (error) {
      outcomes.push(outcomeOf(image, error));
    }
  }
  return outcomes;
};

// ── The page's colours ────────────────────────────────────────────────────────────────────────

/** Each step's dot, on the card's initials and beside a name on the task page. */
export const STEP_DOT: Readonly<Record<ItEmployeeTaskStep, string>> = {
  pending: 'bg-slate-400 dark:bg-slate-500',
  received: 'bg-sky-500 dark:bg-sky-400',
  working: 'bg-brand-500 dark:bg-brand-400',
  postponed: 'bg-amber-500 dark:bg-amber-400',
  finished: 'bg-emerald-500 dark:bg-emerald-400',
};
