// Which HR department is the ATM department, by its NAME — and ATM's whole staff list — pure, so
// two modules can ask them without importing each other (docs/12-planning/atm-crew-board.md §5.5,
// §16).
//
// `isAtmDepartmentName` MOVED UNCHANGED from `apps/api/src/modules/atm/leaders/leader-list.ts`, which
// re-exports it: the ATM leader list draws its names from the ATM department when nothing is ticked
// on /atm/settings. Since S8 the list's whole resolution lives here too (`atmStaffDepartments`): the
// ATM side offers its people and every cash-transfer crew screen leaves the same people out, on the
// configured path and the unconfigured one alike. Operations imports nothing of ATM, so it lives here.
//
// The legacy list was every working employee of the department NAMED «الصراف الالى»
// (contad_app.js:1110-1112). The test reads the name the way an Arabic typist writes it: «الصراف
// الآلي», «الصراف الالى», «الصرافات الآلية», «إدارة الصراف الآلي», or ATM in English.
import { type LocalizedString } from '../common/index.js';
// `import type`: only the word for where the list came from — no runtime edge to atm-settings.ts.
import type { AtmLeaderDepartmentsSource } from './atm-settings.js';

/** Diacritics and tatweel dropped, the hamza forms, final ya and ta marbuta folded. */
const foldArabic = (value: string): string =>
  value
    .toLowerCase()
    .replace(/[ً-ْٰـ]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/\s+/g, ' ')
    .trim();

/** «صراف آلي», «الصراف الآلي», «الصرافات الآلية» — folded. */
const ARABIC_ATM = /صراف(?:ات)?\s+(?:ال)?الي/;
/** «ATM», «ATMs», «Automated Teller …» — a whole word, so «Treatment» is not one. */
const ENGLISH_ATM = /\bATMs?\b|\bautomated\s+teller/i;

/** Is this department the ATM department, by its name — in either language? */
export const isAtmDepartmentName = (name: LocalizedString): boolean =>
  ARABIC_ATM.test(foldArabic(name.ar)) ||
  ARABIC_ATM.test(foldArabic(name.en)) ||
  ENGLISH_ATM.test(name.en) ||
  ENGLISH_ATM.test(name.ar);

/**
 * ATM's staff list — the HR departments whose people are ATM's (docs/12-planning/atm-crew-board.md
 * §16, S8): the units ticked on /atm/settings «موظفو الصراف الآلي — قائمة القائد»
 * (`atm.maintenanceLeaderDepartmentIds`) exactly as saved, or — none ticked — every ACTIVE department
 * whose name `isAtmDepartmentName` reads as ATM. The ATM board, «القادة والأخصائيون» and the leader
 * pickers offer these people (`AtmLeadersService.source()`); every cash-transfer crew screen takes
 * the same people away. The owner, 2026-12-01: «ميبقاش ف اوبشن ان نقل اموال تظهرلها اى حاجة منatm
 * والعكس» — so both sides call THIS function, and one list cannot drift into two.
 *
 * Pure: the caller reads the setting and the active departments (`departmentService.options()`).
 */
export interface AtmStaffDepartments {
  /** The departments the list is drawn from now. */
  effectiveIds: string[];
  source: AtmLeaderDepartmentsSource;
}

export const atmStaffDepartments = (
  configuredIds: readonly string[],
  activeDepartments: readonly { id: string; name: LocalizedString }[],
): AtmStaffDepartments => {
  if (configuredIds.length > 0) return { effectiveIds: [...configuredIds], source: 'configured' };
  const byName = activeDepartments
    .filter((unit) => isAtmDepartmentName(unit.name))
    .map((unit) => unit.id);
  return { effectiveIds: byName, source: byName.length > 0 ? 'byName' : 'none' };
};
