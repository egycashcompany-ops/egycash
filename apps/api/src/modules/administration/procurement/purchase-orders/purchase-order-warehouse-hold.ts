// The order's answer to "does something still hold this warehouse?" (OD-70 B, design §3.6): registered
// with the warehouse feature at module load, so a retirement asks it first
// (`ADMINISTRATION_DEACTIVATION_BLOCKED`). Goods may still be on their way to it.
import { registerWarehouseHoldChecker } from '../../warehouses/warehouses/index';
import { administrationPurchaseOrderRepository as repository } from './purchase-order.repository';

registerWarehouseHoldChecker(async (warehouseId) =>
  (await repository.namesWarehouse(warehouseId)) ? 'openDocument' : null,
);
