// IT › Fingerprint machines › Leavers check — taking the admin role off a leaver, from the row itself.
//
// An admin cannot be deleted from a machine (`blockers: ['admin']`), so the role has to go first. That
// is the ordinary `remove_admin` command, carried out by the branch server a few seconds later. The
// check is never re-read under the person ticking rows (see FingerprintLeaversPage), so what came of
// the command is laid over the row instead, the way the removals queue is.
import { IT_FP_FINAL_STATUSES, type ItFpCommandDto, type ItFpLeaverRowDto } from '@ecms/contracts';

/** Where it stands for one row: on its way, refused by the machine, or done. Null = nothing asked. */
export type AdminStep = { at: 'open' } | { at: 'failed'; message: string | null } | { at: 'done' };

/** The newest change of admin role per person, by `<machineKey>|<personId>` (a leaver row's own key). */
export const latestAdminChanges = (
  commands: readonly ItFpCommandDto[],
): ReadonlyMap<string, ItFpCommandDto> => {
  const latest = new Map<string, ItFpCommandDto>();
  for (const c of commands) {
    if ((c.kind !== 'remove_admin' && c.kind !== 'make_admin') || c.userId === null) continue;
    const key = `${c.machineKey}|${c.userId}`;
    const had = latest.get(key);
    if (had === undefined || new Date(c.createdAt) > new Date(had.createdAt)) latest.set(key, c);
  }
  return latest;
};

export const adminStep = (
  row: ItFpLeaverRowDto,
  change: ItFpCommandDto | undefined,
  checkedAt: string,
): AdminStep | null => {
  if (!row.admin || change?.kind !== 'remove_admin') return null;
  if (!IT_FP_FINAL_STATUSES.includes(change.status)) return { at: 'open' };
  // Finished before the check was computed: the check has read the machine since, and knows better.
  if (change.finishedAt === null || new Date(change.finishedAt) <= new Date(checkedAt)) return null;
  return change.status === 'succeeded' ? { at: 'done' } : { at: 'failed', message: change.message };
};

/** The row with the role gone. Anything else that holds it still holds it; the server checks again anyway. */
export const withoutAdmin = (row: ItFpLeaverRowDto): ItFpLeaverRowDto => ({
  ...row,
  admin: false,
  blockers: row.blockers.filter((b) => b !== 'admin'),
});
