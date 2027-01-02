// How the material requests' hooks read and write (P6 plan §4.1, §9.4; P6.W1a): each list asked for as the
// page hands it, and kept while the next is read; the record asking again while a file of it is being
// scanned, for no signal says that a scan has answered; a draft's files sent and taken off by the version
// their reader saw; each act sent to its own route (P6.W1b); and the stores a request may ask, its create, its
// edit, and the record a stale edit is laid over (P6.W2). What a write re-reads after its answer is in
// `administration-keys.spec.ts` and `act-rereads.spec.ts`. The specs have no DOM, so each hook is called for the options it hands the query
// or the mutation, over an api client that is watched.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CancelledError, type QueryClient } from '@tanstack/react-query';
import type * as clientModule from '../../../shared/lib/api-client';
import { del, fetchBlob, get, getPage, patch, post, upload } from '../../../shared/lib/api-client';
import {
  materialAwaiting,
  materialDraft,
  materialReturned,
  materialRow,
} from '../material-request-fixtures';
import { requestFile } from '../purchase-request-fixtures';
import { pageOf } from '../screen-fixtures';
import { STORE } from '../stock-fixtures';
import {
  materialRequestKey,
  materialRequestListKey,
  materialRequestsAwaitingDecisionKey,
  requestableWarehousesKey,
} from './administration-keys';
import { fetchMaterialRequestAttachment } from './material-requests-api';
import {
  rereadMaterialRequest,
  useAddMaterialRequestAttachment,
  useCancelMaterialRequest,
  useCancelMaterialRequestRemainder,
  useCreateMaterialRequest,
  useDecideMaterialRequest,
  useMaterialRequest,
  useMaterialRequests,
  useMaterialRequestsAwaitingDecision,
  useRemoveMaterialRequestAttachment,
  useRequestableWarehouses,
  useReturnMaterialRequest,
  useSubmitMaterialRequest,
  useUpdateMaterialRequest,
} from './material-requests-queries';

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

const START = Date.parse('2027-01-03T09:00:00.000Z');

beforeEach(() => {
  for (const call of [del, fetchBlob, get, getPage, patch, post, upload])
    vi.mocked(call).mockReset();
  vi.useFakeTimers();
  vi.setSystemTime(START);
});
afterEach(() => {
  vi.useRealTimers();
});

describe('the two lists', () => {
  it('ask for the register by what the page hands them, keep the last page meanwhile, and may wait', async () => {
    const params = { page: 2, pageSize: 25, status: 'draft,approved', departmentIds: 'd-1,d-2' };
    const read = optionsOf(useMaterialRequests(params));
    expect(read).toMatchObject({ queryKey: materialRequestListKey(params), enabled: true });
    expect(read.placeholderData?.('before')).toBe('before');
    vi.mocked(getPage).mockResolvedValue(pageOf([materialRow()]));
    await expect(read.queryFn()).resolves.toEqual(pageOf([materialRow()]));
    expect(decodeURIComponent(String(vi.mocked(getPage).mock.lastCall?.[0]))).toBe(
      '/administration/material-requests?page=2&pageSize=25&status=draft,approved&departmentIds=d-1,d-2',
    );
    expect(optionsOf(useMaterialRequests(params, false)).enabled).toBe(false);
  });

  it('ask for what awaits a decision, again on the return to the tab, and not for whoever may not', async () => {
    const params = { page: 1, pageSize: 25 };
    const read = optionsOf(useMaterialRequestsAwaitingDecision(params));
    expect(read).toMatchObject({
      queryKey: materialRequestsAwaitingDecisionKey(params),
      enabled: true,
      refetchOnWindowFocus: true,
    });
    expect(read.placeholderData?.('before')).toBe('before');
    vi.mocked(getPage).mockResolvedValue(pageOf([materialAwaiting()]));
    await read.queryFn();
    expect(getPage).toHaveBeenCalledExactlyOnceWith(
      '/administration/material-requests/awaiting-decision?page=1&pageSize=25',
    );
    expect(optionsOf(useMaterialRequestsAwaitingDecision(params, false)).enabled).toBe(false);
  });
});

describe('the record', () => {
  it('is asked for once by its id, and not at all without one', () => {
    const read = optionsOf(useMaterialRequest('mr-1'));
    expect(read).toMatchObject({
      queryKey: materialRequestKey('mr-1'),
      enabled: true,
      retry: false,
      refetchOnWindowFocus: true,
    });
    void read.queryFn();
    expect(get).toHaveBeenCalledExactlyOnceWith('/administration/material-requests/mr-1');
    expect(optionsOf(useMaterialRequest('')).enabled).toBe(false);
  });

  it('asks again while a file is being scanned: soon at first, then less often, and no more once it answered', () => {
    const { refetchInterval, refetchIntervalInBackground } = optionsOf(useMaterialRequest('mr-1'));
    const query = { state: { data: undefined as unknown } };
    const shows = (...states: ('blocked' | 'clean' | 'pending')[]): number | false => {
      query.state.data = materialDraft({
        attachments: states.map((scanStatus, index) =>
          requestFile({ attachmentId: `f-${String(index)}`, scanStatus }),
        ),
      });
      return refetchInterval(query);
    };
    expect(refetchInterval(query)).toBe(false);
    // It has no paper to sign, and so no signed copy to wait for.
    expect(materialDraft()).not.toHaveProperty('signedCopy');
    expect(shows()).toBe(false);
    expect(shows('clean', 'pending')).toBe(5_000);
    vi.setSystemTime(START + 20_000);
    expect(shows('clean', 'pending')).toBe(20_000);
    expect(shows('clean', 'blocked')).toBe(false);
    // A hidden tab waits for the reader's return, which reads it.
    expect(refetchIntervalInBackground).toBe(false);
  });
});

const press = (hook: () => unknown, input: unknown): Promise<unknown> =>
  (hook() as { mutationFn: (input: unknown) => Promise<unknown> }).mutationFn(input);

describe('the stores a request may ask (P6.W2)', () => {
  it('are read whole, of the branch for a new one and of its own branch for a draft, and not asked twice', async () => {
    vi.mocked(get).mockResolvedValue([STORE]);
    const fresh = optionsOf(useRequestableWarehouses());
    expect(fresh).toMatchObject({ queryKey: requestableWarehousesKey(), retry: false });
    await expect(fresh.queryFn()).resolves.toEqual([STORE]);
    expect(get).toHaveBeenLastCalledWith('/administration/material-requests/warehouses');
    const drafts = optionsOf(useRequestableWarehouses('mr-1'));
    expect(drafts.queryKey).toEqual(requestableWarehousesKey('mr-1'));
    await drafts.queryFn();
    expect(get).toHaveBeenLastCalledWith(
      '/administration/material-requests/warehouses?materialRequestId=mr-1',
    );
  });
});

describe('a draft written', () => {
  it('goes to the register when it is new and to itself when it is edited, and may be answered nothing', async () => {
    const lines = [{ itemId: 'i-1', unitId: 'u-1', qty: 2 }];
    const body = { warehouseId: STORE.warehouseId, lines };
    vi.mocked(post).mockResolvedValueOnce(materialDraft()).mockResolvedValueOnce(undefined);
    await expect(press(useCreateMaterialRequest, body)).resolves.toEqual(materialDraft());
    expect(post).toHaveBeenCalledExactlyOnceWith('/administration/material-requests', body);
    await expect(press(useCreateMaterialRequest, body)).resolves.toBeUndefined();
    const edit = { id: 'mr-2', body: { version: 3, lines } };
    vi.mocked(patch).mockResolvedValueOnce(materialDraft()).mockResolvedValueOnce(undefined);
    await expect(press(useUpdateMaterialRequest, edit)).resolves.toEqual(materialDraft());
    expect(patch).toHaveBeenCalledExactlyOnceWith(
      '/administration/material-requests/mr-2',
      edit.body,
    );
    await expect(press(useUpdateMaterialRequest, edit)).resolves.toBeUndefined();
  });

  it('is read anew after a stale edit, once more where the read was dropped, and fails where it failed', async () => {
    const fetchQuery = vi.fn();
    const qc = { fetchQuery } as unknown as QueryClient;
    fetchQuery
      .mockRejectedValueOnce(new CancelledError())
      .mockResolvedValueOnce(materialReturned());
    await expect(rereadMaterialRequest(qc, 'mr-1')).resolves.toEqual(materialReturned());
    expect(fetchQuery).toHaveBeenCalledTimes(2);
    expect(fetchQuery).toHaveBeenLastCalledWith(
      expect.objectContaining({ queryKey: materialRequestKey('mr-1'), staleTime: 0 }),
    );
    const failed = new Error('lost');
    fetchQuery.mockReset().mockRejectedValue(failed);
    await expect(rereadMaterialRequest(qc, 'mr-1')).rejects.toBe(failed);
    expect(fetchQuery).toHaveBeenCalledOnce();
  });
});

describe('an act', () => {
  it.each([
    ['submit', useSubmitMaterialRequest, { version: 3 }],
    ['decide', useDecideMaterialRequest, { version: 3, decision: 'rejected', comment: 'لا حاجة' }],
    ['return', useReturnMaterialRequest, { version: 3, reason: 'راجعوا الكمية' }],
    ['cancel', useCancelMaterialRequest, { version: 3, reason: 'لم يعد مطلوبًا' }],
    [
      'cancel-remainder',
      useCancelMaterialRequestRemainder,
      { version: 3, reason: 'لم يعد مطلوبًا', lines: [{ lineId: 'l-1', qty: 2 }] },
    ],
  ] as const)(
    'goes to its own route, and may be answered nothing: %s',
    async (name, hook, body) => {
      vi.mocked(post).mockResolvedValueOnce(materialDraft()).mockResolvedValueOnce(undefined);
      await expect(press(hook, { id: 'mr-2', body })).resolves.toEqual(materialDraft());
      expect(post).toHaveBeenCalledExactlyOnceWith(
        `/administration/material-requests/mr-2/${name}`,
        body,
      );
      // Whoever may do it and not read it.
      await expect(press(hook, { id: 'mr-2', body })).resolves.toBeUndefined();
    },
  );
});

describe('a draft’s files', () => {
  it('one is attached beside what it is and the version of its draft', async () => {
    const file = new File(['%PDF'], 'list.pdf', { type: 'application/pdf' });
    vi.mocked(upload).mockResolvedValueOnce(materialDraft()).mockResolvedValueOnce(undefined);
    const sent = { id: 'mr-2', file, label: 'كشف الأصناف', version: 3 };
    await expect(press(useAddMaterialRequestAttachment, sent)).resolves.toEqual(materialDraft());
    const [path, form] = vi.mocked(upload).mock.lastCall ?? [];
    expect(path).toBe('/administration/material-requests/mr-2/attachments');
    expect([...(form as FormData).entries()]).toEqual([
      ['file', file],
      ['label', 'كشف الأصناف'],
      ['version', '3'],
    ]);
    // Whoever may write it and not read it is answered nothing.
    await expect(press(useAddMaterialRequestAttachment, sent)).resolves.toBeUndefined();
  });

  it('one is taken off by the version of its draft, and its bytes are read under the record', async () => {
    vi.mocked(del).mockResolvedValueOnce(undefined);
    await expect(
      press(useRemoveMaterialRequestAttachment, { id: 'mr-2', attachmentId: 'f-1', version: 3 }),
    ).resolves.toBeUndefined();
    expect(del).toHaveBeenCalledExactlyOnceWith(
      '/administration/material-requests/mr-2/attachments/f-1?version=3',
    );
    void fetchMaterialRequestAttachment('mr-2', 'f-1');
    expect(fetchBlob).toHaveBeenCalledExactlyOnceWith(
      '/administration/material-requests/mr-2/attachments/f-1',
    );
  });
});
