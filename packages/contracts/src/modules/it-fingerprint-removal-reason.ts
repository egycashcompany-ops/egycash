// IT › Fingerprint machines › Leavers check — why a removal stands where it does, as a code.
//
// A removal keeps its reason as the sentence it was given: the branch server's own words when a
// machine refused, ECMS's when a rule did. Those sentences are English, and rows written months ago
// hold them too. So the code is READ FROM THE SENTENCE rather than stored beside it: every row there
// is, old or new, has one, and the page says it in the reader's language with the sentence itself
// under «details».
//
// The same reading decides what the queue does next: a machine nobody could reach pauses its queue,
// while one that refused a person fails that person alone.

export const IT_FP_REMOVAL_REASONS = [
  // Waiting, or on its way.
  'grace',
  'graceOver',
  'waitingTurn',
  'waitingBranch',
  'waitingMachine',
  'waitingAgain',
  'notConfirmed',
  'queuedAgain',
  'approved',
  'backInQueue',
  'skipped',
  'overLimit',
  'reading',
  'deleting',
  // Failed.
  'notInTime',
  'machineUnreachable',
  'readFailed',
  'incomplete',
  'differentPerson',
  'notSaved',
  'deleteFailed',
  'machineGone',
  'recordMissing',
  // Stopped by a rule, or by a person.
  'rehired',
  'admin',
  'employedNow',
  'liveRecord',
  'recentScan',
  'machineOff',
  'neverSynced',
  'idMoved',
  'notDue',
  'notListed',
  'stopped',
  'byHandInstead',
  'adminPutBack',
  // Over, and what came after.
  'removed',
  'removedAnyway',
  'alreadyOff',
  'puttingBack',
  'putBack',
  'restoreFailed',
  'restoreNotConfirmed',
  'backupUnreadable',
  'backupDeleted',
  // Refused at the press: nothing was queued.
  'offlineNow',
  'notIdentified',
  'notQueued',
] as const;
export type ItFpRemovalReason = (typeof IT_FP_REMOVAL_REASONS)[number];

/** The branch server held the request and dropped it before the machine was asked anything. */
const NOT_IN_TIME = /did not pick this up|did not get to this in time/iu;
/** The line to the machine failed: that is about the machine, never about the person asked for. */
const NO_CONNECTION =
  /could ?n[o']t (reach|connect)|can(no|')t (reach|connect)|unreachable|no route to host|connection (refused|reset|timed out|aborted|lost)/iu;
/** The machine itself did not answer. A machine that answers and refuses is not one of these. */
const UNREACHABLE = new RegExp(
  `${NO_CONNECTION.source}|timed ?out|did not answer|not responding`,
  'iu',
);

/** Asked to delete somebody the machine does not hold: they are off it, whoever took them off. */
const NOBODY_THERE =
  /nobody with (that|this)|no such (person|user)|\b(person|user|id)\b(\s+#?\d+)?\s+((was |is )?not found|does not exist|(is )?not on the machine)/iu;

export const itFpNobodyThere = (text: string | null | undefined): boolean =>
  NOBODY_THERE.test(text ?? '');
export const itFpNotInTime = (text: string | null | undefined): boolean =>
  NOT_IN_TIME.test(text ?? '');
export const itFpNoConnection = (text: string | null | undefined): boolean =>
  NO_CONNECTION.test(text ?? '');
export const itFpUnreachable = (text: string | null | undefined): boolean =>
  !itFpNotInTime(text) && UNREACHABLE.test(text ?? '');

/** In this order: the first that matches is the reason. */
const SENTENCES: readonly (readonly [ItFpRemovalReason, RegExp])[] = [
  ['waitingAgain', /^The branch server did not get to this in time\. It is still waiting/u],
  ['waitingMachine', /^The machine did not answer\. It is still waiting/u],
  ['notConfirmed', /^The branch server did not confirm this/u],
  ['restoreNotConfirmed', /^The branch server did not confirm the restore/u],
  ['puttingBack', /^Putting this person back on the machine from/u],
  ['restoreFailed', /^Putting this person back on the machine failed/u],
  ['putBack', /^Put back on the machine/u],
  ['removedAnyway', /^This was stopped, but/u],
  ['removed', /^Removed from the machine/u],
  ['alreadyOff', /^Already off the machine/u],
  ['backupUnreadable', /^The saved fingerprints could not be opened/u],
  ['backupDeleted', /^The saved fingerprints were deleted by hand/u],
  ['grace', /^Waiting for the grace period/u],
  ['graceOver', /^The grace period has passed/u],
  ['overLimit', /^Waiting for approval: this run wanted/u],
  ['waitingTurn', /^Waiting for its turn/u],
  ['waitingBranch', /^Waiting for the branch server/u],
  ['queuedAgain', /^Queued again by hand/u],
  ['approved', /^Approved by hand/u],
  ['skipped', /^Skipped by hand/u],
  ['backInQueue', /^Back in the queue/u],
  ['stopped', /^Stopped by hand/u],
  ['byHandInstead', /^Asked for by hand instead/u],
  ['adminPutBack', /^An admin put this person back/u],
  ['rehired', /^Cancelled: .* was rehired/u],
  [
    'notListed',
    /^(Cancelled: this person is no longer on the leavers check|This person is not on the check any more)/u,
  ],
  ['notDue', /^No longer due for automatic removal/u],
  ['idMoved', /^ID .* now belongs to /u],
  ['recordMissing', /^The employee record this removal was matched to/u],
  ['admin', /is an admin on .*Remove the admin role first/u],
  ['employedNow', /works here now.*the exit was undone or corrected/u],
  ['liveRecord', /^The same national ID holds a record that has not ended/u],
  ['recentScan', /^This person scanned on /u],
  ['machineOff', /is turned off on its branch server/u],
  ['neverSynced', /has never been synced/u],
  ['machineGone', /^The machine is no longer reported/u],
  ['incomplete', /^The machine sent the person back incomplete/u],
  ['differentPerson', /^The machine sent a different person/u],
  ['notSaved', /^The fingerprints could not be saved/u],
  ['notInTime', NOT_IN_TIME],
  ['machineUnreachable', UNREACHABLE],
  ['readFailed', /^Reading the fingerprints off the machine failed/u],
  ['reading', /^Reading the fingerprints off the machine/u],
  ['deleting', /Deleting the person from the machine/u],
  ['deleteFailed', /^The branch server could not delete this person/u],
  ['offlineNow', /^The branch server is offline\. Turn on «wait for the branch»/u],
  ['notIdentified', /^Nobody has said who this person is/u],
  ['notQueued', /^This removal could not be queued/u],
];

/** The reason a removal's sentence gives, or null when it is one nobody has named yet. */
export const itFpRemovalReason = (message: string | null | undefined): ItFpRemovalReason | null => {
  if (message == null || message === '') return null;
  return SENTENCES.find(([, says]) => says.test(message))?.[0] ?? null;
};
