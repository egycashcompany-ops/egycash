import { describe, expect, it } from 'vitest';
import type { OrgUnitOptionDto } from '@ecms/contracts';
import { pickPlaces, placeChoices, placeNames, placesWithin, type Places } from './sheet-places';

const unit = (id: string, name: string, parentId: string | null = null): OrgUnitOptionDto => ({
  id,
  code: id.toUpperCase(),
  name: { ar: name, en: name },
  parentId,
  catalogId: parentId === null ? null : `cat-${name}`,
});

// Operations and its Security in both branches; Drivers and the Vault in the north only.
const UNITS = {
  departments: [
    unit('ops-n', 'Operations', 'north'),
    unit('ops-s', 'Operations', 'south'),
    unit('vault-n', 'Vault', 'north'),
  ],
  sections: [
    unit('sec-n', 'Security', 'ops-n'),
    unit('sec-s', 'Security', 'ops-s'),
    unit('drv-n', 'Drivers', 'ops-n'),
    unit('count-n', 'Counting', 'vault-n'),
  ],
  reach: null,
};
const at = (over: Partial<Places> = {}): Places => ({
  branchIds: [],
  departmentIds: [],
  sectionIds: [],
  ...over,
});
const choices = (over: Partial<Places> = {}) => {
  const { departments, sections } = placeChoices(at(over), UNITS);
  return {
    departments: departments.map((d) => d.ids),
    sections: sections.map((s) => s.ids),
  };
};

describe('the choices follow what is picked above them', () => {
  it('fold the branch copies of one department or section into one choice', () => {
    expect(choices()).toEqual({
      departments: [['ops-n', 'ops-s'], ['vault-n']],
      sections: [['count-n'], ['drv-n'], ['sec-n', 'sec-s']],
    });
  });

  it('offer only what the picked branches and departments have', () => {
    expect(choices({ branchIds: ['south'] })).toEqual({
      departments: [['ops-s']],
      sections: [['sec-s']],
    });
    expect(choices({ departmentIds: ['vault-n'] }).sections).toEqual([['count-n']]);
  });

  it('offer only the branches the reader is shown', () => {
    expect(placeChoices(at(), { ...UNITS, reach: ['south'] }).departments[0]?.ids).toEqual([
      'ops-s',
    ]);
  });
});

describe('a pick after the one above it changed', () => {
  const picked = at({
    branchIds: ['north'],
    departmentIds: ['ops-n', 'vault-n'],
    sectionIds: ['sec-n', 'drv-n'],
  });

  it('is carried to the new branches, and dropped where they do not have it', () => {
    expect(pickPlaces(picked, { branchIds: ['south'] }, UNITS)).toEqual(
      at({ branchIds: ['south'], departmentIds: ['ops-s'], sectionIds: ['sec-s'] }),
    );
  });

  it('drops the sections of a department no longer picked, and leaves the branches', () => {
    expect(pickPlaces(picked, { departmentIds: ['vault-n'] }, UNITS)).toEqual(
      at({ branchIds: ['north'], departmentIds: ['vault-n'] }),
    );
  });
});

describe('the picks of an address', () => {
  const asked = at({
    branchIds: ['south'],
    departmentIds: ['ops-n', 'ops-s'],
    sectionIds: ['sec-n', 'sec-s'],
  });

  it('drop those of a branch the page is not showing', () => {
    expect(placesWithin(asked, UNITS)).toEqual(
      at({ branchIds: ['south'], departmentIds: ['ops-s'], sectionIds: ['sec-s'] }),
    );
    expect(placesWithin({ ...asked, branchIds: [] }, UNITS).sectionIds).toHaveLength(2);
  });

  it('are kept while the lists are loading', () => {
    expect(placesWithin(asked, { departments: [], sections: [], reach: null })).toEqual(asked);
  });
});

it('names the places a report is of', () => {
  const names = (branches: string[], over: Partial<Places>) =>
    placeNames(branches, at(over), placeChoices(at(over), UNITS), (u) => u.name.en, {
      branches: 'All branches',
      departments: 'All departments',
    });
  expect(names([], {})).toEqual(['All branches', 'All departments']);
  expect(names(['North'], { departmentIds: ['ops-n'] })).toEqual(['North', 'Operations']);
  expect(names(['North'], { sectionIds: ['drv-n'] })).toEqual(['North', 'Drivers']);
});
