// The two indexes of «الطاقم الثابت للصراف الآلي» (docs/12-planning/atm-crew-board.md §22.5, SC-2,
// SC-6) — each a one-word edit a typecheck cannot see (Fleet's `fixed-crew-index.spec.ts` pattern):
//   · `ux_vehicle_ordinal_slot` — one standing main row and one standing evening row per van in each
//     of the two standing crews (§26), company-wide;
//     partial on live rows, so a deleted row never holds a van slot and a save may delete one row
//     and create another for the same van slot;
//   · `ux_branch_ordinal` — one head per page branch and crew: the first save's create is the compare-and-set for
//     version 0, so a second "first save" is a stale 409.
import { describe, expect, it } from 'vitest';
import { AtmStandingCrewHeadModel } from './standing-crew-head.model';
import { AtmStandingCrewModel, storedOrdinal } from './standing-crew.model';

type Declared = [Record<string, unknown>, Record<string, unknown>];

const named = (declared: readonly unknown[], name: string): Declared | undefined =>
  (declared as Declared[]).find(([, options]) => options.name === name);

describe('atm_standing_crews', () => {
  const declared = () => AtmStandingCrewModel.schema.indexes();

  it('lives in its own collection', () => {
    expect(AtmStandingCrewModel.collection.name).toBe('atm_standing_crews');
  });

  it('keys `ux_vehicle_ordinal_slot` on the van, the crew and the slot, unique, partial on live rows', () => {
    const entry = named(declared(), 'ux_vehicle_ordinal_slot');
    expect(entry, 'the index is declared').toBeDefined();
    const [keys, options] = entry as Declared;
    expect(keys).toEqual({ vehicleId: 1, ordinal: 1, vanSlot: 1 });
    expect(options.unique).toBe(true);
    expect(options.partialFilterExpression).toEqual({ isDeleted: false });
  });

  it('declares exactly ONE index of its own', () => {
    expect(declared()).toHaveLength(1);
  });

  it('stores the first crew as null, what a row saved before there were two reads as (§26)', () => {
    expect([storedOrdinal('first'), storedOrdinal('second')]).toEqual([null, 'second']);
    expect(new AtmStandingCrewModel({}).ordinal).toBeNull();
    expect(new AtmStandingCrewHeadModel({}).ordinal).toBeNull();
  });

  it('stores no branch, no date, no pair token and no notes (SC-2)', () => {
    for (const path of ['branchId', 'date', 'pairToken', 'notes']) {
      expect(AtmStandingCrewModel.schema.path(path), path).toBeUndefined();
    }
    expect(
      AtmStandingCrewModel.schema.path('rowColour'),
      'the colour is kept (SC-3)',
    ).toBeDefined();
  });
});

describe('atm_standing_crew_heads', () => {
  const declared = () => AtmStandingCrewHeadModel.schema.indexes();

  it('lives in its own collection', () => {
    expect(AtmStandingCrewHeadModel.collection.name).toBe('atm_standing_crew_heads');
  });

  it('keys `ux_branch_ordinal` on the branch and the crew, unique', () => {
    const entry = named(declared(), 'ux_branch_ordinal');
    expect(entry, 'the index is declared').toBeDefined();
    const [keys, options] = entry as Declared;
    expect(keys).toEqual({ branchId: 1, ordinal: 1 });
    expect(options.unique).toBe(true);
  });

  it('declares exactly ONE index of its own', () => {
    expect(declared()).toHaveLength(1);
  });
});
