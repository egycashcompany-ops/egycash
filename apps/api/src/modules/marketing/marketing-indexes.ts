// The module's models, as the seed hands them to the shared index sync. `autoIndex` is off in
// production, and a unique index is the only guard two people typing one name at once meet, so the
// seed builds them itself, first.
import { type Model } from 'mongoose';
import { MarketingBranchAreaModel } from './branch-areas';
import { MarketingClientModel } from './clients';
import { MarketingAreaModel, MarketingPaperKindModel, MarketingServiceModel } from './lists';
import { MarketingCounterModel } from './shared/counter';

export const marketingModels: Model<never>[] = [
  MarketingClientModel,
  MarketingServiceModel,
  MarketingAreaModel,
  MarketingPaperKindModel,
  MarketingBranchAreaModel,
  MarketingCounterModel,
] as unknown as Model<never>[];
