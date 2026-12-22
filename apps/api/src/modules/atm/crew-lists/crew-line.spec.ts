import { atmLineKey } from '@ecms/contracts';
import { describe, expect, it } from 'vitest';
import { judgeDirection, type LineFacts, type LinesBySector } from './crew-line';

const S = 'sector-with-lines';
const S2 = 'another-with-lines';
const EMPTY = 'sector-with-none';
const line = (name: string, over: Partial<LineFacts> = {}): LineFacts => ({
  name,
  nameKey: atmLineKey(name),
  formerKeys: [],
  isActive: true,
  ...over,
});
const lines: LinesBySector = new Map([
  [
    S,
    [
      line('خط تجريبي 1'),
      line('خط تجريبي 2', { isActive: false }),
      // Renamed from «خط قديم».
      line('خط جديد', { formerKeys: [atmLineKey('خط قديم')] }),
    ],
  ],
  [S2, [line('خط آخر')]],
]);
const judge = (
  sectorId: string | null,
  direction: string | null,
  saved: { sectorId: string | null; direction: string | null } | null = null,
  given: LinesBySector = lines,
) => judgeDirection({ sectorId, direction }, saved, given);

describe('judgeDirection (atm-crew-lists.md §5.4)', () => {
  it('nothing written is nothing', () => {
    expect(judge(S, null, { sectorId: S, direction: 'خط تجريبي 1' })).toEqual({
      kind: 'store',
      direction: null,
    });
  });

  it('a line of the sector, however spelt, is stored by its name', () => {
    for (const text of ['خط تجريبي 1', 'تجريبى 1', 'خط  تجريبي ١']) {
      expect(judge(S, text), text).toEqual({ kind: 'store', direction: 'خط تجريبي 1' });
    }
  });

  it('refuses a stopped line, another sector’s, and a text that is no line', () => {
    expect(judge(S, 'خط تجريبي 2')).toEqual({ kind: 'refuse', code: 'NOT_ACTIVE' });
    expect(judge(S, 'خط آخر')).toEqual({ kind: 'refuse', code: 'NOT_A_LINE' });
    expect(judge(S, 'كلام مكتوب')).toEqual({ kind: 'refuse', code: 'NOT_A_LINE' });
  });

  it('keeps what the saved row holds under the same sector — a stopped line, a typed text', () => {
    for (const held of ['خط تجريبي 2', 'كلام مكتوب', ' - ']) {
      expect(judge(S, held, { sectorId: S, direction: held }), held).toEqual({
        kind: 'store',
        direction: held,
      });
    }
    // Under another sector it is newly written.
    expect(judge(S2, 'خط تجريبي 2', { sectorId: S, direction: 'خط تجريبي 2' })).toEqual({
      kind: 'refuse',
      code: 'NOT_A_LINE',
    });
  });

  it('a line picked over a text that names it is a change: the line’s name is stored', () => {
    for (const typed of ['تجريبي 1', 'خط تجريبى 1']) {
      const saved = { sectorId: S, direction: typed };
      expect(judge(S, 'خط تجريبي 1', saved), typed).toEqual({
        kind: 'store',
        direction: 'خط تجريبي 1',
      });
      // Left as it is, it stays as written.
      expect(judge(S, typed, saved), typed).toEqual({ kind: 'store', direction: typed });
    }
  });

  it('a row left on a name its line no longer has takes the new one, picked or not', () => {
    const saved = { sectorId: S, direction: 'خط قديم' };
    for (const sent of ['خط قديم', 'خط جديد']) {
      expect(judge(S, sent, saved), sent).toEqual({ kind: 'store', direction: 'خط جديد' });
    }
  });

  it('a page opened before a rename sends the old name, and means the line', () => {
    expect(judge(S, 'خط قديم')).toEqual({ kind: 'store', direction: 'خط جديد' });
    expect(judge(S, 'خط قديم', { sectorId: S, direction: 'خط جديد' })).toEqual({
      kind: 'store',
      direction: 'خط جديد',
    });
    // Stopped since too: the row holds it, so it stays.
    const stopped: LinesBySector = new Map([
      [S, [line('خط جديد', { formerKeys: [atmLineKey('خط قديم')], isActive: false })]],
    ]);
    expect(judge(S, 'خط قديم', { sectorId: S, direction: 'خط جديد' }, stopped)).toEqual({
      kind: 'store',
      direction: 'خط جديد',
    });
    expect(judge(S, 'خط قديم', null, stopped)).toEqual({ kind: 'refuse', code: 'NOT_ACTIVE' });
  });

  it('a line that has a name wins over one that had it', () => {
    const swapped: LinesBySector = new Map([
      [S, [line('ب', { formerKeys: ['ا'] }), line('أ', { formerKeys: ['ب'] })]],
    ]);
    expect(judge(S, 'أ', { sectorId: S, direction: 'ب' }, swapped)).toEqual({
      kind: 'store',
      direction: 'أ',
    });
  });

  it('CL-6 — with no sector, or a sector with no line yet, no line decides', () => {
    expect(judge(null, 'خط تجريبي 1')).toEqual({ kind: 'free' });
    expect(judge(EMPTY, 'كلام مكتوب')).toEqual({ kind: 'free' });
    expect(judge(EMPTY, 'كلام مكتوب', { sectorId: EMPTY, direction: 'كلام مكتوب' })).toEqual({
      kind: 'store',
      direction: 'كلام مكتوب',
    });
  });
});
