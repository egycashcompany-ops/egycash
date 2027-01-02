// The return's answer to "does something still hold this warehouse?" (OD-70 B, design §3.6), as an issue's: a
// draft could never be posted into a store that had retired. One posted holds nothing: what it brought back is
// that store's balance, which holds it.
import { registerWarehouseHoldChecker } from '../warehouses/index';
import { administrationStockReturnRepository as repository } from './stock-return.repository';

registerWarehouseHoldChecker('openDocument', (warehouseId) =>
  repository.namesWarehouse(warehouseId),
);
