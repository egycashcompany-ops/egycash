// The module's query keys against what re-reads them (design §13.6 A, ADR-013): every key a screen
// reads sits under the prefix the realtime rows invalidate for its topic, so a write elsewhere
// reaches it; each write re-reads exactly the subtrees its row is shown in; and a save refused for
// a moved `version` re-reads them too, while any other refusal re-reads nothing. The realtime rows
// repeat the prefixes as literals (the registry imports no module), so this is what ties the two.
import { describe, expect, it, vi } from 'vitest';
import { QueryClient } from '@tanstack/react-query';
import { ErrorCodes } from '@ecms/contracts';
import { ApiError } from '../../../shared/lib/api-client';
import { keysForTopic } from '../../../platform/realtime/invalidation-registry';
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
} from './purchase-requests-queries';
import { WAREHOUSE_SUBTREES } from './warehouses-queries';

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
      purchaseRequests: ['administration', 'purchaseRequests'],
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
