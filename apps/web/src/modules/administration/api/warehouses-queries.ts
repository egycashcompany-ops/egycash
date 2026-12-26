// TanStack Query hooks for the warehouses (ADR-013). A warehouse write re-reads the register; the
// branch options and the department options are their own subtrees, since no warehouse write
// changes what a key reaches or which departments exist.
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  type AdministrationWarehouseDto,
  type AdministrationWritableWarehouseDocument,
  type AdministrationWritableWarehouseDto,
  type CreateAdministrationWarehouse,
  type UpdateAdministrationWarehouse,
} from '@ecms/contracts';
import { foldIncludes } from '../../../shared/lib/fold';
import {
  administrationKeys,
  departmentNamesKey,
  departmentOptionsKey,
  warehouseBranchOptionsKey,
  warehouseKey,
  warehouseListKey,
  writableWarehousesKey,
} from './administration-keys';
import { type AdministrationListParams } from './catalog-api';
import { useAdministrationWrite } from './catalog-queries';
import * as api from './warehouses-api';

export const useAdministrationWarehouses = (params: AdministrationListParams, enabled = true) =>
  useQuery({
    queryKey: warehouseListKey(params),
    queryFn: () => api.listWarehouses(params),
    placeholderData: (prev) => prev,
    enabled,
  });

/**
 * The warehouse picker's search (ADR-019 rule 5; P4 plan §9.4): the active warehouses the reader reaches
 * for what was typed, a page of eight, asked only once something is typed and the reader may open the
 * box. Keyed under `warehouses`, so every warehouse write and the topic's realtime row refresh it.
 */
export const useWarehouseSearch = (search: string, enabled: boolean) =>
  useQuery({
    queryKey: warehouseListKey({ picker: search, isActive: true }),
    queryFn: () =>
      api.listWarehouses({
        search,
        isActive: true,
        page: 1,
        pageSize: api.WAREHOUSE_PICKER_ROWS,
      }),
    enabled: enabled && search.trim() !== '',
    staleTime: 30_000,
  });

/**
 * The search of a list's store filter (P5.W1a): the picker's, over retired warehouses too, since what
 * moved in one stays. Under `warehouses`, as the picker's.
 */
export const useWarehouseFilterSearch = (search: string, enabled: boolean) =>
  useQuery({
    queryKey: warehouseListKey({ picker: search, all: true }),
    queryFn: () => api.listWarehouses({ search, page: 1, pageSize: api.WAREHOUSE_PICKER_ROWS }),
    enabled: enabled && search.trim() !== '',
    staleTime: 30_000,
  });

/** The stores where the reader may write a document (P5.W1c), read whole, for the API pages none. */
export const useWritableWarehouses = (
  of: AdministrationWritableWarehouseDocument,
  enabled = true,
) =>
  useQuery({
    queryKey: writableWarehousesKey(of),
    queryFn: () => api.listWritableWarehouses(of),
    enabled,
  });

/**
 * The store box's search over them (P5.W1c): read once, when something is typed, and narrowed here by
 * code and either name, folded as the API folds a search. A letter more asks for nothing, so a read that
 * failed is asked for again by the box's own button.
 */
export const useWritableStoreSearch = (
  of: AdministrationWritableWarehouseDocument,
  search: string,
  enabled: boolean,
): {
  isPending: boolean;
  isError: boolean;
  isFetching: boolean;
  refetch: () => unknown;
  data: { items: readonly AdministrationWritableWarehouseDto[] } | undefined;
} => {
  const { isPending, isError, isFetching, refetch, data } = useWritableWarehouses(
    of,
    enabled && search.trim() !== '',
  );
  const items = data?.filter(({ code, name }) =>
    [code, name.ar, name.en].some((text) => foldIncludes(text, search.trim())),
  );
  return { isPending, isError, isFetching, refetch, data: items && { items } };
};

/** One warehouse, retired or not: what names the store a filter holds when no row does (P5.W1a). */
export const useAdministrationWarehouse = (id: string) =>
  useQuery({
    queryKey: warehouseKey(id),
    queryFn: () => api.getWarehouse(id),
    enabled: id !== '',
    retry: false,
  });

/**
 * What the reader may do per branch. It follows the top bar's choice (`canView`, `canCreate`), so
 * it is read again when the screen mounts rather than kept for the session.
 */
export const useWarehouseBranchOptions = (enabled = true) =>
  useQuery({
    queryKey: warehouseBranchOptionsKey(),
    queryFn: api.listWarehouseBranchOptions,
    enabled,
  });

/** The platform's active departments — rarely change, so cached for a while. */
export const useDepartmentOptions = (enabled = true) =>
  useQuery({
    queryKey: departmentOptionsKey(),
    queryFn: () => api.listDepartmentOptions(),
    staleTime: 5 * 60_000,
    enabled,
  });

/**
 * Every department, the retired ones too — read only to NAME a department a warehouse already
 * points at that the active list no longer holds, never to offer one.
 */
export const useDepartmentNames = (enabled = true) =>
  useQuery({
    queryKey: departmentNamesKey(),
    queryFn: () => api.listDepartmentOptions(true),
    staleTime: 5 * 60_000,
    enabled,
  });

/** One warehouse as it now is — what a form rebases on after a stale save. */
export const useRereadWarehouse = (): ((id: string) => Promise<AdministrationWarehouseDto>) => {
  const qc = useQueryClient();
  return (id) =>
    qc.fetchQuery({
      queryKey: warehouseKey(id),
      queryFn: () => api.getWarehouse(id),
      staleTime: 0,
    });
};

/**
 * A warehouse is shown on its register and the home's count, both under `warehouses`, and named in the
 * stock's lists (P5.2).
 */
export const WAREHOUSE_SUBTREES = [
  administrationKeys.warehouses,
  administrationKeys.stock,
] as const;

export const useCreateWarehouse = () =>
  useAdministrationWrite(
    (body: CreateAdministrationWarehouse) => api.createWarehouse(body),
    WAREHOUSE_SUBTREES,
  );

export const useUpdateWarehouse = () =>
  useAdministrationWrite(
    ({ id, body }: { id: string; body: UpdateAdministrationWarehouse }) =>
      api.updateWarehouse(id, body),
    WAREHOUSE_SUBTREES,
  );
