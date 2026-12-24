// What an act on a purchase request or an RFQ re-reads once it is answered, or is not: its reader is told to
// look at where the document stands, so the page has to show that (after P4.W4). Each hook is run over a real
// QueryClient, with its call to the server alone standing in. An order's acts are `administration-keys.spec.ts`'s.
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ErrorCodes } from '@ecms/contracts';
import { ApiError, api } from '../../../shared/lib/api-client';
import { administrationKeys } from './administration-keys';
import * as requestsApi from './purchase-requests-api';
import * as requests from './purchase-requests-queries';
import * as rfqsApi from './rfqs-api';
import * as rfqs from './rfqs-queries';

vi.mock('./purchase-requests-api');
vi.mock('./rfqs-api');

beforeEach(() => {
  vi.clearAllMocks();
});

const REQUESTS = [administrationKeys.purchaseRequests];
const RFQS = [administrationKeys.rfqs, administrationKeys.purchaseRequests];
interface Act {
  mutateAsync: (input: never) => Promise<unknown>;
}
type Send = (...input: never[]) => Promise<unknown>;
/** The hook, its call to the server, and what it re-reads. */
type Case = [string, () => Act, Send, readonly (readonly unknown[])[]];
const ACTS: Case[] = [
  ['submit', requests.useSubmitPurchaseRequest, requestsApi.submitPurchaseRequest, REQUESTS],
  ['decide', requests.useDecidePurchaseRequest, requestsApi.decidePurchaseRequest, REQUESTS],
  ['return', requests.useReturnPurchaseRequest, requestsApi.returnPurchaseRequest, REQUESTS],
  ['cancel', requests.useCancelPurchaseRequest, requestsApi.cancelPurchaseRequest, REQUESTS],
  [
    'add a file',
    requests.useAddPurchaseRequestAttachment,
    requestsApi.addPurchaseRequestAttachment,
    REQUESTS,
  ],
  [
    'remove a file',
    requests.useRemovePurchaseRequestAttachment,
    requestsApi.removePurchaseRequestAttachment,
    REQUESTS,
  ],
  ['issue an RFQ', rfqs.useIssueRfq, rfqsApi.issueRfq, RFQS],
  ['close its bidding', rfqs.useCloseRfqBidding, rfqsApi.closeRfqBidding, RFQS],
  ['cancel it', rfqs.useCancelRfq, rfqsApi.cancelRfq, RFQS],
  ['replace a quotation’s file', rfqs.useReplaceQuotationFile, rfqsApi.replaceQuotationFile, RFQS],
  ['withdraw a quotation', rfqs.useWithdrawQuotation, rfqsApi.withdrawQuotation, RFQS],
];

/** What the act re-read after `error`, or after it was taken. */
const after = async (useAct: () => Act, send: Send, error?: Error): Promise<unknown[]> => {
  const qc = new QueryClient();
  const spy = vi.spyOn(qc, 'invalidateQueries').mockResolvedValue(undefined);
  let act: Act | undefined;
  const Screen = (): null => {
    act = useAct();
    return null;
  };
  renderToStaticMarkup(
    createElement(QueryClientProvider, { client: qc }, createElement(Screen, null)),
  );
  if (error === undefined) vi.mocked(send).mockResolvedValueOnce({});
  else vi.mocked(send).mockRejectedValueOnce(error);
  const sent = act?.mutateAsync({ id: 'd-1', body: {} } as never);
  if (error === undefined) await sent;
  else await expect(sent).rejects.toBe(error);
  expect(send).toHaveBeenCalled();
  return spy.mock.calls.map(([filters]) => filters?.queryKey);
};

describe('an act on a request or an RFQ', () => {
  it.each(ACTS)(
    're-reads what it changes when it was taken, and when it may have been: %s',
    async (_act, useAct, send, all) => {
      vi.stubGlobal('navigator', { onLine: true });
      vi.stubGlobal('fetch', () => Promise.reject(new TypeError('Failed to fetch')));
      const lost = await api('/x', { method: 'POST' }).catch((error: Error) => error);
      vi.unstubAllGlobals();
      expect(await after(useAct, send)).toEqual(all);
      expect(await after(useAct, send, lost as Error)).toEqual(all);
      expect(await after(useAct, send, new ApiError(ErrorCodes.INTERNAL, 'x', 500))).toEqual(all);
      expect(await after(useAct, send, new ApiError(ErrorCodes.STALE_DOCUMENT, 'x', 409))).toEqual(
        all,
      );
      // A key not held: the document stands as it did.
      expect(await after(useAct, send, new ApiError(ErrorCodes.FORBIDDEN, 'x', 403))).toEqual([]);
    },
  );
});
