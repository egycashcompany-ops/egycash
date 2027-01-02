// The issue's answer to "does something still hold this warehouse?" (OD-70 B, design §3.6), as a receipt's: a
// draft could never be posted out of a store that had retired. One posted holds nothing: what it took is
// gone from there.
import { registerWarehouseHoldChecker } from '../warehouses/index';
import { administrationStockIssueRepository as repository } from './stock-issue.repository';

registerWarehouseHoldChecker('openDocument', (warehouseId) =>
  repository.namesWarehouse(warehouseId),
);
