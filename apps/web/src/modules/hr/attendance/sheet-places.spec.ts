import { describe, expect, it } from 'vitest';
import type { OrgUnitOptionDto } from '@ecms/contracts';
import { carrySections, isPicked, sectionChoicesOf, sectionsWithin } from './sheet-places';

const unit = (id: string, name: string, parentId: string | null = null): OrgUnitOptionDto => ({
  id,
  code: id.toUpperCase(),
  name: { ar: name, en: name },
  parentId,
  catalogId: parentId === null ? null : `cat-${name}`,
});

const DEPARTMENTS = [unit('ops-n', 'Operations', 'north'), unit('ops-s', 'Operations', 'south')];
// Security in both branches, Drivers in the north only.
const SECTIONS = [
  unit('sec-n', 'Security', 'ops-n'),
  unit('sec-s', 'Security', 'ops-s'),
  unit('drv-n', 'Drivers', 'ops-n'),
];
const choices = (branchIds: string[]) => sectionChoicesOf(SECTIONS, DEPARTMENTS, branchIds);

describe('the section choices follow the branches', () => {
  it('fold one section’s branch copies into one choice', () => {
    expect(choices([]).map((s) => [s.name.en, s.ids])).toEqual([
      ['Drivers', ['drv-n']],
      ['Security', ['sec-n', 'sec-s']],
    ]);
  });

  it('offer only what the chosen branches have', () => {
    expect(choices(['south']).map((s) => s.ids)).toEqual([['sec-s']]);
  });

  it('are on when any branch copy is picked', () => {
    expect(choices([]).map((s) => isPicked(s, ['sec-s']))).toEqual([false, true]);
  });

  it('carry a pick to the new branches and drop one they do not have', () => {
    const picked = ['sec-n', 'drv-n'];
    expect(carrySections(picked, choices(['north']), choices(['south']))).toEqual(['sec-s']);
    expect(carrySections(['sec-s'], choices(['south']), choices([]))).toEqual(['sec-n', 'sec-s']);
  });
});

describe('sections from an address', () => {
  it('drop those of a branch the page is not showing', () => {
    expect(sectionsWithin(['sec-n', 'sec-s'], SECTIONS, DEPARTMENTS, ['south'])).toEqual(['sec-s']);
    expect(sectionsWithin(['sec-n', 'sec-s'], SECTIONS, DEPARTMENTS, [])).toHaveLength(2);
  });

  it('are kept while the lists are loading', () => {
    expect(sectionsWithin(['sec-n'], [], [], ['south'])).toEqual(['sec-n']);
  });
});
