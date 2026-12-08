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
// S8): `atmStaffDepartmentIds`, the departments whose people are ATM's. The owner, 2026-12-01: «انا
// اصلا عاوز ميبقاش ف اوبشن ان نقل اموال تظهرلها اى حاجة منatm والعكس». It is ATM's OWN list — the
// one its board, «القادة والأخصائيون» and the leader pickers offer — resolved by the same pure
// function (`atmStaffDepartments`, `@ecms/contracts`), so the two sides cannot drift: a department
// ticked on «إدارات العمليات» AND on ATM's card is ATM's, on the configured path and the fallback
// alike. ATM's setting is read through `platform/settings` by its contracts key — nothing of ATM is
// imported — and, with ATM not loaded, the key is undeclared and the name rule answers alone.
import { AtmSettingKeys, atmStaffDepartments, expandOrgUnitSelection } from '@ecms/contracts';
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

/**
 * S8 — ATM's staff list as the ATM board reads it: `atm.maintenanceLeaderDepartmentIds` as saved,
 * or — none ticked — every ACTIVE department named for ATM (`isAtmDepartmentName`). With the ATM
 * module not loaded its setting is not declared (`isSettingDeclared`), and the name rule answers.
 * Read once per request by the board, the pool and each save that names a person.
 */
export const atmStaffDepartmentIds = async (): Promise<ReadonlySet<string>> => {
  const key = AtmSettingKeys.MaintenanceLeaderDepartmentIds;
  const configured = isSettingDeclared(key)
    ? await settingsService.resolve<string[]>(key, ORG_SUBJECT)
    : [];
  const active = await departmentService.options();
  return new Set(atmStaffDepartments(configured, active).effectiveIds);
};

/** Is this HR placement in ATM's staff list? A person with no department is not. */
export const isAtmPerson = (
  atmStaff: ReadonlySet<string>,
  departmentId: string | null | undefined,
): boolean => departmentId != null && atmStaff.has(departmentId);
