// «مسؤولو المواقف» — the groups, written and read (design §4.1, §4.2).
//
// A group is refused when it could never be used: no officer, a title the catalogue does not hold, a
// named officer who is not a serving employee, a name another live group already reads as (folded),
// or neither a criterion nor a named employee (the contract refuses that one before it gets here).
//
// ITS OFFICERS ARE JOB TITLES (P-ORG-4 §4.7, «مسميات وظيفيه مش أشخاص»): whoever holds one, from the day
// they hold it. The people named before there were titles stay until somebody removes them, and a
// save may not name another.
//
// And it is refused when it makes the CALLER an officer: by a title they hold, or by giving a group
// they are an officer of its members' leave as well. Choosing who settles other people's days is a
// power over attendance; letting the same person choose themselves would make this screen's key do
// what `attendance.decide` and `attendance.decideApprove` are kept apart to stop. Another holder of
// the key names them, and the audit says who.
//
// Every save brings the grants in line (`officer-role.ts`), so a removal, a deactivation and a delete
// take the key to the page back as surely as a new title gives it.
import {
  foldOrgUnitName,
  type CreateStatusOfficerGroup,
  type ListStatusOfficerPeopleQuery,
  type LocalizedString,
  type Paginated,
  type PreviewStatusOfficerGroup,
  type StatusOfficerGroupDto,
  type StatusOfficerGroupPreviewDto,
  type StatusOfficerJobHoldingDto,
  type StatusOfficerJobTitleDto,
  type StatusOfficerNamedEmployeeDto,
  type StatusOfficerOfficerDto,
  type StatusOfficerPersonDto,
  type UpdateStatusOfficerGroup,
} from '@ecms/contracts';
import { Types } from 'mongoose';
import { auditService } from '../../../../platform/audit';
import { type AuthContext } from '../../../../shared/types';
import { NotFoundError, StaleDocumentError, ValidationError } from '../../../../shared/errors';
import { diffChanges } from '../../../../shared/utils/diff';
import { addDays, cairoCalendarDate } from '../../shared/business-date';
import { employeeRepository } from '../../employee-management/employees';
import { type EmployeeDoc } from '../../employee-management/employees/employee.model';
import { loadReporting } from '../../reporting-lines';
import { type StatusOfficerGroupDoc } from './group.model';
import { statusOfficerGroupRepository } from './group.repository';
import {
  countMembers,
  loadUnitCatalog,
  membersOf,
  membersOfAll,
  type UnitCatalog,
} from './members';
import { syncOfficerGrants } from './officer-role';
import { namingTitles, officerTitles } from './officer-titles';
import { jobTitleOf, jobTitlesOf, statusOfficerPeopleService } from './people';
import { listingFromOf, unsettledDays } from './unsettled';

const entityRef = (id: string) => ({
  moduleId: 'hr',
  entityType: 'attendanceStatusOfficerGroup',
  entityId: id,
});

/** How many members the editor's preview names. */
const PREVIEW_SAMPLE = 20;

/** What the list counts for an active group (§4.8); null on every other answer. */
interface GroupCounts {
  unsettledDayCount: number;
  noWorkingHoursCount: number;
}

const oids = (ids: readonly string[]): Types.ObjectId[] => ids.map((id) => new Types.ObjectId(id));
// Tolerant of a missing list: a group a boot did not finish moving (`officer-migration.ts`) has no
// `officerEmployeeIds` yet, and lean reads apply no default. It lists with no officer until the
// next boot moves it, rather than failing the whole list.
const strs = (ids: readonly Types.ObjectId[] | undefined): string[] =>
  (ids ?? []).map((id) => String(id));

/** What audit remembers about a group — every part that changes who settles whose day. */
const snapshot = (doc: StatusOfficerGroupDoc): Record<string, unknown> => ({
  name: doc.name,
  officerJobTitleIds: strs(doc.officerJobTitleIds).sort(),
  officerEmployeeIds: strs(doc.officerEmployeeIds).sort(),
  coversLeave: doc.coversLeave === true,
  branchIds: strs(doc.filter.branchIds).sort(),
  departmentIds: strs(doc.filter.departmentIds).sort(),
  sectionIds: strs(doc.filter.sectionIds).sort(),
  jobTitleIds: strs(doc.filter.jobTitleIds).sort(),
  managerIds: strs(doc.filter.managerIds).sort(),
  includeEmployeeIds: strs(doc.includeEmployeeIds).sort(),
  excludeEmployeeIds: strs(doc.excludeEmployeeIds).sort(),
  isActive: doc.isActive,
});

const namedEmployee = (
  row: EmployeeDoc,
  jobTitles: ReadonlyMap<string, LocalizedString>,
): StatusOfficerNamedEmployeeDto => ({
  id: String(row._id),
  code: row.code,
  name: {
    ar: row.personal.fullNameAr,
    en: row.personal.fullNameEn?.trim() ? row.personal.fullNameEn : row.personal.fullNameAr,
  },
  jobTitle: jobTitleOf(row, jobTitles),
});

/** Employee rows as a group names them, with their job titles read in one query. */
const namedEmployees = async (
  rows: readonly EmployeeDoc[],
): Promise<StatusOfficerNamedEmployeeDto[]> => {
  const jobTitles = await jobTitlesOf(rows);
  return rows.map((row) => namedEmployee(row, jobTitles));
};

/**
 * The officers a save leaves the group with. An edit that says nothing of the titles or of leave — a
 * page opened before they existed — keeps what is stored.
 */
const officersAfter = (
  input: CreateStatusOfficerGroup | UpdateStatusOfficerGroup,
  existing: StatusOfficerGroupDoc | undefined,
): { titles: string[]; people: string[]; coversLeave: boolean } => ({
  titles: input.officerJobTitleIds ?? strs(existing?.officerJobTitleIds),
  people: input.officerEmployeeIds,
  coversLeave: input.coversLeave ?? existing?.coversLeave === true,
});

/** The stored shape of a write, from the validated input. */
const storedFields = (
  input: CreateStatusOfficerGroup | UpdateStatusOfficerGroup,
  { titles, people, coversLeave }: ReturnType<typeof officersAfter>,
) => ({
  name: input.name,
  nameKey: foldOrgUnitName(input.name),
  officerJobTitleIds: oids(titles),
  officerEmployeeIds: oids(people),
  coversLeave,
  filter: {
    branchIds: oids(input.filter.branchIds),
    departmentIds: oids(input.filter.departmentIds),
    sectionIds: oids(input.filter.sectionIds),
    jobTitleIds: oids(input.filter.jobTitleIds),
    managerIds: oids(input.filter.managerIds),
  },
  includeEmployeeIds: oids(input.includeEmployeeIds),
  excludeEmployeeIds: oids(input.excludeEmployeeIds),
  isActive: input.isActive,
});

class StatusOfficerGroupService {
  /**
   * Every live group, each with its people named and its member count — and, for an active group,
   * how many days its members have left unsettled and how many of them have no working hours, so
   * HR sees which groups, and so which officers, are behind (§4.8).
   */
  async list(ctx: AuthContext): Promise<StatusOfficerGroupDto[]> {
    const groups = await statusOfficerGroupRepository.listLive();
    const counts = await this.unsettledCounts(groups.filter((group) => group.isActive));
    return this.toDtos(groups, ctx, counts);
  }

  async get(ctx: AuthContext, id: string): Promise<StatusOfficerGroupDto> {
    const group = await statusOfficerGroupRepository.findById(id);
    if (group === null) throw new NotFoundError('status-officer group not found');
    const [dto] = await this.toDtos([group], ctx);
    return dto as StatusOfficerGroupDto;
  }

  /** Who a draft would select, without saving it — the same function the officer reads use. */
  async preview(input: PreviewStatusOfficerGroup): Promise<StatusOfficerGroupPreviewDto> {
    const units = await loadUnitCatalog();
    const [memberCount, sample] = await Promise.all([
      countMembers(input, units),
      membersOf(input, units, PREVIEW_SAMPLE),
    ]);
    return { memberCount, sample: await namedEmployees(sample) };
  }

  /**
   * The jobs employed people hold, and where — what the editor needs to offer a branch only the jobs
   * it has: «كل حاجه تكون موجوده للفرع المختار بس». Company-wide, as the screen is.
   */
  async jobHoldings(): Promise<StatusOfficerJobHoldingDto[]> {
    const id = (value: unknown): string | null => (value == null ? null : String(value));
    const rows = await employeeRepository.jobHoldings();
    return rows.map((row) => ({
      branchId: String(row.branchId),
      departmentId: id(row.departmentId),
      sectionId: id(row.sectionId),
      jobTitleId: String(row.jobTitleId),
    }));
  }

  /**
   * The include and exclude pickers: one page of employed staff matching the text typed, company-wide
   * and by code. The screen's own search, under the screen's own key — the employee register's would
   * ask for `employee.view` at the holder's own scope, which a holder of this key need not have, and
   * a branch-scoped one would find only their branch's people for a group that reaches every branch.
   */
  async searchEmployees(
    query: ListStatusOfficerPeopleQuery,
  ): Promise<Paginated<StatusOfficerNamedEmployeeDto>> {
    const page = await employeeRepository.searchDirectory({
      ...(query.search === undefined || query.search === '' ? {} : { search: query.search }),
      status: 'employed',
      sortBy: 'code',
      page: query.page,
      pageSize: query.pageSize,
    });
    return { items: await namedEmployees(page.items), meta: page.meta };
  }

  /** The officers picker: every job title offered today, with who holds it. */
  async officerTitles(): Promise<StatusOfficerJobTitleDto[]> {
    return officerTitles((await loadReporting()).company);
  }

  async create(ctx: AuthContext, input: CreateStatusOfficerGroup): Promise<StatusOfficerGroupDto> {
    const officers = officersAfter(input, undefined);
    await this.refuseUnusable(ctx, input, officers);
    const doc = await statusOfficerGroupRepository.create({
      ...storedFields(input, officers),
      createdBy: new Types.ObjectId(ctx.userId),
      updatedBy: new Types.ObjectId(ctx.userId),
    });
    await auditService.record({
      entityRef: entityRef(String(doc._id)),
      action: 'create',
      changes: diffChanges({}, snapshot(doc)),
    });
    await syncOfficerGrants();
    return this.get(ctx, String(doc._id));
  }

  async update(
    ctx: AuthContext,
    id: string,
    input: UpdateStatusOfficerGroup,
  ): Promise<StatusOfficerGroupDto> {
    const existing = await statusOfficerGroupRepository.findById(id);
    if (existing === null) throw new NotFoundError('status-officer group not found');
    const officers = officersAfter(input, existing);
    await this.refuseUnusable(ctx, input, officers, existing);
    const updated = await statusOfficerGroupRepository.updateAtVersion(id, input.version, {
      $set: { ...storedFields(input, officers), updatedBy: new Types.ObjectId(ctx.userId) },
    });
    if (updated === null) throw new StaleDocumentError();
    await auditService.record({
      entityRef: entityRef(id),
      action: 'update',
      changes: diffChanges(snapshot(existing), snapshot(updated)),
    });
    await syncOfficerGrants();
    return this.get(ctx, id);
  }

  async remove(ctx: AuthContext, id: string): Promise<void> {
    const removed = await statusOfficerGroupRepository.softDelete(id, ctx.userId);
    if (removed === null) throw new NotFoundError('status-officer group not found');
    await auditService.record({ entityRef: entityRef(id), action: 'delete' });
    await syncOfficerGrants();
  }

  /**
   * The reasons a group could never be used, refused before anything is written.
   *
   * Self-appointment is judged against what is stored: the caller may not ADD a title they hold, nor
   * give a group they are an officer of its members' leave, but a group another holder already named
   * them on stays theirs to rename, re-filter or deactivate. A caller whose login is nobody's
   * employee holds no title. Two holders of this screen can still name each other; the rule is a
   * deterrent the audit trail backs, not a separation of duty.
   */
  private async refuseUnusable(
    ctx: AuthContext,
    input: CreateStatusOfficerGroup | UpdateStatusOfficerGroup,
    { titles, people, coversLeave }: ReturnType<typeof officersAfter>,
    existing?: StatusOfficerGroupDoc,
  ): Promise<void> {
    const problems: { field: string; code: string; message: string }[] = [];
    const { company } = await loadReporting();
    const wereNamed = new Set(strs(existing?.officerEmployeeIds));
    const hadTitles = new Set(strs(existing?.officerJobTitleIds));

    if (titles.length === 0 && people.length === 0) {
      problems.push({
        field: 'officerJobTitleIds',
        code: 'STATUS_OFFICER_REQUIRED',
        message: 'a group needs at least one job title, or one of the people already named',
      });
    }
    if (people.some((id) => !wereNamed.has(id))) {
      problems.push({
        field: 'officerEmployeeIds',
        code: 'STATUS_OFFICER_PERSON_NOT_ALLOWED',
        message:
          'officers are named by job title: people already named may stay, and none is added',
      });
    }
    const known = new Set(company.chart.jobs.map((job) => job.id));
    if (titles.some((id) => !known.has(id))) {
      problems.push({
        field: 'officerJobTitleIds',
        code: 'STATUS_OFFICER_JOB_TITLE_NOT_FOUND',
        message: 'this job title is no longer in the list',
      });
    }
    const self = company.employeeOfLogin(ctx.userId);
    const held = self === null ? null : company.employees.get(self)?.employment.jobTitleId;
    const own = held == null ? null : String(held);
    if (own !== null && titles.includes(own) && !hadTitles.has(own)) {
      problems.push({
        field: 'officerJobTitleIds',
        code: 'STATUS_OFFICER_SELF_APPOINTMENT',
        message: 'you cannot name the job you hold: another holder of this screen must',
      });
    }
    const isOfficer =
      (self !== null && people.includes(self)) || (own !== null && titles.includes(own));
    if (isOfficer && coversLeave && existing !== undefined && existing.coversLeave !== true) {
      problems.push({
        field: 'coversLeave',
        code: 'STATUS_OFFICER_SELF_APPOINTMENT',
        message: 'you cannot give yourself these employees’ leave: another holder must',
      });
    }
    const exceptId = existing === undefined ? undefined : String(existing._id);
    if (await statusOfficerGroupRepository.nameTaken(foldOrgUnitName(input.name), exceptId)) {
      problems.push({
        field: 'name',
        code: 'STATUS_OFFICER_GROUP_NAME_TAKEN',
        message: 'another group already has this name',
      });
    }
    const officers = await statusOfficerPeopleService.officersByIds(people);
    const notServing = people.filter((id) => officers.get(id)?.isServing !== true);
    if (notServing.length > 0) {
      problems.push({
        field: 'officerEmployeeIds',
        code: 'STATUS_OFFICER_NOT_SERVING_EMPLOYEE',
        message: `an officer must be an employee at work, on probation or on leave: ${notServing.join(', ')}`,
      });
    }
    if (problems.length > 0) throw new ValidationError(problems, 'This group cannot be saved');
  }

  /**
   * The unsettled and no-working-hours counts of the active groups, by group id: ONE range scan
   * over the union of their members, split by group — never one per group. A member in two groups
   * counts in both, and an officer's own days count too: HR's number is the group's (§4.3). The
   * range ends yesterday, because today's shifts may not have ended.
   */
  private async unsettledCounts(
    active: readonly StatusOfficerGroupDoc[],
  ): Promise<Map<string, GroupCounts>> {
    const counts = new Map<string, GroupCounts>(
      active.map((group) => [String(group._id), { unsettledDayCount: 0, noWorkingHoursCount: 0 }]),
    );
    if (active.length === 0) return counts;
    const { members, groupIdsByEmployee } = await membersOfAll(active, await loadUnitCatalog());
    const now = new Date();
    const today = cairoCalendarDate(now);
    const { days, noWorkingHours } = await unsettledDays(
      members,
      { from: listingFromOf(today), to: addDays(today, -1) },
      { now, noWorkingHoursOn: today },
    );
    const add = (employeeId: string, field: keyof GroupCounts): void => {
      for (const groupId of groupIdsByEmployee.get(employeeId) ?? []) {
        const count = counts.get(groupId);
        if (count !== undefined) count[field] += 1;
      }
    };
    for (const day of days) add(String(day.employee._id), 'unsettledDayCount');
    for (const employeeId of noWorkingHours) add(employeeId, 'noWorkingHoursCount');
    return counts;
  }

  /**
   * The DTOs for a page of groups: names resolved in one read each, members counted per group,
   * and the list's counts where it computed them.
   */
  private async toDtos(
    groups: readonly StatusOfficerGroupDoc[],
    ctx: AuthContext,
    counts: ReadonlyMap<string, GroupCounts> = new Map(),
  ): Promise<StatusOfficerGroupDto[]> {
    if (groups.length === 0) return [];
    const managerIds = groups.flatMap((g) => strs(g.filter.managerIds));
    const officerIds = groups.flatMap((g) => strs(g.officerEmployeeIds));
    const employeeIds = groups.flatMap((g) => [
      ...strs(g.includeEmployeeIds),
      ...strs(g.excludeEmployeeIds),
    ]);
    const { company, routes } = await loadReporting();
    const titleOf = namingTitles(company);
    const [people, officers, employees, units] = await Promise.all([
      statusOfficerPeopleService.byIds(managerIds, ctx.userId),
      statusOfficerPeopleService.officersByIds(officerIds),
      employeeRepository.findByIdsSystem([...new Set(employeeIds)]).then(namedEmployees),
      loadUnitCatalog(routes),
    ]);
    const employeeById = new Map(employees.map((row) => [row.id, row]));
    const personOf = (id: string): StatusOfficerPersonDto =>
      people.get(id.toLowerCase()) ?? {
        // A login deleted since: still listed, by id, so HR can see and remove it.
        userId: id,
        name: { ar: id, en: id },
        username: null,
        jobTitle: null,
        isActive: false,
      };
    const officerOf = (id: string): StatusOfficerOfficerDto =>
      officers.get(id.toLowerCase()) ?? {
        // An employee record removed since: still listed, by id, so HR can see and remove it.
        employeeId: id,
        code: '',
        name: { ar: id, en: id },
        jobTitle: null,
        hasActiveAccount: false,
        isServing: false,
      };
    const titleNamed = (id: string): StatusOfficerJobTitleDto =>
      titleOf(id) ?? {
        // A title removed since: still listed, by id, so HR can see and remove it.
        jobTitleId: id,
        name: { ar: id, en: id },
        isActive: false,
        holderCount: 0,
        ableCount: 0,
        holders: [],
      };
    const named = (ids: readonly Types.ObjectId[]): StatusOfficerNamedEmployeeDto[] =>
      strs(ids)
        .map((id) => employeeById.get(id))
        .filter((row): row is StatusOfficerNamedEmployeeDto => row !== undefined);

    const out: StatusOfficerGroupDto[] = [];
    for (const group of groups) {
      out.push({
        id: String(group._id),
        name: group.name,
        officerJobTitles: strs(group.officerJobTitleIds).map(titleNamed),
        coversLeave: group.coversLeave === true,
        officerEmployeeIds: strs(group.officerEmployeeIds),
        officers: strs(group.officerEmployeeIds).map(officerOf),
        filter: {
          branchIds: strs(group.filter.branchIds),
          departmentIds: strs(group.filter.departmentIds),
          sectionIds: strs(group.filter.sectionIds),
          jobTitleIds: strs(group.filter.jobTitleIds),
          managerIds: strs(group.filter.managerIds),
        },
        includeEmployeeIds: strs(group.includeEmployeeIds),
        excludeEmployeeIds: strs(group.excludeEmployeeIds),
        includeEmployees: named(group.includeEmployeeIds),
        excludeEmployees: named(group.excludeEmployeeIds),
        managers: strs(group.filter.managerIds).map(personOf),
        isActive: group.isActive,
        memberCount: await this.memberCount(group, units),
        // Null unless the list counted them, for an active group (§4.8): a single read or a save
        // does not pay for a range scan.
        unsettledDayCount: counts.get(String(group._id))?.unsettledDayCount ?? null,
        noWorkingHoursCount: counts.get(String(group._id))?.noWorkingHoursCount ?? null,
        version: group.__v,
        createdAt: group.createdAt.toISOString(),
        updatedAt: group.updatedAt.toISOString(),
      });
    }
    return out;
  }

  /**
   * Who the group selects by its rule, whether or not it is switched on: the card says «موقوفة»
   * beside an inactive group, and HR switching one back on wants to know who it will cover.
   */
  private async memberCount(group: StatusOfficerGroupDoc, units: UnitCatalog): Promise<number> {
    return countMembers(group, units);
  }
}

export const statusOfficerGroupService = new StatusOfficerGroupService();
