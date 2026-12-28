// How the stock adjustments' hooks read and write (P5 plan §4.1, §9.4; P5.W1b, P5.W1c): each list asked
// for as the page hands it; the record asking again while a file of it or its signed copy is being
// scanned, for no signal says that a scan has answered; and each write handing the API what the screen
// handed it. What each re-reads after its answer is in `administration-keys.spec.ts` and
// `act-rereads.spec.ts`. The specs have no DOM, so each hook is called for the options it hands the query
// or the mutation, over an api client that is watched.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as clientModule from '../../../shared/lib/api-client';
import { del, fetchBlob, get, getPage, patch, post, upload } from '../../../shared/lib/api-client';
import { signedCopy } from '../rfq-fixtures';
import { pageOf } from '../screen-fixtures';
import {
  adjustmentAwaiting,
  adjustmentDetail,
  adjustmentDraft,
  adjustmentPaper,
  adjustmentRow,
  evidenceFile,
} from '../stock-fixtures';
import {
  stockAdjustmentKey,
  stockAdjustmentListKey,
  stockAdjustmentsAwaitingDecisionKey,
} from './administration-keys';
import {
  fetchStockAdjustmentAttachment,
  fetchStockAdjustmentSignedCopy,
  printStockAdjustment,
} from './stock-adjustments-api';
import {
  useAddStockAdjustmentAttachment,
  useCancelStockAdjustment,
  useCreateStockAdjustment,
  useDecideStockAdjustment,
  useFileStockAdjustmentSignedCopy,
  useRemoveStockAdjustmentAttachment,
  useRemoveStockAdjustmentSignedCopy,
  useReturnStockAdjustment,
  useStockAdjustment,
  useStockAdjustments,
  useStockAdjustmentsAwaitingDecision,
  useSubmitStockAdjustment,
  useUpdateStockAdjustment,
} from './stock-adjustments-queries';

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
  retry?: boolean;
  refetchInterval: (query: { state: { data: unknown } }) => number | false;
  refetchIntervalInBackground?: boolean;
  refetchOnWindowFocus?: boolean;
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

describe('the two lists', () => {
  it('ask for the register by what the page hands them, and keep the last page meanwhile', async () => {
    const params = { page: 2, pageSize: 25, status: 'draft,posted', warehouseId: 'w-1' };
    const read = optionsOf(useStockAdjustments(params));
    expect(read.queryKey).toEqual(stockAdjustmentListKey(params));
    expect(read.placeholderData?.('before')).toBe('before');
    vi.mocked(getPage).mockResolvedValue(pageOf([adjustmentRow()]));
    await expect(read.queryFn()).resolves.toEqual(pageOf([adjustmentRow()]));
    expect(decodeURIComponent(String(vi.mocked(getPage).mock.lastCall?.[0]))).toBe(
      '/administration/stock-adjustments?page=2&pageSize=25&status=draft,posted&warehouseId=w-1',
    );
  });

  it('ask for what awaits a decision, again on the return to the tab, and not for whoever may not', async () => {
    const params = { page: 1, pageSize: 25 };
    const read = optionsOf(useStockAdjustmentsAwaitingDecision(params));
    expect(read).toMatchObject({
      queryKey: stockAdjustmentsAwaitingDecisionKey(params),
      enabled: true,
      refetchOnWindowFocus: true,
    });
    expect(read.placeholderData?.('before')).toBe('before');
    vi.mocked(getPage).mockResolvedValue(pageOf([adjustmentAwaiting()]));
    await read.queryFn();
    expect(getPage).toHaveBeenCalledExactlyOnceWith(
      '/administration/stock-adjustments/awaiting-decision?page=1&pageSize=25',
    );
    expect(optionsOf(useStockAdjustmentsAwaitingDecision(params, false)).enabled).toBe(false);
  });
});

describe('the record', () => {
  it('is asked for once by its id, and not at all without one', () => {
    const read = optionsOf(useStockAdjustment('adj-1'));
    expect(read).toMatchObject({
      queryKey: stockAdjustmentKey('adj-1'),
      enabled: true,
      retry: false,
      refetchOnWindowFocus: true,
    });
    void read.queryFn();
    expect(get).toHaveBeenCalledExactlyOnceWith('/administration/stock-adjustments/adj-1');
    expect(optionsOf(useStockAdjustment('')).enabled).toBe(false);
  });

  it('asks again while a file is being scanned: soon at first, then less often, and no more once it answered', () => {
    const { refetchInterval, refetchIntervalInBackground } = optionsOf(useStockAdjustment('adj-1'));
    const query = { state: { data: undefined as unknown } };
    const shows = (...states: ('blocked' | 'clean' | 'pending')[]): number | false => {
      query.state.data = adjustmentDetail({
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

  it('asks again while the signed copy is being scanned too, on one wait with its files (P5.W6a)', () => {
    const { refetchInterval } = optionsOf(useStockAdjustment('adj-1'));
    const query = { state: { data: undefined as unknown } };
    const shows = (
      scanStatus: 'blocked' | 'clean' | 'pending',
      file: 'clean' | 'pending' = 'clean',
    ): number | false => {
      query.state.data = adjustmentDetail({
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

  it('a draft written, and an edit of one, each `undefined` to whoever may not read what it wrote', async () => {
    const draft = { warehouseId: 'w-1', lines: [] };
    vi.mocked(post).mockResolvedValueOnce(adjustmentDraft()).mockResolvedValueOnce(undefined);
    await expect(press(useCreateStockAdjustment, draft)).resolves.toEqual(adjustmentDraft());
    expect(post).toHaveBeenCalledExactlyOnceWith('/administration/stock-adjustments', draft);
    await expect(press(useCreateStockAdjustment, draft)).resolves.toBeUndefined();
    const edit = { id: 'adj-1', body: { notes: null, version: 3 } };
    vi.mocked(patch).mockResolvedValueOnce(adjustmentDraft()).mockResolvedValueOnce(undefined);
    await expect(press(useUpdateStockAdjustment, edit)).resolves.toEqual(adjustmentDraft());
    expect(patch).toHaveBeenCalledExactlyOnceWith(
      '/administration/stock-adjustments/adj-1',
      edit.body,
    );
    await expect(press(useUpdateStockAdjustment, edit)).resolves.toBeUndefined();
  });

  it.each([
    { act: 'submit', hook: useSubmitStockAdjustment, body: { version: 3 } },
    {
      act: 'decide',
      hook: useDecideStockAdjustment,
      body: { version: 3, decision: 'approved', comment: null },
    },
    {
      act: 'return',
      hook: useReturnStockAdjustment,
      body: { version: 3, reason: 'راجعوا الكمية' },
    },
    { act: 'cancel', hook: useCancelStockAdjustment, body: { version: 3 } },
  ])('$act, and `undefined` to whoever may not read what it wrote', async ({ act, hook, body }) => {
    vi.mocked(post).mockResolvedValueOnce(adjustmentDetail()).mockResolvedValueOnce(undefined);
    await expect(press(hook, { id: 'adj-1', body })).resolves.toEqual(adjustmentDetail());
    expect(post).toHaveBeenCalledExactlyOnceWith(
      `/administration/stock-adjustments/adj-1/${act}`,
      body,
    );
    await expect(press(hook, { id: 'adj-1', body })).resolves.toBeUndefined();
  });

  it('the print, which its page asks for with no hook: nothing but the adjustment it is of', async () => {
    vi.mocked(post).mockResolvedValueOnce(adjustmentPaper());
    await expect(printStockAdjustment('adj-1')).resolves.toEqual(adjustmentPaper());
    expect(post).toHaveBeenCalledExactlyOnceWith(
      '/administration/stock-adjustments/adj-1/print',
      {},
    );
  });

  it('a file attached, beside what it is and the version of its draft', async () => {
    const file = new File(['%PDF'], 'damage.pdf', { type: 'application/pdf' });
    vi.mocked(upload).mockResolvedValueOnce(undefined);
    const sent = { id: 'adj-1', file, label: 'صورة التلف', version: 3 };
    await expect(press(useAddStockAdjustmentAttachment, sent)).resolves.toBeUndefined();
    const [path, form] = vi.mocked(upload).mock.lastCall ?? [];
    expect(path).toBe('/administration/stock-adjustments/adj-1/attachments');
    expect([...(form as FormData).entries()]).toEqual([
      ['file', file],
      ['label', 'صورة التلف'],
      ['version', '3'],
    ]);
  });

  it('a file taken off by the version of its draft, and its bytes read under the record', async () => {
    vi.mocked(del).mockResolvedValueOnce(undefined);
    await expect(
      press(useRemoveStockAdjustmentAttachment, { id: 'adj-1', attachmentId: 'f-1', version: 3 }),
    ).resolves.toBeUndefined();
    expect(del).toHaveBeenCalledExactlyOnceWith(
      '/administration/stock-adjustments/adj-1/attachments/f-1?version=3',
    );
    void fetchStockAdjustmentAttachment('adj-1', 'f-1');
    expect(fetchBlob).toHaveBeenCalledExactlyOnceWith(
      '/administration/stock-adjustments/adj-1/attachments/f-1',
    );
  });

  it('the signed copy filed, by the file and the record’s version alone (P5.W6a)', async () => {
    const file = new File(['%PDF'], 'signed.pdf', { type: 'application/pdf' });
    vi.mocked(upload).mockResolvedValueOnce(undefined);
    const sent = { id: 'adj-1', file, version: 4 };
    await expect(press(useFileStockAdjustmentSignedCopy, sent)).resolves.toBeUndefined();
    const [path, form] = vi.mocked(upload).mock.lastCall ?? [];
    expect(path).toBe('/administration/stock-adjustments/adj-1/signed-copy');
    expect([...(form as FormData).entries()]).toEqual([
      ['file', file],
      ['version', '4'],
    ]);
  });

  it('the signed copy taken off by that version, and its bytes read under the record', async () => {
    vi.mocked(del).mockResolvedValueOnce(undefined);
    await expect(
      press(useRemoveStockAdjustmentSignedCopy, { id: 'adj-1', version: 4 }),
    ).resolves.toBeUndefined();
    expect(del).toHaveBeenCalledExactlyOnceWith(
      '/administration/stock-adjustments/adj-1/signed-copy?version=4',
    );
    void fetchStockAdjustmentSignedCopy('adj-1');
    expect(fetchBlob).toHaveBeenCalledExactlyOnceWith(
      '/administration/stock-adjustments/adj-1/signed-copy',
    );
  });
});
