// The catalog guard (G1): every piece of software the repository declares has a row on
// «البرمجيات والإصدارات», exactly one, and no row names something the repository no longer has.
//
// A new dependency cannot ship without a row — and, through the web app's i18n spec, without a
// purpose sentence in both languages. The model is app-version.spec.ts: the real package.json
// files, read from the tree.
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  SOFTWARE_COMPONENTS,
  SOFTWARE_PROBES,
  isSoftwareDevOnly,
  type SoftwareComponentDef,
} from '@ecms/contracts';
import {
  MANIFEST_FILES,
  REQUIREMENTS_FILE,
  ROOT,
  parseRequirements,
  type PackageJson,
} from '../../../../../scripts/gen-software-stack.mjs';
import { installedOf, type ApiProbes, type SoftwareStackSnapshot } from './software-stack.logic';
import { SOFTWARE_STACK_MANIFEST } from './software-stack.manifest';

const ADD_A_ROW =
  'add a catalog entry in packages/contracts/src/platform/software-stack-catalog.ts and its purpose in i18n';

const FIELDS = [
  'dependencies',
  'devDependencies',
  'optionalDependencies',
  'peerDependencies',
] as const;

const manifests: { file: string; json: PackageJson }[] = MANIFEST_FILES.map((file) => ({
  file,
  json: JSON.parse(readFileSync(join(ROOT, file), 'utf8')) as PackageJson,
}));

const rootManifest = manifests.find((m) => m.file === 'package.json')?.json ?? {};
const workspaceFiles = new Set([
  'package.json',
  ...((rootManifest['workspaces'] as string[] | undefined) ?? []).map((w) => `${w}/package.json`),
]);

/** Every declared dependency: name, file, and whether that file ships it (a prod declaration). */
const declarations = manifests.flatMap(({ file, json }) =>
  FIELDS.flatMap((field) =>
    Object.keys(json[field] ?? {})
      .filter((name) => !name.startsWith('@ecms/'))
      .map((name) => ({
        name,
        file,
        // A manifest outside the workspaces is a tool of its own (the decks, the OCR e2e suite):
        // nothing it declares ships with the system.
        shipped: workspaceFiles.has(file) && field !== 'devDependencies',
      })),
  ),
);

const registryRows = SOFTWARE_COMPONENTS.filter((c) => c.kind === 'npm' || c.kind === 'python');

describe('every dependency has exactly one row', () => {
  it('(a) maps every name in every package.json to one catalog entry', () => {
    const problems: string[] = [];
    for (const { name, file } of declarations) {
      const owners = SOFTWARE_COMPONENTS.filter((c) => c.packages.includes(name));
      if (owners.length === 0) problems.push(`${name} (${file}) has no row — ${ADD_A_ROW}`);
      if (owners.length > 1) {
        problems.push(
          `${name} (${file}) is on ${owners.map((c) => c.id).join(', ')} — one row only`,
        );
      }
    }
    expect(problems).toEqual([]);
  });

  it('(b) knows every package.json in the repository', () => {
    const SKIP = new Set(['node_modules', '.git', 'dist', 'coverage']);
    const found: string[] = [];
    const walk = (dir: string): void => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        if (entry.isDirectory()) {
          if (!SKIP.has(entry.name)) walk(join(dir, entry.name));
        } else if (entry.name === 'package.json') {
          found.push(relative(ROOT, join(dir, entry.name)).split('\\').join('/'));
        }
      }
    };
    walk(ROOT);
    // A name here: add it to MANIFEST_FILES in scripts/gen-software-stack.mjs, then give its
    // dependencies rows.
    expect(found.filter((file) => !MANIFEST_FILES.includes(file)).sort()).toEqual([]);
  });

  it('(c) maps every pinned Python requirement to one python row', () => {
    const pins = parseRequirements(readFileSync(join(ROOT, REQUIREMENTS_FILE), 'utf8')).filter(
      (p) => p.version !== null,
    );
    expect(pins.length).toBeGreaterThan(0);
    for (const pin of pins) {
      const owners = SOFTWARE_COMPONENTS.filter(
        (c) =>
          c.kind === 'python' && c.packages.some((p) => p.toLowerCase() === pin.name.toLowerCase()),
      );
      expect(
        owners.map((c) => c.id),
        `${pin.name} — ${ADD_A_ROW}`,
      ).toHaveLength(1);
    }
  });

  it('(d) names nothing the repository no longer declares', () => {
    const declared = new Set(declarations.map((d) => d.name));
    const pinned = new Set(
      parseRequirements(readFileSync(join(ROOT, REQUIREMENTS_FILE), 'utf8')).map((p) =>
        p.name.toLowerCase(),
      ),
    );
    const stale = registryRows.flatMap((c) =>
      c.packages
        .filter((name) =>
          c.kind === 'python' ? !pinned.has(name.toLowerCase()) : !declared.has(name),
        )
        .map((name) => `${c.id}: ${name}`),
    );
    expect(stale).toEqual([]);
  });
});

describe('the rows say truthfully where they run', () => {
  it('(e) a development tool runs only in dev and CI, and nothing shipped claims to', () => {
    const problems: string[] = [];
    for (const c of SOFTWARE_COMPONENTS.filter((row) => row.kind === 'npm')) {
      const mine = declarations.filter((d) => c.packages.includes(d.name));
      const shipped = mine.some((d) => d.shipped);
      if (shipped && isSoftwareDevOnly(c.runsIn)) {
        problems.push(`${c.id} ships (a prod dependency) but runsIn says dev/ci only`);
      }
      if (!shipped && !isSoftwareDevOnly(c.runsIn)) {
        problems.push(`${c.id} is a development dependency everywhere but runsIn says it ships`);
      }
    }
    expect(problems).toEqual([]);
  });

  it('(f) gives every probe row and every image row a version source', () => {
    const probes: ApiProbes = {
      node: '22.12.0',
      npm: '10.9.2',
      mongo: '7.0.24',
      redis: '7.2.4',
      configured: { ocr: true, clamav: true, n8n: true },
    };
    const snapshot = {
      worker: {
        node: '22.12.0',
        chromium: '131.0.6778.85',
        chromiumConfigured: true,
        clamav: '1.4.1',
        clamavConfigured: true,
      },
    } as SoftwareStackSnapshot;
    const probed = SOFTWARE_COMPONENTS.filter((c) => c.probe !== undefined);
    // Every probe the contracts name is used by a row, and answers for it.
    expect(new Set(probed.map((c) => c.probe))).toEqual(new Set(SOFTWARE_PROBES));
    for (const c of probed) {
      const installed = installedOf(c, SOFTWARE_STACK_MANIFEST, probes, snapshot);
      expect(installed.source, c.id).toBe('probe');
      expect(installed.version, c.id).not.toBeNull();
    }
    const imaged = SOFTWARE_COMPONENTS.filter(
      (c): c is SoftwareComponentDef & { image: string } => c.image !== undefined,
    );
    for (const c of imaged) {
      expect(
        SOFTWARE_STACK_MANIFEST.images.some((i) => i.image === c.image),
        `${c.id}: no Dockerfile or compose file declares ${c.image}`,
      ).toBe(true);
      expect(installedOf(c, SOFTWARE_STACK_MANIFEST, probes, null).declared, c.id).not.toBeNull();
    }
  });

  it('reads every npm row’s installed version from the lockfile or an exact pin, where one exists', () => {
    const unknown = SOFTWARE_COMPONENTS.filter((c) => c.kind === 'npm')
      .map((c) => ({
        c,
        installed: installedOf(c, SOFTWARE_STACK_MANIFEST, {} as ApiProbes, null),
      }))
      .filter(({ installed }) => installed.version === null)
      .map(({ c }) => c.id);
    // Only the decks: a range in a manifest outside the lockfile has no installed version to read.
    expect(unknown).toEqual(['pptxgenjs']);
  });
});
