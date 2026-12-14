// «مسؤولو المواقف» — the groups, written and read (design §4.1, §4.2).
//
// A group is refused when it could never be used: no officer, an officer who is not an active
// employee login, a name another live group already reads as (folded), or neither a criterion nor
// a named employee (the contract refuses that one before it gets here).
//
// And it is refused when it names the CALLER as an officer. Choosing who settles other people's
// days is a power over attendance; letting the same person choose themselves would make this
// screen's key do what `attendance.decide` and `attendance.decideApprove` are kept apart to stop.
// Another holder of the key names them, and the audit says who.
//
// Every save brings the officers' grants in line with the groups (`officer-role.ts`): the people
// named before the save and after it, so a removal, a deactivation and a delete take the grant
// back as surely as a new name gives it.
import {
  foldOrgUnitName,
  type CreateStatusOfficerGroup,
  type ListStatusOfficerPeopleQuery,
  type Paginated,
  type PreviewStatusOfficerGroup,
  type StatusOfficerGroupDto,
  type StatusOfficerGroupPreviewDto,
  type StatusOfficerNamedEmployeeDto,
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
import { statusOfficerPeopleService } from './people';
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
const strs = (ids: readonly Types.ObjectId[]): string[] => ids.map((id) => String(id));

/** What audit remembers about a group — every part that changes who settles whose day. */
const snapshot = (doc: StatusOfficerGroupDoc): Record<string, unknown> => ({
  name: doc.name,
  officerUserIds: strs(doc.officerUserIds).sort(),
  branchIds: strs(doc.filter.branchIds).sort(),
  departmentIds: strs(doc.filter.departmentIds).sort(),
  sectionIds: strs(doc.filter.sectionIds).sort(),
  jobTitleIds: strs(doc.filter.jobTitleIds).sort(),
  managerIds: strs(doc.filter.managerIds).sort(),
  includeEmployeeIds: strs(doc.includeEmployeeIds).sort(),
  excludeEmployeeIds: strs(doc.excludeEmployeeIds).sort(),
  isActive: doc.isActive,
});

const namedEmployee = (row: EmployeeDoc): StatusOfficerNamedEmployeeDto => ({
  id: String(row._id),
  code: row.code,
  name: {
    ar: row.personal.fullNameAr,
    en: row.personal.fullNameEn?.trim() ? row.personal.fullNameEn : row.personal.fullNameAr,
  },
});

/** The stored shape of a write, from the validated input. */
const storedFields = (input: CreateStatusOfficerGroup | UpdateStatusOfficerGroup) => ({
  name: input.name,
  nameKey: foldOrgUnitName(input.name),
  officerUserIds: oids(input.officerUserIds),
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
    return { memberCount, sample: sample.map(namedEmployee) };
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
    return { items: page.items.map(namedEmployee), meta: page.meta };
  }

  async create(ctx: AuthContext, input: CreateStatusOfficerGroup): Promise<StatusOfficerGroupDto> {
    await this.refuseUnusable(ctx, input);
    const doc = await statusOfficerGroupRepository.create({
      ...storedFields(input),
      createdBy: new Types.ObjectId(ctx.userId),
      updatedBy: new Types.ObjectId(ctx.userId),
    });
    await auditService.record({
      entityRef: entityRef(String(doc._id)),
      action: 'create',
      changes: diffChanges({}, snapshot(doc)),
    });
    await syncOfficerGrants(strs(doc.officerUserIds));
    return this.get(ctx, String(doc._id));
  }

  async update(
    ctx: AuthContext,
    id: string,
    input: UpdateStatusOfficerGroup,
  ): Promise<StatusOfficerGroupDto> {
    const existing = await statusOfficerGroupRepository.findById(id);
    if (existing === null) throw new NotFoundError('status-officer group not found');
    await this.refuseUnusable(ctx, input, existing);
    const updated = await statusOfficerGroupRepository.updateAtVersion(id, input.version, {
      $set: { ...storedFields(input), updatedBy: new Types.ObjectId(ctx.userId) },
    });
    if (updated === null) throw new StaleDocumentError();
    await auditService.record({
      entityRef: entityRef(id),
      action: 'update',
      changes: diffChanges(snapshot(existing), snapshot(updated)),
    });
    // Before AND after: an officer taken off, or a group switched off, loses the grant here.
    await syncOfficerGrants([...strs(existing.officerUserIds), ...strs(updated.officerUserIds)]);
    return this.get(ctx, id);
  }

  async remove(ctx: AuthContext, id: string): Promise<void> {
    const removed = await statusOfficerGroupRepository.softDelete(id, ctx.userId);
    if (removed === null) throw new NotFoundError('status-officer group not found');
    await auditService.record({ entityRef: entityRef(id), action: 'delete' });
    await syncOfficerGrants(strs(removed.officerUserIds));
  }

  /**
   * The reasons a group could never be used, refused before anything is written.
   *
   * Self-appointment is judged against what is stored: the caller may not ADD themselves, but a
   * group another holder already named them on stays theirs to rename, re-filter or deactivate.
   * Two holders of this screen can still name each other; the rule is a deterrent the audit trail
   * backs, not a separation of duty.
   */
  private async refuseUnusable(
    ctx: AuthContext,
    input: CreateStatusOfficerGroup | UpdateStatusOfficerGroup,
    existing?: StatusOfficerGroupDoc,
  ): Promise<void> {
    const problems: { field: string; code: string; message: string }[] = [];
    const self = ctx.userId.toLowerCase();
    const alreadyNamed = strs(existing?.officerUserIds ?? []).some((id) => id === self);
    if (!alreadyNamed && input.officerUserIds.some((id) => id.toLowerCase() === self)) {
      problems.push({
        field: 'officerUserIds',
        code: 'STATUS_OFFICER_SELF_APPOINTMENT',
        message: 'you cannot name yourself an officer: another holder of this screen must',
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
    const active = await statusOfficerPeopleService.byIds(input.officerUserIds, ctx.userId, {
      activeEmployeesOnly: true,
    });
    const inactive = input.officerUserIds.filter((id) => !active.has(id.toLowerCase()));
    if (inactive.length > 0) {
      problems.push({
        field: 'officerUserIds',
        code: 'STATUS_OFFICER_NOT_ACTIVE_EMPLOYEE_LOGIN',
        message: `an officer must be an active employee login: ${inactive.join(', ')}`,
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
    const userIds = groups.flatMap((g) => [
      ...strs(g.officerUserIds),
      ...strs(g.filter.managerIds),
    ]);
    const employeeIds = groups.flatMap((g) => [
      ...strs(g.includeEmployeeIds),
      ...strs(g.excludeEmployeeIds),
    ]);
    const [people, employees, units] = await Promise.all([
      statusOfficerPeopleService.byIds(userIds, ctx.userId),
      employeeRepository.findByIdsSystem([...new Set(employeeIds)]),
      loadUnitCatalog(),
    ]);
    const employeeById = new Map(employees.map((row) => [String(row._id), namedEmployee(row)]));
    const personOf = (id: string): StatusOfficerPersonDto =>
      people.get(id.toLowerCase()) ?? {
        // A login deleted since: still listed, by id, so HR can see and remove it.
        userId: id,
        name: { ar: id, en: id },
        username: null,
        isActive: false,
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
        officerUserIds: strs(group.officerUserIds),
        officers: strs(group.officerUserIds).map(personOf),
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
