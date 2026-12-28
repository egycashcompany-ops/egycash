// How the opening balances' hooks read and write (P5 plan §4.1, §9.4; P5.W2): the register asked for as the
// page hands it; the record asking again while a file of it is being scanned, for no signal says that a
// scan has answered; and each write handing the API what the screen handed it. What each re-reads after its
// answer is in `administration-keys.spec.ts` and `act-rereads.spec.ts`. The specs have no DOM, so each hook
// is called for the options it hands the query or the mutation, over an api client that is watched.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as clientModule from '../../../shared/lib/api-client';
import { del, fetchBlob, get, getPage, patch, post, upload } from '../../../shared/lib/api-client';
import { pageOf } from '../screen-fixtures';
import { evidenceFile, openingDraft, openingPosted, openingRow } from '../stock-fixtures';
import { openingBalanceKey, openingBalanceListKey } from './administration-keys';
import { fetchOpeningBalanceAttachment } from './opening-balances-api';
import {
  useAddOpeningBalanceAttachment,
  useCancelOpeningBalance,
  useCreateOpeningBalance,
  useOpeningBalance,
  useOpeningBalances,
  usePostOpeningBalance,
  useRemoveOpeningBalanceAttachment,
  useUpdateOpeningBalance,
} from './opening-balances-queries';

vi.mock('@tanstack/react-query', async (original) => ({
  ...(await original<object>()),
  useQuery: (options: unknown) => options,
  useMutation: (options: unknown) => options,
  useQueryClient: () => ({}),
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

const START = Date.parse('2026-12-22T09:00:00.000Z');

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
    const params = { page: 2, pageSize: 25, status: 'draft,posted', warehouseId: 'w-1' };
    const read = optionsOf(useOpeningBalances(params));
    expect(read.queryKey).toEqual(openingBalanceListKey(params));
    expect(read.placeholderData?.('before')).toBe('before');
    vi.mocked(getPage).mockResolvedValue(pageOf([openingRow()]));
    await expect(read.queryFn()).resolves.toEqual(pageOf([openingRow()]));
    expect(decodeURIComponent(String(vi.mocked(getPage).mock.lastCall?.[0]))).toBe(
      '/administration/opening-balances?page=2&pageSize=25&status=draft,posted&warehouseId=w-1',
    );
  });

  it('ask for a record once by its id, and not at all without one', () => {
    const read = optionsOf(useOpeningBalance('ob-1'));
    expect(read).toMatchObject({
      queryKey: openingBalanceKey('ob-1'),
      enabled: true,
      retry: false,
      refetchOnWindowFocus: true,
    });
    void read.queryFn();
    expect(get).toHaveBeenCalledExactlyOnceWith('/administration/opening-balances/ob-1');
    expect(optionsOf(useOpeningBalance('')).enabled).toBe(false);
  });

  it('ask for it again while a file is being scanned: soon at first, then less often, and no more once it answered', () => {
    const { refetchInterval, refetchIntervalInBackground } = optionsOf(useOpeningBalance('ob-1'));
    const query = { state: { data: undefined as unknown } };
    const shows = (...states: ('blocked' | 'clean' | 'pending')[]): number | false => {
      query.state.data = openingDraft({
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
});

describe('a write hands the API what the screen handed it', () => {
  const press = (hook: () => unknown, input: unknown): Promise<unknown> =>
    (hook() as { mutationFn: (input: unknown) => Promise<unknown> }).mutationFn(input);

  it('a draft written, and an edit of one, each `undefined` to whoever may not read what it wrote', async () => {
    const draft = { warehouseId: 'w-1', asOfDate: '2026-12-15', lines: [] };
    vi.mocked(post).mockResolvedValueOnce(openingDraft()).mockResolvedValueOnce(undefined);
    await expect(press(useCreateOpeningBalance, draft)).resolves.toEqual(openingDraft());
    expect(post).toHaveBeenCalledExactlyOnceWith('/administration/opening-balances', draft);
    await expect(press(useCreateOpeningBalance, draft)).resolves.toBeUndefined();
    const edit = { id: 'ob-1', body: { notes: null, version: 2 } };
    vi.mocked(patch).mockResolvedValueOnce(openingDraft()).mockResolvedValueOnce(undefined);
    await expect(press(useUpdateOpeningBalance, edit)).resolves.toEqual(openingDraft());
    expect(patch).toHaveBeenCalledExactlyOnceWith(
      '/administration/opening-balances/ob-1',
      edit.body,
    );
    await expect(press(useUpdateOpeningBalance, edit)).resolves.toBeUndefined();
  });

  it.each([
    { act: 'post', hook: usePostOpeningBalance },
    { act: 'cancel', hook: useCancelOpeningBalance },
  ])('$act, and `undefined` to whoever may not read what it wrote', async ({ act, hook }) => {
    const body = { version: 2 };
    vi.mocked(post).mockResolvedValueOnce(openingPosted()).mockResolvedValueOnce(undefined);
    await expect(press(hook, { id: 'ob-1', body })).resolves.toEqual(openingPosted());
    expect(post).toHaveBeenCalledExactlyOnceWith(
      `/administration/opening-balances/ob-1/${act}`,
      body,
    );
    await expect(press(hook, { id: 'ob-1', body })).resolves.toBeUndefined();
  });

  it('a file attached, beside what it is and the version of its draft', async () => {
    const file = new File(['%PDF'], 'count.pdf', { type: 'application/pdf' });
    vi.mocked(upload).mockResolvedValueOnce(undefined);
    const sent = { id: 'ob-1', file, label: 'محضر الجرد', version: 2 };
    await expect(press(useAddOpeningBalanceAttachment, sent)).resolves.toBeUndefined();
    const [path, form] = vi.mocked(upload).mock.lastCall ?? [];
    expect(path).toBe('/administration/opening-balances/ob-1/attachments');
    expect([...(form as FormData).entries()]).toEqual([
      ['file', file],
      ['label', 'محضر الجرد'],
      ['version', '2'],
    ]);
  });

  it('a file taken off by the version of its draft, and its bytes read under the record', async () => {
    vi.mocked(del).mockResolvedValueOnce(undefined);
    await expect(
      press(useRemoveOpeningBalanceAttachment, { id: 'ob-1', attachmentId: 'f-1', version: 2 }),
    ).resolves.toBeUndefined();
    expect(del).toHaveBeenCalledExactlyOnceWith(
      '/administration/opening-balances/ob-1/attachments/f-1?version=2',
    );
    void fetchOpeningBalanceAttachment('ob-1', 'f-1');
    expect(fetchBlob).toHaveBeenCalledExactlyOnceWith(
      '/administration/opening-balances/ob-1/attachments/f-1',
    );
  });
});
