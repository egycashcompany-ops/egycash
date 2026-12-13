// «لوحة تشغيلة الصراف الآلي» api/ surface (ADR-013, the `atm-api.ts` shape; docs/12-planning/atm-crew-
// board.md §8.5–§8.7, §10.6): one typed function per endpoint of `/atm/crew-board` — no mock data, no
// client-side rules. Which branches the caller may read and plan, and whether a save may land, are the
// server's to decide; a branch sent from here is never a security fact (§8.5).
//
//   · `getAtmCrewContext` — the branches the board may be read for, which of them the caller plans,
//     and where the page opens. The page asks it first, and nothing else until it answers (§10.1);
//   · `getAtmCrewBoard` — ONE branch's day: `branchId` is required (400 without it), the day is
//     tomorrow on the Cairo calendar when none is named;
//   · `saveAtmCrewPlan` — the whole day of the branch, with the `version` and the `filedAs` the board
//     answered; a stale draft is 409 `ATM_CREW_PLAN_STALE`, and nothing is written.
//
// And of `/atm/crew-roles` — «القادة والأخصائيون» (§9.1, §10.13):
//   · `getAtmCrewRoles` — every ATM person of ONE branch with his role (`branchId` required);
//   · `setAtmCrewRole` — one person's role, under the branch the screen shows (the server checks the
//     branch against the caller's plan grant, and the person against that branch's ATM crew).
//
// And of `/atm/standing-crew` — «الطاقم الثابت للصراف الآلي» (§22.7.1):
//   · `getAtmStandingCrew` — ONE branch's standing crew, no date (`branchId` required);
//   · `saveAtmStandingCrew` — the whole page of the branch, with the `version` and the `filedAs` it
//     answered; a stale page is 409 `ATM_STANDING_CREW_STALE`, and nothing is written.
import {
  type AtmCrewBoardDto,
  type AtmCrewContextDto,
  type AtmCrewPlanResultDto,
  type AtmCrewRolePersonDto,
  type AtmCrewRolesDto,
  type AtmStandingCrewDto,
  type AtmStandingCrewResultDto,
  type SaveAtmCrewPlan,
  type SaveAtmStandingCrew,
  type SetAtmCrewRole,
} from '@ecms/contracts';
import { buildQuery, get, post, put } from '../../../shared/lib/api-client';

const BASE = '/atm/crew-board';

/** The branches in reach, which of them the caller plans, and the default. */
export const getAtmCrewContext = (): Promise<AtmCrewContextDto> =>
  get<AtmCrewContextDto>(`${BASE}/context`);

/** One branch's day — `date` null asks for the server's tomorrow (Cairo). */
export const getAtmCrewBoard = (date: string | null, branchId: string): Promise<AtmCrewBoardDto> =>
  get<AtmCrewBoardDto>(`${BASE}${buildQuery({ date: date ?? undefined, branchId })}`);

/** The whole day of one branch (§8.7): the board as saved, and how many rows it wrote. */
export const saveAtmCrewPlan = (body: SaveAtmCrewPlan): Promise<AtmCrewPlanResultDto> =>
  post<AtmCrewPlanResultDto>(BASE, body);

const ROLES = '/atm/crew-roles';

/** «القادة والأخصائيون» of one branch: who is a leader, who a specialist, who is not set yet. */
export const getAtmCrewRoles = (branchId: string): Promise<AtmCrewRolesDto> =>
  get<AtmCrewRolesDto>(`${ROLES}${buildQuery({ branchId })}`);

/** One person's role (B3) — answered with the person as recorded. */
export const setAtmCrewRole = (
  employeeId: string,
  body: SetAtmCrewRole,
): Promise<AtmCrewRolePersonDto> =>
  put<AtmCrewRolePersonDto>(`${ROLES}/${encodeURIComponent(employeeId)}`, body);

const STANDING = '/atm/standing-crew';

/** «الطاقم الثابت للصراف الآلي» of one branch: every active ATM van with its standing rows. */
export const getAtmStandingCrew = (branchId: string): Promise<AtmStandingCrewDto> =>
  get<AtmStandingCrewDto>(`${STANDING}${buildQuery({ branchId })}`);

/** The whole standing page of one branch (§22.7.3): the page as saved, and how many rows it wrote. */
export const saveAtmStandingCrew = (body: SaveAtmStandingCrew): Promise<AtmStandingCrewResultDto> =>
  post<AtmStandingCrewResultDto>(STANDING, body);
