// Where a material request is filed, and the stores it may ask (P6 plan §4.1, §4.2): of its requester's own
// branch, every one in use. The box that offers them and the create that checks them read one place, so the
// box never offers what the create would refuse.
import {
  type AdministrationRequestableWarehouseDto,
  type ListAdministrationRequestableWarehousesQuery,
} from '@ecms/contracts';
import { narrowToBranch } from '../../../../shared/base/branch-scope';
import { ForbiddenError, NotFoundError } from '../../../../shared/errors';
import {
  hasPermission,
  keyCoversUnit,
  scopeSelector,
  type AuthContext,
} from '../../../../shared/types';
import { creatorPlacement, requesterRefusal } from '../../people/index';
import { refuseIf, retiredStoreRefusal } from '../../shared/refusals';
import { activeWarehousesOf, warehouseToFileOn, type FiledWarehouse } from '../warehouses/index';
import { otherBranchRefusal } from './material-request-rules';
import { administrationMaterialRequestRepository as repository } from './material-request.repository';

const CREATE = 'administrationMaterialRequest.create';
const EDIT = 'administrationMaterialRequest.edit';

/**
 * Where the caller's request is filed: their own employee, in the department and the branch they work in.
 * 422 where HR gives them no such place. A key that does not cover it is a 403, for the scope that hides
 * another department's requests must not let them file one there; and the branch chosen in the top bar is
 * theirs (400), so that they never make a draft their own register then hides.
 */
export const filingPlaceOf = async (ctx: AuthContext) => {
  const placement = await creatorPlacement(ctx.userId);
  if (placement.problem !== null) throw requesterRefusal(placement.problem, 'material request');
  const { employee, copyId, branchId } = placement;
  if (!keyCoversUnit(ctx, CREATE, branchId, copyId)) {
    throw new ForbiddenError(`${CREATE} does not cover this department`);
  }
  narrowToBranch(scopeSelector(ctx, CREATE), branchId, 'branchId');
  return { employee, copyId, branchId };
};

/** The store a request of `branchId` asks, as it stands: 404 when unknown, 422 when it may not be asked. */
export const storeToAsk = async (
  warehouseId: string,
  branchId: string,
): Promise<FiledWarehouse> => {
  const store = await warehouseToFileOn(warehouseId);
  if (store === null) throw new NotFoundError('warehouse not found');
  refuseIf(otherBranchRefusal(store, branchId));
  refuseIf(retiredStoreRefusal(store, 'a material request'));
  return store;
};

/**
 * What the box offers, by code: for a request yet to be written, the stores of the branch it would be filed
 * in, under `.create`; for a draft, those of the branch it was filed in, under `.edit`, since its requester
 * may have moved.
 */
export const requestableWarehouses = async (
  { materialRequestId }: ListAdministrationRequestableWarehousesQuery,
  ctx: AuthContext,
): Promise<AdministrationRequestableWarehouseDto[]> => {
  const key = materialRequestId === undefined ? CREATE : EDIT;
  if (!hasPermission(ctx, key)) throw new ForbiddenError(`${key} is needed`);
  const branchId =
    materialRequestId === undefined
      ? (await filingPlaceOf(ctx)).branchId
      : await branchOfDraft(materialRequestId, ctx);
  return activeWarehousesOf(branchId);
};

const branchOfDraft = async (id: string, ctx: AuthContext): Promise<string> => {
  const draft = await repository.findById(id, scopeSelector(ctx, EDIT));
  if (draft === null) throw new NotFoundError('material request not found');
  return String(draft.branchId);
};
