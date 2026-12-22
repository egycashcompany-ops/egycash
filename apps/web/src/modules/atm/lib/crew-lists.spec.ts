// «القطاعات والخطوط» — the page's rules apart from its drawing (docs/12-planning/atm-crew-lists.md
// §6.1). Every id and name below is invented.
import { describe, expect, it } from 'vitest';
import {
  ATM_CREW_LINES_PER_ADD,
  OPERATIONS_DIRECTION_MAX_LENGTH,
  type AtmCrewListsDto,
  type AtmCrewListsSectorDto,
} from '@ecms/contracts';
import { pastedLines, sectorGroups } from './crew-lists';

const sector = (id: string, branchId: string | null): AtmCrewListsSectorDto => ({
  id,
  branchId,
  name: id,
  nameEn: null,
  isActive: true,
  version: 0,
  lines: [],
});
const branch = (id: string, canManage = true) => ({ id, name: { ar: id, en: id }, canManage });
const LISTS: AtmCrewListsDto = {
  branches: [branch('b'), branch('a', false), branch('empty')],
  sectors: [sector('a1', 'a'), sector('old', null), sector('b1', 'b'), sector('b2', 'b')],
  types: [],
  canManageCompany: false,
};

describe('sectorGroups', () => {
  const shown = (branchId: string | null) =>
    sectorGroups(LISTS, branchId).map((group) => [
      group.branch?.id ?? null,
      group.sectors.map((s) => s.id),
      group.canManage,
    ]);

  it('the sectors no branch owns first, then each branch’s in the branches’ order', () => {
    expect(shown(null)).toEqual([
      [null, ['old'], false],
      ['b', ['b1', 'b2'], true],
      ['a', ['a1'], false],
    ]);
  });

  it('one branch: its own, and those every branch is offered', () => {
    expect(shown('a')).toEqual([
      [null, ['old'], false],
      ['a', ['a1'], false],
    ]);
    expect(shown('empty')).toEqual([[null, ['old'], false]]);
  });
});

describe('pastedLines — a column of a sheet', () => {
  it('one name a row, tidied; a blank row, or one naming nothing, is no line', () => {
    expect(pastedLines(' خط أول \r\n\n  خط   ثان\n—\n').names).toEqual(['خط أول', 'خط ثان']);
    expect(pastedLines('')).toEqual({ names: [], problem: null });
  });

  it('a cell with a break or a quote inside it is one line, as Excel copies it', () => {
    expect(pastedLines('خط أول\r\n"خط ثان\nوثالث"\r\nخط رابع\r\n').names).toEqual([
      'خط أول',
      'خط ثان وثالث',
      'خط رابع',
    ]);
    expect(pastedLines('"خط ""أ"""').names).toEqual(['خط "أ"']);
    // A quote typed inside a name is no cell's.
    expect(pastedLines('خط "أ" شمال\nخط ب').names).toEqual(['خط "أ" شمال', 'خط ب']);
  });

  it('two columns are not joined; empty cells beside the one column are no column', () => {
    expect(pastedLines('1\tخط أول\n2\tخط ثان').problem).toBe('columns');
    expect(pastedLines('\tخط أول\t\n\tخط ثان\t')).toEqual({
      names: ['خط أول', 'خط ثان'],
      problem: null,
    });
  });

  it('says why it cannot be sent: too many at once, or a name too long', () => {
    const many = (n: number) => Array.from({ length: n }, (_, i) => `خط ${i + 1}`).join('\n');
    expect(pastedLines(many(ATM_CREW_LINES_PER_ADD)).problem).toBeNull();
    expect(pastedLines(many(ATM_CREW_LINES_PER_ADD + 1)).problem).toBe('tooMany');
    expect(pastedLines('س'.repeat(OPERATIONS_DIRECTION_MAX_LENGTH + 1)).problem).toBe('tooLong');
  });
});
