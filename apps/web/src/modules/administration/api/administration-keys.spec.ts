// The module's query keys against what re-reads them (design §13.6 A, ADR-013): every key a screen
// reads sits under the prefix the realtime rows invalidate for its topic, so a write elsewhere
// reaches it; each write re-reads exactly the subtrees its row is shown in; and a save refused for
// a moved `version` re-reads them too, while any other refusal re-reads nothing. The realtime rows
// repeat the prefixes as literals (the registry imports no module), so this is what ties the two.
// The editor's re-read after a stale save is held over a real QueryClient to the signal that
// cancels the fetch it joined.
import { describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryObserver } from '@tanstack/react-query';
import { ErrorCodes, type AdministrationPurchaseRequestDetailDto } from '@ecms/contracts';
import { ApiError } from '../../../shared/lib/api-client';
import { keysForTopic } from '../../../platform/realtime/invalidation-registry';
import { createRealtimeInvalidator } from '../../../platform/realtime/invalidator';
import { purchaseRequestDetail } from '../purchase-request-fixtures';
import {
  administrationKeys,
  awaitingDecisionKey,
  catalogListKey,
  departmentNamesKey,
  departmentOptionsKey,
  itemKey,
  itemListKey,
  purchaseRequestKey,
  purchaseRequestListKey,
  purchaseRequestSummaryKey,
  warehouseBranchOptionsKey,
  warehouseKey,
  warehouseListKey,
  wholeCatalogKey,
} from './administration-keys';
import {
  CATALOG_SUBTREES,
  CATEGORY_SUBTREES,
  ITEM_SUBTREES,
  writeCallbacks,
} from './catalog-queries';
import {
  PURCHASE_REQUEST_ACT_REREADS,
  PURCHASE_REQUEST_SUBTREES,
  rereadPurchaseRequest,
} from './purchase-requests-queries';
import * as requestsApi from './purchase-requests-api';
import { WAREHOUSE_SUBTREES } from './warehouses-queries';

vi.mock('./purchase-requests-api', async (importOriginal) => ({
  ...(await importOriginal<typeof requestsApi>()),
  getPurchaseRequest: vi.fn(),
}));

const under = (key: readonly unknown[], prefix: readonly unknown[]): boolean =>
  prefix.every((part, index) => key[index] === part);

const reachedBy = (topic: string, key: readonly unknown[]): boolean =>
  keysForTopic(topic).some((prefix) => under(key, prefix));

describe('the module’s query keys', () => {
  it('sit under the prefixes the realtime rows invalidate for their topics', () => {
    const catalogReads = [
      catalogListKey({ kind: 'unit', page: 1 }),
      catalogListKey({ kind: 'category', page: 1 }),
      wholeCatalogKey('unit'),
      wholeCatalogKey('category'),
    ];
    for (const key of catalogReads) {
      expect(reachedBy('administration.catalogItem', key), JSON.stringify(key)).toBe(true);
      expect(reachedBy('administration.itemCategory', key), JSON.stringify(key)).toBe(true);
    }
    // A unit or a category is named on every item row and record, so their signals reach items.
    for (const key of [itemListKey({ page: 1 }), itemKey('i-1')]) {
      expect(reachedBy('administration.item', key), JSON.stringify(key)).toBe(true);
      expect(reachedBy('administration.catalogItem', key), JSON.stringify(key)).toBe(true);
      expect(reachedBy('administration.itemCategory', key), JSON.stringify(key)).toBe(true);
    }
    for (const key of [warehouseListKey({ page: 1 }), warehouseKey('w-1')]) {
      expect(reachedBy('administration.warehouse', key), JSON.stringify(key)).toBe(true);
    }
    // The item picker's search sits under `items`, so an item's signal refreshes what it offers.
    expect(reachedBy('administration.item', itemListKey({ picker: 'ورق', isActive: true }))).toBe(
      true,
    );
    // A request's branch signal reaches its register and its record (P2.W1), the register's
    // counts and what awaits a decision (P2.W2), and nothing else moves them: no item, unit or
    // category write changes a request's own snapshots.
    for (const key of [
      purchaseRequestListKey({ page: 1 }),
      purchaseRequestKey('pr-1'),
      purchaseRequestSummaryKey({ status: [] }),
      awaitingDecisionKey({ page: 1, pageSize: 25 }),
    ]) {
      expect(reachedBy('administration.purchaseRequest', key), JSON.stringify(key)).toBe(true);
      for (const topic of [
        'administration.item',
        'administration.catalogItem',
        'administration.itemCategory',
      ]) {
        expect(reachedBy(topic, key), `${topic} ${JSON.stringify(key)}`).toBe(false);
      }
    }
  });

  it('keep the reads no write changes out of the written subtrees', () => {
    // What a key reaches per branch, and which departments exist, move with no warehouse write.
    for (const key of [warehouseBranchOptionsKey(), departmentOptionsKey(), departmentNamesKey()]) {
      expect(reachedBy('administration.warehouse', key), JSON.stringify(key)).toBe(false);
      for (const subtree of WAREHOUSE_SUBTREES) expect(under(key, subtree)).toBe(false);
    }
    // The retired departments' read refreshes with the active one's.
    expect(under(departmentNamesKey(), departmentOptionsKey())).toBe(true);
  });

  it('re-read, on each write, exactly the subtrees its row is shown in', () => {
    expect(CATALOG_SUBTREES).toEqual([administrationKeys.catalogs, administrationKeys.items]);
    expect(CATEGORY_SUBTREES).toEqual([
      administrationKeys.catalogs,
      administrationKeys.items,
      administrationKeys.suppliers,
    ]);
    expect(ITEM_SUBTREES).toEqual([administrationKeys.items]);
    expect(WAREHOUSE_SUBTREES).toEqual([administrationKeys.warehouses]);
    expect(PURCHASE_REQUEST_SUBTREES).toEqual([administrationKeys.purchaseRequests]);
    expect(administrationKeys).toEqual({
      catalogs: ['administration', 'catalogs'],
      items: ['administration', 'items'],
      warehouses: ['administration', 'warehouses'],
      suppliers: ['administration', 'suppliers'],
      procurementPolicy: ['administration', 'procurementPolicy'],
      purchaseRequests: ['administration', 'purchaseRequests'],
      rfqs: ['administration', 'rfqs'],
    });
  });
});

describe('a write’s answer', () => {
  const spied = (): { qc: QueryClient; reread: () => unknown[] } => {
    const qc = new QueryClient();
    const spy = vi.spyOn(qc, 'invalidateQueries').mockResolvedValue(undefined);
    return { qc, reread: () => spy.mock.calls.map(([filters]) => filters?.queryKey) };
  };

  it('re-reads every subtree on a success', () => {
    const { qc, reread } = spied();
    writeCallbacks(qc, CATALOG_SUBTREES).onSuccess();
    expect(reread()).toEqual([administrationKeys.catalogs, administrationKeys.items]);
  });

  it('re-reads them on a stale refusal, so the screen behind the form shows the row as it is', () => {
    const { qc, reread } = spied();
    writeCallbacks(qc, ITEM_SUBTREES).onError(
      new ApiError(ErrorCodes.STALE_DOCUMENT, 'moved', 409),
    );
    expect(reread()).toEqual([administrationKeys.items]);
  });

  it('re-reads nothing on any other refusal — nothing was written', () => {
    const { qc, reread } = spied();
    const callbacks = writeCallbacks(qc, WAREHOUSE_SUBTREES);
    callbacks.onError(new ApiError(ErrorCodes.ADMINISTRATION_DUPLICATE, 'taken', 409));
    callbacks.onError(new Error('offline'));
    expect(reread()).toEqual([]);
  });

  it('re-reads a request whose act was refused because its status moved on — a lost race too', () => {
    // Decide, return, submit and cancel name these: the words say to reload, and a reader outside
    // the branch room gets no signal that would.
    for (const code of [
      ErrorCodes.ADMINISTRATION_APPROVAL_NOT_PENDING,
      ErrorCodes.ADMINISTRATION_INVALID_TRANSITION,
      ErrorCodes.STALE_DOCUMENT,
    ]) {
      const { qc, reread } = spied();
      writeCallbacks(qc, PURCHASE_REQUEST_SUBTREES, PURCHASE_REQUEST_ACT_REREADS).onError(
        new ApiError(code, 'moved on', 422),
      );
      expect(reread(), code).toEqual([administrationKeys.purchaseRequests]);
    }
    // A refusal that changes nothing about where the request stands re-reads nothing.
    const { qc, reread } = spied();
    const callbacks = writeCallbacks(qc, PURCHASE_REQUEST_SUBTREES, PURCHASE_REQUEST_ACT_REREADS);
    callbacks.onError(new ApiError(ErrorCodes.ADMINISTRATION_REASON_REQUIRED, 'reason', 422));
    callbacks.onError(new ApiError(ErrorCodes.ADMINISTRATION_SEPARATION_OF_DUTIES, 'pair', 403));
    expect(reread()).toEqual([]);
    // A write that names none keeps re-reading on the stale refusal alone.
    const plain = spied();
    writeCallbacks(plain.qc, PURCHASE_REQUEST_SUBTREES).onError(
      new ApiError(ErrorCodes.ADMINISTRATION_APPROVAL_NOT_PENDING, 'moved on', 422),
    );
    expect(plain.reread()).toEqual([]);
  });
});

describe('the editor’s re-read after a stale save', () => {
  /** Each read of the record, answered when the case says. */
  const reads = (): ((dto: AdministrationPurchaseRequestDetailDto) => void)[] => {
    const answers: ((dto: AdministrationPurchaseRequestDetailDto) => void)[] = [];
    vi.mocked(requestsApi.getPurchaseRequest)
      .mockReset()
      .mockImplementation(() => new Promise((resolve) => answers.push(resolve)));
    return answers;
  };

  it('waits for the branch signal’s read that cancels the one it joined, rather than call the request unread', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
    const key = purchaseRequestKey('pr-1');
    qc.setQueryData(key, purchaseRequestDetail({ version: 1 }));
    // The editor holds the record open, as `usePurchaseRequest` does.
    const open = new QueryObserver(qc, {
      queryKey: key,
      queryFn: () => requestsApi.getPurchaseRequest('pr-1'),
      staleTime: Infinity,
    });
    const unsubscribe = open.subscribe(() => undefined);
    const answers = reads();
    // The save's 409 re-reads the subtree (the write hook), and the editor's re-read joins it.
    writeCallbacks(qc, PURCHASE_REQUEST_SUBTREES).onError(
      new ApiError(ErrorCodes.STALE_DOCUMENT, 'moved', 409),
    );
    const reading = rereadPurchaseRequest(qc, 'pr-1').then(
      (dto) => dto.version,
      (error: unknown) => error,
    );
    expect(answers).toHaveLength(1);
    // Another request in the branch changes meanwhile: its signal's sweep cancels that read for
    // its own (`cancelRefetch`).
    createRealtimeInvalidator(qc, {
      isHidden: () => false,
      throttled: [],
      isStaleOnly: () => false,
    }).invalidate(keysForTopic('administration.purchaseRequest'));
    expect(answers).toHaveLength(2);
    // The cancelled read is let go before either answers: the re-read joins the signal's, and
    // asks the server nothing more.
    await new Promise((settled) => setTimeout(settled, 0));
    expect(answers).toHaveLength(2);
    answers[0]?.(purchaseRequestDetail({ version: 2 }));
    answers[1]?.(purchaseRequestDetail({ version: 3 }));
    // Answered by the read that is still running, never a cancellation: the editor rebases on it.
    await expect(reading).resolves.toBe(3);
    unsubscribe();
  });

  it('still rejects a read that failed, so the editor says it could not read it again', async () => {
    vi.mocked(requestsApi.getPurchaseRequest)
      .mockReset()
      .mockRejectedValue(new ApiError(ErrorCodes.NOT_FOUND, 'gone', 404));
    await expect(rereadPurchaseRequest(new QueryClient(), 'pr-1')).rejects.toBeInstanceOf(ApiError);
  });
});
