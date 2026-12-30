// Job places (P-ORG-3): a job title's places in the company structure. See `job-place.model.ts`.
export {
  JobPlaceModel,
  storedTargets,
  targetsStored,
  type JobPlaceDoc,
  type JobPlaceReportingSub,
} from './job-place.model';
export { JobPlaceFillModel, type JobPlaceFillDoc } from './job-place-fill.model';
export { lockJobPlaces } from './job-place-lock';
export { migrateJobPlaceIndexes } from './job-place-indexes';
export { jobPlaceRepository, placeKey, type PlaceKey } from './job-place.repository';
export { splitJobPlaces, type SplitResult } from './job-place-split';
export { fillJobPlacesFromHolders, type HeldUnit, type FillResult } from './job-place-fill';
