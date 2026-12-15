// The software check, run by the worker (docs/12-planning/system-stack-page.md §4): nightly, on
// «فحص الآن», and once after a deploy whose manifest the last check did not see. It gathers raw
// facts from the three public sources and stores them as one document; the page turns them into
// statuses when it is read.
//
// Single-flight across every worker and against the queue's own concurrency: a Redis lease
// (`setIfAbsent`, ten minutes) is taken first, and a run that finds it held returns at once. A run
// nobody asked for also skips when the newest stored run already checked this very manifest less
// than fifteen minutes ago — several replicas booting after one deploy ask for one check, not three.
//
// Every source is independent and nothing throws on its way through: a source that fails is
// counted, and its items read "not checked". Each host is asked on its own lanes, side by side, so
// a host that black-holes every connection spends only its own share of the run's budget. Only
// when EVERY source failed does the run throw — at the very end, after its document is stored — so
// the scheduled task's last result says `failed`.
//
// A PAUSED scheduled task (`scheduledTask.manage`) is the operator's off switch: nothing this
// feature starts by itself — the run after a deploy, «فحص الآن» — reaches the registries while it
// lasts, whether it was paused before the job was queued or after. An explicit run-now on the
// scheduled task is the one deliberate exception: its payload names no trigger.
import { randomUUID } from 'node:crypto';
import { Types } from 'mongoose';
import { z } from 'zod';
import {
  ADVISORY_SEVERITIES,
  SOFTWARE_COMPONENTS,
  SOFTWARE_STACK_HISTORY_DAYS,
  SOFTWARE_STACK_TASK_KEY,
  cairoYmd,
  type SoftwareCheckSource,
  type SoftwareComponentDef,
} from '@ecms/contracts';
import { type AddressLookup } from '../../infrastructure/http/outbound';
import { logger } from '../../infrastructure/logging/logger';
import { enqueue } from '../../infrastructure/queue/jobs';
import { getCache } from '../../infrastructure/redis/cache';
import { publishAuditedChange } from '../realtime';
import { ScheduledTaskModel } from '../scheduler/scheduled-task.model';
import { SoftwareStackCheckModel, type SoftwareStackCheckDoc } from './software-stack-check.model';
import {
  installedNpm,
  npmPairs,
  pairKey,
  type AdvisoryFact,
  type EolFact,
  type LatestFact,
  type SourceTally,
} from './software-stack.logic';
import { SOFTWARE_STACK_MANIFEST, type SoftwareStackManifest } from './software-stack.manifest';
import { workerProbes } from './software-stack.probes';
import {
  NPM_ADVISORY_CHUNK,
  fetchEolProduct,
  fetchNpmAdvisories,
  fetchNpmLatest,
  fetchNpmVersion,
  fetchPypiLatest,
  fetchPypiRelease,
  type SourceDeps,
  type SourceResult,
} from './software-stack.sources';

/** «فحص الآن» waiting or running: `${iso}|${userId}|${uuid}`. Cleared by the end of ANY run. */
export const SOFTWARE_STACK_REQUESTED_KEY = 'software-stack:check:requested';
export const SOFTWARE_STACK_REQUESTED_TTL_SECONDS = 900;
/** A run in progress: `${iso}|${uuid}`. Released by its holder only. */
export const SOFTWARE_STACK_RUNNING_KEY = 'software-stack:check:running';
export const SOFTWARE_STACK_RUNNING_TTL_SECONDS = 600;

/** The whole run's budget, checked before every call. */
export const SOFTWARE_STACK_RUN_BUDGET_MS = 5 * 60_000;
/** Calls in flight at once. */
export const SOFTWARE_STACK_CONCURRENCY = 4;
/** A run nobody asked for skips when the same manifest was checked this recently. */
export const SOFTWARE_STACK_FRESH_MS = 15 * 60_000;
/** The deploy trigger waits this long, so the new build's processes are up before it runs. */
export const SOFTWARE_STACK_AFTER_DEPLOY_DELAY_MS = 120_000;
/**
 * Advisories one run keeps, worst first. Real runs hold a few dozen; this bounds the stored
 * document (MongoDB's 16 MB) whatever a misbehaving registry sends.
 */
export const SOFTWARE_STACK_MAX_ADVISORIES = 1_000;

const DAY_MS = 24 * 60 * 60_000;

/** The run's links to the network and the clock — replaced by the specs (`setSoftwareStackDepsForTests`). */
export interface SoftwareStackCheckDeps {
  lookup?: AddressLookup | undefined;
  now(): number;
  sleep(ms: number): Promise<void>;
}

const realDeps: SoftwareStackCheckDeps = {
  now: () => Date.now(),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
};

let depsOverride: SoftwareStackCheckDeps | null = null;

/** Test-only: an injected DNS and clock, so the real `outboundFetch` runs against a stubbed fetch. */
export const setSoftwareStackDepsForTests = (deps: SoftwareStackCheckDeps | null): void => {
  depsOverride = deps;
};

const currentDeps = (): SoftwareStackCheckDeps => depsOverride ?? realDeps;

/**
 * Why a run was queued. `scheduled` is the nightly run and an explicit run-now on the scheduled
 * task — both queue `{}`; `request` is «فحص الآن»; `deploy` is the run after a deploy.
 */
export type SoftwareStackTrigger = 'scheduled' | 'request' | 'deploy';

const SoftwareStackJobSchema = z.object({ trigger: z.enum(['request', 'deploy']) });

/** The trigger a queued job carries; anything else (`{}`, an older deploy's job) is `scheduled`. */
export const softwareStackTriggerOf = (payload: unknown): SoftwareStackTrigger => {
  const parsed = SoftwareStackJobSchema.safeParse(payload);
  return parsed.success ? parsed.data.trigger : 'scheduled';
};

/** Whether the operator paused the scheduled task. Throws when the registry cannot be read. */
export const softwareStackCheckPaused = async (): Promise<boolean> => {
  const row = await ScheduledTaskModel.findOne({ key: SOFTWARE_STACK_TASK_KEY }, { status: 1 })
    .lean<{ status: string }>()
    .exec();
  return row?.status === 'paused';
};

/** The literal pair, so the realtime registry's scan finds it (realtime-registry.spec.ts). */
const softwareStackRef = () =>
  ({ moduleId: 'platform', entityType: 'softwareStack', entityId: 'default' }) as const;

/** Runs `work` over `items`, at most `limit` at a time, results in input order. */
const mapPool = async <T, R>(
  items: readonly T[],
  limit: number,
  work: (item: T) => Promise<R>,
): Promise<R[]> => {
  const out: R[] = new Array<R>(items.length);
  let next = 0;
  const lane = async (): Promise<void> => {
    while (next < items.length) {
      const at = next;
      next += 1;
      out[at] = await work(items[at] as T);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, lane));
  return out;
};

const emptyTally = (): SourceTally => ({ asked: 0, answered: 0, failed: 0, lastError: null });

const count = <T>(tally: SourceTally, result: SourceResult<T>): SourceResult<T> => {
  tally.asked += 1;
  if (result.ok) tally.answered += 1;
  else {
    tally.failed += 1;
    tally.lastError = result.failure;
  }
  return result;
};

/** The npm names whose latest release is looked up: every direct dependency, plus npm and n8n. */
export const npmNamesToLookUp = (
  manifest: SoftwareStackManifest,
  catalog: readonly SoftwareComponentDef[],
): string[] => {
  const names = new Set(manifest.directNames);
  for (const def of catalog) {
    if ((def.kind === 'runtime' || def.kind === 'service') && def.packages.length > 0) {
      for (const name of def.packages) names.add(name);
    }
  }
  return [...names].sort();
};

/** Splits the installed npm pairs into bulk-request chunks of at most `size` names. */
export const advisoryChunks = (
  manifest: SoftwareStackManifest,
  size: number = NPM_ADVISORY_CHUNK,
): Map<string, string[]>[] => {
  const entries = [...npmPairs(manifest).entries()]
    .map(([name, versions]) => [name, [...versions].sort()] as const)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  const chunks: Map<string, string[]>[] = [];
  for (let i = 0; i < entries.length; i += size) {
    chunks.push(new Map(entries.slice(i, i + size)));
  }
  return chunks;
};

interface Gathered {
  sources: Record<SoftwareCheckSource, SourceTally>;
  latest: LatestFact[];
  advisories: AdvisoryFact[];
  checked: string[];
  eol: EolFact[];
}

interface HostAnswer {
  latest: LatestFact[];
  advisories: AdvisoryFact[];
  checked: string[];
}

/**
 * The npm registry: first the advisories over every installed pair, dev included, 200 names a
 * request — they are what the page exists for — then each name's latest release and whether the
 * installed release was deprecated.
 */
const askNpm = async (
  manifest: SoftwareStackManifest,
  catalog: readonly SoftwareComponentDef[],
  deps: SourceDeps,
  sources: Record<SoftwareCheckSource, SourceTally>,
): Promise<HostAnswer> => {
  const chunks = await mapPool(
    advisoryChunks(manifest),
    SOFTWARE_STACK_CONCURRENCY,
    async (chunk) => {
      const answer = await fetchNpmAdvisories(chunk, deps);
      count(
        sources.npmAdvisories,
        answer.answered
          ? { ok: true, value: null }
          : { ok: false, failure: answer.failure ?? 'invalid', status: null },
      );
      return answer;
    },
  );
  const checked: string[] = [];
  const advisories: AdvisoryFact[] = [];
  for (const chunk of chunks) {
    if (!chunk.answered) continue;
    for (const pair of chunk.checked) checked.push(pairKey('npm', pair.name, pair.version));
    advisories.push(...chunk.advisories);
  }

  const latest = await mapPool(
    npmNamesToLookUp(manifest, catalog),
    SOFTWARE_STACK_CONCURRENCY,
    async (name): Promise<LatestFact> => {
      const installed = installedNpm(manifest, name)?.version ?? null;
      const found = count(sources.npmRegistry, await fetchNpmLatest(name, deps));
      const fact: LatestFact = {
        ecosystem: 'npm',
        name,
        version: found.ok ? found.value.version : null,
        latestDeprecated: found.ok && found.value.deprecated,
        installedVersion: installed,
        installedDeprecated: false,
        yanked: false,
        error: found.ok ? null : found.failure,
      };
      if (installed === null) return fact;
      if (found.ok && found.value.version === installed) {
        return { ...fact, installedDeprecated: found.value.deprecated };
      }
      const own = count(sources.npmRegistry, await fetchNpmVersion(name, installed, deps));
      return own.ok ? { ...fact, installedDeprecated: own.value.deprecated } : fact;
    },
  );
  return { latest, advisories, checked };
};

/** PyPI: the OCR sidecar's pins — the latest release, and the installed release's own record. */
const askPypi = async (
  manifest: SoftwareStackManifest,
  deps: SourceDeps,
  sources: Record<SoftwareCheckSource, SourceTally>,
): Promise<HostAnswer> => {
  const pins = manifest.python.packages.filter(
    (p): p is { name: string; version: string } => p.version !== null,
  );
  const answers = await mapPool(pins, SOFTWARE_STACK_CONCURRENCY, async (pin) => {
    const latest = count(sources.pypi, await fetchPypiLatest(pin.name, deps));
    const release = count(sources.pypi, await fetchPypiRelease(pin.name, pin.version, deps));
    const fact: LatestFact = {
      ecosystem: 'pypi',
      name: pin.name,
      version: latest.ok ? latest.value : null,
      latestDeprecated: false,
      installedVersion: pin.version,
      installedDeprecated: false,
      yanked: release.ok && release.value.yanked,
      error: latest.ok ? null : latest.failure,
    };
    return { pin, fact, release };
  });
  const checked: string[] = [];
  const advisories: AdvisoryFact[] = [];
  for (const { pin, release } of answers) {
    if (!release.ok) continue;
    checked.push(pairKey('pypi', pin.name, pin.version));
    advisories.push(...release.value.advisories);
  }
  return { latest: answers.map((a) => a.fact), advisories, checked };
};

/** endoflife.date: each product the catalog tracks. */
const askEndoflife = (
  catalog: readonly SoftwareComponentDef[],
  deps: SourceDeps,
  today: string,
  sources: Record<SoftwareCheckSource, SourceTally>,
): Promise<EolFact[]> => {
  const products = [
    ...new Set(catalog.flatMap((def) => (def.eol === undefined ? [] : [def.eol.product]))),
  ].sort();
  return mapPool(products, SOFTWARE_STACK_CONCURRENCY, async (product): Promise<EolFact> => {
    const answer = count(sources.endoflife, await fetchEolProduct(product, today, deps));
    return answer.ok
      ? { product, error: null, releases: answer.value }
      : { product, error: answer.failure, releases: null };
  });
};

const severityRank = (advisory: AdvisoryFact): number =>
  ADVISORY_SEVERITIES.indexOf(advisory.severity);

/**
 * At most `max` advisories, worst first. A pair one of whose advisories had to be dropped is no
 * longer "checked": its row reads «لم تُفحص كل الحزم», never a «لا ثغرات معروفة» it was not given.
 */
export const capAdvisories = (
  advisories: readonly AdvisoryFact[],
  checked: Set<string>,
  max: number = SOFTWARE_STACK_MAX_ADVISORIES,
): AdvisoryFact[] => {
  if (advisories.length <= max) return [...advisories];
  const ranked = [...advisories].sort((a, b) => severityRank(a) - severityRank(b));
  for (const dropped of ranked.slice(max)) {
    checked.delete(pairKey(dropped.ecosystem, dropped.package, dropped.version));
  }
  return ranked.slice(0, max);
};

/**
 * Asks every source, within the run's budget. Never throws. The three hosts are asked side by
 * side, each on its own lanes: a host that does not answer spends its own calls' time, and the
 * other two are still asked.
 */
export const gatherSoftwareStackFacts = async (
  manifest: SoftwareStackManifest,
  catalog: readonly SoftwareComponentDef[],
  deps: SourceDeps,
  today: string,
): Promise<Gathered> => {
  const sources: Record<SoftwareCheckSource, SourceTally> = {
    npmRegistry: emptyTally(),
    npmAdvisories: emptyTally(),
    pypi: emptyTally(),
    endoflife: emptyTally(),
  };
  const [npm, pypi, eol] = await Promise.all([
    askNpm(manifest, catalog, deps, sources),
    askPypi(manifest, deps, sources),
    askEndoflife(catalog, deps, today, sources),
  ]);
  const checked = new Set([...npm.checked, ...pypi.checked]);
  const advisories = capAdvisories([...npm.advisories, ...pypi.advisories], checked);
  return {
    sources,
    latest: [...npm.latest, ...pypi.latest],
    advisories,
    checked: [...checked].sort(),
    eol,
  };
};

/** True when not one source answered anything it was asked. */
export const everySourceFailed = (sources: Record<SoftwareCheckSource, SourceTally>): boolean =>
  Object.values(sources).every((tally) => tally.answered === 0) &&
  Object.values(sources).some((tally) => tally.asked > 0);

const requestedByOf = (requested: string | null): Types.ObjectId | null => {
  const userId = requested?.split('|')[1];
  return userId !== undefined && Types.ObjectId.isValid(userId) ? new Types.ObjectId(userId) : null;
};

/**
 * One check. Returns without asking anything when another run holds the lease, when the run was
 * started by a deploy or by «فحص الآن» and the scheduled task is paused, or when nobody asked and
 * the same manifest was checked minutes ago.
 */
export const runSoftwareStackCheck = async (
  deps: SoftwareStackCheckDeps = currentDeps(),
  trigger: SoftwareStackTrigger = 'scheduled',
): Promise<void> => {
  const cache = getCache();
  const own = `${new Date(deps.now()).toISOString()}|${randomUUID()}`;
  if (
    !(await cache.setIfAbsent(SOFTWARE_STACK_RUNNING_KEY, own, SOFTWARE_STACK_RUNNING_TTL_SECONDS))
  ) {
    logger.info('software stack check already running');
    return;
  }
  let allFailed = false;
  try {
    // Read again here, not only where the job was queued: a pause that came after the job was
    // queued (the deploy's job waits two minutes) still stops it. The `finally` clears «فحص الآن»,
    // so the page does not show a check in flight that will never run.
    if (trigger !== 'scheduled' && (await softwareStackCheckPaused())) {
      logger.info({ trigger }, 'software stack check skipped — the scheduled task is paused');
      return;
    }
    const requested = await cache.get(SOFTWARE_STACK_REQUESTED_KEY);
    const manifest = SOFTWARE_STACK_MANIFEST;
    if (requested === null) {
      const newest = await SoftwareStackCheckModel.findOne({}, { manifestHash: 1, finishedAt: 1 })
        .sort({ finishedAt: -1 })
        .lean<Pick<SoftwareStackCheckDoc, 'manifestHash' | 'finishedAt'>>()
        .exec();
      if (
        newest !== null &&
        newest.manifestHash === manifest.hash &&
        deps.now() - newest.finishedAt.getTime() < SOFTWARE_STACK_FRESH_MS
      ) {
        logger.info('software stack check skipped — this manifest was checked minutes ago');
        return;
      }
    }

    const startedAt = new Date(deps.now());
    const today = cairoYmd(startedAt);
    const sourceDeps: SourceDeps = {
      lookup: deps.lookup,
      now: deps.now,
      sleep: deps.sleep,
      deadlineAt: startedAt.getTime() + SOFTWARE_STACK_RUN_BUDGET_MS,
    };
    const [facts, worker] = await Promise.all([
      gatherSoftwareStackFacts(manifest, SOFTWARE_COMPONENTS, sourceDeps, today),
      workerProbes(),
    ]);
    const finishedAt = new Date(deps.now());
    await SoftwareStackCheckModel.create({
      startedAt,
      finishedAt,
      requestedBy: requestedByOf(requested),
      manifestHash: manifest.hash,
      worker,
      ...facts,
      expiresAt: new Date(finishedAt.getTime() + SOFTWARE_STACK_HISTORY_DAYS * DAY_MS),
    });

    // The page refreshes for whoever has it open. No audit row: nobody changed anything.
    publishAuditedChange({
      entityRef: softwareStackRef(),
      action: 'update',
      at: finishedAt.toISOString(),
    });

    logger.info(
      {
        ...Object.fromEntries(
          Object.entries(facts.sources).map(([source, t]) => [
            source,
            { answered: t.answered, failed: t.failed },
          ]),
        ),
        advisories: facts.advisories.length,
      },
      'software stack checked',
    );
    allFailed = everySourceFailed(facts.sources);
  } finally {
    await cache.delIfValue(SOFTWARE_STACK_RUNNING_KEY, own).catch(() => undefined);
    // Any finished run satisfies any «فحص الآن» asked before it finished.
    await cache.del(SOFTWARE_STACK_REQUESTED_KEY).catch(() => undefined);
  }
  if (allFailed) {
    // After the document is stored: the page shows which sources failed, and the scheduled task
    // records the run as failed. Not retried (`retry: false`) — tomorrow's run is the retry.
    throw new Error('software stack check: no source answered');
  }
};

/** The scheduled task's handler: the job's payload says what queued it. */
export const runSoftwareStackTask = (payload: unknown): Promise<void> =>
  runSoftwareStackCheck(currentDeps(), softwareStackTriggerOf(payload));

/**
 * After a deploy, in the worker: when the newest stored run checked another manifest (or there is
 * none), queue one check two minutes out — unless the scheduled task is paused. Fire-and-forget;
 * never throws, and queues nothing when the pause cannot be read. No job id — a fixed one would be
 * swallowed by the completed jobs the queue keeps; the lease and the fifteen-minute skip make
 * several replicas' requests one run.
 */
export const startSoftwareStackCheckAfterDeploy = (): void => {
  void (async () => {
    try {
      if (await softwareStackCheckPaused()) {
        logger.info('software stack check after deploy not queued — the scheduled task is paused');
        return;
      }
      const newest = await SoftwareStackCheckModel.findOne({}, { manifestHash: 1 })
        .sort({ finishedAt: -1 })
        .lean<Pick<SoftwareStackCheckDoc, 'manifestHash'>>()
        .exec();
      if (newest?.manifestHash === SOFTWARE_STACK_MANIFEST.hash) return;
      await enqueue(
        'scheduled',
        SOFTWARE_STACK_TASK_KEY,
        { trigger: 'deploy' },
        { delay: SOFTWARE_STACK_AFTER_DEPLOY_DELAY_MS, attempts: 1 },
      );
      logger.info('software stack check queued after deploy');
    } catch (error) {
      logger.warn({ err: error }, 'software stack check after deploy not queued');
    }
  })();
};
