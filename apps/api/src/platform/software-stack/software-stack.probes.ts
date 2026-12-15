// What the running servers say about themselves, for «البرمجيات والإصدارات» (/system/stack).
//
// Two sets, because two processes know different things:
//   · the API's, asked on a page read (cached here for a minute, two seconds' budget each): Node.js,
//     npm (from the variable npm itself sets for the script it starts), MongoDB's `buildInfo` and
//     Redis's `INFO server` — and which optional features this deployment switched on;
//   · the worker's, asked during its check and stored with it: Node.js, and the Chromium the PDFs
//     are rendered with and the ClamAV daemon uploads are scanned by — both configured on the
//     worker, and both too costly to ask on every page view.
// None of them throws: a probe that cannot answer is a version "not reported", never an error page.
import { clamdVersion } from '../../infrastructure/antivirus/clamd';
import { env } from '../../infrastructure/config/env';
import { mongoServerVersion } from '../../infrastructure/database/mongo';
import { chromiumVersion, pdfDriverEnabled } from '../../infrastructure/pdf/chromium-pdf';
import { getCache } from '../../infrastructure/redis/cache';
import { type ApiProbes, type WorkerProbeFacts } from './software-stack.logic';

/** A probe that has not answered in this long is read as "not reported". */
export const PROBE_BUDGET_MS = 2_000;

/** How long the API keeps its probes' answers. */
export const PROBE_CACHE_MS = 60_000;

/** `npm/10.9.2 node/v22.12.0 linux x64 workspaces/true` → "10.9.2". */
export const npmVersionOf = (userAgent: string): string | null =>
  /npm\/(\S+)/.exec(userAgent)?.[1] ?? null;

/** The value, or null once `ms` has passed — never a throw. */
export const withinBudget = async <T>(
  work: () => Promise<T | null>,
  ms: number,
): Promise<T | null> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      Promise.resolve()
        .then(work)
        .catch(() => null),
      new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), ms);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
};

const isSet = (value: string | undefined): boolean => value !== undefined && value.trim() !== '';

const readApiProbes = async (): Promise<ApiProbes> => {
  const [mongo, redis] = await Promise.all([
    withinBudget(() => mongoServerVersion(PROBE_BUDGET_MS), PROBE_BUDGET_MS),
    withinBudget(() => getCache().serverVersion(), PROBE_BUDGET_MS),
  ]);
  return {
    node: process.versions.node,
    npm: npmVersionOf(env.npm_config_user_agent),
    mongo,
    redis,
    configured: {
      ocr: isSet(env.NATIONAL_ID_OCR_URL),
      clamav: env.CLAMAV_HOST !== '',
      n8n: isSet(env.N8N_BASE_URL),
    },
  };
};

let cached: { at: number; value: Promise<ApiProbes> } | null = null;

/** The API's probes, asked at most once a minute per process. */
export const apiProbes = (now: number = Date.now()): Promise<ApiProbes> => {
  if (cached === null || now - cached.at >= PROBE_CACHE_MS) {
    cached = { at: now, value: readApiProbes() };
  }
  return cached.value;
};

/** Test-only: forget the cached answers. */
export const resetSoftwareStackProbesForTests = (): void => {
  cached = null;
};

/** The worker's probes, asked once per check. Chromium launches only when CHROMIUM_PATH is set. */
export const workerProbes = async (): Promise<WorkerProbeFacts> => {
  const clamavConfigured = env.CLAMAV_HOST !== '';
  const [chromium, clamav] = await Promise.all([
    chromiumVersion(),
    clamdVersion(clamavConfigured ? { host: env.CLAMAV_HOST, port: env.CLAMAV_PORT } : null),
  ]);
  return {
    node: process.versions.node,
    chromium,
    chromiumConfigured: pdfDriverEnabled(),
    clamav,
    clamavConfigured,
  };
};
