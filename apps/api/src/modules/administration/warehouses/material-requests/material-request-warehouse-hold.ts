// The material request's answer to "does something still hold this warehouse?" (OD-70 B, design §3.6): one
// that has not ended asks the store for goods, and a store that retired could give none.
import { registerWarehouseHoldChecker } from '../warehouses/index';
import { administrationMaterialRequestRepository as repository } from './material-request.repository';

registerWarehouseHoldChecker('openDocument', (warehouseId) =>
  repository.namesWarehouse(warehouseId),
);
