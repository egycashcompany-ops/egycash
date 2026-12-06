// A Fleet repair on a database the go-live never reached — closed at once, writing nothing.
//
// THE BUG THIS EXISTS FOR. Since PR-1 of the 2026-12 security remediation no boot imports the
// owner's files any more: those steps ran in production and their start calls are gone. The five
// repairs that still start (`accidents-clear`, `violations-restore`, `odometer-fix`,
// `readings-fix`, `dealership-backfill`) each wait for the mark of an import that no longer
// starts. In production every such mark is done. On any other database — a developer's, a fresh
// install, CI, a preview — it never will be, so every boot of the api AND the worker waited ten
// minutes per step and then wrote a refusal and a warning, forever.
//
// So a repair first asks the one question `settings-defaults-to-db.ts` asks: did the vehicle
// import, the first of every Fleet go-live step, finish here? If not, the database never went
// live, there is nothing to repair, and the step is closed for good with a counts-only
// `{ notLive: true }`. A database that DID go live keeps the old behaviour exactly: wait for the
// step's own prerequisites, refuse (unclaimed) when one is missing, run once.
import { logger } from '../../../infrastructure/logging/logger';
import { FleetGoLiveRunModel, claimGoLiveRun, finishGoLiveRun } from './go-live-run.model';
import { VEHICLE_GO_LIVE_MARK } from './vehicles';

/** The outcome a step closed on a database that never went live records. */
export const NOT_LIVE_OUTCOME = Object.freeze({ notLive: true });

/** True when the vehicle import — the first Fleet go-live step — never finished here. */
export const fleetNeverWentLive = async (): Promise<boolean> =>
  (await FleetGoLiveRunModel.exists({ key: VEHICLE_GO_LIVE_MARK, status: 'done' })) === null;

/**
 * On a database that never went live, close the step for good — claim it and finish it with
 * `{ notLive: true }`, nothing else written — and return true so the caller stops. Another process
 * holding the claim also returns true: it is closing the same step. On a live database, return
 * false and let the step run as it always did.
 */
export const closeIfFleetNeverWentLive = async (key: string, leaseMs: number): Promise<boolean> => {
  if (!(await fleetNeverWentLive())) return false;
  if (await claimGoLiveRun(key, leaseMs)) {
    await finishGoLiveRun(key, { ...NOT_LIVE_OUTCOME });
    logger.info(
      { key },
      'fleet go-live: this database never went live — nothing to repair, and the step is closed for good',
    );
  }
  return true;
};
