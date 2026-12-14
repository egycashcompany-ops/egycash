// What the offline copy may hold, and which screens open from it (offline-mode design §3.1, §3.6,
// ADR-043 decision 3): the read and route registry.
//
// THE ALLOW-LIST IS THE ONLY DOOR INTO THE COPY. `persist.ts` writes a query only when exactly one
// registered read claims its key (`isAllowed`), and hydrates a record only under the read that
// wrote it, at the shape version this build declares for that read. A query no read claims is
// never written, whatever screen fetched it.
//
// Each read is an EXACT key predicate, never a prefix: HR's own-data variants share their prefixes
// with HR's views of other people (`['hr','attendanceEmployeePeriod','list',{…}]` serves both), so
// a prefix would put other employees' days on a phone. Every key on the list is the caller's own
// data by construction (§3.6's table), plus the leave-type catalog that labels the balances.
//
// The platform knows no module. Its own entries are the two below: the `me` record (the Redux
// session, not a query, written by `persist.ts` under `ME_SHAPE_VERSION`) and the applications
// the sidebar lists, with the route `/`. Every other entry is registered by a module from
// `modules/<module>/offline.ts`, called once from `App.tsx` at start-up; in v1 only HR registers.
// Each route carries its own lazy loader, the same `import()` App.tsx lazy-loads, so Vite emits one
// chunk for both and nothing here imports App.tsx.
//
// A SHAPE VERSION is raised with any change to the contract type of the data an entry holds
// (§3.6). A record carries the version it was written at; a build that declares another one never
// shows it (`notSaved` until an online open writes it again). `allow-list.spec.ts` pins every
// version beside a complete fixture of its type and that fixture's hash, so a contract change
// without a raised version fails CI.
//
// TIME. Some keys are allowed for a while only: HR's attendance months are the current and the
// previous Cairo month, and `thisMonth` ends today, so its key changes every day. A predicate is
// therefore asked about a moment (`now`, ms since the epoch): the persister asks about the time it
// writes, the prefetch about the moment it starts (its reads fetch the keys of that moment) and its
// sweep about the time it runs, and hydration about the time the record was written, so
// yesterday's `thisMonth` still opens offline today, under its own key (§3.6).
//
// Nothing here runs at import beyond building the platform's two entries. The sidebar's query is
// imported as it is (it is in the start-up chunk already, with the welcome page); the shell is
// loaded only by its route's `load()`.
import { type MeDto } from '@ecms/contracts';
import {
  hashKey,
  type DefaultError,
  type FetchQueryOptions,
  type QueryClient,
  type QueryKey,
} from '@tanstack/react-query';
import { myApplicationsQuery } from '../navigation/me-applications-queries';

/** One read the copy holds (§3.1). */
export interface OfflineRead {
  /** Stable for the life of the records it writes; pinned by `allow-list.spec.ts`. */
  id: string;
  /** Raised with any change to the entry's contract type (§3.6). A whole number from 1. */
  shapeVersion: number;
  /** An exact predicate, never a prefix, asked about the moment `now` (ms since the epoch). */
  matches: (queryKey: QueryKey, me: MeDto, now: number) => boolean;
  /**
   * Fetch what the entry holds at `now`, the prefetch's moment, not at a clock read later: the
   * same GETs its screens make (`fetchForCopy`), for the keys `matches` claims at that moment.
   * Rejects when a fetch fails, so the prefetch knows its sweep may not run (`prefetch.ts`).
   */
  prefetch: (client: QueryClient, me: MeDto, now: number) => Promise<void>;
}

/** One route that opens from the copy (§3.6). */
export interface OfflineRoute {
  /** e.g. `/attendance`. */
  path: string;
  /** The route's lazy import, given by whoever registers it: the chunk App.tsx loads for it. */
  load: () => Promise<unknown>;
}

/**
 * The platform's version for the `me` record (the session's `MeDto`, §3.6). 2: `MeDto.digits`
 * («الأرقام», 8 December 2026).
 */
export const ME_SHAPE_VERSION = 2;

/** The record id `me` is the platform's own; no read takes it. */
const ME_ID = 'me';

/** Two keys are the same query: TanStack's own hash, which orders an object's fields. */
export const sameKey = (a: QueryKey, b: QueryKey): boolean => hashKey(a) === hashKey(b);

/** A predicate that holds for these keys and for nothing else: no prefix, no extra field. */
export const exactly =
  (...keys: QueryKey[]): OfflineRead['matches'] =>
  (queryKey) =>
    keys.some((key) => sameKey(queryKey, key));

/**
 * Fetch one query for the copy: always a request, even when the cache holds fresh data, so its
 * success reaches the persister and the record is written again (a copy made after the screen
 * was read still gets it). Rejects when the fetch fails.
 */
export const fetchForCopy = async <TData, TKey extends QueryKey>(
  client: QueryClient,
  options: FetchQueryOptions<TData, DefaultError, TData, TKey>,
): Promise<void> => {
  await client.fetchQuery({ ...options, staleTime: 0 });
};

// ── The platform's own entries ──────────────────────────────────────────────────────────────────

/** Entry 2 (§3.6): the sidebar's applications, own by construction (`GET /platform/me/applications`). */
const MY_APPLICATIONS: OfflineRead = {
  id: 'platform.myApplications',
  shapeVersion: 1,
  matches: exactly(['me', 'applications']),
  prefetch: (client) => fetchForCopy(client, myApplicationsQuery()),
};

const PLATFORM_READS: readonly OfflineRead[] = [MY_APPLICATIONS];

/** `/`, the platform's: the shell around the landing page, lazy as App.tsx loads it. */
const PLATFORM_ROUTES: readonly OfflineRoute[] = [
  { path: '/', load: () => import('../layout/AppShell') },
];

// ── The registry ────────────────────────────────────────────────────────────────────────────────

const moduleReads = new Map<string, OfflineRead>();
const moduleRoutes = new Map<string, OfflineRoute>();

const READ_ID = /^[a-z][A-Za-z0-9]*\.[a-z][A-Za-z0-9]*$/;

const checkRead = (read: OfflineRead): void => {
  if (!READ_ID.test(read.id) || read.id === ME_ID) {
    throw new TypeError(`Not an offline read id: ${read.id}`);
  }
  if (PLATFORM_READS.some((own) => own.id === read.id)) {
    throw new TypeError(`The read ${read.id} is the platform's`);
  }
  if (!Number.isSafeInteger(read.shapeVersion) || read.shapeVersion < 1) {
    throw new TypeError(`The read ${read.id} declares no shape version`);
  }
};

const checkRoute = (route: OfflineRoute): void => {
  if (!route.path.startsWith('/') || route.path.includes('*') || route.path.includes(':')) {
    throw new TypeError(`Not an offline route: ${route.path}`);
  }
  if (PLATFORM_ROUTES.some((own) => own.path === route.path)) {
    throw new TypeError(`The route ${route.path} is the platform's`);
  }
};

/** A module's reads. A read registered again under its id replaces the earlier one. */
export const registerOfflineReads = (reads: readonly OfflineRead[]): void => {
  reads.forEach(checkRead);
  for (const read of reads) moduleReads.set(read.id, read);
};

/** A module's routes. A route registered again under its path replaces the earlier one. */
export const registerOfflineRoutes = (routes: readonly OfflineRoute[]): void => {
  routes.forEach(checkRoute);
  for (const route of routes) moduleRoutes.set(route.path, route);
};

/** Every registered read: the platform's, then the modules', in registration order. */
export const offlineReads = (): readonly OfflineRead[] => [
  ...PLATFORM_READS,
  ...moduleReads.values(),
];

/** Every route that opens from the copy: the platform's `/`, then the modules'. */
export const offlineRoutes = (): readonly OfflineRoute[] => [
  ...PLATFORM_ROUTES,
  ...moduleRoutes.values(),
];

/** The registered read under `id`, if this build has one. */
export const offlineReadById = (id: string): OfflineRead | null =>
  offlineReads().find((read) => read.id === id) ?? null;

/**
 * The one read that claims `queryKey` for `me` at `now`, or null. A key two reads claim is
 * claimed by none: an ambiguous key is never written (`allow-list.spec.ts` keeps every listed key
 * claimed by exactly one).
 */
export const offlineReadFor = (
  queryKey: QueryKey,
  me: MeDto,
  now: number = Date.now(),
): OfflineRead | null => {
  const claimed = offlineReads().filter((read) => read.matches(queryKey, me, now));
  return claimed.length === 1 ? (claimed[0] ?? null) : null;
};

/** Whether the copy may hold `queryKey` for `me` at `now`. */
export const isAllowed = (queryKey: QueryKey, me: MeDto, now: number = Date.now()): boolean =>
  offlineReadFor(queryKey, me, now) !== null;

/** Test seam: forget the modules' registrations. The platform's own entries stay. */
export const resetOfflineRegistry = (): void => {
  moduleReads.clear();
  moduleRoutes.clear();
};
