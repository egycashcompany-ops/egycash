// What an act on a request of either kind, an RFQ, a stock adjustment, an opening balance, a goods receipt, a
// stock issue or a return of either kind re-reads once it is answered, or is not: its reader is told to look at
// where the document stands, so the page has to show that (after P4.W4). The signed copy of a warehouse's
// paper, filed or taken off, is an act of its document (P5.W6a). So does a receipt's print, by what refuses it
// alone: an adjustment's and a return's count nothing, and their pages ask again themselves. Each hook is run
// over a real QueryClient, with its call to the server alone standing in. An order's acts are
// `administration-keys.spec.ts`'s.
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ErrorCodes } from '@ecms/contracts';
import { ApiError, api } from '../../../shared/lib/api-client';
import { administrationKeys } from './administration-keys';
import * as receiptsApi from './goods-receipts-api';
import * as receipts from './goods-receipts-queries';
import * as materialsApi from './material-requests-api';
import * as materials from './material-requests-queries';
import * as openingsApi from './opening-balances-api';
import * as openings from './opening-balances-queries';
import * as requestsApi from './purchase-requests-api';
import * as requests from './purchase-requests-queries';
import * as rfqsApi from './rfqs-api';
import * as rfqs from './rfqs-queries';
import * as adjustmentsApi from './stock-adjustments-api';
import * as adjustments from './stock-adjustments-queries';
import * as issuesApi from './stock-issues-api';
import * as issues from './stock-issues-queries';
import * as takenBackApi from './stock-returns-api';
import * as takenBack from './stock-returns-queries';
import * as returnsApi from './supplier-returns-api';
import * as returns from './supplier-returns-queries';

vi.mock('./goods-receipts-api');
vi.mock('./material-requests-api');
vi.mock('./opening-balances-api');
vi.mock('./purchase-requests-api');
vi.mock('./rfqs-api');
vi.mock('./stock-adjustments-api');
vi.mock('./stock-issues-api');
vi.mock('./stock-returns-api');
vi.mock('./supplier-returns-api');

beforeEach(() => {
  vi.clearAllMocks();
});

const REQUESTS = [administrationKeys.purchaseRequests];
const RFQS = [administrationKeys.rfqs, administrationKeys.purchaseRequests];
/** The approval that settles one moves its stock, and one at the company's rung waits on management. */
const ADJUSTMENTS = [
  administrationKeys.stockAdjustments,
  administrationKeys.stock,
  ['executive', 'decisions'],
];
/** Its two saves send their writer back to the item box, for an item of another unit since. */
const SAVED = [...ADJUSTMENTS, administrationKeys.items];
/** An opening's posting moves the stock, and nothing of one waits on management; its saves are as those. */
const OPENINGS = [administrationKeys.openingBalances, administrationKeys.stock];
const OPENINGS_SAVED = [...OPENINGS, administrationKeys.items];
/**
 * An order's record says which drafts stand on it, and a posting moves the stock and the requests too. A
 * return's draft says what is left of its receipt.
 */
const RECEIPTS = [
  administrationKeys.goodsReceipts,
  administrationKeys.stock,
  administrationKeys.purchaseOrders,
  administrationKeys.purchaseRequests,
  administrationKeys.supplierReturns,
];
/** A return's posting moves what its receipt's does. */
const RETURNS = [
  administrationKeys.supplierReturns,
  administrationKeys.goodsReceipts,
  administrationKeys.stock,
  administrationKeys.purchaseOrders,
  administrationKeys.purchaseRequests,
];
/** What waits on management may be a request at the company's rung; nothing of it moves the stock. */
const MATERIALS = [administrationKeys.materialRequests, ['executive', 'decisions']];
/** The cancel of what is left of one moves what a stock issue in draft may still give of it. */
const MATERIALS_ENDED = [...MATERIALS, administrationKeys.stockIssues];
/** Its saves send their writer back to the item box as well, or to the store's. */
const MATERIALS_SAVED = [...MATERIALS, administrationKeys.items, administrationKeys.warehouses];
/** An issue's posting moves the stock and its request's quantities; a return says what may come back of it. */
const ISSUES = [
  administrationKeys.stockIssues,
  administrationKeys.materialRequests,
  administrationKeys.stockReturns,
  administrationKeys.stock,
];
/** A return's posting puts its goods back on the stock, and says so on its issue and its request. */
const TAKEN_BACK = [
  administrationKeys.stockReturns,
  administrationKeys.stockIssues,
  administrationKeys.materialRequests,
  administrationKeys.stock,
];
interface Act {
  mutateAsync: (input: never) => Promise<unknown>;
}
type Send = (...input: never[]) => Promise<unknown>;
/** The hook, its call to the server, and what it re-reads. */
type Case = [string, () => Act, Send, readonly (readonly unknown[])[]];
const WRITE: Case = [
  'write an adjustment',
  adjustments.useCreateStockAdjustment,
  adjustmentsApi.createStockAdjustment,
  SAVED,
];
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
  WRITE,
  [
    'submit an adjustment',
    adjustments.useSubmitStockAdjustment,
    adjustmentsApi.submitStockAdjustment,
    ADJUSTMENTS,
  ],
  [
    'decide on it',
    adjustments.useDecideStockAdjustment,
    adjustmentsApi.decideStockAdjustment,
    ADJUSTMENTS,
  ],
  [
    'return it',
    adjustments.useReturnStockAdjustment,
    adjustmentsApi.returnStockAdjustment,
    ADJUSTMENTS,
  ],
  [
    'cancel the adjustment',
    adjustments.useCancelStockAdjustment,
    adjustmentsApi.cancelStockAdjustment,
    ADJUSTMENTS,
  ],
  [
    'add its evidence',
    adjustments.useAddStockAdjustmentAttachment,
    adjustmentsApi.addStockAdjustmentAttachment,
    ADJUSTMENTS,
  ],
  [
    'remove its evidence',
    adjustments.useRemoveStockAdjustmentAttachment,
    adjustmentsApi.removeStockAdjustmentAttachment,
    ADJUSTMENTS,
  ],
  [
    'write an opening',
    openings.useCreateOpeningBalance,
    openingsApi.createOpeningBalance,
    OPENINGS_SAVED,
  ],
  ['post an opening', openings.usePostOpeningBalance, openingsApi.postOpeningBalance, OPENINGS],
  [
    'cancel the opening',
    openings.useCancelOpeningBalance,
    openingsApi.cancelOpeningBalance,
    OPENINGS,
  ],
  [
    'add a file to the opening',
    openings.useAddOpeningBalanceAttachment,
    openingsApi.addOpeningBalanceAttachment,
    OPENINGS,
  ],
  [
    'remove a file of the opening',
    openings.useRemoveOpeningBalanceAttachment,
    openingsApi.removeOpeningBalanceAttachment,
    OPENINGS,
  ],
  ['write a receipt', receipts.useCreateGoodsReceipt, receiptsApi.createGoodsReceipt, RECEIPTS],
  ['post the receipt', receipts.usePostGoodsReceipt, receiptsApi.postGoodsReceipt, RECEIPTS],
  ['cancel the receipt', receipts.useCancelGoodsReceipt, receiptsApi.cancelGoodsReceipt, RECEIPTS],
  [
    'add a file to the receipt',
    receipts.useAddGoodsReceiptAttachment,
    receiptsApi.addGoodsReceiptAttachment,
    RECEIPTS,
  ],
  [
    'remove a file of the receipt',
    receipts.useRemoveGoodsReceiptAttachment,
    receiptsApi.removeGoodsReceiptAttachment,
    RECEIPTS,
  ],
  ['write a return', returns.useCreateSupplierReturn, returnsApi.createSupplierReturn, RETURNS],
  ['post a return', returns.usePostSupplierReturn, returnsApi.postSupplierReturn, RETURNS],
  ['cancel the return', returns.useCancelSupplierReturn, returnsApi.cancelSupplierReturn, RETURNS],
  [
    'add a file to the return',
    returns.useAddSupplierReturnAttachment,
    returnsApi.addSupplierReturnAttachment,
    RETURNS,
  ],
  [
    'remove a file of the return',
    returns.useRemoveSupplierReturnAttachment,
    returnsApi.removeSupplierReturnAttachment,
    RETURNS,
  ],
  [
    'file a receipt’s signed copy',
    receipts.useFileGoodsReceiptSignedCopy,
    receiptsApi.fileGoodsReceiptSignedCopy,
    RECEIPTS,
  ],
  [
    'take off a receipt’s signed copy',
    receipts.useRemoveGoodsReceiptSignedCopy,
    receiptsApi.removeGoodsReceiptSignedCopy,
    RECEIPTS,
  ],
  [
    'file a return’s signed copy',
    returns.useFileSupplierReturnSignedCopy,
    returnsApi.fileSupplierReturnSignedCopy,
    RETURNS,
  ],
  [
    'take off a return’s signed copy',
    returns.useRemoveSupplierReturnSignedCopy,
    returnsApi.removeSupplierReturnSignedCopy,
    RETURNS,
  ],
  [
    'file an adjustment’s signed copy',
    adjustments.useFileStockAdjustmentSignedCopy,
    adjustmentsApi.fileStockAdjustmentSignedCopy,
    ADJUSTMENTS,
  ],
  [
    'take off an adjustment’s signed copy',
    adjustments.useRemoveStockAdjustmentSignedCopy,
    adjustmentsApi.removeStockAdjustmentSignedCopy,
    ADJUSTMENTS,
  ],
  [
    'write a material request',
    materials.useCreateMaterialRequest,
    materialsApi.createMaterialRequest,
    MATERIALS_SAVED,
  ],
  [
    'edit a material request',
    materials.useUpdateMaterialRequest,
    materialsApi.updateMaterialRequest,
    MATERIALS_SAVED,
  ],
  [
    'submit a material request',
    materials.useSubmitMaterialRequest,
    materialsApi.submitMaterialRequest,
    MATERIALS,
  ],
  [
    'decide on a material request',
    materials.useDecideMaterialRequest,
    materialsApi.decideMaterialRequest,
    MATERIALS,
  ],
  [
    'return a material request',
    materials.useReturnMaterialRequest,
    materialsApi.returnMaterialRequest,
    MATERIALS,
  ],
  [
    'cancel a material request',
    materials.useCancelMaterialRequest,
    materialsApi.cancelMaterialRequest,
    MATERIALS,
  ],
  [
    'cancel the rest of a material request',
    materials.useCancelMaterialRequestRemainder,
    materialsApi.cancelMaterialRequestRemainder,
    MATERIALS_ENDED,
  ],
  [
    'add a file to a material request',
    materials.useAddMaterialRequestAttachment,
    materialsApi.addMaterialRequestAttachment,
    MATERIALS,
  ],
  [
    'remove a file of a material request',
    materials.useRemoveMaterialRequestAttachment,
    materialsApi.removeMaterialRequestAttachment,
    MATERIALS,
  ],
  ['write a stock issue', issues.useCreateStockIssue, issuesApi.createStockIssue, ISSUES],
  ['edit a stock issue', issues.useUpdateStockIssue, issuesApi.updateStockIssue, ISSUES],
  ['post a stock issue', issues.usePostStockIssue, issuesApi.postStockIssue, ISSUES],
  ['cancel a stock issue', issues.useCancelStockIssue, issuesApi.cancelStockIssue, ISSUES],
  [
    'write a stock return',
    takenBack.useCreateStockReturn,
    takenBackApi.createStockReturn,
    TAKEN_BACK,
  ],
  [
    'edit a stock return',
    takenBack.useUpdateStockReturn,
    takenBackApi.updateStockReturn,
    TAKEN_BACK,
  ],
  ['post a stock return', takenBack.usePostStockReturn, takenBackApi.postStockReturn, TAKEN_BACK],
  [
    'cancel a stock return',
    takenBack.useCancelStockReturn,
    takenBackApi.cancelStockReturn,
    TAKEN_BACK,
  ],
  [
    'add a file to a stock return',
    takenBack.useAddStockReturnAttachment,
    takenBackApi.addStockReturnAttachment,
    TAKEN_BACK,
  ],
  [
    'remove a file of a stock return',
    takenBack.useRemoveStockReturnAttachment,
    takenBackApi.removeStockReturnAttachment,
    TAKEN_BACK,
  ],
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

/** A write that met no answer: lost on its way back, or never sent by a browser with no network. */
const unanswered = async (onLine: boolean): Promise<Error> => {
  vi.stubGlobal('navigator', { onLine });
  vi.stubGlobal('fetch', () => Promise.reject(new TypeError('Failed to fetch')));
  const error = await api('/x', { method: 'POST' }).catch((thrown: Error) => thrown);
  vi.unstubAllGlobals();
  return error as Error;
};

describe('an act on a request of either kind, an RFQ, an adjustment, an opening, a receipt, an issue or a return of either kind', () => {
  it.each(ACTS)(
    're-reads what it changes when it was taken, and when it may have been: %s',
    async (_act, useAct, send, all) => {
      expect(await after(useAct, send)).toEqual(all);
      expect(await after(useAct, send, await unanswered(true))).toEqual(all);
      expect(await after(useAct, send, new ApiError(ErrorCodes.INTERNAL, 'x', 500))).toEqual(all);
      expect(await after(useAct, send, new ApiError(ErrorCodes.STALE_DOCUMENT, 'x', 409))).toEqual(
        all,
      );
      // A key not held: the document stands as it did.
      expect(await after(useAct, send, new ApiError(ErrorCodes.FORBIDDEN, 'x', 403))).toEqual([]);
    },
  );
});

describe('a material request’s write refused (P6.W1a, P6.W1b, P6.W2, P6.W5a)', () => {
  // What its saves and its submission may be refused for with no version moved, an item or its store since;
  // and what its cancel may, of it all or of what is left: what was issued of it, or a draft that would be.
  const {
    ADMINISTRATION_ITEM_UNIT_CHANGED: UNIT,
    ADMINISTRATION_REFERENCE_INACTIVE: RETIRED,
    ADMINISTRATION_TRANSITION_BLOCKED: BLOCKED,
  } = ErrorCodes;
  const judgedFor = (name: string): string[] =>
    /^(?:write|edit|submit)/u.test(name)
      ? [BLOCKED, RETIRED, UNIT]
      : name.startsWith('cancel')
        ? [BLOCKED]
        : [];
  it.each(
    ACTS.flatMap(([name, useAct, send, all]) =>
      ([MATERIALS, MATERIALS_ENDED, MATERIALS_SAVED] as unknown[]).includes(all)
        ? [{ name, useAct, send, all }]
        : [],
    ),
  )(
    're-reads the request where the refusal says that it moved on, and nothing otherwise: $name',
    async ({ name, useAct, send, all }) => {
      const refused = (code: string): Promise<unknown[]> =>
        after(useAct, send, new ApiError(code, 'x', 422));
      for (const code of [
        ErrorCodes.ADMINISTRATION_INVALID_TRANSITION,
        ErrorCodes.ADMINISTRATION_APPROVAL_NOT_PENDING,
      ])
        expect(await refused(code), code).toEqual(all);
      for (const code of [BLOCKED, RETIRED, UNIT])
        expect(await refused(code), code).toEqual(judgedFor(name).includes(code) ? all : []);
      for (const code of [
        ErrorCodes.VALIDATION_FAILED,
        ErrorCodes.FILE_TYPE_NOT_ALLOWED,
        ErrorCodes.ADMINISTRATION_APPROVAL_CHAIN_MISSING,
        ErrorCodes.ADMINISTRATION_SEPARATION_OF_DUTIES,
      ])
        expect(await refused(code), code).toEqual([]);
    },
  );
});

describe('a stock issue’s write refused (P6.W3a, P6.W3b, P6.W5a)', () => {
  const {
    ADMINISTRATION_EMPLOYEE_EXITED: EXITED,
    ADMINISTRATION_INSUFFICIENT_STOCK: SHORT,
    ADMINISTRATION_INVALID_TRANSITION: ENDED,
    ADMINISTRATION_ITEM_UNIT_CHANGED: UNIT,
    ADMINISTRATION_STOCK_ROW_NOT_READY: NOT_READY,
    ADMINISTRATION_TRANSITION_BLOCKED: BLOCKED,
    ADMINISTRATION_WAREHOUSE_INACTIVE: RETIRED,
    VALIDATION_FAILED,
  } = ErrorCodes;
  // Others may have taken of the same request, or of the same store, with no version moved.
  const judgedFor = (name: string): string[] =>
    name.startsWith('post')
      ? [BLOCKED, SHORT, UNIT, RETIRED]
      : /^(?:write|edit)/u.test(name)
        ? [BLOCKED]
        : [];
  it.each(
    ACTS.flatMap(([name, useAct, send, all]) => (all === ISSUES ? [{ name, useAct, send }] : [])),
  )(
    're-reads the issue where the refusal says that it moved on, and what judged a save or a posting: $name',
    async ({ name, useAct, send }) => {
      const refused = (code: string): Promise<unknown[]> =>
        after(useAct, send, new ApiError(code, 'x', 422));
      expect(await refused(ENDED)).toEqual(ISSUES);
      for (const code of [BLOCKED, SHORT, UNIT, RETIRED])
        expect(await refused(code), code).toEqual(judgedFor(name).includes(code) ? ISSUES : []);
      // A row of the stock not ready is asked for again as it stands; and whoever takes the goods may have
      // left, or be out of reach: another is named, and what is left to issue is as it was.
      for (const code of [NOT_READY, EXITED, VALIDATION_FAILED, ErrorCodes.NOT_FOUND])
        expect(await refused(code), code).toEqual([]);
    },
  );
});

describe('a stock return’s write refused (P6.W4a, P6.W4b)', () => {
  const {
    ADMINISTRATION_INVALID_TRANSITION: ENDED,
    ADMINISTRATION_ITEM_UNIT_CHANGED: UNIT,
    ADMINISTRATION_STOCK_ROW_NOT_READY: NOT_READY,
    ADMINISTRATION_TRANSITION_BLOCKED: BLOCKED,
    ADMINISTRATION_WAREHOUSE_INACTIVE: RETIRED,
    VALIDATION_FAILED,
  } = ErrorCodes;
  // Others may have returned of the same issue since its form was filled, with no version moved.
  const judgedFor = (name: string): string[] =>
    name.startsWith('post')
      ? [BLOCKED, UNIT, RETIRED]
      : /^(?:write|edit)/u.test(name)
        ? [BLOCKED]
        : [];
  it.each(
    ACTS.flatMap(([name, useAct, send, all]) =>
      all === TAKEN_BACK ? [{ name, useAct, send }] : [],
    ),
  )(
    're-reads the return where the refusal says that it moved on, and what judged a save or a posting: $name',
    async ({ name, useAct, send }) => {
      const forgotten = vi.spyOn(QueryClient.prototype, 'removeQueries');
      const refused = (code: string): Promise<unknown[]> =>
        after(useAct, send, new ApiError(code, 'x', 422));
      expect(await refused(ENDED)).toEqual(TAKEN_BACK);
      for (const code of [BLOCKED, UNIT, RETIRED])
        expect(await refused(code), code).toEqual(judgedFor(name).includes(code) ? TAKEN_BACK : []);
      // A row of the stock not ready is asked for again as it stands. Whoever brings the goods back may be
      // out of reach: another is named, and what may come back is as it was.
      for (const code of [NOT_READY, VALIDATION_FAILED, ErrorCodes.NOT_FOUND])
        expect(await refused(code), code).toEqual([]);
      // No box of a return searches the items.
      expect(forgotten).not.toHaveBeenCalled();
      forgotten.mockRestore();
    },
  );
});

describe('an adjustment’s act refused, by what says that its record is out of date (P5.W1b)', () => {
  const {
    ADMINISTRATION_APPROVAL_NOT_PENDING,
    ADMINISTRATION_INSUFFICIENT_STOCK,
    ADMINISTRATION_INVALID_TRANSITION,
    ADMINISTRATION_ITEM_UNIT_CHANGED,
    ADMINISTRATION_REFERENCE_INACTIVE,
    ADMINISTRATION_TRANSITION_BLOCKED,
    FORBIDDEN,
    NOT_FOUND,
    STALE_DOCUMENT,
  } = ErrorCodes;
  const moved = [
    STALE_DOCUMENT,
    ADMINISTRATION_INVALID_TRANSITION,
    ADMINISTRATION_APPROVAL_NOT_PENDING,
  ];
  // Beside those three, what each may be refused for with no version moved. A draft is judged by what it
  // holds, and a decision by what the store does; the stock's other refusals show on no part of the record.
  const DRAFT = [ADMINISTRATION_TRANSITION_BLOCKED, ADMINISTRATION_REFERENCE_INACTIVE];
  const SAVE = [...DRAFT, ADMINISTRATION_ITEM_UNIT_CHANGED];
  const DECISION = [ADMINISTRATION_TRANSITION_BLOCKED, ADMINISTRATION_INSUFFICIENT_STOCK];
  const JUDGED: readonly string[] = [...new Set([...SAVE, ...DECISION])];
  it.each([
    { name: 'the create', of: 'write an adjustment', judged: SAVE },
    { name: 'the submission', of: 'submit an adjustment', judged: DRAFT },
    { name: 'the decision', of: 'decide on it', judged: DECISION },
    { name: 'the return', of: 'return it', judged: DECISION },
    { name: 'the cancel', of: 'cancel the adjustment', judged: [] },
    // One taken off already has raised the version, so a file no longer there is never a 404 here.
    { name: 'a file attached', of: 'add its evidence', judged: [] },
    { name: 'a file taken off', of: 'remove its evidence', judged: [] },
  ])('$name', async ({ of, judged }) => {
    const [, useAct, send, all] = ACTS.find(([name]) => name === of) ?? [];
    if (useAct === undefined || send === undefined) throw new Error(`no act: ${of}`);
    const refused = (code: string): Promise<unknown[]> =>
      after(useAct, send, new ApiError(code, 'refused', 422));
    for (const code of [...moved, ...judged]) {
      expect(await refused(code), code).toEqual(all);
    }
    for (const code of [
      ...JUDGED.filter((one) => !(judged as readonly string[]).includes(one)),
      ErrorCodes.ADMINISTRATION_STOCK_ROW_NOT_READY,
      ErrorCodes.ADMINISTRATION_WAREHOUSE_INACTIVE,
      ErrorCodes.ADMINISTRATION_SEPARATION_OF_DUTIES,
      FORBIDDEN,
      NOT_FOUND,
    ]) {
      expect(await refused(code), code).toEqual([]);
    }
    // One that never left the browser changed nothing.
    expect(await after(useAct, send, await unanswered(false))).toEqual([]);
  });
});

describe('an opening’s act refused, by what says that its record is out of date (P5.W2)', () => {
  const {
    ADMINISTRATION_INVALID_TRANSITION,
    ADMINISTRATION_ITEM_INACTIVE,
    ADMINISTRATION_ITEM_UNIT_CHANGED,
    ADMINISTRATION_OPENING_BALANCE_NOT_FIRST,
    ADMINISTRATION_REFERENCE_INACTIVE,
    ADMINISTRATION_SEPARATION_OF_DUTIES,
    ADMINISTRATION_STOCK_ROW_NOT_READY,
    ADMINISTRATION_TRANSITION_BLOCKED,
    ADMINISTRATION_WAREHOUSE_INACTIVE,
    FORBIDDEN,
    NOT_FOUND,
    STALE_DOCUMENT,
  } = ErrorCodes;
  const moved = [STALE_DOCUMENT, ADMINISTRATION_INVALID_TRANSITION];
  // Beside those two, what each may be refused for with no version moved.
  const POSTING = [
    ADMINISTRATION_SEPARATION_OF_DUTIES,
    ADMINISTRATION_TRANSITION_BLOCKED,
    ADMINISTRATION_ITEM_INACTIVE,
    ADMINISTRATION_ITEM_UNIT_CHANGED,
    ADMINISTRATION_WAREHOUSE_INACTIVE,
    ADMINISTRATION_OPENING_BALANCE_NOT_FIRST,
  ];
  const SAVE = [
    ADMINISTRATION_TRANSITION_BLOCKED,
    ADMINISTRATION_REFERENCE_INACTIVE,
    ADMINISTRATION_ITEM_UNIT_CHANGED,
    ADMINISTRATION_OPENING_BALANCE_NOT_FIRST,
  ];
  const JUDGED: readonly string[] = [...new Set([...POSTING, ...SAVE])];
  const EDIT: Case = [
    'edit an opening',
    openings.useUpdateOpeningBalance,
    openingsApi.updateOpeningBalance,
    OPENINGS_SAVED,
  ];
  it.each([
    { name: 'the create', of: 'write an opening', judged: SAVE },
    { name: 'the edit', of: 'edit an opening', judged: SAVE },
    { name: 'the posting', of: 'post an opening', judged: POSTING },
    { name: 'the cancel', of: 'cancel the opening', judged: [] },
    { name: 'a file attached', of: 'add a file to the opening', judged: [] },
    { name: 'a file taken off', of: 'remove a file of the opening', judged: [] },
  ])('$name', async ({ of, judged }) => {
    const [, useAct, send, all] = [...ACTS, EDIT].find(([name]) => name === of) ?? [];
    if (useAct === undefined || send === undefined) throw new Error(`no act: ${of}`);
    const refused = (code: string): Promise<unknown[]> =>
      after(useAct, send, new ApiError(code, 'refused', 422));
    for (const code of [...moved, ...judged]) {
      expect(await refused(code), code).toEqual(all);
    }
    for (const code of [
      ...JUDGED.filter((one) => !(judged as readonly string[]).includes(one)),
      // The stock's row is asked for again as it stands: the record is as it was.
      ADMINISTRATION_STOCK_ROW_NOT_READY,
      FORBIDDEN,
      NOT_FOUND,
    ]) {
      expect(await refused(code), code).toEqual([]);
    }
    expect(await after(useAct, send)).toEqual(all);
    expect(await after(useAct, send, await unanswered(true))).toEqual(all);
    // One that never left the browser changed nothing.
    expect(await after(useAct, send, await unanswered(false))).toEqual([]);
  });
});

describe('a receipt’s act refused, by what says that its record is out of date (P5.W3, P5.W4b)', () => {
  const {
    ADMINISTRATION_INVALID_TRANSITION,
    ADMINISTRATION_ITEM_INACTIVE,
    ADMINISTRATION_ITEM_UNIT_CHANGED,
    ADMINISTRATION_REFERENCE_INACTIVE,
    ADMINISTRATION_SEPARATION_OF_DUTIES,
    ADMINISTRATION_TRANSITION_BLOCKED,
    ADMINISTRATION_WAREHOUSE_INACTIVE,
    STALE_DOCUMENT,
  } = ErrorCodes;
  // What its order, its store and its items refuse, with no version moved: the form judged by what was
  // still to come when it was last read.
  const SAVE = [ADMINISTRATION_TRANSITION_BLOCKED, ADMINISTRATION_REFERENCE_INACTIVE];
  // And what the posting is refused for beside its order: whoever approved it, its items, its store.
  const POSTING = [
    ADMINISTRATION_SEPARATION_OF_DUTIES,
    ADMINISTRATION_TRANSITION_BLOCKED,
    ADMINISTRATION_ITEM_INACTIVE,
    ADMINISTRATION_ITEM_UNIT_CHANGED,
    ADMINISTRATION_WAREHOUSE_INACTIVE,
  ];
  const JUDGED: readonly string[] = [...new Set([...SAVE, ...POSTING])];
  const EDIT: Case = [
    'edit a receipt',
    receipts.useUpdateGoodsReceipt,
    receiptsApi.updateGoodsReceipt,
    RECEIPTS,
  ];
  it.each([
    { name: 'the create', of: 'write a receipt', judged: SAVE },
    { name: 'the edit', of: 'edit a receipt', judged: SAVE },
    { name: 'the posting', of: 'post the receipt', judged: POSTING },
    { name: 'the cancel', of: 'cancel the receipt', judged: [] },
    // One taken off already has raised the version, so a file no longer there is never a 404 here.
    { name: 'a file attached', of: 'add a file to the receipt', judged: [] },
    { name: 'a file taken off', of: 'remove a file of the receipt', judged: [] },
  ])('$name', async ({ of, judged }) => {
    const [, useAct, send, all] = [...ACTS, EDIT].find(([name]) => name === of) ?? [];
    if (useAct === undefined || send === undefined) throw new Error(`no act: ${of}`);
    const forgotten = vi.spyOn(QueryClient.prototype, 'removeQueries');
    const refused = (code: string): Promise<unknown[]> =>
      after(useAct, send, new ApiError(code, 'refused', 422));
    for (const code of [STALE_DOCUMENT, ADMINISTRATION_INVALID_TRANSITION, ...judged]) {
      expect(await refused(code), code).toEqual(all);
    }
    for (const code of [
      ...JUDGED.filter((one) => !(judged as readonly string[]).includes(one)),
      // The stock's row is asked for again as it stands: the record is as it was.
      ErrorCodes.ADMINISTRATION_STOCK_ROW_NOT_READY,
      ErrorCodes.VALIDATION_FAILED,
      ErrorCodes.FORBIDDEN,
      ErrorCodes.NOT_FOUND,
    ]) {
      expect(await refused(code), code).toEqual([]);
    }
    expect(await after(useAct, send)).toEqual(all);
    expect(await after(useAct, send, await unanswered(true))).toEqual(all);
    // One that never left the browser changed nothing.
    expect(await after(useAct, send, await unanswered(false))).toEqual([]);
    // No box of a receipt searches the items, so none of what one found is forgotten.
    expect(forgotten).not.toHaveBeenCalled();
    forgotten.mockRestore();
  });
});

describe('a receipt’s print (P5.W6a)', () => {
  // Not among `ACTS`: it goes by no version, and a key not held says that the button offered was out of date.
  const [useAct, send] = [receipts.usePrintGoodsReceipt, receiptsApi.printGoodsReceipt];
  const refused = (code: string): Promise<unknown[]> =>
    after(useAct, send, new ApiError(code, 'refused', 422));

  it('re-reads the receipt once it is counted, when it may have been, and when the record is behind', async () => {
    expect(await after(useAct, send)).toEqual(RECEIPTS);
    expect(await after(useAct, send, await unanswered(true))).toEqual(RECEIPTS);
    expect(await after(useAct, send, new ApiError(ErrorCodes.INTERNAL, 'x', 500))).toEqual(
      RECEIPTS,
    );
    for (const code of [
      ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED,
      ErrorCodes.FORBIDDEN,
      ErrorCodes.NOT_FOUND,
    ]) {
      expect(await refused(code), code).toEqual(RECEIPTS);
    }
  });

  it('re-reads nothing after what says nothing of the record, or never left the browser', async () => {
    expect(await refused(ErrorCodes.STALE_DOCUMENT)).toEqual([]);
    expect(await refused(ErrorCodes.VALIDATION_FAILED)).toEqual([]);
    expect(await after(useAct, send, await unanswered(false))).toEqual([]);
  });
});

describe('a return’s act refused, by what says that its record is out of date (P5.W4)', () => {
  const {
    ADMINISTRATION_INSUFFICIENT_STOCK,
    ADMINISTRATION_INVALID_TRANSITION,
    ADMINISTRATION_ITEM_UNIT_CHANGED,
    ADMINISTRATION_TRANSITION_BLOCKED,
    ADMINISTRATION_WAREHOUSE_INACTIVE,
    STALE_DOCUMENT,
  } = ErrorCodes;
  // What its receipt, the store's stock, an item and the store itself refuse, with no version moved.
  const POSTING = [
    ADMINISTRATION_TRANSITION_BLOCKED,
    ADMINISTRATION_INSUFFICIENT_STOCK,
    ADMINISTRATION_ITEM_UNIT_CHANGED,
    ADMINISTRATION_WAREHOUSE_INACTIVE,
  ];
  // Its receipt alone: what was left of it when the form last read it is not what the server judged by.
  const SAVE = [ADMINISTRATION_TRANSITION_BLOCKED];
  const EDIT: Case = [
    'edit a return',
    returns.useUpdateSupplierReturn,
    returnsApi.updateSupplierReturn,
    RETURNS,
  ];
  it.each([
    { name: 'the create', of: 'write a return', judged: SAVE },
    { name: 'the edit', of: 'edit a return', judged: SAVE },
    { name: 'the posting', of: 'post a return', judged: POSTING },
    { name: 'the cancel', of: 'cancel the return', judged: [] },
    // One taken off already has raised the version, so a file no longer there is never a 404 here.
    { name: 'a file attached', of: 'add a file to the return', judged: [] },
    { name: 'a file taken off', of: 'remove a file of the return', judged: [] },
  ])('$name', async ({ of, judged }) => {
    const [, useAct, send, all] = [...ACTS, EDIT].find(([name]) => name === of) ?? [];
    if (useAct === undefined || send === undefined) throw new Error(`no act: ${of}`);
    const forgotten = vi.spyOn(QueryClient.prototype, 'removeQueries');
    const refused = (code: string): Promise<unknown[]> =>
      after(useAct, send, new ApiError(code, 'refused', 422));
    for (const code of [STALE_DOCUMENT, ADMINISTRATION_INVALID_TRANSITION, ...judged]) {
      expect(await refused(code), code).toEqual(all);
    }
    for (const code of [
      ...POSTING.filter((one) => !judged.some((mine) => mine === one)),
      // The stock's row is asked for again as it stands: the record is as it was.
      ErrorCodes.ADMINISTRATION_STOCK_ROW_NOT_READY,
      ErrorCodes.VALIDATION_FAILED,
      ErrorCodes.FORBIDDEN,
      ErrorCodes.NOT_FOUND,
    ]) {
      expect(await refused(code), code).toEqual([]);
    }
    expect(await after(useAct, send)).toEqual(all);
    expect(await after(useAct, send, await unanswered(true))).toEqual(all);
    // One that never left the browser changed nothing.
    expect(await after(useAct, send, await unanswered(false))).toEqual([]);
    // No box of a return searches the items either.
    expect(forgotten).not.toHaveBeenCalled();
    forgotten.mockRestore();
  });
});

describe('a stock issue’s act refused, by what says that its record is out of date (P6.W3a, P6.W3b)', () => {
  const { ADMINISTRATION_INVALID_TRANSITION, ADMINISTRATION_TRANSITION_BLOCKED, STALE_DOCUMENT } =
    ErrorCodes;
  // What is left of its request when the form last read it is not what the server judged by.
  const SAVE = [ADMINISTRATION_TRANSITION_BLOCKED];
  it.each([
    { name: 'the create', of: 'write a stock issue', judged: SAVE },
    { name: 'the edit', of: 'edit a stock issue', judged: SAVE },
    { name: 'the cancel', of: 'cancel a stock issue', judged: [] },
  ])('$name', async ({ of, judged }) => {
    const [, useAct, send, all] = ACTS.find(([name]) => name === of) ?? [];
    if (useAct === undefined || send === undefined) throw new Error(`no act: ${of}`);
    const forgotten = vi.spyOn(QueryClient.prototype, 'removeQueries');
    const refused = (code: string): Promise<unknown[]> =>
      after(useAct, send, new ApiError(code, 'refused', 422));
    for (const code of [STALE_DOCUMENT, ADMINISTRATION_INVALID_TRANSITION, ...judged]) {
      expect(await refused(code), code).toEqual(all);
    }
    for (const code of [
      ...SAVE.filter((one) => !judged.some((mine) => mine === one)),
      // Whoever takes the goods left: another is named, and what is left is as it was.
      ErrorCodes.ADMINISTRATION_EMPLOYEE_EXITED,
      ErrorCodes.VALIDATION_FAILED,
      ErrorCodes.NOT_FOUND,
    ]) {
      expect(await refused(code), code).toEqual([]);
    }
    // One that never left the browser changed nothing.
    expect(await after(useAct, send, await unanswered(false))).toEqual([]);
    // No box of an issue searches the items.
    expect(forgotten).not.toHaveBeenCalled();
    forgotten.mockRestore();
  });
});

describe('a signed copy refused, by what says that its record is out of date (P5.W6a)', () => {
  const {
    ADMINISTRATION_APPROVAL_NOT_PENDING,
    ADMINISTRATION_INVALID_TRANSITION,
    ADMINISTRATION_TRANSITION_BLOCKED,
    BUSINESS_RULE_VIOLATION,
    FORBIDDEN,
    NOT_FOUND,
    STALE_DOCUMENT,
    VALIDATION_FAILED,
  } = ErrorCodes;
  // Another reader may have taken the copy off already, so a copy that is not there is a record that moved.
  const moved = [STALE_DOCUMENT, ADMINISTRATION_INVALID_TRANSITION, NOT_FOUND];
  it.each([
    { of: 'a receipt’s signed copy', judged: moved },
    { of: 'a return’s signed copy', judged: moved },
    // Decided since, an adjustment no longer waits.
    {
      of: 'an adjustment’s signed copy',
      judged: [...moved, ADMINISTRATION_APPROVAL_NOT_PENDING],
    },
  ])('$of, filed or taken off', async ({ of, judged }) => {
    for (const name of [`file ${of}`, `take off ${of}`]) {
      const [, useAct, send, all] = ACTS.find(([one]) => one === name) ?? [];
      if (useAct === undefined || send === undefined) throw new Error(`no act: ${name}`);
      const refused = (code: string): Promise<unknown[]> =>
        after(useAct, send, new ApiError(code, 'refused', 422));
      for (const code of judged) expect(await refused(code), `${name}: ${code}`).toEqual(all);
      for (const code of [
        ADMINISTRATION_TRANSITION_BLOCKED,
        VALIDATION_FAILED,
        BUSINESS_RULE_VIOLATION,
        FORBIDDEN,
      ]) {
        expect(await refused(code), `${name}: ${code}`).toEqual([]);
      }
      // One that never left the browser changed nothing.
      expect(await after(useAct, send, await unanswered(false)), name).toEqual([]);
    }
  });
});

describe('a stock document’s save refused for a unit that changed since', () => {
  it('forgets what the items’ boxes found, for the item is picked again; no other refusal does', async () => {
    for (const [useSave, send] of [
      [adjustments.useCreateStockAdjustment, adjustmentsApi.createStockAdjustment],
      [adjustments.useUpdateStockAdjustment, adjustmentsApi.updateStockAdjustment],
      [openings.useCreateOpeningBalance, openingsApi.createOpeningBalance],
      [openings.useUpdateOpeningBalance, openingsApi.updateOpeningBalance],
      [materials.useCreateMaterialRequest, materialsApi.createMaterialRequest],
      [materials.useUpdateMaterialRequest, materialsApi.updateMaterialRequest],
    ] as const) {
      const forgotten = vi.spyOn(QueryClient.prototype, 'removeQueries');
      await after(useSave, send, new ApiError(ErrorCodes.STALE_DOCUMENT, 'x', 409));
      expect(forgotten).not.toHaveBeenCalled();
      await after(
        useSave,
        send,
        new ApiError(ErrorCodes.ADMINISTRATION_ITEM_UNIT_CHANGED, 'x', 409),
      );
      expect(forgotten.mock.calls).toEqual([
        [{ queryKey: administrationKeys.items, type: 'inactive' }],
      ]);
      forgotten.mockRestore();
    }
  });
});

describe('an adjustment’s edit (P5.W1c)', () => {
  const edit = (error?: Error): Promise<unknown[]> =>
    after(adjustments.useUpdateStockAdjustment, adjustmentsApi.updateStockAdjustment, error);

  it('re-reads once it is taken, and on what says that the draft it opened is out of date', async () => {
    expect(await edit()).toEqual(SAVED);
    for (const code of [
      ErrorCodes.STALE_DOCUMENT,
      ErrorCodes.ADMINISTRATION_INVALID_TRANSITION,
      ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED,
      ErrorCodes.ADMINISTRATION_REFERENCE_INACTIVE,
      ErrorCodes.ADMINISTRATION_ITEM_UNIT_CHANGED,
    ]) {
      expect(await edit(new ApiError(code, 'refused', 422)), code).toEqual(SAVED);
    }
    expect(await edit(new ApiError(ErrorCodes.VALIDATION_FAILED, 'x', 400))).toEqual([]);
  });

  it('re-reads when no answer came: the record it may have changed is behind the form still open', async () => {
    expect(await edit(await unanswered(true))).toEqual(SAVED);
    expect(await edit(new ApiError(ErrorCodes.INTERNAL, 'x', 500))).toEqual(SAVED);
  });
});
