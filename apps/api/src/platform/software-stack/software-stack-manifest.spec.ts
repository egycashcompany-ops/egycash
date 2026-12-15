// The build manifest behind «البرمجيات والإصدارات»: what scripts/gen-software-stack.mjs reads out
// of the lockfile, the package.json files, the OCR requirements and the Dockerfiles — and that the
// committed file is exactly what it builds from this repository today.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  MANIFEST_TARGET,
  ROOT,
  buildSoftwareStackManifest,
  cycleOfTag,
  parseComposeImages,
  parseDockerfileImages,
  parseRequirements,
  readInputs,
  renderManifest,
  resolveFrom,
  type LockEntry,
  type SoftwareStackInputs,
} from '../../../../../scripts/gen-software-stack.mjs';
import { SOFTWARE_STACK_MANIFEST, parseSoftwareStackManifest } from './software-stack.manifest';

/** A small repository: one api workspace, one web workspace, and the lockfile cases that matter. */
const synthetic = (): SoftwareStackInputs => {
  const packages: Record<string, LockEntry> = {
    '': {
      name: 'root',
      workspaces: ['apps/api', 'apps/web', 'packages/contracts'],
      devDependencies: { prettier: '^3.0.0' },
    },
    'apps/api': {
      name: '@ecms/api',
      dependencies: { bullmq: '^5', ioredis: '^5', jszip: '^3.10.2' },
    },
    'apps/web': { name: '@ecms/web', dependencies: { '@ecms/contracts': '*', react: '^18' } },
    'packages/contracts': { name: '@ecms/contracts' },
    // A workspace link: our own, never a row.
    'node_modules/@ecms/contracts': { resolved: 'packages/contracts', link: true },
    // Hoisted ioredis, and bullmq's own older copy nested under it.
    'node_modules/ioredis': { version: '5.11.1', dependencies: { debug: '^4' } },
    'node_modules/bullmq': {
      version: '5.34.0',
      dependencies: { ioredis: '5.10.1', 'cycle-a': '1', exceljs: '4' },
      optionalDependencies: { fsevents: '2' }, // not installed: skipped
    },
    'node_modules/bullmq/node_modules/ioredis': {
      version: '5.10.1',
      dependencies: { debug: '^4' },
    },
    'node_modules/debug': { version: '4.4.3' },
    // A cycle: a → b → a must end.
    'node_modules/cycle-a': { version: '1.0.0', dependencies: { 'cycle-b': '1' } },
    'node_modules/cycle-b': { version: '1.0.0', dependencies: { 'cycle-a': '1' } },
    // jszip: the api's own newer copy, and the hoisted one exceljs resolves.
    'apps/api/node_modules/jszip': { version: '3.10.2' },
    'node_modules/exceljs': { version: '4.4.0', dependencies: { jszip: '^3.10.1' } },
    'node_modules/jszip': { version: '3.10.1' },
    // react with a peer, resolved from react-dom's own place.
    'node_modules/react': { version: '18.3.1', peerDependencies: { scheduler: '*' } },
    'node_modules/scheduler': { version: '0.23.2', optional: true },
    'node_modules/prettier': { version: '3.4.2', dev: true },
    'node_modules/devopt': { version: '1.0.0', devOptional: true },
  };
  return {
    lock: { lockfileVersion: 3, packages },
    manifests: {
      'package.json': {
        devDependencies: { prettier: '^3.0.0' },
        engines: { node: '>=22 <23', npm: '>=10' },
      },
      'apps/api/package.json': { dependencies: { bullmq: '^5', ioredis: '^5', jszip: '^3.10.2' } },
      'apps/web/package.json': { dependencies: { '@ecms/contracts': '*', react: '^18' } },
      'tools/decks/package.json': { dependencies: { pptxgenjs: '^4.0.1' } },
      'spikes/national-id-ocr/e2e/package.json': {
        devDependencies: { '@playwright/test': '1.49.1' },
      },
    },
    requirements:
      '# pinned\nnumpy==2.2.4\nPillow == 11.1.0  # images\nrequests>=2.31\n\n-r extra.txt\n',
    dockerfiles: {
      'spikes/national-id-ocr/Dockerfile':
        'FROM python:3.11-slim AS builder\nRUN true\nFROM python:3.11-slim AS runtime\nFROM runtime AS default\n',
      'infra/clamav/Dockerfile': 'FROM clamav/clamav:stable\n',
    },
    compose:
      'services:\n  mongo:\n    image: mongo:7\n  ocr:\n    image: ecms/nid-ocr:latest\n  mail:\n    image: "axllent/mailpit"\n',
    waivers: {
      advisories: [{ id: 'GHSA-x8j4-g9rr-8j87', package: 'react-router', until: '2027-01-01' }],
    },
    nvmrc: '22\n',
  };
};

const rowsOf = (m: ReturnType<typeof buildSoftwareStackManifest>, name: string) =>
  m.packages
    .filter(([n]) => n === name)
    .map(([, version, flags, via]) => ({ version, flags, via: via.map((i) => m.directNames[i]) }));

describe('resolving a dependency the way Node does', () => {
  const { packages } = synthetic().lock;

  it('tries the dependent’s own node_modules first, then walks up to the root', () => {
    expect(resolveFrom(packages, 'node_modules/bullmq', 'ioredis')).toBe(
      'node_modules/bullmq/node_modules/ioredis',
    );
    expect(resolveFrom(packages, 'apps/api', 'ioredis')).toBe('node_modules/ioredis');
    expect(resolveFrom(packages, 'apps/api', 'jszip')).toBe('apps/api/node_modules/jszip');
    expect(resolveFrom(packages, 'node_modules/exceljs', 'jszip')).toBe('node_modules/jszip');
  });

  it('is null for something not installed anywhere on the way up', () => {
    expect(resolveFrom(packages, 'node_modules/bullmq', 'fsevents')).toBeNull();
  });
});

describe('building the manifest', () => {
  const m = buildSoftwareStackManifest(synthetic());

  it('lists every direct dependency of every manifest, our own excepted', () => {
    expect(m.directNames).toEqual([
      '@playwright/test',
      'bullmq',
      'ioredis',
      'jszip',
      'pptxgenjs',
      'prettier',
      'react',
    ]);
    expect(m.direct.find((d) => d.name === 'jszip')).toEqual({
      workspace: 'apps/api',
      name: 'jszip',
      type: 'prod',
      range: '^3.10.2',
      path: 'apps/api/node_modules/jszip',
      version: '3.10.2',
    });
  });

  it('reads a manifest outside the lockfile by its exact pin, or not at all', () => {
    expect(m.direct.find((d) => d.name === '@playwright/test')).toMatchObject({
      type: 'dev',
      path: null,
      version: '1.49.1',
    });
    expect(m.direct.find((d) => d.name === 'pptxgenjs')).toMatchObject({
      path: null,
      version: null,
    });
  });

  it('keeps both copies of a package, each with the direct dependency that pulls it in', () => {
    expect(rowsOf(m, 'ioredis')).toEqual([
      { version: '5.10.1', flags: 0, via: ['bullmq'] },
      { version: '5.11.1', flags: 0, via: [] },
    ]);
    expect(rowsOf(m, 'jszip')).toEqual([
      { version: '3.10.1', flags: 0, via: ['bullmq'] },
      { version: '3.10.2', flags: 0, via: [] },
    ]);
    // One pair reached from two direct dependencies belongs to both.
    expect(rowsOf(m, 'debug')).toEqual([
      { version: '4.4.3', flags: 0, via: ['bullmq', 'ioredis'] },
    ]);
  });

  it('skips workspace links, follows peers and ends a cycle', () => {
    expect(m.packages.some(([name]) => name.startsWith('@ecms/'))).toBe(false);
    expect(rowsOf(m, 'scheduler')).toEqual([{ version: '0.23.2', flags: 2, via: ['react'] }]);
    expect(rowsOf(m, 'cycle-a')).toEqual([{ version: '1.0.0', flags: 0, via: ['bullmq'] }]);
    expect(rowsOf(m, 'cycle-b')).toEqual([{ version: '1.0.0', flags: 0, via: ['bullmq'] }]);
  });

  it('carries the lockfile’s dev, optional and devOptional flags', () => {
    expect(rowsOf(m, 'prettier')[0]?.flags).toBe(1);
    expect(rowsOf(m, 'scheduler')[0]?.flags).toBe(2);
    expect(rowsOf(m, 'devopt')[0]?.flags).toBe(4);
  });

  it('reads the Python pins, the runtime image and the container images', () => {
    expect(m.python.runtime).toEqual({
      file: 'spikes/national-id-ocr/Dockerfile',
      image: 'python',
      tag: '3.11-slim',
      cycle: '3.11',
    });
    expect(m.python.packages).toEqual([
      { name: 'numpy', version: '2.2.4' },
      { name: 'Pillow', version: '11.1.0' },
      { name: 'requests', version: null, spec: '>=2.31' },
    ]);
    // Our own image (`ecms/…`) and a stage built on an earlier stage are not third-party images.
    expect(m.images).toEqual([
      { file: 'docker-compose.yml', image: 'axllent/mailpit', tag: 'latest' },
      { file: 'docker-compose.yml', image: 'mongo', tag: '7' },
      { file: 'infra/clamav/Dockerfile', image: 'clamav/clamav', tag: 'stable' },
      { file: 'spikes/national-id-ocr/Dockerfile', image: 'python', tag: '3.11-slim' },
    ]);
    expect(m.declared).toEqual({ node: '>=22 <23', nvmrc: '22', npm: '>=10' });
    expect(m.waivers).toEqual([
      { id: 'GHSA-x8j4-g9rr-8j87', package: 'react-router', until: '2027-01-01' },
    ]);
  });

  it('is deterministic: the same inputs in any order give the same file and the same hash', () => {
    const shuffled = synthetic();
    const entries = Object.entries(shuffled.lock.packages).reverse();
    shuffled.lock.packages = Object.fromEntries(entries);
    const again = buildSoftwareStackManifest(shuffled);
    expect(renderManifest(again)).toBe(renderManifest(m));
    expect(m.hash).toMatch(/^[0-9a-f]{16}$/);
  });

  it('changes its hash when anything installed changes', () => {
    const bumped = synthetic();
    (bumped.lock.packages['node_modules/debug'] as LockEntry).version = '4.4.4';
    expect(buildSoftwareStackManifest(bumped).hash).not.toBe(m.hash);
  });

  it('renders a file the api’s own schema accepts', () => {
    expect(() => parseSoftwareStackManifest(JSON.parse(renderManifest(m)))).not.toThrow();
  });
});

describe('the small parsers', () => {
  it('reads a requirement line, its comment and a non-pinned spec', () => {
    expect(parseRequirements('opencv-python-headless==4.11.0.86 ; python_version>"3"')).toEqual([
      { name: 'opencv-python-headless', version: '4.11.0.86' },
    ]);
    expect(parseRequirements(null)).toEqual([]);
  });

  it('reads a FROM tag to its release line', () => {
    expect(cycleOfTag('3.11-slim')).toBe('3.11');
    expect(cycleOfTag('stable')).toBeNull();
    expect(
      parseDockerfileImages('FROM --platform=linux/amd64 node:22.12-alpine AS build\n'),
    ).toEqual([{ image: 'node', tag: '22.12-alpine' }]);
    expect(parseComposeImages("    image: 'registry.example:5000/team/app'\n")).toEqual([
      { image: 'registry.example:5000/team/app', tag: 'latest' },
    ]);
  });
});

describe('the committed manifest', () => {
  it('is what the generator builds from this repository', () => {
    // Reads package-lock.json once. Stale means: run `npm run gen:software-stack` and commit.
    const built = renderManifest(buildSoftwareStackManifest(readInputs(ROOT)));
    const committed = readFileSync(join(ROOT, MANIFEST_TARGET), 'utf8');
    expect(committed === built, 'stale — run `npm run gen:software-stack` and commit').toBe(true);
  });

  it('is the one the api bundles, and parses', () => {
    expect(SOFTWARE_STACK_MANIFEST.schemaVersion).toBe(1);
    expect(SOFTWARE_STACK_MANIFEST.hash).toMatch(/^[0-9a-f]{16}$/);
    // The lockfile cases the generator exists to get right.
    const versions = (name: string) =>
      SOFTWARE_STACK_MANIFEST.packages.filter(([n]) => n === name).map(([, v]) => v);
    expect(versions('ioredis').length).toBeGreaterThanOrEqual(1);
    expect(
      SOFTWARE_STACK_MANIFEST.direct.some(
        (d) => d.name === 'mongoose' && d.workspace === 'apps/api',
      ),
    ).toBe(true);
  });
});
