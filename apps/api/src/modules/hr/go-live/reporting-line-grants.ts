// «تحديد تبعية المسميات الوظيفية» handed, once, to everyone who names the status officers (P-ORG-4,
// design E-9): a line on the org chart decides who approves other people's leave and settles their
// absences, which is what «مسؤولو المواقف» decides today, so the new key goes to the same people.
//
// Not to whoever holds `jobTitle.edit`: that key was given to arrange a chart, and with this one its
// holder would choose other people's approvers.
//
// ROLES ONLY, AND NOT THE «الموارد البشرية فقط» DERIVATIVES, unlike `status-officer-grants.ts`:
//   · the key works at organization scope only, and a delegated grant is a branch's;
//   · it is a PLATFORM key — the chart is the platform's — and an account confined to HR holds HR's
//     keys and nothing else (`hrPermissionKeysOf`). A confined account that sits on an ordinary role
//     of HR keys alone has the new one until the next start of the api, which moves it to a derivative
//     without it, as it does for any role that gains a key from outside HR (`hr-only-access.ts`).
// `super-admin` and `platform-admin` are not written here: the registry sync gives both every
// platform key.
//
// ONCE, in ONE TRANSACTION, and from THE API ONLY, for the reasons `status-officer-grants.ts` gives:
// a key an administrator removes after the run stays removed.
import { isTest } from '../../../infrastructure/config/env';
import { logger } from '../../../infrastructure/logging/logger';
import { unitOfWork } from '../../../platform/kernel/unit-of-work';
import { keysAdded, rbacService, type GrantAlongsidePair } from '../../../platform/rbac';
import {
  ensureHrGoLiveRunIndexes,
  isHrGoLiveRunDone,
  recordHrGoLiveRun,
} from './go-live-run.model';

/** The run key — versioned, so another copy is a decision and never a redeploy's accident. */
export const HR_REPORTING_LINE_GRANTS_MARK = 'go-live:hr-reporting-line-grants:v1';

/** The one pair: whoever names the status officers may say who each job answers to. */
export const HR_REPORTING_LINE_GRANT_PAIRS: readonly GrantAlongsidePair[] = [
  { from: 'attendance.manageStatusOfficers', add: ['jobTitle.manageReporting'] },
];

/** What the run row keeps: the roles BY NAME (administration data), and no person. */
export type ReportingLineGrantsRunOutcome = {
  rolesChanged: number;
  roles: { id: string; name: { ar: string; en: string }; added: string[] }[];
};

export type ReportingLineGrantsOutcome =
  { status: 'alreadyDone' } | ({ status: 'done' } & ReportingLineGrantsRunOutcome);

/** Run the copy. Exported so a test can drive it against a real database. */
export const copyHrReportingLineGrants = async (): Promise<ReportingLineGrantsOutcome> => {
  if (await isHrGoLiveRunDone(HR_REPORTING_LINE_GRANTS_MARK)) return { status: 'alreadyDone' };
  await ensureHrGoLiveRunIndexes();

  const run = await unitOfWork(async (session) => {
    if (await isHrGoLiveRunDone(HR_REPORTING_LINE_GRANTS_MARK, session)) return null;
    const result = await rbacService.grantAlongside(HR_REPORTING_LINE_GRANT_PAIRS, session, {
      delegatedGrants: false,
    });
    const outcome: ReportingLineGrantsRunOutcome = {
      rolesChanged: result.roles.length,
      roles: result.roles.map((role) => ({
        id: role.roleId,
        name: role.name,
        added: keysAdded(role.before, role.after),
      })),
    };
    await recordHrGoLiveRun(HR_REPORTING_LINE_GRANTS_MARK, outcome, session);
    return { result, outcome };
  });
  if (run === null) return { status: 'alreadyDone' };

  // After the commit: the trail, every holder's snapshot dropped so the key is in force at their
  // next request rather than at the snapshot's TTL, and the roles screen told.
  await rbacService.afterGrantsAlongside(run.result);
  return { status: 'done', ...run.outcome };
};

/** Run it once and say what happened. Exported so a test can await it. */
export const runHrReportingLineGrantsGoLive = async (): Promise<void> => {
  const outcome = await copyHrReportingLineGrants();
  if (outcome.status === 'done') {
    logger.warn(
      outcome,
      'hr go-live: setting the reporting lines was given to every role that names the status officers — done, and never again',
    );
  }
};

/** What the api calls: start the step and carry on. Not awaited, cannot reject, skipped in tests. */
export const startHrReportingLineGrantsGoLive = (): void => {
  if (isTest) return;
  runHrReportingLineGrantsGoLive().catch((error: unknown) => {
    logger.error(
      { err: error },
      'hr go-live: giving out the reporting-lines grant failed — no boot was harmed',
    );
  });
};
