// What came with a delivery (design §11.2; P5 plan §4.3) — «مستندات التوريد»: the supplier's delivery note,
// the packing list, photographs of the goods that were refused. A category of its own, for goods receipts
// alone: what puts stock right rests on `shared/evidence.ts`.
import {
  ADMINISTRATION_DELIVERY_DOCUMENT_FILE_CATEGORY,
  ADMINISTRATION_DELIVERY_DOCUMENT_MAX_MB,
  ADMINISTRATION_DELIVERY_DOCUMENT_MIMES,
  type CreateFileCategory,
} from '@ecms/contracts';
import { ensureCategory } from '../../shared/file-store';

export const DELIVERY_DOCUMENT_CATEGORY: CreateFileCategory = {
  key: ADMINISTRATION_DELIVERY_DOCUMENT_FILE_CATEGORY,
  name: { ar: 'مستندات التوريد', en: 'Delivery documents' },
  allowedMimeTypes: [...ADMINISTRATION_DELIVERY_DOCUMENT_MIMES],
  maxSizeMb: ADMINISTRATION_DELIVERY_DOCUMENT_MAX_MB,
  // OD-77 A: kept for ever, as every paper of the module is.
  retentionDays: null,
};

/** Boot-time and idempotent, so the category exists before the first upload asks for it. */
export const ensureDeliveryDocumentsCategory = async (): Promise<string> =>
  ensureCategory(DELIVERY_DOCUMENT_CATEGORY);
