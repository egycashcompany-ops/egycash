// A manager moves or leaves, or somebody is given a manager by name (P-ORG-4 §4.5). The personnel
// actions ask here; `reports-decision.ts` holds the rule, this reads the company and writes the lines.
//
// TWICE, because an action may be dated ahead. When it is recorded, the question must be answered and
// the answer must hold together. On the day it applies, the answer is worked out again on the company
// as it is then: an answer that no longer stands (the person named has left, or the lines would come
// back round) is applied as «شاغر» — the chart answers, nobody is orphaned, the action goes through.
//
// The company is read whether or not the lines route requests yet: these are the managers the
// profiles show.
import { ErrorCodes, type ManagerReportsDto } from '@ecms/contracts';
import { Types } from 'mongoose';
import { auditService } from '../../../platform/audit';
import { AppError, BusinessRuleError } from '../../../shared/errors';
import { type ManagerLeftFrom } from '../employee-management/employees/employee.model';
import { employeeRepository } from '../employee-management/employees/employee.repository';
import { isServing } from '../shared/serving';
import { namingPeople } from './reporting-people';
import { linesActive } from './reporting.settings';
import {
  loadReportingCompany,
  withEmployeeAt,
  withPeople,
  type EmployeePlace,
  type ReportingCompany,
} from './reporting-snapshot';
import { resolveReporting, type ReportingSnapshot } from './reporting-tree';
import {
  answersInACircle,
  boxIdOf,
  lostElsewhere,
  managerReports,
  movedAway,
  settleReports,
  standingOf,
  withSettled,
  type ManagerReports,
  type ReportsChoice,
  type SettledReport,
} from './reports-decision';
import { judgeAuthorOf } from './self-appointment';

/** Who answers to a manager, read before the manager moves. */
export interface ReportsToSettle {
  /** The manager's code: once they have left, the company read no longer holds them. */
  code: string;
  under: ManagerReports;
  /** Those whose own file names this manager: once they have left, their login names nobody. */
  namedOnFile: string[];
  /** Where the manager stood. */
  standing: string | null;
  /** The job they held and the branch they worked in; null off the chart. */
  seat: { placeId: string; branchId: string } | null;
  /** Those who answered to them because of that job, and not by name. */
  byJob: string[];
}

/** What was done with them, for the action's change list. */
export interface ReportsSettled {
  count: number;
  outcome: string;
}

/** What placing an employee elsewhere does to the people under them. */
interface Move {
  /** The company once they have moved, before anything is said of their people. */
  after: ReportingSnapshot;
  asked: string[];
  keptCount: number;
  sharedCount: number;
  elsewhereCount: number;
}

const selfAppointment = (): AppError =>
  new AppError(
    ErrorCodes.REPORTING_SELF_APPOINTMENT,
    403,
    'you cannot make yourself the manager of other employees — somebody else must record this',
  );

const inACircle = (): BusinessRuleError =>
  new BusinessRuleError(
    'that manager answers, at some level, to somebody who would answer to them',
    ErrorCodes.REPORTING_LOOP,
  );

/** An employee at work, or on leave from it, who can be named as a manager. */
const assertCanManage = (company: ReportingCompany, managerId: string): void => {
  const manager = company.employees.get(managerId);
  if (manager === undefined || !isServing(manager.status)) {
    throw new BusinessRuleError(
      'the manager must be an employee at work',
      ErrorCodes.REPORTING_MANAGER_NOT_SERVING,
    );
  }
};

const moveOf = (
  company: ReportingCompany,
  employeeId: string,
  place: EmployeePlace | null,
  manager: string | null = null,
): Move => {
  const now = resolveReporting(company.snapshot);
  const after = withEmployeeAt(company, employeeId, place, manager);
  const stays =
    place !== null &&
    standingOf(after, resolveReporting(after), employeeId) ===
      standingOf(company.snapshot, now, employeeId);
  if (stays) return { after, asked: [], keptCount: 0, sharedCount: 0, elsewhereCount: 0 };
  const under = managerReports(now, employeeId);
  const { asked, kept } = movedAway(after, employeeId, under, boxIdOf(now, employeeId));
  const isAsked = new Set(asked);
  return {
    after,
    asked,
    keptCount: kept.length,
    sharedCount: under.shared.filter((id) => !isAsked.has(id)).length,
    elsewhereCount: lostElsewhere(now, after, employeeId).length,
  };
};

/** The company once a move is made and its people are left to the chart. */
const leftToTheChart = ({ after, asked }: Move, employeeId: string): ReportingSnapshot => {
  const lines = settleReports(after, employeeId, asked, { kind: 'vacant' });
  return lines === 'loop' ? after : withSettled(after, lines);
};

class ManagerMovesService {
  /**
   * Whom this move concerns, who else holds the same job, and who would answer for them were it left
   * vacant. `place` is where the employee goes, null when they leave.
   */
  async reportsOf(
    employeeId: string,
    place: EmployeePlace | null,
    callerUserId: string,
  ): Promise<ManagerReportsDto> {
    const [company, isInUse] = await Promise.all([loadReportingCompany(), linesActive()]);
    const move = moveOf(company, employeeId, place);
    const { asked, keptCount, sharedCount, elsewhereCount } = move;
    const { person, people } = namingPeople(company);

    const vacant = resolveReporting(leftToTheChart(move, employeeId));
    const then = asked.flatMap((id) => vacant.answerFor(id) ?? []);
    const unmanaged = then.filter(({ direct }) => direct.length === 0);
    const each = (lists: readonly (readonly string[])[]): string[] => [...new Set(lists.flat())];

    const jobTitleId = String(company.employees.get(employeeId)?.employment.jobTitleId);
    const caller = company.employeeOfLogin(callerUserId);
    // Names from every branch, for one question: not sent when it is not asked.
    const otherHolders =
      asked.length === 0
        ? []
        : [...company.employees]
            .filter(
              ([id, employee]) =>
                id !== employeeId &&
                id !== caller &&
                isServing(employee.status) &&
                String(employee.employment.jobTitleId) === jobTitleId,
            )
            .map(([id]) => id);
    return {
      asked: asked.flatMap(person),
      keptCount,
      sharedCount,
      otherHolders: otherHolders.flatMap(person),
      ifVacant: {
        managers: people(each(then.map(({ direct }) => direct))),
        receivers: people(each(unmanaged.map(({ deciders }) => deciders))),
        toHrCount: unmanaged.filter(({ deciders }) => deciders.length === 0).length,
      },
      elsewhereCount,
      isInUse,
    };
  }

  /**
   * Refuse an action that leaves the employee's reports unanswered for, or an answer that cannot
   * stand. `place` is where the action puts them, null when they leave, and `manager` whom it names as
   * their own manager there.
   */
  async assertSettled(
    callerUserId: string,
    employeeId: string,
    place: EmployeePlace | null,
    choice: ReportsChoice | null,
    manager: string | null = null,
  ): Promise<void> {
    const company = await loadReportingCompany();
    const { after, asked } = moveOf(company, employeeId, place, manager);
    if (asked.length === 0) return;
    if (choice === null) {
      throw new BusinessRuleError(
        `${String(asked.length)} employee(s) would be left without a manager — say what happens to them`,
        ErrorCodes.REPORTS_DECISION_REQUIRED,
        [{ code: 'reports', message: String(asked.length) }],
      );
    }
    if (choice.kind === 'employee') {
      if (choice.employeeId === employeeId) {
        throw new BusinessRuleError('the reports cannot go to the employee they are leaving');
      }
      if (company.employeeOfLogin(callerUserId) === choice.employeeId) throw selfAppointment();
      assertCanManage(company, choice.employeeId);
    }
    const settled = settleReports(after, employeeId, asked, choice);
    if (settled === 'loop') throw inACircle();
    // A manager who cannot act passes the requests up, and so does ending the line of somebody who moves
    // and could keep them: either can be to whoever records this. What the move brings them by itself,
    // such as the requests climbing over the vacant job, no answer gave them.
    judgeAuthorOf(company, withSettled(after, settled), callerUserId, after);
  }

  /** Read before the action changes the employee. Null when nobody answers to them. */
  async toSettle(employeeId: string): Promise<ReportsToSettle | null> {
    const { snapshot, employees } = await loadReportingCompany();
    const tree = resolveReporting(snapshot);
    const under = managerReports(tree, employeeId);
    const namedOnFile = snapshot.people
      .filter((person) => person.fileManagerId === employeeId)
      .map((person) => person.id);
    const reportIds = [...under.sole, ...under.shared];
    if (reportIds.length === 0 && namedOnFile.length === 0) return null;
    const placeId = boxIdOf(tree, employeeId);
    const branchId = snapshot.people.find((person) => person.id === employeeId)?.branchId;
    return {
      code: employees.get(employeeId)?.code ?? '',
      under,
      namedOnFile,
      standing: standingOf(snapshot, tree, employeeId),
      seat: placeId === null || branchId === undefined ? null : { placeId, branchId },
      byJob: reportIds.filter((id) => tree.answerFor(id)?.source === 'chart'),
    };
  }

  /**
   * Write the answer, once the employee is saved in their new place or gone. Null when they stand
   * where they stood (a transfer that changed neither their box nor their branch), or when nobody was
   * left without a manager.
   */
  async settle(
    employeeId: string,
    { code: managerCode, under, namedOnFile, standing, seat, byJob }: ReportsToSettle,
    choice: ReportsChoice | null,
    by: string,
  ): Promise<ReportsSettled | null> {
    const company = await loadReportingCompany();
    const onFile = new Set(namedOnFile);
    const snapshot = withPeople(company, (person) =>
      onFile.has(person.id) ? { fileManagerId: employeeId } : {},
    );
    const gone = !company.employees.has(employeeId);
    if (!gone && standingOf(snapshot, resolveReporting(snapshot), employeeId) === standing) {
      return null;
    }
    const { asked: reportIds, kept } = movedAway(
      snapshot,
      employeeId,
      under,
      seat?.placeId ?? null,
    );
    // Somebody else must be at work to be given people. A manager who moves keeps theirs while
    // suspended too: their requests go up meanwhile, as they did before the move.
    const target =
      choice?.kind === 'employee'
        ? choice.employeeId
        : choice?.kind === 'follow'
          ? employeeId
          : null;
    const status = target === null ? undefined : company.employees.get(target)?.status;
    const canStand = status !== undefined && (choice?.kind === 'follow' || isServing(status));
    const stands = canStand ? choice : null;
    const planned = settleReports(snapshot, employeeId, reportIds, stands ?? { kind: 'vacant' });
    const settled =
      planned === 'loop'
        ? settleReports(snapshot, employeeId, reportIds, { kind: 'vacant' })
        : planned;
    if (settled === 'loop') return null;

    const before = new Map(snapshot.people.map((person) => [person.id, person]));
    // Somebody the chart gives to another manager was not asked about, but their file can still name
    // the one who left, and requests are sent by it: to a login that is closed now.
    const asking = new Set(reportIds);
    // The new place gives these back by itself: a line naming the manager has nothing left to say.
    const backByChart = kept.map((id): SettledReport => ({
      employeeId: id,
      personalManagerId: null,
    }));
    const leftOnFile = !gone
      ? []
      : namedOnFile.flatMap((id): SettledReport[] => {
          const person = before.get(id);
          return person === undefined || asking.has(id)
            ? []
            : [
                {
                  employeeId: id,
                  personalManagerId: person.personalManagerId,
                  fileManagerId: null,
                },
              ];
        });
    const loginOf = (id: string | null): string | null =>
      id === null ? null : loginOfEmployee(company, id);
    const changed = [...settled, ...backByChart, ...leftOnFile].filter(
      (line) =>
        line.fileManagerId !== undefined ||
        before.get(line.employeeId)?.personalManagerId !== line.personalManagerId,
    );
    // Given to somebody else, they may come back when the job is filled again (`returning.ts`): the ones
    // it gave their manager carry it, and the ones already away from an earlier job keep carrying that.
    const theJobs = new Set(byJob);
    const at = new Date();
    const fromOf = (id: string): ManagerLeftFrom | null =>
      stands?.kind === 'employee' && seat !== null && theJobs.has(id)
        ? {
            placeId: new Types.ObjectId(seat.placeId),
            branchId: new Types.ObjectId(seat.branchId),
            at,
          }
        : (company.employees.get(id)?.employment.personalManagerFrom ?? null);
    await employeeRepository.setManagerLines(
      changed.map((line) => ({
        employeeId: line.employeeId,
        personalManagerId: line.personalManagerId,
        from: line.personalManagerId === null ? null : fromOf(line.employeeId),
        ...(line.fileManagerId === undefined ? {} : { managerId: loginOf(line.fileManagerId) }),
      })),
      by,
    );
    const code = (id: string | null | undefined): string | null => {
      if (id == null) return null;
      return id === employeeId ? managerCode : (company.employees.get(id)?.code ?? null);
    };
    await auditService.recordMany(
      changed.map((line) => {
        const was = before.get(line.employeeId);
        const { fileManagerId } = line;
        return {
          entityRef: { moduleId: 'hr', entityType: 'employee', entityId: line.employeeId },
          action: 'update' as const,
          changes: [
            {
              field: 'employment.personalManagerId',
              old: code(was?.personalManagerId),
              new: code(line.personalManagerId),
            },
            ...(fileManagerId === undefined
              ? []
              : [
                  {
                    field: 'employment.managerId',
                    old: code(was?.fileManagerId),
                    new: loginOf(fileManagerId) === null ? null : code(fileManagerId),
                  },
                ]),
          ].filter((change) => change.old !== change.new),
        };
      }),
    );
    if (reportIds.length === 0) return null;
    return {
      count: reportIds.length,
      outcome:
        stands === null || planned === 'loop'
          ? 'vacant'
          : stands.kind === 'follow'
            ? 'follow'
            : `employee ${code(target) ?? ''}`,
    };
  }

  /**
   * One employee given a manager by name («تغيير المدير»): who may be named. Returns the manager's
   * login, null when they have none.
   */
  async assertManagerFor(
    employeeId: string,
    managerId: string,
    callerUserId: string | null,
  ): Promise<{ managerLogin: string | null }> {
    if (managerId === employeeId) {
      throw new BusinessRuleError('an employee cannot be their own manager');
    }
    const company = await loadReportingCompany();
    if (callerUserId !== null && company.employeeOfLogin(callerUserId) === managerId) {
      throw selfAppointment();
    }
    assertCanManage(company, managerId);
    const named = withPeople(company, ({ id }) =>
      id === employeeId ? { personalManagerId: managerId } : {},
    );
    if (answersInACircle(named, managerId)) throw inACircle();
    // One with no account passes the requests up, and that can be to the caller.
    if (callerUserId !== null) judgeAuthorOf(company, named, callerUserId);
    return { managerLogin: loginOfEmployee(company, managerId) };
  }

  /** «الرجوع إلى تبعية الشجرة»: refused to the one the chart would give this employee to (E-2). */
  async assertBackToChart(employeeId: string, callerUserId: string): Promise<void> {
    const company = await loadReportingCompany();
    judgeAuthorOf(
      company,
      withPeople(company, ({ id }) =>
        id === employeeId ? { personalManagerId: null, fileManagerId: null } : {},
      ),
      callerUserId,
    );
  }

  /** The employee a manager's login belongs to: how an action recorded before P-ORG-4 names them. */
  async employeeOfLogin(userId: string): Promise<string | null> {
    return (await loadReportingCompany()).employeeOfLogin(userId);
  }
}

const loginOfEmployee = (company: ReportingCompany, employeeId: string): string | null => {
  const userId = company.employees.get(employeeId)?.userId;
  return userId == null ? null : String(userId);
};

export const managerMovesService = new ManagerMovesService();
