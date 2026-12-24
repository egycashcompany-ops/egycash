import { describe, expect, it } from 'vitest';
import { readSheetLayout } from './sheet-layout';

describe('rows or cards', () => {
  it('opens as rows until somebody picks cards', () => {
    expect(readSheetLayout(null)).toBe('rows');
    expect(readSheetLayout('something else')).toBe('rows');
    expect(readSheetLayout('cards')).toBe('cards');
  });
});
