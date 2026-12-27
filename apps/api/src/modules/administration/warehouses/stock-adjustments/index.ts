// What the adjustment answers to its store registers as this index loads, with the manifest.
import './stock-adjustment-warehouse-hold';

// Management's desk, which the manifest registers, and the daily sweep it schedules (P5 plan §11).
export { registerStockAdjustmentDesk } from './stock-adjustment-desk';
export { stockAdjustmentFileAuthorizer } from './stock-adjustment-files';
export { buildAdministrationStockAdjustmentsRouter } from './stock-adjustment.routes';
export { ensureStockAdjustmentNumberCounter } from './stock-adjustment.service';
export { stockAdjustmentSweeps } from './stock-adjustment-sweeps';
