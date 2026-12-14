// The projection has ONE shape, and the code says true things about itself.
//
// Two findings, one theme: a function that offered a parameter nobody used and that behaved
// differently when used, and a field documented as unwritable that two write paths write. Neither
// changes what the system does today. Both are ways the source lies to the next reader, and a
// lie about a write path is how a "safe" change gets made on a false premise.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { computeAlarms } from './maintenance-alarm';

const HERE = dirname(fileURLToPath(import.meta.url));
const engine = readFileSync(join(HERE, 'maintenance-alarm.ts'), 'utf8');
const service = readFileSync(join(HERE, 'maintenance.service.ts'), 'utf8');
const model = readFileSync(join(HERE, 'maintenance.model.ts'), 'utf8');
const contracts = readFileSync(
  join(HERE, '../../../../../../packages/contracts/src/modules/fleet.ts'),
  'utf8',
);

describe('the alarm projection takes no arguments', () => {
  it('the signature has none', () => {
    // A TypeScript signature is not enough on its own — an optional parameter would still make
    // `computeAlarms.length` zero — so the source is read as well.
    expect(computeAlarms.length).toBe(0);
    const signature = engine.slice(
      engine.indexOf('export const computeAlarms'),
      engine.indexOf('=> {', engine.indexOf('export const computeAlarms')),
    );
    expect(signature, 'no vehicleIds parameter').not.toContain('vehicleIds');
  });

  it('and it always projects every ACTIVE vehicle', () => {
    // The divergence that made the dead branch dangerous: it skipped this filter.
    const body = engine.slice(engine.indexOf('export const computeAlarms'));
    expect(body).toContain('allActiveVehicles()');
    expect(engine).toContain(
      'const allActiveVehicles = () => fleetVehicleRepository.activeForAlarm();',
    );

    // Scoped to the METHOD BODY, not to the rest of the file. A slice that ran on to the end
    // would be satisfied by prose elsewhere that names the filter — and would then keep passing
    // with the real filter deleted. Prose is not a query.
    const repository = readFileSync(join(HERE, '../vehicles/vehicle.repository.ts'), 'utf8');
    const start = repository.indexOf('async activeForAlarm()');
    expect(start, 'activeForAlarm exists').toBeGreaterThan(-1);
    const fetcher = repository.slice(start, repository.indexOf('\n  }\n', start));
    expect(fetcher, 'the filter is in the query itself').toContain("{ status: 'active' }");
    expect(fetcher, 'live cars only, as the list read them').toContain('this.baseFilter(');
    // It used to page through `list()` to exhaustion; it is one read now, and must stay one read
    // of EVERY active car — a page cut here would silently drop the cars past it from the alarm.
    expect(fetcher, 'never one page of the fleet').not.toMatch(/\.limit\(|\.skip\(/);
    // The car's branch is read WITH the car (owner 2026-12-08: the alarms board names and filters
    // «الفرع») — never by a second lookup of the registry.
    expect(fetcher, 'the branch comes with the car').toContain('branchId: 1');
  });

  it('nothing calls it with arguments', () => {
    // Belt and braces: were the parameter reintroduced, this catches the first caller.
    for (const rel of [
      'maintenance.controller.ts',
      '../odometer/odometer.service.ts',
      '../sweeps/fleet-sweeps.ts',
    ]) {
      const source = readFileSync(join(HERE, rel), 'utf8');
      const calls = source.match(/computeAlarms\([^)]*\)/g) ?? [];
      for (const call of calls) expect(call, `${rel}: ${call}`).toBe('computeAlarms()');
    }
  });

  it('and it no longer reaches for a vehicle by id', () => {
    // `getById` threw NotFoundError for a soft-deleted vehicle — an alarm projection answering a
    // list request with a 404 is the shape that branch had.
    const body = engine.slice(engine.indexOf('export const computeAlarms'));
    expect(body, 'no per-id lookup').not.toContain('fleetVehicleRepository.getById');
  });
});

describe('the projection judges each counter before its own day, through the one rule', () => {
  const body = engine.slice(engine.indexOf('export const computeAlarms'));
  const chooser = readFileSync(join(HERE, 'measure-from-visit.ts'), 'utf8');

  it('three bound questions: the two counters cut BEFORE their day (R4), the stand-in keeps it', () => {
    // Batch 3: the three questions moved into `visitBounds`, which the projection and the per-row
    // gap (`odometer/service-gap.ts`) both ask — so a row's figure and the car's are judged by one
    // rule. Rewritten on purpose to read them there; the projection must still go through it.
    const start = engine.indexOf('export const visitBounds');
    expect(start, 'visitBounds exists').toBeGreaterThan(-1);
    const bounds = engine.slice(start, engine.indexOf('\n};', start));
    expect(bounds.match(/fleetOdometerRepository\.lowerBoundsAt\(/g)).toHaveLength(3);
    expect(bounds.match(/\{ includeDay: false \}/g), 'exit and entry counters').toHaveLength(2);
    expect(body, 'the projection asks them through it').toContain('visitBounds(');
    expect(body, 'and asks nothing of its own').not.toContain('lowerBoundsAt(');
    const gap = readFileSync(join(HERE, '../odometer/service-gap.ts'), 'utf8');
    expect(gap, 'the per-row gap asks the same questions').toContain('visitBounds(round)');
    expect(gap, 'and no private copy of them').not.toContain('lowerBoundsAt(');
  });

  it('the counter is chosen by `measureFromVisit`, handed `computeAlarm` itself', () => {
    expect(body).toMatch(/measureFromVisit\(\s*computeAlarm,/);
  });

  it('and the chooser holds no rule of its own, nor an import cycle back to it', () => {
    expect(chooser).toContain(
      "import type { AlarmInput, AlarmResult } from './maintenance-alarm';",
    );
    expect(chooser, 'the rule is not imported as a value').not.toMatch(
      /import \{[^}]*\bcomputeAlarm\b[^}]*\} from '\.\/maintenance-alarm'/,
    );
    expect(chooser, 'no threshold is compared there').not.toMatch(/(?:redKm|yellowKm)\s*(?:<|>)/);
  });

  it('and it only reads', () => {
    expect(body, 'nothing is written').not.toMatch(/updateOne|updateMany|insert|save\(|deleteOne/);
  });
});

describe('`spareParts` is described the way it actually behaves', () => {
  it('the write paths that exist are acknowledged, not denied', () => {
    // The claims that were false: "Never written any more" and "nothing writes to it any more".
    expect(model, 'the model no longer claims it is never written').not.toContain(
      'Never written any more',
    );
    expect(contracts, 'nor does the DTO').not.toContain('nothing writes to it any more');
  });

  it('because two paths do write it, verbatim', () => {
    expect(service, 'check-in stores what it was given').toContain(
      'spareParts: input.spareParts ?? []',
    );
    expect(service, 'and update does too').toContain(
      'if (input.spareParts !== undefined) set.spareParts = input.spareParts;',
    );
  });

  it('and both contracts still accept it', () => {
    for (const schema of ['CheckInFleetMaintenanceSchema', 'UpdateFleetMaintenanceSchema']) {
      const block = contracts.slice(contracts.indexOf(`export const ${schema}`));
      expect(block.slice(0, block.indexOf('.strict()')), schema).toContain('spareParts:');
    }
  });

  it('and it is still never matched against the catalog', () => {
    // The part that was always true and must stay true: the words are stored, never interpreted.
    const checkIn = service.slice(
      service.indexOf('async checkIn('),
      service.indexOf('async checkOut('),
    );
    expect(checkIn, 'parts are validated by ID only').toContain(
      'assertSpareParts(input.sparePartIds)',
    );
    expect(checkIn, 'the free text is not resolved to anything').not.toMatch(
      /findActiveOfKind\([^)]*spareParts\b/,
    );
  });
});
