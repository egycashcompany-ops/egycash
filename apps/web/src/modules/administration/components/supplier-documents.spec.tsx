// Filing a supplier's paper whose file the server could not read, or that is empty (P5.W6a), proven against
// what the dialog draws: said at the file's box in the module's own sentence, as a signed copy's is, and no
// more once the file is another; every other refusal as it was. And the shared card without that sentence, as
// Marketing draws it: the same refusal is its alert's alone. What the card lists, whom it lets file and what
// it sends are the record's spec's (`supplier-detail-screen.spec.tsx`).
//
// The suite runs in node with no DOM. The states of the card and of its dialog are kept from one drawing to
// the next, and the dialog's effect runs as it opens; the buttons, the boxes and the picker are watched. A
// case runs what the last drawing drew, and draws the card again.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactElement } from 'react';
import type * as ReactModule from 'react';
import type * as ButtonModule from '../../../shared/ui/Button';
import type * as FormModule from '../../../shared/ui/form';
import { ErrorCodes } from '@ecms/contracts';
import { ApiError } from '../../../shared/lib/api-client';
import { errorMessage } from '../../../shared/lib/errors';
import { RecordPapers } from '../../../shared/ui/RecordPapers';
import { toast } from '../../../shared/ui/toast/toast-store';
import type * as suppliersApi from '../api/suppliers-api';
import { addSupplierPaper } from '../api/suppliers-api';
import { ar, renderScreen, text } from '../screen-fixtures';
import { supplierDetail } from '../supplier-fixtures';
import { SUPPLIER_PAPER_RULES, SupplierDocuments } from './SupplierDocuments';

(globalThis as Record<string, unknown>).document ??= { body: {} };
vi.mock('react-dom', async () => {
  const actual = await vi.importActual<Record<string, unknown>>('react-dom');
  return { ...actual, createPortal: (node: unknown) => node };
});
const page = vi.hoisted(() => ({
  held: {} as Record<string, unknown[]>,
  asked: {} as Record<string, number>,
  dirty: false,
  openedOn: undefined as unknown,
  due: [] as (() => unknown)[],
  buttons: [] as Record<string, unknown>[],
  type: null as ((words: string) => void) | null,
  picker: null as Record<string, unknown> | null,
}));
vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<typeof ReactModule>();
  const callerOf = (hook: string): string =>
    /\n\s+at (\w+)/u.exec(
      (new Error().stack ?? '').replace(new RegExp(`^[^]*?${hook}.*`, 'u'), ''),
    )?.[1] ?? '';
  return {
    ...actual,
    useState: (initial: unknown) => {
      const caller = callerOf('useState');
      if (!['RecordPapers', 'AddPaperDialog'].includes(caller)) return actual.useState(initial);
      const held = (page.held[caller] ??= []);
      const at = page.asked[caller] ?? 0;
      page.asked[caller] = at + 1;
      if (at === held.length) held.push(initial);
      return [
        held[at],
        (next: unknown) => {
          const value =
            typeof next === 'function' ? (next as (was: unknown) => unknown)(held[at]) : next;
          if (!Object.is(value, held[at])) page.dirty = true;
          held[at] = value;
        },
      ];
    },
    useEffect: (effect: () => unknown, [watched]: readonly unknown[] = []) => {
      // The dialog has one, over whether it is open.
      if (callerOf('useEffect') !== 'AddPaperDialog' || page.openedOn === watched) return;
      page.openedOn = watched;
      page.due.push(effect);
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
vi.mock('../../../shared/ui/form', async (importOriginal) => {
  const actual = await importOriginal<typeof FormModule>();
  const { createElement } = await vi.importActual<typeof ReactModule>('react');
  return {
    ...actual,
    Input: (props: Parameters<typeof actual.Input>[0]) => {
      page.type = (words) => props.onChange?.({ target: { value: words } } as never);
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
vi.mock('../api/suppliers-api', async (importOriginal) => ({
  ...(await importOriginal<typeof suppliersApi>()),
  addSupplierPaper: vi.fn(),
}));

const P = 'administration.suppliers.papers';
const EDIT = 'administrationSupplier.edit';
const NOUR = supplierDetail({ attachments: [] });
const UNREAD = ar('administration.rfqs.refusals.fileMissing');
const LABEL = 'السجل التجاري';
const SCAN = { name: 'registry.pdf', type: 'application/pdf', size: 0 } as File;
const PHOTO = { name: 'registry.jpg', type: 'image/jpeg', size: 9 } as File;
const NOTE = { name: 'registry.docx', type: 'application/msword', size: 9 } as File;
const refusedBy = (field: string, code: string): ApiError =>
  new ApiError(ErrorCodes.VALIDATION_FAILED, 'server english', 400, [
    { field, code, message: 'server english' },
  ]);
/** What the server answers for a file with nothing in it. */
const EMPTY = refusedBy('file', 'INVALID');

const file = vi.mocked(addSupplierPaper);
const success = vi.spyOn(toast, 'success').mockImplementation(() => 'toast');
beforeEach(() => {
  Object.assign(page, { held: {}, openedOn: undefined });
  vi.clearAllMocks();
});

const SUPPLIERS = <SupplierDocuments supplier={NOUR} onScanPending={() => undefined} />;
/** The shared card as a caller that words no file of its own hands it in. */
const PLAIN = (
  <RecordPapers
    recordId="c-1"
    about="عميل"
    papers={[]}
    max={20}
    rules={SUPPLIER_PAPER_RULES}
    words={P}
    mark="client"
    dialogMark="marketing"
    mayEdit
    adding={false}
    removing={false}
    onAdd={({ file: sent, label }) => file({ id: 'c-1', file: sent, label, version: 1 })}
    onRemove={() => Promise.resolve()}
    load={() => Promise.resolve(new Blob())}
    onScanPending={() => undefined}
  />
);
let card: ReactElement = SUPPLIERS;

/** The card as it settles: drawn, the dialog's effect run, and drawn over what it left. */
const drawn = (): string => {
  for (let turn = 0; turn < 5; turn += 1) {
    Object.assign(page, { asked: {}, due: [], dirty: false, buttons: [] });
    const html = renderScreen({ element: card, route: '/', path: '/', keys: [EDIT] });
    for (const effect of page.due) effect();
    if (!page.dirty) return html;
  }
  throw new Error('the card never settles');
};
const press = (word: string): void => {
  const one = page.buttons.find(({ children }) => children === ar(word));
  if (one === undefined || one.disabled === true) throw new Error(`no button ${word}`);
  (one.onClick as () => void)();
};
const pick = (...files: File[]): string => {
  (page.picker?.onFiles as (picked: File[]) => void)(files);
  return drawn();
};
/** The dialog open on `of`, its label typed, `sent` picked, and Save pressed. */
const filed = async (of: ReactElement, sent: File): Promise<string> => {
  card = of;
  Object.assign(page, { held: {}, openedOn: undefined });
  drawn();
  press(`${P}.add`);
  drawn();
  page.type?.(LABEL);
  pick(sent);
  return again();
};
const again = async (): Promise<string> => {
  press('common.save');
  await new Promise((done) => setTimeout(done));
  return drawn();
};
const alertOf = (html: string): string | null => {
  const said = /<p role="alert"[^>]*>([\s\S]*?)<\/p>/u.exec(html)?.[1];
  return said === undefined ? null : text(said);
};

describe('a supplier’s paper that the server could not read', () => {
  it('is said at the file’s box, as a signed copy’s is, beside the alert’s own sentence', async () => {
    file.mockRejectedValue(EMPTY);
    const html = await filed(SUPPLIERS, SCAN);
    expect(alertOf(html)).toBe(errorMessage(EMPTY, 'ar'));
    // Once, under the picker, in the place of the hint.
    expect(html.split(UNREAD)).toHaveLength(2);
    expect(html.indexOf(UNREAD)).toBeGreaterThan(html.indexOf('data-picker'));
    expect(html).not.toContain(ar(`${P}.fileHint`));
  });

  it('is said no more once the file is another, or none', async () => {
    file.mockRejectedValue(EMPTY);
    for (const files of [[PHOTO], [], [NOTE]]) {
      await filed(SUPPLIERS, SCAN);
      const html = pick(...files);
      expect(alertOf(html)).toBeNull();
      expect(html).not.toContain(UNREAD);
      expect(html.includes(ar(`${P}.wrongType`))).toBe(files[0] === NOTE);
    }
  });

  it('holds nothing back: the next file is sent, and closes the dialog', async () => {
    file.mockRejectedValueOnce(EMPTY).mockResolvedValueOnce(NOUR);
    await filed(SUPPLIERS, SCAN);
    pick(PHOTO);
    const html = await again();
    expect(file.mock.lastCall?.[0]).toEqual({
      id: 's-1',
      file: PHOTO,
      label: LABEL,
      version: NOUR.version,
    });
    expect(success).toHaveBeenCalledExactlyOnceWith(ar(`${P}.added`));
    expect(html).not.toContain('role="dialog"');
  });

  it('is told from any other refusal, which stays in the alert whatever is picked', async () => {
    for (const refused of [
      new ApiError(ErrorCodes.STALE_DOCUMENT, 'x', 409),
      new ApiError(ErrorCodes.PAYLOAD_TOO_LARGE, 'x', 413),
      refusedBy('version', 'REQUIRED'),
    ]) {
      file.mockRejectedValue(refused);
      for (const html of [await filed(SUPPLIERS, SCAN), pick(PHOTO)]) {
        expect(alertOf(html), refused.code).toBe(errorMessage(refused, 'ar'));
        expect(html, refused.code).not.toContain(UNREAD);
        expect(html, refused.code).toContain(ar(`${P}.fileHint`));
      }
    }
  });
});

describe('the shared card without a sentence for the file', () => {
  it('says the same refusal in its alert alone, which stays whatever is picked', async () => {
    file.mockRejectedValue(EMPTY);
    for (const html of [await filed(PLAIN, SCAN), pick(PHOTO)]) {
      expect(alertOf(html)).toBe(errorMessage(EMPTY, 'ar'));
      expect(html).not.toContain(UNREAD);
      expect(html).toContain(ar(`${P}.fileHint`));
    }
  });
});
