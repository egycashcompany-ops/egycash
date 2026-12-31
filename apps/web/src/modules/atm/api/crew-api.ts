// «لوحة تشغيلة الصراف الآلي» api/ surface (ADR-013, the `atm-api.ts` shape; docs/12-planning/atm-crew-
// board.md §8.5–§8.7, §10.6): one typed function per endpoint of `/atm/crew-board` — no mock data, no
// client-side rules. Which branches the caller may read and plan, and whether a save may land, are the
// server's to decide; a branch sent from here is never a security fact (§8.5).
//
//   · `getAtmCrewContext` — the branches the board may be read for, which of them the caller plans,
//     and where the page opens. The page asks it first, and nothing else until it answers (§10.1);
//   · `getAtmCrewBoard` — ONE branch's day: `branchId` is required (400 without it), the day is
//     tomorrow on the Cairo calendar when none is named;
//   · `getAtmCrewStandingFor` — the branch's standing crew as ONE day allows it, saved or not: what
//     «تحميل الطاقم الثابت» lays over the draft (§24.2);
//   · `saveAtmCrewPlan` — the whole day of the branch, with the `version` and the `filedAs` the board
//     answered; a stale draft is 409 `ATM_CREW_PLAN_STALE`, and nothing is written;
//   · `setAtmCrewRelease` — when the branch's saved days go out to their crew (§25), and
//     `getMyAtmCrew` — what a crew member then reads of their own (`/atm/my-crew`).
//
// And of `/atm/crew-roles` — «القادة والأخصائيون» (§9.1, §10.13):
//   · `getAtmCrewRoles` — every ATM person of ONE branch with his role (`branchId` required);
//   · `setAtmCrewNickname` — one person's «اسم الشهرة» (§27), by the same rules;
//   · `setAtmCrewRole` — one person's role, under the branch the screen shows (the server checks the
//     branch against the caller's plan grant, and the person against that branch's ATM crew).
//
// And of `/atm/standing-crew` — «الطاقم الثابت للصراف الآلي» (§22.7.1):
//   · `getAtmStandingCrew` — ONE branch's standing crew, no date (`branchId` required);
//   · `saveAtmStandingCrew` — the whole page of the branch, with the `version` and the `filedAs` it
//     answered; a stale page is 409 `ATM_STANDING_CREW_STALE`, and nothing is written.
//
// And of `/atm/crew-lists` — «القطاعات والخطوط» (docs/12-planning/atm-crew-lists.md §5.2): one read of
// the whole page, and a write a gesture. Which of it the caller may change is in the answer.
import {
  type AddAtmCrewLines,
  type AddAtmCrewLinesResultDto,
  type AtmCrewBoardDto,
  type AtmCrewContextDto,
  type AtmCrewListsDto,
  type AtmCrewListsLineDto,
  type AtmCrewListsSectorDto,
  type AtmCrewPlanResultDto,
  type AtmCrewReleaseSetting,
  type AtmCrewRolePersonDto,
  type AtmCrewRolesDto,
  type AtmCrewStandingDto,
  type AtmCrewTypeDto,
  type AtmStandingCrewDto,
  type AtmStandingCrewResultDto,
  type AtmStandingOrdinal,
  type CreateAtmCrewSector,
  type CreateAtmCrewType,
  type MyAtmCrewDto,
  type OrderAtmCrewLines,
  type OrderAtmCrewSectors,
  type OrderAtmCrewTypes,
  type SaveAtmCrewPlan,
  type SaveAtmStandingCrew,
  type SetAtmCrewRelease,
  type SetAtmCrewNickname,
  type SetAtmCrewRole,
  type UpdateAtmCrewLine,
  type UpdateAtmCrewSector,
  type UpdateAtmCrewType,
} from '@ecms/contracts';
import { buildQuery, get, patch, post, put } from '../../../shared/lib/api-client';

const BASE = '/atm/crew-board';

/** The branches in reach, which of them the caller plans, and the default. */
export const getAtmCrewContext = (): Promise<AtmCrewContextDto> =>
  get<AtmCrewContextDto>(`${BASE}/context`);

/** One branch's day — `date` null asks for the server's tomorrow (Cairo). */
export const getAtmCrewBoard = (date: string | null, branchId: string): Promise<AtmCrewBoardDto> =>
  get<AtmCrewBoardDto>(`${BASE}${buildQuery({ date: date ?? undefined, branchId })}`);

/** One of the branch's two standing crews (§26) as this day allows it — asked by a press. */
export const getAtmCrewStandingFor = (
  date: string,
  branchId: string,
  ordinal: AtmStandingOrdinal,
): Promise<AtmCrewStandingDto> =>
  get<AtmCrewStandingDto>(`${BASE}/standing${buildQuery({ date, branchId, ordinal })}`);

/** The whole day of one branch (§8.7): the board as saved, and how many rows it wrote. */
export const saveAtmCrewPlan = (body: SaveAtmCrewPlan): Promise<AtmCrewPlanResultDto> =>
  post<AtmCrewPlanResultDto>(BASE, body);

/** «وقت نزول التشغيلة» of a branch (§25) — answered as it stands after the write. */
export const setAtmCrewRelease = (body: SetAtmCrewRelease): Promise<AtmCrewReleaseSetting> =>
  put<AtmCrewReleaseSetting>(`${BASE}/release`, body);

/** «تشغيلتي» — the login's own days (§25): the server says whose, and nothing here names anybody. */
export const getMyAtmCrew = (): Promise<MyAtmCrewDto> => get<MyAtmCrewDto>('/atm/my-crew');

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

/** One person's «اسم الشهرة» (§27), null to take it back — answered with the person as recorded. */
export const setAtmCrewNickname = (
  employeeId: string,
  body: SetAtmCrewNickname,
): Promise<AtmCrewRolePersonDto> =>
  put<AtmCrewRolePersonDto>(`${ROLES}/${encodeURIComponent(employeeId)}/nickname`, body);

const STANDING = '/atm/standing-crew';

/** One of a branch's two standing crews (§26): every active ATM van with its rows of that crew. */
export const getAtmStandingCrew = (
  branchId: string,
  ordinal: AtmStandingOrdinal,
): Promise<AtmStandingCrewDto> =>
  get<AtmStandingCrewDto>(`${STANDING}${buildQuery({ branchId, ordinal })}`);

/** The whole standing page of one branch (§22.7.3): the page as saved, and how many rows it wrote. */
export const saveAtmStandingCrew = (body: SaveAtmStandingCrew): Promise<AtmStandingCrewResultDto> =>
  post<AtmStandingCrewResultDto>(STANDING, body);

const LISTS = '/atm/crew-lists';

/** «القطاعات والخطوط»: the sectors of every branch he reads with their lines, and the types. */
export const getAtmCrewLists = (): Promise<AtmCrewListsDto> => get<AtmCrewListsDto>(LISTS);

export const createAtmCrewSector = (body: CreateAtmCrewSector): Promise<AtmCrewListsSectorDto> =>
  post<AtmCrewListsSectorDto>(`${LISTS}/sectors`, body);
export const updateAtmCrewSector = (
  id: string,
  body: UpdateAtmCrewSector,
): Promise<AtmCrewListsSectorDto> => patch<AtmCrewListsSectorDto>(`${LISTS}/sectors/${id}`, body);
/** The sectors named, in the order given, share out the places they hold; 204. */
export const orderAtmCrewSectors = (body: OrderAtmCrewSectors): Promise<void> =>
  put<void>(`${LISTS}/sectors/order`, body);

/** A pasted column of lines: what was added, and what the sector already held. */
export const addAtmCrewLines = (
  sectorId: string,
  body: AddAtmCrewLines,
): Promise<AddAtmCrewLinesResultDto> =>
  post<AddAtmCrewLinesResultDto>(`${LISTS}/sectors/${sectorId}/lines`, body);
export const updateAtmCrewLine = (
  id: string,
  body: UpdateAtmCrewLine,
): Promise<AtmCrewListsLineDto> => patch<AtmCrewListsLineDto>(`${LISTS}/lines/${id}`, body);
/** Every line of the sector, in the order given; 204. */
export const orderAtmCrewLines = (sectorId: string, body: OrderAtmCrewLines): Promise<void> =>
  put<void>(`${LISTS}/sectors/${sectorId}/lines/order`, body);

export const createAtmCrewType = (body: CreateAtmCrewType): Promise<AtmCrewTypeDto> =>
  post<AtmCrewTypeDto>(`${LISTS}/types`, body);
export const updateAtmCrewType = (id: string, body: UpdateAtmCrewType): Promise<AtmCrewTypeDto> =>
  patch<AtmCrewTypeDto>(`${LISTS}/types/${id}`, body);
export const orderAtmCrewTypes = (body: OrderAtmCrewTypes): Promise<void> =>
  put<void>(`${LISTS}/types/order`, body);
