// Permission keys the platform has RETIRED: declared once, authorized on by nothing, and gone from
// the registry for good.
//
// WHY A LIST, AND NOT "ABSENT FROM THE REGISTRY". Absence is not retirement. A module the boot skips
// declares nothing, so its keys are missing from the catalog while they are still perfectly real:
// with `AUTOMATION_ENABLED=false` the automation module is never registered at all
// (`modules/index.ts`), and every key it declares comes back the moment the flag is turned on.
// Reading absence as "confers nothing" would let an administrator who does not hold
// `automation.manage` put it into a role and hand that role out, and the holder would exercise it
// the day the flag flips — an escalation deferred, not prevented. That is why the guards below take
// a NAMED list and not a registry lookup.
//
// A key named here is different in kind: it is not coming back. No route authorizes on it, no
// `scopeSelector` reads it, so holding it confers no access now and cannot come to confer any
// later. That is the whole licence for ignoring it where the platform asks «does this person hold
// what they are handing out» — the question is not "is this key live", it is "could handing this
// over give somebody something", and for a retired key the answer is no.
//
// ─────────────────────────────────────────────────────────────────────────────────────────────────
//
// `applicant.returnToStage` — retired 2026-11, replaced by `applicantReturn.execute`.
//
// «إرجاع إلى مرحلة سابقة» was an ordinary applicant authority sitting among the others, offered as
// a button beside «تعديل» — which is how it came to be pressed. It supersedes every record made
// after the target stage, re-opens that stage and withdraws a live offer on the way, so it was
// moved onto a resource and a key of its own, break-glass, deliberately NOT a rename: retiring the
// old name means the capability starts from nobody rather than from whoever happened to hold it
// (the reasoning is written out in full at `modules/hr/hr.module.ts`, `applicantReturnPermissions`).
//
// WHAT THE RETIREMENT THEN BROKE. `syncPermissionRegistry` holds `super-admin` equal to the catalog
// on every boot, so the retired key was taken off it at once — correctly. An ordinary role document
// is never reconciled, so «الموارد البشرية Test», which held the key when it was retired, keeps it.
// `assignRole` checks EVERY key in the role against the granter's own, so from that boot onwards
// the role could not be granted to anybody, by anybody: not by HR, and not by the Super Admin,
// because the key had been taken off the only role defined as holding everything. `updateRole` had
// already been given the same tolerance for the same reason (only what an edit ADDS is checked);
// the grant path had not.
//
// There WAS a way out, and it is worth knowing why it did not help. The role matrix shows a key the
// registry does not know under Unknown, ticked and removable, so an administrator who understood
// what they were looking at could open the role, untick it and save. Nothing said so: the refusal
// was an English sentence ending in a bare key, on a dialog about granting a role, and the key
// named a capability that had been renamed months earlier. A workaround nobody can find from the
// message they were given is not a way out.
//
// Two things follow from that, and both are here rather than in one place: the guard skips a retired
// key (`rbac.service.ts`, `assertKeysHeld`), and the boot sync strips it out of the role documents
// that still carry it, so the data stops being wrong instead of only being tolerated.
//
// ─────────────────────────────────────────────────────────────────────────────────────────────────
//
// `performanceReview.assess` — retired 2026-12, replaced by nothing.
//
// It let a review's evaluator submit it, and the service refused anybody but the evaluator besides. A
// round now names evaluators by the org chart, so being named is the permission and the key guarded
// nothing (`modules/hr/performance/performance.routes.ts`).

/** Retired key → the key that replaced it, or `null` where the capability simply went away. */
export const RETIRED_PERMISSION_KEYS: ReadonlyMap<string, string | null> = new Map([
  ['applicant.returnToStage', 'applicantReturn.execute'],
  ['performanceReview.assess', null],
]);

/**
 * Is this key retired — not merely unregistered? The distinction is the point of this module: see
 * the header. A caller asking "may this be ignored" wants THIS, never `!isRegisteredPermission`.
 */
export const isRetiredPermissionKey = (key: string): boolean => RETIRED_PERMISSION_KEYS.has(key);

/** The retired keys among `keys`, in the order given. Empty for the overwhelmingly common case. */
export const retiredKeysIn = (keys: readonly string[]): string[] =>
  keys.filter((key) => isRetiredPermissionKey(key));
