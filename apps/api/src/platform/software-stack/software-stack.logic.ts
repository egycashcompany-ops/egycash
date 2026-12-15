// «البرمجيات والإصدارات» — the status rules, pure (docs/12-planning/system-stack-page.md §2).
//
// Three inputs meet here, at READ time, and nothing below is ever stored as a verdict:
//   M — the manifest bundled with this build: what is INSTALLED;
//   P — what the running servers say about themselves (probes);
//   S — the raw facts the worker's last check stored: latest releases, advisories that match an
//       installed version, support windows. Null before the first check.
// A deploy therefore changes "installed" at once, and every name@version the last check did not
// cover reads "not checked" instead of borrowing an answer about a version no longer installed.
import semver from 'semver';
import {
  ADVISORY_SEVERITIES,
  SOFTWARE_STACK_ENDING_SOON_MONTHS,
  isSoftwareDevOnly,
  type AdvisorySeverity,
  type SoftwareAdvisoryDto,
  type SoftwareCheckSource,
  type SoftwareComponentDef,
  type SoftwareComponentDto,
  type SoftwareEcosystem,
  type SoftwareRecommendation,
  type SoftwareSecurityStatus,
  type SoftwareStackDto,
  type SoftwareSupportStatus,
  type SoftwareVersionSource,
} from '@ecms/contracts';
import { type SoftwareStackManifest } from './software-stack.manifest';

// ── The facts a check stores (the model's shape, as plain data) ───────────────

/** One package's latest release, and what the registry says about the installed one. */
export interface LatestFact {
  ecosystem: SoftwareEcosystem;
  name: string;
  /** Null when the source did not answer (`error` says why). */
  version: string | null;
  latestDeprecated: boolean;
  /** The installed version the deprecation and yank flags below are about. */
  installedVersion: string | null;
  installedDeprecated: boolean;
  /** PyPI only: the installed release was pulled by its authors. */
  yanked: boolean;
  error: string | null;
}

/** An advisory that matches one installed name@version. */
export interface AdvisoryFact {
  ecosystem: SoftwareEcosystem;
  package: string;
  version: string;
  id: string;
  aliases: string[];
  title: string;
  severity: AdvisorySeverity;
  url: string | null;
  range: string | null;
  fixedIn: string[];
}

export interface EolRelease {
  cycle: string;
  eolFrom: string | null;
  isEol: boolean;
  isLts: boolean;
  latest: string | null;
}

/** One endoflife.date product: its releases, or the reason there are none. */
export interface EolFact {
  product: string;
  error: string | null;
  releases: EolRelease[] | null;
}

export interface SourceTally {
  asked: number;
  answered: number;
  failed: number;
  lastError: string | null;
}

/** What the worker's own probes said during the check. */
export interface WorkerProbeFacts {
  node: string;
  chromium: string | null;
  chromiumConfigured: boolean;
  clamav: string | null;
  clamavConfigured: boolean;
}

/** A stored check, as the rules read it. */
export interface SoftwareStackSnapshot {
  startedAt: Date;
  finishedAt: Date;
  manifestHash: string;
  worker: WorkerProbeFacts;
  sources: Record<SoftwareCheckSource, SourceTally>;
  latest: LatestFact[];
  advisories: AdvisoryFact[];
  /** `npm:express@4.22.3`, `pypi:Pillow@11.1.0` — every pair an advisory source ANSWERED for. */
  checked: string[];
  eol: EolFact[];
}

/** What the API's own probes said, on this read. */
export interface ApiProbes {
  node: string;
  npm: string | null;
  mongo: string | null;
  redis: string | null;
  /** Whether this deployment turns each optional feature on (Chromium is the worker's to say). */
  configured: { ocr: boolean; clamav: boolean; n8n: boolean };
}

// ── Dates ────────────────────────────────────────────────────────────────────

const YMD = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * `ymd` plus `months` calendar months, the day clamped to the target month: 2026-08-31 plus six
 * months is 2027-02-28, never a day in March.
 */
export const addMonthsYmd = (ymd: string, months: number): string => {
  const found = YMD.exec(ymd);
  if (found === null) throw new Error(`not a YYYY-MM-DD date: ${ymd}`);
  const year = Number(found[1]);
  const month = Number(found[2]) - 1 + months;
  const day = Number(found[3]);
  const targetYear = year + Math.floor(month / 12);
  const targetMonth = ((month % 12) + 12) % 12;
  const lastDay = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate();
  const pad = (n: number, width = 2): string => String(n).padStart(width, '0');
  return `${pad(targetYear, 4)}-${pad(targetMonth + 1)}-${pad(Math.min(day, lastDay))}`;
};

// ── Versions ────────────────────────────────────────────────────────────────

export type UpdateLevel = 'major' | 'minor' | 'patch' | 'none';

/** The leading numeric release segments of a version: "4.11.0.86" → [4, 11, 0, 86]. */
export const releaseSegments = (version: string): number[] | null => {
  const found = /^v?(\d+(?:\.\d+)*)/.exec(version.trim());
  return found === null ? null : (found[1] as string).split('.').map(Number);
};

/**
 * PEP 440 pre-releases and development releases (`2.0.0rc1`, `1.0.dev3`) — never offered as
 * "latest". A post-release (`1.0.post1`) is a release.
 */
const isPep440PreRelease = (version: string): boolean =>
  /[a-z]/i.test(version.replace(/[.-]?post\d*/gi, ''));

/**
 * How far `latest` is ahead of `installed`, by the first release segment that differs: the first
 * is a major, the second a minor, anything later (a third or a fourth, 4.11.0.86 → 4.11.0.88) a
 * patch. 'none' when latest is not ahead.
 *
 * `inLine` — for a release LINE (a runtime's "3.11", whose patch follows the base image) — compares
 * only as many segments as `installed` has, so "3.11" is never behind "3.11.11". Otherwise every
 * segment either has counts, a missing one as 0 (PEP 440: 2.2.4 is 2.2.4.0, behind 2.2.4.1).
 */
export const numericUpdateLevel = (
  installed: string,
  latest: string,
  { inLine = true }: { inLine?: boolean } = {},
): UpdateLevel | null => {
  const a = releaseSegments(installed);
  const b = releaseSegments(latest);
  if (a === null || b === null) return null;
  const length = inLine ? a.length : Math.max(a.length, b.length);
  for (let i = 0; i < length; i += 1) {
    const x = a[i] ?? 0;
    const y = b[i] ?? 0;
    if (y > x) return i === 0 ? 'major' : i === 1 ? 'minor' : 'patch';
    if (y < x) return 'none';
  }
  return 'none';
};

/** Whether a registry's "latest" is a pre-release — never a version to compare with. */
export const isPreReleaseLatest = (ecosystem: SoftwareEcosystem, latest: string): boolean => {
  if (ecosystem === 'pypi') return isPep440PreRelease(latest);
  const parsed = semver.valid(latest);
  return parsed !== null && semver.prerelease(parsed) !== null;
};

/** npm: semver, a pre-release latest ignored. Falls back to the numeric rule for a non-semver. */
export const npmUpdateLevel = (installed: string, latest: string): UpdateLevel | null => {
  const from = semver.valid(installed);
  const to = semver.valid(latest);
  if (from === null || to === null) return numericUpdateLevel(installed, latest, { inLine: false });
  if (semver.prerelease(to) !== null) return 'none';
  if (!semver.gt(to, from)) return 'none';
  const diff = semver.diff(from, to);
  if (diff === 'major' || diff === 'premajor') return 'major';
  if (diff === 'minor' || diff === 'preminor') return 'minor';
  return 'patch';
};

/**
 * PyPI: PEP 440 release segments, numerically, over the longer of the two — a fourth segment the
 * pin lacks still counts (2.2.4 → 2.2.4.1 is a patch). A pre-release latest ignored.
 */
export const pythonUpdateLevel = (installed: string, latest: string): UpdateLevel | null =>
  isPep440PreRelease(latest) ? 'none' : numericUpdateLevel(installed, latest, { inLine: false });

/** "22.12.0" → "22" (major) or "7.0.24" → "7.0" (majorMinor); null when it has too few parts. */
export const cycleOf = (version: string, cycle: 'major' | 'majorMinor'): string | null => {
  const segments = releaseSegments(version);
  if (segments === null) return null;
  if (cycle === 'major') return String(segments[0]);
  return segments.length >= 2 ? `${String(segments[0])}.${String(segments[1])}` : null;
};

/** Compares two release cycles numerically ("3.9" < "3.11"). */
const compareCycles = (a: string, b: string): number => {
  const x = releaseSegments(a) ?? [];
  const y = releaseSegments(b) ?? [];
  for (let i = 0; i < Math.max(x.length, y.length); i += 1) {
    const d = (x[i] ?? 0) - (y[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
};

// ── The manifest, read ─────────────────────────────────────────────────────

/** Workspaces in the order an installed version is taken from: api, web, contracts, root. */
const WORKSPACE_ORDER = ['apps/api', 'apps/web', 'packages/contracts', ''];

const workspaceRank = (workspace: string): number => {
  const at = WORKSPACE_ORDER.indexOf(workspace);
  return at === -1 ? WORKSPACE_ORDER.length : at;
};

export interface InstalledNpm {
  version: string | null;
  source: SoftwareVersionSource;
  declared: string | null;
}

/** The installed version of a direct npm dependency, by workspace order; null when undeclared. */
export const installedNpm = (
  manifest: SoftwareStackManifest,
  name: string,
): InstalledNpm | null => {
  const declared = manifest.direct
    .filter((d) => d.name === name)
    .sort((a, b) => workspaceRank(a.workspace) - workspaceRank(b.workspace));
  if (declared.length === 0) return null;
  const chosen = declared.find((d) => d.version !== null) ?? (declared[0] as (typeof declared)[0]);
  return {
    version: chosen.version,
    source: chosen.version === null ? 'none' : chosen.path === null ? 'packageJson' : 'lockfile',
    declared: chosen.range,
  };
};

/**
 * Every npm name@version installed or pinned: the lockfile's packages, plus the exact pins of the
 * manifests outside it (the OCR e2e suite). What the advisory check asks about, and what a row's
 * coverage is measured against.
 */
export const npmPairs = (manifest: SoftwareStackManifest): Map<string, Set<string>> => {
  const pairs = new Map<string, Set<string>>();
  const add = (name: string, version: string): void => {
    const versions = pairs.get(name) ?? new Set<string>();
    versions.add(version);
    pairs.set(name, versions);
  };
  for (const [name, version] of manifest.packages) add(name, version);
  for (const d of manifest.direct) if (d.version !== null) add(d.name, d.version);
  return pairs;
};

export const pairKey = (ecosystem: SoftwareEcosystem, name: string, version: string): string =>
  `${ecosystem}:${name}@${version}`;

/** A pair of one row, and whether it is one of the row's own packages or something they pull in. */
interface RowNode {
  ecosystem: SoftwareEcosystem;
  name: string;
  version: string;
  path: 'direct' | 'transitive';
}

/**
 * Nodes(C): the installed pairs that belong to a row — every version of its own packages, then
 * every package one of them pulls in (`via`). A pair pulled in by several direct dependencies
 * belongs to each of their rows.
 */
export const rowNodes = (
  def: SoftwareComponentDef,
  manifest: SoftwareStackManifest,
): Map<string, RowNode> => {
  const nodes = new Map<string, RowNode>();
  if (def.kind === 'python') {
    for (const name of def.packages) {
      const pin = manifest.python.packages.find((p) => p.name.toLowerCase() === name.toLowerCase());
      if (pin !== undefined && pin.version !== null) {
        nodes.set(pairKey('pypi', pin.name, pin.version), {
          ecosystem: 'pypi',
          name: pin.name,
          version: pin.version,
          path: 'direct',
        });
      }
    }
    return nodes;
  }
  if (def.kind !== 'npm') return nodes;
  const own = new Set(def.packages);
  const pairs = npmPairs(manifest);
  for (const name of def.packages) {
    for (const version of pairs.get(name) ?? []) {
      nodes.set(pairKey('npm', name, version), { ecosystem: 'npm', name, version, path: 'direct' });
    }
  }
  const ownIndexes = new Set(
    manifest.directNames.flatMap((name, index) => (own.has(name) ? [index] : [])),
  );
  for (const [name, version, , via] of manifest.packages) {
    const key = pairKey('npm', name, version);
    if (nodes.has(key)) continue;
    if (via.some((index) => ownIndexes.has(index))) {
      nodes.set(key, { ecosystem: 'npm', name, version, path: 'transitive' });
    }
  }
  return nodes;
};

// ── Advisories ──────────────────────────────────────────────────────────────

const severityRank = (severity: AdvisorySeverity): number => ADVISORY_SEVERITIES.indexOf(severity);

/** The GHSA id in a GitHub advisory URL, if there is one. */
export const ghsaFromUrl = (url: string | null): string | null =>
  url === null ? null : (/\b(GHSA(?:-[23456789cfghjmpqrvwx]{4}){3})\b/i.exec(url)?.[1] ?? null);

type Waiver = SoftwareStackManifest['waivers'][number];

/**
 * The waiver that covers an advisory today, if any: same package, an id that is the advisory's own,
 * one of its aliases or the GHSA in its URL, and an `until` not yet passed (today still counts).
 */
export const waiverFor = (
  advisory: Pick<AdvisoryFact, 'package' | 'id' | 'aliases' | 'url'>,
  waivers: readonly Waiver[],
  today: string,
): Waiver | null => {
  const ids = new Set(
    [advisory.id, ...advisory.aliases, ghsaFromUrl(advisory.url)]
      .filter((id): id is string => id !== null)
      .map((id) => id.toUpperCase()),
  );
  return (
    waivers.find(
      (w) => w.package === advisory.package && ids.has(w.id.toUpperCase()) && w.until >= today,
    ) ?? null
  );
};

export interface RowSecurity {
  status: SoftwareSecurityStatus;
  advisories: SoftwareAdvisoryDto[];
  waivedUntil: string | null;
  complete: boolean;
}

/** The security status of one row (rules §2, "Security status", 1–6). */
export const securityOf = (
  def: SoftwareComponentDef,
  manifest: SoftwareStackManifest,
  snapshot: SoftwareStackSnapshot | null,
  installedVersion: string | null,
  today: string,
): RowSecurity => {
  if (def.kind === 'infra' || def.kind === 'runtime' || def.kind === 'service') {
    return { status: 'notApplicable', advisories: [], waivedUntil: null, complete: true };
  }
  if (snapshot === null || installedVersion === null) {
    return { status: 'notChecked', advisories: [], waivedUntil: null, complete: false };
  }
  const nodes = rowNodes(def, manifest);
  const checked = new Set(snapshot.checked);
  const unchecked = [...nodes.keys()].filter((key) => !checked.has(key));

  const matched: SoftwareAdvisoryDto[] = [];
  const seen = new Set<string>();
  const candidates = snapshot.advisories
    .map((a) => ({ a, node: nodes.get(pairKey(a.ecosystem, a.package, a.version)) }))
    .filter((m): m is { a: AdvisoryFact; node: RowNode } => m.node !== undefined)
    // The row's own package first, so an advisory on both a direct and a transitive copy reads
    // as direct.
    .sort((x, y) => (x.node.path === y.node.path ? 0 : x.node.path === 'direct' ? -1 : 1));
  for (const { a, node } of candidates) {
    if (seen.has(a.id)) continue;
    seen.add(a.id);
    const waiver = waiverFor(a, manifest.waivers, today);
    matched.push({
      id: a.id,
      aliases: [...a.aliases],
      ecosystem: a.ecosystem,
      package: a.package,
      version: a.version,
      severity: a.severity,
      title: a.title,
      url: a.url,
      fixedIn: [...a.fixedIn],
      path: node.path,
      waivedUntil: waiver?.until ?? null,
    });
  }
  matched.sort(
    (x, y) => severityRank(x.severity) - severityRank(y.severity) || (x.id < y.id ? -1 : 1),
  );

  const active = matched.filter((a) => a.waivedUntil === null);
  const complete = unchecked.length === 0;
  if (active.length > 0) {
    return {
      status: (active[0] as SoftwareAdvisoryDto).severity,
      advisories: matched,
      waivedUntil: null,
      complete,
    };
  }
  if (matched.length > 0) {
    const earliest = matched
      .map((a) => a.waivedUntil as string)
      .sort()
      .at(0) as string;
    return { status: 'waived', advisories: matched, waivedUntil: earliest, complete };
  }
  if (!complete) return { status: 'notChecked', advisories: [], waivedUntil: null, complete };
  return { status: 'none', advisories: [], waivedUntil: null, complete };
};

// ── Support windows ─────────────────────────────────────────────────────────

export interface RowSupport {
  status: SoftwareSupportStatus;
  until: string | null;
  cycle: string | null;
  /** The release of the installed cycle, when found — its `latest` is the newest patch. */
  release: EolRelease | null;
  /** The product's releases, when the last check had them. */
  releases: EolRelease[] | null;
}

/** The support status of one row (rules §2, "Support status", 1–7). */
export const supportOf = (
  def: SoftwareComponentDef,
  snapshot: SoftwareStackSnapshot | null,
  installedVersion: string | null,
  today: string,
): RowSupport => {
  const none = { until: null, release: null, releases: null };
  if (def.eol === undefined) return { status: 'notTracked', cycle: null, ...none };
  if (installedVersion === null) return { status: 'notChecked', cycle: null, ...none };
  const cycle = cycleOf(installedVersion, def.eol.cycle);
  const product = snapshot?.eol.find((e) => e.product === def.eol?.product);
  if (
    cycle === null ||
    product === undefined ||
    product.error !== null ||
    product.releases === null
  ) {
    return { status: 'notChecked', cycle, ...none };
  }
  const release = product.releases.find((r) => r.cycle === cycle);
  if (release === undefined) {
    return { status: 'notChecked', cycle, until: null, release: null, releases: product.releases };
  }
  const base = { cycle, until: release.eolFrom, release, releases: product.releases };
  if (release.isEol || (release.eolFrom !== null && release.eolFrom <= today)) {
    return { status: 'ended', ...base };
  }
  if (
    release.eolFrom !== null &&
    release.eolFrom <= addMonthsYmd(today, SOFTWARE_STACK_ENDING_SOON_MONTHS)
  ) {
    return { status: 'endingSoon', ...base };
  }
  return { status: 'supported', ...base };
};

/**
 * The newest release line still supported — for a product that marks long-term releases (Node.js),
 * the newest LONG-TERM one, since an odd-numbered release is never where a server should go.
 */
export const newestSupportedRelease = (
  releases: readonly EolRelease[],
  today: string,
): EolRelease | null => {
  const tracksLts = releases.some((r) => r.isLts);
  const live = releases.filter(
    (r) => !r.isEol && (r.eolFrom === null || r.eolFrom > today) && (!tracksLts || r.isLts),
  );
  return [...live].sort((a, b) => compareCycles(b.cycle, a.cycle)).at(0) ?? null;
};

// ── Latest and the recommendation ───────────────────────────────────────────

export interface RowLatest {
  version: string | null;
  status: 'checked' | 'notChecked' | 'notTracked';
  level: UpdateLevel | null;
  deprecated: boolean;
}

const latestFact = (
  snapshot: SoftwareStackSnapshot | null,
  ecosystem: SoftwareEcosystem,
  name: string,
): LatestFact | undefined =>
  snapshot?.latest.find(
    (fact) =>
      fact.ecosystem === ecosystem &&
      (ecosystem === 'pypi' ? fact.name.toLowerCase() === name.toLowerCase() : fact.name === name),
  );

/** The newest version to compare with, and how far behind the installed one is. */
export const latestOf = (
  def: SoftwareComponentDef,
  snapshot: SoftwareStackSnapshot | null,
  installedVersion: string | null,
  support: RowSupport,
  today: string,
): RowLatest => {
  const notTracked: RowLatest = {
    version: null,
    status: 'notTracked',
    level: null,
    deprecated: false,
  };
  const notChecked: RowLatest = {
    version: null,
    status: 'notChecked',
    level: null,
    deprecated: false,
  };
  if (def.kind === 'infra') return notTracked;

  // A registry package (an npm or PyPI row, or a runtime looked up on npm — npm itself, n8n).
  const primary = def.packages[0];
  if (
    def.kind === 'npm' ||
    def.kind === 'python' ||
    (primary !== undefined && def.eol === undefined)
  ) {
    if (primary === undefined) return notTracked;
    if (snapshot === null) return notChecked;
    const ecosystem: SoftwareEcosystem = def.kind === 'python' ? 'pypi' : 'npm';
    const fact = latestFact(snapshot, ecosystem, primary);
    if (fact === undefined) return notChecked;
    // What the registry said about the installed version counts only for that version — and it
    // counts even when the latest release could not be read: the worker asks about the installed
    // release on its own (npm's /{name}/{version}, PyPI's release record), and a withdrawn install
    // outranks "not checked" (§2, rule 5 before rule 8).
    const sameInstalled =
      fact.installedVersion !== null && fact.installedVersion === installedVersion;
    const deprecated = sameInstalled && (fact.installedDeprecated || fact.yanked);
    // A pre-release the registry calls latest is no comparison target: shown beside «محدّثة» it
    // would hide a stable release the install is behind. Unknown, not up to date.
    if (fact.version === null || isPreReleaseLatest(ecosystem, fact.version)) {
      return { ...notChecked, deprecated };
    }
    const level =
      installedVersion === null
        ? null
        : ecosystem === 'pypi'
          ? pythonUpdateLevel(installedVersion, fact.version)
          : npmUpdateLevel(installedVersion, fact.version);
    return { version: fact.version, status: 'checked', level, deprecated };
  }

  // A runtime or a service with a support source: its release lines.
  if (def.eol !== undefined) {
    if (snapshot === null || support.releases === null) return notChecked;
    const inCycle = support.release?.latest ?? null;
    const newest = newestSupportedRelease(support.releases, today);
    if (installedVersion === null) {
      return {
        version: newest?.latest ?? inCycle,
        status: 'checked',
        level: null,
        deprecated: false,
      };
    }
    if (support.release === null) return notChecked;
    const behindInCycle = inCycle === null ? null : numericUpdateLevel(installedVersion, inCycle);
    if (inCycle !== null && behindInCycle !== null && behindInCycle !== 'none') {
      return { version: inCycle, status: 'checked', level: 'patch', deprecated: false };
    }
    if (
      newest !== null &&
      support.cycle !== null &&
      compareCycles(newest.cycle, support.cycle) > 0
    ) {
      const sameMajor =
        (releaseSegments(newest.cycle)?.[0] ?? -1) === (releaseSegments(support.cycle)?.[0] ?? -2);
      return {
        version: newest.latest ?? newest.cycle,
        status: 'checked',
        level: sameMajor ? 'minor' : 'major',
        deprecated: false,
      };
    }
    return {
      version: inCycle ?? installedVersion,
      status: 'checked',
      level: 'none',
      deprecated: false,
    };
  }

  // Chromium, ClamAV: nothing to compare with.
  return notTracked;
};

/** The one thing to do about a row — the first rule that matches wins (§2, "Recommendation"). */
export const recommendationOf = (
  def: SoftwareComponentDef,
  installedVersion: string | null,
  security: SoftwareSecurityStatus,
  support: SoftwareSupportStatus,
  latest: RowLatest,
): SoftwareRecommendation => {
  if (def.kind === 'infra') return 'managed';
  if (installedVersion === null) return 'notReported';
  if (support === 'ended') return 'unsupported';
  if ((ADVISORY_SEVERITIES as readonly string[]).includes(security)) return 'securityUpdate';
  if (latest.deprecated) return 'deprecated';
  if (support === 'endingSoon') return 'planUpgrade';
  if (latest.status === 'notTracked') return 'notTracked';
  if (latest.status === 'notChecked' || latest.level === null) return 'notChecked';
  if (latest.level === 'major') return 'major';
  if (latest.level === 'minor') return 'minor';
  if (latest.level === 'patch') return 'patch';
  return 'upToDate';
};

// ── One row, and the page ──────────────────────────────────────────────────

/** The numeric prefix of an image tag, as a version: "3.11-slim" → "3.11"; "stable" → null. */
const versionOfTag = (tag: string): string | null => /^(\d+(?:\.\d+)*)/.exec(tag)?.[1] ?? null;

/** The image tag a row declares — a Dockerfile's before the dev compose file's. */
const declaredImage = (
  def: SoftwareComponentDef,
  manifest: SoftwareStackManifest,
): { tag: string } | null => {
  if (def.image === undefined) return null;
  const matching = manifest.images.filter((i) => i.image === def.image);
  return (
    matching.find((i) => i.file !== 'docker-compose.yml') ??
    matching.find((i) => i.file === 'docker-compose.yml') ??
    null
  );
};

const probeVersion = (
  def: SoftwareComponentDef,
  manifest: SoftwareStackManifest,
  probes: ApiProbes,
  snapshot: SoftwareStackSnapshot | null,
): { version: string | null; declared: string | null } | null => {
  switch (def.probe) {
    case 'node':
      return { version: probes.node, declared: manifest.declared.node };
    case 'npm':
      return { version: probes.npm, declared: manifest.declared.npm };
    case 'mongo':
      return { version: probes.mongo, declared: null };
    case 'redis':
      return { version: probes.redis, declared: null };
    case 'chromium':
      return { version: snapshot?.worker.chromium ?? null, declared: null };
    case 'clamav':
      return { version: snapshot?.worker.clamav ?? null, declared: null };
    default:
      return null;
  }
};

export const installedOf = (
  def: SoftwareComponentDef,
  manifest: SoftwareStackManifest,
  probes: ApiProbes,
  snapshot: SoftwareStackSnapshot | null,
): SoftwareComponentDto['installed'] => {
  const image = declaredImage(def, manifest);
  if (def.kind === 'npm') {
    const primary = def.packages[0];
    const found = primary === undefined ? null : installedNpm(manifest, primary);
    const version = found?.version ?? null;
    const others = manifest.packages
      .filter(([name, v]) => name === primary && v !== version)
      .map(([, v, , via]) => ({
        version: v,
        via: via.map((index) => manifest.directNames[index] as string),
      }));
    return {
      version,
      source: found?.source ?? 'none',
      declared: found?.declared ?? null,
      others,
    };
  }
  if (def.kind === 'python') {
    const primary = (def.packages[0] ?? '').toLowerCase();
    const pin = manifest.python.packages.find((p) => p.name.toLowerCase() === primary);
    const version = pin?.version ?? null;
    return {
      version,
      source: version === null ? 'none' : 'requirements',
      declared: pin === undefined ? null : version === null ? (pin.spec ?? null) : `==${version}`,
      others: [],
    };
  }
  const probed = probeVersion(def, manifest, probes, snapshot);
  if (probed !== null && probed.version !== null) {
    return {
      version: probed.version,
      source: 'probe',
      declared: probed.declared ?? image?.tag ?? null,
      others: [],
    };
  }
  if (def.kind !== 'infra' && image !== null) {
    const version = versionOfTag(image.tag);
    return {
      version,
      source: version === null ? 'none' : 'dockerfile',
      declared: image.tag,
      others: [],
    };
  }
  return {
    version: null,
    source: 'none',
    declared: probed?.declared ?? image?.tag ?? null,
    others: [],
  };
};

const configuredOf = (
  def: SoftwareComponentDef,
  probes: ApiProbes,
  snapshot: SoftwareStackSnapshot | null,
): boolean | null => {
  if (def.optional === undefined) return true;
  // Chromium is configured on the worker only, so it is known once a check has run.
  if (def.optional === 'chromium') return snapshot?.worker.chromiumConfigured ?? null;
  return probes.configured[def.optional];
};

export const componentOf = (
  def: SoftwareComponentDef,
  inputs: Omit<SoftwareStackInputs, 'catalog'>,
): SoftwareComponentDto => {
  const { manifest, probes, snapshot, today } = inputs;
  const installed = installedOf(def, manifest, probes, snapshot);
  const security = securityOf(def, manifest, snapshot, installed.version, today);
  const support = supportOf(def, snapshot, installed.version, today);
  const latest = latestOf(def, snapshot, installed.version, support, today);
  return {
    id: def.id,
    name: def.name,
    purpose: { en: def.purpose.en, ar: def.purpose.ar },
    kind: def.kind,
    category: def.category,
    runsIn: [...def.runsIn],
    logoKey: def.logoKey,
    homepage: def.homepage,
    packages: [...def.packages],
    devOnly: isSoftwareDevOnly(def.runsIn),
    optional: def.optional ?? null,
    configured: configuredOf(def, probes, snapshot),
    installed,
    latest: { version: latest.version, status: latest.status },
    deprecated: latest.deprecated,
    security: {
      status: security.status,
      advisories: security.advisories,
      waivedUntil: security.waivedUntil,
      complete: security.complete,
    },
    support: { status: support.status, until: support.until, cycle: support.cycle },
    recommendation: recommendationOf(
      def,
      installed.version,
      security.status,
      support.status,
      latest,
    ),
  };
};

export interface SoftwareStackInputs {
  catalog: readonly SoftwareComponentDef[];
  manifest: SoftwareStackManifest;
  probes: ApiProbes;
  snapshot: SoftwareStackSnapshot | null;
  /** Cairo's calendar day, YYYY-MM-DD. */
  today: string;
  appVersion: string;
  now: Date;
  /** When a «فحص الآن» was asked for and has not finished yet. */
  requestedAt: string | null;
  running: boolean;
}

/** The page: every row of the catalog, in its order, and the state of the check. */
export const buildSoftwareStackDto = (inputs: SoftwareStackInputs): SoftwareStackDto => {
  const { snapshot, manifest } = inputs;
  return {
    appVersion: inputs.appVersion,
    manifestHash: manifest.hash,
    generatedAt: inputs.now.toISOString(),
    check: {
      lastStartedAt: snapshot?.startedAt.toISOString() ?? null,
      lastFinishedAt: snapshot?.finishedAt.toISOString() ?? null,
      requestedAt: inputs.requestedAt,
      running: inputs.running,
      stale: snapshot !== null && snapshot.manifestHash !== manifest.hash,
      sources:
        snapshot === null
          ? null
          : {
              npmRegistry: tallyOf(snapshot.sources.npmRegistry),
              npmAdvisories: tallyOf(snapshot.sources.npmAdvisories),
              pypi: tallyOf(snapshot.sources.pypi),
              endoflife: tallyOf(snapshot.sources.endoflife),
            },
    },
    components: inputs.catalog.map((def) => componentOf(def, inputs)),
  };
};

const tallyOf = (
  tally: SourceTally | undefined,
): { asked: number; answered: number; failed: number } => ({
  asked: tally?.asked ?? 0,
  answered: tally?.answered ?? 0,
  failed: tally?.failed ?? 0,
});
