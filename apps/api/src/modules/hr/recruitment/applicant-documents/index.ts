// The applicant-documents feature's public surface. Nothing outside reaches past it.
export { applicantDocumentService } from './applicant-document.service';
export { applicantDocumentTypeService } from './applicant-document-type.service';
// «Fix every ID card photo»: one run over every card already on applicants' files.
export { cardAutoFixRunService, cardAutoFixRunJobHandlers } from './card-auto-fix-run.service';
export {
  buildApplicantDocumentsRouter,
  buildApplicantPortalDocumentsRouter,
} from './applicant-document.routes';
export {
  APPLICANT_DOCUMENT_ENTITY_TYPE,
  ensureApplicantDocsCategory,
  hrApplicantDocumentFileAuthorizers,
  publicApplyFilingContext,
} from './applicant-document.files';
