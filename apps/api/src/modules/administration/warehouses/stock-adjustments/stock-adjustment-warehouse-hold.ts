// The adjustment's answer to "does something still hold this warehouse?" (OD-70 B, design §3.6), as an
// order's: one not yet ended would post into a store that had retired.
import { registerWarehouseHoldChecker } from '../warehouses/index';
import { administrationStockAdjustmentRepository as repository } from './stock-adjustment.repository';

registerWarehouseHoldChecker('openDocument', (warehouseId) =>
  repository.namesWarehouse(warehouseId),
);
