// What a document that puts stock right rests on (design §11.2; P5 plan §4.3) — «المستندات المؤيدة»: one
// category for the evidence of them all, as `signed-papers.ts` has one for what they sign.
import {
  ADMINISTRATION_EVIDENCE_FILE_CATEGORY,
  ADMINISTRATION_EVIDENCE_MAX_MB,
  ADMINISTRATION_EVIDENCE_MIMES,
  type CreateFileCategory,
} from '@ecms/contracts';
import { ensureCategory } from './file-store';

export const EVIDENCE_CATEGORY: CreateFileCategory = {
  key: ADMINISTRATION_EVIDENCE_FILE_CATEGORY,
  name: { ar: 'المستندات المؤيدة', en: 'Supporting evidence' },
  allowedMimeTypes: [...ADMINISTRATION_EVIDENCE_MIMES],
  maxSizeMb: ADMINISTRATION_EVIDENCE_MAX_MB,
  // OD-77 A: kept for ever, as every paper of the module is.
  retentionDays: null,
};

/** Boot-time and idempotent, so the category exists before the first upload asks for it. */
export const ensureEvidenceCategory = async (): Promise<string> =>
  ensureCategory(EVIDENCE_CATEGORY);
