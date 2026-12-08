// The go-live spellings of the fuel companies' car codes: what the go-live sheet printed for the 43
// cards whose code is not their registry car (another spelling, or a card on no car), each spelling
// once, and nothing else. The sheet itself left the repository (it held card numbers and PINs); the
// table was checked against it when it was written and is pinned here as it is. Insert-only against
// a real mongo is pinned in `tests/integration/fleet-fuel-reconcile-links.spec.ts`.
import { describe, expect, it } from 'vitest';
import { foldSheetCode } from './compare-fuel-sheet';
import { FUEL_SHEET_CODE_SEED } from './fuel-sheet-codes';

describe('the go-live table', () => {
  const table = new Map(FUEL_SHEET_CODE_SEED.map((seed) => [foldSheetCode(seed.sheetCode), seed]));
  const by = (sheetCode: string) => table.get(foldSheetCode(sheetCode));

  it('answers every spelling the go-live sheet printed with its car or its label', () => {
    for (const n of [61, 62, 63, 64, 65, 66, 67, 68]) {
      expect(by(`suz ${String(n)}`)?.vehicleCode).toBe(String(n));
    }
    expect(
      ['m g 1', 'm g 2', 'm g 3', 'كوستر', 'geely', '194', 'فورتشينر 1', 'فورتشينر 2', 'بيجو'].map(
        (code) => by(code)?.vehicleCode,
      ),
    ).toEqual([
      'MG 1',
      'MG 2',
      'MG 3',
      'كوستر 1',
      'كولراى',
      '288',
      'فورتشنر 1',
      'فورتشنر 2',
      'بيجو 5008',
    ]);
    expect(
      ['سفر 1', 'سفر 2', 'سفر 3', 'سفر 4', 'سفر 5', 'سفر 6', 'اسبير', 'تويوتا اللواء'].map(
        (code) => by(code)?.label,
      ),
    ).toEqual(['سفر 1', 'سفر 2', 'سفر 3', 'سفر 4', 'سفر 5', 'سفر 6', 'اسبير', 'تويوتا اللواء']);
    // Folded as the sheets spell them: case and spaces do not make another spelling.
    expect(by(' M G 3 ')?.vehicleCode).toBe('MG 3');
    expect(by('GEELY')?.vehicleCode).toBe('كولراى');
  });

  it('each spelling once, folded — 25 in all, each naming a car or a label, never both', () => {
    expect(table.size).toBe(FUEL_SHEET_CODE_SEED.length);
    expect(FUEL_SHEET_CODE_SEED).toHaveLength(25);
    for (const seed of FUEL_SHEET_CODE_SEED) {
      expect((seed.vehicleCode === null) !== (seed.label === null), seed.sheetCode).toBe(true);
    }
  });

  it('carries no PIN or number — only spellings and what they name', () => {
    expect(JSON.stringify(FUEL_SHEET_CODE_SEED)).not.toMatch(/\d{12,}/u);
  });
});
