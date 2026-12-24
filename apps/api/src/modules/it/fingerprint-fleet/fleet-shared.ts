// The handful of helpers IT › Fingerprint machines shares between its two services.
//
// Extracted when the leavers check arrived, for one reason: that service needs the same branch
// names, the same scope filter and the same «is this server online?» as the dashboard, while the
// DASHBOARD needs to call into the leavers service on every branch-server report (to drain the
// removal queue and to read the outcome of a removal's commands). Importing each other would be a
// cycle. These functions depend on neither service, so both import them and the arrows point one
// way: fleet-shared ← leavers.service ← fleet.service.
//
// Nothing here makes a decision; the decisions live in `leaver-match.ts` (pure) and in the two
// services. This file is plumbing on purpose.
import { Types, type QueryFilter } from 'mongoose';
import {
  IT_FP_FINAL_STATUSES,
  IT_FP_SERVER_ONLINE_SECONDS,
  type ItFpBranchRefDto,
  type ItFpCommandStatus,
} from '@ecms/contracts';
import { branchRepository } from '../../../platform/organization/branches';
import { type AuthContext, type ScopeSelector } from '../../../shared/types';
import { ItFpCommandModel, type ItFpCommandDoc, type ItFpServerDoc } from './fleet.model';

/** A branch server is online while its last report is this recent. */
export const ONLINE_MS = IT_FP_SERVER_ONLINE_SECONDS * 1000;

/** A command that has not reached an outcome yet. */
export const OPEN_STATUSES: ItFpCommandStatus[] = ['waiting', 'sent', 'queued', 'running'];

export const isFinal = (s: string): boolean => (IT_FP_FINAL_STATUSES as readonly string[]).includes(s);

/** A command ended this long ago has told what it was made for, or never will. */
const UNHEARD_MS = 5 * 60_000;

/**
 * Of the commands something is still waiting on, the ones that ended some minutes ago.
 *
 * Whoever ends a command tells its move, its removal or its restore right after, so an ended
 * command somebody still waits on was never heard: the process stopped between the two writes, or
 * the command was ended before 2026-12-24, when taking a machine off the dashboard and an expired
 * restore told nobody. However it ended, no outcome will come, and the sweep lets the waiting go.
 */
export const endedUnheard = (
  waitedOn: readonly (Types.ObjectId | null)[],
  now: Date,
): Promise<Pick<ItFpCommandDoc, '_id' | 'kind' | 'removalId'>[]> =>
  ItFpCommandModel.find({
    _id: { $in: waitedOn.filter((id) => id !== null) },
    status: { $nin: OPEN_STATUSES },
    finishedAt: { $lt: new Date(now.getTime() - UNHEARD_MS) },
  })
    .select({ kind: 1, removalId: 1 })
    .lean<Pick<ItFpCommandDoc, '_id' | 'kind' | 'removalId'>[]>()
    .exec();

export const oid = (id: string | null): Types.ObjectId | null =>
  id !== null && Types.ObjectId.isValid(id) ? new Types.ObjectId(id) : null;

/** The name the activity lists and the branch's own log show for the person who asked. */
export const actorName = (ctx: AuthContext): string | null => {
  const n = ctx.identity?.displayName;
  return (n?.en?.trim() || n?.ar?.trim() || null)?.slice(0, 80) ?? null;
};

export const commandRef = (id: string) => ({ moduleId: 'it', entityType: 'fingerprintCommand', entityId: id });

// ── Scope ───────────────────────────────────────────────────────────────────────────────────

/**
 * null = every branch (organization-wide); else the branches the reader's grant reaches: its whole
 * branches AND the branches its department copies sit in (a machine belongs to a branch, not to a
 * department), as `selectorBranches` reads a grant; the home branch when the grant names neither.
 */
export const visibleBranches = (scope: ScopeSelector): string[] | null => {
  if (scope.scope === 'organization') return null;
  if (scope.scope === 'own') return [];
  const list = [...(scope.branchIds ?? []), ...(scope.departmentBranchIds ?? [])];
  return [...new Set(list.length > 0 ? list : scope.branchId !== null ? [scope.branchId] : [])];
};

export const branchFilter = <T>(field: string, visible: string[] | null): QueryFilter<T> =>
  (visible === null
    ? {}
    : { [field]: { $in: visible.filter(Types.ObjectId.isValid).map((b) => new Types.ObjectId(b)) } }) as QueryFilter<T>;

/** The branch most often given (ties: the first one seen); null when none is. */
export const mostCommonBranch = (branchIds: (string | null)[]): string | null => {
  const count = new Map<string, number>();
  for (const b of branchIds) if (b !== null) count.set(b, (count.get(b) ?? 0) + 1);
  let best: string | null = null;
  for (const [b, n] of count) if (best === null || n > (count.get(best) ?? 0)) best = b;
  return best;
};

export const canSee = (branchId: Types.ObjectId | null, visible: string[] | null): boolean =>
  visible === null || (branchId !== null && visible.includes(String(branchId)));

let branchCache: { at: number; names: Map<string, { ar: string; en: string }> } | null = null;

export const branchNames = async (): Promise<Map<string, { ar: string; en: string }>> => {
  if (branchCache !== null && Date.now() - branchCache.at < 60_000) return branchCache.names;
  const names = new Map<string, { ar: string; en: string }>();
  for (const b of await branchRepository.listAll()) {
    const name = (b as unknown as { name?: { ar?: string; en?: string } }).name;
    names.set(String(b._id), { ar: name?.ar ?? '', en: name?.en ?? name?.ar ?? '' });
  }
  branchCache = { at: Date.now(), names };
  return names;
};

export const branchRef = (
  names: Map<string, { ar: string; en: string }>,
  id: Types.ObjectId | null,
): ItFpBranchRefDto => ({
  id: id === null ? null : String(id),
  name: id === null ? null : (names.get(String(id)) ?? null),
});

export const isOnline = (
  s: Pick<ItFpServerDoc, 'lastReportAt'> | undefined | null,
  now = Date.now(),
): boolean => s != null && now - s.lastReportAt.getTime() < ONLINE_MS;
