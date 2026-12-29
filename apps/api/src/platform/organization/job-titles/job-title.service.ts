import {
  ErrorCodes,
  PlatformEvents,
  type JobPlaceInput,
  type CreateJobTitle,
  type JobTitleDto,
  type JobTitleOptionDto,
  type JobTitlePlaceDto,
  type OrgStructure,
  type OrgUnitOptionDto,
  type Paginated,
  type UpdateJobTitle,
} from '@ecms/contracts';
import { Types, type ClientSession, type QueryFilter } from 'mongoose';
import { type ScopeSelector } from '../../../shared/types';
import { BusinessRuleError } from '../../../shared/errors';
import { unitOfWork } from '../../kernel/unit-of-work';
import { lockJobPlaces } from '../job-places/job-place-lock';
import { jobPlaceRepository } from '../job-places/job-place.repository';
import { askChartGuard } from '../org-chart/org-chart.guard';
import { indexOrgChart, type ChartInput } from '../org-chart/org-chart.groups';
import { loadOrgChart } from '../org-chart/org-chart.load';
import { jobDetails } from '../org-chart/org-chart.reporting';
import {
  labelPlaces,
  planPlaces,
  type PlaceKeyed,
  type PlacePlan,
} from '../org-chart/job-place-plan';
import { diffChanges } from '../../../shared/utils/diff';
import { auditService } from '../../audit';
import { emit } from '../../kernel/event-bus';
import { collectOptions } from '../shared/all-options';
import { resolveShiftLabels } from '../shift-label-seams';
import { orgChartService } from '../org-chart/org-chart.service';
import { jobTitleRepository } from './job-title.repository';
import { type ListJobTitlesQuery } from './job-title.validation';
import { JobTitleModel, type JobTitleDoc } from './job-title.model';

const entityRef = (id: string) => ({ moduleId: 'platform', entityType: 'jobTitle', entityId: id });

/**
 * The audited shape. `places` are the job's places as labels («العمليات › الخزينة»), passed in
 * because they are not on the job document (ADR-038) — a change of places is a change of the job.
 */
const snapshot = (doc: JobTitleDoc, places: readonly string[]) => ({
  code: doc.code,
  name: doc.name,
  jobGrade: doc.jobGrade,
  description: doc.description,
  salaryMin: doc.salaryMin,
  salaryMax: doc.salaryMax,
  requiredQualifications: doc.requiredQualifications,
  requiredExperienceYears: doc.requiredExperienceYears,
  requiresDrivingTest: doc.requiresDrivingTest ?? false,
  fixedSalary: doc.fixedSalary ?? null,
  defaultShiftIds: (doc.defaultShiftIds ?? []).map(String),
  places: [...places],
  status: doc.status,
});

const keyed = (place: JobPlaceInput | PlaceKeyed): PlaceKeyed => ({
  structure: place.structure,
  departmentCatalogId: place.departmentCatalogId,
  sectionCatalogId: place.sectionCatalogId,
});

/** A refused place set, as the specific code the screens map (§5.5). */
const refuse = (reasons: readonly string[]): never => {
  throw new BusinessRuleError(
    `A job place cannot be written: ${[...new Set(reasons)].join('; ')}`,
    ErrorCodes.JOB_PLACE_NOT_ALLOWED,
  );
};

/**
 * A place that other jobs answer to is not removed (P-ORG-4 §4.1): their people's requests would go
 * to HR with nobody told. Their lines change first.
 */
const refuseWhileAnsweredTo = async (
  places: readonly { id: string; structure: OrgStructure }[],
  session: ClientSession,
): Promise<void> => {
  const answering = await jobPlaceRepository.jobsAnsweringTo(
    places.map((place) => place.id),
    session,
  );
  if (answering.size === 0) return;
  // A line may cross from the branches' structure to the head office's: then each job says where it is.
  const concerned = new Set([
    ...places.map((place) => place.structure),
    ...[...answering.values()].flatMap((structures) => [...structures]),
  ]);
  // Named, the stopped ones marked: a stopped job is not on the chart, so nobody could otherwise tell
  // whose line is in the way. Put back to work, its line can be changed there.
  const jobs = await JobTitleModel.find({ _id: { $in: [...answering.keys()] } }, { name: 1, status: 1 })
    .session(session)
    .lean()
    .exec();
  throw new BusinessRuleError(
    `${String(answering.size)} job(s) report to this place; change their reporting lines first`,
    ErrorCodes.JOB_PLACE_HAS_REPORTS,
    jobs.flatMap(({ _id, name, status }) => {
      const named =
        status === 'active' ? name : { ar: `${name.ar} (موقوفة)`, en: `${name.en} (stopped)` };
      const structures = [...(answering.get(String(_id)) ?? [])];
      return concerned.size === 1
        ? jobDetails(named)
        : structures.flatMap((structure) => jobDetails(named, structure));
    }),
  );
};

/** The chart as a plan leaves it: what HR's check judges (`org-chart.guard.ts`). */
const chartAfter = (chart: ChartInput, plan: PlacePlan, jobTitleId: string): ChartInput => {
  const gone = new Set(plan.toRemove.map((place) => place.id));
  const moved = new Map(plan.toMove.map((move) => [move.place.id, move.to.sectionCatalogId]));
  return {
    ...chart,
    places: [
      ...chart.places
        .filter((place) => !gone.has(place.id))
        .map((place) =>
          moved.has(place.id) ? { ...place, sectionCatalogId: moved.get(place.id) ?? null } : place,
        ),
      ...plan.toAdd.map((place, index) => ({
        ...place,
        id: `new:${String(index)}`,
        jobTitleId,
        position: null,
        reporting: null,
      })),
    ],
  };
};

/** A salary band is coherent only when both ends are present and min ≤ max. */
const assertSalaryBand = (min: number | null, max: number | null): void => {
  if (min !== null && max !== null && min > max) {
    throw new BusinessRuleError('salaryMax must be ≥ salaryMin');
  }
};

/**
 * Is the job's fixed salary outside its own advisory band? (P-HR-22 — reported, never enforced.)
 *
 * The band was and stays advisory: the owner's ruling is a WARNING, so this returns a fact and
 * throws nothing. Turning the band into a constraint would be a new business rule, and inventing
 * one here would be the exact failure this codebase keeps refusing.
 */
const outsideBand = (doc: Pick<JobTitleDoc, 'fixedSalary' | 'salaryMin' | 'salaryMax'>): boolean => {
  const amount = doc.fixedSalary?.amount;
  if (amount === undefined) return false;
  return (
    (doc.salaryMin !== null && amount < doc.salaryMin) ||
    (doc.salaryMax !== null && amount > doc.salaryMax)
  );
};

class JobTitleService {
  async create(input: CreateJobTitle, by: string): Promise<JobTitleDoc> {
    // One transaction: the job and its places (P-ORG-3 §5.2). The audit follows the commit, so a
    // rolled-back create leaves no audit row and sends no realtime signal (§5.4).
    const { doc, labels } = await unitOfWork(async (session) => {
      const created = await jobTitleRepository.create(
        {
          code: input.code,
          name: input.name,
          jobGrade: input.jobGrade,
          description: input.description ?? null,
          salaryMin: input.salaryMin ?? null,
          salaryMax: input.salaryMax ?? null,
          requiredQualifications: input.requiredQualifications ?? null,
          requiredExperienceYears: input.requiredExperienceYears ?? null,
          requiresDrivingTest: input.requiresDrivingTest ?? false,
          fixedSalary: input.fixedSalary ?? null,
          defaultShiftIds: (input.defaultShiftIds ?? []).map((id) => new Types.ObjectId(id)),
          status: 'active',
        },
        { by, session },
      );
      if (input.places === undefined || input.places.length === 0) return { doc: created, labels: [] as string[] };
      const chart = await loadOrgChart({ session });
      const plan = planPlaces([], input.places.map(keyed), indexOrgChart(chart), true);
      if ('refused' in plan) return refuse(plan.refused.map((r) => r.reason));
      await jobPlaceRepository.insert(String(created._id), plan.toAdd, by, session);
      return { doc: created, labels: labelPlaces(plan.after, chart) };
    });
    await auditService.record({
      entityRef: entityRef(String(doc._id)),
      action: 'create',
      changes: diffChanges({}, snapshot(doc, labels)),
    });
    await emit(PlatformEvents.OrgUnitChanged, {
      unitType: 'jobTitle',
      unitId: String(doc._id),
      change: 'created',
    });
    return doc;
  }

  async update(id: string, input: UpdateJobTitle, by: string): Promise<JobTitleDoc> {
    const before = await jobTitleRepository.getById(id);
    // Merged-state validation: a partial update touching only one salary bound must still be
    // coherent against the stored value (the schema-level refine only sees the payload).
    assertSalaryBand(
      input.salaryMin !== undefined ? input.salaryMin : before.salaryMin,
      input.salaryMax !== undefined ? input.salaryMax : before.salaryMax,
    );
    const set: Record<string, unknown> = {};
    if (input.name !== undefined) set.name = input.name;
    if (input.status !== undefined) set.status = input.status;
    if (input.jobGrade !== undefined) set.jobGrade = input.jobGrade;
    if (input.description !== undefined) set.description = input.description;
    if (input.salaryMin !== undefined) set.salaryMin = input.salaryMin;
    if (input.salaryMax !== undefined) set.salaryMax = input.salaryMax;
    if (input.requiredQualifications !== undefined)
      set.requiredQualifications = input.requiredQualifications;
    if (input.requiredExperienceYears !== undefined)
      set.requiredExperienceYears = input.requiredExperienceYears;
    if (input.requiresDrivingTest !== undefined) set.requiresDrivingTest = input.requiresDrivingTest;
    if (input.fixedSalary !== undefined) set.fixedSalary = input.fixedSalary;
    if (input.defaultShiftIds !== undefined) {
      set.defaultShiftIds = input.defaultShiftIds.map((sid) => new Types.ObjectId(sid));
    }

    // One transaction (P-ORG-3 §5.2, §5.4): the place writes first, the job's own version-checked
    // update LAST — so a stale `version` throws after the places were written and rolls them back.
    const { after, labelsBefore, labelsAfter } = await unitOfWork(async (session) => {
      const chart = await loadOrgChart({ session });
      const stored = (await jobPlaceRepository.findLiveByJob(id, session)).map((place) => ({
        id: String(place._id),
        structure: place.structure,
        departmentCatalogId: String(place.departmentCatalogId),
        sectionCatalogId: place.sectionCatalogId === null ? null : String(place.sectionCatalogId),
      }));
      const labelsBefore = labelPlaces(stored, chart);
      let labelsAfter = labelsBefore;
      if (input.places !== undefined) {
        const activeAfter = (input.status ?? before.status) === 'active';
        const plan = planPlaces(stored, input.places.map(keyed), indexOrgChart(chart), activeAfter);
        if ('refused' in plan) return refuse(plan.refused.map((r) => r.reason));
        const removed = plan.toRemove.map((place) => place.id);
        // A form sends the places it was given back with every save: nothing to judge then.
        if (removed.length + plan.toMove.length + plan.toAdd.length > 0) {
          await lockJobPlaces(session);
          await refuseWhileAnsweredTo(plan.toRemove, session);
          await askChartGuard({ before: chart, after: chartAfter(chart, plan, id), by });
        }
        await jobPlaceRepository.softDeleteByIds(removed, by, session);
        for (const move of plan.toMove) {
          await jobPlaceRepository.moveToSection(move.place.id, move.to.sectionCatalogId, by, session);
        }
        await jobPlaceRepository.insert(id, plan.toAdd, by, session);
        labelsAfter = labelPlaces(plan.after, chart);
      }
      const updated = await jobTitleRepository.updateById(id, set, { by, version: input.version, session });
      return { after: updated, labelsBefore, labelsAfter };
    });
    await auditService.record({
      entityRef: entityRef(id),
      action: 'update',
      changes: diffChanges(snapshot(before, labelsBefore), snapshot(after, labelsAfter)),
    });
    await emit(PlatformEvents.OrgUnitChanged, {
      unitType: 'jobTitle',
      unitId: id,
      change: 'updated',
    });
    return after;
  }

  async softDelete(id: string, by: string): Promise<void> {
    // The job and its places go together (P-ORG-3 §5.2).
    await unitOfWork(async (session) => {
      const places = await jobPlaceRepository.findLiveByJob(id, session);
      if (places.length > 0) await lockJobPlaces(session);
      await refuseWhileAnsweredTo(
        places.map((place) => ({ id: String(place._id), structure: place.structure })),
        session,
      );
      await jobTitleRepository.softDeleteById(id, { by, session });
      await jobPlaceRepository.softDeleteByJob(id, by, session);
    });
    await auditService.record({ entityRef: entityRef(id), action: 'delete' });
    await emit(PlatformEvents.OrgUnitChanged, {
      unitType: 'jobTitle',
      unitId: id,
      change: 'deleted',
    });
  }

  async getById(id: string): Promise<JobTitleDoc> {
    return jobTitleRepository.getById(id);
  }

  /**
   * Reference options for form dropdowns — the same surface every other org unit exposes.
   *
   * IT WAS MISSING, AND NOTHING SAID SO. Branches, departments and sections all get `/options`
   * from `makeOrgUnitRouter`; job titles have a hand-written router and never gained it. Two
   * shipped screens — the notification rule editor and the announcement composer — call
   * `/platform/job-titles/options` and were reading a 404 as «no job titles exist», which is a
   * factual claim about the company's data made by a routing mistake.
   *
   * ORGANIZATION SCOPE AND NO `jobTitle.view`, deliberately, for the reason the shared factory
   * already records: somebody who may write a notification rule must be able to NAME a job title
   * without being able to read the catalogue. It carries the fields every unit option has (id, code,
   * name, `parentId`, `catalogId`) — and, for the browser, where the job hangs (`placedOptions`) —
   * and nothing else: no salary band, no grade, no shift defaults.
   */
  /**
   * Every ACTIVE job title as a dropdown option, paged to exhaustion — see `all-options.ts` for why
   * the single `pageSize: 500` read this replaces was serving 100 of this deployment's 142.
   *
   * `parentId` is null: job titles are an organization-level catalog with no hierarchy (ADR-015).
   */
  async options(): Promise<OrgUnitOptionDto[]> {
    return collectOptions<JobTitleDoc>(
      (page, pageSize) =>
        jobTitleRepository.list({
          filter: { status: 'active' } as QueryFilter<JobTitleDoc>,
          page,
          pageSize,
          sortBy: 'code',
          sortDir: 'asc',
          sortableFields: ['code'],
          scope: { scope: 'organization', userId: '', branchId: null, departmentId: null, sectionId: null },
        }),
      () => null,
    );
  }

  /**
   * `options()` for the browser: each job with the places the chart shows for it (ADR-038), so a
   * job filter can follow the department and section filters beside it. One chart load for the
   * whole list. A place under a stopped department or section is left out, as the chart leaves it.
   *
   * Its own method so the server's own readers of `options()` — crews, job papers, insurance — keep
   * the plain list and do not pay for a chart load they would throw away.
   *
   * Ungated like the rest of `/options`, though the chart itself asks `department.view` or
   * `jobTitle.view`: so any signed-in user can now rebuild the chart's job-to-department map. A
   * place is only where the job hangs — the department or section, by catalog id — the same kind of
   * fact a section option's `parentId` already gives about its department. No people, no counts,
   * nothing else the chart adds.
   */
  async placedOptions(): Promise<JobTitleOptionDto[]> {
    const options = await this.options();
    const places = await orgChartService.placesOf(options.map((option) => option.id));
    return options.map((option) => {
      // Once each: a filter by department asks whether the job is there, not in which structure.
      const shown = new Map(
        (places.get(option.id) ?? [])
          .filter((place) => place.shown)
          .map((place) => {
            const departmentCatalogId = place.department.departmentCatalogId;
            const sectionCatalogId = place.section?.sectionCatalogId ?? null;
            return [
              `${departmentCatalogId}|${sectionCatalogId ?? ''}`,
              { departmentCatalogId, sectionCatalogId },
            ] as const;
          }),
      );
      return { ...option, places: [...shown.values()] };
    });
  }

  async list(query: ListJobTitlesQuery, scope: ScopeSelector): Promise<Paginated<JobTitleDoc>> {
    const filter: Record<string, unknown> = {};
    if (query.status !== undefined) filter.status = query.status;
    // The flag that makes a seat a DRIVING seat. Asked for by the fleet drivers registry, whose
    // membership IS this flag — so it reads the handful of titles that carry it instead of a page
    // of the whole catalogue and a filter in the browser.
    if (query.requiresDrivingTest !== undefined) {
      filter.requiresDrivingTest = query.requiresDrivingTest;
    }
    if (query.search !== undefined) {
      const pattern = new RegExp(query.search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      filter.$or = [{ code: pattern }, { 'name.ar': pattern }, { 'name.en': pattern }];
    }
    return jobTitleRepository.list({
      filter: filter as QueryFilter<JobTitleDoc>,
      page: query.page,
      pageSize: query.pageSize,
      sortBy: query.sortBy,
      sortDir: query.sortDir,
      sortableFields: ['code', 'status', 'createdAt'],
      scope,
    });
  }

  /**
   * DTOs with their candidate shifts NAMED (D-JOB-6 option C) — one seam call for the whole page.
   *
   * Batched rather than per-row on purpose: a list of forty jobs asks the seam once, and a screen
   * that renders labels must not turn into forty queries because the labels were convenient.
   *
   * The names are resolved by the server from what the server may already read. The caller gains
   * no reach: it could not list shifts before this method existed and still cannot.
   */
  async toDtos(docs: readonly JobTitleDoc[]): Promise<JobTitleDto[]> {
    const ids = [...new Set(docs.flatMap((doc) => (doc.defaultShiftIds ?? []).map(String)))];
    // The job's places (ADR-038), named and judged shown/hidden by the chart's own fold — one load
    // for the page, as the shift names are one seam call. Started first so the two run together.
    const placesLoading = orgChartService.placesOf(docs.map((doc) => String(doc._id)));
    // Marked handled now: if the labels fail first, this must not surface as an unhandled rejection.
    // Awaiting it below still rethrows its own failure.
    placesLoading.catch(() => undefined);
    const labels = await resolveShiftLabels(ids);
    const places = await placesLoading;
    return docs.map((doc) => {
      const dto = this.toDto(doc, places.get(String(doc._id)) ?? []);
      return {
        ...dto,
        defaultShifts: dto.defaultShiftIds.map((id) => ({ id, name: labels.get(id) ?? null })),
      };
    });
  }

  /** One job, named. Delegates so the two paths cannot drift. */
  async toDtoNamed(doc: JobTitleDoc): Promise<JobTitleDto> {
    const [dto] = await this.toDtos([doc]);
    // `toDtos` returns one entry per input; the fallback exists only to satisfy the type.
    return dto ?? this.toDto(doc, []);
  }

  /**
   * The job as a DTO, with its places passed in. They are an argument rather than an empty default
   * because the job form sends `places` back as a whole set: a `[]` that meant "not loaded" would
   * read as "remove them all" (P-ORG-3 §5.2). Only `toDtos` loads them, for a page at once.
   */
  toDto(doc: JobTitleDoc, places: JobTitlePlaceDto[]): JobTitleDto {
    return {
      id: String(doc._id),
      code: doc.code,
      name: doc.name,
      jobGrade: doc.jobGrade,
      description: doc.description,
      salaryMin: doc.salaryMin,
      salaryMax: doc.salaryMax,
      requiredQualifications: doc.requiredQualifications,
      requiredExperienceYears: doc.requiredExperienceYears,
      requiresDrivingTest: doc.requiresDrivingTest ?? false,
      fixedSalary: doc.fixedSalary ?? null,
      fixedSalaryOutsideBand: outsideBand(doc),
      defaultShiftIds: (doc.defaultShiftIds ?? []).map(String),
      // Unnamed here by design: only `toDtos` may fill these, because only it is allowed to be
      // async and only it batches the seam call. A caller reaching this method directly gets ids
      // and honest nulls rather than a silent per-row query.
      defaultShifts: (doc.defaultShiftIds ?? []).map((id) => ({ id: String(id), name: null })),
      places,
      status: doc.status,
      version: doc.__v,
      createdAt: doc.createdAt.toISOString(),
      updatedAt: doc.updatedAt.toISOString(),
    };
  }
}

export const jobTitleService = new JobTitleService();
