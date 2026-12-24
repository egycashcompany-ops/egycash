// Every piece of software ECMS runs on, the version installed, and what is known against it — the
// «البرمجيات والإصدارات» page (/system/stack).
//
// «عايزك تزود صفحة بالمعلومات دى فى https://ecms.egycash.com.eg/system الإدارة وتعملها Update لو
// حاجة أتغيرت بلوجو كل حاجة جنبها».
//
// Three inputs meet in the API at READ time, never stored as a verdict:
//   • the manifest generated from package-lock.json, the package.json files, the OCR requirements
//     and the Dockerfiles, bundled into the server — what is INSTALLED;
//   • live probes (Node.js, npm, MongoDB, Redis) — what the running servers report;
//   • the raw facts the worker's check stored at its last run — latest releases, advisories that
//     match an installed version, support windows.
// A deploy therefore changes "installed" at once, and anything the last run did not cover reads
// "not checked" rather than an old answer.
//
// The catalog of components (which packages make up which row, and what each is used for, in both
// languages) is data, in software-stack-catalog.ts beside this file. The purposes reach the page in
// the API's answer, behind `softwareStack.view` — never in the web app's always-loaded translations,
// which anyone can download before signing in. For the same reason every enum schema below is
// marked `/* @__PURE__ */`: a bundler can then leave the ones the web app does not use — the logo
// slugs, the probes, the optional features — out of its entry chunk.
import { z } from 'zod';
import { type LocalizedString } from '../common/localized.js';

/** What a row is, which decides where its versions come from and which sources apply. */
export const SOFTWARE_KINDS = ['npm', 'python', 'runtime', 'service', 'infra'] as const;
export const SoftwareKindSchema = /* @__PURE__ */ z.enum(SOFTWARE_KINDS);
export type SoftwareKind = z.infer<typeof SoftwareKindSchema>;

/** The page's groups, in the order the page shows them. */
export const SOFTWARE_CATEGORIES = [
  'runtime',
  'data',
  'server',
  'security',
  'files',
  'messaging',
  'observability',
  'ui',
  'ocr',
  'build',
  'quality',
  'infra',
] as const;
export const SoftwareCategorySchema = /* @__PURE__ */ z.enum(SOFTWARE_CATEGORIES);
export type SoftwareCategory = z.infer<typeof SoftwareCategorySchema>;

/**
 * Where a component runs. A row that runs only in `dev` and/or `ci` is a development tool: it is
 * not shipped, so its advisories never read as more than a warning (`isSoftwareDevOnly`).
 */
export const SOFTWARE_RUNS_IN = ['api', 'worker', 'web', 'ocr', 'hosting', 'ci', 'dev'] as const;
export const SoftwareRunsInSchema = /* @__PURE__ */ z.enum(SOFTWARE_RUNS_IN);
export type SoftwareRunsIn = z.infer<typeof SoftwareRunsInSchema>;

/** The places where `runsIn` means "a development tool, not shipped". */
export const SOFTWARE_DEV_ONLY_RUNS_IN: readonly SoftwareRunsIn[] = ['dev', 'ci'];

/** True when every place a component runs is development or CI — it is not shipped. */
export const isSoftwareDevOnly = (runsIn: readonly SoftwareRunsIn[]): boolean =>
  runsIn.length > 0 && runsIn.every((r) => SOFTWARE_DEV_ONLY_RUNS_IN.includes(r));

/**
 * A version a running server reports about itself. `node`, `npm`, `mongo` and `redis` are asked by
 * the API on each read (cached briefly); `chromium` and `clamav` are asked by the worker during its
 * check, because only the worker has them configured.
 */
export const SOFTWARE_PROBES = ['node', 'npm', 'mongo', 'redis', 'chromium', 'clamav'] as const;
export const SoftwareProbeSchema = /* @__PURE__ */ z.enum(SOFTWARE_PROBES);
export type SoftwareProbe = z.infer<typeof SoftwareProbeSchema>;

/** A component that matters only when the deployment turns its feature on. */
export const SOFTWARE_OPTIONAL_FEATURES = ['ocr', 'chromium', 'clamav', 'n8n'] as const;
export const SoftwareOptionalFeatureSchema = /* @__PURE__ */ z.enum(SOFTWARE_OPTIONAL_FEATURES);
export type SoftwareOptionalFeature = z.infer<typeof SoftwareOptionalFeatureSchema>;

/**
 * Logos, as Simple Icons slugs (simple-icons 16.41.0, every one checked present). The web app
 * imports exactly these, so a key nothing uses is a dead import and a missing one a compile error.
 * A row with no logo here (`logoKey: null`) shows a lettered badge instead.
 */
export const SOFTWARE_LOGO_KEYS = [
  'nodedotjs',
  'npm',
  'python',
  'mongodb',
  'mongoose',
  'redis',
  'express',
  'socketdotio',
  'zod',
  'semver',
  'jsonwebtokens',
  'webauthn',
  'puppeteer',
  'mozilla',
  'pino',
  'sentry',
  'react',
  'reactrouter',
  'redux',
  'reactquery',
  'threedotjs',
  'leaflet',
  'mediapipe',
  'jetbrains',
  'simpleicons',
  'paddlepaddle',
  'opencv',
  'numpy',
  'typescript',
  'vite',
  'vitest',
  'tailwindcss',
  'postcss',
  'autoprefixer',
  'eslint',
  'prettier',
  'railway',
  'githubactions',
  'docker',
  'n8n',
] as const;
export const SoftwareLogoKeySchema = /* @__PURE__ */ z.enum(SOFTWARE_LOGO_KEYS);
export type SoftwareLogoKey = z.infer<typeof SoftwareLogoKeySchema>;

/** How a support window is matched: Node.js cycles are majors ("22"), Python's are "3.11". */
export const SOFTWARE_EOL_CYCLES = ['major', 'majorMinor'] as const;
export const SoftwareEolCycleSchema = /* @__PURE__ */ z.enum(SOFTWARE_EOL_CYCLES);
export type SoftwareEolCycle = z.infer<typeof SoftwareEolCycleSchema>;

/** The package registries advisories come from. */
export const SOFTWARE_ECOSYSTEMS = ['npm', 'pypi'] as const;
export const SoftwareEcosystemSchema = /* @__PURE__ */ z.enum(SOFTWARE_ECOSYSTEMS);
export type SoftwareEcosystem = z.infer<typeof SoftwareEcosystemSchema>;

/**
 * Advisory severities, worst first — the ORDER IS THE RANK. npm's `info` is read as `low`; a PyPI
 * record carries no severity and is `unrated`, which ranks above `moderate` on purpose: an advisory
 * nobody has rated is not assumed to be mild.
 */
export const ADVISORY_SEVERITIES = ['critical', 'high', 'unrated', 'moderate', 'low'] as const;
export const AdvisorySeveritySchema = /* @__PURE__ */ z.enum(ADVISORY_SEVERITIES);
export type AdvisorySeverity = z.infer<typeof AdvisorySeveritySchema>;

/**
 * A row's security status.
 * `none`          — every installed package of the row was checked, and nothing matches.
 * a severity      — the worst active (not waived) advisory against the row.
 * `waived`        — advisories match, and every one is waived (scripts/dependency-audit.waivers.json)
 *                   until a date not yet passed.
 * `notChecked`    — no check has run, or some installed package was not covered by the last one.
 * `notApplicable` — runtimes, services and hosting: no advisory source is used for them.
 */
export const SOFTWARE_SECURITY_STATUSES = [
  'none',
  ...ADVISORY_SEVERITIES,
  'waived',
  'notChecked',
  'notApplicable',
] as const;
export const SoftwareSecurityStatusSchema = /* @__PURE__ */ z.enum(SOFTWARE_SECURITY_STATUSES);
export type SoftwareSecurityStatus = z.infer<typeof SoftwareSecurityStatusSchema>;

/**
 * Whether the installed release line is still supported by its authors (endoflife.date).
 * `endingSoon` — support ends within `SOFTWARE_STACK_ENDING_SOON_MONTHS`, the boundary included.
 * `notTracked` — the row has no support source.
 */
export const SOFTWARE_SUPPORT_STATUSES = [
  'supported',
  'endingSoon',
  'ended',
  'notTracked',
  'notChecked',
] as const;
export const SoftwareSupportStatusSchema = /* @__PURE__ */ z.enum(SOFTWARE_SUPPORT_STATUSES);
export type SoftwareSupportStatus = z.infer<typeof SoftwareSupportStatusSchema>;

/**
 * The one thing to do about a row, the first rule that matches winning: `managed` (hosting we do
 * not run), `notReported` (the installed version is unknown), `unsupported`, `securityUpdate`,
 * `deprecated`, `planUpgrade`, `notTracked`, `notChecked`, then `major` / `minor` / `patch`, and
 * otherwise `upToDate`.
 */
export const SOFTWARE_RECOMMENDATIONS = [
  'upToDate',
  'patch',
  'minor',
  'major',
  'planUpgrade',
  'deprecated',
  'securityUpdate',
  'unsupported',
  'notChecked',
  'notReported',
  'notTracked',
  'managed',
] as const;
export const SoftwareRecommendationSchema = /* @__PURE__ */ z.enum(SOFTWARE_RECOMMENDATIONS);
export type SoftwareRecommendation = z.infer<typeof SoftwareRecommendationSchema>;

/** Where the installed version shown was read from. */
export const SOFTWARE_VERSION_SOURCES = [
  'lockfile',
  'packageJson',
  'requirements',
  'dockerfile',
  'probe',
  'none',
] as const;
export const SoftwareVersionSourceSchema = /* @__PURE__ */ z.enum(SOFTWARE_VERSION_SOURCES);
export type SoftwareVersionSource = z.infer<typeof SoftwareVersionSourceSchema>;

/** The outside sources the worker's check asks. Only package names and versions are sent. */
export const SOFTWARE_CHECK_SOURCES = [
  'npmRegistry',
  'npmAdvisories',
  'pypi',
  'endoflife',
] as const;
export const SoftwareCheckSourceSchema = /* @__PURE__ */ z.enum(SOFTWARE_CHECK_SOURCES);
export type SoftwareCheckSource = z.infer<typeof SoftwareCheckSourceSchema>;

/** The scheduled task that runs the check: nightly, after a deploy, and on «فحص الآن». */
export const SOFTWARE_STACK_TASK_KEY = 'platform.softwareStack.check';

/** Support ending within this many months reads `endingSoon`. */
export const SOFTWARE_STACK_ENDING_SOON_MONTHS = 6;

/** How long a stored check is kept before it expires. */
export const SOFTWARE_STACK_HISTORY_DAYS = 90;

/** A component id: camelCase. It is also the suffix of the row's i18n purpose key. */
export const SOFTWARE_COMPONENT_ID_PATTERN = /^[a-z][a-zA-Z0-9]*$/;

/** One row of the catalog (software-stack-catalog.ts). */
export interface SoftwareComponentDef {
  /** camelCase, unique, matching `SOFTWARE_COMPONENT_ID_PATTERN`; never displayed. */
  id: string;
  /** The brand as its authors write it ('Node.js', 'React Router'). Not translated. */
  name: string;
  /**
   * What the system uses it for, one sentence in each language (formal Arabic). No versions, dates
   * or waivers: those change, and the sentence would go stale.
   */
  purpose: LocalizedString;
  kind: SoftwareKind;
  /**
   * npm or PyPI package names; `packages[0]` is the one whose latest release is shown.
   * - `npm` and `python` rows: every direct dependency name in the repository's manifests belongs
   *   to exactly one row (the API's catalog spec enforces it), `@ecms/*` excepted as our own.
   * - `runtime` and `service` rows: a name here is looked up on the npm registry for its latest
   *   release only (`npm`, `n8n`); nothing in the repository installs it.
   * - `infra` rows: none.
   */
  packages: readonly string[];
  category: SoftwareCategory;
  /** Every value in `SOFTWARE_DEV_ONLY_RUNS_IN` only ⇒ a development tool (`isSoftwareDevOnly`). */
  runsIn: readonly SoftwareRunsIn[];
  /** `null` ⇒ a lettered badge. */
  logoKey: SoftwareLogoKey | null;
  /** The endoflife.date product id and how the installed version maps onto its release cycles. */
  eol?: { product: string; cycle: SoftwareEolCycle };
  probe?: SoftwareProbe;
  /**
   * The container image whose tag is the declared version (a Dockerfile `FROM` or a
   * docker-compose `image:`), matched against the manifest's images by name.
   */
  image?: string;
  /** Only matters when the deployment uses this feature. */
  optional?: SoftwareOptionalFeature;
  homepage: `https://${string}`;
}

/** `POST /platform/software-stack/checks` — asks for a check now. Takes nothing. */
export const RequestSoftwareStackCheckSchema = z.object({}).strict();
export type RequestSoftwareStackCheck = z.infer<typeof RequestSoftwareStackCheckSchema>;

/** One advisory that matches an installed version of one of the row's packages. */
export interface SoftwareAdvisoryDto {
  id: string;
  aliases: string[];
  ecosystem: SoftwareEcosystem;
  package: string;
  version: string;
  severity: AdvisorySeverity;
  /** English, from the source — rendered `lang="en" dir="ltr"`. */
  title: string;
  /** Null unless it is https on a known advisory host; otherwise the advisory renders as text. */
  url: string | null;
  fixedIn: string[];
  /** `direct` — a package of this row; `transitive` — something one of them pulls in. */
  path: 'direct' | 'transitive';
  /** YYYY-MM-DD, when a waiver covers it. */
  waivedUntil: string | null;
}

export interface SoftwareComponentDto {
  id: string;
  name: string;
  /** What the system uses it for — the catalog's sentence, both languages; the reader picks one. */
  purpose: LocalizedString;
  kind: SoftwareKind;
  category: SoftwareCategory;
  runsIn: SoftwareRunsIn[];
  logoKey: SoftwareLogoKey | null;
  homepage: string;
  packages: string[];
  devOnly: boolean;
  optional: SoftwareOptionalFeature | null;
  /** Whether this deployment turns the optional feature on; null = unknown (Chromium before a check). */
  configured: boolean | null;
  installed: {
    version: string | null;
    source: SoftwareVersionSource;
    /** The declared range or image tag. */
    declared: string | null;
    /** Other versions of the same package also installed, with the direct dependencies behind them. */
    others: { version: string; via: string[] }[];
  };
  latest: { version: string | null; status: 'checked' | 'notChecked' | 'notTracked' };
  deprecated: boolean;
  security: {
    status: SoftwareSecurityStatus;
    advisories: SoftwareAdvisoryDto[];
    waivedUntil: string | null;
    /** False when some installed package of the row was not covered by the last check. */
    complete: boolean;
  };
  support: { status: SoftwareSupportStatus; until: string | null; cycle: string | null };
  recommendation: SoftwareRecommendation;
}

/** `GET /platform/software-stack`. */
export interface SoftwareStackDto {
  appVersion: string;
  /** The bundled manifest's hash. */
  manifestHash: string;
  generatedAt: string;
  check: {
    lastStartedAt: string | null;
    lastFinishedAt: string | null;
    /** Set while a «فحص الآن» is waiting or running. */
    requestedAt: string | null;
    running: boolean;
    /** The bundled manifest differs from the one the last check ran against. */
    stale: boolean;
    /** The last check's tallies per source; null before any check. */
    sources: Record<
      SoftwareCheckSource,
      { asked: number; answered: number; failed: number }
    > | null;
  };
  components: SoftwareComponentDto[];
}
