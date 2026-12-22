import { BaseRepository } from '../../../../shared/base/base.repository';
import { collectionReady } from '../../shared/collection-ready';
import {
  AdministrationProcurementPolicyModel,
  PROCUREMENT_POLICY_KEY,
  type AdministrationProcurementPolicyDoc,
} from './procurement-policy.model';

class AdministrationProcurementPolicyRepository extends BaseRepository<AdministrationProcurementPolicyDoc> {
  /** Awaited before every write: `ux_key` is the only guard two racing first reads meet. */
  readonly ensureCollection = collectionReady(AdministrationProcurementPolicyModel);

  constructor() {
    super(AdministrationProcurementPolicyModel, {}); // one policy for the whole company, no scoping (P3 plan §6.7)
  }

  /** The one policy, or null before anything has written it. */
  async findPolicy(): Promise<AdministrationProcurementPolicyDoc | null> {
    return this.findOne({ key: PROCUREMENT_POLICY_KEY });
  }
}

export const administrationProcurementPolicyRepository =
  new AdministrationProcurementPolicyRepository();
