// The return's answer to "does something still hold this warehouse?" (OD-70 B, design §3.6), as a
// receipt's: a draft of goods that the store holds could never be posted once it had retired.
import { registerWarehouseHoldChecker } from '../warehouses/index';
import { administrationSupplierReturnRepository as repository } from './supplier-return.repository';

registerWarehouseHoldChecker('openDocument', (warehouseId) =>
  repository.namesWarehouse(warehouseId),
);
