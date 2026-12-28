// How the purchase orders' hooks read and write (P4 plan §8.2, §9.4; P4.W4, P5.W5b). No signal says that the
// signed copy's scan has answered, so the record asks again while it is pending, on the module's wait;
// and each write hands the API what the screen handed it. What each re-reads after its answer is in
// `administration-keys.spec.ts`. The specs have no DOM, so each hook is called for the options it hands
// the query or the mutation, and those are asked what they would do.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AdministrationPurchaseOrderDetailDto } from '@ecms/contracts';
import { orderDetail } from '../purchase-order-fixtures';
import { signedCopy } from '../rfq-fixtures';
import * as api from './purchase-orders-api';

vi.mock('@tanstack/react-query', async (original) => ({
  ...(await original<object>()),
  useQuery: (options: unknown) => options,
  useMutation: (options: unknown) => options,
  useQueryClient: () => ({}),
}));
vi.mock('./purchase-orders-api', async (original) => ({
  ...(await original<typeof api>()),
  printPurchaseOrder: vi.fn(),
  issuePurchaseOrder: vi.fn(),
  cancelPurchaseOrder: vi.fn(),
  closePurchaseOrder: vi.fn(),
  filePurchaseOrderSignedCopy: vi.fn(),
  removePurchaseOrderSignedCopy: vi.fn(),
}));

const {
  useCancelPurchaseOrder,
  useClosePurchaseOrder,
  useFilePurchaseOrderSignedCopy,
  useIssuePurchaseOrder,
  usePrintPurchaseOrder,
  usePurchaseOrder,
  useRemovePurchaseOrderSignedCopy,
} = await import('./purchase-orders-queries');

interface ReadOptions {
  refetchInterval: (query: { state: { data: unknown } }) => number | false;
  refetchIntervalInBackground: boolean;
  refetchOnWindowFocus: boolean;
}
const optionsOf = (hook: unknown): ReadOptions => hook as ReadOptions;

const START = Date.parse('2026-12-22T09:00:00.000Z');

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(START);
});
afterEach(() => {
  vi.useRealTimers();
});

describe('the record asks again while its signed copy is being scanned', () => {
  const holding = (
    fileId: string,
    scanStatus: 'clean' | 'pending',
  ): AdministrationPurchaseOrderDetailDto =>
    orderDetail({ signedCopy: signedCopy({ fileId, scanStatus }) });

  it('soon after it is first seen, then less often, and no more once it answered', () => {
    const { refetchInterval } = optionsOf(usePurchaseOrder('po-1'));
    const query = { state: { data: undefined as unknown } };
    const shows = (...copy: Parameters<typeof holding>): number | false => {
      query.state.data = holding(...copy);
      return refetchInterval(query);
    };
    expect(refetchInterval(query)).toBe(false);
    expect(shows('f-1', 'pending')).toBe(5_000);
    // The wait is counted from when that file was first seen pending, not from each answer.
    vi.setSystemTime(START + 20_000);
    expect(shows('f-1', 'pending')).toBe(20_000);
    // Another in its place starts it anew.
    expect(shows('f-2', 'pending')).toBe(5_000);
    expect(shows('f-2', 'clean')).toBe(false);
  });

  it('and never for an order without one, nor from a tab that is hidden, which reads on the return', () => {
    const options = optionsOf(usePurchaseOrder('po-1'));
    expect(options.refetchInterval({ state: { data: orderDetail({ signedCopy: null }) } })).toBe(
      false,
    );
    expect(options.refetchIntervalInBackground).toBe(false);
    expect(options.refetchOnWindowFocus).toBe(true);
  });
});

describe('a write hands the API what the screen handed it', () => {
  const file = new File(['%PDF'], 'order-signed.pdf', { type: 'application/pdf' });

  it.each([
    {
      name: 'the print, by the order alone',
      hook: usePrintPurchaseOrder,
      call: api.printPurchaseOrder,
      input: 'po-1',
      sent: ['po-1'],
    },
    {
      name: 'the issue, by the order and its version',
      hook: useIssuePurchaseOrder,
      call: api.issuePurchaseOrder,
      input: { id: 'po-1', body: { version: 3 } },
      sent: ['po-1', { version: 3 }],
    },
    // The two that end an order are two addresses: each refuses what the other takes.
    {
      name: 'the cancel, by the order, its version and its reason',
      hook: useCancelPurchaseOrder,
      call: api.cancelPurchaseOrder,
      input: { id: 'po-1', body: { version: 3, reason: 'لم تعد مطلوبة' } },
      sent: ['po-1', { version: 3, reason: 'لم تعد مطلوبة' }],
    },
    {
      name: 'the short-close, by the order, its version and its reason',
      hook: useClosePurchaseOrder,
      call: api.closePurchaseOrder,
      input: { id: 'po-1', body: { version: 3, reason: 'تعذّر على المورد استكمالها' } },
      sent: ['po-1', { version: 3, reason: 'تعذّر على المورد استكمالها' }],
    },
    {
      name: 'the signed copy filed, by its file and the order’s version',
      hook: useFilePurchaseOrderSignedCopy,
      call: api.filePurchaseOrderSignedCopy,
      input: { id: 'po-1', file, version: 3 },
      sent: [{ id: 'po-1', file, version: 3 }],
    },
    {
      name: 'the signed copy taken off, by the order’s version',
      hook: useRemovePurchaseOrderSignedCopy,
      call: api.removePurchaseOrderSignedCopy,
      input: { id: 'po-1', version: 3 },
      sent: [{ id: 'po-1', version: 3 }],
    },
  ])('$name', ({ hook, call, input, sent }) => {
    const { mutationFn } = hook() as unknown as { mutationFn: (input: unknown) => unknown };
    mutationFn(input);
    expect(call).toHaveBeenCalledExactlyOnceWith(...sent);
  });
});
