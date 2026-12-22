// «الاتجاه» from the lines of «القطاع» on the boards' draft (docs/12-planning/atm-crew-lists.md §6.2).
// Every id and name below is invented.
import { describe, expect, it } from 'vitest';
import { atmLineKey, type AtmCrewSectorDto } from '@ecms/contracts';
import {
  atmSwapModel,
  directionUnder,
  heldLineId,
  keptDirection,
  lineGroups,
  pairFieldMayGo,
  searchLines,
  withHeldSectors,
} from './atm-crew-lines';
import { type AtmPlanRow } from './atm-crew-plan';

const sector = (
  id: string,
  lines: [name: string, isActive?: boolean, ...former: string[]][],
  isActive = true,
): AtmCrewSectorDto => ({
  id,
  name: `قطاع ${id}`,
  nameEn: null,
  isActive,
  lines: lines.map(([name, active = true, ...former], at) => ({
    id: `${id}-${at}`,
    name,
    isActive: active,
    formerKeys: former.map(atmLineKey),
  })),
});
const ONE = sector('one', [['خط أول'], ['خط ثان'], ['خط واقف', false]]);
const TWO = sector('two', [['أول'], ['خط ثالث']]);
const BARE = sector('bare', []);
const BARE_TOO = sector('bare2', []);
const AWAY = sector('away', [['خط بعيد']], false);
const ALL = [ONE, TWO, BARE, BARE_TOO, AWAY];
const row = (sectorId: string | null, direction: string | null) => ({ sectorId, direction });

describe('a new sector and the direction the row had', () => {
  it.each<[string | null, string | null, string | null, string | null, string]>([
    ['one', 'خط ثان', 'two', null, 'a line of another sector'],
    ['one', 'خط أول', 'two', 'أول', 'the same name there, as that sector spells it'],
    ['one', 'خط أول', 'bare', null, 'a sector with no line'],
    ['one', 'خط أول', null, null, '«بدون قطاع»'],
    ['bare', 'اتجاه مكتوب', 'bare2', 'اتجاه مكتوب', 'neither has lines'],
    ['bare', 'اتجاه مكتوب', null, 'اتجاه مكتوب', 'neither has lines — no sector'],
    [null, 'اتجاه مكتوب', 'one', null, 'a typed text that is no line'],
    [null, 'أول', 'one', 'خط أول', 'a typed text that is one'],
    [null, 'واقف', 'one', null, 'a stopped line'],
    [null, null, 'one', null, 'nothing'],
  ])('%s «%s» → %s: %s (%s)', (from, direction, to, kept) => {
    expect(directionUnder(ALL, row(from, direction), to)).toBe(kept);
  });
});

describe('what the box offers', () => {
  const names = (groups: ReturnType<typeof lineGroups>) =>
    groups?.map((group) => [group.sector.id, group.lines.map((line) => line.name)]);

  it('the sector’s active lines; for a sector without one, the areas’ box', () => {
    expect(names(lineGroups(ALL, 'one'))).toEqual([['one', ['خط أول', 'خط ثان']]]);
    expect(lineGroups(ALL, 'bare')).toBeNull();
    // A sector no longer offered still gives its row a line to move to.
    expect(names(lineGroups(ALL, 'away'))).toEqual([['away', ['خط بعيد']]]);
    // Every line stopped: still a line's box, with nothing to choose — never free text.
    expect(names(lineGroups([sector('s', [['خط', false]])], 's'))).toEqual([['s', []]]);
  });

  it('with no sector: every offered sector’s lines under its name, or the areas’ box', () => {
    expect(names(lineGroups(ALL, null))).toEqual([
      ['one', ['خط أول', 'خط ثان']],
      ['two', ['أول', 'خط ثالث']],
    ]);
    expect(lineGroups([BARE, AWAY], null)).toBeNull();
  });

  it('a search folds as an Arabic typist writes, and drops a sector it leaves empty', () => {
    const groups = lineGroups(ALL, null) ?? [];
    expect(names(searchLines(groups, 'اول'))).toEqual([
      ['one', ['خط أول']],
      ['two', ['أول']],
    ]);
    expect(names(searchLines(groups, 'ثالث'))).toEqual([['two', ['خط ثالث']]]);
    expect(searchLines(groups, 'لا شيء')).toEqual([]);
  });

  it('a held direction the list no longer offers is marked, and why', () => {
    expect(keptDirection(ALL, row('one', 'خط أول'))).toBeNull();
    expect(keptDirection(ALL, row('one', 'خط واقف'))).toBe('stopped');
    expect(keptDirection(ALL, row('one', 'اتجاه قديم'))).toBe('notALine');
    expect(keptDirection(ALL, row('bare', 'اتجاه قديم'))).toBeNull();
    expect(keptDirection(ALL, row(null, 'اتجاه قديم'))).toBeNull();
  });
});

describe('a line by a name it had before', () => {
  const RENAMED = sector('renamed', [['خط جديد', true, 'خط قديم'], ['خط آخر']]);
  it('is that line: nothing to mark, chosen in the list, kept under a sector that knows it', () => {
    expect(keptDirection([RENAMED], row('renamed', 'خط قديم'))).toBeNull();
    expect(heldLineId([RENAMED], row('renamed', 'خط قديم'))).toBe('renamed-0');
    expect(heldLineId([RENAMED], row('renamed', 'لا شيء'))).toBeNull();
    expect(directionUnder([BARE, RENAMED], row('bare', 'قديم'), 'renamed')).toBe('خط جديد');
    const from = { sectorId: 'renamed', direction: 'خط قديم' } as AtmPlanRow;
    expect(pairFieldMayGo([RENAMED], 'direction', from, undefined)).toBe(true);
  });
});

describe('a sector a draft row holds and the next answer drops', () => {
  const seen = new Map(ALL.map((known) => [known.id, known]));
  it('is kept as last answered, and not offered; the answer itself while nothing is missing', () => {
    const answered = [TWO, BARE];
    expect(withHeldSectors(answered, [row('two', null), row(null, null)], seen)).toBe(answered);
    const kept = withHeldSectors(answered, [row('one', 'خط أول'), row('one', null)], seen);
    expect(kept.map((known) => [known.id, known.isActive])).toEqual([
      ['two', true],
      ['bare', true],
      ['one', false],
    ]);
    // Its lines are still its lines, and the swap keeps the pair where the save would refuse it.
    expect(lineGroups(kept, 'one')?.[0]?.lines).toHaveLength(2);
    // One never seen here stays unknown.
    expect(withHeldSectors(answered, [row('never', null)], seen)).toEqual(answered);
  });
});

describe('the swap', () => {
  const plan = (sectorId: string | null, direction: string | null) =>
    row(sectorId, direction) as AtmPlanRow;

  it('binds «القطاع» to «الاتجاه» once either row’s sector has lines', () => {
    const { bound } = atmSwapModel(ALL);
    expect(bound?.(plan('bare', 'أ'), plan(null, 'ب'))).toEqual([]);
    expect(bound?.(plan('bare', 'أ'), plan('one', null))).toEqual(['sectorId', 'direction']);
    // A sector the board does not know: its lines cannot be told, so its pair is not split.
    expect(bound?.(plan('bare', 'أ'), plan('unknown', null))).toEqual(['sectorId', 'direction']);
  });

  it('gives what the save takes: offered, or what the receiving row was saved with', () => {
    const may = (field: 'sectorId' | 'direction', from: AtmPlanRow, saved?: AtmPlanRow) =>
      pairFieldMayGo(ALL, field, from, saved);
    expect(may('sectorId', plan('one', 'خط أول'))).toBe(true);
    expect(may('direction', plan('one', 'خط أول'))).toBe(true);
    expect(may('direction', plan('one', 'خط واقف'))).toBe(false);
    expect(may('direction', plan('one', 'خط واقف'), plan('one', 'خط واقف'))).toBe(true);
    expect(may('direction', plan('one', 'خط واقف'), plan('two', 'خط واقف'))).toBe(false);
    expect(may('direction', plan('bare', 'اتجاه مكتوب'))).toBe(true);
    expect(may('sectorId', plan('away', 'خط بعيد'))).toBe(false);
    expect(may('sectorId', plan('unknown', null))).toBe(false);
    expect(may('sectorId', plan('away', 'خط بعيد'), plan('away', null))).toBe(true);
  });
});
