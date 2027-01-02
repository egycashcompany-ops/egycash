// TanStack Query hooks for the material requests (ADR-013; P6 plan §9.4, §10). Every write re-reads the
// `materialRequests` subtree, the register and each record alike, and what waits on senior management
// (`executive/decisions`). The branch signal of `administration.materialRequest` re-reads both for every
// other reader.
//
// A write refused because the request moved on — a stale version (409 `STALE_DOCUMENT`), a status that no
// longer allows it (422 `ADMINISTRATION_INVALID_TRANSITION`), or a decision already settled (422
// `ADMINISTRATION_APPROVAL_NOT_PENDING`) — re-reads them too, so the record behind its dialog shows the
// request as it now is; and so does one no answer came to, which may have landed (`useAdministrationAct`).
//
// No signal says that a file's scan has answered, so the record asks again on the module's scan wait while
// one of its files is pending, as a stock adjustment's does.
//
// WHOEVER HOLDS `.approve` ALONE JOINS NO ROOM (P6 plan §9.3), so no signal reaches them: what awaits
// their decision and the record they decide on are read again on the return to the tab.
import {
  isCancelledError,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';
import {
  ErrorCodes,
  type AdministrationMaterialRequestDetailDto,
  type CancelAdministrationMaterialRequest,
  type CancelAdministrationRequestRemainder,
  type CreateAdministrationMaterialRequest,
  type DecideAdministrationMaterialRequest,
  type ReturnAdministrationMaterialRequest,
  type SubmitAdministrationMaterialRequest,
  type UpdateAdministrationMaterialRequest,
} from '@ecms/contracts';
import {
  administrationKeys,
  materialRequestKey,
  materialRequestListKey,
  materialRequestsAwaitingDecisionKey,
  requestableWarehousesKey,
} from './administration-keys';
import { useAdministrationAct, useStockDocumentSave } from './catalog-queries';
import { type AdministrationListParams } from './catalog-api';
import { documentScanDelay } from './rfqs-queries';
import * as api from './material-requests-api';

export const useMaterialRequests = (params: AdministrationListParams, enabled = true) =>
  useQuery({
    queryKey: materialRequestListKey(params),
    queryFn: () => api.listMaterialRequests(params),
    placeholderData: (prev) => prev,
    enabled,
  });

/** What awaits a decision within the reader's `.approve` reach — paging only. */
export const useMaterialRequestsAwaitingDecision = (
  params: AdministrationListParams,
  enabled = true,
) =>
  useQuery({
    queryKey: materialRequestsAwaitingDecisionKey(params),
    queryFn: () => api.listMaterialRequestsAwaitingDecision(params),
    placeholderData: (prev) => prev,
    enabled,
    refetchOnWindowFocus: true,
  });

/** One request's record; while a file of it is scanned, it asks again on the scan's own wait. */
export const useMaterialRequest = (id: string) =>
  useQuery({
    queryKey: materialRequestKey(id),
    queryFn: () => api.getMaterialRequest(id),
    enabled: id !== '',
    retry: false,
    refetchInterval: (query) => documentScanDelay(query, Date.now()),
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
  });

/**
 * The request as it now is — what the editor rebases on after a stale save. A read dropped with none in its
 * place is asked again, as an order's (`rereadPurchaseOrder`); only a read that failed rejects.
 */
export const rereadMaterialRequest = (
  qc: QueryClient,
  id: string,
): Promise<AdministrationMaterialRequestDetailDto> =>
  qc
    .fetchQuery({
      queryKey: materialRequestKey(id),
      queryFn: () => api.getMaterialRequest(id),
      staleTime: 0,
    })
    .catch((error: unknown) =>
      isCancelledError(error) ? rereadMaterialRequest(qc, id) : Promise.reject(error),
    );

export const useRereadMaterialRequest = (): ((
  id: string,
) => Promise<AdministrationMaterialRequestDetailDto>) => {
  const qc = useQueryClient();
  return (id) => rereadMaterialRequest(qc, id);
};

/** What a request's write moves: the requests, and what waits on senior management. */
export const MATERIAL_REQUEST_SUBTREES = [
  administrationKeys.materialRequests,
  ['executive', 'decisions'],
] as const;

/** The refusals of a write that mean the request moved on, so it is re-read. */
export const MATERIAL_REQUEST_ACT_REREADS = [
  ErrorCodes.STALE_DOCUMENT,
  ErrorCodes.ADMINISTRATION_APPROVAL_NOT_PENDING,
  ErrorCodes.ADMINISTRATION_INVALID_TRANSITION,
] as const;

/**
 * The same, and what can refuse a draft for what it asks: an item or its store since. The record, read again,
 * marks a line whose item was retired or is counted in another unit.
 */
export const MATERIAL_REQUEST_JUDGED_REREADS = [
  ...MATERIAL_REQUEST_ACT_REREADS,
  ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED,
  ErrorCodes.ADMINISTRATION_REFERENCE_INACTIVE,
  ErrorCodes.ADMINISTRATION_ITEM_UNIT_CHANGED,
] as const;

/** The same, and what ends a cancel with no version moved: something of it was issued, or a round was decided. */
export const MATERIAL_REQUEST_CANCEL_REREADS = [
  ...MATERIAL_REQUEST_ACT_REREADS,
  ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED,
] as const;

/**
 * What a save moves beside: the items, whose names and units it reads, and the stores it may ask, for one
 * retired since refuses it.
 */
export const MATERIAL_REQUEST_SAVE_SUBTREES = [
  ...MATERIAL_REQUEST_SUBTREES,
  administrationKeys.items,
  administrationKeys.warehouses,
] as const;

/** What the cancel of what is left moves beside: what a stock issue in draft may still give of it. */
export const MATERIAL_REQUEST_REMAINDER_SUBTREES = [
  ...MATERIAL_REQUEST_SUBTREES,
  administrationKeys.stockIssues,
] as const;

/** The stores a request may ask, read whole, for the API pages none: a new one's, or a draft's. */
export const useRequestableWarehouses = (materialRequestId?: string) =>
  useQuery({
    queryKey: requestableWarehousesKey(materialRequestId),
    queryFn: () => api.listRequestableWarehouses(materialRequestId),
    retry: false,
  });

export const useCreateMaterialRequest = () =>
  useStockDocumentSave(
    (body: CreateAdministrationMaterialRequest) => api.createMaterialRequest(body),
    MATERIAL_REQUEST_SAVE_SUBTREES,
    MATERIAL_REQUEST_JUDGED_REREADS,
  );

export const useUpdateMaterialRequest = () =>
  useStockDocumentSave(
    ({ id, body }: { id: string; body: UpdateAdministrationMaterialRequest }) =>
      api.updateMaterialRequest(id, body),
    MATERIAL_REQUEST_SAVE_SUBTREES,
    MATERIAL_REQUEST_JUDGED_REREADS,
  );

export const useSubmitMaterialRequest = () =>
  useAdministrationAct(
    ({ id, body }: { id: string; body: SubmitAdministrationMaterialRequest }) =>
      api.submitMaterialRequest(id, body),
    MATERIAL_REQUEST_SUBTREES,
    MATERIAL_REQUEST_JUDGED_REREADS,
  );

export const useDecideMaterialRequest = () =>
  useAdministrationAct(
    ({ id, body }: { id: string; body: DecideAdministrationMaterialRequest }) =>
      api.decideMaterialRequest(id, body),
    MATERIAL_REQUEST_SUBTREES,
    MATERIAL_REQUEST_ACT_REREADS,
  );

export const useReturnMaterialRequest = () =>
  useAdministrationAct(
    ({ id, body }: { id: string; body: ReturnAdministrationMaterialRequest }) =>
      api.returnMaterialRequest(id, body),
    MATERIAL_REQUEST_SUBTREES,
    MATERIAL_REQUEST_ACT_REREADS,
  );

export const useCancelMaterialRequest = () =>
  useAdministrationAct(
    ({ id, body }: { id: string; body: CancelAdministrationMaterialRequest }) =>
      api.cancelMaterialRequest(id, body),
    MATERIAL_REQUEST_SUBTREES,
    MATERIAL_REQUEST_CANCEL_REREADS,
  );

export const useCancelMaterialRequestRemainder = () =>
  useAdministrationAct(
    ({ id, body }: { id: string; body: CancelAdministrationRequestRemainder }) =>
      api.cancelMaterialRequestRemainder(id, body),
    MATERIAL_REQUEST_REMAINDER_SUBTREES,
    MATERIAL_REQUEST_CANCEL_REREADS,
  );

export const useAddMaterialRequestAttachment = () =>
  useAdministrationAct(
    (input: api.AddMaterialRequestAttachmentInput) => api.addMaterialRequestAttachment(input),
    MATERIAL_REQUEST_SUBTREES,
    MATERIAL_REQUEST_ACT_REREADS,
  );

export const useRemoveMaterialRequestAttachment = () =>
  useAdministrationAct(
    (input: { id: string; attachmentId: string; version: number }) =>
      api.removeMaterialRequestAttachment(input),
    MATERIAL_REQUEST_SUBTREES,
    MATERIAL_REQUEST_ACT_REREADS,
  );
