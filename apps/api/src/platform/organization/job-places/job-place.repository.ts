// The job places' reads and writes, every one able to take a transaction's session (P-ORG-3 §5.4).
//
// Here and not in `job-title.service.ts`: that service is pinned never to write in bulk
// (`job-defaults-guards.spec.ts` forbids `updateMany` there, because a JOB's defaults must never be
// re-applied to people in bulk). Places are not people, and removing a job's places is a bulk soft
// delete by nature — so it lives with the places.
import { type ClientSession, Types } from 'mongoose';
import { type OrgStructure } from '@ecms/contracts';
import { JobPlaceModel, type JobPlaceDoc } from './job-place.model';

const oid = (id: string): Types.ObjectId => new Types.ObjectId(id);

export interface PlaceKey {
  structure: OrgStructure;
  departmentCatalogId: string;
  sectionCatalogId: string | null;
}

/** The identity of a place within one job: what the unique index keys on. */
export const placeKey = (place: PlaceKey): string =>
  `${place.structure}|${place.departmentCatalogId.toLowerCase()}|${place.sectionCatalogId?.toLowerCase() ?? ''}`;

export const jobPlaceRepository = {
  async findLiveByJob(jobTitleId: string, session?: ClientSession): Promise<JobPlaceDoc[]> {
    const places = await JobPlaceModel.find({ jobTitleId: oid(jobTitleId), isDeleted: false })
      .session(session ?? null)
      .lean<(Omit<JobPlaceDoc, 'structure'> & { structure?: OrgStructure })[]>()
      .exec();
    // A row written by the release before this one, while the two overlap, does not say.
    return places.map((place) => ({ ...place, structure: place.structure ?? 'branches' }));
  },

  async insert(
    jobTitleId: string,
    places: readonly PlaceKey[],
    by: string | null,
    session?: ClientSession,
  ): Promise<void> {
    if (places.length === 0) return;
    const actor = by === null ? null : oid(by);
    await JobPlaceModel.create(
      places.map((place) => ({
        jobTitleId: oid(jobTitleId),
        structure: place.structure,
        departmentCatalogId: oid(place.departmentCatalogId),
        sectionCatalogId: place.sectionCatalogId === null ? null : oid(place.sectionCatalogId),
        createdBy: actor,
        updatedBy: actor,
      })),
      { session: session ?? null, ordered: true },
    );
  },

  async softDeleteByIds(ids: readonly string[], by: string | null, session?: ClientSession): Promise<void> {
    if (ids.length === 0) return;
    const actor = by === null ? null : oid(by);
    await JobPlaceModel.updateMany(
      { _id: { $in: ids.map(oid) }, isDeleted: false },
      { $set: { isDeleted: true, deletedAt: new Date(), deletedBy: actor, updatedBy: actor } },
      session === undefined ? {} : { session },
    ).exec();
  },

  async softDeleteByJob(jobTitleId: string, by: string | null, session?: ClientSession): Promise<void> {
    const actor = by === null ? null : oid(by);
    await JobPlaceModel.updateMany(
      { jobTitleId: oid(jobTitleId), isDeleted: false },
      { $set: { isDeleted: true, deletedAt: new Date(), deletedBy: actor, updatedBy: actor } },
      session === undefined ? {} : { session },
    ).exec();
  },

  /**
   * «نقل» inside one department: the same row under another section (P-ORG-4 §4.1). It keeps its id,
   * so its line and every line that names it stay; its order in the new column starts again.
   */
  async moveToSection(
    id: string,
    sectionCatalogId: string | null,
    by: string | null,
    session?: ClientSession,
  ): Promise<void> {
    await JobPlaceModel.updateOne(
      { _id: oid(id), isDeleted: false },
      {
        $set: {
          sectionCatalogId: sectionCatalogId === null ? null : oid(sectionCatalogId),
          position: null,
          updatedBy: by === null ? null : oid(by),
        },
      },
      session === undefined ? {} : { session },
    ).exec();
  },

  /**
   * The jobs whose places answer to any of these — for everybody or in one branch — with the
   * structures those places are in. Lines between the places named here do not count: they go together.
   */
  async jobsAnsweringTo(
    ids: readonly string[],
    session?: ClientSession,
  ): Promise<Map<string, Set<OrgStructure>>> {
    const jobs = new Map<string, Set<OrgStructure>>();
    if (ids.length === 0) return jobs;
    const targets = ids.map(oid);
    const places = await JobPlaceModel.find({
      _id: { $nin: targets },
      isDeleted: false,
      $or: [
        { 'reporting.toPlaceId': { $in: targets } },
        { 'reporting.alsoToPlaceIds': { $in: targets } },
        { 'reporting.exceptions.toPlaceId': { $in: targets } },
        { 'reporting.exceptions.alsoToPlaceIds': { $in: targets } },
      ],
    })
      .select({ jobTitleId: 1, structure: 1 })
      .session(session ?? null)
      .lean()
      .exec();
    for (const place of places) {
      const id = String(place.jobTitleId);
      const structure = (place.structure as OrgStructure | undefined) ?? 'branches';
      jobs.set(id, (jobs.get(id) ?? new Set<OrgStructure>()).add(structure));
    }
    return jobs;
  },

  /** Does any live place cite this department or section entry? The catalogs' delete guard. */
  async citesEntry(entryId: string): Promise<boolean> {
    const id = oid(entryId);
    const found = await JobPlaceModel.exists({
      isDeleted: false,
      $or: [{ departmentCatalogId: id }, { sectionCatalogId: id }],
    }).exec();
    return found !== null;
  },

  /** Does this department entry hold any place, live or deleted? The fill's "edited by hand" test. */
  async anyForDepartmentEntry(entryId: string, session?: ClientSession): Promise<boolean> {
    const found = await JobPlaceModel.exists({ departmentCatalogId: oid(entryId) })
      .session(session ?? null)
      .exec();
    return found !== null;
  },
};
