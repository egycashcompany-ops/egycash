// The opening's answer to "does something still hold this warehouse?" (OD-70 B, design §3.6), as an
// adjustment's: a draft could never be posted into a store that had retired. One posted holds it by its
// stock, which is the ledger's to say.
import { registerWarehouseHoldChecker } from '../warehouses/index';
import { administrationOpeningBalanceRepository as repository } from './opening-balance.repository';

registerWarehouseHoldChecker('openDocument', (warehouseId) =>
  repository.namesWarehouse(warehouseId),
);
