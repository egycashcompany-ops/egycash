// «مهمات الموظفين» — how the dialog, the comment box and the images use the rules
// `lib/employee-tasks.spec.ts` proves (docs/12-planning/it-employee-tasks-design.md §3.5, §5.4, §7.3).
// The web suite runs no DOM (`vitest.config.ts`): a hook's effects and a click cannot run here, so
// the wiring is pinned in source, as `fp-sync-button.spec.tsx` pins its own.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const HERE = dirname(fileURLToPath(import.meta.url));
/** Source with comments stripped and whitespace collapsed: prose satisfies no rule here. */
const source = (file: string): string =>
  readFileSync(join(HERE, file), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//gu, '')
    .replace(/\{\/\*[\s\S]*?\*\/\}/gu, '')
    .split('\n')
    .filter((line) => !line.trim().startsWith('//'))
    .join('\n')
    .replace(/\s+/gu, ' ');

/** The text from `start` to the first `end` after it. */
const between = (text: string, start: string, end: string): string => {
  const from = text.indexOf(start);
  expect(from, start).toBeGreaterThan(-1);
  const to = text.indexOf(end, from + start.length);
  expect(to, end).toBeGreaterThan(-1);
  return text.slice(from, to);
};

describe('the create and edit dialog', () => {
  const dialog = source('EmployeeTaskDialog.tsx');

  it('rebases the form on the fresh task after a stale edit, before comparing with it', () => {
    const stale = between(
      dialog,
      "error.code === 'STALE_DOCUMENT'",
      "toast.warning(t('it.employeeTasks.stale'))",
    );
    expect(stale).toContain('setForm((typed) => rebaseTaskEdit(opened, typed, now));');
    expect(stale.indexOf('rebaseTaskEdit')).toBeLessThan(stale.indexOf('setOpened(now)'));
  });

  it('holds back a file let go outside its drop zone while it is open', () => {
    expect(dialog).toContain(
      'useEffect(() => (open ? ignoreFileDrops(window) : undefined), [open]);',
    );
  });
});

describe('the comment box', () => {
  const composer = source('EmployeeTaskComposer.tsx');

  const sending = 'const sending = comment.isPending || uploading || posting;';
  const busy = 'const busy = sending || images.preparing;';

  it('takes no pick, drop or paste while a comment or its images are on their way', () => {
    // A pick still being drawn small holds nothing back: a paste then would fall to the field's own
    // paste — an image's address typed into the comment, or the image lost without a word.
    expect(composer).toContain(sending);
    expect(composer.indexOf(sending)).toBeLessThan(composer.indexOf('useImageDropAndPaste('));
    const hook = between(composer, 'useImageDropAndPaste(', ');');
    expect(hook).toContain('!closed && leftover === null && task.abilities.comment && !sending');
    expect(between(composer, '<ImagePickButton', '/>')).toContain('disabled={sending ||');
  });

  it('takes no typing while a comment or its images are on their way, and no Ctrl+Enter while busy', () => {
    // Typing goes on while a pick is drawn small: a disabled box would drop the keys and its focus.
    const textarea = between(composer, '<Textarea', '/>');
    expect(textarea).toContain('disabled={leftover !== null || sending}');
    expect(textarea).not.toContain('busy');
    expect(composer).toContain(busy);
    expect(between(composer, 'const post = async', 'try {')).toContain(
      "if (text === '' || busy) return;",
    );
  });

  it('sends exactly the images the comment was posted with, and clears only those', () => {
    expect(composer).toContain('images.send(task.id, commentId, toSend)');
    expect(between(composer, 'const post = async', 'try {')).toContain(
      "const attached = images.items.filter((image) => image.state === 'ready');",
    );
    expect(composer).toContain('for (const clientFileId of imageIds) images.remove(clientFileId);');
    expect(composer).not.toContain('images.clear()');
  });

  it('holds back a file let go outside it while it is on the page', () => {
    expect(composer).toContain('useEffect(() => ignoreFileDrops(window), []);');
  });
});

describe('the images on their way', () => {
  const images = source('EmployeeTaskImages.tsx');

  it('makes no preview for a pick that settles after the box is gone', () => {
    expect(images).toContain('live: () => mounted.current,');
    const unmount = between(images, 'mounted.current = true; return () => {', '}, []);');
    expect(unmount).toContain('mounted.current = false;');
  });

  it('leaves text with a picture beside it to a text field’s own paste', () => {
    expect(between(images, 'onPaste: (event) => {', 'onFiles(files);')).toContain(
      'pastedImages(event.clipboardData, event.target)',
    );
  });
});

describe('the board', () => {
  const board = source('../pages/EmployeeTasksPage.tsx');

  it('keeps the search box as typed — only the query sent is cut — so the box and the address agree', () => {
    // A box that differs from the address — cut to 100, or blanks dropped — differs forever, and
    // each debounce pushes the address again.
    const search = between(board, '<SearchInput', '/>');
    expect(search).toContain("onChange={(value) => patch({ q: value === '' ? null : value })}");
    expect(search).not.toContain('slice');
    expect(search).not.toContain('trim');
  });
});

describe('the task and its thread', () => {
  const api = source('../api/employee-tasks-api.ts');

  it('stop asking for a task lost to the reader — on a timer, on focus, on reconnecting', () => {
    // The task keeps its loss, found beside its query.
    const task = between(api, 'queryKey: employeeTaskKeys.task(id),', '});');
    expect(task).toContain(
      'queryFn: () => keepTaskLoss( () => getEmployeeTask(id), () => qc.getQueryCache().find({ queryKey: employeeTaskKeys.task(id), exact: true }), ),',
    );
    expect(task).toContain(
      'refetchInterval: (query) => taskPollEvery(query.state.error, EMPLOYEE_TASKS_POLL_MS)',
    );
    expect(task).toContain('refetchOnWindowFocus: (query) => !taskReadIsLost(query.state.error)');
    expect(task).toContain('refetchOnReconnect: (query) => !taskReadIsLost(query.state.error)');
  });

  it('keep the thread polling: it keeps no loss, so a passing refusal mends itself', () => {
    const thread = between(api, 'queryKey: employeeTaskKeys.thread(id),', '});');
    expect(thread).toContain('queryFn: () => getEmployeeTaskThread(id),');
    expect(thread).toContain('refetchInterval: EMPLOYEE_TASKS_POLL_MS,');
    expect(thread).toContain('refetchOnWindowFocus: true,');
    expect(thread).not.toContain('taskPollEvery');
    expect(thread).not.toContain('keepTaskLoss');
  });
});

describe('the task page', () => {
  const page = source('../pages/EmployeeTaskPage.tsx');

  it('keeps a lost task off the page; a lost thread asks for the task at once', () => {
    expect(page).toContain('if (task.data === undefined || taskReadIsLost(task.error)) {');
    expect(page).toContain('const threadLost = taskReadIsLost(thread.error);');
    expect(between(page, 'useEffect(() => {', '}, [threadLost, refetchTask]);')).toContain(
      'if (threadLost) void refetchTask();',
    );
  });

  it('sends the post’s images one send after another on one lock, and only those still in the box', () => {
    expect(page).toContain('const [postSends, setPostSends] = useState(0);');
    expect(page).toContain('const uploadingPost = postSends > 0;');
    expect(page.split('setPostSends((n) => n + 1);').length - 1).toBe(2);
    expect(page.split('setPostSends((n) => n - 1);').length - 1).toBe(2);
    expect(page).not.toContain('setUploadingPost');
    expect(between(page, 'loading={uploadingPost}', 'data-retry-images=""')).toContain(
      'disabled={postImages.preparing}',
    );
    expect(between(source('EmployeeTaskImages.tsx'), 'const toSend =', ';')).toContain(
      'only?.filter((image) => itemsRef.current.some((item) => item.clientFileId === image.clientFileId),',
    );
  });
});

describe('the images in a box', () => {
  const images = source('EmployeeTaskImages.tsx');

  it('keep one source for the cap: every change writes the ref and hands React the same list', () => {
    // A settled pick's reservation is gone before React draws it: a paste in between must still
    // count it, and no render may put back a list it has not caught up with.
    expect(images).toContain(
      'const commit = useCallback((next: (now: PendingImage[]) => PendingImage[]): void => { itemsRef.current = next(itemsRef.current); setItems(itemsRef.current); }, []);',
    );
    expect(images).not.toContain('itemsRef.current = items;');
    // `commit` is the only writer of the list.
    expect(images.split('setItems(').length - 1).toBe(1);
    expect(images.split('itemsRef.current =').length - 1).toBe(1);
    expect(images).toContain('commit((now) => [...now, item]);');
    expect(images).toContain(
      'commit((now) => now.filter((item) => item.clientFileId !== clientFileId));',
    );
    expect(images).toContain('commit(() => []);');
  });
});

describe('what the browser check found', () => {
  const images = source('EmployeeTaskImages.tsx');

  it('fits the full-size image inside the dialog’s body (70vh, less its padding)', () => {
    expect(images).toContain('max-h-[calc(70vh-2rem)]');
    expect(images).not.toContain('max-h-[75vh]');
  });

  it('locks the removal of images on their way, in every box', () => {
    expect(source('EmployeeTaskComposer.tsx')).toContain(
      '<PendingImageList images={images.items} onRemove={images.remove} locked={sending} />',
    );
    const dialog = source('EmployeeTaskDialog.tsx');
    expect(dialog).toContain(
      '<PendingImageList images={images.items} onRemove={images.remove} locked />',
    );
    expect(dialog).toContain('locked={create.isPending || update.isPending}');
    expect(source('../pages/EmployeeTaskPage.tsx')).toContain('locked={uploadingPost}');
  });

  it('names the program search box', () => {
    const picker = between(source('SoftwareProductPicker.tsx'), '<SearchInput', '/>');
    expect(picker).toContain("ariaLabel={ariaLabel ?? t('it.software.pickerPlaceholder')}");
    expect(picker).not.toContain('aria-label=');
  });

  it('says a lost task once, on the page: the global handler adds no toast for it', () => {
    const api = source('../api/employee-tasks-api.ts');
    expect(api.split('meta: { pageShows: taskReadIsLost },').length - 1).toBe(2);
  });
});

describe('what the browser re-check found', () => {
  it('locks the comment box from the very frame of the press', () => {
    const composer = source('EmployeeTaskComposer.tsx');
    expect(composer).toContain('const sending = comment.isPending || uploading || posting;');
    const post = between(composer, 'const post = async', 'return (');
    expect(post.indexOf('setPosting(true);')).toBeGreaterThan(-1);
    expect(post.indexOf('setPosting(true);')).toBeLessThan(
      post.indexOf('await comment.mutateAsync'),
    );
    expect(post).toContain('} finally { setPosting(false); }');
  });
});

// ── After go-live (§13) ───────────────────────────────────────────────────────────────────────

describe('the people’s photos (§13.2)', () => {
  const face = source('PersonFace.tsx');

  it('reads each photo through the token, into one cache for the session', () => {
    expect(face).toContain(
      'const photoSession = createPersonPhotoSession(() => createPersonPhotoCache({ read: fetchEmployeeTaskPersonPhoto }), );',
    );
    const hook = between(face, 'export const usePersonPhoto =', 'return url; };');
    expect(hook).toContain('const photos = photosOf(owner);');
    expect(hook).toContain('useSyncExternalStore(subscribe, current, current)');
    expect(hook).toContain('if (userId !== null) photos.want(userId);');
  });

  it('lets every URL go at sign-out, whichever way the account leaves the store', () => {
    // Every sign-out — the button, the inactivity countdown, a session lost — dispatches
    // `signedOut()`; another sign-in changes the account. Either way the store's account changes.
    expect(between(face, 'const photosOf =', 'return photoSession.of(owner); };')).toContain(
      'store.subscribe(() => photoSession.signedInAs(store.getState().auth.me?.id ?? null));',
    );
  });

  it('counts a page view on the board, and on each task page opened', () => {
    expect(face).toContain(
      'export const usePersonPhotoPageView = (page: string): void => { useEffect(() => { photoSession.pageView(); }, [page]); };',
    );
    expect(source('../pages/EmployeeTasksPage.tsx')).toContain("usePersonPhotoPageView('board');");
    expect(source('../pages/EmployeeTaskPage.tsx')).toContain(
      'usePersonPhotoPageView(`task:${id}`);',
    );
  });

  it('draws every person’s round icon from the photo — the card, the task page, the thread, the picker', () => {
    const card = source('EmployeeTaskCard.tsx');
    expect(card).toContain('<PersonFace userId={assignee.userId} name={name}');
    expect(card).toContain('{firstNameOf(name)}');
    expect(card).toContain('card.assignees.slice(0, CARD_FACES)');
    expect(card).toContain('export const CARD_FACES = 3;');
    const page = source('../pages/EmployeeTaskPage.tsx');
    expect(page).toContain('<PersonFace userId={task.createdBy.userId} name={creator}');
    expect(page).toContain('<PersonFace userId={assignee.userId} name={name}');
    expect(source('EmployeeTaskThread.tsx')).toContain(
      '<PersonFace userId={entry.actor?.userId ?? null} name={author}',
    );
    expect(source('TaskPeoplePicker.tsx')).toContain(
      '<PersonFace userId={person.userId} name={personName(person.name, locale)}',
    );
    // No face is drawn from the initials alone any more.
    for (const file of [
      'EmployeeTaskCard.tsx',
      'EmployeeTaskThread.tsx',
      'TaskPeoplePicker.tsx',
      '../pages/EmployeeTaskPage.tsx',
    ]) {
      expect(source(file), file).not.toContain('initialsOf(');
    }
  });
});

describe('the zoom of the full-size view (§13.3)', () => {
  const images = source('EmployeeTaskImages.tsx');
  const viewer = between(images, 'export const FullSizeImage =', 'export type PendingImageState');

  it('opens each image at 100%: the view is keyed by the image', () => {
    expect(images).toContain("<FullSizeImage key={zoomed ?? ''}");
    expect(viewer).toContain('useState<ZoomView>(ZOOM_FIT)');
  });

  it('zooms with the wheel around the pointer, on a listener that is not passive', () => {
    const wheel = between(viewer, 'const onWheel = (event: WheelEvent): void => {', '};');
    expect(wheel).toContain('event.preventDefault();');
    expect(wheel).toContain('const at = pointIn(event.clientX, event.clientY);');
    expect(wheel).toContain('wheelZoomFactor(event.deltaY, event.deltaMode)');
    expect(viewer).toContain("box.addEventListener('wheel', onWheel, { passive: false });");
    expect(viewer).toContain("box.removeEventListener('wheel', onWheel)");
  });

  it('follows the pointers: captured, one drags, two pinch, a touch double tap toggles', () => {
    expect(viewer).toContain('event.currentTarget.setPointerCapture(event.pointerId);');
    expect(viewer).toContain('onPointerDown={onPointerDown}');
    expect(viewer).toContain('onPointerMove={onPointerMove}');
    expect(viewer).toContain('onPointerUp={onPointerEnd}');
    expect(viewer).toContain('onPointerCancel={onPointerEnd}');
    expect(viewer).toContain("gesture.current = { kind: 'pinch', pinch: { start, a, b } };");
    expect(viewer).toContain('change((_, box) => pinchZoom(now.pinch, a, b, box));');
    expect(viewer).toContain('change((_, box) => panZoom(now.start, dx, dy, box));');
    expect(viewer).toContain('if (isDoubleTap(lastTap.current, tap)) {');
    expect(between(viewer, 'onDoubleClick={(event) => {', '}}')).toContain(
      'change((now, box) => toggleZoom(now, at, box));',
    );
  });

  it('takes the keys while open — but not from a field, nor with Ctrl, Alt or ⌘', () => {
    const keys = between(viewer, 'const onKey = (event: KeyboardEvent): void => {', '};');
    expect(keys).toContain('const action = zoomKeyAction(event.key);');
    expect(keys).toContain('if (isTextField(event.target)) return;');
    expect(keys).toContain('event.ctrlKey || event.metaKey || event.altKey');
    expect(viewer).toContain("document.addEventListener('keydown', onKey);");
  });

  it('gives the browser no gesture of its own over the image: `touch-action: none`', () => {
    expect(between(viewer, 'data-zoom-area=""', '>')).toContain('touch-none');
    expect(viewer).toContain('draggable={false}');
  });
});

describe('the picker once the IT departments change (§13.1)', () => {
  const card = source('TechnicianDepartmentsCard.tsx');
  const api = source('../api/employee-tasks-api.ts');

  it('asks every search again when «فنيو الدعم الفني» is saved', () => {
    expect(card).toContain("import { employeeTaskKeys } from '../api/employee-tasks-api';");
    expect(between(card, 'const save = useSetSetting(() => {', 'const stored =')).toContain(
      'void qc.invalidateQueries({ queryKey: employeeTaskKeys.peopleAll });',
    );
    expect(api).toContain("peopleAll: [...KEY, 'people'] as const,");
  });

  it('keeps «no IT department chosen» fresh for no time', () => {
    const people = between(api, 'export const useEmployeeTaskPeople', '});');
    expect(people).toContain('staleTime: (query) => peopleAnswerStaleMs(query.state.data),');
  });
});

describe('who the dialog offers', () => {
  const dialog = source('EmployeeTaskDialog.tsx');
  const picker = source('TaskPeoplePicker.tsx');

  it('offers the reader to themselves at create and on a task they gave, never on another’s (§14)', () => {
    expect(dialog).toContain('const me = useAppSelector((state) => state.auth.me?.id ?? null);');
    expect(between(dialog, '<TaskPeoplePicker', '/>')).toContain(
      'offerSelf={task === null || task.createdBy.userId === me}',
    );
    expect(between(picker, '<TaskPeopleResults', '/>')).toContain('offerSelf={offerSelf}');
  });
});

describe('a save refused in the dialog', () => {
  const dialog = source('EmployeeTaskDialog.tsx');

  it('says the reason beneath a short title, and names who is not IT staff', () => {
    const say = between(dialog, 'const sayNotSaved = (error: unknown): void => {', '};');
    expect(say).toContain('notItStaffIds(error)');
    expect(say).toContain("toast.error( t('it.employeeTasks.dialog.notSaved'),");
    expect(say).toContain("t('it.employeeTasks.dialog.notItStaff', {");
    expect(say).toContain('const reason = errorMessage(error, locale);');
    // Both saves use it, and no refusal is the title alone any more.
    expect(dialog.split('sayNotSaved(error);').length - 1).toBe(2);
    expect(dialog).not.toContain('toast.error(errorMessage(error, locale));');
  });

  it('never calls a save that met no answer «not saved» — a warning, and the board read again', () => {
    // ADR-044 decision 2: the request had left, so the task may exist.
    const unknown = between(
      dialog,
      'const sayNotSaved = (error: unknown): void => {',
      'const names',
    );
    expect(unknown).toContain("if (unansweredAs(error) === 'outcomeUnknown') {");
    expect(unknown).toContain(
      "toast.warning(t('it.employeeTasks.dialog.noAnswer'), errorMessage(error, locale));",
    );
    expect(unknown).not.toContain('notSaved');
    const api = source('../api/employee-tasks-api.ts');
    expect(between(api, 'const readAgainWhenUnknown', 'export const')).toContain(
      "if (unansweredAs(error) === 'outcomeUnknown') refresh();",
    );
    for (const hook of [
      'export const useCreateEmployeeTask',
      'export const useUpdateEmployeeTask',
    ]) {
      expect(between(api, hook, '});'), hook).toContain('onError: readAgainWhenUnknown(refresh),');
    }
  });
});
