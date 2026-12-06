import { describe, expect, it } from 'vitest';
import { groupCardNumber, maskCardNumber, ungroupCardNumber } from './fuel-card-number';

describe('a card number in groups of four', () => {
  it('groups the digits by four from the start, and ungroups back to the bare digits', () => {
    expect(groupCardNumber('5485640000000001')).toBe('5485 6400 0000 0001');
    expect(groupCardNumber('548564000000000')).toBe('5485 6400 0000 000');
    expect(groupCardNumber('5485 64000 0000001')).toBe('5485 6400 0000 0001');
    expect(groupCardNumber('1234')).toBe('1234');
    expect(groupCardNumber('')).toBe('');
    expect(ungroupCardNumber('5485 6400 0000 0001')).toBe('5485640000000001');
  });
});

describe('a card number by its end', () => {
  it('keeps the last four digits, whatever spacing it came with', () => {
    expect(maskCardNumber('5485 6400 0000 0002')).toBe('•••• 0002');
    expect(maskCardNumber('5485640000000002')).toBe('•••• 0002');
    expect(maskCardNumber('')).toBe('•••• ');
  });
});
