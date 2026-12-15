// The status rules of «البرمجيات والإصدارات», pure: which advisories land on which row, when a
// waiver holds, when support is ending, and the one recommendation a row gets — over a small
// synthetic manifest, so each rule is seen on its own.
import { describe, expect, it } from 'vitest';
import { type SoftwareComponentDef } from '@ecms/contracts';
import {
  addMonthsYmd,
  buildSoftwareStackDto,
  ghsaFromUrl,
  latestOf,
  npmUpdateLevel,
  numericUpdateLevel,
  pythonUpdateLevel,
  recommendationOf,
  supportOf,
  waiverFor,
  type AdvisoryFact,
  type ApiProbes,
  type EolRelease,
  type RowLatest,
  type SoftwareStackSnapshot,
} from './software-stack.logic';
import { type SoftwareStackManifest } from './software-stack.manifest';

const TODAY = '2026-12-14';
const GHSA_DEBUG = 'GHSA-2222-3333-4444';
const GHSA_JSZIP = 'GHSA-5555-6666-7777';

const manifest: SoftwareStackManifest = {
  $comment: 'synthetic',
  schemaVersion: 1,
  hash: 'aaaaaaaaaaaaaaaa',
  declared: { node: '>=22 <23', nvmrc: '22', npm: '>=10' },
  directNames: ['exceljs', 'express', 'jszip', 'vitest'],
  direct: [
    {
      workspace: 'apps/api',
      name: 'exceljs',
      type: 'prod',
      range: '^4.4.0',
      path: 'node_modules/exceljs',
      version: '4.4.0',
    },
    {
      workspace: 'apps/api',
      name: 'express',
      type: 'prod',
      range: '^4.21.2',
      path: 'node_modules/express',
      version: '4.22.3',
    },
    {
      workspace: 'apps/api',
      name: 'jszip',
      type: 'prod',
      range: '^3.10.2',
      path: 'apps/api/node_modules/jszip',
      version: '3.10.2',
    },
    {
      workspace: '',
      name: 'vitest',
      type: 'dev',
      range: '^3.0.0',
      path: 'node_modules/vitest',
      version: '3.2.7',
    },
  ],
  packages: [
    ['debug', '2.6.9', 0, [0, 1]], // pulled in by exceljs AND express
    ['exceljs', '4.4.0', 0, []],
    ['express', '4.22.3', 0, []],
    ['jszip', '3.10.1', 0, [0]], // exceljs's own older copy
    ['jszip', '3.10.2', 0, []],
    ['vitest', '3.2.7', 1, []],
  ],
  python: {
    runtime: {
      file: 'spikes/national-id-ocr/Dockerfile',
      image: 'python',
      tag: '3.11-slim',
      cycle: '3.11',
    },
    packages: [
      { name: 'Pillow', version: '11.1.0' },
      { name: 'opencv-python-headless', version: '4.11.0.86' },
    ],
  },
  images: [{ file: 'spikes/national-id-ocr/Dockerfile', image: 'python', tag: '3.11-slim' }],
  waivers: [],
};

const def = (
  id: string,
  kind: SoftwareComponentDef['kind'],
  packages: string[],
  extra: Partial<SoftwareComponentDef> = {},
): SoftwareComponentDef => ({
  id,
  name: id,
  purpose: { en: `What ${id} is for.`, ar: `ما يُستخدم فيه ${id}.` },
  kind,
  packages,
  category: 'server',
  runsIn: ['api'],
  logoKey: null,
  homepage: 'https://example.org',
  ...extra,
});

const EXPRESS = def('express', 'npm', ['express']);
const EXCELJS = def('exceljs', 'npm', ['exceljs']);
const JSZIP = def('jszip', 'npm', ['jszip']);
const VITEST = def('vitest', 'npm', ['vitest'], { runsIn: ['dev', 'ci'], category: 'build' });
const PILLOW = def('pillow', 'python', ['Pillow'], { runsIn: ['ocr'], optional: 'ocr' });
const OPENCV = def('opencv', 'python', ['opencv-python-headless'], { runsIn: ['ocr'] });
const NODEJS = def('nodejs', 'runtime', [], {
  probe: 'node',
  eol: { product: 'nodejs', cycle: 'major' },
});
const PYTHON = def('python', 'runtime', [], {
  image: 'python',
  eol: { product: 'python', cycle: 'majorMinor' },
  optional: 'ocr',
});
const RAILWAY = def('railway', 'infra', [], { runsIn: ['hosting'] });
const CHROMIUM = def('chromium', 'service', [], { probe: 'chromium', optional: 'chromium' });
const CATALOG = [
  EXPRESS,
  EXCELJS,
  JSZIP,
  VITEST,
  PILLOW,
  OPENCV,
  NODEJS,
  PYTHON,
  RAILWAY,
  CHROMIUM,
];

const probes: ApiProbes = {
  node: '22.12.0',
  npm: '10.9.2',
  mongo: '7.0.24',
  redis: null,
  configured: { ocr: false, clamav: false, n8n: false },
};

const advisory = (over: Partial<AdvisoryFact>): AdvisoryFact => ({
  ecosystem: 'npm',
  package: 'debug',
  version: '2.6.9',
  id: GHSA_DEBUG,
  aliases: [],
  title: 'Regular expression denial of service',
  severity: 'moderate',
  url: `https://github.com/advisories/${GHSA_DEBUG}`,
  range: '<2.6.9 || 2.6.9',
  fixedIn: [],
  ...over,
});

const NODE_RELEASES: EolRelease[] = [
  { cycle: '24', eolFrom: '2028-04-30', isEol: false, isLts: true, latest: '24.11.1' },
  { cycle: '23', eolFrom: '2025-06-01', isEol: true, isLts: false, latest: '23.11.1' },
  { cycle: '22', eolFrom: '2027-04-30', isEol: false, isLts: true, latest: '22.21.0' },
];
const PYTHON_RELEASES: EolRelease[] = [
  { cycle: '3.13', eolFrom: '2029-10-31', isEol: false, isLts: false, latest: '3.13.1' },
  { cycle: '3.11', eolFrom: '2027-10-31', isEol: false, isLts: false, latest: '3.11.11' },
];

const ALL_CHECKED = [
  'npm:debug@2.6.9',
  'npm:exceljs@4.4.0',
  'npm:express@4.22.3',
  'npm:jszip@3.10.1',
  'npm:jszip@3.10.2',
  'npm:vitest@3.2.7',
  'pypi:Pillow@11.1.0',
  'pypi:opencv-python-headless@4.11.0.86',
];

const snapshot = (over: Partial<SoftwareStackSnapshot> = {}): SoftwareStackSnapshot => ({
  startedAt: new Date('2026-12-14T01:20:00Z'),
  finishedAt: new Date('2026-12-14T01:21:00Z'),
  manifestHash: manifest.hash,
  worker: {
    node: '22.12.0',
    chromium: null,
    chromiumConfigured: false,
    clamav: null,
    clamavConfigured: false,
  },
  sources: {
    npmRegistry: { asked: 5, answered: 5, failed: 0, lastError: null },
    npmAdvisories: { asked: 1, answered: 1, failed: 0, lastError: null },
    pypi: { asked: 4, answered: 4, failed: 0, lastError: null },
    endoflife: { asked: 2, answered: 2, failed: 0, lastError: null },
  },
  latest: [
    {
      ecosystem: 'npm',
      name: 'express',
      version: '5.3.0',
      latestDeprecated: false,
      installedVersion: '4.22.3',
      installedDeprecated: false,
      yanked: false,
      error: null,
    },
    {
      ecosystem: 'npm',
      name: 'jszip',
      version: '3.10.2',
      latestDeprecated: false,
      installedVersion: '3.10.2',
      installedDeprecated: false,
      yanked: false,
      error: null,
    },
    {
      ecosystem: 'pypi',
      name: 'opencv-python-headless',
      version: '4.12.0.88',
      latestDeprecated: false,
      installedVersion: '4.11.0.86',
      installedDeprecated: false,
      yanked: false,
      error: null,
    },
  ],
  advisories: [],
  checked: [...ALL_CHECKED],
  eol: [
    { product: 'nodejs', error: null, releases: NODE_RELEASES },
    { product: 'python', error: null, releases: PYTHON_RELEASES },
  ],
  ...over,
});

const page = (
  s: SoftwareStackSnapshot | null,
  m: SoftwareStackManifest = manifest,
  today: string = TODAY,
) =>
  buildSoftwareStackDto({
    catalog: CATALOG,
    manifest: m,
    probes,
    snapshot: s,
    today,
    appVersion: '2.2.0',
    now: new Date('2026-12-14T10:00:00Z'),
    requestedAt: null,
    running: false,
  });

const row = (dto: ReturnType<typeof page>, id: string) => {
  const found = dto.components.find((c) => c.id === id);
  if (found === undefined) throw new Error(`no row ${id}`);
  return found;
};

describe('which advisories land on which row', () => {
  const dto = page(
    snapshot({
      advisories: [
        advisory({}),
        // The same flaw recorded on both of jszip's copies: one advisory on the row.
        advisory({
          package: 'jszip',
          version: '3.10.1',
          id: GHSA_JSZIP,
          severity: 'high',
          url: null,
        }),
        advisory({
          package: 'jszip',
          version: '3.10.2',
          id: GHSA_JSZIP,
          severity: 'high',
          url: null,
        }),
      ],
    }),
  );

  it('puts a transitive advisory on EACH direct dependency that pulls it in', () => {
    for (const id of ['express', 'exceljs']) {
      const debug = row(dto, id).security.advisories.find((a) => a.package === 'debug');
      expect(debug, id).toMatchObject({ id: GHSA_DEBUG, path: 'transitive', waivedUntil: null });
    }
    expect(row(dto, 'express').security.status).toBe('moderate');
  });

  it('reads an advisory on the row’s own package as direct, once per id', () => {
    const advisories = row(dto, 'jszip').security.advisories;
    expect(advisories).toHaveLength(1);
    expect(advisories[0]).toMatchObject({ id: GHSA_JSZIP, path: 'direct', severity: 'high' });
    expect(row(dto, 'jszip').recommendation).toBe('securityUpdate');
  });

  it('ranks the worst first, an unrated advisory above a moderate one', () => {
    // exceljs carries debug (moderate, transitive) and jszip 3.10.1 (high, transitive).
    expect(row(dto, 'exceljs').security.status).toBe('high');
    const unrated = page(
      snapshot({ advisories: [advisory({}), advisory({ id: 'PYSEC-1', severity: 'unrated' })] }),
    );
    expect(row(unrated, 'express').security.status).toBe('unrated');
    expect(row(unrated, 'express').security.advisories.map((a) => a.severity)).toEqual([
      'unrated',
      'moderate',
    ]);
  });

  it('reads a row with nothing against it as `none`, and complete', () => {
    const clean = page(snapshot());
    expect(row(clean, 'express').security).toEqual({
      status: 'none',
      advisories: [],
      waivedUntil: null,
      complete: true,
    });
  });

  it('never gives runtimes, services or hosting an advisory status', () => {
    expect(row(dto, 'nodejs').security.status).toBe('notApplicable');
    expect(row(dto, 'railway').security.status).toBe('notApplicable');
  });

  it('marks a development tool as such', () => {
    expect(row(dto, 'vitest').devOnly).toBe(true);
    expect(row(dto, 'express').devOnly).toBe(false);
  });

  it('lists the other installed copies of a package with what pulls them in', () => {
    expect(row(dto, 'jszip').installed).toEqual({
      version: '3.10.2',
      source: 'lockfile',
      declared: '^3.10.2',
      others: [{ version: '3.10.1', via: ['exceljs'] }],
    });
  });
});

describe('waivers', () => {
  const waived = (until: string, over: Partial<AdvisoryFact> = {}) =>
    page(snapshot({ advisories: [advisory(over)] }), {
      ...manifest,
      waivers: [{ id: GHSA_DEBUG, package: 'debug', until }],
    });

  it('hold through their last day', () => {
    const security = row(waived(TODAY), 'express').security;
    expect(security.status).toBe('waived');
    expect(security.waivedUntil).toBe(TODAY);
    expect(security.advisories[0]?.waivedUntil).toBe(TODAY);
  });

  it('stop the day after, and the real severity shows', () => {
    expect(row(waived('2026-12-13'), 'express').security.status).toBe('moderate');
  });

  it('match the GHSA in the advisory URL, or one of its aliases', () => {
    // npm's own numeric id, with the GHSA only in the URL.
    expect(row(waived(TODAY, { id: '1096471' }), 'express').security.status).toBe('waived');
    // …or with the GHSA among the aliases and no URL at all.
    expect(
      row(waived(TODAY, { id: '1096471', url: null, aliases: [GHSA_DEBUG] }), 'express').security
        .status,
    ).toBe('waived');
    // …but never across packages.
    expect(
      waiverFor(
        advisory({ package: 'other' }),
        [{ id: GHSA_DEBUG, package: 'debug', until: TODAY }],
        TODAY,
      ),
    ).toBeNull();
    expect(ghsaFromUrl('https://github.com/advisories/GHSA-x8j4-g9rr-8j87')).toBe(
      'GHSA-x8j4-g9rr-8j87',
    );
  });
});

describe('support windows', () => {
  const at = (eolFrom: string | null, isEol = false) =>
    supportOf(
      NODEJS,
      snapshot({
        eol: [
          {
            product: 'nodejs',
            error: null,
            releases: [{ cycle: '22', eolFrom, isEol, isLts: true, latest: '22.21.0' }],
          },
        ],
      }),
      '22.12.0',
      TODAY,
    ).status;

  it('has ended on its end date, and when the source says so', () => {
    expect(at(TODAY)).toBe('ended');
    expect(at('2030-01-01', true)).toBe('ended');
  });

  it('is ending soon up to six months ahead, the boundary included', () => {
    expect(addMonthsYmd(TODAY, 6)).toBe('2027-06-14');
    expect(at('2027-06-14')).toBe('endingSoon');
    expect(at('2027-06-15')).toBe('supported');
    expect(at(null)).toBe('supported');
  });

  it('clamps the day when six months land on a shorter month', () => {
    expect(addMonthsYmd('2026-08-31', 6)).toBe('2027-02-28');
    expect(addMonthsYmd('2027-08-31', 6)).toBe('2028-02-29');
    expect(addMonthsYmd('2026-12-31', 2)).toBe('2027-02-28');
  });

  it('is not checked when the cycle is missing, the product errored or no check ran', () => {
    expect(supportOf(NODEJS, snapshot(), '20.1.0', TODAY).status).toBe('notChecked');
    expect(
      supportOf(
        NODEJS,
        snapshot({ eol: [{ product: 'nodejs', error: 'timeout', releases: null }] }),
        '22.12.0',
        TODAY,
      ).status,
    ).toBe('notChecked');
    expect(supportOf(NODEJS, null, '22.12.0', TODAY).status).toBe('notChecked');
    expect(supportOf(EXPRESS, snapshot(), '4.22.3', TODAY).status).toBe('notTracked');
  });

  it('reads the Node.js row: support ends within six months, so plan the upgrade', () => {
    const node = row(page(snapshot()), 'nodejs');
    expect(node.support).toEqual({ status: 'endingSoon', until: '2027-04-30', cycle: '22' });
    expect(node.recommendation).toBe('planUpgrade');
  });
});

describe('how far behind', () => {
  it('compares PEP 440 releases numerically, of any length', () => {
    expect(pythonUpdateLevel('4.11.0.86', '4.12.0.88')).toBe('minor');
    expect(numericUpdateLevel('4.11.0.86', '4.11.0.88')).toBe('patch');
    expect(pythonUpdateLevel('11.1.0', '13.0.0')).toBe('major');
    expect(pythonUpdateLevel('2.2.4', '2.2.4')).toBe('none');
    expect(pythonUpdateLevel('2.2.4', '2.3.0rc1')).toBe('none');
  });

  it('counts a fourth segment a PyPI pin lacks: 2.2.4 is 2.2.4.0, behind 2.2.4.1', () => {
    expect(pythonUpdateLevel('2.2.4', '2.2.4.1')).toBe('patch');
    expect(pythonUpdateLevel('2.2', '2.2.1')).toBe('patch');
    expect(pythonUpdateLevel('2.2.4.0', '2.2.4')).toBe('none');
    // A runtime's release LINE still compares only what it names: "3.11" is never behind "3.11.11".
    expect(numericUpdateLevel('3.11', '3.11.11')).toBe('none');
  });

  it('uses semver for npm, and ignores a pre-release latest', () => {
    expect(npmUpdateLevel('4.22.3', '5.3.0')).toBe('major');
    expect(npmUpdateLevel('4.22.3', '4.23.0')).toBe('minor');
    expect(npmUpdateLevel('4.22.3', '4.22.4')).toBe('patch');
    expect(npmUpdateLevel('4.22.3', '5.0.0-beta.1')).toBe('none');
    expect(npmUpdateLevel('4.22.3', '4.21.0')).toBe('none');
  });

  it('reads a runtime’s release lines: a newer patch first, then a newer supported line', () => {
    const s = snapshot();
    const support = (v: string) => supportOf(NODEJS, s, v, TODAY);
    expect(latestOf(NODEJS, s, '22.12.0', support('22.12.0'), TODAY)).toMatchObject({
      version: '22.21.0',
      level: 'patch',
    });
    // Up to date on 22 → the newest LONG-TERM line, never the odd-numbered 23.
    expect(latestOf(NODEJS, s, '22.21.0', support('22.21.0'), TODAY)).toMatchObject({
      version: '24.11.1',
      level: 'major',
    });
    // Python 3.11, whose patch follows the image: 3.13 is the same major, so a minor.
    const py = supportOf(PYTHON, s, '3.11', TODAY);
    expect(latestOf(PYTHON, s, '3.11', py, TODAY)).toMatchObject({
      version: '3.13.1',
      level: 'minor',
    });
  });

  it('reads the registry rows from the last check', () => {
    const dto = page(snapshot());
    expect(row(dto, 'express').latest).toEqual({ version: '5.3.0', status: 'checked' });
    expect(row(dto, 'express').recommendation).toBe('major');
    expect(row(dto, 'jszip').recommendation).toBe('upToDate');
    expect(row(dto, 'opencv').recommendation).toBe('minor');
    expect(row(dto, 'chromium').latest.status).toBe('notTracked');
  });
});

describe('the recommendation — the first rule that matches wins', () => {
  const latest = (over: Partial<RowLatest> = {}): RowLatest => ({
    version: '5.0.0',
    status: 'checked',
    level: 'major',
    deprecated: false,
    ...over,
  });
  const rec = (
    d: SoftwareComponentDef,
    installed: string | null,
    security: Parameters<typeof recommendationOf>[2],
    support: Parameters<typeof recommendationOf>[3],
    l: RowLatest,
  ) => recommendationOf(d, installed, security, support, l);

  it('goes in order', () => {
    expect(rec(RAILWAY, null, 'critical', 'ended', latest())).toBe('managed');
    expect(rec(EXPRESS, null, 'critical', 'ended', latest())).toBe('notReported');
    expect(rec(EXPRESS, '1.0.0', 'critical', 'ended', latest())).toBe('unsupported');
    expect(rec(EXPRESS, '1.0.0', 'high', 'endingSoon', latest({ deprecated: true }))).toBe(
      'securityUpdate',
    );
    expect(rec(EXPRESS, '1.0.0', 'unrated', 'supported', latest())).toBe('securityUpdate');
    expect(rec(EXPRESS, '1.0.0', 'none', 'endingSoon', latest({ deprecated: true }))).toBe(
      'deprecated',
    );
    expect(rec(EXPRESS, '1.0.0', 'waived', 'endingSoon', latest({ status: 'notTracked' }))).toBe(
      'planUpgrade',
    );
    expect(rec(EXPRESS, '1.0.0', 'none', 'notTracked', latest({ status: 'notTracked' }))).toBe(
      'notTracked',
    );
    expect(rec(EXPRESS, '1.0.0', 'none', 'notTracked', latest({ status: 'notChecked' }))).toBe(
      'notChecked',
    );
    expect(rec(EXPRESS, '1.0.0', 'none', 'supported', latest({ level: 'major' }))).toBe('major');
    expect(rec(EXPRESS, '1.0.0', 'none', 'supported', latest({ level: 'minor' }))).toBe('minor');
    expect(rec(EXPRESS, '1.0.0', 'none', 'supported', latest({ level: 'patch' }))).toBe('patch');
    expect(rec(EXPRESS, '1.0.0', 'none', 'supported', latest({ level: 'none' }))).toBe('upToDate');
  });

  it('counts a deprecation only for the version it was about', () => {
    const deprecated = snapshot({
      latest: [
        {
          ecosystem: 'npm',
          name: 'express',
          version: '5.3.0',
          latestDeprecated: false,
          installedVersion: '4.22.3',
          installedDeprecated: true,
          yanked: false,
          error: null,
        },
      ],
    });
    expect(row(page(deprecated), 'express').recommendation).toBe('deprecated');
    const otherVersion = snapshot({
      latest: [
        {
          ...(deprecated.latest[0] as SoftwareStackSnapshot['latest'][number]),
          installedVersion: '4.21.0',
        },
      ],
    });
    expect(row(page(otherVersion), 'express').recommendation).toBe('major');
  });

  it('reads a deprecated install as deprecated even when the latest release could not be read', () => {
    // npm: /express/latest timed out twice, /express/4.22.3 answered with a deprecation (§2: rule 5
    // comes before rule 8).
    const latestFailed = snapshot({
      latest: [
        {
          ecosystem: 'npm',
          name: 'express',
          version: null,
          latestDeprecated: false,
          installedVersion: '4.22.3',
          installedDeprecated: true,
          yanked: false,
          error: 'timeout',
        },
      ],
    });
    const express = row(page(latestFailed), 'express');
    expect(express.latest).toEqual({ version: null, status: 'notChecked' });
    expect(express.deprecated).toBe(true);
    expect(express.recommendation).toBe('deprecated');
    // PyPI: the project document failed, the release record said yanked.
    const pillow = snapshot({
      latest: [
        {
          ecosystem: 'pypi',
          name: 'Pillow',
          version: null,
          latestDeprecated: false,
          installedVersion: '11.1.0',
          installedDeprecated: false,
          yanked: true,
          error: 'tooLarge',
        },
      ],
    });
    expect(row(page(pillow), 'pillow').recommendation).toBe('deprecated');
  });

  it('never offers a pre-release "latest" as the version to compare with', () => {
    const beta = (version: string, ecosystem: 'npm' | 'pypi' = 'npm') =>
      snapshot({
        latest: [
          {
            ecosystem,
            name: ecosystem === 'npm' ? 'express' : 'Pillow',
            version,
            latestDeprecated: false,
            installedVersion: ecosystem === 'npm' ? '4.22.3' : '11.1.0',
            installedDeprecated: false,
            yanked: false,
            error: null,
          },
        ],
      });
    // Shown beside «محدّثة» it would hide a stable 5.x the install is a major behind: unknown.
    const express = row(page(beta('6.0.0-beta.1')), 'express');
    expect(express.latest).toEqual({ version: null, status: 'notChecked' });
    expect(express.recommendation).toBe('notChecked');
    const pillow = row(page(beta('13.0.0rc1', 'pypi')), 'pillow');
    expect(pillow.latest).toEqual({ version: null, status: 'notChecked' });
    // A stable latest reads as before.
    expect(row(page(beta('5.3.0')), 'express').latest).toEqual({
      version: '5.3.0',
      status: 'checked',
    });
  });

  it('reads a yanked Python release as deprecated', () => {
    const yanked = snapshot({
      latest: [
        {
          ecosystem: 'pypi',
          name: 'Pillow',
          version: '13.0.0',
          latestDeprecated: false,
          installedVersion: '11.1.0',
          installedDeprecated: false,
          yanked: true,
          error: null,
        },
      ],
    });
    expect(row(page(yanked), 'pillow').recommendation).toBe('deprecated');
  });
});

describe('what "not checked" means', () => {
  it('reads every row as not checked before the first check', () => {
    const dto = page(null);
    expect(dto.check).toEqual({
      lastStartedAt: null,
      lastFinishedAt: null,
      requestedAt: null,
      running: false,
      stale: false,
      sources: null,
    });
    for (const id of ['express', 'jszip', 'vitest', 'pillow', 'opencv']) {
      expect(row(dto, id).security.status, id).toBe('notChecked');
      expect(row(dto, id).latest.status, id).toBe('notChecked');
      expect(row(dto, id).recommendation, id).toBe('notChecked');
    }
    expect(row(dto, 'nodejs').support.status).toBe('notChecked');
    expect(row(dto, 'railway').recommendation).toBe('managed');
    // Chromium is configured on the worker: unknown until a check has said.
    expect(row(dto, 'chromium').configured).toBeNull();
    expect(row(dto, 'chromium').recommendation).toBe('notReported');
  });

  it('reads a pair installed after the last check as not checked, and the page as stale', () => {
    const bumped: SoftwareStackManifest = {
      ...manifest,
      hash: 'bbbbbbbbbbbbbbbb',
      direct: manifest.direct.map((d) => (d.name === 'jszip' ? { ...d, version: '3.10.3' } : d)),
      packages: [
        ...manifest.packages.filter(([n, v]) => !(n === 'jszip' && v === '3.10.2')),
        ['jszip', '3.10.3', 0, []],
      ],
    };
    const dto = page(snapshot(), bumped);
    expect(dto.check.stale).toBe(true);
    expect(row(dto, 'jszip').security).toMatchObject({ status: 'notChecked', complete: false });
    // A row whose pairs were all covered is unaffected.
    expect(row(dto, 'express').security).toMatchObject({ status: 'none', complete: true });
  });

  it('shows found advisories even when coverage is incomplete, and says it is incomplete', () => {
    const dto = page(
      snapshot({
        advisories: [advisory({})],
        checked: ALL_CHECKED.filter((key) => key !== 'npm:express@4.22.3'),
      }),
    );
    expect(row(dto, 'express').security).toMatchObject({ status: 'moderate', complete: false });
  });

  it('reads the optional features as this deployment set them', () => {
    const dto = page(snapshot());
    expect(row(dto, 'pillow').configured).toBe(false);
    expect(row(dto, 'chromium').configured).toBe(false);
    expect(row(dto, 'express').configured).toBe(true);
    expect(row(dto, 'python').installed).toEqual({
      version: '3.11',
      source: 'dockerfile',
      declared: '3.11-slim',
      others: [],
    });
  });
});
