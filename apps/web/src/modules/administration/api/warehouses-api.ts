// The warehouses' calls (ADR-013), one typed function per endpoint
// `apps/api/src/modules/administration/warehouses/warehouses/warehouse.routes.ts` serves. No delete:
// `isActive: false` on the PATCH retires a warehouse (§5.3).
//
// Which branches the register's filter and the create dialog offer is the module's own read,
// `/administration/warehouses/branch-options` — the web cannot work out a key's reach per branch
// (§19.3), and so are the stores a document's writer may pick, `/administration/warehouses/writable`
// (P5.W1c). The department a warehouse names is a platform option (`/platform/departments/options`,
// readable by any signed-in user), read here rather than through the Organization module: no module
// imports another (`.github/pull_request_template.md`, IT's `it-api.ts` precedent).
import {
  type AdministrationWarehouseBranchOptionDto,
  type AdministrationWarehouseDto,
  type AdministrationWritableWarehouseDocument,
  type AdministrationWritableWarehouseDto,
  type CreateAdministrationWarehouse,
  type OrgUnitOptionDto,
  type Paginated,
  type UpdateAdministrationWarehouse,
} from '@ecms/contracts';
import { buildQuery, get, getPage, patch, post } from '../../../shared/lib/api-client';
import { type AdministrationListParams } from './catalog-api';

export const listWarehouses = (
  params: AdministrationListParams,
): Promise<Paginated<AdministrationWarehouseDto>> =>
  getPage<AdministrationWarehouseDto>(`/administration/warehouses${buildQuery(params)}`);

/** The warehouse picker's few rows for what was typed — the item picker's eight. */
export const WAREHOUSE_PICKER_ROWS = 8;

/** One warehouse, retired or not — what a form re-reads after a stale save. */
export const getWarehouse = (id: string): Promise<AdministrationWarehouseDto> =>
  get<AdministrationWarehouseDto>(`/administration/warehouses/${id}`);

export const createWarehouse = (
  body: CreateAdministrationWarehouse,
): Promise<AdministrationWarehouseDto> =>
  post<AdministrationWarehouseDto>('/administration/warehouses', body);

export const updateWarehouse = (
  id: string,
  body: UpdateAdministrationWarehouse,
): Promise<AdministrationWarehouseDto> =>
  patch<AdministrationWarehouseDto>(`/administration/warehouses/${id}`, body);

/** Every active branch, as the top bar names and orders them, with `canView` and `canCreate`. */
export const listWarehouseBranchOptions = (): Promise<AdministrationWarehouseBranchOptionDto[]> =>
  get<AdministrationWarehouseBranchOptionDto[]>('/administration/warehouses/branch-options');

/**
 * The active stores where the reader may write that document, under the branch chosen in the top bar: all
 * of them in one answer, by the document's own create key and not the register's.
 */
export const listWritableWarehouses = (
  of: AdministrationWritableWarehouseDocument,
): Promise<AdministrationWritableWarehouseDto[]> =>
  get<AdministrationWritableWarehouseDto[]>(
    `/administration/warehouses/writable${buildQuery({ for: of })}`,
  );

/**
 * The departments — each branch's copies, `parentId` its branch — for the warehouse's owner. The
 * active ones by default, as a picker offers them; `includeInactive` adds the retired ones, only to
 * NAME the department a warehouse already points at (the platform's own rule for the read).
 */
export const listDepartmentOptions = (includeInactive = false): Promise<OrgUnitOptionDto[]> =>
  get<OrgUnitOptionDto[]>(
    `/platform/departments/options${includeInactive ? '?includeInactive=true' : ''}`,
  );
