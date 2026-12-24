// The order's answer to "does a line name this item in its unit?" (design §2.3.4, §3.6): registered
// with the item feature at module load, so an item edit that changes the unit asks it first
// (`ADMINISTRATION_ITEM_UNIT_LOCKED`). The supplier is sent a quantity in that unit.
import { registerItemReferenceChecker } from '../../catalog/items/index';
import { administrationPurchaseOrderRepository as repository } from './purchase-order.repository';

registerItemReferenceChecker(async (itemId) =>
  (await repository.namesItem(itemId)) ? 'purchaseOrderLine' : null,
);
