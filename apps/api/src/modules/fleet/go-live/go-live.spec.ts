// The go-live steps' WIRING — which process starts which step, and on what terms.
//
// These are mostly source-level, and that is the point rather than a shortcut. What went wrong
// with #446 and #447 was not a function returning the wrong value — both libraries were correct
// and both were tested. What was missing was a CALLER: 167 names and 209 cars sat behind commands
// nobody ran. The thing to guard is therefore the wiring: that the seed still calls the vocabulary,
// that the long-running processes start the steps that read only the database — and that NO
// process starts a step that reads a file of company data, because that data was in a public
// repository once and left it with PR-1 of the 2026-12 security remediation. Every row and scan
// it carried is in the database; a build carries no data, and an empty database gets none.
//
// The few cases that need files build SYNTHETIC ones in a temp folder: invented cars and test
// plates, employee codes outside the company's range (99000xx). Nothing here reads a real file.
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import { FLEET_VOCABULARY, COUNTING_WORK_TYPES } from './vocabulary';
import { resolveGoLiveDataDir, VEHICLE_GO_LIVE_MARK } from './vehicles';
import { failureReason, fold, MIME, parseCars } from './vehicles-import';
import { DRIVER_PHOTOS_DIR, DRIVER_PHOTOS_GO_LIVE_MARK, planDriverPhotos } from './driver-photos';
import { CARS_LOG_FILE, ODOMETER_GO_LIVE_MARK } from './odometer';
import { CAR_MAINTENANCE_FILE, MAINTENANCE_GO_LIVE_MARK } from './maintenance';
import { CAR_VIOLATIONS_FILE, VIOLATIONS_GO_LIVE_MARK } from './violations';
import { ACCIDENTS_GO_LIVE_MARK, FLEET_ACCIDENT_FILE } from './accidents';
import { ValidationError } from '../../../shared/errors';

const HERE = dirname(fileURLToPath(import.meta.url));
const API_ROOT = join(HERE, '..', '..', '..', '..');
const read = (path: string): string => readFileSync(join(API_ROOT, path), 'utf8');

/**
 * The source with its comments removed.
 *
 * Not fussiness: commenting a call out is the most likely way it dies, and `toContain` cannot tell
 * `startVehicleGoLive()` from `// startVehicleGoLive()`. A sabotage run proved it — the seed was
 * commented out and all fourteen cases still passed. These files also explain themselves at
 * length, and naming a call in order to describe it must not be what keeps the guard green.
 */
const code = (path: string): string =>
  read(path)
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');

describe('the boot seed is what applies the house vocabulary', () => {
  it('fleet.seed.ts applies it — not a CLI somebody has to remember', () => {
    const seed = code('src/modules/fleet/fleet.seed.ts');
    // `plan` then `apply`: the seed reports what it changed, which on the hundredth boot is
    // nothing at all.
    expect(seed).toContain('planFleetVocabulary()');
    expect(seed).toContain('applyFleetVocabulary(');
  });

  it('it is applied with no author, because nobody pressed anything', () => {
    // `null` is the honest record for a boot write. An invented author on 167 rows would be a
    // person's name against work they did not do.
    expect(code('src/modules/fleet/fleet.seed.ts')).toContain(
      'applyFleetVocabulary(await planFleetVocabulary(), null)',
    );
  });

  it('carries all five lists and 167 names', () => {
    const kinds = FLEET_VOCABULARY.map((v) => v.kind);
    expect(kinds).toEqual(['workshop', 'workType', 'sparePart', 'missionType', 'insuranceCompany']);
    const total = FLEET_VOCABULARY.reduce((sum, v) => sum + v.names.length, 0);
    expect(total).toBe(167);
  });

  it('flags exactly the two work types that reset the maintenance counter', () => {
    // The flag that cost hours on vehicle 150, where «تقطيع» was not counted and nothing said so.
    expect([...COUNTING_WORK_TYPES]).toEqual(['صيانة', 'صيانة + إصلاح']);
  });
});

describe('the long-running processes are what import the vehicle registry', () => {
  const LONG_RUNNING = ['src/server.ts', 'src/worker.ts'];
  /** The steps that read only the database — started by both processes; the lease elects one. */
  const STARTERS = [
    'startAccidentsClearGoLive',
    'startViolationsRestoreGoLive',
    'startOdometerFixGoLive',
    'startReadingsFixGoLive',
    'startDealershipBackfillGoLive',
  ];
  /**
   * Started by the api alone: the one-off masking of the stored run outcomes — Fleet's, and IT's
   * right after it (`it/go-live/mask-outcomes.ts`) — «حدد السائق»'s one-off grant, and the
   * driver licence keys' one-off grant.
   */
  const API_ONLY_STARTERS = [
    'startMaskOutcomesGoLive',
    'startItMaskOutcomesGoLive',
    'startViolationNameDriverGrantsGoLive',
    'startDriverLicenceNarrowGrantsGoLive',
  ];
  /**
   * The steps that read a FILE of company data — the cars, the drivers' books and scans, the
   * odometer, workshop, violations and accidents books, the fuel cards and their photos — and the
   * thumbnails' move into Files. All ran in production; their data left the repository. Neither
   * process may start one again: a build carries no data, and an empty database gets none.
   */
  const RETIRED_STARTERS = [
    'startVehicleGoLive',
    'startDriverPhotosGoLive',
    'startOdometerGoLive',
    'startMaintenanceGoLive',
    'startViolationsGoLive',
    'startAccidentsGoLive',
    'startVehicleChangesGoLive',
    'startDriverDetailsGoLive',
    'startOdometerSyncGoLive',
    'startMaintenanceSyncGoLive',
    'startViolationsReloadGoLive',
    'startAccidentsReloadGoLive',
    'startDriversExtraGoLive',
    'startFuelCardsGoLive',
    'startFuelCardPhotosGoLive',
    'startFuelCardThumbsToFilesGoLive',
  ];
  const cases = LONG_RUNNING.flatMap((path) => STARTERS.map((starter) => [path, starter]));

  it.each(API_ONLY_STARTERS)('src/server.ts starts %s after booting, not awaited', (starter) => {
    const source = code('src/server.ts');
    const goLive = source.indexOf(`${starter}()`);
    expect(goLive, `src/server.ts starts ${starter}`).toBeGreaterThan(-1);
    expect(goLive, 'after the boot').toBeGreaterThan(source.indexOf('bootPlatform('));
    expect(source).not.toContain(`await ${starter}()`);
  });

  it.each(API_ONLY_STARTERS)(
    'src/worker.ts does not start %s — the api alone runs it',
    (starter) => {
      expect(code('src/worker.ts')).not.toContain(starter);
    },
  );

  it.each(LONG_RUNNING.flatMap((path) => RETIRED_STARTERS.map((starter) => [path, starter])))(
    '%s does not start %s — the data it read is not in the build any more',
    (path, starter) => {
      // Not even imported: a step that is not started from here is dormant, callable only by a
      // test that hands it a folder.
      expect(code(path)).not.toContain(starter);
    },
  );

  it.each(cases)('%s starts %s after booting', (path, starter) => {
    const source = code(path);
    const boot = source.indexOf('bootPlatform(');
    const goLive = source.indexOf(`${starter}()`);
    expect(goLive, `${path} starts ${starter}`).toBeGreaterThan(-1);
    // After the boot, because the mark's whole guarantee is the `ux_key` unique index and
    // `migrateFleetIndexes` — inside the Fleet seed, inside `bootPlatform` — is what builds it.
    // `autoIndex` is off in production, so claiming the mark first lets both processes insert it,
    // which is precisely the race this is guarded against.
    expect(goLive, `${path} starts it after the boot`).toBeGreaterThan(boot);
  });

  it.each(cases)('%s does not await %s', (path, starter) => {
    // `server.ts` listens only after everything above `listen()` has resolved, and Railway fails
    // the deploy if /health/ready has not answered in 300s (infra/railway/services.json), then
    // retries ten times. An import held in front of the port would take the platform down with it.
    expect(code(path)).not.toContain(`await ${starter}()`);
  });

  it('NO short-lived entrypoint starts it — it would exit out from underneath the import', () => {
    // THE BUG THIS EXISTS FOR. The import began in `fleet.seed.ts`, which is the natural home for
    // it by symmetry with the names — and is wrong: the seed runs inside `bootPlatform`, and
    // `seed.ts` plus nine CLIs call `bootPlatform` and then immediately `disconnectMongo()` and
    // `process.exit()`. Any of them would have torn the connection and the process out from under
    // a running import, leaving the mark claimed and the registry half written, which no later
    // boot recovers. A background import belongs only in a process that stays alive.
    const shortLived = readdirSync(join(API_ROOT, 'src'))
      .filter((name) => name.endsWith('.cli.ts') || name === 'seed.ts')
      .filter((name) => code(join('src', name)).includes('bootPlatform('));
    expect(shortLived.length, 'the short-lived boot entrypoints are still there').toBeGreaterThan(
      0,
    );
    for (const name of shortLived) {
      for (const starter of [...STARTERS, ...API_ONLY_STARTERS, ...RETIRED_STARTERS]) {
        expect(code(join('src', name)), `${name} must not start ${starter}`).not.toContain(starter);
      }
    }
  });

  it('the module seed does not start either of them', () => {
    const seed = code('src/modules/fleet/fleet.seed.ts');
    for (const starter of [...STARTERS, ...API_ONLY_STARTERS, ...RETIRED_STARTERS]) {
      expect(seed).not.toContain(`${starter}(`);
    }
  });

  it('every refusal is checked BEFORE the run is claimed, so a fix can be redeployed', () => {
    const source = code('src/modules/fleet/go-live/vehicles.ts');
    const claim = source.indexOf('claimGoLiveRun(VEHICLE_GO_LIVE_MARK');
    expect(claim).toBeGreaterThan(-1);
    // A refusal after the claim leaves a lease to wait out before the fix can take effect, and a
    // refusal is exactly the condition an operator goes and fixes. Each of these must sit above
    // the claim.
    for (const refusal of [
      'parsed.rejected.length > 0',
      'plan.missingBranches.length > 0',
      'plan.inactiveBranches.length > 0',
      'admin === null',
      'dir === null',
    ]) {
      expect(source.indexOf(refusal), `${refusal} is checked before the mark`).toBeGreaterThan(-1);
      expect(source.indexOf(refusal), `${refusal} is checked before the mark`).toBeLessThan(claim);
    }
  });

  it('the driver scans refuse before their claim too, on their own conditions', () => {
    const source = code('src/modules/fleet/go-live/driver-photos.ts');
    const claim = source.indexOf('claimGoLiveRun(DRIVER_PHOTOS_GO_LIVE_MARK');
    expect(claim).toBeGreaterThan(-1);
    for (const refusal of [
      'dir === null',
      '!existsSync(photoDir)',
      'admin === null',
      'plan.notImages.length > 0 || plan.duplicates.length > 0',
    ]) {
      expect(source.indexOf(refusal), `${refusal} is checked before the mark`).toBeGreaterThan(-1);
      expect(source.indexOf(refusal), `${refusal} is checked before the mark`).toBeLessThan(claim);
    }
  });

  it('the odometer book refuses before its claim too — and waits for the cars', () => {
    const source = code('src/modules/fleet/go-live/odometer.ts');
    const claim = source.indexOf('claimGoLiveRun(ODOMETER_GO_LIVE_MARK');
    expect(claim).toBeGreaterThan(-1);
    for (const refusal of [
      'dir === null',
      '!existsSync(file)',
      'waitForGoLiveRuns(',
      'admin === null',
    ]) {
      expect(source.indexOf(refusal), `${refusal} is checked before the mark`).toBeGreaterThan(-1);
      expect(source.indexOf(refusal), `${refusal} is checked before the mark`).toBeLessThan(claim);
    }
    // Every row names a car by code; a registry still being written would make the book «unknown
    // cars» and the run would finish, correctly and forever. It WAITS for them rather than
    // refusing on the instant — see `waitForGoLiveRuns`.
    expect(source).toContain('waitForGoLiveRuns([VEHICLE_GO_LIVE_MARK])');
  });

  it('the workshop book refuses before its claim too — and waits for the cars AND the readings', () => {
    const source = code('src/modules/fleet/go-live/maintenance.ts');
    const claim = source.indexOf('claimGoLiveRun(MAINTENANCE_GO_LIVE_MARK');
    expect(claim).toBeGreaterThan(-1);
    for (const refusal of [
      'dir === null',
      '!existsSync(file)',
      'waitForGoLiveRuns(',
      'admin === null',
    ]) {
      expect(source.indexOf(refusal), `${refusal} is checked before the mark`).toBeGreaterThan(-1);
      expect(source.indexOf(refusal), `${refusal} is checked before the mark`).toBeLessThan(claim);
    }
    // A third of the visits take their counter from the odometer book, so both go first — and it
    // WAITS for them. Checking once cost the workshop book a whole deploy: every step is started
    // in the same breath, so a second into the boot the odometer book is always «not done yet».
    expect(source).toContain('waitForGoLiveRuns([VEHICLE_GO_LIVE_MARK, ODOMETER_GO_LIVE_MARK])');
  });

  it.each([
    ['violations', 'VIOLATIONS_GO_LIVE_MARK'],
    ['accidents', 'ACCIDENTS_GO_LIVE_MARK'],
  ])('the %s book refuses before its claim too, and waits for the cars', (step, mark) => {
    const source = code(`src/modules/fleet/go-live/${step}.ts`);
    const claim = source.indexOf(`claimGoLiveRun(${mark}`);
    expect(claim).toBeGreaterThan(-1);
    for (const refusal of [
      'dir === null',
      '!existsSync(file)',
      'waitForGoLiveRuns(',
      'admin === null',
    ]) {
      expect(source.indexOf(refusal), `${refusal} is checked before the mark`).toBeGreaterThan(-1);
      expect(source.indexOf(refusal), `${refusal} is checked before the mark`).toBeLessThan(claim);
    }
    expect(source).toContain('waitForGoLiveRuns([VEHICLE_GO_LIVE_MARK])');
  });

  it('every refusal is WRITTEN, not only logged — the owner cannot read the log', () => {
    // A refusal that lived only in the server log was, for two deploys, indistinguishable from
    // an import that never ran. Each refusal now records itself on the run row, with a lease that
    // has already lapsed, so the next boot after the fix still claims at once. The two «data not
    // in this build» refusals are the exception: the build is the problem there, not the data.
    const records = (source: string, mark: string, reason: string): boolean =>
      new RegExp(`recordGoLiveRefusal\\(${mark},\\s*\\{\\s*reason: '${reason}'`).test(source);
    const vehicles = code('src/modules/fleet/go-live/vehicles.ts');
    for (const reason of ['rejected-rows', 'no-admin', 'plan']) {
      expect(records(vehicles, 'VEHICLE_GO_LIVE_MARK', reason), `vehicles: ${reason}`).toBe(true);
    }
    const photos = code('src/modules/fleet/go-live/driver-photos.ts');
    for (const reason of ['no-admin', 'plan']) {
      expect(
        records(photos, 'DRIVER_PHOTOS_GO_LIVE_MARK', reason),
        `driver photos: ${reason}`,
      ).toBe(true);
    }
    const odometer = code('src/modules/fleet/go-live/odometer.ts');
    for (const reason of ['vehicles-not-done', 'no-admin']) {
      expect(records(odometer, 'ODOMETER_GO_LIVE_MARK', reason), `odometer: ${reason}`).toBe(true);
    }
    const maintenance = code('src/modules/fleet/go-live/maintenance.ts');
    for (const reason of ['prior-steps-not-done', 'no-admin']) {
      expect(
        records(maintenance, 'MAINTENANCE_GO_LIVE_MARK', reason),
        `maintenance: ${reason}`,
      ).toBe(true);
    }
    for (const [step, mark] of [
      ['violations', 'VIOLATIONS_GO_LIVE_MARK'],
      ['accidents', 'ACCIDENTS_GO_LIVE_MARK'],
    ]) {
      const source = code(`src/modules/fleet/go-live/${step}.ts`);
      for (const reason of ['vehicles-not-done', 'no-admin']) {
        expect(records(source, mark as string, reason), `${step}: ${reason}`).toBe(true);
      }
    }
  });

  it('the readings fix for cars 219, 295, 248 and 249 refuses before its claim, writes why, and finishes only clean', () => {
    const source = code('src/modules/fleet/go-live/readings-fix.ts');
    const claim = source.indexOf('claimGoLiveRun(READINGS_FIX_GO_LIVE_MARK');
    expect(claim).toBeGreaterThan(-1);
    for (const refusal of ['waitForGoLiveRuns(', 'admin === null']) {
      expect(source.indexOf(refusal), `${refusal} is checked before the mark`).toBeGreaterThan(-1);
      expect(source.indexOf(refusal), `${refusal} is checked before the mark`).toBeLessThan(claim);
    }
    for (const reason of ['syncs-not-done', 'no-admin']) {
      expect(source).toMatch(
        new RegExp(
          `recordGoLiveRefusal\\(READINGS_FIX_GO_LIVE_MARK,\\s*\\{\\s*reason: '${reason}'`,
        ),
      );
    }
    // A car that failed leaves the run unfinished, written to the row first, for the next boot.
    const partial = source.indexOf("'fleet go-live: partial readings fix'");
    const finish = source.indexOf('finishGoLiveRun(READINGS_FIX_GO_LIVE_MARK');
    expect(partial).toBeGreaterThan(-1);
    expect(finish).toBeGreaterThan(partial);
    expect(source.slice(partial, finish)).toContain('return;');
    expect(source.slice(0, partial)).toContain('recordGoLiveFailure(READINGS_FIX_GO_LIVE_MARK');
    expect(source).toMatch(
      /startReadingsFixGoLive\s*=\s*\(\):\s*void\s*=>\s*\{\s*\n\s*if \(isTest\) return;/,
    );
    // Today's reading is the clerk's to record: nothing in the step creates a reading.
    expect(source).not.toMatch(
      /FleetOdometerLogModel\.(create|insertMany)|fleetOdometerService\.record/,
    );
  });

  it('the dealership backfill waits for both workshop books, refuses before its claim, writes why, and finishes only clean', () => {
    const source = code('src/modules/fleet/go-live/dealership-backfill.ts');
    const claim = source.indexOf('claimGoLiveRun(DEALERSHIP_BACKFILL_GO_LIVE_MARK');
    expect(claim).toBeGreaterThan(-1);
    for (const refusal of ['waitForGoLiveRuns(', 'admin === null']) {
      expect(source.indexOf(refusal), `${refusal} is checked before the mark`).toBeGreaterThan(-1);
      expect(source.indexOf(refusal), `${refusal} is checked before the mark`).toBeLessThan(claim);
    }
    // The visits are the workshop import's and its second export's: decided before both are DONE,
    // a visit not yet written or not yet closed would be passed over for good.
    expect(source).toContain(
      'waitForGoLiveRuns([MAINTENANCE_GO_LIVE_MARK, MAINTENANCE_SYNC_GO_LIVE_MARK])',
    );
    for (const reason of ['maintenance-not-done', 'no-admin']) {
      expect(source).toMatch(
        new RegExp(
          `recordGoLiveRefusal\\(DEALERSHIP_BACKFILL_GO_LIVE_MARK,\\s*\\{\\s*reason: '${reason}'`,
        ),
      );
    }
    const partial = source.indexOf("'fleet go-live: partial dealership backfill'");
    const finish = source.indexOf('finishGoLiveRun(DEALERSHIP_BACKFILL_GO_LIVE_MARK');
    expect(partial).toBeGreaterThan(-1);
    expect(finish).toBeGreaterThan(partial);
    expect(source.slice(partial, finish)).toContain('return;');
    expect(source.slice(0, partial)).toContain(
      'recordGoLiveFailure(DEALERSHIP_BACKFILL_GO_LIVE_MARK',
    );
    expect(source).toMatch(
      /startDealershipBackfillGoLive\s*=\s*\(\):\s*void\s*=>\s*\{\s*\n\s*if \(isTest\) return;/,
    );
    // The check-out's own rules, not a copy: the rows are opened by the function the check-out
    // calls, and nothing here writes a dealership row of its own or touches one that exists.
    expect(source).toContain('fleetDealershipService.openRowsOfVisit(');
    expect(source).not.toMatch(
      /FleetDealershipInvoiceModel|splitWorkType|isPrivateOperation|fleetDealershipRepository\.(create|update|softDelete)/,
    );
  });

  it('each repair that still starts closes FIRST on a database that never went live — no ten-minute wait, no refusal forever', () => {
    // Their prerequisites are marks of imports that no longer start. On a database where the
    // vehicle import never finished (a developer's, a fresh install, CI), waiting for them would
    // cost every boot ten minutes per step and a refusal row, for ever (`never-live.ts`).
    for (const [file, mark] of [
      ['accidents-clear', 'ACCIDENTS_CLEAR_GO_LIVE_MARK'],
      ['violations-restore', 'VIOLATIONS_RESTORE_MARK'],
      ['odometer-fix', 'ODOMETER_FIX_GO_LIVE_MARK'],
      ['readings-fix', 'READINGS_FIX_GO_LIVE_MARK'],
      ['dealership-backfill', 'DEALERSHIP_BACKFILL_GO_LIVE_MARK'],
    ] as const) {
      const source = code(`src/modules/fleet/go-live/${file}.ts`);
      const close = source.search(new RegExp(`closeIfFleetNeverWentLive\\(\\s*${mark},`));
      expect(close, `${file} closes on a database that never went live`).toBeGreaterThan(-1);
      expect(close, `${file}: before the wait`).toBeLessThan(source.indexOf('waitForGoLiveRuns('));
      expect(close, `${file}: before the claim`).toBeLessThan(
        source.indexOf(`claimGoLiveRun(${mark}`),
      );
      expect(source.slice(close, close + 200), `${file} stops there`).toMatch(/\)\s*\)\s*return;/);
    }
    // «Went live» is the vehicle import's done mark — the one the signatories step asks too.
    const helper = code('src/modules/fleet/go-live/never-live.ts');
    expect(helper).toContain("{ key: VEHICLE_GO_LIVE_MARK, status: 'done' }");
    expect(helper).toContain('finishGoLiveRun(key, { ...NOT_LIVE_OUTCOME })');
  });

  it('is skipped under test, or every integration suite imports 209 cars', () => {
    const source = code('src/modules/fleet/go-live/vehicles.ts');
    expect(source).toMatch(
      /startVehicleGoLive\s*=\s*\(\):\s*void\s*=>\s*\{\s*\n\s*if \(isTest\) return;/,
    );
    const photos = code('src/modules/fleet/go-live/driver-photos.ts');
    expect(photos).toMatch(
      /startDriverPhotosGoLive\s*=\s*\(\):\s*void\s*=>\s*\{\s*\n\s*if \(isTest\) return;/,
    );
    const odometer = code('src/modules/fleet/go-live/odometer.ts');
    expect(odometer).toMatch(
      /startOdometerGoLive\s*=\s*\(\):\s*void\s*=>\s*\{\s*\n\s*if \(isTest\) return;/,
    );
    const maintenance = code('src/modules/fleet/go-live/maintenance.ts');
    expect(maintenance).toMatch(
      /startMaintenanceGoLive\s*=\s*\(\):\s*void\s*=>\s*\{\s*\n\s*if \(isTest\) return;/,
    );
    expect(code('src/modules/fleet/go-live/violations.ts')).toMatch(
      /startViolationsGoLive\s*=\s*\(\):\s*void\s*=>\s*\{\s*\n\s*if \(isTest\) return;/,
    );
    expect(code('src/modules/fleet/go-live/accidents.ts')).toMatch(
      /startAccidentsGoLive\s*=\s*\(\):\s*void\s*=>\s*\{\s*\n\s*if \(isTest\) return;/,
    );
  });

  it('a car that fails records WHICH check failed, not «Validation failed»', () => {
    // Production recorded the message 209 times. The field and the reason live in `details`.
    const error = new ValidationError([
      { field: 'body.branchId', code: 'UNKNOWN', message: 'branch not found or inactive' },
    ]);
    expect(failureReason(error)).toBe(
      'Validation failed — body.branchId: branch not found or inactive',
    );
    expect(failureReason(new Error('plain'))).toBe('plain');
    expect(failureReason('text')).toBe('text');
    expect(code('src/modules/fleet/go-live/vehicles-import.ts')).toContain(
      'reason: failureReason(error)',
    );
  });

  it('matches a branch by FOLDED spelling — «أسيوط» in the data is «اسيوط» in /system', () => {
    // The production refusal: three of the seven branches were «missing» by one hamza each.
    for (const [data, system] of [
      ['أسيوط', 'اسيوط'],
      ['الأسكندرية', 'الاسكندرية'],
      ['أكتوبر', 'اكتوبر'],
      ['المهندسين', 'المهندسين'],
    ]) {
      expect(fold(data as string), `${data} ~ ${system}`).toBe(fold(system as string));
    }
    expect(fold('طنطا'), 'and different names stay different').not.toBe(fold('بورسعيد'));
    const source = code('src/modules/fleet/go-live/vehicles-import.ts');
    expect(source, 'the planner and the writer share one resolver').toContain(
      'await resolveBranches(',
    );
    expect(source, 'declared once').toContain('export const resolveBranches = async (');
    expect(source.split('resolveBranches(').length - 1, 'used twice — plan and apply').toBe(2);
    expect(source, 'no exact-only lookup is left').not.toContain('branchRepository.findByName(');
  });

  it('a deactivated branch is refused by the PLANNER, by the same rule the service applies', () => {
    // `findByName` matches any live branch; `assertBranch` demands `status === 'active'`. A plan
    // that only asked the first question claimed the run and failed every car on the second.
    const source = code('src/modules/fleet/go-live/vehicles-import.ts');
    expect(source).toContain("else if (found.status !== 'active') inactiveBranches.push(name);");
  });

  it('the run key is at v3 — v1 was cut off, v2 wrote no car, and neither must be resumed', () => {
    // v1 claimed a once-only mark, created the vehicle types and licence classes, and was killed
    // before the cars. v2 ran after the eight-screen reset and still wrote no car, for a reason
    // nobody could read. v3 runs after the reset that clears the vehicles too and records what it
    // finds on its own row. Resuming either earlier key would find its mark and do nothing.
    expect(VEHICLE_GO_LIVE_MARK).toBe('go-live:vehicles:v3');
  });

  it.each([
    [
      'src/modules/fleet/go-live/vehicles.ts',
      "'fleet go-live: partial import'",
      'VEHICLE_GO_LIVE_MARK',
    ],
    [
      'src/modules/fleet/go-live/driver-photos.ts',
      "'fleet go-live: partial driver scans'",
      'DRIVER_PHOTOS_GO_LIVE_MARK',
    ],
    [
      'src/modules/fleet/go-live/odometer.ts',
      "'fleet go-live: partial odometer import'",
      'ODOMETER_GO_LIVE_MARK',
    ],
    [
      'src/modules/fleet/go-live/maintenance.ts',
      "'fleet go-live: partial workshop import'",
      'MAINTENANCE_GO_LIVE_MARK',
    ],
    [
      'src/modules/fleet/go-live/violations.ts',
      "'fleet go-live: partial violations import'",
      'VIOLATIONS_GO_LIVE_MARK',
    ],
    [
      'src/modules/fleet/go-live/accidents.ts',
      "'fleet go-live: partial accidents import'",
      'ACCIDENTS_GO_LIVE_MARK',
    ],
  ])(
    '%s: a run that FAILS is not marked done, so the next boot takes it over',
    (path, partial, mark) => {
      // The whole reason the mark became a lease. `finishGoLiveRun` must sit on the success path
      // only; a failure returns first and leaves the lease to expire.
      const source = code(path);
      const failureReturn = source.indexOf(partial);
      const finish = source.indexOf(`finishGoLiveRun(${mark}`);
      expect(failureReturn).toBeGreaterThan(-1);
      expect(finish).toBeGreaterThan(failureReturn);
      const between = source.slice(failureReturn, finish);
      expect(between, 'the failure path returns before the run is finished').toContain('return;');
      expect(
        source.slice(0, failureReturn),
        'and the failure is written to the row first',
      ).toContain(`recordGoLiveFailure(${mark}`);
    },
  );
});

describe('the driver licence scans — one per driver, by employee code', () => {
  const employee = (code: string, status: 'active' | 'exited' = 'active') => ({
    employeeId: `id-${code}`,
    code,
    fullNameAr: `سائق ${code}`,
    status,
    branchId: null,
    departmentId: null,
    // The three HR facts the drivers registry orders by. Nothing here reads them — the photo
    // plan matches on the CODE — but the seam answers them, so the fake answers them too.
    phone: null,
    governorate: null,
    hiredAt: null,
    address: null,
  });

  it('is at v2, in its own folder beside the cars', () => {
    // v1 could not say why five scans were nobody's; v2 tells «no such employee» from «not a
    // driving seat» and re-runs, keeping every scan already attached.
    expect(DRIVER_PHOTOS_GO_LIVE_MARK).toBe('go-live:driver-photos:v2');
    expect(DRIVER_PHOTOS_DIR).toBe('driver-license-photos');
  });

  it('matches a file to a driving-seat employee by its stem, and by nothing else', () => {
    const plan = planDriverPhotos(
      ['9900026.jpg', '9900028.jpeg'],
      [employee('9900026'), employee('9900028')],
    );
    expect(plan.matched.map((m) => [m.file, m.code, m.employee.employeeId])).toEqual([
      ['9900026.jpg', '9900026', 'id-9900026'],
      ['9900028.jpeg', '9900028', 'id-9900028'],
    ]);
    expect(plan.unmatched).toEqual([]);
  });

  it('reports a stem that is nobody’s code, and does not guess', () => {
    const plan = planDriverPhotos(['9900026.jpg', '9999999.jpg'], [employee('9900026')]);
    expect(plan.matched.map((m) => m.code)).toEqual(['9900026']);
    expect(plan.unmatched).toEqual(['9999999.jpg']);
  });

  it('sets aside a driver who has left — a profile cannot be opened for them', () => {
    const plan = planDriverPhotos(['9900026.jpg'], [employee('9900026', 'exited')]);
    expect(plan.matched).toEqual([]);
    expect(plan.exited).toEqual(['9900026.jpg']);
  });

  it('refuses a file that is not an image, and a code under two names', () => {
    const plan = planDriverPhotos(
      ['9900026.jpg', '9900026.png', 'notes.txt', '.DS_Store'],
      [employee('9900026')],
    );
    expect(plan.notImages).toEqual(['.DS_Store', 'notes.txt']);
    expect(plan.duplicates).toEqual(['9900026']);
    expect(plan.matched.map((m) => m.file)).toEqual(['9900026.jpg']);
  });

  it('takes exactly the image types the registry takes', () => {
    expect(Object.keys(MIME).sort()).toEqual(['.jpeg', '.jpg', '.png', '.webp']);
  });
});

describe('the go-live reset runs first, once, and spares what it was told to', () => {
  const seed = code('src/modules/fleet/fleet.seed.ts');

  it('fleet.seed.ts runs it before any catalog row is ensured', () => {
    // The vocabulary is seeded into the same collection the reset clears. Run the reset after it
    // and every boot would seed 167 names and then delete them.
    const reset = seed.indexOf('await startGoLiveReset()');
    const firstEnsure = seed.indexOf('fleetCatalogItemService.ensure(');
    expect(reset).toBeGreaterThan(-1);
    expect(firstEnsure).toBeGreaterThan(-1);
    expect(reset).toBeLessThan(firstEnsure);
  });

  it('spares exactly the five things the owner named, and nothing it was not told to', () => {
    const source = code('src/modules/fleet/go-live/reset.ts');
    // «ما عدا أنواع المخالفات و السواقيين و وظيفة السائق و تخصص السائق ورخصة السائق».
    for (const kind of [
      'violationType',
      'driverJob',
      'driverSpecialization',
      'driverLicenseType',
    ]) {
      expect(source, `${kind} is protected`).toContain(`'${kind}'`);
    }
    // The drivers registry is on the owner's protected list and the vehicle types were never
    // named — neither model may even be imported here. The VEHICLES joined the list at v2
    // («امسح الداتا fleet/maintenance-alarms اللى هنا بالمره» — that board is a view over them).
    expect(source).not.toContain('FleetDriverProfileModel');
    expect(source).not.toContain('FleetVehicleTypeModel');
    expect(source).toContain('gone(FleetVehicleModel)');
  });

  it('is at v2 — v1 spared the vehicles, and the owner asked for them too', () => {
    expect(code('src/modules/fleet/go-live/reset.ts')).toContain("'go-live:reset:v2'");
  });
});

describe('the go-live data does NOT ship with the build', () => {
  it('tsup copies nothing into dist/ — no `publicDir`, so no data reaches the image', () => {
    expect(code('tsup.config.ts')).not.toMatch(/publicDir\s*:/u);
  });

  it('a step started without a folder finds none in this tree, and imports nothing', () => {
    // `resolveGoLiveDataDir` still looks beside the bundle and in the source tree; neither holds
    // the data now, so a dormant step that somebody starts by mistake reports «not in this build».
    expect(resolveGoLiveDataDir()).toBeNull();
    expect(existsSync(join(API_ROOT, 'assets'))).toBe(false);
  });

  it('no go-live spec reads a real file — every one builds its own synthetic folder', () => {
    const specs = [
      ...readdirSync(HERE)
        .filter((name) => name.endsWith('.spec.ts'))
        .map((name) => join('src/modules/fleet/go-live', name)),
      ...readdirSync(join(API_ROOT, 'tests', 'integration'))
        .filter((name) => name.startsWith('fleet-go-live') && name.endsWith('.spec.ts'))
        .map((name) => join('tests/integration', name)),
    ];
    expect(specs.length).toBeGreaterThan(10);
    for (const spec of specs) {
      const source = code(spec);
      expect(source, `${spec} reads no folder of real data`).not.toMatch(
        /resolveGoLiveDataDir\(\)\s*as string|['"]assets['"]\s*,\s*['"]fleet-go-live['"]/u,
      );
    }
  });
});

describe('a go-live folder, as the steps read one — SYNTHETIC', () => {
  // The layout a step is handed (`run…GoLive(dataDir)`): the cars' export, their licence scans
  // named for the car, the drivers' scans named for a seven-digit employee code. Invented cars,
  // test plates, codes outside the company's range and scans of nobody.
  const dir = mkdtempSync(join(tmpdir(), 'fleet-go-live-layout-'));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));
  const car = (code: string, n: number, over: Record<string, unknown> = {}) => ({
    car_type: 'سوزوكى',
    car_code: code,
    plate_num: `ا ب ${String(n).padStart(4, '0')}`,
    chassis_num: `TEST-CH-${String(n)}`,
    motor_num: `TEST-EN-${String(n)}`,
    joining_date: { $date: '2025-02-24T00:00:00.000Z' },
    expiry_date: { $date: '2026-09-04T00:00:00.000Z' },
    licens: 'برقاش م',
    branch: 'المهندسين',
    department: 'نقل اموال',
    deleted: 0,
    ...over,
  });
  writeFileSync(
    join(dir, 'cars.json'),
    JSON.stringify([
      car('150', 1, { license_photo: '/uploads/cars_license_photos/150.jpg' }),
      car('151', 2, { license_photo: '/uploads/cars_license_photos/151.jpg' }),
      car('152', 3),
      // The legacy system's own test rows: deleted, sharing one code — dropped before anything.
      car('3333', 4, { deleted: 1 }),
      car('3333', 5, { deleted: 1 }),
    ]),
  );
  mkdirSync(join(dir, 'license-photos'));
  for (const name of ['150.jpg', '151.jpg']) writeFileSync(join(dir, 'license-photos', name), '');
  mkdirSync(join(dir, DRIVER_PHOTOS_DIR));
  for (const name of ['9900026.jpg', '9900028.jpeg']) {
    writeFileSync(join(dir, DRIVER_PHOTOS_DIR, name), '');
  }

  it('the cars are read, the deleted test rows dropped and counted', () => {
    const parsed = parseCars(JSON.parse(readFileSync(join(dir, 'cars.json'), 'utf8')));
    expect(parsed.rejected, 'every row can be read').toEqual([]);
    expect(parsed.cars.map((c) => c.code)).toEqual(['150', '151', '152']);
    expect(parsed.skippedDeleted).toBe(2);
  });

  it('every licence scan is named for a car in the export', () => {
    const parsed = parseCars(JSON.parse(readFileSync(join(dir, 'cars.json'), 'utf8')));
    const named = new Set(parsed.cars.map((c) => c.photo).filter((p): p is string => p !== null));
    // A scan nobody's row points at would be imported by nothing and noticed by no one.
    for (const photo of readdirSync(join(dir, 'license-photos'))) {
      expect(named.has(photo), `${photo} belongs to a car`).toBe(true);
    }
  });

  it('every driver scan is named for a seven-digit employee code, none twice', () => {
    const photos = readdirSync(join(dir, DRIVER_PHOTOS_DIR));
    // A seven-digit employee code and an image extension the registry takes. Anything else
    // would be refused by the step.
    for (const photo of photos) expect(photo, photo).toMatch(/^\d{7}\.(jpg|jpeg|png|webp)$/u);
    const stems = photos.map((photo) => photo.replace(/\.[^.]+$/u, ''));
    expect(new Set(stems).size, 'one scan per driver').toBe(photos.length);
    const plan = planDriverPhotos(photos, []);
    expect(plan.notImages).toEqual([]);
    expect(plan.duplicates).toEqual([]);
  });

  it('the run keys stay where production left them', () => {
    expect(ODOMETER_GO_LIVE_MARK).toBe('go-live:odometer:v4');
    expect(MAINTENANCE_GO_LIVE_MARK).toBe('go-live:maintenance:v3');
    expect(VIOLATIONS_GO_LIVE_MARK).toBe('go-live:violations:v3');
    expect(ACCIDENTS_GO_LIVE_MARK).toBe('go-live:accidents:v3');
    expect([CARS_LOG_FILE, CAR_MAINTENANCE_FILE, CAR_VIOLATIONS_FILE, FLEET_ACCIDENT_FILE]).toEqual(
      ['cars-log.json', 'car-maintenance.json', 'car-violations.json', 'fleet-accident.json'],
    );
  });
});
