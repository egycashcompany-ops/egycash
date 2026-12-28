// How the goods receipts' hooks read and write (P5 plan §4.1, §9.4; P5.W3, P5.W4): the register and what is
// due asked for as the page hands them; an order's receipts by the order's id, and never another order's
// meanwhile (P5.W5a), nor what another receipt has left to return (P5.W4a); the record asking again while a
// file of it or its signed copy is being scanned, for no signal says that a scan has answered; and each write
// handing the API what the screen handed it. What each re-reads after its answer is in
// `administration-keys.spec.ts` and `act-rereads.spec.ts`. The specs have no DOM, so each hook is called for
// the options it hands the query or the mutation, over an api client that is watched.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as clientModule from '../../../shared/lib/api-client';
import { del, fetchBlob, get, getPage, patch, post, upload } from '../../../shared/lib/api-client';
import {
  orderReceipt,
  receiptCancelled,
  receiptDraft,
  receiptPaper,
  receiptPosted,
  receiptRow,
  receivableOrder,
} from '../goods-receipt-fixtures';
import { signedCopy } from '../rfq-fixtures';
import { pageOf } from '../screen-fixtures';
import { evidenceFile } from '../stock-fixtures';
import { returnableLines } from '../supplier-return-fixtures';
import {
  goodsReceiptKey,
  goodsReceiptListKey,
  itemListKey,
  orderGoodsReceiptsKey,
  receivableKey,
  returnableLinesKey,
} from './administration-keys';
import { useItemFilterSearch } from './catalog-queries';
import { fetchGoodsReceiptAttachment, fetchGoodsReceiptSignedCopy } from './goods-receipts-api';
import {
  useAddGoodsReceiptAttachment,
  useCancelGoodsReceipt,
  useCreateGoodsReceipt,
  useFileGoodsReceiptSignedCopy,
  useGoodsReceipt,
  useGoodsReceipts,
  useOrderGoodsReceipts,
  usePostGoodsReceipt,
  usePrintGoodsReceipt,
  useReceivable,
  useRemoveGoodsReceiptAttachment,
  useRemoveGoodsReceiptSignedCopy,
  useRereadGoodsReceipt,
  useReturnableLines,
  useUpdateGoodsReceipt,
} from './goods-receipts-queries';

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
  refetchOnWindowFocus?: boolean;
}
const optionsOf = (hook: unknown): ReadOptions => hook as ReadOptions;
const askedPage = (): string => decodeURIComponent(String(vi.mocked(getPage).mock.lastCall?.[0]));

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
    const params = { page: 2, pageSize: 25, status: 'draft,posted', purchaseOrderId: 'po-1' };
    const read = optionsOf(useGoodsReceipts(params));
    expect(read.queryKey).toEqual(goodsReceiptListKey(params));
    expect(read.placeholderData?.('before')).toBe('before');
    vi.mocked(getPage).mockResolvedValue(pageOf([receiptRow()]));
    await expect(read.queryFn()).resolves.toEqual(pageOf([receiptRow()]));
    expect(askedPage()).toBe(
      '/administration/goods-receipts?page=2&pageSize=25&status=draft,posted&purchaseOrderId=po-1',
    );
  });

  it('ask for what is due at an address of its own, again on the return to the tab, and not for whoever may not', async () => {
    const params = { page: 1, pageSize: 25, warehouseId: 'w-1' };
    const read = optionsOf(useReceivable(params));
    expect(read).toMatchObject({
      queryKey: receivableKey(params),
      enabled: true,
      refetchOnWindowFocus: true,
    });
    expect(read.placeholderData?.('before')).toBe('before');
    vi.mocked(getPage).mockResolvedValue(pageOf([receivableOrder()]));
    await expect(read.queryFn()).resolves.toEqual(pageOf([receivableOrder()]));
    expect(askedPage()).toBe(
      '/administration/goods-receipts/receivable?page=1&pageSize=25&warehouseId=w-1',
    );
    expect(optionsOf(useReceivable(params, false)).enabled).toBe(false);
  });

  it('ask for an order’s receipts by the order’s id, again on the return to the tab, and for none while the page asks for none', async () => {
    const read = optionsOf(useOrderGoodsReceipts('po-1', true));
    expect(read).toMatchObject({
      queryKey: orderGoodsReceiptsKey('po-1'),
      enabled: true,
      retry: false,
      refetchOnWindowFocus: true,
    });
    // Those of the order before would stand here as this one's.
    expect(read.placeholderData).toBeUndefined();
    vi.mocked(get).mockResolvedValue([orderReceipt()]);
    await expect(read.queryFn()).resolves.toEqual([orderReceipt()]);
    expect(get).toHaveBeenCalledExactlyOnceWith('/administration/goods-receipts/of-order/po-1');
    expect(optionsOf(useOrderGoodsReceipts('po-1', false)).enabled).toBe(false);
  });

  it('ask for what is left to return by the receipt’s id, again on the return to the tab, and only when the page asks', async () => {
    const read = optionsOf(useReturnableLines('gr-1', true));
    expect(read).toMatchObject({
      queryKey: returnableLinesKey('gr-1'),
      enabled: true,
      retry: false,
      refetchOnWindowFocus: true,
    });
    // What the receipt before has left would stand here as this one's.
    expect(read.placeholderData).toBeUndefined();
    vi.mocked(get).mockResolvedValue(returnableLines());
    await expect(read.queryFn()).resolves.toEqual(returnableLines());
    expect(get).toHaveBeenCalledExactlyOnceWith(
      '/administration/goods-receipts/returnable-lines?goodsReceiptId=gr-1',
    );
    expect(optionsOf(useReturnableLines('gr-1', false)).enabled).toBe(false);
  });

  it('ask for a record once by its id, and not at all without one', () => {
    const read = optionsOf(useGoodsReceipt('gr-1'));
    expect(read).toMatchObject({
      queryKey: goodsReceiptKey('gr-1'),
      enabled: true,
      retry: false,
      refetchOnWindowFocus: true,
    });
    void read.queryFn();
    expect(get).toHaveBeenCalledExactlyOnceWith('/administration/goods-receipts/gr-1');
    expect(optionsOf(useGoodsReceipt('')).enabled).toBe(false);
  });

  it('ask for it by its id once more after a stale save, for its form to be laid over', async () => {
    vi.mocked(get).mockResolvedValueOnce(receiptDraft({ version: 3 }));
    await expect(useRereadGoodsReceipt()('gr-1')).resolves.toEqual(receiptDraft({ version: 3 }));
    expect(get).toHaveBeenCalledExactlyOnceWith('/administration/goods-receipts/gr-1');
  });

  it('ask for it again while a file is being scanned: soon at first, then less often, and no more once it answered', () => {
    const { refetchInterval, refetchIntervalInBackground } = optionsOf(useGoodsReceipt('gr-1'));
    const query = { state: { data: undefined as unknown } };
    const shows = (...states: ('blocked' | 'clean' | 'pending')[]): number | false => {
      query.state.data = receiptDraft({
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
    const { refetchInterval } = optionsOf(useGoodsReceipt('gr-1'));
    const query = { state: { data: undefined as unknown } };
    const shows = (
      scanStatus: 'blocked' | 'clean' | 'pending',
      file: 'clean' | 'pending' = 'clean',
    ): number | false => {
      query.state.data = receiptPosted({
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

describe('the item filter’s search', () => {
  it('asks for every item by what was typed, retired and kept in no store alike', () => {
    const read = optionsOf(useItemFilterSearch('ورق', true));
    expect(read).toMatchObject({
      queryKey: itemListKey({ picker: 'ورق', all: true }),
      enabled: true,
    });
    vi.mocked(getPage).mockResolvedValue(pageOf([]));
    void read.queryFn();
    expect(askedPage()).toBe('/administration/items?search=ورق&page=1&pageSize=8');
  });

  it('asks nothing before a word is typed, nor for whoever may not search', () => {
    expect(optionsOf(useItemFilterSearch('  ', true)).enabled).toBe(false);
    expect(optionsOf(useItemFilterSearch('ورق', false)).enabled).toBe(false);
  });
});

describe('a write hands the API what the screen handed it', () => {
  const press = (hook: () => unknown, input: unknown): Promise<unknown> =>
    (hook() as { mutationFn: (input: unknown) => Promise<unknown> }).mutationFn(input);

  it('a new draft: the order, the store and what came, and `undefined` to whoever may not read it', async () => {
    const body = {
      purchaseOrderId: 'po-1',
      warehouseId: 'w-1',
      deliveryNoteNo: 'DN-78',
      lines: [{ poLineId: 'pl-1', deliveredQty: 50, acceptedQty: 50 }],
    };
    vi.mocked(post).mockResolvedValueOnce(receiptDraft()).mockResolvedValueOnce(undefined);
    await expect(press(useCreateGoodsReceipt, body)).resolves.toEqual(receiptDraft());
    expect(post).toHaveBeenCalledExactlyOnceWith('/administration/goods-receipts', body);
    await expect(press(useCreateGoodsReceipt, body)).resolves.toBeUndefined();
  });

  it('a draft’s edit: what changed and the version it was read at, and `undefined` as the create', async () => {
    const body = { deliveryNoteNo: null, version: 2 };
    vi.mocked(patch).mockResolvedValueOnce(receiptDraft()).mockResolvedValueOnce(undefined);
    await expect(press(useUpdateGoodsReceipt, { id: 'gr-1', body })).resolves.toEqual(
      receiptDraft(),
    );
    expect(patch).toHaveBeenCalledExactlyOnceWith('/administration/goods-receipts/gr-1', body);
    await expect(press(useUpdateGoodsReceipt, { id: 'gr-1', body })).resolves.toBeUndefined();
  });

  it.each([
    ['the posting', usePostGoodsReceipt, 'post', receiptPosted()],
    ['the cancel', useCancelGoodsReceipt, 'cancel', receiptCancelled()],
  ] as const)(
    '%s, and `undefined` to whoever may not read what it wrote',
    async (_name, hook, act, wrote) => {
      const body = { version: 2 };
      vi.mocked(post).mockResolvedValueOnce(wrote).mockResolvedValueOnce(undefined);
      await expect(press(hook, { id: 'gr-1', body })).resolves.toEqual(wrote);
      expect(post).toHaveBeenCalledExactlyOnceWith(
        `/administration/goods-receipts/gr-1/${act}`,
        body,
      );
      await expect(press(hook, { id: 'gr-1', body })).resolves.toBeUndefined();
    },
  );

  it('the print: nothing but the receipt it is of, answered by its paper', async () => {
    vi.mocked(post).mockResolvedValueOnce(receiptPaper());
    await expect(press(usePrintGoodsReceipt, 'gr-1')).resolves.toEqual(receiptPaper());
    expect(post).toHaveBeenCalledExactlyOnceWith('/administration/goods-receipts/gr-1/print', {});
  });

  it('a file attached, beside what it is and the version of its draft', async () => {
    const file = new File(['%PDF'], 'delivery-note.pdf', { type: 'application/pdf' });
    vi.mocked(upload).mockResolvedValueOnce(undefined);
    const sent = { id: 'gr-1', file, label: 'إذن تسليم المورد', version: 2 };
    await expect(press(useAddGoodsReceiptAttachment, sent)).resolves.toBeUndefined();
    const [path, form] = vi.mocked(upload).mock.lastCall ?? [];
    expect(path).toBe('/administration/goods-receipts/gr-1/attachments');
    expect([...(form as FormData).entries()]).toEqual([
      ['file', file],
      ['label', 'إذن تسليم المورد'],
      ['version', '2'],
    ]);
  });

  it('a file taken off by the version of its draft, and its bytes read under the record', async () => {
    vi.mocked(del).mockResolvedValueOnce(undefined);
    await expect(
      press(useRemoveGoodsReceiptAttachment, { id: 'gr-1', attachmentId: 'f-1', version: 2 }),
    ).resolves.toBeUndefined();
    expect(del).toHaveBeenCalledExactlyOnceWith(
      '/administration/goods-receipts/gr-1/attachments/f-1?version=2',
    );
    void fetchGoodsReceiptAttachment('gr-1', 'f-1');
    expect(fetchBlob).toHaveBeenCalledExactlyOnceWith(
      '/administration/goods-receipts/gr-1/attachments/f-1',
    );
  });

  it('the signed copy filed, by the file and the record’s version alone (P5.W6a)', async () => {
    const file = new File(['%PDF'], 'signed.pdf', { type: 'application/pdf' });
    vi.mocked(upload).mockResolvedValueOnce(undefined);
    const sent = { id: 'gr-1', file, version: 3 };
    await expect(press(useFileGoodsReceiptSignedCopy, sent)).resolves.toBeUndefined();
    const [path, form] = vi.mocked(upload).mock.lastCall ?? [];
    expect(path).toBe('/administration/goods-receipts/gr-1/signed-copy');
    expect([...(form as FormData).entries()]).toEqual([
      ['file', file],
      ['version', '3'],
    ]);
  });

  it('the signed copy taken off by that version, and its bytes read under the record', async () => {
    vi.mocked(del).mockResolvedValueOnce(undefined);
    await expect(
      press(useRemoveGoodsReceiptSignedCopy, { id: 'gr-1', version: 3 }),
    ).resolves.toBeUndefined();
    expect(del).toHaveBeenCalledExactlyOnceWith(
      '/administration/goods-receipts/gr-1/signed-copy?version=3',
    );
    void fetchGoodsReceiptSignedCopy('gr-1');
    expect(fetchBlob).toHaveBeenCalledExactlyOnceWith(
      '/administration/goods-receipts/gr-1/signed-copy',
    );
  });
});
