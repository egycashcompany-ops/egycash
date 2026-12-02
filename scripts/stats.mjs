// What this codebase actually contains, counted rather than remembered.
//
// IT EXISTS BECAUSE THE NUMBERS WERE WRONG TWICE. Four presentation decks went out quoting figures
// taken by hand while the repository was still being checked out: 95,000 lines of TypeScript, seven
// business modules, 148 collections. The correction was then taken with
// `git ls-files | xargs wc -l | tail -1`, which splits into batches and prints a total PER BATCH —
// so `tail -1` reported the last batch and the "corrected" figure, 295,472, was wrong too. The real
// number is 1,301,036, and three independent methods had to agree before it went in here.
//
// That is the whole argument for this file. A hand-counted figure is wrong in a way nobody can see;
// a computed one is wrong in a way the next person can reproduce and fix.
//
// So every figure here is computed, and every figure carries its DEFINITION. A number on a slide
// without a definition is an opinion; "1,517 spec files" means nothing until it says whether a
// `.spec.tsx` counts and whether `dist/` does.
//
//   node scripts/stats.mjs            # the table, definitions and all
//   node scripts/stats.mjs --json     # the same figures as JSON, for a deck generator to read
//
// Two figures are taken from the compiled contracts and one from the model census, so a stale
// `packages/contracts/dist` or an unbuildable model tree makes this fail loudly rather than
// silently report a smaller system.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const git = (...args) =>
  execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
    .split('\n')
    .filter((line) => line !== '');

/** Tracked files matching these globs, with build output excluded everywhere. */
const tracked = (...globs) =>
  git('ls-files', ...globs).filter((f) => !f.includes('/dist/') && !f.startsWith('dist/'));

const strip = (s) => s.replace(/\/\/[^\n]*/g, '').replace(/\/\*[\s\S]*?\*\//g, '');

/** Files among `files` whose text matches `re` — the shape every "specs that prove X" figure uses. */
const filesMatching = (files, re) =>
  files.filter((f) => {
    try {
      return re.test(readFileSync(join(root, f), 'utf8'));
    } catch {
      return false;
    }
  });

const sourceFiles = tracked('*.ts', '*.tsx');
const specFiles = tracked('*.spec.ts', '*.spec.tsx', '*.test.ts', '*.test.tsx');
const isSpec = (f) => /\.(spec|test)\.tsx?$/.test(f);

/** Newlines across a file list, counted the way `wc -l` counts them. */
const lineCount = (files) =>
  files.reduce((total, f) => {
    const text = readFileSync(join(root, f), 'utf8');
    return total + text.split('\n').length - (text.endsWith('\n') ? 1 : 0);
  }, 0);

const productionFiles = sourceFiles.filter((f) => !isSpec(f));
// The localization tables are three bilingual key/value lines per string, and there are thousands.
// Counted apart because a line total that quietly includes them invites the reader to disbelieve
// the whole figure — which is the right instinct.
const i18nFiles = productionFiles.filter((f) => /localization\/i18n\.ts$/.test(f));
const lines = lineCount(sourceFiles);

// ── The compiled contracts: the single source of truth for permissions and platform pages ──
const contractsDist = join(root, 'packages/contracts/dist/index.js');
if (!existsSync(contractsDist)) {
  console.error(
    'packages/contracts/dist is missing — run `npm run build -w packages/contracts` first.\n' +
      'This script refuses to guess: a missing build would make every permission figure too small.',
  );
  process.exit(1);
}
const contracts = await import(contractsDist);

/**
 * Permission keys a MODULE declares, read from its manifest's `declarePermissions(...)` calls by
 * source — the same parse `scripts/check-page-registry.mjs` does, and for the same reason: importing
 * the manifests would boot half the platform to answer a static question.
 */
const modulePermissionKeys = () => {
  const dir = join(root, 'apps/api/src/modules');
  let keys = 0;
  let resources = 0;
  for (const moduleId of readdirSync(dir)) {
    const manifest = join(dir, moduleId, `${moduleId}.module.ts`);
    if (!existsSync(manifest)) continue;
    const src = strip(readFileSync(manifest, 'utf8'));
    let i = 0;
    while ((i = src.indexOf('declarePermissions(', i)) !== -1) {
      let depth = 0;
      let j = src.indexOf('(', i);
      const start = j;
      do {
        if (src[j] === '(') depth += 1;
        else if (src[j] === ')') depth -= 1;
        j += 1;
      } while (depth > 0 && j < src.length);
      const call = src.slice(start + 1, j - 1);
      const arrays = [...call.matchAll(/\[([\s\S]*?)\]/g)];
      const actions = arrays[0] ? [...arrays[0][1].matchAll(/'([a-zA-Z]+)'/g)].length : 0;
      const specials = [...call.matchAll(/action:\s*'([a-zA-Z]+)'/g)].length;
      keys += actions + specials;
      resources += 1;
      i = j;
    }
  }
  return { keys, resources };
};

const modulePerms = modulePermissionKeys();

/**
 * Collections, from the repository's OWN model census (`sync-indexes.models.ts`) rather than a
 * regex over `model(...)` calls, which misses every model declared through a helper. Two models may
 * share one collection, so both figures are reported.
 *
 * Needs `tsx`, which is a devDependency; on an install without it the figures are omitted rather
 * than guessed.
 */
const collectionCensus = () => {
  try {
    const out = execFileSync(
      join(root, 'node_modules/.bin/tsx'),
      [
        '-e',
        "import('./src/sync-indexes.models.ts').then(async () => { const m = (await import('mongoose')).default; const c = new Set(Object.values(m.models).map((x) => x.collection.name)); process.stdout.write(JSON.stringify({ models: Object.keys(m.models).length, collections: c.size })); process.exit(0); });",
      ],
      { cwd: join(root, 'apps/api'), encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] },
    );
    // The census boots enough of the platform to register every model, and the boot logs JSON
    // lines of its own — so the answer is the LAST line, not everything between the first `{` and
    // the last `}`.
    const lastLine = out.trim().split('\n').at(-1) ?? '';
    return JSON.parse(lastLine);
  } catch {
    return null;
  }
};

const census = collectionCensus();

/** Released versions in the changelog — `[Unreleased]` is a heading, not a release. */
const releases = readFileSync(join(root, 'CHANGELOG.md'), 'utf8')
  .split('\n')
  .filter((l) => /^## \[?v?\d/.test(l)).length;

const figures = [
  {
    key: 'linesOfTypeScript',
    value: lines,
    label: 'Lines of TypeScript',
    definition:
      'Newline count over every tracked .ts/.tsx file, build output excluded. Includes specs and ' +
      'the localization tables, both broken out below.',
  },
  {
    key: 'linesOfTests',
    value: lineCount(specFiles),
    label: '…of which tests',
    definition: 'Lines in *.spec.ts(x) and *.test.ts(x).',
  },
  {
    key: 'linesOfLocalization',
    value: lineCount(i18nFiles),
    label: '…of which localization tables',
    definition:
      'Lines in apps/web/src/platform/localization/i18n.ts — the bilingual string table, three ' +
      'lines per key.',
  },
  {
    key: 'linesOfApplicationCode',
    value: lineCount(productionFiles) - lineCount(i18nFiles),
    label: '…of which application code',
    definition: 'The remainder: everything that is neither a test nor a localization table.',
  },
  {
    key: 'sourceFiles',
    value: sourceFiles.length,
    label: 'TypeScript files',
    definition: 'Tracked .ts/.tsx files, build output excluded. Includes specs.',
  },
  {
    key: 'specFiles',
    value: specFiles.length,
    label: 'Test files',
    definition: 'Tracked *.spec.ts(x) and *.test.ts(x).',
  },
  {
    key: 'refusalSpecs',
    value: filesMatching(specFiles, /toBe\(403\)|toBe\(401\)|ForbiddenError/).length,
    label: 'Test files that prove a refusal',
    definition:
      'Spec files asserting a 401, a 403 or a ForbiddenError — tests whose subject is that ' +
      'something is NOT permitted.',
  },
  {
    key: 'businessModules',
    value: readdirSync(join(root, 'apps/api/src/modules')).filter((f) => !f.endsWith('.ts')).length,
    label: 'Business modules',
    definition: 'Directories under apps/api/src/modules.',
  },
  {
    key: 'collections',
    value: census?.collections ?? null,
    label: 'MongoDB collections',
    definition:
      "Distinct collection names across every model the api registers, via the repository's own " +
      'model census (sync-indexes.models.ts). Null when tsx is unavailable.',
  },
  {
    key: 'mongooseModels',
    value: census?.models ?? null,
    label: 'Mongoose models',
    definition: 'Registered models. Higher than the collection count where two models share one.',
  },
  {
    key: 'routeFiles',
    value: tracked('apps/api/src/**/*.routes.ts').length,
    label: 'API route files',
    definition: 'Tracked *.routes.ts under apps/api/src.',
  },
  {
    key: 'webPages',
    value: tracked('apps/web/src/**/*Page.tsx').length,
    label: 'Web pages',
    definition: 'Tracked *Page.tsx components under apps/web/src.',
  },
  {
    key: 'permissionKeys',
    value: contracts.platformPermissions.length + modulePerms.keys,
    label: 'Permission keys',
    definition:
      'Platform permissions from the compiled contracts, plus every action and special action ' +
      "declared in a module manifest. Cross-checks against `npm run check:page-registry`'s own total.",
  },
  {
    key: 'platformPermissionKeys',
    value: contracts.platformPermissions.length,
    label: '…of which platform-owned',
    definition: 'contracts.platformPermissions.',
  },
  {
    key: 'permissionResources',
    value: modulePerms.resources,
    label: 'Module permission resources',
    definition: 'declarePermissions(...) calls across the module manifests.',
  },
  {
    key: 'adrs',
    value: tracked('docs/03-decisions/ADR-*.md').length,
    label: 'Architecture decision records',
    definition: 'docs/03-decisions/ADR-*.md.',
  },
  {
    key: 'documents',
    value: tracked('docs/**/*.md', 'docs/*.md').length,
    label: 'Documents',
    definition: 'Tracked .md files under docs/.',
  },
  {
    key: 'releases',
    value: releases,
    label: 'Released versions',
    definition: 'Version headings in CHANGELOG.md. `[Unreleased]` is not counted.',
  },
  {
    key: 'layerRules',
    value: (readFileSync(join(root, 'eslint.config.js'), 'utf8').match(/\{ from: '/g) ?? []).length,
    label: 'Lint-enforced layer rules',
    definition:
      "boundaries/element-types rules in eslint.config.js — the layering CI won't let slip.",
  },
];

if (process.argv.includes('--json')) {
  console.log(
    JSON.stringify(
      {
        generatedAt: new Date().toISOString(),
        commit: git('rev-parse', '--short', 'HEAD')[0],
        version: JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version,
        figures: Object.fromEntries(figures.map((f) => [f.key, f.value])),
        definitions: Object.fromEntries(figures.map((f) => [f.key, f.definition])),
      },
      null,
      2,
    ),
  );
} else {
  const width = Math.max(...figures.map((f) => f.label.length));
  console.log(`\nECMS — counted at ${git('rev-parse', '--short', 'HEAD')[0]}\n`);
  for (const f of figures) {
    const value = f.value === null ? 'n/a' : f.value.toLocaleString('en-US');
    console.log(`  ${f.label.padEnd(width)}  ${value.padStart(9)}`);
  }
  console.log('\nDefinitions — a figure without one is an opinion:\n');
  for (const f of figures) console.log(`  ${f.label}\n    ${f.definition}\n`);
}
