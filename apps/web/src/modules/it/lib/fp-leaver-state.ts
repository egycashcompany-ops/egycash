// IT › Fingerprint machines › Leavers check — where a person on the list stands now.
//
// A row is on the list because the machine's own list held that person when the check was read. A
// removal is HISTORY beside that: one that is over says what was done, not where they are. So one
// thing alone locks a row, a removal waiting or in progress. Somebody put back, or on the machine
// again after an old removal, is ticked and removed like anybody else.
//
// The check is never re-read under the person ticking rows (see FingerprintLeaversPage). What has
// changed since is laid over it here, from what the page keeps asking the server.
import {
  IT_FP_REMOVAL_ACTIVE_STATUSES,
  itFpLastDidAt,
  itFpPutBackByAdmin,
  itFpPutBackFrom,
  itFpTookNobodyOff,
  type ItFpLeaverRowDto,
  type ItFpRemovalDto,
  type ItFpRemovalReason,
} from '@ecms/contracts';

const keyOf = (r: ItFpRemovalDto): string => `${r.machineKey}|${r.userId}`;
const newer = (a: ItFpRemovalDto, b: ItFpRemovalDto | undefined): boolean =>
  b === undefined || new Date(a.createdAt) > new Date(b.createdAt);

/** Waiting for a machine, or being done on it. */
export const onItsWay = (r: ItFpRemovalDto | null): boolean =>
  r !== null && IT_FP_REMOVAL_ACTIVE_STATUSES.includes(r.status);

/** Every removal the page knows of, by id. The later source knows better: pass the freshest last. */
export const removalsById = (
  ...sources: readonly (readonly ItFpRemovalDto[])[]
): ReadonlyMap<string, ItFpRemovalDto> =>
  new Map(sources.flatMap((list) => list.map((r) => [r.id, r] as const)));

/** Is this the person looked for? The same three fields the server searches. */
export const isAbout = (r: ItFpRemovalDto, search: string): boolean => {
  const q = search.trim().toLowerCase();
  return q === '' || [r.userId, r.personName ?? '', r.employeeCode ?? ''].some((v) => v.toLowerCase().includes(q));
};

/** The one that counts for each person on each machine: on its way before any other, then the newest. */
export const currentRemovals = (
  removals: Iterable<ItFpRemovalDto>,
): ReadonlyMap<string, ItFpRemovalDto> => {
  const current = new Map<string, ItFpRemovalDto>();
  const tookOff = new Map<string, ItFpRemovalDto>();
  for (const r of removals) {
    if (r.status === 'done' && !itFpTookNobodyOff(r) && newer(r, tookOff.get(keyOf(r)))) tookOff.set(keyOf(r), r);
    const had = current.get(keyOf(r));
    const open = onItsWay(r);
    const hadOpen = onItsWay(had ?? null);
    if (open === hadOpen ? newer(r, had) : open) current.set(keyOf(r), r);
  }
  // One that found them off the machine already gives way to the one that took them off, when that
  // one ended after it was asked for. An earlier one did not: they were on the machine again since.
  for (const [key, r] of current) {
    const by = tookOff.get(key);
    if (itFpTookNobodyOff(r) && by !== undefined && itFpLastDidAt(by) >= r.createdAt) current.set(key, by);
  }
  return current;
};

/** The removals a person can be put back from: the last one of each that kept their fingerprints. */
export const restorable = (removals: Iterable<ItFpRemovalDto>): ReadonlySet<string> => {
  const last = new Map<string, ItFpRemovalDto>();
  for (const r of removals) {
    if (r.status === 'done' && r.backupAt !== null && newer(r, last.get(keyOf(r)))) last.set(keyOf(r), r);
  }
  return new Set([...last.values()].map((r) => r.id));
};

/** The rows as the check read them, with what has happened to each person since. */
export const rowsNow = (
  rows: readonly ItFpLeaverRowDto[],
  removals: ReadonlyMap<string, ItFpRemovalDto>,
  checkedAt: string,
): ItFpLeaverRowDto[] => {
  const current = currentRemovals(removals.values());
  const wentThrough = new Map<string, ItFpRemovalDto[]>();
  for (const r of removals.values()) {
    if (r.status === 'done') wentThrough.set(keyOf(r), [...(wentThrough.get(keyOf(r)) ?? []), r]);
  }
  return rows.map((row) => {
    const removal = current.get(row.rowKey) ?? row.removal;
    const did = wentThrough.get(row.rowKey) ?? [];
    // The check knew them all, the page may not: only the one the check named, or something done
    // since, changes what it said.
    const says =
      did.length > 0 &&
      (row.autoHold === null || did.some((r) => r.id === row.autoHold?.removalId || itFpLastDidAt(r) > checkedAt));
    const from = itFpPutBackFrom(did);
    const autoHold = !says
      ? row.autoHold
      : from !== null && itFpPutBackByAdmin(from)
        ? {
            removalId: from.id,
            at: from.restoredAt ?? from.earlierRestores.at(-1)?.at ?? null,
            by: from.restoredBy?.name ?? null,
          }
        : null;
    return { ...row, removal, autoHold };
  });
};

/** Put back, whatever became of asking for it once more. */
export const putBack = (r: ItFpRemovalDto): boolean =>
  r.status === 'done' && !r.restoring && (r.restoredAt !== null || r.earlierRestores.length > 0);

/** Removed since the check was read, and not put back: the machine does not hold them any more. */
export const removedSince = (row: ItFpLeaverRowDto, checkedAt: string): boolean =>
  row.removal?.status === 'done' &&
  !putBack(row.removal) &&
  row.removal.finishedAt !== null &&
  new Date(row.removal.finishedAt) > new Date(checkedAt);

/** Whether the automatic mode could ever take this person: it never takes one nobody has identified. */
export const automaticCould = (row: ItFpLeaverRowDto): boolean => row.group !== 'unknown' && !row.tags.includes('testEntry');

/** Whether this row may be ticked: nothing holds it, and it is not on its way already. */
export const selectable = (row: ItFpLeaverRowDto, checkedAt: string): boolean =>
  row.blockers.length === 0 && !onItsWay(row.removal) && !removedSince(row, checkedAt);

/** What «Retry all failed» sends: the failed removals of these rows. */
export const failedOf = (rows: readonly ItFpLeaverRowDto[]): string[] =>
  rows.flatMap((r) => (r.removal?.status === 'failed' ? [r.removal.id] : []));

/** Reasons whose own sentence says more than the page's: a name, a date, the machine's words. */
const SAYS_MORE: ReadonlySet<ItFpRemovalReason> = new Set([
  'waitingAgain',
  'waitingMachine',
  'overLimit',
  'notInTime',
  'machineUnreachable',
  'readFailed',
  'incomplete',
  'differentPerson',
  'notSaved',
  'deleteFailed',
  'recordMissing',
  'rehired',
  'admin',
  'employedNow',
  'liveRecord',
  'recentScan',
  'machineOff',
  'idMoved',
  'restoreFailed',
  'backupUnreadable',
]);

/** The original text, for «details»: the branch server's own words, or ECMS's with its particulars. */
export const originalText = (r: ItFpRemovalDto): string | null =>
  r.detail ?? (r.reason !== null && SAYS_MORE.has(r.reason) ? r.message : null);

/** Why, in the reader's language. A sentence nobody has named yet is shown as it came. */
export const reasonText = (
  r: ItFpRemovalDto,
  t: (key: string) => string,
): string | null => (r.reason === null ? r.message : t(`it.fp.lv.why.${r.reason}`));
