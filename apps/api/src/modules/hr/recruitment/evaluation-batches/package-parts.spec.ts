import { describe, expect, it } from 'vitest';
import { packBySize, uniqueEntryName } from './package-parts';

const file = (id: string, size: number): { id: string; size: number } => ({ id, size });
const ids = (parts: { id: string }[][]): string[][] => parts.map((part) => part.map((f) => f.id));

describe('dividing a package into parts', () => {
  it('leaves a package that fits in one part', () => {
    expect(ids(packBySize([[file('a', 4)], [file('b', 5)]], 10))).toEqual([['a', 'b']]);
  });

  it('keeps one person’s files together when they fit in a part', () => {
    const parts = packBySize([[file('a1', 4), file('a2', 3)], [file('b1', 2), file('b2', 2)]], 10);
    expect(ids(parts)).toEqual([['a1', 'a2'], ['b1', 'b2']]);
  });

  it('divides a person whose files are bigger than a whole part, and loses none', () => {
    const parts = packBySize([[file('a1', 6), file('a2', 6), file('a3', 6)], [file('b1', 3)]], 10);
    expect(ids(parts)).toEqual([['a1'], ['a2'], ['a3', 'b1']]);
  });

  it('counts what the first part already holds', () => {
    expect(ids(packBySize([[file('a', 4)], [file('b', 5)]], 10, 3))).toEqual([['a'], ['b']]);
  });

  it('gives one part, empty, when there is nothing to pack', () => {
    expect(packBySize([], 10)).toEqual([[]]);
  });

  it('never goes over the limit, and keeps the order', () => {
    const groups = Array.from({ length: 58 }, (_, person) =>
      Array.from({ length: 1 + (person % 5) }, (_, n) => file(`${person}-${n}`, 1 + ((person * 7 + n * 3) % 9))),
    );
    const parts = packBySize(groups, 20);
    for (const part of parts) expect(part.reduce((sum, f) => sum + f.size, 0)).toBeLessThanOrEqual(20);
    expect(parts.flat()).toEqual(groups.flat());
  });
});

describe('a name inside the ZIP', () => {
  it('is given a number when the folder already has it, whatever the case', () => {
    const taken = new Set<string>();
    expect(['image.jpg', 'Image.jpg', 'image.jpg', 'scan'].map((name) => uniqueEntryName(taken, name))).toEqual([
      'image.jpg',
      'Image (2).jpg',
      'image (3).jpg',
      'scan',
    ]);
  });

  it('cannot climb out of its folder', () => {
    expect(uniqueEntryName(new Set(), '../../x.jpg')).toBe('..-..-x.jpg');
    expect(uniqueEntryName(new Set(), 'a\\b.jpg')).toBe('a-b.jpg');
  });
});
