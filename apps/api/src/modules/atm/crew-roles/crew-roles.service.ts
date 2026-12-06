// «القادة والأخصائيون» — who leads and who is a specialist on the ATM crew board
// (docs/12-planning/atm-crew-board.md §9.1, B3, D9, DA-13).
//
// B3 «وعاوز شاشة اقدر احدد برضو هو اخصائى ولا قائد». Every ATM person of the branch — the people the
// board offers (crew/crew-people.ts: the leader list's departments, each in their branch, holding an
// ATM crew job title, §18) — with «قائد» or «أخصائي». A press saves at once, one person at a time,
// last write wins, as «متطلبات الطاقم» does on the CIT board; audited; then every desk of the branch
// is told (`atm.crewBoard`). A person with no role recorded has his job title's (§18: the ATM leader
// title «قائد», an ATM specialist title «أخصائي»), shown as the default. A role change never edits a
// saved crew row: a leader already in a specialist slot keeps his seat, and the board marks it.
import {
  ErrorCodes,
  type AtmCrewRolePersonDto,
  type AtmCrewRolesDto,
  type AtmCrewRolesQuery,
  type SetAtmCrewRole,
} from '@ecms/contracts';
import { AppError } from '../../../shared/errors';
import { diffChanges } from '../../../shared/utils/diff';
import { type AuthContext } from '../../../shared/types';
import { auditService } from '../../../platform/audit';
import { atmCrewPlans, requireAtmCrewPlannable, requireAtmCrewReadable } from '../crew/crew-branch';
import { atmCrewPeople, type AtmCrewPersonFacts } from '../crew/crew-people';
import { signalCrewBoard } from '../crew/crew-signals';
import { atmCrewRoleRepository } from './crew-role.repository';

const entityRef = (id: string) => ({
  moduleId: 'atm',
  entityType: 'crewRole',
  entityId: id,
});

const toRolePerson = (person: AtmCrewPersonFacts): AtmCrewRolePersonDto => ({
  employeeId: person.employeeId,
  code: person.code,
  fullNameAr: person.fullNameAr,
  jobTitle: person.jobTitle,
  role: person.role,
  roleRecorded: person.roleRecorded,
});

class AtmCrewRolesService {
  /** `GET /atm/crew-roles?branchId=` — every ATM person of the branch, with his role. */
  async list(query: AtmCrewRolesQuery, ctx: AuthContext): Promise<AtmCrewRolesDto> {
    const branch = await requireAtmCrewReadable(ctx, query.branchId, 'query.branchId');
    const { people, source } = await atmCrewPeople(branch.branchId, [], branch.links);
    return {
      branch: { id: branch.branchId, name: branch.name },
      // DA-23 without the past-day term: a role is no day's.
      canPlan: atmCrewPlans(ctx, branch.branchId),
      peopleSource: source,
      people: people.filter((person) => person.inCrew).map(toRolePerson),
    };
  }

  /**
   * `PUT /atm/crew-roles/:employeeId` — the write rule on `body.branchId` (400 / 403); the person
   * must be of that branch's ATM crew — an ATM crew job title included (§18) — (422
   * `ATM_CREW_PERSON_REFUSED` `NOT_CREW`). A role already recorded as sent writes nothing; a role
   * equal to the title's is recorded all the same (it then stays when the title changes).
   */
  async set(
    employeeId: string,
    input: SetAtmCrewRole,
    ctx: AuthContext,
  ): Promise<AtmCrewRolePersonDto> {
    const branch = await requireAtmCrewPlannable(ctx, input.branchId);
    const id = employeeId.toLowerCase();
    const { people } = await atmCrewPeople(branch.branchId, [], branch.links);
    const person = people.find((candidate) => candidate.employeeId === id && candidate.inCrew);
    if (person === undefined) {
      throw new AppError(
        ErrorCodes.ATM_CREW_PERSON_REFUSED,
        422,
        'the person is not of the ATM crew of this branch',
        { details: [{ field: 'params.employeeId', code: 'NOT_CREW', message: id }] },
      );
    }
    if (person.roleRecorded && person.role === input.role) return toRolePerson(person);

    const { before, after } = await atmCrewRoleRepository.upsert(
      id,
      input.role,
      branch.branchId,
      ctx.userId,
    );
    const changes =
      before === null
        ? diffChanges({}, { employeeId: id, role: after.role })
        : diffChanges({ role: before.role }, { role: after.role });
    if (changes.length > 0) {
      await auditService.record({
        entityRef: entityRef(String(after._id)),
        action: before === null ? 'create' : 'update',
        changes,
      });
    }
    await signalCrewBoard(branch.branchId, null);
    return toRolePerson({ ...person, role: after.role, roleRecorded: true });
  }
}

export const atmCrewRolesService = new AtmCrewRolesService();
