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

  const sending = 'const sending = comment.isPending || uploading;';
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

  it('stop asking once the task is lost to the reader — on a timer, on focus, on reconnecting', () => {
    for (const [read, key] of [
      ['getEmployeeTask(id)', 'employeeTaskKeys.task(id)'],
      ['getEmployeeTaskThread(id)', 'employeeTaskKeys.thread(id)'],
    ] as const) {
      const options = between(api, `queryKey: ${key},`, '});');
      // The loss is kept with the query: a later failure of another kind fails as the loss.
      expect(options).toContain(
        `queryFn: () => keepTaskLoss( () => ${read}, () => qc.getQueryState(${key})?.error, ),`,
      );
      expect(options).toContain(
        'refetchInterval: (query) => taskPollEvery(query.state.error, EMPLOYEE_TASKS_POLL_MS)',
      );
      expect(options).toContain(
        'refetchOnWindowFocus: (query) => !taskReadIsLost(query.state.error)',
      );
      expect(options).toContain(
        'refetchOnReconnect: (query) => !taskReadIsLost(query.state.error)',
      );
    }
  });
});

describe('the task page', () => {
  const page = source('../pages/EmployeeTaskPage.tsx');

  it('keeps a lost task off the page, and leaves when the thread is lost', () => {
    expect(page).toContain('if (task.data === undefined || taskReadIsLost(task.error)) {');
    expect(page).toContain('const threadLost = taskReadIsLost(thread.error);');
    expect(between(page, 'useEffect(() => {', '}, [threadLost, refetchTask]);')).toContain(
      'if (threadLost) void refetchTask();',
    );
  });
});

describe('the images in a box', () => {
  const images = source('EmployeeTaskImages.tsx');

  it('count a settled pick for the cap at once, before React draws it', () => {
    // Its reservation is gone by then: a paste in between must still see it, or a seventh slips in.
    const ready = between(images, 'ready: (prepared) => {', 'setItems((prev) => [...prev, item]);');
    expect(ready).toContain('itemsRef.current = [...itemsRef.current, item];');
    expect(between(images, 'const remove = ', 'setItems(')).toContain(
      'itemsRef.current = itemsRef.current.filter((item) => item.clientFileId !== clientFileId);',
    );
    expect(between(images, 'const clear = ', 'setItems([]);')).toContain('itemsRef.current = [];');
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
