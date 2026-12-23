// The operator CLIs have to EXIST on the deployed machine.
//
// The image installs with `--omit=dev`, so `tsx` is not there and no `npm run …` script that uses
// it can run. What exists is exactly what tsup emits — which is why the go-live imports are listed
// as build entries and run the way the deployment guide runs the seed:
//
//   node apps/api/dist/fleet-vocabulary.cli.js --write
//   node apps/api/dist/fleet-vehicles-import.cli.js --file ./cars.json --photos ./photos --write
//
// Dropping one from the entry list breaks nothing locally — `npm run import:vehicles` still works
// through tsx — and is invisible until somebody on a production shell finds the file is not there.
// This is what makes that loud.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const HERE = dirname(fileURLToPath(import.meta.url));
const CONFIG = readFileSync(join(HERE, '../tsup.config.ts'), 'utf8');
// What is set in each Railway service's settings, as recorded in the repository (Railway does not
// read the record; railway-services.spec.ts and docs/09-guides/railway-deployment.md §0).
const RAILWAY = JSON.parse(
  readFileSync(join(HERE, '../../../infra/railway/services.json'), 'utf8'),
) as {
  services: Record<
    string,
    { deploy: { preDeployCommand: string[] | null; preDeployTimeout: number | null } }
  >;
};
const PKG = JSON.parse(readFileSync(join(HERE, '../package.json'), 'utf8')) as {
  scripts: Record<string, string>;
  devDependencies: Record<string, string>;
  dependencies: Record<string, string>;
};

describe('the operator CLIs reach the deployed image', () => {
  const CLIS = [
    'src/fleet-vocabulary.cli.ts',
    'src/fleet-vehicles-import.cli.ts',
    // The backlog rescan runs on the deployed image too — on the day the scanner is switched on.
    'src/rescan-files.cli.ts',
    // And the org-catalog migration: a dry run against the live database is the whole point.
    'src/migrate-org-catalog.cli.ts',
    // The ADR-042 weapon-licence backfill, for the same reason: its `--write` IS the SEC-3 release
    // step, run on the service shell, and its re-run is the documented remedy for the drift window.
    'src/weapon-licence-backfill.cli.ts',
    // The index sync is not run by hand at all — Railway runs it before every api deploy.
    'src/sync-indexes.cli.ts',
    // The sealed-secrets count (DB-4, DB-6): its whole point is the live database and each service's own
    // key ring, so it runs on the api's and the worker's shells, never through tsx.
    'src/secrets-at-rest.cli.ts',
  ];

  it('builds every go-live CLI, not only the long-running services', () => {
    const entry = CONFIG.slice(
      CONFIG.indexOf('entry: ['),
      CONFIG.indexOf(']', CONFIG.indexOf('entry: [')),
    );
    for (const cli of CLIS) {
      expect(entry, `${cli} is a build entry`).toContain(cli);
    }
    // The services stay, obviously — this is an addition, not a replacement.
    for (const service of ['src/server.ts', 'src/worker.ts', 'src/seed.ts']) {
      expect(entry).toContain(service);
    }
  });

  it('is the ONLY way they can run there — tsx is dev-only', () => {
    // If tsx were a runtime dependency the npm scripts would work on the image and the entries
    // above would be a convenience. It is not, so they are the mechanism.
    expect(PKG.devDependencies.tsx, 'tsx is a devDependency').toBeDefined();
    expect(PKG.dependencies.tsx, 'and not a runtime one').toBeUndefined();
    for (const script of ['seed:fleet-vocabulary', 'import:vehicles']) {
      expect(PKG.scripts[script], `${script} runs through tsx, so it is local-only`).toContain(
        'tsx',
      );
    }
  });
});

describe('every api deploy builds the indexes the schemas declare', () => {
  // `autoIndex` is off in production, so without this step a new index — or a new collection's
  // indexes — reaches production only if somebody remembers to build it by hand.
  it('runs the index sync before the new deployment starts', () => {
    // The api service's Pre-deploy Command.
    expect(RAILWAY.services['Egycash ECMS']?.deploy.preDeployCommand).toEqual([
      'npm run db:sync-indexes -w apps/api',
    ]);
  });

  it('runs it from the built image, where tsx does not exist', () => {
    expect(PKG.scripts['db:sync-indexes']).toBe('node dist/sync-indexes.cli.js');
  });

  it('never holds a deploy back — every way out of the step exits 0', () => {
    // Railway does not start a deployment whose pre-deploy command fails, and the api has run
    // without these indexes so far: a failing step would block every release for nothing. This
    // covers the step once it runs; an environment env.ts rejects fails at import, as the app
    // itself would.
    const cli = readFileSync(join(HERE, 'sync-indexes.cli.ts'), 'utf8');
    const exits = cli.match(/process\.exit\([^)]*\)/g) ?? [];
    expect(exits.length).toBeGreaterThan(0);
    expect(exits.every((call) => call === 'process.exit(0)')).toBe(true);
    expect(cli).not.toContain('process.exitCode');
  });

  it('is given the time its own watchdog allows', () => {
    // The step stops itself after WATCHDOG_MS and exits 0. A Railway Pre-deploy Timeout shorter
    // than that kills it first, and a killed pre-deploy command fails the deploy — so the api
    // service's timeout is left empty, or set a minute or more beyond the watchdog
    // (docs/09-guides/railway-deployment.md §4a).
    const cli = readFileSync(join(HERE, 'sync-indexes.cli.ts'), 'utf8');
    const minutes = /^const WATCHDOG_MS = (\d+) \* 60_000;$/m.exec(cli)?.[1];
    expect(minutes, 'sync-indexes.cli.ts declares WATCHDOG_MS in minutes').toBeDefined();
    const timeout = RAILWAY.services['Egycash ECMS']?.deploy.preDeployTimeout;
    expect(timeout, 'the record holds the api service Pre-deploy Timeout').not.toBeUndefined();
    if (timeout !== null && timeout !== undefined) {
      expect(timeout).toBeGreaterThanOrEqual(Number(minutes) * 60 + 60);
    }
  });
});
