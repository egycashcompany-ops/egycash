// What an attendance export is called on disk — the owner's naming rule, as arithmetic over
// strings. It matters more than it looks: HR will have a folder of these, and a file whose name
// does not say which day and which branch it is about has to be opened to be identified.
import { describe, expect, it } from 'vitest';
import type { OrgUnitOptionDto } from '@ecms/contracts';
import { exportedBranches, exportFileName, soleBranchName } from './export-name';

const branch = (id: string, ar: string, en: string): OrgUnitOptionDto => ({
  id,
  code: id.toUpperCase(),
  name: { ar, en },
  parentId: null,
  catalogId: null,
});

const BRANCHES = [
  branch('b-1', 'المهندسين', 'Mohandessin'),
  branch('b-2', 'مدينة نصر', 'Nasr City'),
];

describe('the file name', () => {
  it('names one day by its date', () => {
    expect(exportFileName('2026-11-18', '2026-11-18')).toBe('attendance-2026-11-18.csv');
  });

  it('names a range by both ends', () => {
    expect(exportFileName('2026-11-01', '2026-11-18')).toBe('attendance-2026-11-01_2026-11-18.csv');
  });

  it('appends the branch when one is filtered, in the reader‘s language', () => {
    expect(exportFileName('2026-11-18', '2026-11-18', 'المهندسين')).toBe(
      'attendance-2026-11-18-المهندسين.csv',
    );
    expect(exportFileName('2026-11-18', '2026-11-18', 'Mohandessin')).toBe(
      'attendance-2026-11-18-Mohandessin.csv',
    );
  });

  it('turns a multi-word name into one hyphenated token', () => {
    expect(exportFileName('2026-11-18', '2026-11-18', 'مدينة نصر')).toBe(
      'attendance-2026-11-18-مدينة-نصر.csv',
    );
  });

  it('strips what a file system would refuse, rather than producing a name that cannot be saved', () => {
    // A branch named with a slash would otherwise make the browser write into a directory that
    // does not exist, and the download would fail with nothing to explain it.
    expect(exportFileName('2026-11-18', '2026-11-18', 'أ/ب:ج')).toBe('attendance-2026-11-18-أ-ب-ج.csv');
  });

  it('appends nothing when there is nothing to append', () => {
    expect(exportFileName('2026-11-18', '2026-11-18', undefined)).toBe('attendance-2026-11-18.csv');
    expect(exportFileName('2026-11-18', '2026-11-18', '')).toBe('attendance-2026-11-18.csv');
  });
});

describe('the branch in the name', () => {
  it('is the one filtered, when exactly one is', () => {
    expect(soleBranchName(['b-1'], BRANCHES, 'ar')).toBe('المهندسين');
    expect(soleBranchName(['b-1'], BRANCHES, 'en')).toBe('Mohandessin');
  });

  it('is nothing when every branch is in the file, or several are', () => {
    // Naming a file after one of two branches would be a lie about what is inside it.
    expect(soleBranchName([], BRANCHES, 'ar')).toBeUndefined();
    expect(soleBranchName(['b-1', 'b-2'], BRANCHES, 'ar')).toBeUndefined();
  });

  it('is nothing when the options have not loaded, or name a branch that is gone', () => {
    expect(soleBranchName(['b-1'], undefined, 'ar')).toBeUndefined();
    expect(soleBranchName(['b-9'], BRANCHES, 'ar')).toBeUndefined();
  });
});

describe('the branches the file holds', () => {
  const company = { scope: 'organization', active: 'b-1', reach: [] } as const;

  it('are the page‘s filter while the command bar shows every branch', () => {
    expect(exportedBranches([], { ...company, active: null })).toEqual([]);
    expect(exportedBranches(['b-1', 'b-2'], { ...company, active: null })).toEqual(['b-1', 'b-2']);
  });

  it('are the command bar‘s branch alone once one is chosen, filtered on the page or not', () => {
    // The server cuts the export to it: a file with no branch in its name would read as the
    // whole company's.
    expect(exportedBranches([], company)).toEqual(['b-1']);
    expect(exportedBranches(['b-1', 'b-2'], company)).toEqual(['b-1']);
  });

  it('are the filter still when it leaves the chosen branch out', () => {
    expect(exportedBranches(['b-2'], company)).toEqual(['b-2']);
  });

  it('follow the choice for a reader of several branches, and ignore one outside their reach', () => {
    for (const scope of ['branch', 'department'] as const) {
      const reached = { scope, active: 'b-1', reach: ['b-1', 'b-2'] };
      expect(exportedBranches([], reached)).toEqual(['b-1']);
      expect(exportedBranches([], { scope, active: 'b-1', reach: ['b-2'] })).toEqual([]);
    }
    // The server narrows no «own» or section grant by it.
    expect(exportedBranches([], { scope: 'own', active: 'b-1', reach: ['b-1'] })).toEqual([]);
    expect(exportedBranches([], { scope: 'section', active: 'b-1', reach: ['b-1'] })).toEqual([]);
  });
});
