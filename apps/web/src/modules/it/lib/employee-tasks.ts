// «مهمات الموظفين» (FR-23, docs/12-planning/it-employee-tasks-design.md §3, §7.3, §7.4) — the board's
// and the task page's rules, pure, so `employee-tasks.spec.ts` pins every one of them.
//
//   · THE COLUMNS are the task's status (§2.2): six, and «ملغاة» as a seventh at the end only while
//     «عرض الملغاة» is on.
//   · THE NEXT-STEP BUTTON on a card is the assignee's own step after the one they are on:
//     «استلمت المهمة» → «أعمل عليها» → «أنهيتها»; a postponed assignee is offered «أعمل عليها».
//   · A DROP HAS ONE MEANING (§3.3): an assignee's drop sets their own step, a manager's drop from
//     «بانتظار التأكيد» confirms or returns, and anything else is refused, out loud. Only a task's
//     creator is both (§14): their drop sets their own step, except one on «مكتملة» once they may
//     confirm, which confirms. What a drop means is read off the card's `abilities`, which the
//     server works out: the web has no reach data (§7.2).
//   · THE DRAG follows `operations/lib/crew-drag.ts` (Round 22): the dragged card's id is kept in a
//     ref the page holds, never in React state; the whole board accepts our drag; the move is
//     decided at the drop, from the column mark under the pointer; and nothing is gated on the
//     drag's custom type, which a hook on a Windows PC may strip.
//   · AN IMAGE before it goes up (§7.3): a PNG or WebP of up to 3 MB as it is, so a screenshot's
//     text stays sharp; a JPEG always drawn again, which leaves a camera photo's location behind;
//     anything over 3 MB drawn again as a JPEG whose longest side is at most 2,560 px, on white, so
//     a transparent margin does not turn black; an image the browser cannot decode refused with
//     «تعذّرت قراءة الصورة».
//   · IMAGES GO UP ONE AT A TIME after the task or the comment is saved, each with its own
//     progress; a failure is an outcome, never a throw, and is offered again for 30 minutes.
//   · A STORED IMAGE whose read fails is read again, a little later each time (a fresh upload is
//     still being scanned for a few seconds); a 403 or a 404 is final.
//   · A PERSON'S FIRST NAME (§13.2) is the first word of their name in the reader's language, a
//     compound first name kept whole: «عبد الله», «أبو بكر», «نور الدين»; "Abdel Rahman".
//   · A PERSON'S PHOTO (§13.2) is read once for the whole session: one object URL per person,
//     requests for the same person sharing one read; a 404 is «no photo» for the session; any other
//     failure shows the initials and is read once more on the next page view; every URL is let go
//     when the account signs out.
//   · THE FULL-SIZE VIEW ZOOMS (§13.3) from 100% (the whole image fitted) to 800%, around a point,
//     and never lets the image leave the view.
import {
  IT_EMPLOYEE_TASK_IMAGE_MAX_MB,
  IT_EMPLOYEE_TASK_SEARCH_MAX,
  IT_EMPLOYEE_TASK_UPLOAD_WINDOW_MINUTES,
  IT_EMPLOYEE_TASK_VIEWS,
  ErrorCodes,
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

/** A word as the first-name rule compares it: no short vowels or tatweel, «أ/إ/آ» as «ا», lower case. */
const plainWord = (word: string): string =>
  word
    .replace(/[ً-ْٰـ]/gu, '')
    .replace(/[أإآ]/gu, 'ا')
    .toLowerCase();

/** The words that open a compound first name: «عبد الله», «أبو بكر»; "Abdel Rahman", "Abu Bakr". */
const FIRST_NAME_OPENERS: ReadonlySet<string> = new Set([
  'عبد',
  'ابو',
  'abd',
  'abdel',
  'abdul',
  'abdal',
  'abdol',
  'abu',
  'abou',
  'abo',
]);

/**
 * The words that close one: «نور الدين», «جاد الله», «سيف الإسلام»; "Nour Eldin", "Gad Allah". A
 * closed list, each word carrying its article: a second word that merely starts with «ال» is usually
 * the father's name — «محمد السيد» — and so is a bare "Islam" or "Eslam" — "Ahmed Islam Fahmy".
 */
const FIRST_NAME_CLOSERS: ReadonlySet<string> = new Set([
  'الدين',
  'الله',
  'الاسلام',
  'eldin',
  'eldeen',
  'aldin',
  'el-din',
  'al-din',
  'eddin',
  'ed-din',
  'allah',
  'ullah',
  'elislam',
  'el-islam',
  'al-islam',
]);

/** The closers' bare words, which close a first name only after a separate article: "Salah El Din". */
const CLOSERS_AFTER_ARTICLE: ReadonlySet<string> = new Set(['din', 'deen', 'islam', 'eslam']);

/** The Latin article written as a word of its own: "Abd El Rahman", "Salah El Din". */
const LATIN_ARTICLES: ReadonlySet<string> = new Set(['el', 'al', 'ul', 'ed']);

/** The articles a Latin name can open with: "El Sayed", "Al Amir" — never one word alone. */
const LEADING_ARTICLES: ReadonlySet<string> = new Set(['el', 'al']);

/**
 * A person's first name (§13.2): the first word of `name` — the name already in the reader's
 * language (`personName`) — kept whole when it is compound:
 *   · a first word «عبد» or «أبو» (Latin "Abd", "Abdel", "Abdul", "Abu", …) takes the next word with
 *     it — «عبد الله», «أبو بكر», "Abdel Rahman" — and, in Latin, the word after a separate article
 *     too: "Abd El Rahman";
 *   · a second word «الدين», «الله» or «الإسلام» (Latin "Eldin", "Allah", "El-Islam", …; or "Din",
 *     "Islam", … after a separate "El"/"Al") goes with the first — «نور الدين», «جاد الله», "Salah El
 *     Din"; a bare "Islam" or "Eslam" is a father's name — "Ahmed Islam" is "Ahmed";
 *   · a Latin name that opens with its article as a word of its own takes the next word with it —
 *     "El Sayed", "Al Amir" (the Arabic article is written joined: «السيد»).
 * Only the first words are read: «محمد عبد الله» is «محمد», and «محمد السيد» is «محمد». The words
 * come back as written, their marks kept.
 */
export const firstNameOf = (name: string): string => {
  const words = name
    .trim()
    .split(/\s+/u)
    .filter((word) => word !== '');
  const [first, second, third] = words.map(plainWord);
  if (first === undefined) return '';
  let take = 1;
  if (FIRST_NAME_OPENERS.has(first) && second !== undefined) {
    take = LATIN_ARTICLES.has(second) && third !== undefined ? 3 : 2;
  } else if (LEADING_ARTICLES.has(first) && second !== undefined) {
    take = 2;
  } else if (second !== undefined && FIRST_NAME_CLOSERS.has(second)) {
    take = 2;
  } else if (
    second !== undefined &&
    LATIN_ARTICLES.has(second) &&
    third !== undefined &&
    (FIRST_NAME_CLOSERS.has(third) || CLOSERS_AFTER_ARTICLE.has(third))
  ) {
    take = 3;
  }
  return words.slice(0, take).join(' ');
};

/** How long one search of the picker stays fresh (§7.4). */
export const PEOPLE_ANSWER_STALE_MS = 30_000;

/**
 * How long a picker answer stays fresh: «no IT department chosen» not at all, so the search asked
 * again once an administrator has chosen them finds the IT staff at once (§13.1).
 */
export const peopleAnswerStaleMs = (answer: { configured: boolean } | undefined): number =>
  answer?.configured === false ? 0 : PEOPLE_ANSWER_STALE_MS;

/** The people a `NOT_IT_STAFF` refusal names — their user ids, from its details (§13.1). */
export const notItStaffIds = (error: unknown): string[] =>
  error instanceof ApiError && error.code === ErrorCodes.IT_EMPLOYEE_TASK_NOT_IT_STAFF
    ? (error.details ?? [])
        .filter((detail) => detail.field === 'assigneeUserIds')
        .map((detail) => detail.message)
    : [];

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
 *     dropping anywhere else, or an assignee dropping on «مكتملة» (unless a creator who may confirm
 *     it, §14) or «ملغاة»;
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
      // A creator on their own task (§14) confirms it with the drop a manager makes.
      if (column === 'confirmed' && card.abilities.confirm) return { kind: 'confirm' };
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

/**
 * What the board asks the server: a search of at least 2 characters, cut to the server's 100 (a
 * pasted title runs to 200, and a longer search would be refused); the assignee off «المسندة إليّ».
 */
export const boardQuery = (filters: {
  view: ItEmployeeTaskView;
  search: string;
  programId: string;
  assigneeUserId: string;
  includeCancelled: boolean;
}): ListItEmployeeTasksQuery => {
  const search = filters.search.trim().slice(0, IT_EMPLOYEE_TASK_SEARCH_MAX).trim();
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

// ── An edit refused as stale (§5.4) ───────────────────────────────────────────────────────────

/** The fields an edit changes, as its form holds them. */
export interface TaskEditFields<P extends { userId: string }> {
  title: string;
  description: string;
  people: P[];
  programId: string;
  dueDate: string;
}

/**
 * The form after an edit was refused as stale and the task read again: rebased on the task as it
 * is now. A field the user left as it was when the form opened takes the fresh value; a field they
 * changed keeps theirs. The assignees are the fresh list with the user's own additions and removals
 * applied. So the next save sends only what this user changed, and never undoes, unseen, what
 * another manager changed in the meantime.
 */
export const rebaseTaskEdit = <P extends { userId: string }>(
  opened: TaskEditFields<P>,
  form: TaskEditFields<P>,
  fresh: TaskEditFields<P>,
): TaskEditFields<P> => {
  // Text is compared as the save compares it, trimmed.
  const text = (key: 'title' | 'description'): string =>
    form[key].trim() === opened[key].trim() ? fresh[key] : form[key];
  const exact = (key: 'programId' | 'dueDate'): string =>
    form[key] === opened[key] ? fresh[key] : form[key];
  const before = new Set(opened.people.map((person) => person.userId));
  const kept = new Set(form.people.map((person) => person.userId));
  const now = new Set(fresh.people.map((person) => person.userId));
  return {
    title: text('title'),
    description: text('description'),
    people: [
      ...fresh.people.filter((person) => !before.has(person.userId) || kept.has(person.userId)),
      ...form.people.filter((person) => !before.has(person.userId) && !now.has(person.userId)),
    ],
    programId: exact('programId'),
    dueDate: exact('dueDate'),
  };
};

// ── Images (§7.3) ─────────────────────────────────────────────────────────────────────────────

const MB = 1024 * 1024;

/** A PNG or WebP up to this size goes up as it is. */
export const TASK_IMAGE_KEEP_MAX_BYTES = 3 * MB;
/** The longest side of an image drawn again. */
export const TASK_IMAGE_MAX_SIDE = 2560;
/** What an image drawn again lies on: a JPEG has no transparency, which would otherwise be black. */
export const TASK_IMAGE_BACKGROUND = '#ffffff';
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
    redraw = (blob: Blob) =>
      downscaleToJpeg(blob, {
        maxSide: TASK_IMAGE_MAX_SIDE,
        quality: 0.85,
        background: TASK_IMAGE_BACKGROUND,
      }),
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

/**
 * Make the taken files ready ONE AT A TIME, handing each to `ready` or `refused` as it settles.
 * `live` says whether the box that asked is still on screen: once it is not, the loop stops and
 * nothing more is made from the files left — no preview URL that nobody would ever let go.
 */
export const prepareTaskImagesInTurn = async <F extends Blob & { name?: string }>(
  files: readonly F[],
  {
    live,
    ready,
    refused,
    settled = () => undefined,
    prepare = prepareTaskImage,
  }: {
    live: () => boolean;
    ready: (image: Extract<PreparedTaskImage, { ok: true }>) => void;
    refused: (reason: TaskImageRefusal) => void;
    /** Each file settled, made ready or not — the place it held is free again. */
    settled?: () => void;
    prepare?: (file: F) => Promise<PreparedTaskImage>;
  },
): Promise<void> => {
  for (const file of files) {
    const prepared = await prepare(file);
    settled();
    if (!live()) return;
    if (prepared.ok) ready(prepared);
    else refused(prepared.reason);
  }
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

// ── Drop and paste (§3.5) ─────────────────────────────────────────────────────────────────────

/** Whether a drag carries files — one from the desktop — rather than text or one of the board's cards. */
export const dragCarriesFiles = (data: Pick<DataTransfer, 'types'> | null | undefined): boolean =>
  data !== null && data !== undefined && Array.from(data.types).includes('Files');

/** Input types that take no typed text: a paste into one is never a text paste. */
const TEXTLESS_INPUTS = new Set([
  'button',
  'checkbox',
  'color',
  'file',
  'hidden',
  'image',
  'radio',
  'range',
  'reset',
  'submit',
]);

/** Whether a paste lands in a field the reader types in: an input, a textarea or contenteditable. */
export const isTextField = (target: unknown): boolean => {
  if (typeof target !== 'object' || target === null) return false;
  const field = target as {
    tagName?: unknown;
    type?: unknown;
    isContentEditable?: unknown;
    readOnly?: unknown;
    disabled?: unknown;
  };
  if (field.isContentEditable === true) return true;
  if (field.readOnly === true || field.disabled === true) return false;
  if (field.tagName === 'TEXTAREA') return true;
  return field.tagName === 'INPUT' && !TEXTLESS_INPUTS.has(String(field.type ?? 'text'));
};

/** A clipboard text that is one link and nothing else: what a browser's «Copy image» writes. */
const LONE_LINK = /^(?:https?|data|blob|file):\S*$/iu;

/** The words an HTML fragment shows — its comments, styles, scripts and tags aside. */
const markupText = (html: string): string =>
  html
    .replace(/<!--[\s\S]*?-->/gu, '')
    .replace(/<(style|script)\b[\s\S]*?<\/\1\s*>/giu, '')
    .replace(/<[^>]*>/gu, '')
    .replace(/&nbsp;|&#160;/giu, ' ')
    .trim();

/**
 * The images a paste adds. None when the clipboard also carries real text and the paste lands in a
 * text field: a copy from Excel or Word puts a picture of the cells beside the text, and the text is
 * what was meant, so the field's own paste runs. Plain text that is a lone link is not real text
 * when the markup beside it shows no words — a browser's «Copy image» writes the image with only its
 * `<img>` markup and, outside macOS, its address as the plain text, and the image is what was meant.
 * A spreadsheet cell holding only a link shows that link in its markup, so it stays text. A
 * screenshot alone still adds its image, and so does a paste outside a text field.
 */
export const pastedImages = (
  data: {
    files: ArrayLike<File>;
    types: readonly string[];
    getData: (format: string) => string;
  } | null,
  target: unknown,
): File[] => {
  if (data === null) return [];
  const images = Array.from(data.files).filter(
    (file) => file.type === '' || file.type.startsWith('image/'),
  );
  if (images.length === 0) return [];
  const text = data.types.includes('text/plain') ? data.getData('text/plain').trim() : '';
  const imageAddress =
    LONE_LINK.test(text) &&
    (!data.types.includes('text/html') || markupText(data.getData('text/html')) === '');
  const carriesText = text !== '' && !imageAddress;
  return carriesText && isTextField(target) ? [] : images;
};

/**
 * While a form or a draft is open, a file let go anywhere but its drop zone does nothing — the
 * browser would otherwise open the file in the app's place and the form would be lost — as
 * `BulkPhotoUploadDialog` does. Only a file drag is held back. Hands back the undoing.
 */
export const ignoreFileDrops = (
  target: Pick<EventTarget, 'addEventListener' | 'removeEventListener'>,
): (() => void) => {
  const ignore = (event: Event): void => {
    if (dragCarriesFiles((event as DragEvent).dataTransfer)) event.preventDefault();
  };
  target.addEventListener('dragover', ignore);
  target.addEventListener('drop', ignore);
  return () => {
    target.removeEventListener('dragover', ignore);
    target.removeEventListener('drop', ignore);
  };
};

// ── Stored images (§7.3) ──────────────────────────────────────────────────────────────────────

/**
 * How long a failed read waits before it is asked again: 2 s, 5 s, 15 s, then every 30 s. A fresh
 * upload is read at once, while the virus scan may still hold it (422 `FILE_SCAN_PENDING`).
 */
export const TASK_IMAGE_RETRY_MS: readonly number[] = [2_000, 5_000, 15_000, 30_000];
/** The reads of one image before the page stops asking on its own; a click asks again at once. */
export const TASK_IMAGE_READ_ATTEMPTS = 10;

/** A read refused for good — the image is not this reader's, or not there (403, 404). */
export const imageReadIsFinal = (error: unknown): boolean =>
  error instanceof ApiError && (error.status === 403 || error.status === 404);

/**
 * A read of the task refused for good: 404 — the reader was taken off it, or never could open it —
 * or 403 — the reader lost both of the task keys. The page stops showing the task, even one already
 * on screen, and stops asking for it; any other failure is a blip the next read mends.
 */
export const taskReadIsLost = (error: unknown): boolean =>
  error instanceof ApiError && (error.status === 403 || error.status === 404);

/** How often a task's reads poll: `everyMs`, and never again once the task is lost. */
export const taskPollEvery = (error: unknown, everyMs: number): number | false =>
  taskReadIsLost(error) ? false : everyMs;

/** The last loss of each task query (its TanStack `Query`), until a read of it answers. */
const lossOf = new WeakMap<object, ApiError>();
/** Each task query's latest read: a read TanStack cancelled for a newer one writes nothing. */
const readsOf = new WeakMap<object, number>();

/**
 * A read of the task that keeps a loss: once a read is refused for good (403, 404), a later failure
 * of another kind — a 502 while the API restarts — fails as that loss, so every page opened on the
 * task, and the polling's own gates, see it lost alike. Only a read that answers clears it. The loss
 * is kept beside the query (`query()` finds it), not in its state: TanStack clears a query's error
 * when a read starts on a query that holds no answer, as one never shown does. It goes with the query
 * — garbage-collected, or the whole cache cleared at sign-out. Only the query's latest read writes
 * it: a read cancelled for a newer one (a refetch, an invalidation) still settles, late, and its
 * answer must not undo the newer one's.
 */
export const keepTaskLoss = async <T>(
  read: () => Promise<T>,
  query: () => object | undefined,
): Promise<T> => {
  const held = query();
  const turn = held === undefined ? 0 : (readsOf.get(held) ?? 0) + 1;
  if (held !== undefined) readsOf.set(held, turn);
  const latest = (): boolean => held !== undefined && readsOf.get(held) === turn;
  try {
    const answer = await read();
    if (latest()) lossOf.delete(held as object);
    return answer;
  } catch (error) {
    if (error instanceof ApiError && taskReadIsLost(error)) {
      if (latest()) lossOf.set(held as object, error);
      throw error;
    }
    const lost = held === undefined ? undefined : lossOf.get(held);
    if (lost !== undefined) throw lost;
    throw error;
  }
};

export interface TaskImageReader {
  /** The images on the page now: each not yet read, or not being read, is read — one at a time. */
  want: (fileIds: readonly string[]) => void;
  /** A click on an image that could not be shown: read it again at once. */
  retry: (fileId: string) => void;
  /** The page closed or moved to another task: every URL let go, every wait stopped. */
  dispose: () => void;
}

/**
 * One object URL per file id, kept outside the polled queries: an image read once is never read
 * again. `changed` hears each image's state: its URL; `null`, it could not be read (yet); or
 * `undefined`, it is being read again after a click.
 */
export const createTaskImageReader = ({
  read,
  changed,
  makeUrl = (blob) => URL.createObjectURL(blob),
  revokeUrl = (url) => URL.revokeObjectURL(url),
}: {
  read: (fileId: string) => Promise<Blob>;
  changed: (fileId: string, url: string | null | undefined) => void;
  makeUrl?: (blob: Blob) => string;
  revokeUrl?: (url: string) => void;
}): TaskImageReader => {
  const urls = new Map<string, string>();
  /** Failed reads of each image since its last success or click. */
  const failures = new Map<string, number>();
  const waits = new Map<string, ReturnType<typeof setTimeout>>();
  const queue: string[] = [];
  let wanted = new Set<string>();
  let reading: string | null = null;
  let disposed = false;

  const waiting = (fileId: string): boolean =>
    urls.has(fileId) || reading === fileId || queue.includes(fileId) || waits.has(fileId);

  const walk = async (): Promise<void> => {
    if (reading !== null) return;
    for (;;) {
      const fileId = queue.shift();
      if (fileId === undefined || disposed) return;
      if (!wanted.has(fileId) || urls.has(fileId)) continue;
      reading = fileId;
      try {
        const blob = await read(fileId);
        if (disposed) return;
        const url = makeUrl(blob);
        urls.set(fileId, url);
        failures.delete(fileId);
        changed(fileId, url);
      } catch (error) {
        if (disposed) return;
        const tries = (failures.get(fileId) ?? 0) + 1;
        failures.set(fileId, tries);
        changed(fileId, null);
        if (!imageReadIsFinal(error) && tries < TASK_IMAGE_READ_ATTEMPTS) {
          const delay = TASK_IMAGE_RETRY_MS[Math.min(tries, TASK_IMAGE_RETRY_MS.length) - 1] ?? 0;
          waits.set(
            fileId,
            setTimeout(() => {
              waits.delete(fileId);
              ask(fileId);
            }, delay),
          );
        }
      } finally {
        reading = null;
      }
    }
  };

  const ask = (fileId: string): void => {
    if (disposed || !wanted.has(fileId) || waiting(fileId)) return;
    queue.push(fileId);
    void walk();
  };

  return {
    want: (fileIds) => {
      wanted = new Set(fileIds);
      for (const fileId of fileIds) {
        // One that failed for good, or ran out of tries, waits for a click.
        if ((failures.get(fileId) ?? 0) > 0 && !waits.has(fileId)) continue;
        ask(fileId);
      }
    },
    retry: (fileId) => {
      if (disposed || urls.has(fileId) || reading === fileId || queue.includes(fileId)) return;
      clearTimeout(waits.get(fileId));
      waits.delete(fileId);
      failures.delete(fileId);
      changed(fileId, undefined);
      ask(fileId);
    },
    dispose: () => {
      disposed = true;
      for (const wait of waits.values()) clearTimeout(wait);
      waits.clear();
      queue.length = 0;
      for (const url of urls.values()) revokeUrl(url);
      urls.clear();
    },
  };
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

// ── People's photos (§13.2) ───────────────────────────────────────────────────────────────────

/** Where one person's photo stands in the session's cache. */
type PersonPhotoEntry =
  | { state: 'reading' }
  | { state: 'shown'; url: string }
  | { state: 'none' }
  | { state: 'failed'; view: number };

export interface PersonPhotoCache {
  /** The object URL to show, or null — the initials — while unread, being read, absent or failed. */
  url: (userId: string) => string | null;
  /**
   * A person on screen: their photo is read unless it is held, being read, known to be absent, or
   * failed on this page view already.
   */
  want: (userId: string) => void;
  /** Hear a change of one person's photo; answers the unsubscribe. A listener marks them on screen. */
  subscribe: (userId: string, listener: () => void) => () => void;
  /** A new page view: a failed read of a person on screen is tried once more. */
  pageView: () => void;
  /** The account signed out: every URL let go; a read still out is dropped as it lands. */
  dispose: () => void;
}

/**
 * The session's photos (§13.2): one object URL per person, made once and kept for the session, so a
 * board read again every 30 seconds never reads a photo again. Two faces of one person share one
 * read. No photo — the route's 204, read as null — and a 404 are «no photo», remembered for the
 * session. Any other failure (a 5xx, a dropped
 * connection, a file still being scanned) shows the initials, and is read once more on the next
 * page view — not on a timer and not on every render; failing again, it waits for the view after.
 */
export const createPersonPhotoCache = ({
  read,
  makeUrl = (blob) => URL.createObjectURL(blob),
  revokeUrl = (url) => URL.revokeObjectURL(url),
}: {
  read: (userId: string) => Promise<Blob | null>;
  makeUrl?: (blob: Blob) => string;
  revokeUrl?: (url: string) => void;
}): PersonPhotoCache => {
  const entries = new Map<string, PersonPhotoEntry>();
  const listeners = new Map<string, Set<() => void>>();
  let view = 0;
  let disposed = false;

  const tell = (userId: string): void => {
    for (const listener of [...(listeners.get(userId) ?? [])]) listener();
  };

  const start = (userId: string): void => {
    entries.set(userId, { state: 'reading' });
    void Promise.resolve()
      .then(() => read(userId))
      .then(
        (blob) => {
          if (disposed) return;
          entries.set(
            userId,
            blob === null ? { state: 'none' } : { state: 'shown', url: makeUrl(blob) },
          );
          tell(userId);
        },
        (error: unknown) => {
          if (disposed) return;
          const absent = error instanceof ApiError && error.status === 404;
          entries.set(userId, absent ? { state: 'none' } : { state: 'failed', view });
          tell(userId);
        },
      );
  };

  const want = (userId: string): void => {
    if (disposed) return;
    const entry = entries.get(userId);
    if (entry === undefined || (entry.state === 'failed' && entry.view < view)) start(userId);
  };

  return {
    url: (userId) => {
      const entry = entries.get(userId);
      return entry?.state === 'shown' ? entry.url : null;
    },
    want,
    subscribe: (userId, listener) => {
      const set = listeners.get(userId) ?? new Set<() => void>();
      set.add(listener);
      listeners.set(userId, set);
      return () => {
        set.delete(listener);
        if (set.size === 0 && listeners.get(userId) === set) listeners.delete(userId);
      };
    },
    pageView: () => {
      if (disposed) return;
      view += 1;
      // The faces of the new page subscribed before the page said so (a child's effects run
      // first): those whose read failed on an earlier view are asked again now.
      for (const userId of [...listeners.keys()]) want(userId);
    },
    dispose: () => {
      disposed = true;
      for (const entry of entries.values()) if (entry.state === 'shown') revokeUrl(entry.url);
      entries.clear();
      listeners.clear();
    },
  };
};

export interface PersonPhotoSession {
  /** The signed-in account's photos; a new cache for a new account, the last one let go. */
  of: (owner: string | null) => PersonPhotoCache;
  /** The store's account now: once it is not the cache's (a sign-out, another sign-in), every URL goes. */
  signedInAs: (owner: string | null) => void;
  /** A new page view, for the account's cache if it has one. */
  pageView: () => void;
}

/** One photo cache per signed-in account, let go at sign-out (§13.2). */
export const createPersonPhotoSession = (create: () => PersonPhotoCache): PersonPhotoSession => {
  let held: { owner: string | null; photos: PersonPhotoCache } | null = null;
  const drop = (): void => {
    held?.photos.dispose();
    held = null;
  };
  return {
    of: (owner) => {
      if (held === null || held.owner !== owner) {
        drop();
        held = { owner, photos: create() };
      }
      return held.photos;
    },
    signedInAs: (owner) => {
      if (held !== null && held.owner !== owner) drop();
    },
    pageView: () => held?.photos.pageView(),
  };
};

// ── Zoom in the full-size view (§13.3) ────────────────────────────────────────────────────────

/** 100%: the whole image fitted. */
export const ZOOM_MIN = 1;
/** 800%. */
export const ZOOM_MAX = 8;
/** What one press of «تكبير» or «تصغير», or of `+` or `−`, multiplies the zoom by. */
export const ZOOM_STEP = 1.5;
/** A double click or a double tap toggles this zoom at its point, and back. */
export const ZOOM_DOUBLE = 2;
/** How far one arrow key moves the image: this share of the view. */
export const ZOOM_PAN_SHARE = 0.1;

/** A point, in pixels from the centre of the view (the image's centre at 100%). */
export interface ZoomPoint {
  x: number;
  y: number;
}

/** What is shown: the zoom, and how far the image's centre is moved from the view's. */
export interface ZoomView {
  scale: number;
  x: number;
  y: number;
}

/** The view's size, and the image's size at 100% (fitted, centred in the view). */
export interface ZoomBox {
  view: { width: number; height: number };
  image: { width: number; height: number };
}

export const ZOOM_FIT: ZoomView = { scale: ZOOM_MIN, x: 0, y: 0 };
/** Room to move under this many pixels is a rounding of the measured sizes, not room. */
export const ZOOM_ROOM_MIN = 0.5;

/** The zoom kept within 100%–800%. */
export const clampZoomScale = (scale: number): number =>
  Number.isFinite(scale) ? Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, scale)) : ZOOM_MIN;

/**
 * The image never leaves the view: on each side, where the zoomed image is larger than the view it
 * always covers it, and where it is not it stays centred.
 */
export const clampZoomPan = (view: ZoomView, box: ZoomBox): ZoomView => {
  const scale = clampZoomScale(view.scale);
  // At 100% the image is fitted: nothing to move. Less than half a pixel of room is a rounding of
  // the measured sizes (a box 198.75 px tall round an image of 199), not room — never a move.
  const keep = (at: number, image: number, frame: number): number => {
    const room = scale <= ZOOM_MIN ? 0 : (image * scale - frame) / 2;
    return room < ZOOM_ROOM_MIN ? 0 : Math.min(room, Math.max(-room, at));
  };
  return {
    scale,
    x: keep(view.x, box.image.width, box.view.width),
    y: keep(view.y, box.image.height, box.view.height),
  };
};

/** Zoom to `scale`, the point of the image under `at` staying under it. */
export const zoomAt = (view: ZoomView, scale: number, at: ZoomPoint, box: ZoomBox): ZoomView => {
  const next = clampZoomScale(scale);
  const k = next / view.scale;
  return clampZoomPan(
    { scale: next, x: at.x - (at.x - view.x) * k, y: at.y - (at.y - view.y) * k },
    box,
  );
};

/** The view moved by (dx, dy) pixels — a drag, or an arrow key — as far as the image allows. */
export const panZoom = (view: ZoomView, dx: number, dy: number, box: ZoomBox): ZoomView =>
  clampZoomPan({ scale: view.scale, x: view.x + dx, y: view.y + dy }, box);

/** A double click or tap: 200% at its point from 100%, and back to 100% from any zoom. */
export const toggleZoom = (view: ZoomView, at: ZoomPoint, box: ZoomBox): ZoomView =>
  view.scale > ZOOM_MIN ? ZOOM_FIT : zoomAt(view, ZOOM_DOUBLE, at, box);

/** What one turn of the wheel multiplies the zoom by: up zooms in, down out; lines and pages too. */
export const wheelZoomFactor = (deltaY: number, deltaMode = 0): number => {
  const pixels = deltaMode === 1 ? deltaY * 16 : deltaMode === 2 ? deltaY * 400 : deltaY;
  return Math.exp(-Math.max(-400, Math.min(400, pixels)) * 0.002);
};

/** Two fingers, as they were when they touched, with the view then. */
export interface ZoomPinch {
  start: ZoomView;
  a: ZoomPoint;
  b: ZoomPoint;
}

const distance = (a: ZoomPoint, b: ZoomPoint): number => Math.hypot(a.x - b.x, a.y - b.y);
const midpoint = (a: ZoomPoint, b: ZoomPoint): ZoomPoint => ({
  x: (a.x + b.x) / 2,
  y: (a.y + b.y) / 2,
});

/**
 * Two fingers now at `a` and `b`: the zoom follows their spread, and the point of the image that
 * was between them when they touched stays between them — so they zoom and move at once.
 */
export const pinchZoom = (pinch: ZoomPinch, a: ZoomPoint, b: ZoomPoint, box: ZoomBox): ZoomView => {
  const before = distance(pinch.a, pinch.b);
  const scale = clampZoomScale(pinch.start.scale * (before > 0 ? distance(a, b) / before : 1));
  const k = scale / pinch.start.scale;
  const from = midpoint(pinch.a, pinch.b);
  const to = midpoint(a, b);
  return clampZoomPan(
    { scale, x: to.x - (from.x - pinch.start.x) * k, y: to.y - (from.y - pinch.start.y) * k },
    box,
  );
};

/** One tap: where and when it was lifted. */
export interface ZoomTap extends ZoomPoint {
  at: number;
}

/** Two taps this close in time (ms) and place (px) are a double tap. */
export const DOUBLE_TAP_MS = 300;
export const DOUBLE_TAP_PX = 30;

export const isDoubleTap = (previous: ZoomTap | null, tap: ZoomTap): boolean =>
  previous !== null &&
  tap.at - previous.at <= DOUBLE_TAP_MS &&
  distance(previous, tap) <= DOUBLE_TAP_PX;

/** What a key does in the full-size view: `+` and `−` zoom, `0` fits, the arrows move it. */
export type ZoomKeyAction =
  | { kind: 'zoom'; factor: number }
  | { kind: 'fit' }
  | { kind: 'pan'; x: -1 | 0 | 1; y: -1 | 0 | 1 };

export const zoomKeyAction = (key: string): ZoomKeyAction | null => {
  switch (key) {
    case '+':
    case '=':
      return { kind: 'zoom', factor: ZOOM_STEP };
    case '-':
    case '−':
    case '_':
      return { kind: 'zoom', factor: 1 / ZOOM_STEP };
    case '0':
      return { kind: 'fit' };
    // The arrow says where the eye goes: → shows more of the right, so the image moves left.
    case 'ArrowLeft':
      return { kind: 'pan', x: 1, y: 0 };
    case 'ArrowRight':
      return { kind: 'pan', x: -1, y: 0 };
    case 'ArrowUp':
      return { kind: 'pan', x: 0, y: 1 };
    case 'ArrowDown':
      return { kind: 'pan', x: 0, y: -1 };
    default:
      return null;
  }
};

/** The zoom as a whole percentage: 100 to 800. */
export const zoomPercent = (view: ZoomView): number => Math.round(clampZoomScale(view.scale) * 100);
