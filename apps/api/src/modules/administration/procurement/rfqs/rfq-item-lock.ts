// The RFQ's answer to "does a line name this item in its unit?" (design §2.3.4, §3.6): registered
// with the item feature at module load, so an item edit that changes the unit asks it first
// (`ADMINISTRATION_ITEM_UNIT_LOCKED`). The suppliers price a line in that unit.
import { registerItemReferenceChecker } from '../../catalog/items/index';
import { administrationRfqRepository as repository } from './rfq.repository';

registerItemReferenceChecker(async (itemId) =>
  (await repository.namesItem(itemId)) ? 'rfqLine' : null,
);
