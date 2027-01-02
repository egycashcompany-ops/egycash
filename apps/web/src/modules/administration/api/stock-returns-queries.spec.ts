// How the stock returns' hooks read and write (P6 plan §4.1, §9.4; P6.W4a, P6.W4b): the register asked for as
// the page hands it, and not while the page waits; the record by its id, once, and again on the return to the
// tab; and while a file is scanned; and each write handing the API what the screen handed it. What each
// re-reads after its answer is in `act-rereads.spec.ts`.
// The specs have no DOM, so each hook is called for the options it hands the query or the mutation, over an api
// client that is watched.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as clientModule from '../../../shared/lib/api-client';
import { del, fetchBlob, get, getPage, patch, post, upload } from '../../../shared/lib/api-client';
import { pageOf } from '../screen-fixtures';
import { evidenceFile } from '../stock-fixtures';
import { stockReturnCancelled, stockReturnDraft, stockReturnRow } from '../stock-return-fixtures';
import { stockReturnKey, stockReturnListKey } from './administration-keys';
import { fetchStockReturnAttachment } from './stock-returns-api';
import {
  useAddStockReturnAttachment,
  useCancelStockReturn,
  useCreateStockReturn,
  usePostStockReturn,
  useRemoveStockReturnAttachment,
  useRereadStockReturn,
  useStockReturn,
  useStockReturns,
  useUpdateStockReturn,
} from './stock-returns-queries';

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
  refetchInterval: (query: { state: { data: unknown } }) => number | false;
  refetchIntervalInBackground?: boolean;
  placeholderData?: (prev: unknown) => unknown;
}
const optionsOf = (hook: unknown): ReadOptions => hook as ReadOptions;
const AT = '/administration/stock-returns';

beforeEach(() => {
  for (const call of [del, fetchBlob, get, getPage, patch, post, upload])
    vi.mocked(call).mockReset();
});

describe('the reads', () => {
  it('ask for the register by what the page hands them, and keep the last page meanwhile', async () => {
    const params = { page: 2, pageSize: 25, status: 'draft', stockIssueId: 'si-1' };
    const read = optionsOf(useStockReturns(params, true));
    expect(read).toMatchObject({ queryKey: stockReturnListKey(params), enabled: true });
    expect(read.placeholderData?.('before')).toBe('before');
    vi.mocked(getPage).mockResolvedValue(pageOf([stockReturnRow()]));
    await expect(read.queryFn()).resolves.toEqual(pageOf([stockReturnRow()]));
    expect(getPage).toHaveBeenCalledExactlyOnceWith(
      `${AT}?page=2&pageSize=25&status=draft&stockIssueId=si-1`,
    );
    // While the departments' names are not known, the page asks for nothing.
    expect(optionsOf(useStockReturns(params, false)).enabled).toBe(false);
  });

  it('ask for a record once by its id, and again on the return to the tab', async () => {
    const read = optionsOf(useStockReturn('rt-1'));
    expect(read).toMatchObject({
      queryKey: stockReturnKey('rt-1'),
      enabled: true,
      retry: false,
      refetchOnWindowFocus: true,
    });
    // The one before would stand here as this one.
    expect(read.placeholderData).toBeUndefined();
    vi.mocked(get).mockResolvedValue(stockReturnDraft());
    await expect(read.queryFn()).resolves.toEqual(stockReturnDraft());
    expect(get).toHaveBeenCalledExactlyOnceWith(`${AT}/rt-1`);
    expect(optionsOf(useStockReturn('')).enabled).toBe(false);
  });

  it('ask for a record again while a file of it is scanned, in the tab that is open, and no more once it answered', () => {
    const { refetchInterval, refetchIntervalInBackground } = optionsOf(useStockReturn('rt-1'));
    const query = { state: { data: undefined as unknown } };
    const shows = (...states: ('blocked' | 'clean' | 'pending')[]): number | false => {
      query.state.data = stockReturnDraft({
        attachments: states.map((scanStatus, index) =>
          evidenceFile({ attachmentId: `f-${String(index)}`, scanStatus }),
        ),
      });
      return refetchInterval(query);
    };
    expect(refetchInterval(query)).toBe(false);
    expect(shows()).toBe(false);
    expect(shows('clean', 'pending')).toBe(5_000);
    expect(shows('clean', 'blocked')).toBe(false);
    expect(refetchIntervalInBackground).toBe(false);
  });

  it('ask for the record by its id once more after a stale save, for its form to be laid over (P6.W4b)', async () => {
    vi.mocked(get).mockResolvedValueOnce(stockReturnDraft({ version: 3 }));
    await expect(useRereadStockReturn()('rt-1')).resolves.toEqual(stockReturnDraft({ version: 3 }));
    expect(get).toHaveBeenCalledExactlyOnceWith(`${AT}/rt-1`);
  });

  it('ask for a file’s bytes under the record’s own read', async () => {
    const bytes = new Blob(['x']);
    vi.mocked(fetchBlob).mockResolvedValue(bytes);
    await expect(fetchStockReturnAttachment('rt-1', 'f-1')).resolves.toBe(bytes);
    expect(fetchBlob).toHaveBeenCalledExactlyOnceWith(`${AT}/rt-1/attachments/f-1`);
  });
});

describe('a write hands the API what the screen handed it', () => {
  const press = (hook: () => unknown, input: unknown): Promise<unknown> =>
    (hook() as { mutationFn: (input: unknown) => Promise<unknown> }).mutationFn(input);

  it('a new one: its body, and a draft’s edit by its id, and `undefined` to whoever may not read it (P6.W4b)', async () => {
    const body = { stockIssueId: 'si-1', returnedByEmployeeId: 'e-1', lines: [] };
    vi.mocked(post).mockResolvedValueOnce(stockReturnDraft()).mockResolvedValueOnce(undefined);
    await expect(press(useCreateStockReturn, body)).resolves.toEqual(stockReturnDraft());
    expect(post).toHaveBeenCalledExactlyOnceWith(AT, body);
    await expect(press(useCreateStockReturn, body)).resolves.toBeUndefined();

    const edited = { version: 2, notes: null };
    vi.mocked(patch).mockResolvedValueOnce(stockReturnDraft()).mockResolvedValueOnce(undefined);
    await expect(press(useUpdateStockReturn, { id: 'rt-1', body: edited })).resolves.toEqual(
      stockReturnDraft(),
    );
    expect(patch).toHaveBeenCalledExactlyOnceWith(`${AT}/rt-1`, edited);
    await expect(
      press(useUpdateStockReturn, { id: 'rt-1', body: edited }),
    ).resolves.toBeUndefined();
  });

  it.each([
    ['posting', usePostStockReturn, 'post'],
    ['cancel', useCancelStockReturn, 'cancel'],
  ] as const)(
    'a draft’s %s: the version it was read at, and `undefined` to whoever may not read it',
    async (_act, hook, path) => {
      const body = { version: 2 };
      vi.mocked(post)
        .mockResolvedValueOnce(stockReturnCancelled())
        .mockResolvedValueOnce(undefined);
      await expect(press(hook, { id: 'rt-1', body })).resolves.toEqual(stockReturnCancelled());
      expect(post).toHaveBeenCalledExactlyOnceWith(`${AT}/rt-1/${path}`, body);
      await expect(press(hook, { id: 'rt-1', body })).resolves.toBeUndefined();
    },
  );

  it('a file with what it is, and a file’s removal by the version alone, and `undefined` as the two before', async () => {
    const file = new File(['x'], 'damage.jpg', { type: 'image/jpeg' });
    vi.mocked(upload).mockResolvedValueOnce(stockReturnDraft()).mockResolvedValueOnce(undefined);
    const added = { id: 'rt-1', file, label: 'صورة التلف', version: 2 };
    await expect(press(useAddStockReturnAttachment, added)).resolves.toEqual(stockReturnDraft());
    const [path, form] = vi.mocked(upload).mock.calls[0] ?? [];
    expect(path).toBe(`${AT}/rt-1/attachments`);
    expect(Object.fromEntries(form as FormData)).toEqual({
      file: expect.objectContaining({ name: 'damage.jpg' }) as File,
      label: 'صورة التلف',
      version: '2',
    });
    await expect(press(useAddStockReturnAttachment, added)).resolves.toBeUndefined();

    vi.mocked(del).mockResolvedValueOnce(stockReturnDraft()).mockResolvedValueOnce(undefined);
    const removed = { id: 'rt-1', attachmentId: 'f-1', version: 3 };
    await expect(press(useRemoveStockReturnAttachment, removed)).resolves.toEqual(
      stockReturnDraft(),
    );
    expect(del).toHaveBeenCalledExactlyOnceWith(`${AT}/rt-1/attachments/f-1?version=3`);
    await expect(press(useRemoveStockReturnAttachment, removed)).resolves.toBeUndefined();
  });
});
