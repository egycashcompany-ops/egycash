// The stock adjustments' calls (ADR-013; P5 plan §4.1), one typed function per endpoint
// `apps/api/src/modules/administration/warehouses/stock-adjustments/stock-adjustment.routes.ts` serves
// for the register, the record, what awaits a decision, the four acts, the evidence attached to a draft
// (P5.W1b), the draft's create and edit (P5.W1c), and its paper with the copy of it that was signed
// (P5.W6a). No adjustment is deleted: each ends in a terminal status. Of the two DELETEs here one takes a
// file off a draft, and one the signed copy off an adjustment that takes one.
//
// A write answers the adjustment it wrote, with this reader's acts, so a screen that wrote it holds its
// new version — except to a caller who may write and not read: the API answers 204 with no body, which
// these calls hand back as `undefined`, those of the files and of the signed copy among them. The print
// alone answers its paper.
import {
  type AdministrationStockAdjustmentAwaitingDecisionDto,
  type AdministrationStockAdjustmentDetailDto,
  type AdministrationStockAdjustmentDto,
  type AdministrationStockAdjustmentPaperDto,
  type CancelAdministrationStockAdjustment,
  type CreateAdministrationStockAdjustment,
  type DecideAdministrationStockAdjustment,
  type Paginated,
  type ReturnAdministrationStockAdjustment,
  type SubmitAdministrationStockAdjustment,
  type UpdateAdministrationStockAdjustment,
} from '@ecms/contracts';
import {
  buildQuery,
  del,
  fetchBlob,
  get,
  getPage,
  patch,
  post,
  upload,
} from '../../../shared/lib/api-client';
import { type AdministrationListParams } from './catalog-api';

/** One page of the register, newest first: the server's one order. */
export const listStockAdjustments = (
  params: AdministrationListParams,
): Promise<Paginated<AdministrationStockAdjustmentDto>> =>
  getPage<AdministrationStockAdjustmentDto>(
    `/administration/stock-adjustments${buildQuery(params)}`,
  );

/**
 * What awaits a decision within the reader's `.approve` reach, oldest submission first: `page` and
 * `pageSize` only, as the list takes nothing else.
 */
export const listStockAdjustmentsAwaitingDecision = (
  params: AdministrationListParams,
): Promise<Paginated<AdministrationStockAdjustmentAwaitingDecisionDto>> =>
  getPage<AdministrationStockAdjustmentAwaitingDecisionDto>(
    `/administration/stock-adjustments/awaiting-decision${buildQuery(params)}`,
  );

/** One adjustment's record, with the acts this reader sees on it. */
export const getStockAdjustment = (id: string): Promise<AdministrationStockAdjustmentDetailDto> =>
  get<AdministrationStockAdjustmentDetailDto>(`/administration/stock-adjustments/${id}`);

/** A draft on the store it names for good, with or without lines; `undefined` as the submission's. */
export const createStockAdjustment = (
  body: CreateAdministrationStockAdjustment,
): Promise<AdministrationStockAdjustmentDetailDto | undefined> =>
  post<AdministrationStockAdjustmentDetailDto | undefined>(
    '/administration/stock-adjustments',
    body,
  );

/** A draft's edit: what it leaves out is kept, and `lines` replaces them all. */
export const updateStockAdjustment = (
  id: string,
  body: UpdateAdministrationStockAdjustment,
): Promise<AdministrationStockAdjustmentDetailDto | undefined> =>
  patch<AdministrationStockAdjustmentDetailDto | undefined>(
    `/administration/stock-adjustments/${id}`,
    body,
  );

/** A draft sent to its approval chain; `undefined` for a caller who may write and not read (204). */
export const submitStockAdjustment = (
  id: string,
  body: SubmitAdministrationStockAdjustment,
): Promise<AdministrationStockAdjustmentDetailDto | undefined> =>
  post<AdministrationStockAdjustmentDetailDto | undefined>(
    `/administration/stock-adjustments/${id}/submit`,
    body,
  );

/** A decision on a step. The approval that settles the chain moves the stock, and none undoes it. */
export const decideStockAdjustment = (
  id: string,
  body: DecideAdministrationStockAdjustment,
): Promise<AdministrationStockAdjustmentDetailDto | undefined> =>
  post<AdministrationStockAdjustmentDetailDto | undefined>(
    `/administration/stock-adjustments/${id}/decide`,
    body,
  );

/** A return for amendment: a draft again under its number; `undefined` as the submission's. */
export const returnStockAdjustment = (
  id: string,
  body: ReturnAdministrationStockAdjustment,
): Promise<AdministrationStockAdjustmentDetailDto | undefined> =>
  post<AdministrationStockAdjustmentDetailDto | undefined>(
    `/administration/stock-adjustments/${id}/return`,
    body,
  );

/** The cancel, of a draft or of one that waits for its approval; `undefined` as the submission's. */
export const cancelStockAdjustment = (
  id: string,
  body: CancelAdministrationStockAdjustment,
): Promise<AdministrationStockAdjustmentDetailDto | undefined> =>
  post<AdministrationStockAdjustmentDetailDto | undefined>(
    `/administration/stock-adjustments/${id}/cancel`,
    body,
  );

/**
 * The adjustment's paper, before its decision or once it is posted: a form that nothing counts, so a POST
 * that writes nothing, as an RFQ's (`printRfq`).
 */
export const printStockAdjustment = (id: string): Promise<AdministrationStockAdjustmentPaperDto> =>
  post<AdministrationStockAdjustmentPaperDto>(`/administration/stock-adjustments/${id}/print`, {});

// ── The evidence, «المستندات المؤيدة» ───────────────────────────────────────

/** What attaching a file sends: the file, what it is, and the version its reader was looking at. */
export interface AddStockAdjustmentAttachmentInput {
  id: string;
  file: File;
  label: string;
  version: number;
}

/** Link a file to a draft, as a request's (`addPurchaseRequestAttachment`): it is an edit of the draft. */
export const addStockAdjustmentAttachment = ({
  id,
  file,
  label,
  version,
}: AddStockAdjustmentAttachmentInput): Promise<
  AdministrationStockAdjustmentDetailDto | undefined
> => {
  const form = new FormData();
  form.append('file', file);
  form.append('label', label);
  form.append('version', String(version));
  return upload<AdministrationStockAdjustmentDetailDto | undefined>(
    `/administration/stock-adjustments/${id}/attachments`,
    form,
  );
};

/** Take a file's link off — `?version=`, since a DELETE carries no body. The file stays in Files. */
export const removeStockAdjustmentAttachment = ({
  id,
  attachmentId,
  version,
}: {
  id: string;
  attachmentId: string;
  version: number;
}): Promise<AdministrationStockAdjustmentDetailDto | undefined> =>
  del<AdministrationStockAdjustmentDetailDto | undefined>(
    `/administration/stock-adjustments/${id}/attachments/${attachmentId}${buildQuery({ version })}`,
  );

/** A file's bytes, under the record's own read — an approver's included (design §11.5). */
export const fetchStockAdjustmentAttachment = (id: string, attachmentId: string): Promise<Blob> =>
  fetchBlob(`/administration/stock-adjustments/${id}/attachments/${attachmentId}`);

// ── Its paper once it is signed (P5.W6a) ────────────────────────────────────

/** The bytes of the signed copy, under the record's own read — an approver's included. */
export const fetchStockAdjustmentSignedCopy = (id: string): Promise<Blob> =>
  fetchBlob(`/administration/stock-adjustments/${id}/signed-copy`);

/** The signed copy filed, or put in the place of the one there; `undefined` as the submission's. */
export const fileStockAdjustmentSignedCopy = ({
  id,
  file,
  version,
}: {
  id: string;
  file: File;
  version: number;
}): Promise<AdministrationStockAdjustmentDetailDto | undefined> => {
  const form = new FormData();
  form.append('file', file);
  form.append('version', String(version));
  return upload<AdministrationStockAdjustmentDetailDto | undefined>(
    `/administration/stock-adjustments/${id}/signed-copy`,
    form,
  );
};

/** The signed copy's link taken off — `?version=`, since a DELETE carries no body. */
export const removeStockAdjustmentSignedCopy = ({
  id,
  version,
}: {
  id: string;
  version: number;
}): Promise<AdministrationStockAdjustmentDetailDto | undefined> =>
  del<AdministrationStockAdjustmentDetailDto | undefined>(
    `/administration/stock-adjustments/${id}/signed-copy${buildQuery({ version })}`,
  );
