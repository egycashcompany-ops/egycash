// The material request's answer to "does a line name this item in its unit?" (design §2.3.4, §3.6): what a
// department asked for was counted in the unit the item had then, and a store gives it out in that one.
import { registerItemReferenceChecker } from '../../catalog/items/index';
import { administrationMaterialRequestRepository as repository } from './material-request.repository';

registerItemReferenceChecker(async (itemId) =>
  (await repository.namesItem(itemId)) ? 'materialRequestLine' : null,
);
