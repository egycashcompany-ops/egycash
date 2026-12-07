// «مهمات الموظفين» — the board's and the task page's rules (docs/12-planning/it-employee-tasks-design.md
// §3.2, §3.3, §7.3, §7.4): the columns; every column drop for an assignee, a manager and a reader;
// the next-step button; the drag's carry; the views; and the image rule (PNG and WebP up to 3 MB
// kept, JPEG redrawn, over 3 MB redrawn, undecodable refused) and the one-at-a-time upload.
import { describe, expect, it } from 'vitest';
import {
  IT_EMPLOYEE_TASK_STATUSES,
  type ItEmployeeTaskAbilitiesDto,
  type ItEmployeeTaskCardDto,
  type ItEmployeeTaskStatus,
  type ItEmployeeTaskStep,
} from '@ecms/contracts';
import { ApiError } from '../../../shared/lib/api-client';
import {
  BOARD_COLUMNS,
  TASK_DRAG_TYPE,
  TASK_IMAGE_KEEP_MAX_BYTES,
  TASK_IMAGE_MAX_BYTES,
  acceptsTaskDragOver,
  beginTaskDrag,
  boardColumns,
  boardFilterOptions,
  boardQuery,
  cardsByColumn,
  columnFromMark,
  defaultView,
  droppedTask,
  initialsOf,
  isOverdue,
  nextStepFor,
  offeredViews,
  prepareTaskImage,
  readView,
  resolveTaskDrop,
  stepChoices,
  stepNeedsDialog,
  takeImageFiles,
  taskImageFileName,
  taskImageRoute,
  uploadTaskImagesInOrder,
  waitsOnOthers,
  withinUploadWindow,
  type TaskDrop,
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
