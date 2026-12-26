// The ledger's answer to "is this item's unit fixed, and whether it is stocked?" (design §2.3.4; D3 of
// 2026-11-29; P5 plan §7.6): registered with the item feature at module load, so an edit that changes
// either asks it first. A quantity on hand is counted in that unit, and what a store holds of an item
// that no store keeps could never be moved out.
import { registerItemReferenceChecker } from '../../catalog/items/index';
import { administrationStockMovementRepository as repository } from './stock-movement.repository';

registerItemReferenceChecker(async (itemId) =>
  (await repository.namesItem(itemId)) ? 'stockMovement' : null,
);
