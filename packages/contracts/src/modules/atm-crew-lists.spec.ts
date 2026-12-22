import { describe, expect, it } from 'vitest';
import {
  AddAtmCrewLinesSchema,
  CreateAtmCrewSectorSchema,
  CreateAtmCrewTypeSchema,
  OrderAtmCrewSectorsSchema,
  UpdateAtmCrewLineSchema,
  UpdateAtmCrewSectorSchema,
  atmLineKey,
} from './atm-crew-lists.js';

const A = '64f700000000000000000001';

describe('atmLineKey — one line, however it is spelt', () => {
  it('folds the spelling and drops a leading «خط»', () => {
    const key = atmLineKey('خط تجريبية  1');
    for (const same of ['تجريبية 1', 'خط تجريبيه 1', '  خط  تجريبية ١ ', 'خــط تجريبيّة 1']) {
      expect(atmLineKey(same), same).toBe(key);
    }
    expect(atmLineKey('خط تجريبية 2')).not.toBe(key);
  });
  it('keeps «خط» when nothing follows it, and is empty for a text that names nothing', () => {
    expect(atmLineKey('خط')).toBe('خط');
    expect(atmLineKey('خطوة')).toBe('خطوه');
    for (const nothing of ['', ' - ', 'ــــ', '!!!']) expect(atmLineKey(nothing)).toBe('');
  });
});

describe('the writes', () => {
  it('a sector is made for a branch, trimmed; unknown keys are refused', () => {
    expect(CreateAtmCrewSectorSchema.parse({ branchId: A, name: '  قطاع تجريبي ' })).toEqual({
      branchId: A,
      name: 'قطاع تجريبي',
      nameEn: null,
    });
    expect(CreateAtmCrewSectorSchema.safeParse({ name: 'قطاع' }).success).toBe(false);
    expect(
      CreateAtmCrewSectorSchema.safeParse({ branchId: A, name: 'قطاع', isActive: true }).success,
    ).toBe(false);
  });

  it('an update carries only what was sent, and never takes the branch away', () => {
    expect(UpdateAtmCrewSectorSchema.parse({ isActive: false, version: 0 })).toEqual({
      isActive: false,
      version: 0,
    });
    expect(UpdateAtmCrewSectorSchema.safeParse({ branchId: null, version: 0 }).success).toBe(false);
  });

  it('a line’s name is tidied to what a row sends back, and names something', () => {
    expect(AddAtmCrewLinesSchema.parse({ names: ['  خط   تجريبي\t1 '] })).toEqual({
      names: ['خط تجريبي 1'],
    });
    for (const name of ['', '   ', ' - ', 'س'.repeat(81)]) {
      expect(AddAtmCrewLinesSchema.safeParse({ names: [name] }).success, name).toBe(false);
      expect(UpdateAtmCrewLineSchema.safeParse({ name, version: 0 }).success, name).toBe(false);
    }
    expect(AddAtmCrewLinesSchema.safeParse({ names: [] }).success).toBe(false);
    expect(AddAtmCrewLinesSchema.safeParse({ names: Array(201).fill('خط 1') }).success).toBe(false);
  });

  it('an order names each once, whatever the case of the id', () => {
    expect(OrderAtmCrewSectorsSchema.safeParse({ ids: [A] }).success).toBe(true);
    expect(OrderAtmCrewSectorsSchema.safeParse({ ids: [A, A.toUpperCase()] }).success).toBe(false);
    expect(OrderAtmCrewSectorsSchema.safeParse({ ids: [] }).success).toBe(false);
  });

  it('a type takes the cash-transfer types’ fields, less the place', () => {
    expect(CreateAtmCrewTypeSchema.parse({ name: 'نوع تجريبي', colour: 'rose' })).toEqual({
      name: 'نوع تجريبي',
      nameEn: null,
      colour: 'rose',
    });
    expect(CreateAtmCrewTypeSchema.safeParse({ name: 'نوع', sortOrder: 3 }).success).toBe(false);
  });
});
