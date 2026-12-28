// A folder's «رفع ملفات»: several files at once — «إمكانية إن يكون فى رفع لأكثر من ملف مره واحده بدل
// ملف ملف». What the dialog sends, what it keeps when some do not go up, and what «إلغاء» does while
// files are on their way. The run's own rules are `lib/upload-run.spec.ts`'s.
//
// The suite runs in node with no DOM: the dialog's own states and ref are kept from one drawing to the
// next, its effect runs as it opens, and its buttons, its name box and its picker are watched (as
// `supplier-documents.spec.tsx` does). A case runs what the last drawing drew, and draws it again.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as ReactModule from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ErrorCodes, type ComplianceDocumentDto } from '@ecms/contracts';
import type * as ButtonModule from '../../../shared/ui/Button';
import type * as DialogModule from '../../../shared/ui/Dialog';
import type * as FormModule from '../../../shared/ui/form';
import { markActivity } from '../../../platform/auth/idle-session';
import { ApiError } from '../../../shared/lib/api-client';
import { errorMessage } from '../../../shared/lib/errors';
import { toast } from '../../../shared/ui/toast/toast-store';
import { translate } from '../../../platform/localization/i18n';
import { localeSlice } from '../../../store/localeSlice';
import type * as complianceApi from '../api/compliance-api';
import { addDocument } from '../api/compliance-api';
import { listNames } from '../lib/upload-run';
import { UploadDocumentDialog } from './UploadDocumentDialog';

(globalThis as Record<string, unknown>).document ??= { body: {} };
vi.mock('react-dom', async () => {
  const actual = await vi.importActual<Record<string, unknown>>('react-dom');
  return { ...actual, createPortal: (node: unknown) => node };
});
const page = vi.hoisted(() => ({
  held: [] as unknown[],
  asked: 0,
  refs: [] as { current: unknown }[],
  askedRefs: 0,
  dirty: false,
  openedOn: undefined as unknown,
  leave: null as (() => void) | null,
  due: [] as (() => unknown)[],
  buttons: [] as Record<string, unknown>[],
  /** The × and Escape, both of them the `Dialog`'s one way out. */
  dismiss: () => undefined as void,
  input: null as Record<string, unknown> | null,
  picker: null as Record<string, unknown> | null,
}));
vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<typeof ReactModule>();
  const mine = (hook: string): boolean =>
    /\n\s+at (\w+)/u.exec(
      (new Error().stack ?? '').replace(new RegExp(`^[^]*?${hook}.*`, 'u'), ''),
    )?.[1] === 'UploadDocumentDialog';
  return {
    ...actual,
    useState: (initial: unknown) => {
      if (!mine('useState')) return actual.useState(initial);
      const at = page.asked;
      page.asked += 1;
      if (at === page.held.length) page.held.push(initial);
      return [
        page.held[at],
        (next: unknown) => {
          const value =
            typeof next === 'function' ? (next as (was: unknown) => unknown)(page.held[at]) : next;
          if (!Object.is(value, page.held[at])) page.dirty = true;
          page.held[at] = value;
        },
      ];
    },
    useRef: (initial: unknown) => {
      if (!mine('useRef')) return actual.useRef(initial);
      const at = page.askedRefs;
      page.askedRefs += 1;
      if (at === page.refs.length) page.refs.push({ current: initial });
      return page.refs[at];
    },
    useEffect: (effect: () => unknown, watched: readonly unknown[] = []) => {
      if (!mine('useEffect')) return;
      // The dialog has two: one over whether it is open, and one that only says what leaving does.
      if (watched.length === 0) page.leave ??= effect() as () => void;
      else if (page.openedOn !== watched[0]) {
        [page.openedOn] = watched;
        page.due.push(effect);
      }
    },
  };
});
vi.mock('../../../shared/ui/Button', async (importOriginal) => {
  const actual = await importOriginal<typeof ButtonModule>();
  return {
    ...actual,
    Button: (props: Parameters<typeof actual.Button>[0]) => {
      page.buttons.push({ ...props });
      return actual.Button(props);
    },
  };
});
vi.mock('../../../shared/ui/Dialog', async (importOriginal) => {
  const actual = await importOriginal<typeof DialogModule>();
  const { createElement } = await vi.importActual<typeof ReactModule>('react');
  return {
    ...actual,
    Dialog: (props: Parameters<typeof actual.Dialog>[0]) => {
      page.dismiss = props.onClose;
      return createElement(actual.Dialog, props);
    },
  };
});
vi.mock('../../../platform/auth/idle-session', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  markActivity: vi.fn(),
}));
vi.mock('../../../shared/ui/form', async (importOriginal) => {
  const actual = await importOriginal<typeof FormModule>();
  const { createElement } = await vi.importActual<typeof ReactModule>('react');
  return {
    ...actual,
    Input: (props: Parameters<typeof actual.Input>[0]) => {
      page.input = { ...props };
      return createElement(actual.Input, props);
    },
  };
});
vi.mock('../../../shared/ui/FileUpload', async () => {
  const { createElement } = await vi.importActual<typeof ReactModule>('react');
  return {
    FileUpload: (props: Record<string, unknown>) => {
      page.picker = props;
      return createElement('div', { 'data-picker': '' });
    },
  };
});
vi.mock('../api/compliance-api', async (importOriginal) => ({
  ...(await importOriginal<typeof complianceApi>()),
  addDocument: vi.fn(),
}));

const ar = (key: string, params?: Record<string, string | number>): string =>
  translate('ar', key, params);
const fileOf = (name: string, size = 100): File => ({ name, size, lastModified: 1 }) as File;
const A = fileOf('عقد.pdf');
const B = fileOf('policy.docx');
const C = fileOf('rates.xlsx');
const STORED = {} as ComplianceDocumentDto;
const MISMATCH = new ApiError(ErrorCodes.COMPLIANCE_FILE_CONTENT_MISMATCH, 'x', 422);

const send = vi.mocked(addDocument);
const success = vi.spyOn(toast, 'success').mockImplementation(() => 'toast');
const info = vi.spyOn(toast, 'info').mockImplementation(() => 'toast');
const warning = vi.spyOn(toast, 'warning').mockImplementation(() => 'toast');
const onClose = vi.fn();
const store = configureStore({ reducer: { locale: localeSlice.reducer } });
store.dispatch(localeSlice.actions.setLocale('ar'));

/** The dialog as it settles: drawn, its effect run, and drawn over what it left. */
const drawn = (): string => {
  for (let turn = 0; turn < 5; turn += 1) {
    Object.assign(page, {
      asked: 0,
      askedRefs: 0,
      due: [],
      dirty: false,
      buttons: [],
      input: null,
    });
    const html = renderToStaticMarkup(
      <Provider store={store}>
        <QueryClientProvider client={new QueryClient()}>
          <UploadDocumentDialog open folderId="f-1" folderName="العقود" onClose={onClose} />
        </QueryClientProvider>
      </Provider>,
    );
    for (const effect of page.due) effect();
    if (!page.dirty) return html;
  }
  throw new Error('the dialog never settles');
};
const pick = (...files: File[]): string => {
  (page.picker?.onFiles as (picked: File[]) => void)(files);
  return drawn();
};
const type = (value: string): void => {
  (page.input?.onChange as (event: unknown) => void)({ target: { value } });
  drawn();
};
const press = (word: string): void => {
  const one = page.buttons.find(({ children }) => children === ar(word));
  if (one === undefined || one.loading === true) throw new Error(`no button ${word}`);
  (one.onClick as () => void)();
};
const settled = async (): Promise<string> => {
  await new Promise((done) => setTimeout(done));
  return drawn();
};
const upload = (): Promise<string> => {
  press('compliance.upload.save');
  return settled();
};
const sent = (): [File, string][] => send.mock.calls.map(([, file, name]) => [file, name]);
const alertOf = (html: string): string | null =>
  /<p role="alert"[^>]*>([\s\S]*?)<\/p>/u.exec(html)?.[1] ?? null;
const listed = (): unknown => page.picker?.initialFiles;
/** How many times the picker was drawn afresh — its key, the dialog's one number. */
const redraws = (): number => page.held.find((one) => typeof one === 'number') as number;

beforeEach(() => {
  Object.assign(page, { held: [], refs: [], openedOn: undefined, leave: null });
  vi.resetAllMocks();
  drawn();
});

describe('choosing the files', () => {
  it('takes several at once', () => {
    expect(page.picker?.multiple).toBe(true);
    pick(A, B, C);
    expect(listed()).toEqual([A, B, C]);
  });

  it('offers a name for one file, and says several keep their own', () => {
    let html = pick(A);
    expect(page.input?.value).toBe('عقد');
    expect(html).toContain(ar('compliance.upload.fileHint', { size: 20 }));
    html = pick(A, B);
    expect(page.input).toBeNull();
    expect(html).toContain(ar('compliance.upload.ownNames', { size: 20 }));
    // Back to one file: its own name, not the first one's.
    pick(B);
    expect(page.input?.value).toBe('policy');
  });

  it('keeps a typed name for its own file, whatever comes and goes beside it', () => {
    // Typed before any file is chosen, it is for the one that is.
    type('عقد التوريد');
    pick(A);
    expect(page.input?.value).toBe('عقد التوريد');
    pick(A, B);
    pick(A);
    expect(page.input?.value).toBe('عقد التوريد');
    // The file it was typed for taken off instead: the other one never had it.
    pick(A, B);
    pick(B);
    expect(page.input?.value).toBe('policy');
  });

  it('names the ones that are not PDF, Word or Excel, and keeps the rest', () => {
    const before = redraws();
    const html = pick(A, fileOf('photo.png'), B, fileOf('notes.txt'));
    expect(html).toContain(
      ar('compliance.upload.wrongType', { names: listNames(['photo.png', 'notes.txt'], ar) }),
    );
    expect(listed()).toEqual([A, B]);
    // The picker lists what it was given: drawn afresh, on the two kept.
    expect(redraws()).toBe(before + 1);
    // Said of that pick alone, which refused none and is left as it is.
    expect(pick(A, B, C)).not.toContain('photo.png');
    expect(redraws()).toBe(before + 1);
  });
});

describe('sending them', () => {
  it('sends one with the name typed', async () => {
    send.mockResolvedValue(STORED);
    pick(A);
    type('عقد التوريد');
    await upload();
    expect(sent()).toEqual([[A, 'عقد التوريد']]);
    expect(success).toHaveBeenCalledExactlyOnceWith(ar('compliance.upload.done'));
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('sends several to the folder in order, each under its own name, and closes', async () => {
    send.mockResolvedValue(STORED);
    pick(A);
    // Typed for the first alone: with several it is nobody's.
    type('عقد التوريد');
    pick(A, B, C);
    await upload();
    expect(send.mock.calls.map(([folder]) => folder)).toEqual(['f-1', 'f-1', 'f-1']);
    expect(sent()).toEqual([
      [A, ''],
      [B, ''],
      [C, ''],
    ]);
    // Each file up is the person at work: a long run does not sign them out.
    expect(markActivity).toHaveBeenCalledTimes(3);
    expect(success).toHaveBeenCalledExactlyOnceWith(
      ar('compliance.upload.sentOf', { done: 3, total: 3 }),
    );
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('keeps the ones that failed, with their reasons, and sends them alone the next time', async () => {
    send.mockImplementation((_folder, file) =>
      file === A ? Promise.resolve(STORED) : Promise.reject(MISMATCH),
    );
    pick(A, B, C);
    const before = redraws();
    const html = await upload();
    expect(redraws()).toBe(before + 1);
    // Not the green of a run that went up whole.
    expect(warning).toHaveBeenCalledExactlyOnceWith(
      ar('compliance.upload.partly', { done: 1, total: 3 }),
    );
    expect(success).not.toHaveBeenCalled();
    expect(info).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    expect(listed()).toEqual([B, C]);
    expect(alertOf(html)).toBe(
      ar('compliance.upload.failedEach', {
        names: listNames([B.name, C.name], ar),
        reason: errorMessage(MISMATCH, 'ar'),
      }),
    );

    // One of them taken off the list: nothing more is said of it, and the other is named as itself.
    const one = pick(C);
    expect(alertOf(one)).toBe(errorMessage(MISMATCH, 'ar'));
    expect(page.input?.value).toBe('rates');

    send.mockReset().mockResolvedValue(STORED);
    await upload();
    expect(sent()).toEqual([[C, 'rates']]);
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('never sends a file under the name typed for another', async () => {
    send.mockImplementation((_folder, file) =>
      file === A ? Promise.resolve(STORED) : Promise.reject(MISMATCH),
    );
    pick(A);
    type('عقد التوريد');
    pick(A, B);
    await upload();
    // A went up and B did not: the box is back, for B.
    expect(listed()).toEqual([B]);
    expect(page.input?.value).toBe('policy');
    send.mockReset().mockResolvedValue(STORED);
    await upload();
    expect(sent()).toEqual([[B, 'policy']]);
  });

  it('leaves it to the alert when none went up', async () => {
    send.mockRejectedValue(MISMATCH);
    pick(A, B);
    expect(alertOf(await upload())).not.toBeNull();
    for (const said of [success, info, warning]) expect(said).not.toHaveBeenCalled();
    expect(listed()).toEqual([A, B]);
  });
});

describe('while they are on their way', () => {
  /** The first file stored, the second `percent` of the way there until it is cancelled. */
  const partWay = async (percent = 50, ...others: File[]): Promise<string> => {
    send.mockImplementation((_folder, file, _name, options) => {
      if (file === A) return Promise.resolve(STORED);
      options?.onProgress?.(percent);
      return new Promise((_resolve, reject) => {
        options?.signal?.addEventListener('abort', () =>
          reject(new DOMException('', 'AbortError')),
        );
      });
    });
    pick(A, B, ...others);
    return upload();
  };

  it('counts them over one bar, with the picker and «رفع» shut', async () => {
    const html = await partWay();
    expect(html).toContain(ar('compliance.upload.sentOf', { done: 1, total: 2 }));
    expect(html.split('role="progressbar"')).toHaveLength(2);
    expect(html).toContain('aria-valuenow="75"');
    expect(page.picker?.disabled).toBe(true);
    expect(page.buttons.find(({ children }) => children === ar('compliance.upload.save'))).toEqual(
      expect.objectContaining({ loading: true }),
    );
  });

  it('stops at «إيقاف», open on what was not sent; «إلغاء» is back, and closes it', async () => {
    await partWay();
    expect(page.buttons.some(({ children }) => children === ar('common.cancel'))).toBe(false);
    press('compliance.upload.stop');
    const html = await settled();
    expect(send).toHaveBeenCalledTimes(2);
    expect(onClose).not.toHaveBeenCalled();
    expect(listed()).toEqual([B]);
    expect(alertOf(html)).toBeNull();
    expect(html).not.toContain('role="progressbar"');
    expect(info).toHaveBeenCalledExactlyOnceWith(
      ar('compliance.upload.stopped', { done: 1, total: 2 }),
    );
    expect(success).not.toHaveBeenCalled();
    press('common.cancel');
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('stops at the × and at Escape as it does at «إيقاف»', async () => {
    await partWay();
    page.dismiss();
    await settled();
    expect(onClose).not.toHaveBeenCalled();
    expect(listed()).toEqual([B]);
    page.dismiss();
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('says it waits while the server may have the file; pressed again, that nobody knows', async () => {
    await partWay(100);
    press('compliance.upload.stop');
    let html = await settled();
    expect(/<div role="status"[^>]*>([^<]*)</u.exec(html)?.[1]).toBe(
      ar('compliance.upload.stopping'),
    );
    expect(html).toContain('role="progressbar"');
    press('compliance.upload.stop');
    html = await settled();
    expect(html).not.toContain('role="progressbar"');
    expect(listed()).toEqual([B]);
    // Offered again, but not as one that did not go up.
    expect(alertOf(html)).toBe(ar('compliance.upload.unanswered'));
    expect(onClose).not.toHaveBeenCalled();
  });

  it('goes on waiting for that file when the page is left: the count is then the true one', async () => {
    let answer = (_stored: ComplianceDocumentDto): void => undefined;
    send.mockImplementation((_folder, _file, _name, options) => {
      options?.onProgress?.(100);
      return new Promise((resolve) => {
        answer = resolve;
      });
    });
    pick(A, B);
    await upload();
    press('compliance.upload.stop');
    await settled();
    page.leave?.();
    answer(STORED);
    await settled();
    expect(info).toHaveBeenCalledExactlyOnceWith(
      ar('compliance.upload.stopped', { done: 1, total: 2 }),
    );
  });

  it('stops when the page is left: nothing goes on sending with nobody there to stop it', async () => {
    await partWay(50, C);
    page.leave?.();
    await settled();
    // B, on its way, is cancelled; C never starts.
    expect(sent().map(([file]) => file)).toEqual([A, B]);
    expect(info).toHaveBeenCalledExactlyOnceWith(
      ar('compliance.upload.stopped', { done: 1, total: 3 }),
    );
  });
});
