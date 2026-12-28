// How the supplier returns' hooks read and write (P5 plan §4.1, §9.4; P5.W4): the register asked for as the
// page hands it; the record by its id, once, again on the return to the tab, and while a file of it or its
// signed copy is being scanned, for no signal says that a scan has answered; and each write handing the API
// what the screen handed it. What each re-reads after its answer is in `administration-keys.spec.ts` and
// `act-rereads.spec.ts`. The specs have no DOM, so each hook is called for the options it hands the query or
// the mutation, over an api client that is watched.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as clientModule from '../../../shared/lib/api-client';
import { del, fetchBlob, get, getPage, patch, post, upload } from '../../../shared/lib/api-client';
import { signedCopy } from '../rfq-fixtures';
import { pageOf } from '../screen-fixtures';
import { evidenceFile } from '../stock-fixtures';
import {
  returnCancelled,
  returnDraft,
  returnPaper,
  returnPosted,
  returnRow,
} from '../supplier-return-fixtures';
import { supplierReturnKey, supplierReturnListKey } from './administration-keys';
import {
  fetchSupplierReturnAttachment,
  fetchSupplierReturnSignedCopy,
  printSupplierReturn,
} from './supplier-returns-api';
import {
  useAddSupplierReturnAttachment,
  useCancelSupplierReturn,
  useCreateSupplierReturn,
  useFileSupplierReturnSignedCopy,
  usePostSupplierReturn,
  useRemoveSupplierReturnAttachment,
  useRemoveSupplierReturnSignedCopy,
  useRereadSupplierReturn,
  useSupplierReturn,
  useSupplierReturns,
  useUpdateSupplierReturn,
} from './supplier-returns-queries';

vi.mock('@tanstack/react-query', async (original) => ({
  ...(await original<object>()),
  useQuery: (options: unknown) => options,
  useMutation: (options: unknown) => options,
  // The re-read is proved over a real client in `administration-keys.spec.ts`; here, what it asks for.
  useQueryClient: () => ({ fetchQuery: ({ queryFn }: ReadOptions) => queryFn() }),
}));
vi.mock('../../../shared/lib/api-client', async (original) => ({
  ...(await original<typeof clientModule>()),
  del: vi.fn(),
  fetchBlob: vi.fn(),
  get: vi.fn(),
  getPage: vi.fn(),
  patch: vi.fn(),
  post: vi.fn(),
  upload: vi.fn(),
}));

interface ReadOptions {
  queryKey: readonly unknown[];
  queryFn: () => Promise<unknown>;
  enabled?: boolean;
  placeholderData?: (prev: unknown) => unknown;
  refetchInterval: (query: { state: { data: unknown } }) => number | false;
  refetchIntervalInBackground?: boolean;
}
const optionsOf = (hook: unknown): ReadOptions => hook as ReadOptions;

const START = Date.parse('2026-12-24T09:00:00.000Z');

beforeEach(() => {
  for (const call of [del, fetchBlob, get, getPage, patch, post, upload]) {
    vi.mocked(call).mockReset();
  }
  vi.useFakeTimers();
  vi.setSystemTime(START);
});
afterEach(() => {
  vi.useRealTimers();
});

describe('the reads', () => {
  it('ask for the register by what the page hands them, and keep the last page meanwhile', async () => {
    const params = { page: 2, pageSize: 25, status: 'draft,posted', goodsReceiptId: 'gr-1' };
    const read = optionsOf(useSupplierReturns(params));
    expect(read.queryKey).toEqual(supplierReturnListKey(params));
    expect(read.placeholderData?.('before')).toBe('before');
    vi.mocked(getPage).mockResolvedValue(pageOf([returnRow()]));
    await expect(read.queryFn()).resolves.toEqual(pageOf([returnRow()]));
    expect(decodeURIComponent(String(vi.mocked(getPage).mock.lastCall?.[0]))).toBe(
      '/administration/supplier-returns?page=2&pageSize=25&status=draft,posted&goodsReceiptId=gr-1',
    );
  });

  it('ask for a record once by its id, again on the return to the tab, and not at all without one', () => {
    const read = optionsOf(useSupplierReturn('sr-1'));
    expect(read).toMatchObject({
      queryKey: supplierReturnKey('sr-1'),
      enabled: true,
      retry: false,
      refetchOnWindowFocus: true,
    });
    // The return before would stand here as this one.
    expect(read.placeholderData).toBeUndefined();
    void read.queryFn();
    expect(get).toHaveBeenCalledExactlyOnceWith('/administration/supplier-returns/sr-1');
    expect(optionsOf(useSupplierReturn('')).enabled).toBe(false);
  });

  it('ask for it by its id once more after a stale save, for its form to be laid over', async () => {
    vi.mocked(get).mockResolvedValueOnce(returnDraft({ version: 3 }));
    await expect(useRereadSupplierReturn()('sr-1')).resolves.toEqual(returnDraft({ version: 3 }));
    expect(get).toHaveBeenCalledExactlyOnceWith('/administration/supplier-returns/sr-1');
  });

  it('ask for it again while a file is being scanned: soon at first, then less often, and no more once it answered', () => {
    const { refetchInterval, refetchIntervalInBackground } = optionsOf(useSupplierReturn('sr-1'));
    const query = { state: { data: undefined as unknown } };
    const shows = (...states: ('blocked' | 'clean' | 'pending')[]): number | false => {
      query.state.data = returnDraft({
        attachments: states.map((scanStatus, index) =>
          evidenceFile({ attachmentId: `f-${String(index)}`, scanStatus }),
        ),
      });
      return refetchInterval(query);
    };
    expect(refetchInterval(query)).toBe(false);
    expect(shows()).toBe(false);
    expect(shows('clean', 'pending')).toBe(5_000);
    vi.setSystemTime(START + 20_000);
    expect(shows('clean', 'pending')).toBe(20_000);
    expect(shows('clean', 'blocked')).toBe(false);
    // A hidden tab waits for the reader's return, which reads it.
    expect(refetchIntervalInBackground).toBe(false);
  });

  it('ask for it again while the signed copy is being scanned too, on one wait with its files (P5.W6a)', () => {
    const { refetchInterval } = optionsOf(useSupplierReturn('sr-1'));
    const query = { state: { data: undefined as unknown } };
    const shows = (
      scanStatus: 'blocked' | 'clean' | 'pending',
      file: 'clean' | 'pending' = 'clean',
    ): number | false => {
      query.state.data = returnPosted({
        attachments: [evidenceFile({ scanStatus: file })],
        signedCopy: signedCopy({ scanStatus }),
      });
      return refetchInterval(query);
    };
    expect(shows('clean')).toBe(false);
    expect(shows('pending')).toBe(5_000);
    vi.setSystemTime(START + 20_000);
    expect(shows('pending')).toBe(20_000);
    expect(shows('clean')).toBe(false);
    expect(shows('blocked')).toBe(false);
    expect(shows('clean', 'pending')).toBe(5_000);
  });
});

describe('a write hands the API what the screen handed it', () => {
  const press = (hook: () => unknown, input: unknown): Promise<unknown> =>
    (hook() as { mutationFn: (input: unknown) => Promise<unknown> }).mutationFn(input);

  it('a new draft: its receipt and what goes back, and `undefined` to whoever may not read it', async () => {
    const body = {
      goodsReceiptId: 'gr-1',
      lines: [{ grnLineId: 'gl-1', qty: 5, reasonCode: 'damaged' }],
    };
    vi.mocked(post).mockResolvedValueOnce(returnDraft()).mockResolvedValueOnce(undefined);
    await expect(press(useCreateSupplierReturn, body)).resolves.toEqual(returnDraft());
    expect(post).toHaveBeenCalledExactlyOnceWith('/administration/supplier-returns', body);
    await expect(press(useCreateSupplierReturn, body)).resolves.toBeUndefined();
  });

  it('a draft’s edit: what changed and the version it was read at, and `undefined` as the create', async () => {
    const body = { notes: null, version: 2 };
    vi.mocked(patch).mockResolvedValueOnce(returnDraft()).mockResolvedValueOnce(undefined);
    await expect(press(useUpdateSupplierReturn, { id: 'sr-1', body })).resolves.toEqual(
      returnDraft(),
    );
    expect(patch).toHaveBeenCalledExactlyOnceWith('/administration/supplier-returns/sr-1', body);
    await expect(press(useUpdateSupplierReturn, { id: 'sr-1', body })).resolves.toBeUndefined();
  });

  it.each([
    ['the posting', usePostSupplierReturn, 'post', returnPosted()],
    ['the cancel', useCancelSupplierReturn, 'cancel', returnCancelled()],
  ] as const)(
    '%s, and `undefined` to whoever may not read what it wrote',
    async (_name, hook, act, wrote) => {
      const body = { version: 2 };
      vi.mocked(post).mockResolvedValueOnce(wrote).mockResolvedValueOnce(undefined);
      await expect(press(hook, { id: 'sr-1', body })).resolves.toEqual(wrote);
      expect(post).toHaveBeenCalledExactlyOnceWith(
        `/administration/supplier-returns/sr-1/${act}`,
        body,
      );
      await expect(press(hook, { id: 'sr-1', body })).resolves.toBeUndefined();
    },
  );

  it('the print, which its page asks for with no hook: nothing but the return it is of', async () => {
    vi.mocked(post).mockResolvedValueOnce(returnPaper());
    await expect(printSupplierReturn('sr-1')).resolves.toEqual(returnPaper());
    expect(post).toHaveBeenCalledExactlyOnceWith('/administration/supplier-returns/sr-1/print', {});
  });

  it('a file attached, beside what it is and the version of its draft', async () => {
    const file = new File(['%PDF'], 'damage.pdf', { type: 'application/pdf' });
    vi.mocked(upload).mockResolvedValueOnce(undefined);
    const sent = { id: 'sr-1', file, label: 'صورة التلف', version: 2 };
    await expect(press(useAddSupplierReturnAttachment, sent)).resolves.toBeUndefined();
    const [path, form] = vi.mocked(upload).mock.lastCall ?? [];
    expect(path).toBe('/administration/supplier-returns/sr-1/attachments');
    expect([...(form as FormData).entries()]).toEqual([
      ['file', file],
      ['label', 'صورة التلف'],
      ['version', '2'],
    ]);
  });

  it('a file taken off by the version of its draft, and its bytes read under the record', async () => {
    vi.mocked(del).mockResolvedValueOnce(undefined);
    await expect(
      press(useRemoveSupplierReturnAttachment, { id: 'sr-1', attachmentId: 'f-1', version: 2 }),
    ).resolves.toBeUndefined();
    expect(del).toHaveBeenCalledExactlyOnceWith(
      '/administration/supplier-returns/sr-1/attachments/f-1?version=2',
    );
    void fetchSupplierReturnAttachment('sr-1', 'f-1');
    expect(fetchBlob).toHaveBeenCalledExactlyOnceWith(
      '/administration/supplier-returns/sr-1/attachments/f-1',
    );
  });

  it('the signed copy filed, by the file and the record’s version alone (P5.W6a)', async () => {
    const file = new File(['%PDF'], 'signed.pdf', { type: 'application/pdf' });
    vi.mocked(upload).mockResolvedValueOnce(undefined);
    const sent = { id: 'sr-1', file, version: 3 };
    await expect(press(useFileSupplierReturnSignedCopy, sent)).resolves.toBeUndefined();
    const [path, form] = vi.mocked(upload).mock.lastCall ?? [];
    expect(path).toBe('/administration/supplier-returns/sr-1/signed-copy');
    expect([...(form as FormData).entries()]).toEqual([
      ['file', file],
      ['version', '3'],
    ]);
  });

  it('the signed copy taken off by that version, and its bytes read under the record', async () => {
    vi.mocked(del).mockResolvedValueOnce(undefined);
    await expect(
      press(useRemoveSupplierReturnSignedCopy, { id: 'sr-1', version: 3 }),
    ).resolves.toBeUndefined();
    expect(del).toHaveBeenCalledExactlyOnceWith(
      '/administration/supplier-returns/sr-1/signed-copy?version=3',
    );
    void fetchSupplierReturnSignedCopy('sr-1');
    expect(fetchBlob).toHaveBeenCalledExactlyOnceWith(
      '/administration/supplier-returns/sr-1/signed-copy',
    );
  });
});
