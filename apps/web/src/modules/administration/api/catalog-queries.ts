// TanStack Query hooks for the catalog (ADR-013): units, item categories and items. Every write
// invalidates exactly the subtrees its row is shown in — a unit or category is named on every item
// row and record (`unitName`, `categoryName`, `categoryParentName`), so its writes reach `items`
// too, and a category is also named on every supplier row and record, so its writes reach
// `suppliers` — and a refusal for a moved `version` (409 `STALE_DOCUMENT`) re-reads them as well,
// so the screen behind the dialog shows the row as it now is.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ErrorCodes,
  type AdministrationCatalogItemDto,
  type AdministrationItemCategoryDto,
  type AdministrationItemDto,
  type CreateAdministrationCatalogItem,
  type CreateAdministrationItemCategory,
  type CreateAdministrationItemInput,
  type UpdateAdministrationCatalogItem,
  type UpdateAdministrationItem,
  type UpdateAdministrationItemCategory,
} from '@ecms/contracts';
import { ApiError } from '../../../shared/lib/api-client';
import {
  useRecordWrite as useAdministrationWrite,
  writeCallbacks,
  type WriteCallbacks,
} from '../../../shared/lib/record-write';
import { maybeStored } from '../lib/refusals';
import {
  administrationKeys,
  catalogListKey,
  itemKey,
  itemListKey,
  wholeCatalogKey,
} from './administration-keys';
import * as api from './catalog-api';
import { type AdministrationListParams } from './catalog-api';

/**
 * A write that failed and may have been stored all the same re-reads as a stored one does: its answer
 * was lost, or the server broke while it answered.
 */
export const orMaybeStored = ({ onSuccess, onError }: WriteCallbacks): WriteCallbacks => ({
  onSuccess,
  onError: (error) => {
    if (maybeStored(error)) onSuccess();
    else onError(error);
  },
});

/**
 * An act on a document, whose reader is told when no answer came: it may have landed, so the page they are
 * sent to look at is read again as after one that did.
 */
export const useAdministrationAct = <TInput, TResult>(
  mutationFn: (input: TInput) => Promise<TResult>,
  subtrees: readonly (readonly unknown[])[],
  rereadOn: readonly string[],
) => {
  const qc = useQueryClient();
  return useMutation({ mutationFn, ...orMaybeStored(writeCallbacks(qc, subtrees, rereadOn)) });
};

/**
 * A stock document's save, and what a unit that changed since makes of it: the reader is told to pick the
 * item again, so what the items' boxes found before goes whole. Kept while it is read again, it would
 * offer the old unit.
 */
export const useStockDocumentSave = <TInput, TResult>(
  save: (input: TInput) => Promise<TResult>,
  subtrees: readonly (readonly unknown[])[],
  rereadOn: readonly string[],
) => {
  const qc = useQueryClient();
  return useAdministrationAct(
    (input: TInput) =>
      save(input).catch((error: unknown) => {
        if (
          error instanceof ApiError &&
          error.code === ErrorCodes.ADMINISTRATION_ITEM_UNIT_CHANGED
        ) {
          qc.removeQueries({ queryKey: administrationKeys.items, type: 'inactive' });
        }
        throw error;
      }),
    subtrees,
    rereadOn,
  );
};

/** A write, and the subtrees its success — or a refusal meaning the record moved — re-reads. */
export {
  useRecordWrite as useAdministrationWrite,
  writeCallbacks,
  type WriteCallbacks,
} from '../../../shared/lib/record-write';

// ── The catalogs screen's lists ─────────────────────────────────────────────

export const useAdministrationUnits = (params: AdministrationListParams, enabled = true) =>
  useQuery({
    queryKey: catalogListKey({ kind: 'unit', ...params }),
    queryFn: () => api.listUnits(params),
    placeholderData: (prev) => prev,
    enabled,
  });

export const useAdministrationCategories = (params: AdministrationListParams, enabled = true) =>
  useQuery({
    queryKey: catalogListKey({ kind: 'category', ...params }),
    queryFn: () => api.listCategories(params),
    placeholderData: (prev) => prev,
    enabled,
  });

// ── The selects' whole lists ────────────────────────────────────────────────

/**
 * Every unit, retired ones too: a select offers the active ones and keeps a retired current value
 * visible (IT's `ItCatalogSelect` rule). Readable under `administrationItem.view` or
 * `administrationCatalog.manage`.
 */
export const useWholeUnits = (enabled = true) =>
  useQuery({
    queryKey: wholeCatalogKey('unit'),
    queryFn: () => api.readWhole(api.listUnits),
    staleTime: 60_000,
    enabled,
  });

/** Every item category, both levels and retired ones too — the selects filter what they offer. */
export const useWholeCategories = (enabled = true) =>
  useQuery({
    queryKey: wholeCatalogKey('category'),
    queryFn: () => api.readWhole(api.listCategories),
    staleTime: 60_000,
    enabled,
  });

// ── A record as it now is, after a stale save ───────────────────────────────
// The open form rebases on it: the reader sees what was saved meanwhile, and the next Save is
// judged against the version it carries. Units and categories have no read by id, so they are
// found in their catalog read whole, fetched afresh; null when the row is no longer there.

export const useRereadUnit = (): ((id: string) => Promise<AdministrationCatalogItemDto | null>) => {
  const qc = useQueryClient();
  return async (id) => {
    const units = await qc.fetchQuery({
      queryKey: wholeCatalogKey('unit'),
      queryFn: () => api.readWhole(api.listUnits),
      staleTime: 0,
    });
    return units.find((unit) => unit.id === id) ?? null;
  };
};

export const useRereadCategory = (): ((
  id: string,
) => Promise<AdministrationItemCategoryDto | null>) => {
  const qc = useQueryClient();
  return async (id) => {
    const categories = await qc.fetchQuery({
      queryKey: wholeCatalogKey('category'),
      queryFn: () => api.readWhole(api.listCategories),
      staleTime: 0,
    });
    return categories.find((category) => category.id === id) ?? null;
  };
};

export const useRereadItem = (): ((id: string) => Promise<AdministrationItemDto>) => {
  const qc = useQueryClient();
  return (id) =>
    qc.fetchQuery({ queryKey: itemKey(id), queryFn: () => api.getItem(id), staleTime: 0 });
};

// ── Catalog writes ──────────────────────────────────────────────────────────

/** A unit is named on every item row and record, and on every row of the stock (P5.2). */
export const CATALOG_SUBTREES = [
  administrationKeys.catalogs,
  administrationKeys.items,
  administrationKeys.stock,
] as const;

/** A category is named on the supplier screens too (P1b.W); no supplier names a unit. */
export const CATEGORY_SUBTREES = [
  administrationKeys.catalogs,
  administrationKeys.items,
  administrationKeys.suppliers,
] as const;

/**
 * An item is named in the stock's lists too, which show its minimum (P5.2), and a draft receipt says of its
 * lines which of them a store keeps (P5.W4b).
 */
export const ITEM_SUBTREES = [
  administrationKeys.items,
  administrationKeys.stock,
  administrationKeys.goodsReceipts,
] as const;

export const useCreateUnit = () =>
  useAdministrationWrite(
    (body: Omit<CreateAdministrationCatalogItem, 'kind'>) => api.createUnit(body),
    CATALOG_SUBTREES,
  );

export const useUpdateUnit = () =>
  useAdministrationWrite(
    ({ id, body }: { id: string; body: UpdateAdministrationCatalogItem }) =>
      api.updateUnit(id, body),
    CATALOG_SUBTREES,
  );

export const useCreateCategory = () =>
  useAdministrationWrite(
    (body: CreateAdministrationItemCategory) => api.createCategory(body),
    CATEGORY_SUBTREES,
  );

export const useUpdateCategory = () =>
  useAdministrationWrite(
    ({ id, body }: { id: string; body: UpdateAdministrationItemCategory }) =>
      api.updateCategory(id, body),
    CATEGORY_SUBTREES,
  );

// ── Items ───────────────────────────────────────────────────────────────────

export const useAdministrationItems = (params: AdministrationListParams, enabled = true) =>
  useQuery({
    queryKey: itemListKey(params),
    queryFn: () => api.listItems(params),
    placeholderData: (prev) => prev,
    enabled,
  });

/**
 * The item picker's search (ADR-019 rule 5; P2 plan §9.4): the active items for what was typed, a
 * page of eight, asked only once something is typed and the reader may open the box. Keyed under
 * `items`, so the item topic's realtime row and every item write refresh it.
 */
export const useItemSearch = (search: string, enabled: boolean) =>
  useQuery({
    queryKey: itemListKey({ picker: search, isActive: true }),
    queryFn: () =>
      api.listItems({ search, isActive: true, page: 1, pageSize: api.ITEM_PICKER_ROWS }),
    enabled: enabled && search.trim() !== '',
    staleTime: 30_000,
  });

/**
 * The search over the items a store may hold (P5.W1a): stocked ones alone, retired ones too, since what
 * is left of one keeps its balance and its movements. What it asks is in its key, so it never shares
 * the picker's answer.
 */
export const useStockedItemSearch = (search: string, enabled: boolean) =>
  useQuery({
    queryKey: itemListKey({ picker: search, stockTracked: true }),
    queryFn: () =>
      api.listItems({ search, stockTracked: true, page: 1, pageSize: api.ITEM_PICKER_ROWS }),
    enabled: enabled && search.trim() !== '',
    staleTime: 30_000,
  });

/**
 * The search over the items a new count may name (P5.W2): stocked and active alike, which is what an
 * opening's line takes (P5 plan §4.4).
 */
export const useStockedActiveItemSearch = (search: string, enabled: boolean) =>
  useQuery({
    queryKey: itemListKey({ picker: search, isActive: true, stockTracked: true }),
    queryFn: () =>
      api.listItems({
        search,
        isActive: true,
        stockTracked: true,
        page: 1,
        pageSize: api.ITEM_PICKER_ROWS,
      }),
    enabled: enabled && search.trim() !== '',
    staleTime: 30_000,
  });

/**
 * The search of a register's item filter (P5.W3a): every item, for a line may name one since retired, or
 * one no store keeps.
 */
export const useItemFilterSearch = (search: string, enabled: boolean) =>
  useQuery({
    queryKey: itemListKey({ picker: search, all: true }),
    queryFn: () => api.listItems({ search, page: 1, pageSize: api.ITEM_PICKER_ROWS }),
    enabled: enabled && search.trim() !== '',
    staleTime: 30_000,
  });

export const useAdministrationItem = (id: string) =>
  useQuery({
    queryKey: itemKey(id),
    queryFn: () => api.getItem(id),
    enabled: id !== '',
    retry: false,
  });

export const useCreateItem = () =>
  useAdministrationWrite(
    (body: CreateAdministrationItemInput) => api.createItem(body),
    ITEM_SUBTREES,
  );

export const useUpdateItem = () =>
  useAdministrationWrite(
    ({ id, body }: { id: string; body: UpdateAdministrationItem }) => api.updateItem(id, body),
    ITEM_SUBTREES,
  );
