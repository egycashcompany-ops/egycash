// Which org units the operations crew is drawn from — the saved setting, read as COMPANY departments.
//
// `operations.crewDepartmentIds` holds department (org-unit) ids, and a department is one unit per
// branch. Read literally, ticking «نقل الأموال» in one branch left the other six branches' «نقل
// الأموال» out, and a branch that opened later was out until somebody found the card again. The
// owner: «القائمة دي كانت معمولة لما كان في مشكلة في الإدارات، وأنت عامل تكرار إدارات … على حسب
// الفروع. فإحنا عايزين نعدل الموضوع ده».
//
// So a saved id now stands for the company department it is a branch copy of: every ACTIVE unit of
// the same catalog entry (or, never linked, of the same folded name — `orgUnitGroupKeys`) is crew,
// today's branches and any branch that adds the department tomorrow. The stored value did not
// change shape, which is why nothing had to be migrated: every id saved before still selects at
// least what it selected then, and widens only to the same department elsewhere.
//
// Two reads of the options, because the option DTO carries no status: the inactive units are the
// POPULATION (a saved id of a unit deactivated since still says which department was meant), the
// active ones are what the department widens to.
//
// And the one ATM fact every cash-transfer crew screen asks (docs/12-planning/atm-crew-board.md §16,
// S8; §21, RT-15): `readAtmStaff`, who is ATM's people. The owner, 2026-12-01: «انا اصلا عاوز
// ميبقاش ف اوبشن ان نقل اموال تظهرلها اى حاجة منatm والعكس». It is ATM's OWN answer — the
// departments its leader pickers offer, and since §21 the job titles ticked as its crew — resolved by
// the same pure functions (`atmStaffDepartments`, `atmCrewStaff`, `isAtmStaffPlacement`,
// `@ecms/contracts`), so the two sides cannot drift: a department ticked on «إدارات العمليات» AND on
// ATM's card is ATM's, and so is the holder of a ticked ATM title in a cash-transfer department. The
// UNION of the two axes: nobody S8 took away before §21 comes back. ATM's two settings are read
// through `platform/settings` by their contracts keys — nothing of ATM is imported — each only once
// `isSettingDeclared` says it exists: with ATM not loaded neither is, the name rule answers alone and
// no title counts.
import {
  AtmSettingKeys,
  atmCrewStaff,
  atmStaffDepartments,
  expandOrgUnitSelection,
  isAtmStaffPlacement,
  type AtmCrewStaff,
} from '@ecms/contracts';
import { departmentService } from '../../../platform/organization';
import { isSettingDeclared, settingsService } from '../../../platform/settings';

/** Organization scope, as ATM reads its own setting (`AtmLeadersService.source()`). */
const ORG_SUBJECT = { userId: null, branchId: null };

/** The saved ids, widened to their departments in every active branch; `[]` for none saved. */
export const resolveCrewDepartmentIds = async (configured: readonly string[]): Promise<string[]> => {
  if (configured.length === 0) return [];
  const [active, population] = await Promise.all([
    departmentService.options(),
    departmentService.options({ includeInactive: true }),
  ]);
  return expandOrgUnitSelection(configured, population, active);
};

/** An ATM setting by its contracts key, or `[]` while ATM (or the key) is not loaded. */
const readAtmIds = async (key: string): Promise<string[]> =>
  isSettingDeclared(key) ? settingsService.resolve<string[]>(key, ORG_SUBJECT) : [];

/**
 * S8 — ATM's staff as the ATM side reads it: the departments of `atm.maintenanceLeaderDepartmentIds`
 * as saved, or — none ticked — every ACTIVE department named for ATM (`isAtmDepartmentName`), and
 * the job titles of `atm.crewJobTitleIds` (§21, RT-15). Each key is read only once declared
 * (`isSettingDeclared`): with ATM not loaded the name rule answers and no title counts. Read once per
 * request by the board, the pool and each save that names a person.
 */
export const readAtmStaff = async (): Promise<AtmCrewStaff> => {
  const departmentIds = await readAtmIds(AtmSettingKeys.MaintenanceLeaderDepartmentIds);
  const jobTitleIds = await readAtmIds(AtmSettingKeys.CrewJobTitleIds);
  const active = await departmentService.options();
  return atmCrewStaff(jobTitleIds, atmStaffDepartments(departmentIds, active));
};

/**
 * Is this HR placement ATM's — his department on the staff list, or his job title ticked as ATM's
 * crew? A person with neither is not.
 */
export const isAtmPerson = (
  atmStaff: AtmCrewStaff,
  placement: { departmentId: string | null | undefined; jobTitleId: string | null | undefined },
): boolean =>
  isAtmStaffPlacement(atmStaff, {
    departmentId: placement.departmentId,
    jobTitleId: placement.jobTitleId,
  });
