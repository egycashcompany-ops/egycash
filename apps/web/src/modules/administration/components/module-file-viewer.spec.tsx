// The module's viewer of a stored file (P3.W2), proven against what it draws: bytes on their way, shown
// at an object URL — a photo inline, a PDF in a frame — with the way to a window of its own, or refused
// in its caller's words; the URL given back as the file is let go, and an answer that comes after that
// dropped; the focus on its one harmless button; and an RFQ's file refused by the scanner said for what
// it is, a blocked file never said to be under scan.
//
// The suite runs in node with no DOM: React's first `useState` of a drawing is replaced by one that
// starts where a case puts it, and the effects are kept, for a case to run as the page would.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type * as ReactModule from 'react';
import type * as ButtonModule from '../../../shared/ui/Button';
import { ErrorCodes, type ScanStatus } from '@ecms/contracts';
import { translate } from '../../../platform/localization/i18n';
import { ApiError } from '../../../shared/lib/api-client';
import { errorMessage } from '../../../shared/lib/errors';
import { ar, renderScreen } from '../screen-fixtures';
import {
  ModuleFileViewer,
  ScanChip,
  fileRefusalWords,
  isScanRefusal,
  readFile,
  type FileBytes,
  type ViewedFile,
} from './ModuleFileViewer';

(globalThis as Record<string, unknown>).document ??= { body: {} };
vi.mock('react-dom', async () => {
  const actual = await vi.importActual<Record<string, unknown>>('react-dom');
  return { ...actual, createPortal: (node: unknown) => node };
});
const page = vi.hoisted(() => ({
  /** How the viewer holds the bytes. */
  bytes: null as unknown,
  effects: [] as (() => unknown)[],
  /** What the effect that reads the bytes runs again for. */
  watched: undefined as unknown,
  buttons: [] as Record<string, unknown>[],
}));
vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<typeof ReactModule>();
  return {
    ...actual,
    useEffect: (effect: () => unknown, watched: unknown) => {
      if (page.effects.push(effect) === 1) page.watched = watched;
    },
    useState: (initial: unknown) =>
      typeof initial === 'object' && initial !== null && 'refused' in initial
        ? [page.bytes ?? initial, (bytes: unknown) => (page.bytes = bytes)]
        : actual.useState(initial),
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

const SOURCE = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), '../../../shared/ui/StoredFileViewer.tsx'),
  'utf8',
);

const revoked: string[] = [];
beforeEach(() => {
  revoked.length = 0;
  page.bytes = null;
  let made = 0;
  vi.spyOn(URL, 'createObjectURL').mockImplementation(() => `blob:ecms/${String((made += 1))}`);
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation((url) => void revoked.push(url));
});
afterEach(() => {
  vi.restoreAllMocks();
});

const PDF: ViewedFile = {
  id: 'f-1',
  fileName: 'offer-first.pdf',
  mime: 'application/pdf',
  label: 'المورد الأول',
};
const TITLE = ar('administration.rfqs.quotations.acts.openFile');
const NEW_TAB = ar('administration.purchaseRequests.attachments.openNewTab');

const drawn = (
  file: ViewedFile | null = PDF,
  more: Partial<Parameters<typeof ModuleFileViewer>[0]> = {},
): string => {
  page.effects = [];
  page.buttons = [];
  return renderScreen({
    element: (
      <ModuleFileViewer
        file={file}
        load={() => Promise.resolve(new Blob())}
        title={TITLE}
        newTab={NEW_TAB}
        refusal={() => 'ما قاله الخادم'}
        onRefused={() => undefined}
        onClose={() => undefined}
        {...more}
      />
    ),
    route: '/',
    path: '/',
    keys: [],
  });
};

describe('the file on show', () => {
  it('is nothing while nothing is open, and its bytes are asked for once it is', async () => {
    const load = vi.fn(() => Promise.resolve(new Blob()));
    expect(drawn(null, { load })).not.toContain(TITLE);
    page.effects[0]?.();
    expect(load).not.toHaveBeenCalled();
    expect(drawn(PDF, { load })).toContain(TITLE);
    page.effects[0]?.();
    expect(load).toHaveBeenCalledOnce();
    expect(drawn(PDF, { load })).toContain(ar('common.loading'));
    await vi.waitFor(() => expect((page.bytes as FileBytes).url).toBe('blob:ecms/1'));
    const html = drawn(PDF, { load });
    expect(html).not.toContain(ar('common.loading'));
    expect(html).toContain('<iframe src="blob:ecms/1"');
    // Another file is read for its own sake, and the same one drawn again is not.
    expect(page.watched).toEqual(['f-1']);
    // Closed, it holds nothing: the next file never opens on the last one's bytes.
    drawn(null, { load });
    page.effects[0]?.();
    expect(page.bytes).toEqual({ url: null, loading: false, refused: null });
    expect(load).toHaveBeenCalledOnce();
  });

  it('is a frame for a PDF and an image for a photo, each named for who cannot see it', () => {
    page.bytes = { url: 'blob:ecms/1', loading: false, refused: null };
    const pdf = drawn();
    expect(pdf).toMatch(/<iframe src="blob:ecms\/1" title="المورد الأول"/u);
    expect(pdf).not.toContain('<img');
    const photo = drawn({ ...PDF, fileName: 'offer.jpg', mime: 'image/jpeg' });
    expect(photo).toMatch(/<img src="blob:ecms\/1" alt="المورد الأول"/u);
    expect(photo).not.toContain('<iframe');
    // And large, in a window of its own, whose link says so in its caller's words.
    for (const html of [pdf, photo]) {
      const link = /<a href="blob:ecms\/1" target="_blank" rel="noreferrer"[^>]*>([^<]*)<\/a>/u;
      expect(link.exec(html)?.[1]).toBe(NEW_TAB);
    }
  });

  it('is named above itself in its own direction, unless its caller names it already', () => {
    expect(drawn()).toContain('<span dir="ltr">offer-first.pdf</span>');
    expect(drawn(PDF, { namesFile: false })).not.toContain('offer-first.pdf');
    const described = drawn(PDF, { description: 'المورد الأول' });
    expect(described).toContain('المورد الأول');
  });

  it('says what refused it in its caller’s words, with no way to a window', () => {
    page.bytes = { url: null, loading: false, refused: { error: new Error('offline') } };
    const html = drawn();
    expect(html).toMatch(/<p class="[^"]*" role="alert">ما قاله الخادم<\/p>/u);
    expect(html).not.toContain(NEW_TAB);
    expect(html).not.toContain(ar('common.loading'));
  });

  it('puts the focus on its one harmless button, unless its caller asks for none', () => {
    const onClose = vi.fn();
    const close = (): Record<string, unknown> | undefined =>
      page.buttons.find((button) => button.children === ar('common.close'));
    drawn(PDF, { onClose });
    expect(close()?.autoFocus).toBe(true);
    (close()?.onClick as () => void)();
    expect(onClose).toHaveBeenCalledOnce();
    // The shared dialog's own ways out — Escape and its cross — are that same close.
    expect(SOURCE).toMatch(/<Dialog\s+open=\{file !== null\}\s+onClose=\{onClose\}/u);
    // And gives it back to the button that opened it as it closes: the frame's effect says so.
    const givesBack = (): boolean => typeof page.effects[1]?.() === 'function';
    expect(givesBack()).toBe(true);
    drawn(null);
    expect(givesBack()).toBe(false);
    drawn(PDF, { movesFocus: false });
    expect(close()?.autoFocus).toBe(false);
    expect(givesBack()).toBe(false);
  });
});

describe('the bytes', () => {
  /** A read whose answer a case gives when it chooses. */
  const reading = () => {
    const said: FileBytes[] = [];
    const onRefused = vi.fn();
    let answer: (blob: Blob) => void = () => undefined;
    let refuse: (error: unknown) => void = () => undefined;
    const letGo = readFile(
      () =>
        new Promise((resolve, reject) => {
          answer = resolve;
          refuse = reject;
        }),
      (bytes) => said.push(bytes),
      onRefused,
    );
    return {
      said,
      onRefused,
      letGo,
      answer: (b: Blob) => answer(b),
      refuse: (e: unknown) => refuse(e),
    };
  };
  const settled = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

  it('are shown at a URL that is given back once the file is let go', async () => {
    const read = reading();
    expect(read.said).toEqual([{ url: null, loading: true, refused: null }]);
    read.answer(new Blob());
    await settled();
    expect(read.said.at(-1)).toEqual({ url: 'blob:ecms/1', loading: false, refused: null });
    expect(revoked).toEqual([]);
    read.letGo();
    expect(revoked).toEqual(['blob:ecms/1']);
  });

  it('refused are said, and their caller is told, so it reads its document again', async () => {
    const read = reading();
    const error = new ApiError(ErrorCodes.FILE_BLOCKED, 'x', 422);
    read.refuse(error);
    await settled();
    expect(read.said.at(-1)).toEqual({ url: null, loading: false, refused: { error } });
    expect(read.onRefused).toHaveBeenCalledExactlyOnceWith(error);
    read.letGo();
    expect(revoked).toEqual([]);
  });

  it('that answer once the file was let go are dropped, a refusal like the bytes', async () => {
    const [late, refused] = [reading(), reading()];
    late.letGo();
    refused.letGo();
    late.answer(new Blob());
    refused.refuse(new Error('offline'));
    await settled();
    for (const read of [late, refused]) {
      expect(read.said).toHaveLength(1);
      expect(read.onRefused).not.toHaveBeenCalled();
    }
    // No URL was made that nothing would give back.
    expect(URL.createObjectURL).not.toHaveBeenCalled();
  });
});

describe('a refusal of an RFQ’s file', () => {
  it('says for each of the scanner’s two answers what it is, and else that it did not open', () => {
    const t = (key: string): string => translate('ar', key);
    const pending = new ApiError(ErrorCodes.FILE_SCAN_PENDING, 'x', 422);
    const blocked = new ApiError(ErrorCodes.FILE_BLOCKED, 'x', 422);
    expect(fileRefusalWords(pending, 'ar', t)).toBe(errorMessage(pending, 'ar'));
    expect(fileRefusalWords(blocked, 'ar', t)).toBe(errorMessage(blocked, 'ar'));
    expect(fileRefusalWords(blocked, 'ar', t)).not.toBe(fileRefusalWords(pending, 'ar', t));
    for (const error of [new ApiError(ErrorCodes.NOT_FOUND, 'x', 404), new Error('offline')]) {
      expect(fileRefusalWords(error, 'ar', t)).toBe(
        ar('administration.purchaseRequests.attachments.loadFailed'),
      );
    }
    expect(isScanRefusal(blocked)).toBe(true);
    expect(isScanRefusal(new ApiError(ErrorCodes.NOT_FOUND, 'x', 404))).toBe(false);
  });
});

describe('the chip', () => {
  const chip = (scanStatus: ScanStatus | null, words?: string): string =>
    renderScreen({
      element: <ScanChip scanStatus={scanStatus} {...(words === undefined ? {} : { words })} />,
      route: '/',
      path: '/',
      keys: [],
    });
  it('says why a file does not open, in the words of its document, and nothing of one that does', () => {
    for (const [status, word] of [
      ['pending', 'pending'],
      ['blocked', 'blocked'],
      [null, 'unavailable'],
    ] as const) {
      expect(chip(status)).toContain(
        ar(`administration.purchaseRequests.attachments.scan.${word}`),
      );
      expect(chip(status, 'administration.suppliers.papers.scan')).toContain(
        ar(`administration.suppliers.papers.scan.${word}`),
      );
    }
    expect(chip('clean')).toBe('');
    expect(chip('unscanned')).toBe('');
  });
});
