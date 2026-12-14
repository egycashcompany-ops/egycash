// «مهمات الموظفين» — the board's and the task page's rules (docs/12-planning/it-employee-tasks-design.md
// §3.2, §3.3, §7.3, §7.4): the columns; every column drop for an assignee, a manager and a reader;
// the next-step button; the drag's carry; the views; and the image rule (PNG and WebP up to 3 MB
// kept, JPEG redrawn on white, over 3 MB redrawn, undecodable refused) and the one-at-a-time upload;
// an edit rebased after a stale reload; a paste and a drop; and a stored image read again. After
// go-live (§13.2, §13.3): a person's first name, their photo kept for the session, and the zoom of
// the full-size view.
import { QueryClient } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ErrorCodes,
  IT_EMPLOYEE_TASK_SEARCH_MAX,
  IT_EMPLOYEE_TASK_STATUSES,
  ListItEmployeeTasksQuerySchema,
  type ItEmployeeTaskAbilitiesDto,
  type ItEmployeeTaskCardDto,
  type ItEmployeeTaskStatus,
  type ItEmployeeTaskStep,
} from '@ecms/contracts';
import { ApiError } from '../../../shared/lib/api-client';
import {
  BOARD_COLUMNS,
  DOUBLE_TAP_MS,
  PEOPLE_ANSWER_STALE_MS,
  TASK_DRAG_TYPE,
  TASK_IMAGE_KEEP_MAX_BYTES,
  TASK_IMAGE_MAX_BYTES,
  TASK_IMAGE_READ_ATTEMPTS,
  ZOOM_FIT,
  ZOOM_MAX,
  ZOOM_STEP,
  acceptsTaskDragOver,
  beginTaskDrag,
  boardColumns,
  boardFilterOptions,
  boardQuery,
  cardsByColumn,
  clampZoomPan,
  clampZoomScale,
  columnFromMark,
  createPersonPhotoCache,
  createPersonPhotoSession,
  createTaskImageReader,
  defaultView,
  droppedTask,
  firstNameOf,
  ignoreFileDrops,
  initialsOf,
  isDoubleTap,
  isOverdue,
  isTextField,
  nextStepFor,
  notItStaffIds,
  offeredViews,
  panZoom,
  peopleAnswerStaleMs,
  pastedImages,
  pinchZoom,
  prepareTaskImage,
  prepareTaskImagesInTurn,
  readView,
  rebaseTaskEdit,
  resolveTaskDrop,
  stepChoices,
  stepNeedsDialog,
  takeImageFiles,
  taskImageFileName,
  taskImageRoute,
  keepTaskLoss,
  taskPollEvery,
  taskReadIsLost,
  toggleZoom,
  uploadTaskImagesInOrder,
  waitsOnOthers,
  wheelZoomFactor,
  withinUploadWindow,
  zoomAt,
  zoomKeyAction,
  zoomPercent,
  type PreparedTaskImage,
  type TaskDrop,
  type TaskEditFields,
  type ZoomBox,
} from './employee-tasks';

const MB = 1024 * 1024;
const ME = 'u-me';
const OTHER = 'u-other';

const abilities = (over: Partial<ItEmployeeTaskAbilitiesDto> = {}): ItEmployeeTaskAbilitiesDto => ({
  report: false,
  manage: false,
  comment: false,
  confirm: false,
  addPostImages: false,
  ...over,
});

const card = (over: Partial<ItEmployeeTaskCardDto> = {}): ItEmployeeTaskCardDto => ({
  id: 't-1',
  code: 'TSK-00001',
  title: 'تحديث برنامج الخزينة',
  program: null,
  dueDate: null,
  status: 'new',
  assignees: [{ userId: ME, name: { ar: 'سامي فؤاد', en: 'Sami Fouad' }, step: 'pending' }],
  createdBy: { userId: 'u-boss', name: { ar: 'نادر حلمي', en: 'Nader Helmy' } },
  commentCount: 0,
  imageCount: 0,
  lastActivityAt: '2026-12-07T08:00:00.000Z',
  abilities: abilities(),
  ...over,
});

/** An assignee's card: the reader on `step`, a second assignee on `otherStep`. */
const assigneeCard = (
  status: ItEmployeeTaskStatus,
  step: ItEmployeeTaskStep,
  otherStep: ItEmployeeTaskStep = step,
): ItEmployeeTaskCardDto =>
  card({
    status,
    abilities: abilities({ report: true, comment: true }),
    assignees: [
      { userId: ME, name: { ar: 'سامي فؤاد', en: 'Sami Fouad' }, step },
      { userId: OTHER, name: { ar: 'هالة منير', en: 'Hala Mounir' }, step: otherStep },
    ],
  });

const managerCard = (status: ItEmployeeTaskStatus): ItEmployeeTaskCardDto =>
  card({
    status,
    abilities: abilities({
      manage: true,
      comment: true,
      confirm: status === 'awaitingConfirmation',
    }),
    assignees: [{ userId: OTHER, name: { ar: 'هالة منير', en: 'Hala Mounir' }, step: 'finished' }],
  });

const stay: TaskDrop = { kind: 'stay' };
const refused = (reason: string): TaskDrop => ({ kind: 'refuse', reason }) as TaskDrop;

describe('the columns', () => {
  it('are the six statuses in order, and «ملغاة» a seventh at the end only with «عرض الملغاة»', () => {
    expect(BOARD_COLUMNS).toEqual([
      'new',
      'received',
      'inProgress',
      'postponed',
      'awaitingConfirmation',
      'confirmed',
    ]);
    expect(boardColumns(false)).toEqual([...BOARD_COLUMNS]);
    expect(boardColumns(true)).toEqual([...BOARD_COLUMNS, 'cancelled']);
    expect(boardColumns(true)).toEqual([...IT_EMPLOYEE_TASK_STATUSES]);
  });

  it('put each card in its status’s column, in the order the server sent them', () => {
    const a = card({ id: 'a', status: 'inProgress' });
    const b = card({ id: 'b', status: 'new' });
    const c = card({ id: 'c', status: 'inProgress' });
    const d = card({ id: 'd', status: 'cancelled' });
    const grouped = cardsByColumn([a, b, c, d], boardColumns(false));
    expect(grouped.get('inProgress')?.map((x) => x.id)).toEqual(['a', 'c']);
    expect(grouped.get('new')?.map((x) => x.id)).toEqual(['b']);
    expect(grouped.get('confirmed')).toEqual([]);
    // No «ملغاة» column without the filter: a cancelled card has nowhere to go.
    expect(grouped.has('cancelled')).toBe(false);
  });
});

describe('the next-step button', () => {
  it('offers the step after the assignee’s own: received → working → finished', () => {
    expect(nextStepFor(assigneeCard('new', 'pending'), ME)).toBe('received');
    expect(nextStepFor(assigneeCard('received', 'received'), ME)).toBe('working');
    expect(nextStepFor(assigneeCard('inProgress', 'working'), ME)).toBe('finished');
    expect(nextStepFor(assigneeCard('inProgress', 'finished', 'working'), ME)).toBeNull();
  });

  it('offers a postponed assignee «أعمل عليها»', () => {
    expect(nextStepFor(assigneeCard('postponed', 'postponed'), ME)).toBe('working');
  });

  it('reads the reader’s own step, not the card’s column', () => {
    // The other assignee is already working: the card sits in «قيد التنفيذ», the reader has not
    // received it yet.
    expect(nextStepFor(assigneeCard('inProgress', 'pending', 'working'), ME)).toBe('received');
  });

  it('offers nothing to a manager, a reader, or on a closed task', () => {
    expect(nextStepFor(managerCard('awaitingConfirmation'), ME)).toBeNull();
    expect(nextStepFor(card({ status: 'new' }), ME)).toBeNull();
    expect(
      nextStepFor({ ...assigneeCard('confirmed', 'finished'), status: 'confirmed' }, ME),
    ).toBeNull();
    expect(nextStepFor(assigneeCard('new', 'pending'), null)).toBeNull();
  });

  it('offers every reportable step on the task page but the one the assignee is on', () => {
    expect(stepChoices('pending')).toEqual(['received', 'working', 'postponed', 'finished']);
    expect(stepChoices('working')).toEqual(['received', 'postponed', 'finished']);
    expect(stepChoices('finished')).toEqual(['received', 'working', 'postponed']);
  });

  it('asks for the reason to postpone and offers the note to finish', () => {
    expect(stepNeedsDialog('postponed')).toBe('reason');
    expect(stepNeedsDialog('finished')).toBe('note');
    expect(stepNeedsDialog('received')).toBeNull();
    expect(stepNeedsDialog('working')).toBeNull();
  });

  it('says «بانتظار الباقين» when one of several finished and the task still waits', () => {
    const two = assigneeCard('inProgress', 'finished', 'working');
    expect(waitsOnOthers('finished', two)).toBe(true);
    expect(waitsOnOthers('finished', { ...two, status: 'awaitingConfirmation' })).toBe(false);
    expect(waitsOnOthers('finished', card({ status: 'awaitingConfirmation' }))).toBe(false);
    expect(waitsOnOthers('working', two)).toBe(false);
  });
});

describe('a drop — an assignee', () => {
  it('sets their own step from the column: received, working, postponed, finished', () => {
    const c = assigneeCard('new', 'pending');
    expect(resolveTaskDrop(c, 'received', ME)).toEqual({ kind: 'step', step: 'received' });
    expect(resolveTaskDrop(c, 'inProgress', ME)).toEqual({ kind: 'step', step: 'working' });
    expect(resolveTaskDrop(c, 'postponed', ME)).toEqual({ kind: 'step', step: 'postponed' });
    expect(resolveTaskDrop(c, 'awaitingConfirmation', ME)).toEqual({
      kind: 'step',
      step: 'finished',
    });
  });

  it('is refused on «جديدة» — nobody moves back — and on «مكتملة» or «ملغاة», a manager’s', () => {
    const c = assigneeCard('received', 'received');
    expect(resolveTaskDrop(c, 'new', ME)).toEqual(refused('notBack'));
    expect(resolveTaskDrop(c, 'confirmed', ME)).toEqual(refused('managerFromAwaiting'));
    expect(resolveTaskDrop(c, 'cancelled', ME)).toEqual(refused('managerFromAwaiting'));
  });

  it('still sets their step on the column the others moved the card to', () => {
    // «The card may already sit in the column that button leads to».
    const c = assigneeCard('inProgress', 'received', 'working');
    expect(resolveTaskDrop(c, 'inProgress', ME)).toEqual({ kind: 'step', step: 'working' });
  });

  it('does nothing where their step already is, or on «جديدة» where the card already sits', () => {
    expect(resolveTaskDrop(assigneeCard('inProgress', 'working'), 'inProgress', ME)).toEqual(stay);
    expect(resolveTaskDrop(assigneeCard('new', 'pending'), 'new', ME)).toEqual(stay);
  });
});

describe('a drop — a manager', () => {
  it('confirms from «بانتظار التأكيد» onto «مكتملة», and returns it onto «قيد التنفيذ»', () => {
    const c = managerCard('awaitingConfirmation');
    expect(resolveTaskDrop(c, 'confirmed', ME)).toEqual({ kind: 'confirm' });
    expect(resolveTaskDrop(c, 'inProgress', ME)).toEqual({ kind: 'return' });
  });

  it('is refused from «بانتظار التأكيد» onto any other column', () => {
    const c = managerCard('awaitingConfirmation');
    for (const column of ['new', 'received', 'postponed', 'cancelled'] as const) {
      expect(resolveTaskDrop(c, column, ME), column).toEqual(refused('managerFromAwaiting'));
    }
    expect(resolveTaskDrop(c, 'awaitingConfirmation', ME)).toEqual(stay);
  });

  it('is refused from every other column, and confirming needs the confirm ability', () => {
    for (const status of ['new', 'received', 'inProgress', 'postponed'] as const) {
      const c = managerCard(status);
      for (const column of BOARD_COLUMNS) {
        const expected = column === status ? stay : refused('managerFromAwaiting');
        expect(resolveTaskDrop(c, column, ME), `${status} → ${column}`).toEqual(expected);
      }
    }
    const noConfirm = {
      ...managerCard('awaitingConfirmation'),
      abilities: abilities({ manage: true }),
    };
    expect(resolveTaskDrop(noConfirm, 'confirmed', ME)).toEqual(refused('managerFromAwaiting'));
  });
});

describe('a drop — a creator on their own task (§14), both an assignee and its manager', () => {
  const own = (status: ItEmployeeTaskStatus, step: ItEmployeeTaskStep): ItEmployeeTaskCardDto =>
    card({
      status,
      abilities: abilities({
        report: true,
        manage: true,
        comment: true,
        confirm: status === 'awaitingConfirmation',
      }),
      assignees: [{ userId: ME, name: { ar: 'سامي فؤاد', en: 'Sami Fouad' }, step }],
    });

  it('confirms it from «بانتظار التأكيد» onto «مكتملة», as a manager does', () => {
    expect(resolveTaskDrop(own('awaitingConfirmation', 'finished'), 'confirmed', ME)).toEqual({
      kind: 'confirm',
    });
  });

  it('still moves their own step everywhere else: back onto «قيد التنفيذ» is working again', () => {
    const c = own('awaitingConfirmation', 'finished');
    expect(resolveTaskDrop(c, 'inProgress', ME)).toEqual({ kind: 'step', step: 'working' });
    expect(resolveTaskDrop(own('received', 'received'), 'inProgress', ME)).toEqual({
      kind: 'step',
      step: 'working',
    });
  });

  it('is refused on «مكتملة» before everyone finished — no confirm ability yet', () => {
    expect(resolveTaskDrop(own('inProgress', 'working'), 'confirmed', ME)).toEqual(
      refused('managerFromAwaiting'),
    );
  });
});

describe('a drop — a reader who is neither', () => {
  it('is refused on every other column with «لا يمكن نقل مهمة لست مكلَّفًا بها»', () => {
    for (const status of BOARD_COLUMNS.filter((s) => s !== 'confirmed')) {
      const c = card({ status });
      for (const column of boardColumns(true)) {
        const expected = column === status ? stay : refused('notAssignee');
        expect(resolveTaskDrop(c, column, ME), `${status} → ${column}`).toEqual(expected);
      }
    }
  });

  it('is refused for everyone once the task is closed', () => {
    for (const status of ['confirmed', 'cancelled'] as const) {
      for (const c of [
        { ...assigneeCard(status, 'finished'), status },
        { ...managerCard(status), status },
        card({ status }),
      ]) {
        for (const column of boardColumns(true)) {
          const expected = column === status ? stay : refused('closed');
          expect(resolveTaskDrop(c, column, ME), `${status} → ${column}`).toEqual(expected);
        }
      }
    }
  });
});

describe('the drag (crew-drag.ts)', () => {
  it('writes the id under the board’s type and as text, and allows copyMove', () => {
    const written: Record<string, string> = {};
    const data = {
      setData: (format: string, value: string) => {
        written[format] = value;
      },
      effectAllowed: 'none' as DataTransfer['effectAllowed'],
    };
    beginTaskDrag(data, 't-9');
    expect(written).toEqual({ [TASK_DRAG_TYPE]: 't-9', 'text/plain': 't-9' });
    expect(data.effectAllowed).toBe('copyMove');
  });

  it('takes the page’s own id first, and never gates on the custom type', () => {
    const known = (id: string): boolean => id === 't-1' || id === 't-2';
    expect(droppedTask({ own: 't-1', custom: 't-2', text: 't-2' }, known)).toBe('t-1');
    // A hook stripped the custom type: the text still carries it.
    expect(droppedTask({ own: null, custom: '', text: 't-2' }, known)).toBe('t-2');
    expect(droppedTask({ own: null, custom: '', text: 'some text' }, known)).toBeNull();
    expect(acceptsTaskDragOver('t-1')).toBe(true);
    expect(acceptsTaskDragOver(null)).toBe(false);
  });

  it('reads the column from its mark, and nothing else', () => {
    expect(columnFromMark('postponed', boardColumns(false))).toBe('postponed');
    expect(columnFromMark('cancelled', boardColumns(false))).toBeNull();
    expect(columnFromMark('cancelled', boardColumns(true))).toBe('cancelled');
    expect(columnFromMark(null, boardColumns(true))).toBeNull();
    expect(columnFromMark('nope', boardColumns(true))).toBeNull();
  });
});

describe('the views and the filters', () => {
  it('open on «كل المهام» for an assigner and on «المسندة إليّ» for everyone else', () => {
    expect(defaultView(true)).toBe('all');
    expect(defaultView(false)).toBe('assignedToMe');
  });

  it('offer «التي أسندتها» to an assigner or a creator, «كل المهام» to an assigner or a wide reader', () => {
    expect(offeredViews({ canAssign: false, viewAboveOwn: false, createdSome: false })).toEqual([
      'assignedToMe',
    ]);
    expect(offeredViews({ canAssign: true, viewAboveOwn: false, createdSome: false })).toEqual([
      'assignedToMe',
      'createdByMe',
      'all',
    ]);
    expect(offeredViews({ canAssign: false, viewAboveOwn: true, createdSome: false })).toEqual([
      'assignedToMe',
      'all',
    ]);
    expect(offeredViews({ canAssign: false, viewAboveOwn: false, createdSome: true })).toEqual([
      'assignedToMe',
      'createdByMe',
    ]);
  });

  it('read a view the URL names only when it is offered', () => {
    expect(readView('all', ['assignedToMe'], 'assignedToMe')).toBe('assignedToMe');
    expect(readView('createdByMe', ['assignedToMe', 'createdByMe'], 'assignedToMe')).toBe(
      'createdByMe',
    );
    expect(readView(null, ['assignedToMe', 'all'], 'all')).toBe('all');
  });

  it('ask the server for a search of 2 characters or more, and the assignee off «المسندة إليّ»', () => {
    const base = { search: '', programId: '', assigneeUserId: '', includeCancelled: false };
    expect(boardQuery({ ...base, view: 'all' })).toEqual({ view: 'all' });
    expect(boardQuery({ ...base, view: 'all', search: ' a ' })).toEqual({ view: 'all' });
    expect(boardQuery({ ...base, view: 'all', search: ' TSK ' })).toEqual({
      view: 'all',
      search: 'TSK',
    });
    expect(
      boardQuery({
        view: 'assignedToMe',
        search: '',
        programId: 'p-1',
        assigneeUserId: 'u-2',
        includeCancelled: true,
      }),
    ).toEqual({ view: 'assignedToMe', programId: 'p-1', includeCancelled: true });
    expect(boardQuery({ ...base, view: 'createdByMe', assigneeUserId: 'u-2' })).toEqual({
      view: 'createdByMe',
      assigneeUserId: 'u-2',
    });
  });

  it('cuts a search to the server’s 100 characters — a pasted 150-character title, or a remembered one', () => {
    const base = { programId: '', assigneeUserId: '', includeCancelled: false };
    const title = `  ${'تحديث برنامج الخزينة على أجهزة الفرع '.repeat(4)}`;
    expect(title.trim().length).toBeGreaterThan(IT_EMPLOYEE_TASK_SEARCH_MAX);
    const query = boardQuery({ ...base, view: 'all', search: title });
    expect(query.search).toBe(title.trim().slice(0, IT_EMPLOYEE_TASK_SEARCH_MAX).trim());
    // What the server takes, where the uncut search was a 400.
    expect(ListItEmployeeTasksQuerySchema.safeParse(query).success).toBe(true);
    expect(
      ListItEmployeeTasksQuerySchema.safeParse({ view: 'all', search: title.trim() }).success,
    ).toBe(false);
  });

  it('list the programs and assignees from the cards, keeping the names already seen', () => {
    const cards = [
      card({
        program: { id: 'p-1', name: 'نظام الخزينة' },
        assignees: [
          { userId: 'u-1', name: { ar: 'هالة منير', en: 'Hala Mounir' }, step: 'pending' },
        ],
      }),
      card({
        id: 't-2',
        program: { id: 'p-1', name: 'نظام الخزينة' },
        assignees: [{ userId: 'u-2', name: { ar: 'أيمن صبري', en: '' }, step: 'working' }],
      }),
    ];
    const options = boardFilterOptions(cards, 'en', {
      programs: new Map([['p-9', 'Archive']]),
      people: new Map(),
    });
    expect(options.programs).toEqual([
      { id: 'p-9', name: 'Archive' },
      { id: 'p-1', name: 'نظام الخزينة' },
    ]);
    // An empty English name reads in Arabic.
    expect(options.assignees.map((a) => a.name).sort()).toEqual(
      ['Hala Mounir', 'أيمن صبري'].sort(),
    );
  });
});

describe('the card’s words', () => {
  it('draws two initials, one from each of the first two words', () => {
    expect(initialsOf('أحمد علي محمود')).toBe('أع');
    expect(initialsOf('  sami fouad ')).toBe('SF');
    expect(initialsOf('Nader')).toBe('N');
    expect(initialsOf('')).toBe('');
  });

  it('reds a due date only once its Cairo day has passed and the task is not closed', () => {
    expect(isOverdue({ dueDate: '2026-12-06', status: 'inProgress' }, '2026-12-07')).toBe(true);
    expect(isOverdue({ dueDate: '2026-12-07', status: 'inProgress' }, '2026-12-07')).toBe(false);
    expect(isOverdue({ dueDate: '2026-12-01', status: 'confirmed' }, '2026-12-07')).toBe(false);
    expect(isOverdue({ dueDate: '2026-12-01', status: 'cancelled' }, '2026-12-07')).toBe(false);
    expect(isOverdue({ dueDate: null, status: 'new' }, '2026-12-07')).toBe(false);
  });
});

describe('the image rule (§7.3)', () => {
  const blob = (type: string, name = 'shot'): Blob & { name: string } =>
    Object.assign(new Blob([new Uint8Array(16)], { type }), { name });
  /** A blob whose `size` reads as given, without allocating it. */
  const sized = (type: string, size: number, name = 'shot.png'): Blob & { name: string } => {
    const b = new Blob([new Uint8Array(8)], { type });
    Object.defineProperty(b, 'size', { value: size });
    return Object.assign(b, { name });
  };
  const jpeg = new Blob([new Uint8Array(10)], { type: 'image/jpeg' });
  const redraws: Blob[] = [];
  const redraw = (b: Blob): Promise<Blob | null> => {
    redraws.push(b);
    return Promise.resolve(jpeg);
  };
  const decodes = (): Promise<boolean> => Promise.resolve(true);

  it('keeps a PNG or a WebP of up to 3 MB as it is, and redraws everything else', () => {
    expect(taskImageRoute({ type: 'image/png', size: TASK_IMAGE_KEEP_MAX_BYTES })).toBe('keep');
    expect(taskImageRoute({ type: 'image/webp', size: 2 * MB })).toBe('keep');
    expect(taskImageRoute({ type: 'image/png', size: TASK_IMAGE_KEEP_MAX_BYTES + 1 })).toBe(
      'redraw',
    );
    expect(taskImageRoute({ type: 'image/webp', size: 4 * MB })).toBe('redraw');
    // A JPEG is always drawn again: it leaves a camera photo's location behind.
    expect(taskImageRoute({ type: 'image/jpeg', size: 100 })).toBe('redraw');
    expect(taskImageRoute({ type: 'image/heic', size: 100 })).toBe('redraw');
  });

  it('sends a small PNG as it is, under its own name', async () => {
    redraws.length = 0;
    const png = sized('image/png', 500_000, 'screen.png');
    const out = await prepareTaskImage(png, { redraw, decodes });
    expect(out).toEqual({ ok: true, blob: png, fileName: 'screen.png', redrawn: false });
    expect(redraws).toHaveLength(0);
  });

  it('redraws a JPEG of any size, and a PNG over 3 MB, as a JPEG named .jpg', async () => {
    redraws.length = 0;
    const small = await prepareTaskImage(blob('image/jpeg', 'camera.jpeg'), { redraw, decodes });
    expect(small).toEqual({ ok: true, blob: jpeg, fileName: 'camera.jpg', redrawn: true });
    const big = await prepareTaskImage(sized('image/png', 5 * MB, 'big.png'), { redraw, decodes });
    expect(big).toEqual({ ok: true, blob: jpeg, fileName: 'big.jpg', redrawn: true });
    expect(redraws).toHaveLength(2);
  });

  it('refuses an image the browser cannot decode — «تعذّرت قراءة الصورة»', async () => {
    const none = (): Promise<Blob | null> => Promise.resolve(null);
    expect(
      await prepareTaskImage(blob('application/pdf', 'a.pdf'), { redraw: none, decodes }),
    ).toEqual({
      ok: false,
      reason: 'unreadable',
    });
    // A PNG kept as it is is still decoded first.
    expect(
      await prepareTaskImage(sized('image/png', 100), {
        redraw,
        decodes: () => Promise.resolve(false),
      }),
    ).toEqual({ ok: false, reason: 'unreadable' });
  });

  it('refuses a redrawn image still over the server’s 10 MB', async () => {
    const huge = sized('image/jpeg', TASK_IMAGE_MAX_BYTES + 1);
    const out = await prepareTaskImage(sized('image/jpeg', 20 * MB), {
      redraw: () => Promise.resolve(huge),
      decodes,
    });
    expect(out).toEqual({ ok: false, reason: 'tooLarge' });
  });

  it('names what is sent by what it is', () => {
    expect(taskImageFileName('Screenshot 2026-12-07.png', 'image/png')).toBe(
      'Screenshot 2026-12-07.png',
    );
    expect(taskImageFileName('photo.HEIC', 'image/jpeg')).toBe('photo.jpg');
    expect(taskImageFileName('', 'image/webp')).toBe('image.webp');
    expect(taskImageFileName('a/b\\c.png', 'image/png')).toBe('abc.png');
  });

  it('takes the images among the files, up to the room left, and counts the rest', () => {
    const files = [
      { type: 'image/png' },
      { type: 'text/plain' },
      { type: 'image/jpeg' },
      { type: 'image/webp' },
    ];
    expect(takeImageFiles(files, 2)).toEqual({
      taken: [{ type: 'image/png' }, { type: 'image/jpeg' }],
      overflow: 1,
    });
    expect(takeImageFiles(files, 0)).toEqual({ taken: [], overflow: 3 });
  });

  it('offers images for 30 minutes after the post or the comment', () => {
    const at = Date.parse('2026-12-07T08:00:00.000Z');
    expect(withinUploadWindow('2026-12-07T08:00:00.000Z', at + 29 * 60_000)).toBe(true);
    expect(withinUploadWindow('2026-12-07T08:00:00.000Z', at + 30 * 60_000)).toBe(false);
    expect(withinUploadWindow('not a date', at)).toBe(false);
  });
});

describe('the upload, one image at a time', () => {
  const image = (n: number): { clientFileId: string; n: number } => ({
    clientFileId: `00000000-0000-4000-8000-00000000000${String(n)}`,
    n,
  });

  it('sends them in order, never two at once, each reporting its progress', async () => {
    let inFlight = 0;
    let most = 0;
    const progress: string[] = [];
    const outcomes = await uploadTaskImagesInOrder(
      [image(1), image(2), image(3)],
      async (p, onProgress) => {
        inFlight += 1;
        most = Math.max(most, inFlight);
        onProgress(50);
        await new Promise((resolve) => setTimeout(resolve, 2));
        onProgress(100);
        inFlight -= 1;
      },
      (id, percent) => progress.push(`${id.slice(-1)}:${String(percent)}`),
    );
    expect(most).toBe(1);
    expect(outcomes.map((o) => o.status)).toEqual(['uploaded', 'uploaded', 'uploaded']);
    expect(progress).toEqual([
      '1:0',
      '1:50',
      '1:100',
      '2:0',
      '2:50',
      '2:100',
      '3:0',
      '3:50',
      '3:100',
    ]);
  });

  it('gives every image one outcome — a 4xx refused with its code, anything else failed — and never throws', async () => {
    const outcomes = await uploadTaskImagesInOrder(
      [image(1), image(2), image(3), image(4)],
      (p) => {
        if (p.n === 2) return Promise.reject(new TypeError('Failed to fetch'));
        if (p.n === 3) return Promise.reject(new ApiError('INTERNAL', 'boom', 502));
        if (p.n === 4) {
          return Promise.reject(new ApiError('IT_EMPLOYEE_TASK_UPLOAD_WINDOW', 'late', 422));
        }
        return Promise.resolve();
      },
    );
    expect(outcomes).toEqual([
      { image: image(1), status: 'uploaded' },
      { image: image(2), status: 'failed' },
      { image: image(3), status: 'failed' },
      { image: image(4), status: 'refused', code: 'IT_EMPLOYEE_TASK_UPLOAD_WINDOW' },
    ]);
  });
});

describe('an image drawn again lies on white (§7.3)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('paints the canvas white before a large PNG is drawn, so its transparent margin is not black', async () => {
    const painted: string[] = [];
    const ctx = {
      set fillStyle(value: string) {
        painted.push(`fillStyle ${value}`);
      },
      fillRect: () => painted.push('fillRect'),
      drawImage: () => painted.push('drawImage'),
      imageSmoothingEnabled: false,
      imageSmoothingQuality: 'low',
    };
    const canvas = {
      width: 0,
      height: 0,
      getContext: () => ctx,
      toBlob: (done: (blob: Blob | null) => void, type: string) =>
        done(new Blob(['jpeg'], { type })),
    };
    vi.stubGlobal('document', { createElement: () => canvas });
    vi.stubGlobal('createImageBitmap', () =>
      Promise.resolve({ width: 2880, height: 1800, close: () => undefined }),
    );
    // A Retina window screenshot: a PNG over 3 MB, with a transparent shadow round the window.
    const png = Object.assign(new Blob([new Uint8Array(8)], { type: 'image/png' }), {
      name: 'window.png',
    });
    Object.defineProperty(png, 'size', { value: TASK_IMAGE_KEEP_MAX_BYTES + 1 });
    const out = await prepareTaskImage(png, { decodes: () => Promise.resolve(true) });
    expect(out).toMatchObject({ ok: true, fileName: 'window.jpg', redrawn: true });
    expect(painted).toEqual(['fillStyle #ffffff', 'fillRect', 'drawImage']);
  });
});

describe('the picks made ready one at a time', () => {
  const ready = (name: string): PreparedTaskImage => ({
    ok: true,
    blob: new Blob([name], { type: 'image/jpeg' }),
    fileName: `${name}.jpg`,
    redrawn: true,
  });
  const files = ['a', 'b', 'c'].map((name) =>
    Object.assign(new Blob([name], { type: 'image/jpeg' }), { name }),
  );

  it('hands each on as it settles, a refused one included', async () => {
    const got: string[] = [];
    let settled = 0;
    await prepareTaskImagesInTurn(files, {
      live: () => true,
      settled: () => {
        settled += 1;
      },
      prepare: (file) =>
        Promise.resolve(file.name === 'b' ? { ok: false, reason: 'unreadable' } : ready(file.name)),
      ready: (image) => got.push(image.fileName),
      refused: (reason) => got.push(reason),
    });
    expect(got).toEqual(['a.jpg', 'unreadable', 'c.jpg']);
    expect(settled).toBe(3);
  });

  it('makes nothing more once the box is gone — no preview URL that nobody would let go', async () => {
    let live = true;
    const prepared: string[] = [];
    const got: string[] = [];
    await prepareTaskImagesInTurn(files, {
      live: () => live,
      prepare: (file) => {
        prepared.push(file.name);
        // The box goes while the first pick is still being drawn.
        live = false;
        return Promise.resolve(ready(file.name));
      },
      ready: (image) => got.push(image.fileName),
      refused: (reason) => got.push(reason),
    });
    expect(got).toEqual([]);
    expect(prepared).toEqual(['a']);
  });
});

describe('an edit refused as stale, rebased on the task as it is now (§5.4)', () => {
  type Person = { userId: string; name: string };
  const person = (userId: string): Person => ({ userId, name: userId.toUpperCase() });
  const form = (over: Partial<TaskEditFields<Person>> = {}): TaskEditFields<Person> => ({
    title: 'X',
    description: 'Old text',
    people: [person('a'), person('b')],
    programId: 'p-1',
    dueDate: '',
    ...over,
  });
  const ids = (fields: TaskEditFields<Person>): string[] => fields.people.map((one) => one.userId);

  it('takes the fresh value of every field the user left alone, and keeps the ones they changed', () => {
    // C opened version 3 and changed only the due date; D then renamed it and removed B.
    const opened = form();
    const typed = form({ dueDate: '2026-12-31' });
    const fresh = form({ title: 'Y', people: [person('a')] });
    expect(rebaseTaskEdit(opened, typed, fresh)).toEqual(
      form({ title: 'Y', people: [person('a')], dueDate: '2026-12-31' }),
    );
  });

  it('keeps the user’s own change even where the other changed the same field', () => {
    const rebased = rebaseTaskEdit(form(), form({ title: 'Mine' }), form({ title: 'Theirs' }));
    expect(rebased.title).toBe('Mine');
  });

  it('reads a change of spaces only as no change, as the save does', () => {
    const rebased = rebaseTaskEdit(form(), form({ title: ' X ' }), form({ title: 'Y' }));
    expect(rebased.title).toBe('Y');
  });

  it('applies the user’s own additions and removals to the fresh assignees', () => {
    // The user removed B and added C; the other added Z and removed A.
    const rebased = rebaseTaskEdit(
      form(),
      form({ people: [person('a'), person('c')] }),
      form({ people: [person('b'), person('z')] }),
    );
    expect(ids(rebased)).toEqual(['z', 'c']);
  });

  it('never adds again someone the other removed, nor drops someone the other added', () => {
    const rebased = rebaseTaskEdit(
      form(),
      form({ description: 'New text' }),
      form({ people: [person('b'), person('z')] }),
    );
    expect(ids(rebased)).toEqual(['b', 'z']);
    expect(rebased.description).toBe('New text');
  });

  it('adds no one twice when both added the same person', () => {
    const rebased = rebaseTaskEdit(
      form(),
      form({ people: [person('a'), person('b'), person('c')] }),
      form({ people: [person('a'), person('c'), person('b')] }),
    );
    expect(ids(rebased)).toEqual(['a', 'c', 'b']);
  });
});

describe('a paste (§3.5)', () => {
  const png = new File([new Uint8Array(8)], 'image.png', { type: 'image/png' });
  const cells = 'Branch\tAmount\nCairo\t1,200';
  /** A clipboard: its types, its files, its plain text (Excel cells by default) and its markup. */
  const clip = (
    types: string[],
    files: File[] = [png],
    text: string = types.includes('text/plain') ? cells : '',
    html = '<img src="x.png">',
  ) => ({
    files,
    types,
    getData: (format: string): string =>
      format === 'text/plain' ? text : format === 'text/html' ? html : '',
  });
  const textarea = { tagName: 'TEXTAREA' };

  it('takes a screenshot alone, wherever it is pasted', () => {
    expect(pastedImages(clip(['Files']), textarea)).toEqual([png]);
    expect(pastedImages(clip(['Files']), { tagName: 'DIV' })).toEqual([png]);
  });

  it('leaves text with a picture beside it — Excel cells — to a text field’s own paste', () => {
    expect(pastedImages(clip(['text/plain', 'text/html', 'Files']), textarea)).toEqual([]);
    expect(pastedImages(clip(['text/plain', 'Files']), { tagName: 'INPUT', type: 'text' })).toEqual(
      [],
    );
    expect(pastedImages(clip(['text/plain', 'Files']), { isContentEditable: true })).toEqual([]);
  });

  it('takes an image copied from a browser («Copy image»): markup and its link are not text', () => {
    // macOS: the image and its <img> markup, no plain text.
    expect(pastedImages(clip(['text/html', 'Files']), textarea)).toEqual([png]);
    expect(pastedImages(clip(['text/html', 'Files']), { tagName: 'INPUT', type: 'text' })).toEqual([
      png,
    ]);
    // Windows and Linux: the image's address as the plain text too.
    const link = 'https://chat.example.com/files/screenshot.png?size=full';
    expect(pastedImages(clip(['text/plain', 'text/html', 'Files'], [png], link), textarea)).toEqual(
      [png],
    );
    expect(pastedImages(clip(['text/plain', 'Files'], [png], '  \n '), textarea)).toEqual([png]);
    // A link with words around it is text.
    expect(pastedImages(clip(['text/plain', 'Files'], [png], `See ${link}`), textarea)).toEqual([]);
    // Chromium on Windows wraps the <img> in a fragment, with comments and no words of its own.
    const fragment =
      '<html><body>\r\n<!--StartFragment--><img src="https://chat.example.com/a.png" alt="Screenshot 1"/><!--EndFragment-->\r\n</body></html>';
    expect(
      pastedImages(clip(['text/plain', 'text/html', 'Files'], [png], link, fragment), textarea),
    ).toEqual([png]);
  });

  it('leaves a spreadsheet cell that holds only a link to a text field: its markup shows the link', () => {
    const cell = 'https://helpdesk.example.com/ticket/123\r\n';
    const markup =
      '<html><head><meta charset="utf-8"><style>td { font-family: Calibri; }</style><!--[if gte mso 9]><xml><x:ExcelWorkbook/></xml><![endif]--></head>' +
      '<body><table><tr><td><a href="https://helpdesk.example.com/ticket/123">https://helpdesk.example.com/ticket/123</a></td></tr></table></body></html>';
    const types = ['text/plain', 'text/html', 'text/rtf', 'Files'];
    expect(pastedImages(clip(types, [png], cell, markup), textarea)).toEqual([]);
    // A cell whose markup shows its words only through &nbsp; and styles is still no image's address.
    expect(
      pastedImages(
        clip(types, [png], cell, '<style>p{}</style><p>&nbsp;Ticket&nbsp;</p>'),
        textarea,
      ),
    ).toEqual([]);
  });

  it('still takes the picture where no text can go', () => {
    expect(pastedImages(clip(['text/plain', 'Files']), { tagName: 'DIV' })).toEqual([png]);
    expect(
      pastedImages(clip(['text/plain', 'Files']), { tagName: 'INPUT', type: 'checkbox' }),
    ).toEqual([png]);
  });

  it('takes nothing that is not an image', () => {
    const pdf = new File([new Uint8Array(8)], 'a.pdf', { type: 'application/pdf' });
    expect(pastedImages(clip(['Files'], [pdf]), { tagName: 'DIV' })).toEqual([]);
    expect(pastedImages(null, textarea)).toEqual([]);
  });

  it('knows a text field: an input, a textarea, contenteditable — not a read-only one', () => {
    expect(isTextField({ tagName: 'INPUT' })).toBe(true);
    expect(isTextField({ tagName: 'INPUT', type: 'search' })).toBe(true);
    expect(isTextField({ tagName: 'TEXTAREA', readOnly: true })).toBe(false);
    expect(isTextField({ tagName: 'BUTTON' })).toBe(false);
    expect(isTextField(null)).toBe(false);
  });
});

describe('a file let go outside the drop zone', () => {
  const drag = (type: 'dragover' | 'drop', types: string[]): Event => {
    const event = new Event(type, { cancelable: true });
    Object.defineProperty(event, 'dataTransfer', { value: { types } });
    return event;
  };

  it('does nothing while the form is open — the browser would open the file in the app’s place', () => {
    const page = new EventTarget();
    const undo = ignoreFileDrops(page);
    for (const type of ['dragover', 'drop'] as const) {
      const event = drag(type, ['Files']);
      page.dispatchEvent(event);
      expect(event.defaultPrevented, type).toBe(true);
    }
    // Text, a link or one of the board's cards is left alone.
    const text = drag('drop', ['text/plain']);
    page.dispatchEvent(text);
    expect(text.defaultPrevented).toBe(false);
    undo();
    const after = drag('drop', ['Files']);
    page.dispatchEvent(after);
    expect(after.defaultPrevented).toBe(false);
  });
});

describe('a task lost to its reader (§7.4)', () => {
  it('is a 404 — taken off it — or a 403 — both keys gone; nothing else', () => {
    expect(taskReadIsLost(new ApiError('NOT_FOUND', 'gone', 404))).toBe(true);
    expect(taskReadIsLost(new ApiError('FORBIDDEN', 'no', 403))).toBe(true);
    expect(taskReadIsLost(new ApiError('INTERNAL', 'Bad gateway', 502))).toBe(false);
    expect(taskReadIsLost(new ApiError('UNAUTHENTICATED', 'expired', 401))).toBe(false);
    expect(taskReadIsLost(new TypeError('Failed to fetch'))).toBe(false);
    expect(taskReadIsLost(null)).toBe(false);
  });

  it('stays lost until a read answers — a later failure of another kind fails as the loss', async () => {
    // A real query cache: the task read at first, then refused for good, then a 502 during a deploy.
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const key = ['it', 'employeeTasks', 'task', 'A'];
    const gone = new ApiError('NOT_FOUND', 'gone', 404);
    const blip = new ApiError('INTERNAL', 'Bad gateway', 502);
    const read = (answer: () => Promise<string>, on = key) =>
      qc
        .fetchQuery({
          queryKey: on,
          queryFn: () =>
            keepTaskLoss(answer, () => qc.getQueryCache().find({ queryKey: on, exact: true })),
          staleTime: 0,
        })
        .catch(() => undefined);
    await read(() => Promise.resolve('the task'));
    await read(() => Promise.reject(gone));
    expect(qc.getQueryState(key)?.error).toBe(gone);
    // The deploy's 502 fails as the loss: every page opened on the task still sees it lost.
    await read(() => Promise.reject(blip));
    expect(qc.getQueryState(key)?.error).toBe(gone);
    expect(qc.getQueryState(key)?.data).toBe('the task');
    // A read that answers clears it.
    await read(() => Promise.resolve('the task again'));
    expect(qc.getQueryState(key)?.error).toBeNull();
    // With nothing lost, a 502 is just a 502.
    await read(() => Promise.reject(blip));
    expect(qc.getQueryState(key)?.error).toBe(blip);
    // A 403 after a 404 is the newer loss, and kept as it is.
    const denied = new ApiError('FORBIDDEN', 'no', 403);
    await read(() => Promise.reject(gone));
    await read(() => Promise.reject(denied));
    expect(qc.getQueryState(key)?.error).toBe(denied);
  });

  it('lets only the latest read write the loss: a cancelled read that settles late changes nothing', async () => {
    const gone = new ApiError('NOT_FOUND', 'gone', 404);
    const blip = new ApiError('INTERNAL', 'Bad gateway', 502);
    // A slow 404 overtaken by a newer read that answers: the late 404 does not make the task lost.
    const first = {};
    let refuse!: (error: unknown) => void;
    const slow404 = keepTaskLoss(
      () =>
        new Promise<string>((_, reject) => {
          refuse = reject;
        }),
      () => first,
    ).catch(() => undefined);
    await keepTaskLoss(
      () => Promise.resolve('answered'),
      () => first,
    );
    refuse(gone);
    await slow404;
    await expect(
      keepTaskLoss(
        () => Promise.reject(blip),
        () => first,
      ),
    ).rejects.toBe(blip);
    // A slow answer overtaken by a newer 404: the late answer does not clear the loss.
    const second = {};
    let answer!: (value: string) => void;
    const slowAnswer = keepTaskLoss(
      () =>
        new Promise<string>((resolve) => {
          answer = resolve;
        }),
      () => second,
    );
    await keepTaskLoss(
      () => Promise.reject(gone),
      () => second,
    ).catch(() => undefined);
    answer('late');
    await slowAnswer;
    await expect(
      keepTaskLoss(
        () => Promise.reject(blip),
        () => second,
      ),
    ).rejects.toBe(gone);
  });

  it('keeps the loss of a task never shown too — TanStack clears that query’s error as a read starts', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const key = ['it', 'employeeTasks', 'task', 'B'];
    const gone = new ApiError('NOT_FOUND', 'gone', 404);
    const blip = new ApiError('INTERNAL', 'Bad gateway', 502);
    const read = (answer: () => Promise<string>) =>
      qc
        .fetchQuery({
          queryKey: key,
          queryFn: () =>
            keepTaskLoss(answer, () => qc.getQueryCache().find({ queryKey: key, exact: true })),
          staleTime: 0,
        })
        .catch(() => undefined);
    // Opened from an old notification: refused at once, no answer held.
    await read(() => Promise.reject(gone));
    await read(() => Promise.reject(blip));
    expect(qc.getQueryState(key)?.data).toBeUndefined();
    expect(qc.getQueryState(key)?.error).toBe(gone);
    // The cache cleared (sign-out): the loss goes with its query.
    qc.clear();
    await read(() => Promise.reject(blip));
    expect(qc.getQueryState(key)?.error).toBe(blip);
  });

  it('is never asked for again; a blip is', () => {
    expect(taskPollEvery(new ApiError('NOT_FOUND', 'gone', 404), 30_000)).toBe(false);
    expect(taskPollEvery(new ApiError('FORBIDDEN', 'no', 403), 30_000)).toBe(false);
    expect(taskPollEvery(new ApiError('INTERNAL', 'Bad gateway', 502), 30_000)).toBe(30_000);
    expect(taskPollEvery(null, 30_000)).toBe(30_000);
  });
});

describe('a stored image read again (§7.3)', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  /** A reader over scripted answers: each read takes the next answer for its file. */
  const setup = (answers: Record<string, (Blob | ApiError)[]>) => {
    const reads: string[] = [];
    const seen = new Map<string, string | null | undefined>();
    const revoked: string[] = [];
    let made = 0;
    const reader = createTaskImageReader({
      read: (fileId) => {
        reads.push(fileId);
        const next = answers[fileId]?.shift() ?? new ApiError('FILE_SCAN_PENDING', 'scan', 422);
        return next instanceof Blob ? Promise.resolve(next) : Promise.reject(next);
      },
      changed: (fileId, url) => seen.set(fileId, url),
      makeUrl: () => {
        made += 1;
        return `blob:${String(made)}`;
      },
      revokeUrl: (url) => revoked.push(url),
    });
    return { reader, reads, seen, revoked };
  };
  const image = new Blob(['png'], { type: 'image/png' });
  const pending = (): ApiError => new ApiError('FILE_SCAN_PENDING', 'scan', 422);

  it('reads a fresh upload again once its scan is done, and shows it', async () => {
    vi.useFakeTimers();
    const { reader, reads, seen } = setup({ f1: [pending(), image] });
    reader.want(['f1']);
    await vi.advanceTimersByTimeAsync(0);
    expect(seen.get('f1')).toBeNull();
    await vi.advanceTimersByTimeAsync(1_999);
    expect(reads).toEqual(['f1']);
    await vi.advanceTimersByTimeAsync(1);
    expect(reads).toEqual(['f1', 'f1']);
    expect(seen.get('f1')).toBe('blob:1');
  });

  it('waits 2 s, 5 s, 15 s, then 30 s between reads, and stops after ten', async () => {
    vi.useFakeTimers();
    const { reader, reads } = setup({});
    reader.want(['f1']);
    const at: number[] = [];
    let last = 0;
    for (let ms = 0; ms <= 600_000; ms += 1_000) {
      await vi.advanceTimersByTimeAsync(ms === 0 ? 0 : 1_000);
      if (reads.length > last) {
        at.push(ms);
        last = reads.length;
      }
    }
    expect(reads).toHaveLength(TASK_IMAGE_READ_ATTEMPTS);
    expect(at.slice(0, 6)).toEqual([0, 2_000, 7_000, 22_000, 52_000, 82_000]);
  });

  it('takes a 403 or a 404 as final', async () => {
    vi.useFakeTimers();
    const { reader, reads, seen } = setup({
      f1: [new ApiError('EXPORT_FAILED', 'gone', 404)],
      f2: [new ApiError('EXPORT_FAILED', 'not yours', 403)],
    });
    reader.want(['f1', 'f2']);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(reads).toEqual(['f1', 'f2']);
    expect(seen.get('f1')).toBeNull();
    expect(seen.get('f2')).toBeNull();
  });

  it('reads again at once on a click, after the page stopped asking', async () => {
    vi.useFakeTimers();
    const { reader, reads, seen } = setup({ f1: [new ApiError('EXPORT_FAILED', 'x', 404), image] });
    reader.want(['f1']);
    await vi.advanceTimersByTimeAsync(0);
    expect(seen.get('f1')).toBeNull();
    reader.retry('f1');
    // Being read again: drawn as on its way.
    expect(seen.has('f1') && seen.get('f1') === undefined).toBe(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(reads).toEqual(['f1', 'f1']);
    expect(seen.get('f1')).toBe('blob:1');
  });

  it('never reads an image again once it is shown, however often the task is read', async () => {
    vi.useFakeTimers();
    const { reader, reads } = setup({ f1: [image], f2: [image] });
    reader.want(['f1']);
    await vi.advanceTimersByTimeAsync(0);
    reader.want(['f1', 'f2']);
    reader.want(['f1', 'f2']);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(reads).toEqual(['f1', 'f2']);
  });

  it('lets every URL go, and stops waiting, when the page closes', async () => {
    vi.useFakeTimers();
    const { reader, reads, revoked } = setup({ f1: [image], f2: [pending()] });
    reader.want(['f1', 'f2']);
    await vi.advanceTimersByTimeAsync(0);
    reader.dispose();
    expect(revoked).toEqual(['blob:1']);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(reads).toEqual(['f1', 'f2']);
  });
});

describe('a person’s first name (§13.2)', () => {
  it('is the first word of the name', () => {
    expect(firstNameOf('سامي فؤاد')).toBe('سامي');
    expect(firstNameOf('  Sami   Fouad ')).toBe('Sami');
    expect(firstNameOf('هالة')).toBe('هالة');
    expect(firstNameOf('')).toBe('');
    expect(firstNameOf('   ')).toBe('');
  });

  it('keeps «عبد» and «أبو» with the word after them: «عبد الله» is one first name', () => {
    expect(firstNameOf('عبد الله محمد حسن')).toBe('عبد الله');
    expect(firstNameOf('عبد الرحمن علي')).toBe('عبد الرحمن');
    expect(firstNameOf('أبو بكر سالم')).toBe('أبو بكر');
    expect(firstNameOf('ابو العلا محمود')).toBe('ابو العلا');
    // Written with its marks, it is the same word — and comes back as written.
    expect(firstNameOf('عَبْد الله محمد')).toBe('عَبْد الله');
    // Written as one word, it is one word already.
    expect(firstNameOf('عبدالله محمد')).toBe('عبدالله');
    // «عبده» is a name of its own.
    expect(firstNameOf('عبده محمد')).toBe('عبده');
    // Nothing after it: the word alone.
    expect(firstNameOf('عبد')).toBe('عبد');
  });

  it('keeps «الدين», «الله» and «الإسلام» with the word before them', () => {
    expect(firstNameOf('نور الدين أحمد')).toBe('نور الدين');
    expect(firstNameOf('جاد الله فهمي')).toBe('جاد الله');
    expect(firstNameOf('سيف الإسلام كمال')).toBe('سيف الإسلام');
  });

  it('reads only the first words: a father named «عبد الله» or «السيد» is not part of it', () => {
    expect(firstNameOf('محمد عبد الله')).toBe('محمد');
    expect(firstNameOf('محمد السيد علي')).toBe('محمد');
    expect(firstNameOf('أحمد فتح الله')).toBe('أحمد');
  });

  it('does the same in Latin letters, with the article written apart or joined', () => {
    expect(firstNameOf('Abdel Rahman Ali')).toBe('Abdel Rahman');
    expect(firstNameOf('Abd El Rahman Ali')).toBe('Abd El Rahman');
    expect(firstNameOf('Abdul Aziz Fahmy')).toBe('Abdul Aziz');
    expect(firstNameOf('Abu Bakr Salem')).toBe('Abu Bakr');
    expect(firstNameOf('Nour Eldin Ahmed')).toBe('Nour Eldin');
    expect(firstNameOf('Nour El Din Ahmed')).toBe('Nour El Din');
    expect(firstNameOf('Gad Allah Fahmy')).toBe('Gad Allah');
    expect(firstNameOf('Abdelrahman Ali')).toBe('Abdelrahman');
    expect(firstNameOf('Mohamed El Sayed')).toBe('Mohamed');
    expect(firstNameOf('Seif El Islam Kamal')).toBe('Seif El Islam');
    expect(firstNameOf('Seif El-Islam Kamal')).toBe('Seif El-Islam');
  });

  it('a Latin name opening with its article keeps the next word: "El Sayed", never "El"', () => {
    expect(firstNameOf('El Sayed Mohamed')).toBe('El Sayed');
    expect(firstNameOf('Al Amir Fathy')).toBe('Al Amir');
    expect(firstNameOf('el hussein ali')).toBe('el hussein');
    // Nothing after it: the word alone.
    expect(firstNameOf('El')).toBe('El');
  });

  it('a bare "Islam", "Eslam", "Din" or "Deen" second is the father\'s name, not part of the first', () => {
    expect(firstNameOf('Ahmed Islam Mohamed')).toBe('Ahmed');
    expect(firstNameOf('Ahmed Eslam Fahmy')).toBe('Ahmed');
    expect(firstNameOf('Nour Din Ahmed')).toBe('Nour');
    expect(firstNameOf('Karim Deen Ali')).toBe('Karim');
    // With its article, it still closes the first name.
    expect(firstNameOf('Seif Elislam Kamal')).toBe('Seif Elislam');
  });
});

describe('the picker after the IT departments are chosen (§13.1)', () => {
  it('keeps «no IT department chosen» fresh for no time, and a list of people for 30 seconds', () => {
    expect(peopleAnswerStaleMs({ configured: false })).toBe(0);
    expect(peopleAnswerStaleMs({ configured: true })).toBe(PEOPLE_ANSWER_STALE_MS);
    expect(peopleAnswerStaleMs(undefined)).toBe(PEOPLE_ANSWER_STALE_MS);
    expect(PEOPLE_ANSWER_STALE_MS).toBe(30_000);
  });

  it('reads whom a NOT_IT_STAFF refusal names, and nothing from any other refusal', () => {
    const refused = new ApiError(ErrorCodes.IT_EMPLOYEE_TASK_NOT_IT_STAFF, 'not IT staff', 422, [
      { field: 'assigneeUserIds', code: ErrorCodes.IT_EMPLOYEE_TASK_NOT_IT_STAFF, message: 'u-2' },
      { field: 'assigneeUserIds', code: ErrorCodes.IT_EMPLOYEE_TASK_NOT_IT_STAFF, message: 'u-5' },
      { field: 'title', code: 'OTHER', message: 'u-9' },
    ]);
    expect(notItStaffIds(refused)).toEqual(['u-2', 'u-5']);
    expect(notItStaffIds(new ApiError(ErrorCodes.IT_EMPLOYEE_TASK_NOT_IT_STAFF, 'x', 422))).toEqual(
      [],
    );
    const other = new ApiError(ErrorCodes.IT_EMPLOYEE_TASK_NOT_ASSIGNABLE, 'x', 422, [
      { field: 'assigneeUserIds', code: 'X', message: 'u-2' },
    ]);
    expect(notItStaffIds(other)).toEqual([]);
    expect(notItStaffIds(new TypeError('Failed to fetch'))).toEqual([]);
  });
});

describe('a person’s photo, kept for the session (§13.2)', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  const photo = new Blob([new Uint8Array(4)], { type: 'image/png' });
  const gone = (): ApiError => new ApiError('EXPORT_FAILED', 'export failed', 404);
  const down = (): ApiError => new ApiError('EXPORT_FAILED', 'export failed', 502);

  /** A cache over scripted answers: each read of a person takes the next one. */
  const setup = (answers: Record<string, (Blob | Error | null)[]>) => {
    const reads: string[] = [];
    const made: string[] = [];
    const revoked: string[] = [];
    const waiting = new Map<string, (blob: Blob) => void>();
    const photos = createPersonPhotoCache({
      read: (userId) => {
        reads.push(userId);
        const next = answers[userId]?.shift();
        if (next === undefined) {
          return new Promise<Blob>((resolve) => waiting.set(userId, resolve));
        }
        return next instanceof Error ? Promise.reject(next) : Promise.resolve(next ?? null);
      },
      makeUrl: () => {
        const url = `blob:${String(made.length + 1)}`;
        made.push(url);
        return url;
      },
      revokeUrl: (url) => revoked.push(url),
    });
    return { photos, reads, made, revoked, waiting };
  };
  const settle = async (): Promise<void> => {
    for (let i = 0; i < 5; i += 1) await Promise.resolve();
  };

  it('reads a person once, and shows the same URL to every face of them', async () => {
    const { photos, reads } = setup({ u1: [photo] });
    const heard: string[] = [];
    photos.subscribe('u1', () => heard.push('a'));
    photos.subscribe('u1', () => heard.push('b'));
    expect(photos.url('u1')).toBeNull();
    photos.want('u1');
    photos.want('u1');
    await settle();
    photos.want('u1');
    photos.pageView();
    photos.want('u1');
    await settle();
    expect(reads).toEqual(['u1']);
    expect(photos.url('u1')).toBe('blob:1');
    expect(heard).toEqual(['a', 'b']);
  });

  it('shares one read between faces asking while it is on its way', async () => {
    const { photos, reads, waiting } = setup({});
    photos.want('u1');
    photos.want('u1');
    photos.pageView();
    photos.want('u1');
    await settle();
    expect(reads).toEqual(['u1']);
    waiting.get('u1')?.(photo);
    await settle();
    expect(photos.url('u1')).toBe('blob:1');
  });

  it('remembers no photo (the route’s 204, read as null) for the session — no URL, never read again', async () => {
    const { photos, reads, made } = setup({ u1: [null] });
    const heard: string[] = [];
    photos.subscribe('u1', () => heard.push('told'));
    photos.want('u1');
    await settle();
    expect(photos.url('u1')).toBeNull();
    expect(heard).toEqual(['told']);
    photos.pageView();
    photos.want('u1');
    photos.pageView();
    await settle();
    expect(reads).toEqual(['u1']);
    expect(made).toEqual([]);
  });

  it('remembers a 404 as «no photo» for the session — never read again, not on a later view', async () => {
    const { photos, reads } = setup({ u1: [gone()] });
    photos.subscribe('u1', () => undefined);
    photos.want('u1');
    await settle();
    expect(photos.url('u1')).toBeNull();
    photos.pageView();
    photos.want('u1');
    photos.pageView();
    await settle();
    expect(reads).toEqual(['u1']);
  });

  it('shows the initials after any other failure, and reads once more on the next page view only', async () => {
    const { photos, reads } = setup({ u1: [down(), new TypeError('Failed to fetch'), photo] });
    photos.subscribe('u1', () => undefined);
    photos.want('u1');
    await settle();
    expect(photos.url('u1')).toBeNull();
    // The same page view: not asked again, however often a face asks.
    photos.want('u1');
    photos.want('u1');
    await settle();
    expect(reads).toEqual(['u1']);
    // The next page view: once more — and failing again, it waits for the view after.
    photos.pageView();
    await settle();
    photos.want('u1');
    await settle();
    expect(reads).toEqual(['u1', 'u1']);
    expect(photos.url('u1')).toBeNull();
    photos.pageView();
    await settle();
    expect(reads).toEqual(['u1', 'u1', 'u1']);
    expect(photos.url('u1')).toBe('blob:1');
  });

  it('reads a failed person again when a face of them first appears on a later page view', async () => {
    const { photos, reads } = setup({ u1: [down(), photo] });
    const off = photos.subscribe('u1', () => undefined);
    photos.want('u1');
    await settle();
    off();
    // Nobody shows them as the next page opens…
    photos.pageView();
    await settle();
    expect(reads).toEqual(['u1']);
    // …until a face of them is drawn on it.
    photos.want('u1');
    await settle();
    expect(reads).toEqual(['u1', 'u1']);
    expect(photos.url('u1')).toBe('blob:1');
  });

  it('lets every URL go at sign-out, and makes none for a read that lands after it', async () => {
    const { photos, made, revoked, waiting } = setup({ u1: [photo] });
    photos.want('u1');
    photos.want('u2');
    await settle();
    photos.dispose();
    expect(revoked).toEqual(['blob:1']);
    waiting.get('u2')?.(photo);
    await settle();
    expect(made).toEqual(['blob:1']);
    expect(photos.url('u1')).toBeNull();
    expect(photos.url('u2')).toBeNull();
  });

  it('keeps one cache per signed-in account, let go once the store names another or nobody', async () => {
    const caches: ReturnType<typeof setup>[] = [];
    const session = createPersonPhotoSession(() => {
      const made = setup({ u1: [photo], u2: [photo] });
      caches.push(made);
      return made.photos;
    });
    const first = session.of('me');
    expect(session.of('me')).toBe(first);
    first.want('u1');
    await settle();
    // A dispatch that keeps the account changes nothing.
    session.signedInAs('me');
    expect(caches[0]?.revoked).toEqual([]);
    // Signed out: every URL goes.
    session.signedInAs(null);
    expect(caches[0]?.revoked).toEqual(['blob:1']);
    // The next account starts afresh.
    const second = session.of('other');
    expect(second).not.toBe(first);
    expect(second.url('u1')).toBeNull();
    // Another account signs in over this one: its URLs go too.
    second.want('u2');
    await settle();
    session.signedInAs('third');
    expect(caches[1]?.revoked).toEqual(['blob:1']);
  });

  it('tells the account’s cache of a page view, and does nothing with none', async () => {
    const made = setup({ u1: [down(), photo] });
    const session = createPersonPhotoSession(() => made.photos);
    session.pageView();
    const photos = session.of('me');
    photos.subscribe('u1', () => undefined);
    photos.want('u1');
    await settle();
    session.pageView();
    await settle();
    expect(made.reads).toEqual(['u1', 'u1']);
  });
});

describe('the zoom of the full-size view (§13.3)', () => {
  /** A 1000×500 view; the image fitted at 800×400, centred. */
  const BOX: ZoomBox = { view: { width: 1000, height: 400 }, image: { width: 800, height: 400 } };
  const close = (actual: number, expected: number): void => {
    expect(actual).toBeCloseTo(expected, 6);
  };

  it('keeps the zoom between 100% and 800%', () => {
    expect(clampZoomScale(0.5)).toBe(1);
    expect(clampZoomScale(3)).toBe(3);
    expect(clampZoomScale(20)).toBe(ZOOM_MAX);
    expect(clampZoomScale(Number.NaN)).toBe(1);
    expect(zoomPercent({ scale: 1.5, x: 0, y: 0 })).toBe(150);
    expect(zoomPercent({ scale: 99, x: 0, y: 0 })).toBe(800);
    expect(zoomAt(ZOOM_FIT, 0.2, { x: 0, y: 0 }, BOX)).toEqual(ZOOM_FIT);
    expect(zoomAt(ZOOM_FIT, 50, { x: 0, y: 0 }, BOX).scale).toBe(ZOOM_MAX);
  });

  it('zooms around a point: the part of the image under it stays under it', () => {
    const at = { x: 200, y: -100 };
    const view = zoomAt(ZOOM_FIT, 2, at, BOX);
    expect(view.scale).toBe(2);
    // The image point under `at` was (at - 0) / 1; at 200% it is drawn at 2·200 + x.
    close(2 * at.x + view.x, at.x);
    close(2 * at.y + view.y, at.y);
    // And again from there, to 400%.
    const more = zoomAt(view, 4, at, BOX);
    close((at.x - more.x) / 4, (at.x - view.x) / 2);
    close((at.y - more.y) / 4, (at.y - view.y) / 2);
  });

  it('never lets the image leave the view: it covers it where larger, and stays centred where not', () => {
    // At 100% nothing moves.
    expect(clampZoomPan({ scale: 1, x: 300, y: -50 }, BOX)).toEqual(ZOOM_FIT);
    // At 200% the image is 1600×800 in a 1000×400 view: 300 and 200 of room each way.
    expect(clampZoomPan({ scale: 2, x: 5000, y: -5000 }, BOX)).toEqual({
      scale: 2,
      x: 300,
      y: -200,
    });
    expect(clampZoomPan({ scale: 2, x: -120, y: 80 }, BOX)).toEqual({ scale: 2, x: -120, y: 80 });
    // At 120% the image is 960 wide in a 1000 view: centred across, free to move only up and down.
    const narrow = clampZoomPan({ scale: 1.2, x: 30, y: 30 }, BOX);
    expect(narrow.x).toBe(0);
    close(narrow.y, 30);
    // A zoom out pulls a moved image back inside.
    const out = zoomAt({ scale: 4, x: 1200, y: 600 }, 1.5, { x: 0, y: 0 }, BOX);
    expect(Math.abs(out.x)).toBeLessThanOrEqual((800 * 1.5 - 1000) / 2);
    expect(Math.abs(out.y)).toBeLessThanOrEqual((400 * 1.5 - 400) / 2);
  });

  it('back at 100% the image is fitted again, though the sizes measured round apart', () => {
    // A phone: the view box is 198.75 px tall, the fitted image's height rounds to 199.
    const phone: ZoomBox = {
      view: { width: 342, height: 198.75 },
      image: { width: 342, height: 199 },
    };
    const zoomed = zoomAt(ZOOM_FIT, 2, { x: 40, y: 60 }, phone);
    expect(zoomed.y).not.toBe(0);
    // The wheel back to 100%, around another point: exactly the fit, so «ملاءمة الشاشة» is off.
    expect(zoomAt(zoomed, 1, { x: -20, y: 10 }, phone)).toEqual(ZOOM_FIT);
    // Under half a pixel of room is no room, at any zoom.
    expect(clampZoomPan({ scale: 1.001, x: 3, y: 3 }, phone)).toEqual({ scale: 1.001, x: 0, y: 0 });
  });

  it('moves a zoomed image by a drag or an arrow, as far as it allows', () => {
    const zoomed = { scale: 2, x: 0, y: 0 };
    expect(panZoom(zoomed, 100, -50, BOX)).toEqual({ scale: 2, x: 100, y: -50 });
    expect(panZoom(zoomed, 900, -900, BOX)).toEqual({ scale: 2, x: 300, y: -200 });
    expect(panZoom(ZOOM_FIT, 100, 100, BOX)).toEqual(ZOOM_FIT);
  });

  it('toggles 200% at the point of a double click or tap, and back to 100% from any zoom', () => {
    const at = { x: -100, y: 50 };
    const in2 = toggleZoom(ZOOM_FIT, at, BOX);
    expect(in2.scale).toBe(2);
    close(2 * at.x + in2.x, at.x);
    expect(toggleZoom(in2, at, BOX)).toEqual(ZOOM_FIT);
    expect(toggleZoom({ scale: 5, x: 10, y: 10 }, at, BOX)).toEqual(ZOOM_FIT);
  });

  it('pinches: the zoom follows the fingers’ spread, and the point between them stays between them', () => {
    const pinch = { start: ZOOM_FIT, a: { x: -50, y: 0 }, b: { x: 50, y: 0 } };
    // Spread to twice the distance, without moving: 200% about their midpoint.
    expect(pinchZoom(pinch, { x: -100, y: 0 }, { x: 100, y: 0 }, BOX)).toEqual({
      scale: 2,
      x: 0,
      y: 0,
    });
    // Spread and moved right by 40: the image moves with the fingers.
    const moved = pinchZoom(pinch, { x: -60, y: 0 }, { x: 140, y: 0 }, BOX);
    expect(moved.scale).toBe(2);
    close(moved.x, 40);
    // Pinched in below 100%: held at 100%, centred.
    expect(pinchZoom(pinch, { x: -10, y: 0 }, { x: 10, y: 0 }, BOX)).toEqual(ZOOM_FIT);
    // Past 800%: held there.
    expect(pinchZoom(pinch, { x: -1000, y: 0 }, { x: 1000, y: 0 }, BOX).scale).toBe(ZOOM_MAX);
    // Two fingers on one spot cannot divide by nothing.
    const still = { start: ZOOM_FIT, a: { x: 0, y: 0 }, b: { x: 0, y: 0 } };
    expect(pinchZoom(still, { x: 5, y: 0 }, { x: 5, y: 0 }, BOX)).toEqual(ZOOM_FIT);
  });

  it('zooms in as the wheel turns up, and out as it turns down', () => {
    expect(wheelZoomFactor(-100)).toBeGreaterThan(1);
    expect(wheelZoomFactor(100)).toBeLessThan(1);
    expect(wheelZoomFactor(0)).toBe(1);
    // Lines and pages count as pixels; a huge turn is bounded.
    expect(wheelZoomFactor(-3, 1)).toBeCloseTo(wheelZoomFactor(-48), 10);
    expect(wheelZoomFactor(-100_000)).toBeCloseTo(wheelZoomFactor(-400), 10);
  });

  it('tells a double tap from two taps apart in time or place', () => {
    const first = { x: 10, y: 10, at: 1000 };
    expect(isDoubleTap(null, first)).toBe(false);
    expect(isDoubleTap(first, { x: 20, y: 15, at: 1000 + DOUBLE_TAP_MS })).toBe(true);
    expect(isDoubleTap(first, { x: 20, y: 15, at: 1001 + DOUBLE_TAP_MS })).toBe(false);
    expect(isDoubleTap(first, { x: 80, y: 10, at: 1100 })).toBe(false);
  });

  it('answers the keys: + and − zoom, 0 fits, the arrows move; any other key is left alone', () => {
    expect(zoomKeyAction('+')).toEqual({ kind: 'zoom', factor: ZOOM_STEP });
    expect(zoomKeyAction('=')).toEqual({ kind: 'zoom', factor: ZOOM_STEP });
    expect(zoomKeyAction('-')).toEqual({ kind: 'zoom', factor: 1 / ZOOM_STEP });
    expect(zoomKeyAction('−')).toEqual({ kind: 'zoom', factor: 1 / ZOOM_STEP });
    expect(zoomKeyAction('0')).toEqual({ kind: 'fit' });
    expect(zoomKeyAction('ArrowRight')).toEqual({ kind: 'pan', x: -1, y: 0 });
    expect(zoomKeyAction('ArrowLeft')).toEqual({ kind: 'pan', x: 1, y: 0 });
    expect(zoomKeyAction('ArrowUp')).toEqual({ kind: 'pan', x: 0, y: 1 });
    expect(zoomKeyAction('ArrowDown')).toEqual({ kind: 'pan', x: 0, y: -1 });
    expect(zoomKeyAction('Escape')).toBeNull();
    expect(zoomKeyAction('a')).toBeNull();
  });
});
