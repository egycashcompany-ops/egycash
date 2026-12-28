// Public surface of the Evaluation Batches feature (RW8). The HR manifest and tests import from
// here; internal files are not reached across the feature boundary (ADR-003).
export { buildEvaluationBatchesRouter } from './evaluation-batch.routes';
export { evaluationBatchService, MANUAL_CARD_TAG } from './evaluation-batch.service';
export { buildEvaluationBatchPackage } from './evaluation-batch-package';
export { evaluationBatchPreviewJobHandlers } from './evaluation-batch-preview-remote';
export { ensureEvaluationBatchCategory } from './evaluation-batch.files';
export { type EvaluationBatchDoc, type BatchItem } from './evaluation-batch.model';
export {
  registerBatchHireFollow,
  registerBatchMotherNameFollow,
  registerBatchPositionFollow,
  registerBatchReturnFollow,
} from './evaluation-batch.consumers';
