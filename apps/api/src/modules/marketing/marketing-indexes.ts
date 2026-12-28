// The module's models, as the seed hands them to the shared index sync. `autoIndex` is off in
// production, and a unique index is the only guard two people typing one name at once meet, so the
// seed builds them itself, first.
import { type Model } from 'mongoose';
import { MarketingAnnexModel } from './annexes/annex.model';
import { MarketingBranchAreaModel } from './branch-areas';
import { MarketingClientModel } from './clients';
import { MarketingContractModel } from './contracts/contract.model';
import { MarketingAreaModel, MarketingPaperKindModel, MarketingServiceModel } from './lists';
import { MarketingPriceTableModel } from './price-tables/price-table.model';
import { MarketingCounterModel } from './shared/counter';

export const marketingModels: Model<never>[] = [
  MarketingClientModel,
  MarketingServiceModel,
  MarketingAreaModel,
  MarketingPaperKindModel,
  MarketingBranchAreaModel,
  MarketingContractModel,
  MarketingAnnexModel,
  MarketingPriceTableModel,
  MarketingCounterModel,
] as unknown as Model<never>[];
