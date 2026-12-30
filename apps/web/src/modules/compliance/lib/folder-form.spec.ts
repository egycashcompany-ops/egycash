import { describe, expect, it } from 'vitest';
import { type CompliancePersonDto } from '@ecms/contracts';
import { baseNameOf, carryFolderEdits, folderChanges } from './folder-form';

const person = (employeeId: string): CompliancePersonDto => ({
  employeeId,
  code: 'E-1',
  name: 'م',
  jobTitle: null,
  hasActiveAccount: true,
  isEmployed: true,
});

describe('what a folder edit sends', () => {
  const folder = { name: 'العقود', viewers: [person('a'), person('b')], table: null };

  it('is nothing when nothing changed — the list in another order included', () => {
    expect(folderChanges(folder, ' العقود ', ['b', 'a'], null)).toBeNull();
  });

  it('is the new name alone, trimmed', () => {
    expect(folderChanges(folder, ' عقود 2026 ', ['a', 'b'], null)).toEqual({ name: 'عقود 2026' });
  });

  it('is the new list alone, as chosen', () => {
    expect(folderChanges(folder, 'العقود', ['a'], null)).toEqual({ viewerEmployeeIds: ['a'] });
    expect(folderChanges(folder, 'العقود', ['a', 'b', 'c'], null)).toEqual({
      viewerEmployeeIds: ['a', 'b', 'c'],
    });
  });

  it('is whether it opens on a table, when that alone changed — turned off included', () => {
    expect(folderChanges(folder, 'العقود', ['a', 'b'], 'negativeLists')).toEqual({
      table: 'negativeLists',
    });
    expect(
      folderChanges({ ...folder, table: 'negativeLists' }, 'العقود', ['a', 'b'], null),
    ).toEqual({ table: null });
  });
});

describe('a file’s own name', () => {
  it('drops the extension and keeps a name without one', () => {
    expect(baseNameOf('سياسة الالتزام.docx')).toBe('سياسة الالتزام');
    expect(baseNameOf('report.final.pdf')).toBe('report.final');
    expect(baseNameOf('.hidden')).toBe('.hidden');
    expect(baseNameOf('README')).toBe('README');
  });
});

describe('a save refused because the folder was saved elsewhere', () => {
  const opened = { name: 'العقود', viewers: [person('a'), person('b')], table: null };

  it('keeps what this person changed and takes everything else from the folder as it now is', () => {
    // This person added c and renamed it; someone else meanwhile took b off and added d.
    const fresh = { name: 'العقود', viewers: [person('a'), person('d')], table: null };
    const carried = carryFolderEdits(
      opened,
      { name: 'عقود 2026', viewers: [person('a'), person('b'), person('c')], table: null },
      fresh,
    );
    expect(carried.name).toBe('عقود 2026');
    // b stays off — the other save took it away, and this person did not add it back.
    expect(carried.viewers.map((p) => p.employeeId)).toEqual(['a', 'd', 'c']);
  });

  it('takes the new name when this person left the name alone', () => {
    const fresh = { ...opened, name: 'عقود الموردين' };
    expect(carryFolderEdits(opened, opened, fresh).name).toBe('عقود الموردين');
  });

  it('keeps a removal this person made, even of someone the other save kept', () => {
    const fresh = { name: 'العقود', viewers: [person('a'), person('b'), person('e')], table: null };
    const carried = carryFolderEdits(opened, { ...opened, viewers: [person('a')] }, fresh);
    expect(carried.viewers.map((p) => p.employeeId)).toEqual(['a', 'e']);
  });

  it('keeps the table as the other save left it, unless this person changed it', () => {
    const fresh = { ...opened, table: 'negativeLists' as const };
    expect(carryFolderEdits(opened, opened, fresh).table).toBe('negativeLists');
    expect(carryFolderEdits(fresh, { ...fresh, table: null }, fresh).table).toBeNull();
  });
});
