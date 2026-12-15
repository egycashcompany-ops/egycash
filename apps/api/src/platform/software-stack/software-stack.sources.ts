// The three public sources the software check asks (docs/12-planning/system-stack-page.md §3), and
// nothing else: the npm registry (latest releases, deprecations, advisories), PyPI (the OCR
// sidecar's Python packages) and endoflife.date (support windows). Only package names, versions
// and endoflife product ids leave the system — no personal data, no hostnames, no secrets.
//
// Every call goes through the one door (`outboundFetch`) under a PER-CALL policy naming exactly
// these three hosts — they are not added to the platform's named SaaS hosts, so no other caller
// can reach them (the `GOOGLE_MAPS_LINK_POLICY` precedent) — and every redirect hop is judged
// again. The door has no timeout and no size cap, so each call brings its own: a deadline that
// also bounds the DNS lookup, a capped body read, and at most one retry. Every answer is parsed
// with a schema that keeps only the fields used and caps every string and every list; anything
// else is a failure of that one item, which then reads "not checked" on the page. Nothing here
// throws.
//
// This module's own logs carry `{ host, status, failure }` only: never a body, never a URL. The
// door itself (`outbound.ts`) logs each destination it refuses — a host that does not resolve
// included — as origin and path, which for these calls names a package and its version.
import { lookup as dnsLookup } from 'node:dns/promises';
import semver from 'semver';
import { z } from 'zod';
import { ADVISORY_SEVERITIES, type AdvisorySeverity } from '@ecms/contracts';
import {
  OutboundBlockedError,
  outboundFetch,
  type AddressLookup,
  type OutboundPolicy,
} from '../../infrastructure/http/outbound';
import {
  ResponseTooLargeError,
  deadline,
  isAbortError,
  raceAbort,
  readCappedText,
} from '../../infrastructure/http/outbound-limits';
import { logger } from '../../infrastructure/logging/logger';
import { type AdvisoryFact, type EolRelease } from './software-stack.logic';

export const NPM_REGISTRY_HOST = 'registry.npmjs.org';
export const PYPI_HOST = 'pypi.org';
export const ENDOFLIFE_HOST = 'endoflife.date';

/** Exactly these three hosts, for this feature's calls only. Never a private address. */
export const SOFTWARE_STACK_POLICY: OutboundPolicy = {
  allowHosts: [NPM_REGISTRY_HOST, PYPI_HOST, ENDOFLIFE_HOST],
  pinnedHosts: [],
  allowPrivate: false,
};

/** A generic client name: it says what is asking, never which installation. */
export const SOFTWARE_STACK_USER_AGENT = 'ecms-software-stack-check';

/** Names per bulk advisory request. */
export const NPM_ADVISORY_CHUNK = 200;

/** Per-call limits (§3's table). */
export const LIMITS = {
  npmLatest: { timeoutMs: 8_000, maxBytes: 1024 * 1024 },
  npmVersion: { timeoutMs: 8_000, maxBytes: 1024 * 1024 },
  npmAdvisories: { timeoutMs: 20_000, maxBytes: 5 * 1024 * 1024 },
  pypiProject: { timeoutMs: 15_000, maxBytes: 8 * 1024 * 1024 },
  pypiRelease: { timeoutMs: 10_000, maxBytes: 4 * 1024 * 1024 },
  endoflife: { timeoutMs: 8_000, maxBytes: 1024 * 1024 },
} as const;

/** A Retry-After longer than this is not waited for: the item reads "not checked" instead. */
const MAX_RETRY_AFTER_MS = 10_000;

/** Why one item has no answer. Stored as the source's `lastError` and logged; never shown raw. */
export type SourceFailure =
  | 'blocked'
  | 'timeout'
  | 'unreachable'
  | 'rateLimited'
  | 'notFound'
  | 'http'
  | 'tooLarge'
  | 'invalid'
  | 'budget';

export type SourceResult<T> =
  { ok: true; value: T } | { ok: false; failure: SourceFailure; status: number | null };

/** Everything that touches the network's edges or the clock, so the specs never do. */
export interface SourceDeps {
  /** DNS for the policy's address check; real DNS when absent. Raced against each call's deadline. */
  lookup?: AddressLookup | undefined;
  now(): number;
  sleep(ms: number): Promise<void>;
  /** The run's budget: no call starts at or after this instant (`now()` scale). */
  deadlineAt: number;
}

const systemLookup: AddressLookup = async (hostname) => {
  const found = await dnsLookup(hostname, { all: true, verbatim: true });
  return found.map((entry) => entry.address);
};

// ── String caps and safe values ─────────────────────────────────────────────

/** A string, cut to `max` characters — registry data is data, and data has a size. */
const capped = (max: number) => z.string().transform((value) => value.slice(0, max));

/** A list, cut to its first `max` entries — for the same reason. */
const cappedList = <T extends z.ZodType>(item: T, max: number) =>
  z.array(item).transform((list) => list.slice(0, max));

/** Ids, aliases and fixed versions kept per advisory. */
export const MAX_ADVISORY_LIST = 20;
/** Advisories kept per package (npm) or per release (PyPI), worst first. */
export const MAX_ADVISORIES_PER_PACKAGE = 50;
/** PyPI records read per release, and endoflife.date release lines read per product. */
export const MAX_RECORDS = 200;
/**
 * The longest `vulnerable_versions` range matched. Real ranges run to a few hundred characters; a
 * longer one is not evaluated, and the package's versions then read "not checked".
 */
export const MAX_RANGE_LENGTH = 4_096;
/** What is stored of a range, for the record (the model's `maxlength`). */
const STORED_RANGE_LENGTH = 300;

/** Where an advisory link may point: the advisory databases themselves, over https (§11 R6). */
export const ADVISORY_URL_HOSTS: readonly string[] = [
  'github.com',
  'osv.dev',
  'nvd.nist.gov',
  'www.npmjs.com',
  'pypi.org',
];

/** The URL when it is https on a known advisory host and short; null otherwise — shown as text. */
export const safeAdvisoryUrl = (raw: unknown): string | null => {
  if (typeof raw !== 'string' || raw.length > 500) return null;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || url.username !== '' || url.password !== '' || url.port !== '') {
    return null;
  }
  return ADVISORY_URL_HOSTS.includes(url.hostname.toLowerCase()) ? url.href : null;
};

const NPM_NAME = /^(?:@[a-z0-9][a-z0-9._~-]*\/)?[a-z0-9][a-z0-9._~-]*$/i;
const PYPI_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const VERSION_TEXT = /^[0-9A-Za-z][0-9A-Za-z.+-]*$/;
const PRODUCT_ID = /^[a-z0-9][a-z0-9-]*$/;

/** `@types/node` → `@types%2fnode`, the registry's own form for a scoped name in a path. */
export const encodeNpmName = (name: string): string | null =>
  NPM_NAME.test(name) ? name.replace('/', '%2f') : null;

// ── The call ────────────────────────────────────────────────────────────────

interface CallSpec<T> {
  url: string;
  method?: 'GET' | 'POST';
  body?: string;
  timeoutMs: number;
  maxBytes: number;
  schema: z.ZodType<T>;
}

const failed = <T>(failure: SourceFailure, status: number | null = null): SourceResult<T> => ({
  ok: false,
  failure,
  status,
});

/** Retry-After as milliseconds — seconds or an HTTP date; null when absent or unreadable. */
export const retryAfterMs = (header: string | null, nowMs: number): number | null => {
  if (header === null) return null;
  const seconds = Number(header);
  if (Number.isFinite(seconds) && seconds >= 0) return seconds * 1000;
  const at = Date.parse(header);
  return Number.isNaN(at) ? null : Math.max(0, at - nowMs);
};

/** One attempt: the door, the deadline, the capped read, the schema. */
const attempt = async <T>(
  spec: CallSpec<T>,
  deps: SourceDeps,
): Promise<SourceResult<T> & { retryAfter?: number | null }> => {
  const limit = deadline(spec.timeoutMs);
  const baseLookup = deps.lookup ?? systemLookup;
  // Whether the address lookup itself failed (an error, no address, or the deadline). The door
  // reports that as a refusal too, but it is the network's trouble, not the policy's: retried, and
  // never recorded as `blocked`.
  let unresolved = false;
  const lookup: AddressLookup = async (hostname) => {
    try {
      const addresses = await raceAbort(baseLookup(hostname), limit.signal);
      if (addresses.length === 0) unresolved = true;
      return addresses;
    } catch (error) {
      unresolved = true;
      throw error;
    }
  };
  try {
    const response = await outboundFetch(
      spec.url,
      {
        method: spec.method ?? 'GET',
        headers: {
          accept: 'application/json',
          'user-agent': SOFTWARE_STACK_USER_AGENT,
          ...(spec.body === undefined ? {} : { 'content-type': 'application/json' }),
        },
        ...(spec.body === undefined ? {} : { body: spec.body }),
        signal: limit.signal,
      },
      { policy: SOFTWARE_STACK_POLICY, maxRedirects: 2, lookup },
    );
    if (response.status === 429) {
      await response.body?.cancel().catch(() => undefined);
      return {
        ...failed<T>('rateLimited', 429),
        retryAfter: retryAfterMs(response.headers.get('retry-after'), deps.now()),
      };
    }
    if (response.status === 404) {
      await response.body?.cancel().catch(() => undefined);
      return failed('notFound', 404);
    }
    if (response.status < 200 || response.status >= 300) {
      await response.body?.cancel().catch(() => undefined);
      return failed('http', response.status);
    }
    const text = await readCappedText(response, spec.maxBytes);
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      return failed('invalid', response.status);
    }
    const parsed = spec.schema.safeParse(json);
    return parsed.success ? { ok: true, value: parsed.data } : failed('invalid', response.status);
  } catch (error) {
    if (error instanceof OutboundBlockedError && unresolved) {
      return failed(limit.signal.aborted ? 'timeout' : 'unreachable');
    }
    if (error instanceof OutboundBlockedError) return failed('blocked');
    if (error instanceof ResponseTooLargeError) return failed('tooLarge');
    if (isAbortError(error) || limit.signal.aborted) return failed('timeout');
    return failed('unreachable');
  } finally {
    limit.clear();
  }
};

/** Failures worth one more try: the network, the server's own trouble, a rate limit. */
const retryable = (result: SourceResult<unknown>): boolean =>
  !result.ok &&
  (result.failure === 'timeout' ||
    result.failure === 'unreachable' ||
    result.failure === 'rateLimited' ||
    (result.failure === 'http' && (result.status ?? 0) >= 500));

/**
 * One item: the run's budget checked first, then at most two attempts — the second only after a
 * network error (a host that did not resolve included), a 5xx or a 429, 1 s later (or the server's
 * Retry-After, when that is 10 s or less). Never after a refusal by the policy (a host off the
 * list, a private address), another 4xx, a body too large or a schema failure.
 */
export const callSource = async <T>(
  spec: CallSpec<T>,
  deps: SourceDeps,
): Promise<SourceResult<T>> => {
  const host = new URL(spec.url).hostname;
  let result: SourceResult<T> & { retryAfter?: number | null } = failed('budget');
  for (let attemptNo = 1; attemptNo <= 2; attemptNo += 1) {
    if (deps.now() >= deps.deadlineAt) {
      result = failed('budget');
      break;
    }
    result = await attempt(spec, deps);
    if (result.ok || attemptNo === 2 || !retryable(result)) break;
    const wait =
      result.failure === 'rateLimited'
        ? (result.retryAfter ?? 1_000 * attemptNo)
        : 1_000 * attemptNo;
    if (wait > MAX_RETRY_AFTER_MS) break;
    await deps.sleep(wait);
  }
  if (!result.ok) {
    logger.warn(
      { host, status: result.status, failure: result.failure },
      'software stack source did not answer',
    );
    return { ok: false, failure: result.failure, status: result.status };
  }
  return { ok: true, value: result.value };
};

// ── npm ─────────────────────────────────────────────────────────────────────

const NpmVersionDocSchema = z.object({
  version: capped(100),
  // A deprecation is a message; `false` or absent means none.
  deprecated: z.union([z.string(), z.boolean()]).optional(),
});

export interface NpmVersionInfo {
  version: string;
  deprecated: boolean;
}

const versionInfo = (doc: z.infer<typeof NpmVersionDocSchema>): NpmVersionInfo => ({
  version: doc.version,
  deprecated:
    typeof doc.deprecated === 'string' ? doc.deprecated.trim() !== '' : doc.deprecated === true,
});

/** GET /{name}/latest — the release npm calls latest, and whether it is itself deprecated. */
export const fetchNpmLatest = async (
  name: string,
  deps: SourceDeps,
): Promise<SourceResult<NpmVersionInfo>> => {
  const encoded = encodeNpmName(name);
  if (encoded === null) return failed('invalid');
  const result = await callSource(
    {
      url: `https://${NPM_REGISTRY_HOST}/${encoded}/latest`,
      schema: NpmVersionDocSchema,
      ...LIMITS.npmLatest,
    },
    deps,
  );
  return result.ok ? { ok: true, value: versionInfo(result.value) } : result;
};

/** GET /{name}/{version} — whether the INSTALLED release was deprecated by its authors. */
export const fetchNpmVersion = async (
  name: string,
  version: string,
  deps: SourceDeps,
): Promise<SourceResult<NpmVersionInfo>> => {
  const encoded = encodeNpmName(name);
  if (encoded === null || !VERSION_TEXT.test(version)) return failed('invalid');
  const result = await callSource(
    {
      url: `https://${NPM_REGISTRY_HOST}/${encoded}/${encodeURIComponent(version)}`,
      schema: NpmVersionDocSchema,
      ...LIMITS.npmVersion,
    },
    deps,
  );
  return result.ok ? { ok: true, value: versionInfo(result.value) } : result;
};

const NpmBulkAdvisorySchema = z.object({
  id: z.union([z.number(), z.string()]),
  url: z.string().optional().nullable(),
  title: capped(300).optional().nullable(),
  severity: z.string().optional().nullable(),
  // NOT cut here: a range cut in the middle matches nothing ('>=2.0.0 <2.' is no range at all), and
  // an advisory would vanish silently. Matched whole, up to MAX_RANGE_LENGTH; cut only when stored.
  vulnerable_versions: z.string().optional().nullable(),
});
const NpmBulkAnswerSchema = z.record(z.string(), z.array(NpmBulkAdvisorySchema));

/** npm's severities on the page's scale: `info` reads `low`; anything unknown is `unrated`. */
export const npmSeverity = (severity: string | null | undefined): AdvisorySeverity => {
  switch ((severity ?? '').toLowerCase()) {
    case 'critical':
      return 'critical';
    case 'high':
      return 'high';
    case 'moderate':
    case 'medium':
      return 'moderate';
    case 'low':
    case 'info':
      return 'low';
    default:
      return 'unrated';
  }
};

/** The id an advisory is known by: its GHSA when the URL names one, else npm's own number. */
const npmAdvisoryIds = (
  id: number | string,
  url: string | null,
): { id: string; aliases: string[] } => {
  const own = String(id).slice(0, 64);
  const ghsa = /\b(GHSA(?:-[23456789cfghjmpqrvwx]{4}){3})\b/i.exec(url ?? '')?.[1];
  return ghsa === undefined ? { id: own, aliases: [] } : { id: ghsa.slice(0, 64), aliases: [own] };
};

export interface NpmAdvisoryChunkResult {
  /** The pairs this chunk asked about. */
  pairs: { name: string; version: string }[];
  /**
   * The pairs the answer covers: every asked pair, less those of a name with an advisory whose
   * range could not be read (absent, unparsable, too long) and versions that are not semver — the
   * answer says nothing reliable about those, so they read "not checked".
   */
  checked: { name: string; version: string }[];
  answered: boolean;
  /** Advisories that match one of the asked versions — the range is applied here. */
  advisories: AdvisoryFact[];
  failure: SourceFailure | null;
}

const severityOrder = (severity: AdvisorySeverity): number => ADVISORY_SEVERITIES.indexOf(severity);

/** At most MAX_ADVISORIES_PER_PACKAGE, worst first — the row's status is the worst, so it holds. */
const worstFirst = (advisories: AdvisoryFact[]): AdvisoryFact[] =>
  [...advisories]
    .sort((a, b) => severityOrder(a.severity) - severityOrder(b.severity))
    .slice(0, MAX_ADVISORIES_PER_PACKAGE);

/**
 * POST /-/npm/v1/security/advisories/bulk with `{ name: [versions] }` for up to 200 names. The
 * answer lists advisories per name whatever version they hit; one is kept for a version only when
 * that version satisfies its whole `vulnerable_versions` (pre-releases included).
 */
export const fetchNpmAdvisories = async (
  chunk: ReadonlyMap<string, readonly string[]>,
  deps: SourceDeps,
): Promise<NpmAdvisoryChunkResult> => {
  const body: Record<string, string[]> = {};
  const pairs: { name: string; version: string }[] = [];
  for (const [name, versions] of chunk) {
    body[name] = [...versions];
    for (const version of versions) pairs.push({ name, version });
  }
  const result = await callSource(
    {
      url: `https://${NPM_REGISTRY_HOST}/-/npm/v1/security/advisories/bulk`,
      method: 'POST',
      body: JSON.stringify(body),
      schema: NpmBulkAnswerSchema,
      ...LIMITS.npmAdvisories,
    },
    deps,
  );
  if (!result.ok) {
    return { pairs, checked: [], answered: false, advisories: [], failure: result.failure };
  }
  const advisories: AdvisoryFact[] = [];
  const unread = new Set<string>();
  for (const [name, list] of Object.entries(result.value)) {
    const versions = chunk.get(name);
    if (versions === undefined) continue;
    const found: AdvisoryFact[] = [];
    for (const advisory of list) {
      const range = advisory.vulnerable_versions ?? null;
      if (
        range === null ||
        range.length > MAX_RANGE_LENGTH ||
        semver.validRange(range, { includePrerelease: true }) === null
      ) {
        unread.add(name);
        continue;
      }
      const url = safeAdvisoryUrl(advisory.url);
      const ids = npmAdvisoryIds(advisory.id, advisory.url ?? null);
      for (const version of versions) {
        if (semver.valid(version) === null) continue;
        let hit = false;
        try {
          hit = semver.satisfies(version, range, { includePrerelease: true });
        } catch {
          unread.add(name);
          continue;
        }
        if (!hit) continue;
        found.push({
          ecosystem: 'npm',
          package: name,
          version,
          id: ids.id,
          aliases: ids.aliases,
          title: advisory.title ?? '',
          severity: npmSeverity(advisory.severity),
          url,
          range: range.slice(0, STORED_RANGE_LENGTH),
          fixedIn: [],
        });
      }
    }
    advisories.push(...worstFirst(found));
  }
  const checked = pairs.filter(
    (pair) => !unread.has(pair.name) && semver.valid(pair.version) !== null,
  );
  return { pairs, checked, answered: true, advisories, failure: null };
};

// ── PyPI ────────────────────────────────────────────────────────────────────

const PypiProjectSchema = z.object({ info: z.object({ version: capped(100) }) });

/** GET /pypi/{name}/json — the latest release. (Several MB for numpy or Pillow; capped at 8 MiB.) */
export const fetchPypiLatest = async (
  name: string,
  deps: SourceDeps,
): Promise<SourceResult<string>> => {
  if (!PYPI_NAME.test(name)) return failed('invalid');
  const result = await callSource(
    {
      url: `https://${PYPI_HOST}/pypi/${name}/json`,
      schema: PypiProjectSchema,
      ...LIMITS.pypiProject,
    },
    deps,
  );
  return result.ok ? { ok: true, value: result.value.info.version } : result;
};

const PypiVulnerabilitySchema = z.object({
  id: capped(64),
  aliases: cappedList(capped(64), MAX_ADVISORY_LIST).nullable().optional(),
  summary: capped(300).nullable().optional(),
  details: capped(2000).nullable().optional(),
  fixed_in: cappedList(capped(100), MAX_ADVISORY_LIST).nullable().optional(),
  link: z.string().nullable().optional(),
  withdrawn: z.string().nullable().optional(),
});
const PypiReleaseSchema = z.object({
  info: z.object({ version: capped(100), yanked: z.boolean().optional() }),
  vulnerabilities: cappedList(PypiVulnerabilitySchema, MAX_RECORDS).optional(),
});

export interface PypiReleaseInfo {
  yanked: boolean;
  advisories: AdvisoryFact[];
}

/**
 * PyPI's records for one release, merged into one advisory per flaw: records that share an id or
 * an alias (a PYSEC entry and the GHSA it mirrors) are one advisory, and a withdrawn record is
 * dropped. PyPI carries no severity, so every one is `unrated`.
 */
export const mergePypiVulnerabilities = (
  name: string,
  version: string,
  records: readonly z.infer<typeof PypiVulnerabilitySchema>[],
): AdvisoryFact[] => {
  const live = records.filter((r) => r.withdrawn === null || r.withdrawn === undefined);
  // Union-find over the records, joined by any shared id or alias.
  const parent = live.map((_, index) => index);
  const find = (i: number): number => {
    let at = i;
    while (parent[at] !== at) at = parent[at] as number;
    return at;
  };
  const owner = new Map<string, number>();
  live.forEach((record, index) => {
    for (const key of [record.id, ...(record.aliases ?? [])].map((k) => k.toUpperCase())) {
      const seen = owner.get(key);
      if (seen === undefined) owner.set(key, index);
      else parent[find(index)] = find(seen);
    }
  });
  const groups = new Map<number, z.infer<typeof PypiVulnerabilitySchema>[]>();
  live.forEach((record, index) => {
    const root = find(index);
    groups.set(root, [...(groups.get(root) ?? []), record]);
  });
  const out: AdvisoryFact[] = [];
  for (const group of groups.values()) {
    const ids = [...new Set(group.flatMap((r) => [r.id, ...(r.aliases ?? [])]))];
    // A GHSA id first when the group has one: it is the id the waivers and the links use.
    const primary = ids.find((id) => /^GHSA-/i.test(id)) ?? (group[0] as (typeof group)[0]).id;
    const first = group.find((r) => (r.summary ?? '').trim() !== '') ?? group[0];
    const title = (first?.summary ?? first?.details?.split('\n')[0] ?? '').trim().slice(0, 300);
    out.push({
      ecosystem: 'pypi',
      package: name,
      version,
      id: primary.slice(0, 64),
      aliases: ids
        .filter((id) => id !== primary)
        .sort()
        .slice(0, MAX_ADVISORY_LIST),
      title,
      severity: 'unrated',
      url: group.map((r) => safeAdvisoryUrl(r.link)).find((u) => u !== null) ?? null,
      range: null,
      fixedIn: [...new Set(group.flatMap((r) => r.fixed_in ?? []))]
        .sort()
        .slice(0, MAX_ADVISORY_LIST),
    });
  }
  return out
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .slice(0, MAX_ADVISORIES_PER_PACKAGE);
};

/** GET /pypi/{name}/{version}/json — whether the release was yanked, and its known flaws. */
export const fetchPypiRelease = async (
  name: string,
  version: string,
  deps: SourceDeps,
): Promise<SourceResult<PypiReleaseInfo>> => {
  if (!PYPI_NAME.test(name) || !VERSION_TEXT.test(version)) return failed('invalid');
  const result = await callSource(
    {
      url: `https://${PYPI_HOST}/pypi/${name}/${encodeURIComponent(version)}/json`,
      schema: PypiReleaseSchema,
      ...LIMITS.pypiRelease,
    },
    deps,
  );
  if (!result.ok) return result;
  return {
    ok: true,
    value: {
      yanked: result.value.info.yanked === true,
      advisories: mergePypiVulnerabilities(name, version, result.value.vulnerabilities ?? []),
    },
  };
};

// ── endoflife.date ──────────────────────────────────────────────────────────

const looseText = z
  .union([z.string(), z.number()])
  .transform((value) => String(value).slice(0, 100));
const looseDate = z
  .unknown()
  .transform((value) =>
    typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : null,
  );

/**
 * The v1 answer, `{ result: { releases: [{ name, isLts, eolFrom, isEol, latest: { name } }] } }`.
 *
 * NOT VERIFIED AGAINST THE LIVE SITE: the build sandbox could not reach endoflife.date, so this is
 * written to the shape the site documents and the spec's fixture is synthetic. It is lenient on
 * purpose — every field optional, unknown fields dropped — and it also reads the older
 * `/api/{product}.json` array (`cycle`, `eol` as a date or a boolean, `lts`, `latest`), so a
 * change of shape reads "not checked", never a crash.
 */
const EolV1Schema = z.object({
  result: z.object({
    releases: cappedList(
      z.object({
        name: looseText,
        isLts: z.unknown().optional(),
        eolFrom: looseDate.optional(),
        isEol: z.unknown().optional(),
        latest: z.object({ name: looseText.optional().nullable() }).nullable().optional(),
      }),
      MAX_RECORDS,
    ),
  }),
});
const EolLegacySchema = cappedList(
  z.object({
    cycle: looseText,
    eol: z.unknown().optional(),
    lts: z.unknown().optional(),
    latest: looseText.optional().nullable(),
  }),
  MAX_RECORDS,
);
const EolAnswerSchema = z.union([EolV1Schema, EolLegacySchema]);

/** Either answer shape, as the releases the rules read. `today` decides a date-only `eol`. */
export const eolReleasesOf = (
  answer: z.infer<typeof EolAnswerSchema>,
  today: string,
): EolRelease[] => {
  if (Array.isArray(answer)) {
    return answer.map((r) => {
      const eolFrom = typeof r.eol === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(r.eol) ? r.eol : null;
      return {
        cycle: r.cycle,
        eolFrom,
        isEol: r.eol === true || (eolFrom !== null && eolFrom <= today),
        isLts: r.lts === true || typeof r.lts === 'string',
        latest: r.latest ?? null,
      };
    });
  }
  return answer.result.releases.map((r) => {
    const eolFrom = r.eolFrom ?? null;
    return {
      cycle: r.name,
      eolFrom,
      isEol: r.isEol === true || (r.isEol === undefined && eolFrom !== null && eolFrom <= today),
      isLts: r.isLts === true,
      latest: r.latest?.name ?? null,
    };
  });
};

/** GET /api/v1/products/{product}/ — the product's release lines and their support windows. */
export const fetchEolProduct = async (
  product: string,
  today: string,
  deps: SourceDeps,
): Promise<SourceResult<EolRelease[]>> => {
  if (!PRODUCT_ID.test(product)) return failed('invalid');
  const result = await callSource(
    {
      url: `https://${ENDOFLIFE_HOST}/api/v1/products/${product}/`,
      schema: EolAnswerSchema,
      ...LIMITS.endoflife,
    },
    deps,
  );
  return result.ok ? { ok: true, value: eolReleasesOf(result.value, today) } : result;
};
