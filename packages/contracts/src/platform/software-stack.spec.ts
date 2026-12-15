// The catalog behind «البرمجيات والإصدارات» (/system/stack), checked as data.
//
// Whether every dependency in the repository HAS a row is the API's spec (it reads the
// package.json files; this package reads only itself). What is pinned here is that the catalog is
// well formed on its own: ids the i18n keys can hang off, one row per package, a logo key for
// every logo the web app imports and none it does not, and the kind-specific rules the API's
// status logic relies on.
import { describe, expect, it } from 'vitest';
import {
  RequestSoftwareStackCheckSchema,
  SOFTWARE_CATEGORIES,
  SOFTWARE_COMPONENT_ID_PATTERN,
  SOFTWARE_EOL_CYCLES,
  SOFTWARE_LOGO_KEYS,
  SOFTWARE_OPTIONAL_FEATURES,
  SOFTWARE_PROBES,
  SOFTWARE_RUNS_IN,
  SOFTWARE_SECURITY_STATUSES,
  ADVISORY_SEVERITIES,
  isSoftwareDevOnly,
  type SoftwareComponentDef,
} from './software-stack.js';
import { SOFTWARE_COMPONENTS, SOFTWARE_COMPONENT_IDS } from './software-stack-catalog.js';

const byKind = (kind: SoftwareComponentDef['kind']) =>
  SOFTWARE_COMPONENTS.filter((c) => c.kind === kind);

describe('the software-stack catalog', () => {
  it('gives every row a unique camelCase id', () => {
    const ids = SOFTWARE_COMPONENTS.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id, id).toMatch(SOFTWARE_COMPONENT_ID_PATTERN);
    expect(SOFTWARE_COMPONENT_IDS).toEqual(ids);
  });

  it('puts each package on one row only', () => {
    const seen = new Map<string, string>();
    for (const c of SOFTWARE_COMPONENTS) {
      expect(new Set(c.packages).size, c.id).toBe(c.packages.length);
      for (const name of c.packages) {
        expect(seen.get(name), `${name} is on ${seen.get(name)} and ${c.id}`).toBeUndefined();
        seen.set(name, c.id);
      }
    }
  });

  it('never lists one of our own workspaces', () => {
    for (const c of SOFTWARE_COMPONENTS) {
      for (const name of c.packages) expect(name.startsWith('@ecms/'), name).toBe(false);
    }
  });

  it('says what every row is used for, one sentence in each language', () => {
    for (const c of SOFTWARE_COMPONENTS) {
      expect(c.purpose.en.trim(), c.id).not.toBe('');
      expect(c.purpose.en, c.id).not.toMatch(/[\u0600-\u06FF]/u);
      expect(c.purpose.en, c.id).toMatch(/\.$/);
      // Arabic, with Latin digits and names left as they are (the reader's digits apply on screen).
      expect(c.purpose.ar, c.id).toMatch(/[\u0600-\u06FF]/u);
      expect(c.purpose.ar, c.id).not.toMatch(/[\u0660-\u0669]/u);
      expect(c.purpose.ar, c.id).toMatch(/\.$/);
    }
  });

  it('links every row to an https homepage', () => {
    for (const c of SOFTWARE_COMPONENTS) {
      expect(new URL(c.homepage).protocol, c.id).toBe('https:');
    }
  });

  it('gives npm and Python rows at least one package, and hosting rows none', () => {
    for (const c of [...byKind('npm'), ...byKind('python')]) {
      expect(c.packages.length, c.id).toBeGreaterThan(0);
    }
    for (const c of byKind('infra')) expect(c.packages, c.id).toEqual([]);
  });

  it('names a known category, at least one known place it runs, and a known logo or none', () => {
    for (const c of SOFTWARE_COMPONENTS) {
      expect(SOFTWARE_CATEGORIES, c.id).toContain(c.category);
      expect(c.runsIn.length, c.id).toBeGreaterThan(0);
      expect(new Set(c.runsIn).size, c.id).toBe(c.runsIn.length);
      for (const r of c.runsIn) expect(SOFTWARE_RUNS_IN, c.id).toContain(r);
      if (c.logoKey !== null) expect(SOFTWARE_LOGO_KEYS, c.id).toContain(c.logoKey);
    }
  });

  // The web app imports exactly SOFTWARE_LOGO_KEYS from simple-icons; a key no row uses would ship
  // a logo nobody sees.
  it('uses every logo key at least once', () => {
    const used = new Set(SOFTWARE_COMPONENTS.map((c) => c.logoKey));
    for (const key of SOFTWARE_LOGO_KEYS) expect(used.has(key), key).toBe(true);
    expect(new Set(SOFTWARE_LOGO_KEYS).size).toBe(SOFTWARE_LOGO_KEYS.length);
  });

  it('gives a support source a product id and a valid cycle', () => {
    for (const c of SOFTWARE_COMPONENTS) {
      if (c.eol === undefined) continue;
      expect(c.eol.product, c.id).toMatch(/^[a-z0-9][a-z0-9-]*$/);
      expect(SOFTWARE_EOL_CYCLES, c.id).toContain(c.eol.cycle);
      // Hosting has no version of ours to match a cycle against.
      expect(c.kind, c.id).not.toBe('infra');
    }
  });

  it('asks each probe of exactly one row, and probes only runtimes and services', () => {
    for (const probe of SOFTWARE_PROBES) {
      expect(
        SOFTWARE_COMPONENTS.filter((c) => c.probe === probe).map((c) => c.id),
        probe,
      ).toHaveLength(1);
    }
    for (const c of SOFTWARE_COMPONENTS) {
      if (c.probe !== undefined) expect(['runtime', 'service'], c.id).toContain(c.kind);
    }
  });

  it('attaches every optional feature to at least one row', () => {
    for (const feature of SOFTWARE_OPTIONAL_FEATURES) {
      expect(
        SOFTWARE_COMPONENTS.some((c) => c.optional === feature),
        feature,
      ).toBe(true);
    }
  });

  it('fills every category, so no group on the page is ever empty by design', () => {
    for (const category of SOFTWARE_CATEGORIES) {
      expect(
        SOFTWARE_COMPONENTS.some((c) => c.category === category),
        category,
      ).toBe(true);
    }
  });

  it('marks the National ID reading rows optional on the OCR service', () => {
    for (const c of SOFTWARE_COMPONENTS.filter((x) => x.category === 'ocr')) {
      expect(c.optional, c.id).toBe('ocr');
      expect(c.runsIn, c.id).toEqual(['ocr']);
    }
  });
});

describe('isSoftwareDevOnly', () => {
  it('is true only when every place is development or CI', () => {
    expect(isSoftwareDevOnly(['dev'])).toBe(true);
    expect(isSoftwareDevOnly(['dev', 'ci'])).toBe(true);
    expect(isSoftwareDevOnly(['ci', 'dev', 'hosting'])).toBe(false);
    expect(isSoftwareDevOnly(['api'])).toBe(false);
    expect(isSoftwareDevOnly([])).toBe(false);
  });
});

describe('the status vocabularies', () => {
  // The order of ADVISORY_SEVERITIES is the rank the page uses to pick a row's worst advisory.
  it('ranks severities worst first, with an unrated advisory above a moderate one', () => {
    expect(ADVISORY_SEVERITIES).toEqual(['critical', 'high', 'unrated', 'moderate', 'low']);
  });

  it('carries every severity among the security statuses, once', () => {
    for (const severity of ADVISORY_SEVERITIES) {
      expect(SOFTWARE_SECURITY_STATUSES.filter((s) => s === severity)).toHaveLength(1);
    }
    expect(new Set(SOFTWARE_SECURITY_STATUSES).size).toBe(SOFTWARE_SECURITY_STATUSES.length);
  });
});

describe('RequestSoftwareStackCheckSchema', () => {
  it('takes an empty body and nothing else', () => {
    expect(RequestSoftwareStackCheckSchema.safeParse({}).success).toBe(true);
    expect(RequestSoftwareStackCheckSchema.safeParse({ force: true }).success).toBe(false);
  });
});
