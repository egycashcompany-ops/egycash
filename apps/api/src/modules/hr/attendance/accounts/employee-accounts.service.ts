// «الحسابات والبصمة» (owner, 2026-12-24): the employees' logins, which of them were activated, and
// who punched on the day shown. It reads and never writes.
//
// The people are the ones employed now, within the reader's reach, WITH A LOGIN OR WITHOUT ONE:
// it listed only those who had one until the owner asked for the rest (2026-12-28). A punch is given
// to the day the daily sheet gives it to (`loadDayInputs`), so the two pages cannot disagree about a
// night shift's check-out.
import {
  cairoYmd,
  isYmd,
  OWN_PUNCH_SOURCES,
  type EmployeeAccountRowDto,
  type EmployeeAccountsDto,
  type ListEmployeeAccountsQuery,
} from '@ecms/contracts';
import { ValidationError } from '../../../../shared/errors';
import { type ScopeSelector } from '../../../../shared/types';
import { userService } from '../../../../platform/users';
import {
  employeeAccountOf,
  employeeRepository,
  resolvePlacements,
  type EmployeeDoc,
} from '../../employee-management/employees';
import { scanWindowFor } from '../day-records';
import { loadDayInputs } from '../day-records/day-inputs';
import { punchRepository, type ReplacedPunch } from '../punches';
import {
  accountTotals,
  ownPunches,
  pageOfAccounts,
  type AccountLine,
} from './employee-accounts.logic';

/** The daily sheet's own guard against a read nobody meant, not a limit anybody meets. */
const EMPLOYEES_CAP = 10_000;

const isoOrNull = (at: Date | null | undefined): string | null => at?.toISOString() ?? null;

class EmployeeAccountsService {
  async list(
    query: ListEmployeeAccountsQuery,
    scope: ScopeSelector,
    now: Date = new Date(),
  ): Promise<EmployeeAccountsDto> {
    const todayYmd = cairoYmd(now);
    const day = query.day ?? todayYmd;
    // The schema checks the SHAPE; `2026-02-30` has it and is still not a day.
    if (!isYmd(day)) {
      throw new ValidationError([
        { field: 'query.day', code: 'INVALID_DATE', message: 'day must be a real calendar date' },
      ]);
    }

    const lines = await this.linesOn(query, scope, new Date(`${day}T00:00:00.000Z`), now);
    const page = pageOfAccounts(lines, query);
    // Only the page is named: one read per catalogue, for at most a hundred people.
    const placements = await resolvePlacements(page.lines.map((line) => line.employee));

    return {
      day,
      today: day === todayYmd,
      totals: accountTotals(lines),
      rows: page.lines.map((line): EmployeeAccountRowDto => {
        const { employee, account, state, accountStatus, punches } = line;
        const { branch, department, jobTitle } = placements.for(employee);
        const photoFileId = employee.personal.photoFileId ?? null;
        return {
          employeeId: String(employee._id),
          code: employee.code,
          name: { ar: employee.personal.fullNameAr, en: employee.personal.fullNameEn ?? null },
          photoFileId: photoFileId === null ? null : String(photoFileId),
          branch: branch?.name ?? null,
          department: department?.name ?? null,
          jobTitle: jobTitle?.name ?? null,
          state,
          accountStatus,
          username: account?.username ?? null,
          phone: account?.phone ?? null,
          createdAt: isoOrNull(account?.createdAt),
          // A login HR reset keeps the date it was first activated; it is waiting again all the same.
          activatedAt: account?.activated === true ? isoOrNull(account.activatedAt) : null,
          lastLoginAt: isoOrNull(account?.lastLoginAt),
          punches,
        };
      }),
      meta: page.meta,
    };
  }

  /** Everybody the branch, the search and the reader's reach leave, in employee-code order. */
  private async linesOn(
    query: Pick<ListEmployeeAccountsQuery, 'branchId' | 'search'>,
    scope: ScopeSelector,
    workDate: Date,
    now: Date,
  ): Promise<AccountLine<EmployeeDoc>[]> {
    const employees = await employeeRepository.listAllForSheet(
      {
        employed: true,
        ...(query.branchId === undefined ? {} : { branchId: query.branchId }),
        ...(query.search === undefined ? {} : { search: query.search }),
      },
      EMPLOYEES_CAP,
      scope,
    );
    if (employees.length === 0) return [];
    const [accounts, inputs, replaced] = await Promise.all([
      userService.accountFactsAmong(
        employees.flatMap((employee) =>
          employee.userId === null ? [] : [String(employee.userId)],
        ),
      ),
      loadDayInputs(employees, workDate, workDate),
      punchRepository.replacedIn(
        employees.map((employee) => employee._id),
        OWN_PUNCH_SOURCES,
        scanWindowFor(workDate),
      ),
    ]);
    const replacedOf = new Map<string, ReplacedPunch[]>();
    for (const punch of replaced) {
      const list = replacedOf.get(punch.employeeId);
      if (list === undefined) replacedOf.set(punch.employeeId, [punch]);
      else list.push(punch);
    }
    return employees.map((employee) => {
      const account = accounts.get(String(employee.userId)) ?? null;
      return {
        employee,
        account,
        ...employeeAccountOf(account),
        punches: ownPunches(
          // Null for somebody not employed on that date: they did not punch, which is what is asked.
          inputs.assemble(employee, workDate, now)?.punches ?? [],
          replacedOf.get(String(employee._id)),
        ),
      };
    });
  }
}

export const employeeAccountsService = new EmployeeAccountsService();
