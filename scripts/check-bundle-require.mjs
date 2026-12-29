// Refuse a build that would crash on startup.
//
// WHY THIS EXISTS. `apps/api` ships as an ESM bundle. When esbuild bundles a CommonJS package that
// calls `require()` as it loads, it substitutes a shim that throws at RUNTIME —
//
//     Error: Dynamic require of "crypto" is not supported
//
// — and if that package is reachable from `server.ts` or `worker.ts`, the throw happens during the
// import phase, before any of our code runs. Both processes crash-loop and the platform is down.
//
// That is not hypothetical: adding the roster importer put ExcelJS in the HR router's import graph
// and did exactly this in production. Every check in CI was green — lint, typecheck, 5,500 tests,
// and `npm run build` itself, because the shim compiles perfectly and only fails when executed.
// The gap was that nothing ever RAN the built bundle.
//
// The fix for any offender is `external` in `tsup.config.ts`, plus moving it to `dependencies` so
// the runtime image installs it. This check is the tripwire, not the fix.
//
// THE OTHER WAY TO CRASH THERE is a named import an external CommonJS package does not give an ES
// module: `import { connection } from 'mongoose'` type-checks, passes under vitest, builds — and Node
// refuses to link the bundle (found by the review of 2026-12-22, before it shipped). So the bundle's
// own imports from packages are linked here by Node, from the bundle's folder, with none of its code.
//
// AND A THIRD: our own modules loaded in another order. One `await import()` of a file that reaches a
// model gives that model a chunk of its own, and the bundle then loads the models before the helpers
// they call as they load — `addOrgUnitIndexes is not a function`, on 2026-12-29, in both processes,
// with every check green. Under tsx and vitest the order is another one, so only the bundle shows it:
// each entrypoint is loaded here by itself, as Node loads it on the server, and stopped there.
import { execFile } from 'node:child_process';
import { readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';

const DIST = 'apps/api/dist';
// esbuild's shim, verbatim. It appears once per output file that needs it.
const MARKER = 'Dynamic require of';

const files = (await readdir(DIST)).filter((f) => f.endsWith('.js'));
if (files.length === 0) {
  console.error(`no bundle found in ${DIST} — run \`npm run build\` first`);
  process.exit(1);
}

const offenders = [];
for (const file of files) {
  const body = await readFile(join(DIST, file), 'utf8');
  if (!body.includes(MARKER)) continue;
  // Name what pulled it in, so the message points at the package to externalize rather than at a
  // hashed chunk nobody can act on.
  const packages = [...body.matchAll(/\.\.\/\.\.\/node_modules\/([^/'"]+)/gu)].map((m) => m[1]);
  offenders.push({ file, packages: [...new Set(packages)].slice(0, 10) });
}

if (offenders.length > 0) {
  console.error('bundle contains a dynamic-require shim — the API would crash on startup:\n');
  for (const o of offenders) {
    console.error(`  ${o.file}`);
    if (o.packages.length > 0) console.error(`    bundled CommonJS: ${o.packages.join(', ')}`);
  }
  console.error(
    '\nAdd the offending package to `external` in apps/api/tsup.config.ts, and move it',
  );
  console.error('to `dependencies` so the runtime image installs it.');
  process.exit(1);
}

/** Package → the names the bundle imports from it. */
const imported = new Map();
for (const file of files) {
  const body = await readFile(join(DIST, file), 'utf8');
  for (const [, whole, names, from] of body.matchAll(
    /^import (?:([\w$]+)(?:, )?)?(?:\{([^}]*)\})? from ["']([^"'./][^"']*)["'];?$/gmu,
  )) {
    const of = imported.get(from) ?? new Set();
    if (whole !== undefined) of.add('default');
    for (const name of (names ?? '').split(',')) {
      const own = name.trim().split(/\s+as\s+/u)[0];
      if (own !== '') of.add(own);
    }
    imported.set(from, of);
  }
}
const probe = join(DIST, 'link-check.mjs');
try {
  const statements = [...imported].map(
    ([from, names], at) =>
      `import { ${[...names].map((name, i) => `${name} as _${at}_${i}`).join(', ')} } from ${JSON.stringify(from)};`,
  );
  await writeFile(probe, `${statements.join('\n')}\nprocess.exit(0);\n`);
  await promisify(execFile)(process.execPath, [probe]);
} catch (error) {
  console.error(
    'the bundle imports a name its package does not export — the API would not start:\n',
  );
  console.error(
    String(error.stderr ?? error)
      .split('\n')
      .slice(0, 12)
      .join('\n'),
  );
  console.error(
    "\nImport the package whole (`import mongoose from 'mongoose'`) and read the name off it.",
  );
  process.exitCode = 1;
} finally {
  await rm(probe, { force: true });
}

// esbuild ends the name of every chunk with a hash of eight characters; an entrypoint has none.
const entrypoints = files.filter((file) => !/-[A-Z0-9]{8}\.js$/u.test(file));
const NOT_LOADED = 99;
const failures = await Promise.all(
  entrypoints.map(async (file) => {
    try {
      // `main()` has only begun when the import resolves, and it is given nowhere to connect to. A
      // command that ends by itself (its usage line, exit 1) has loaded: only NOT_LOADED is a failure.
      await promisify(execFile)(
        process.execPath,
        [
          '--input-type=module',
          '-e',
          `try { await import('./${file}'); } catch (error) { console.error(error); process.exit(${NOT_LOADED}); } process.exit(0);`,
        ],
        {
          cwd: DIST,
          env: {
            ...process.env,
            NODE_ENV: 'test',
            MONGO_URI: 'mongodb://127.0.0.1:1/none',
            REDIS_URL: 'redis://127.0.0.1:1',
          },
        },
      );
      return null;
    } catch (error) {
      if (error.code !== NOT_LOADED) return null;
      return {
        file,
        message: String(error.stderr || error)
          .trim()
          .split('\n')
          .slice(0, 8),
      };
    }
  }),
);
for (const failure of failures.filter((one) => one !== null)) {
  console.error(`${failure.file} does not load — the process would not start:\n`);
  console.error(`  ${failure.message.join('\n  ')}\n`);
  process.exitCode = 1;
}

if (process.exitCode !== 1) {
  console.log(
    `bundle OK — ${files.length} output files, no dynamic-require shim, imports from ${imported.size} packages link, ${entrypoints.length} entrypoints load`,
  );
}
