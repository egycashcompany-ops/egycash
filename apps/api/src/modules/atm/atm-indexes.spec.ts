// The boot index builder's report for a collection whose rows stay out of the log — the two
// operation logs since the owner's rule (port doc OD-1; their unique index today is the maintenance
// log's one live maintenance per mail ticket, OD-1c). The report must name the collection and the
// counts, never a machine code, a row id or a server message quoting a key.
import { describe, expect, it } from 'vitest';
import {
  atmIndexBuildPlan,
  atmIndexedModels,
  duplicateCounts,
  redactedErrorText,
} from './atm-indexes';
import { sealedCombinationFilter } from './register/register.model';

describe('duplicateCounts', () => {
  it('reduces the duplicate groups to how many and how many rows', () => {
    const groups = [
      { rows: 2, key: { machineCode: '101' }, docIds: ['a', 'b'] },
      { rows: 3, key: { machineCode: '102' }, docIds: ['c', 'd', 'e'] },
    ];
    expect(duplicateCounts(groups)).toEqual({ groups: 2, rows: 5 });
  });

  it('carries nothing else — no key, no id', () => {
    const groups = [{ rows: 2, key: { machineCode: '101' } }];
    const counted = duplicateCounts(groups);
    expect(Object.keys(counted).sort()).toEqual(['groups', 'rows']);
    expect(JSON.stringify(counted)).not.toContain('101');
  });
});

describe('redactedErrorText', () => {
  it('keeps the error’s name and server code, and drops a message that quotes a key', () => {
    const error = Object.assign(
      new Error('E11000 duplicate key error … dup key: { machineCode: "101" }'),
      { name: 'MongoServerError', code: 11000 },
    );
    expect(redactedErrorText(error)).toBe('MongoServerError 11000');
    expect(redactedErrorText(error)).not.toContain('101');
  });

  it('falls back to the name alone, and survives a non-Error', () => {
    expect(redactedErrorText(new TypeError('quoted 101'))).toBe('TypeError');
    expect(redactedErrorText('quoted 101')).toBe('Error');
    expect(redactedErrorText(null)).toBe('Error');
  });
});

describe('atmIndexedModels', () => {
  // The bank catalog (DEC-35): its unique code and label-key indexes must exist before the boot
  // seed writes the six; codes and label keys are not K/S values, so its rows may be logged.
  it('lists the bank catalog with its rows allowed in the log', () => {
    const listed = new Map(atmIndexedModels().map((entry) => [entry.collection, entry.rowsInLog]));
    expect(listed.get('atm_banks')).toBe(true);
  });

  // The machine map (docs/12-planning/atm-map-zones.md §3.4): its keys are ids, never K/S values.
  it('lists the map collections with their rows allowed in the log', () => {
    const listed = new Map(atmIndexedModels().map((entry) => [entry.collection, entry.rowsInLog]));
    for (const collection of ['atm_map_zones', 'atm_map_zone_sets', 'atm_machine_locations']) {
      expect(listed.get(collection), collection).toBe(true);
    }
  });

  // Settlements phase 1 (docs/12-planning/atm-settlements-phase1.md §4.10): all ten are built at
  // boot; the three operation records keep their rows out of the log.
  it('lists the ten settlements collections, the operation records with their rows kept out', () => {
    const listed = new Map(atmIndexedModels().map((entry) => [entry.collection, entry.rowsInLog]));
    for (const collection of [
      'atm_cassette_layouts',
      'atm_cassette_layout_versions',
      'atm_standard_loads',
      'atm_replenishment_plans',
      'atm_dispatch_routes',
      'atm_layout_import_runs',
      'atm_note_counters',
    ]) {
      expect(listed.get(collection), collection).toBe(true);
    }
    for (const collection of ['atm_plan_lines', 'atm_line_preparations', 'atm_route_assignments']) {
      expect(listed.get(collection), collection).toBe(false);
    }
  });

  // /atm/settings: `ux_mailbox_key` is what turns a second "first save" into a stale 409 instead
  // of a second mailbox. Its key is a fixed word, so its rows may be logged.
  it('lists the mailbox document with its rows allowed in the log', () => {
    const listed = new Map(atmIndexedModels().map((entry) => [entry.collection, entry.rowsInLog]));
    expect(listed.get('atm_mailbox_config')).toBe(true);
  });

  // «نقل البيانات»: `ux_one_running` is the lock that keeps two moves from merging one source twice;
  // it must exist in production, where nothing else builds it. A run holds ids and counts only.
  it('lists the branch-move runs with their rows allowed in the log', () => {
    const listed = new Map(atmIndexedModels().map((entry) => [entry.collection, entry.rowsInLog]));
    expect(listed.get('atm_branch_move_runs')).toBe(true);
  });

  // The crew board (docs/12-planning/atm-crew-board.md §8.2, §11.4): `ux_date_vehicle_slot` (one main
  // and one evening row per van and day), `ux_branch_date` (the day head's compare-and-set) and
  // `ux_employee` (one role per person) must exist in production, where nothing else builds them,
  // and each collection before its first insert inside a save's transaction. Their keys are ids and
  // days, never a K or S value, so their rows may be logged.
  it('lists the crew board’s three collections with their rows allowed in the log', () => {
    const listed = new Map(atmIndexedModels().map((entry) => [entry.collection, entry.rowsInLog]));
    for (const collection of ['atm_crew_assignments', 'atm_crew_days', 'atm_crew_roles']) {
      expect(listed.get(collection), collection).toBe(true);
    }
  });

  // «اسم الشهرة» (docs/12-planning/atm-crew-board.md §27): its `ux_employee` is keyed on an id, and an
  // index's duplicate report prints its key alone — never the nickname.
  it('lists the nicknames with their rows allowed in the log', () => {
    expect(
      atmIndexedModels().find((entry) => entry.collection === 'atm_crew_nicknames')?.rowsInLog,
    ).toBe(true);
  });

  // The standing crew (docs/12-planning/atm-crew-board.md §22.10.5, SC-24): `ux_vehicle_ordinal_slot`
  // (one standing main and one standing evening row per van and crew) and `ux_branch_ordinal` (the
  // standing head's compare-and-set) must exist in production, and each collection before its first insert inside
  // the standing save's transaction. Their keys are ids, never a K or S value.
  it('lists the standing crew’s two collections with their rows allowed in the log', () => {
    const listed = new Map(atmIndexedModels().map((entry) => [entry.collection, entry.rowsInLog]));
    for (const collection of ['atm_standing_crews', 'atm_standing_crew_heads']) {
      expect(listed.get(collection), collection).toBe(true);
    }
  });

  // §26 — two standing crews: the one-crew indexes, kept, would refuse the second's first row and head.
  it('gives up the standing crew’s one-crew indexes', () => {
    const retired = new Map(atmIndexedModels().map((entry) => [entry.collection, entry.retired]));
    expect(retired.get('atm_standing_crews')).toEqual(['ux_vehicle_slot']);
    expect(retired.get('atm_standing_crew_heads')).toEqual(['ux_branch']);
    // The zone sets' index has the same name and stays.
    expect(retired.get('atm_map_zone_sets')).toEqual([]);
  });
});

// Atlas Performance Advisor, 2026-12-13: the machine master's two read paths that had no index of
// their own — a code looked up in every branch (the mail reader, each mail of each minute) and a
// branch's active machines by code (the machine list as it opens). The boot step builds them from
// the schema; the planner's use of them is measured in
// tests/integration/atm-advisor-indexes.spec.ts.
describe('the machine master’s advisor indexes', () => {
  const machines = atmIndexedModels().find((entry) => entry.collection === 'atm_machines');
  const plan = atmIndexBuildPlan(machines?.model.schema.indexes() ?? []);
  const named = (name: string) => plan.find((entry) => entry.options['name'] === name);

  it('builds ix_code_active — the code first, over the live machines, constraining nothing', () => {
    expect(machines).toBeDefined();
    expect(named('ix_code_active')).toEqual({
      keys: { machineCode: 1, isActive: 1 },
      options: { name: 'ix_code_active', partialFilterExpression: { isDeleted: false } },
      unique: false,
    });
  });

  it('builds ix_branch_active_code — the list’s order, `_id` last, constraining nothing', () => {
    expect(named('ix_branch_active_code')).toEqual({
      keys: { branchId: 1, isActive: 1, machineCode: 1, _id: 1 },
      options: { name: 'ix_branch_active_code', partialFilterExpression: { isDeleted: false } },
      unique: false,
    });
  });
});

// Atlas Performance Advisor, 2026-12-14: the register's list as it opens (its DEC-21 order, its
// total and the CSV export, suggestion 12) and the nightly key sweep (DEC-33, suggestion 10), whose
// sparse index a `$ne` could never use. The planner's use of both is measured in
// tests/integration/atm-advisor-indexes.spec.ts.
describe('the register’s advisor indexes', () => {
  const register = atmIndexedModels().find((entry) => entry.collection === 'atm_register_entries');
  const plan = atmIndexBuildPlan(register?.model.schema.indexes() ?? []);
  const named = (name: string) => plan.find((entry) => entry.options['name'] === name);

  it('builds ix_live_created — the soft delete first, then the list’s order, constraining nothing', () => {
    expect(register).toBeDefined();
    expect(named('ix_live_created')).toEqual({
      keys: { isDeleted: 1, createdAt: 1, _id: 1 },
      options: { name: 'ix_live_created', partialFilterExpression: { isDeleted: false } },
      unique: false,
    });
  });

  it('builds ix_sealed_combination_key over the sealed entries only — partial, not sparse', () => {
    expect(named('ix_sealed_combination_key')).toEqual({
      keys: { 'safeCombination.keyId': 1 },
      options: {
        name: 'ix_sealed_combination_key',
        partialFilterExpression: { safeCombination: { $type: 'object' } },
      },
      unique: false,
    });
  });

  it('hands the schema and the sweep the same condition, a fresh object each', () => {
    expect(sealedCombinationFilter()).toEqual(
      named('ix_sealed_combination_key')?.options['partialFilterExpression'],
    );
    expect(sealedCombinationFilter()).not.toBe(sealedCombinationFilter());
  });

  it('no longer declares the sparse ix_combination_keyId, and the boot drops it', () => {
    expect(named('ix_combination_keyId')).toBeUndefined();
    expect(register?.retired).toEqual(['ix_combination_keyId']);
  });
});
