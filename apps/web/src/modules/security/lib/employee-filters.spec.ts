// The three rules the register's filter lists are built on (SEC-1b).
//
// None of them is visible in a render: a list folded wrongly still draws, and a pick that resolves
// to nothing still ticks. So they are checked here, as functions.
import { describe, expect, it } from 'vitest';
import { type OrgUnitOptionDto } from '@ecms/contracts';
import {
  NO_DEPARTMENT_MATCH,
  departmentChoices,
  departmentIdsFor,
  optionsPresent,
} from './employee-filters';

const unit = (id: string, ar: string, over: Partial<OrgUnitOptionDto> = {}): OrgUnitOptionDto =>
  ({
    id,
    code: id.toUpperCase(),
    name: { ar, en: ar },
    parentId: null,
    catalogId: null,
    status: 'active',
    ...over,
  }) as OrgUnitOptionDto;

/** «الصراف الآلى» in two branches and «نقل الأموال» in one — the company's two departments. */
const DEPARTMENTS: OrgUnitOptionDto[] = [
  unit('atm-moh', 'الصراف الآلى', { parentId: 'moh', catalogId: 'cat-atm' }),
  unit('atm-tanta', 'الصراف الآلى', { parentId: 'tanta', catalogId: 'cat-atm' }),
  unit('transport-moh', 'نقل الأموال', { parentId: 'moh', catalogId: 'cat-transport' }),
  // A copy nobody is in: in the catalogue, never offered.
  unit('transport-tanta', 'نقل الأموال', { parentId: 'tanta', catalogId: 'cat-transport' }),
];

describe('the departments a filter offers', () => {
  it('folds the branch copies into one choice per company department', () => {
    // The whole point: «الصراف الآلى» appears ONCE, and the choice carries both copies behind it.
    const choices = departmentChoices(DEPARTMENTS, ['atm-moh', 'atm-tanta', 'transport-moh']);
    expect(choices.map((c) => c.name.ar)).toEqual(['الصراف الآلى', 'نقل الأموال']);
    expect(choices[0]?.ids.sort()).toEqual(['atm-moh', 'atm-tanta']);
    expect(choices[1]?.ids).toEqual(['transport-moh']);
  });

  it('offers only the departments the register actually holds', () => {
    // `transport-tanta` is in the catalogue and in nobody's record, so «نقل الأموال» is offered
    // for the one copy that has people — and a department with no people at all is not offered.
    const choices = departmentChoices(DEPARTMENTS, ['atm-moh']);
    expect(choices.map((c) => c.name.ar)).toEqual(['الصراف الآلى']);
    expect(choices[0]?.ids).toEqual(['atm-moh']);
  });

  it('offers nothing when the register holds nothing', () => {
    expect(departmentChoices(DEPARTMENTS, [])).toEqual([]);
  });

  it('sorts by the Arabic name the screen prints', () => {
    const choices = departmentChoices(DEPARTMENTS, ['transport-moh', 'atm-moh']);
    expect(choices.map((c) => c.name.ar)).toEqual(['الصراف الآلى', 'نقل الأموال']);
  });

  it('keeps an unlinked copy apart from a catalogued one of another name', () => {
    // A department created in a new branch before anybody linked it to the catalogue still has to
    // be pickable; it groups by its own name rather than vanishing or joining the wrong group.
    const withUnlinked = [...DEPARTMENTS, unit('ops-tanta', 'العمليات', { parentId: 'tanta' })];
    const choices = departmentChoices(withUnlinked, ['atm-moh', 'ops-tanta']);
    // Arabic collation, not insertion order: «الصراف» before «العمليات», because ص sorts before ع.
    expect(choices.map((c) => c.name.ar)).toEqual(['الصراف الآلى', 'العمليات']);
  });
});

describe('what a department pick sends', () => {
  it('expands one pick to every branch copy behind it', () => {
    const [atm] = departmentChoices(DEPARTMENTS, ['atm-moh', 'atm-tanta']);
    expect(
      departmentIdsFor(DEPARTMENTS, ['atm-moh', 'atm-tanta'], [atm?.key ?? '']).sort(),
    ).toEqual(['atm-moh', 'atm-tanta']);
  });

  it('sends nothing when nothing is picked — an absent filter narrows nothing', () => {
    expect(departmentIdsFor(DEPARTMENTS, ['atm-moh'], [])).toEqual([]);
  });

  it('sends the sentinel for a pick that resolves to no department at all', () => {
    // A key remembered from a link, whose department has since closed. The register must answer
    // «nobody»; dropping the filter instead would answer with the whole company and read as the
    // screen having ignored what the reader asked for.
    expect(departmentIdsFor(DEPARTMENTS, ['atm-moh'], ['catalog:gone'])).toEqual([
      NO_DEPARTMENT_MATCH,
    ]);
  });

  it('keeps the resolvable picks when one of several is stale', () => {
    const [atm] = departmentChoices(DEPARTMENTS, ['atm-moh']);
    expect(departmentIdsFor(DEPARTMENTS, ['atm-moh'], [atm?.key ?? '', 'catalog:gone'])).toEqual([
      'atm-moh',
    ]);
  });
});

describe('the flat catalogues — branches and job titles', () => {
  const BRANCHES = [unit('tanta', 'طنطا'), unit('moh', 'المهندسين'), unit('asyut', 'أسيوط')];

  it('offers only the ids the register holds, sorted by Arabic name', () => {
    expect(optionsPresent(BRANCHES, ['tanta', 'moh']).map((b) => b.name.ar)).toEqual([
      'المهندسين',
      'طنطا',
    ]);
  });

  it('drops a held id the catalogue cannot name', () => {
    // An unnamed tick is not a filter: the reader would be picking a blank row.
    expect(optionsPresent(BRANCHES, ['tanta', 'ghost']).map((b) => b.id)).toEqual(['tanta']);
  });

  it('offers nothing when the register holds nothing', () => {
    expect(optionsPresent(BRANCHES, [])).toEqual([]);
  });
});
