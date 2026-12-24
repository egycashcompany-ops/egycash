// «هل يعودون إليها؟» — asked when a job whose people were given to somebody else is filled again
// (P-ORG-4 §4.5, Q-RL-3). `returning.ts` holds the rule; this reads the company, answers the profile of
// whoever holds the job now, and tells HR that there is a question to answer.
//
// FROM THE STATE, NOT FROM THE ACTION. A job is filled by a hire, a promotion, a transfer, a change of
// operating branch, a rehire, an uploaded roster, or an action dated ahead that applies at night with
// nobody looking. The question stands on the new holder's profile until somebody answers it, whichever
// of them it was.
import {
  HrEmployeeTemplates,
  type ReportingPersonDto,
  type ReturningReportsDto,
} from '@ecms/contracts';
import { logger } from '../../../infrastructure/logging/logger';
import { auditService } from '../../../platform/audit';
import { notificationsService } from '../../../platform/notifications';
import { type AuthContext } from '../../../shared/types';
import { employeeRepository } from '../employee-management/employees/employee.repository';
import { endPersonalLines } from './personal-lines';
import { namingPeople } from './reporting-people';
import { loadReportingCompany, type ReportingCompany } from './reporting-snapshot';
import { resolveReporting } from './reporting-tree';
import { returningTo, type GivenAway } from './returning';

/** Everybody a job left behind who still answers to whoever they were given to. */
const givenAway = ({ employees }: ReportingCompany): (GivenAway & { at: Date })[] =>
  [...employees].flatMap(([employeeId, { employment }]) => {
    const from = employment.personalManagerFrom;
    return from == null || employment.personalManagerId == null
      ? []
      : [
          {
            employeeId,
            placeId: String(from.placeId),
            branchId: String(from.branchId),
            at: from.at,
          },
        ];
  });

class ReturningReportsService {
  /** Who would come back to this employee, and whom they answer to meanwhile. */
  async read(employeeId: string): Promise<ReturningReportsDto> {
    const none: ReturningReportsDto = { people: [], managers: { count: 0, named: [] } };
    if (!(await employeeRepository.anyGivenAway())) return none;
    const company = await loadReportingCompany();
    const ids = returningTo(company.snapshot, givenAway(company), employeeId);
    if (ids.length === 0) return none;
    const names = namingPeople(company);
    const meanwhile = ids.flatMap((id) => {
      const managerId = company.employees.get(id)?.employment.personalManagerId;
      return managerId == null ? [] : [String(managerId)];
    });
    return {
      people: ids.flatMap((id): ReportingPersonDto[] => names.person(id)),
      managers: names.people([...new Set(meanwhile)]),
    };
  }

  /**
   * «نعم»: their lines end and the chart gives them back. «لا»: they stay, and the job they came from is
   * forgotten, so nobody is asked again. Answers how many it was about: nobody, when somebody else has
   * answered meanwhile.
   */
  async answer(ctx: AuthContext, employeeId: string, back: boolean): Promise<{ count: number }> {
    const company = await loadReportingCompany();
    const ids = returningTo(company.snapshot, givenAway(company), employeeId);
    if (ids.length === 0) return { count: 0 };
    if (back) return { count: await endPersonalLines(company, ids, ctx.userId) };
    await employeeRepository.setManagerLines(
      ids.map((id) => ({
        employeeId: id,
        personalManagerId: String(company.employees.get(id)?.employment.personalManagerId),
      })),
      ctx.userId,
    );
    const holder = company.employees.get(employeeId)?.code ?? null;
    await auditService.recordMany(
      ids.map((id) => ({
        entityRef: { moduleId: 'hr', entityType: 'employee', entityId: id },
        action: 'update' as const,
        // Whose job they were asked to come back to, and stayed away from.
        changes: [{ field: 'employment.personalManagerFrom', old: holder, new: null }],
      })),
    );
    return { count: ids.length };
  }

  /**
   * Tell HR of every question standing, once for each time people were given away. Never throws: what it
   * follows has happened, and the profile asks whether or not the notice arrived.
   */
  async announce(): Promise<void> {
    try {
      if (!(await employeeRepository.anyGivenAway())) return;
      const company = await loadReportingCompany();
      const given = givenAway(company);
      const tree = resolveReporting(company.snapshot);
      const seats = new Map(given.map((entry) => [`${entry.placeId}|${entry.branchId}`, entry]));
      const holders = new Set(
        [...seats.values()].flatMap(({ placeId }) => tree.holdersOf(placeId)),
      );
      for (const holderId of holders) {
        const ids = new Set(returningTo(company.snapshot, given, holderId));
        if (ids.size === 0) continue;
        const last = Math.max(
          ...given.flatMap(({ employeeId, at }) => (ids.has(employeeId) ? [at.getTime()] : [])),
        );
        await notificationsService.notify(
          {
            template: HrEmployeeTemplates.ReportsMayReturn,
            to: { permission: 'employee.manageActions', scope: 'organization' },
            data: {
              employeeCode: company.employees.get(holderId)?.code ?? '',
              count: String(ids.size),
            },
            entityRef: { moduleId: 'hr', entityType: 'employee', entityId: holderId },
          },
          {
            idempotencyKey: `${HrEmployeeTemplates.ReportsMayReturn}:${holderId}:${String(last)}`,
          },
        );
      }
    } catch (err) {
      logger.warn({ module: 'hr', err }, 'a job filled again was not announced');
    }
  }
}

export const returningReportsService = new ReturningReportsService();
