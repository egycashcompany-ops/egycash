import { defineConfig } from 'tsup';

export default defineConfig({
  /**
   * THE OPERATOR CLIs ARE BUILT TOO, and that is not a convenience — without it they do not exist
   * on the deployed machine at all.
   *
   * The image installs with `--omit=dev`, so `tsx` is not there and `npm run import:vehicles`
   * cannot run; the only things that exist are the files listed here. The go-live imports are run
   * ONCE, from the service shell, exactly the way the deployment guide already runs the seed:
   *
   *   node apps/api/dist/fleet-vocabulary.cli.js --write
   *   node apps/api/dist/fleet-vehicles-import.cli.js --file ./cars.json --photos ./photos --write
   */
  entry: [
    'src/server.ts',
    'src/worker.ts',
    'src/seed.ts',
    'src/fleet-vocabulary.cli.ts',
    'src/fleet-vehicles-import.cli.ts',
    // rescan:files — run once, on the day the scanner is switched on, from the service shell.
    'src/rescan-files.cli.ts',
    // migrate:org-catalog (P-ORG-2) — the dry run and the write both happen on the service shell
    // against the live database; `npm run migrate:org-catalog` needs tsx and cannot run there.
    'src/migrate-org-catalog.cli.ts',
    // backfill:weapon-licences (ADR-042, SEC-3) — the dry run and the write both happen on the
    // service shell against the live database, and the write is part of the SEC-3 release.
    'src/weapon-licence-backfill.cli.ts',
    // db:sync-indexes — the Railway pre-deploy command (railway.json) runs this before every api
    // deploy, so it has to exist on the image like the CLIs above.
    'src/sync-indexes.cli.ts',
  ],
  format: ['esm'],
  target: 'node22',
  platform: 'node',
  sourcemap: true,
  clean: true,
  /**
   * THE GO-LIVE DATA SHIPS WITH THE BUILD — `assets/fleet-go-live/` is copied into `dist/`.
   *
   * It is 209 cars and 56 licence scans, and this copy is the only way they reach the running
   * machine: nobody uploads them, and the boot seed that imports them reads them from beside
   * itself (`go-live/vehicles.ts` resolves `dist/fleet-go-live` first, then the source tree for
   * `tsx`). Bundling would not do it — esbuild inlines what is imported, and 23MB of JPEG is read
   * from disk by path, not imported.
   *
   * Drop this line and the boot logs «the vehicle data is not in this build» and imports nothing,
   * which is the honest failure but still a failure.
   */
  publicDir: 'assets',
  // The contracts workspace package is compiled into the bundle so the runtime
  // image needs only the api's own node_modules.
  noExternal: ['@ecms/contracts'],
  /**
   * NEVER BUNDLE ExcelJS.
   *
   * It is CommonJS and calls `require('crypto')` at module scope. Bundled into an ESM output there
   * is no `require`, so esbuild's shim throws `Dynamic require of "crypto" is not supported` — and
   * because the roster importer is reached from the HR router, that threw during the API's and the
   * worker's IMPORT phase and crash-looped both of them before a single line of ours ran. It cost a
   * production outage; left external, Node loads it as the CJS package it is.
   *
   * It is also a real runtime dependency now (it was a devDependency while only the CLI read
   * workbooks), so `npm ci --omit=dev` installs it in the image — which is what external requires.
   *
   * JSZip, for the same reason. It is CommonJS too, and the ATM register import loads it with
   * `await import('jszip')` to open the uploaded workbook in memory and hand ExcelJS a reduced zip
   * (modules/atm/register/import/read-register-workbook.ts) — bundled, it would meet the same
   * missing `require`. It is a declared runtime dependency of the api, so the image installs it.
   */
  external: ['exceljs', 'jszip'],
});
