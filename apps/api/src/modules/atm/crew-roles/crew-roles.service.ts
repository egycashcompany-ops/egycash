// «القادة والأخصائيون» — who leads, who is a specialist and (§21) who is a reserve on the ATM crew
// board (docs/12-planning/atm-crew-board.md §9.1, §21, B3, D9, DA-13).
//
// B3 «وعاوز شاشة اقدر احدد برضو هو اخصائى ولا قائد». Every ATM person of the branch
// (crew/crew-people.ts: the holders of the ATM crew's ticked job titles, or none ticked, the leader
// list's departments — each in their branch, §21 RT-4) — with «قائد», «أخصائي» or, since
// 2026-12-08 («وانا احدد قائد ولا اخصائى ولا احتياطى»), «احتياطي»; or, since 2026-12-24 («اوبشن رابع
// انه ليس ضمن التشغيله», §26), «ليس ضمن التشغيلة»: still listed here, of the crew nowhere else. A press saves at once, one
// person at a time, last write wins, as «متطلبات الطاقم» does on the CIT board; audited; then every
// desk of the branch is told (`atm.crewBoard`). Since §20
// (RM-5) the board offers only those whose role is recorded here: a person with none reads
// «أخصائي» here (D7), a specialist only on a seat he already holds — the save refuses him newly
// placed (`NO_ROLE`). A role change never edits a saved crew row: a leader (or a reserve) already in a
// specialist slot, or somebody no longer of the crew, keeps his seat, and the board marks it.
//
// «اسم الشهرة» (§27, the owner, 2026-12-30: «عاوز اضيف بعد الاسم nice name اقدر اعمل سيرش به … فى الatm
// كله») is written here beside the role and by the same rules — one person at a time, last write wins,
// audited, every desk told — and is no part of it: whoever is not set yet, or not of the crew, may have
// one, and setting it sets no role.
import {
  ErrorCodes,
  type AtmCrewRolePersonDto,
  type AtmCrewRolesDto,
  type AtmCrewRolesQuery,
  type SetAtmCrewNickname,
  type SetAtmCrewRole,
} from '@ecms/contracts';
import { AppError } from '../../../shared/errors';
import { diffChanges } from '../../../shared/utils/diff';
import { type AuthContext } from '../../../shared/types';
import { auditService } from '../../../platform/audit';
import { atmCrewPlans, requireAtmCrewPlannable, requireAtmCrewReadable } from '../crew/crew-branch';
import { atmCrewRolePeople } from '../crew/crew-people';
import { signalCrewBoard, signalCrewNickname } from '../crew/crew-signals';
import { atmCrewNicknameRepository } from './crew-nickname.repository';
import { atmCrewRoleRepository } from './crew-role.repository';

const entityRef = (id: string) => ({
  moduleId: 'atm',
  entityType: 'crewRole',
  entityId: id,
});
const nicknameRef = (id: string) => ({
  moduleId: 'atm',
  entityType: 'crewNickname',
  entityId: id,
});

/** The person as this page lists them in the branch, or 422 `ATM_CREW_PERSON_REFUSED` `NOT_CREW`. */
const personOf = async (branchId: string, employeeId: string): Promise<AtmCrewRolePersonDto> => {
  const id = employeeId.toLowerCase();
  const { people } = await atmCrewRolePeople(branchId);
  const person = people.find((candidate) => candidate.employeeId === id);
  if (person === undefined) {
    throw new AppError(
      ErrorCodes.ATM_CREW_PERSON_REFUSED,
      422,
      'the person is not of the ATM crew of this branch',
      { details: [{ field: 'params.employeeId', code: 'NOT_CREW', message: id }] },
    );
  }
  return person;
};

class AtmCrewRolesService {
  /** `GET /atm/crew-roles?branchId=` — every ATM person of the branch, with his role. */
  async list(query: AtmCrewRolesQuery, ctx: AuthContext): Promise<AtmCrewRolesDto> {
    const branch = await requireAtmCrewReadable(ctx, query.branchId, 'query.branchId');
    const { people, source } = await atmCrewRolePeople(branch.branchId);
    return {
      branch: { id: branch.branchId, name: branch.name },
      // DA-23 without the past-day term: a role is no day's.
      canPlan: atmCrewPlans(ctx, branch.branchId),
      peopleSource: source,
      people,
    };
  }

  /**
   * `PUT /atm/crew-roles/:employeeId` — the write rule on `body.branchId` (400 / 403); the person
   * must be of that branch's ATM crew (422 `ATM_CREW_PERSON_REFUSED` `NOT_CREW`). A role already
   * recorded as sent writes nothing.
   */
  async set(
    employeeId: string,
    input: SetAtmCrewRole,
    ctx: AuthContext,
  ): Promise<AtmCrewRolePersonDto> {
    const branch = await requireAtmCrewPlannable(ctx, input.branchId);
    const person = await personOf(branch.branchId, employeeId);
    const id = person.employeeId;
    if (person.roleRecorded && person.role === input.role) return person;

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
    return { ...person, role: after.role, roleRecorded: true };
  }

  /**
   * `PUT /atm/crew-roles/:employeeId/nickname` — «اسم الشهرة» (§27), null to take it back, by the
   * role's own rules: the branch the caller may plan, and a person this page lists there. One already
   * recorded as sent writes nothing.
   */
  async setNickname(
    employeeId: string,
    input: SetAtmCrewNickname,
    ctx: AuthContext,
  ): Promise<AtmCrewRolePersonDto> {
    const branch = await requireAtmCrewPlannable(ctx, input.branchId);
    const person = await personOf(branch.branchId, employeeId);
    const id = person.employeeId;
    if (person.nickname === input.nickname) return person;

    // What THIS call wrote is audited and answered, whatever another desk writes a moment later.
    const { nickname } = input;
    const { before, id: rowId } = await atmCrewNicknameRepository.upsert(
      id,
      nickname,
      branch.branchId,
      ctx.userId,
    );
    const changes =
      before === null
        ? diffChanges({}, { employeeId: id, nickname })
        : diffChanges({ nickname: before.nickname }, { nickname });
    if (changes.length > 0) {
      await auditService.record({
        entityRef: nicknameRef(rowId),
        action: before === null ? 'create' : 'update',
        changes,
      });
    }
    signalCrewNickname(branch.branchId, rowId);
    await signalCrewBoard(branch.branchId, null);
    return { ...person, nickname };
  }
}

export const atmCrewRolesService = new AtmCrewRolesService();
