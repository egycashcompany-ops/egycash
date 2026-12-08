// «بيانات الموظفين»'s filter lists — what each one offers, and what a pick sends (SEC-1b).
//
// Pure functions, apart from the screen, because all three carry a rule somebody has to be able to
// check without rendering anything:
//
//   · A FILTER OFFERS ONLY WHAT THE REGISTER HOLDS. «على حسب بياناته اللي موجودة في الجدول» (the
//     owner, 2026-12-08). A list carrying a qualification nobody has is a list whose every other
//     pick empties the table, and the reader learns to distrust it rather than to read it.
//   · A DEPARTMENT IS THE COMPANY'S, NOT ONE BRANCH'S COPY OF IT. «الصراف الآلى» exists as a
//     separate record in each of the seven branches; a list by id would print the same name seven
//     times, and a reader picking the second one would be filtering to a branch they did not
//     choose. So the choices fold by group key — the same key HR's register folds by — and a pick
//     sends every copy behind it.
//   · A PICK THAT NO LONGER RESOLVES ASKS FOR NOBODY. A remembered department key whose
//     department has since closed must return an empty table, never silently drop the filter and
//     return everybody: the second one looks like the screen ignored what the reader asked for.
import { orgUnitGroupKeys, type LocalizedString, type OrgUnitOptionDto } from '@ecms/contracts';

/** One list entry: a company department, standing for every branch copy of it. */
export interface DepartmentChoice {
  key: string;
  name: LocalizedString;
  ids: string[];
}

/**
 * An id no record carries, for a key that resolves to nothing.
 *
 * The register answers «nobody» for it, which is the honest reading of a filter asking for a
 * department that is not there any more. The administration register uses the same sentinel for
 * the same reason.
 */
export const NO_DEPARTMENT_MATCH = '000000000000000000000000';

/**
 * The departments the register's people are actually in, folded to one entry per company
 * department and sorted by the Arabic name the screen prints.
 *
 * `present` is the ids the server says are held; `departments` is the whole catalogue, including
 * the branch copies nobody is in — both are needed, because the grouping answer depends on the
 * WHOLE population (an unlinked «العمليات» joins the catalogue group only when one is present), so
 * the keys are computed over everything and only then narrowed to what is held.
 */
export const departmentChoices = (
  departments: readonly OrgUnitOptionDto[],
  present: readonly string[],
): DepartmentChoice[] => {
  const keys = orgUnitGroupKeys(departments);
  const held = new Set(present);
  const choices = new Map<string, DepartmentChoice>();
  for (const unit of departments) {
    if (!held.has(unit.id)) continue;
    const key = keys.get(unit.id) ?? `unit:${unit.id}`;
    const choice = choices.get(key);
    if (choice === undefined) choices.set(key, { key, name: unit.name, ids: [unit.id] });
    else choice.ids.push(unit.id);
  }
  return [...choices.values()].sort((a, b) => a.name.ar.localeCompare(b.name.ar, 'ar'));
};

/**
 * The ids a query carries for the chosen department keys — every branch copy of each.
 *
 * Nothing chosen sends nothing (the filter is absent, so it narrows nothing). Keys that resolve to
 * no id at all send the sentinel, so the answer is «nobody» rather than «everybody».
 */
export const departmentIdsFor = (
  departments: readonly OrgUnitOptionDto[],
  present: readonly string[],
  chosen: readonly string[],
): string[] => {
  if (chosen.length === 0) return [];
  const byKey = new Map(departmentChoices(departments, present).map((c) => [c.key, c.ids]));
  const ids = chosen.flatMap((key) => byKey.get(key) ?? []);
  return ids.length === 0 ? [NO_DEPARTMENT_MATCH] : ids;
};

/**
 * A catalogue narrowed to the ids the register holds, sorted by the Arabic name on screen.
 *
 * Branches and job titles need no folding — one record each, company-wide — so they only need
 * narrowing and ordering. A held id the catalogue does not contain is dropped rather than shown
 * as a blank row: the screen cannot name it, and an unnamed tick is not a filter.
 */
export const optionsPresent = (
  catalogue: readonly OrgUnitOptionDto[],
  present: readonly string[],
): OrgUnitOptionDto[] => {
  const held = new Set(present);
  return catalogue
    .filter((unit) => held.has(unit.id))
    .sort((a, b) => a.name.ar.localeCompare(b.name.ar, 'ar'));
};
