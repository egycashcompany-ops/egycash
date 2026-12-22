// The hooks over `fleet-full-edit.ts`: the signed-in reader, the command bar's branch, and the one
// server answer (`GET /fleet/edit-rights`), asked only when the answer is not already known.
import { useMemo } from 'react';
import { type FleetFullEditKey } from '@ecms/contracts';
import { useAppSelector } from '../../../store';
import { getActiveBranch } from '../../../shared/lib/api-client';
import { useFleetEditRights } from '../api/fleet-queries';
import { asksEditRights, fullEditOf, licenceActionBranches } from './fleet-full-edit';
import { type ReaderBranches } from './reader-branches';

/**
 * `(key) => boolean | undefined` — may the reader make this full write on «السيارات» or
 * «السائقين»? Use it as `fullEdit(key) === true` at every gate where `can(key)` stood: `undefined`
 * (the answer still on its way) shows the action no more than `false` does.
 */
export const useFleetFullEdit = (): ((key: FleetFullEditKey) => boolean | undefined) => {
  const me = useAppSelector((state) => state.auth.me);
  const rights = useFleetEditRights(me?.id ?? '', asksEditRights(me));
  return (key: FleetFullEditKey) => fullEditOf(me, key, rights.data);
};

/** What «السائقين» offers a reader beside today's full controls. */
export interface DriverLicenceActions {
  /** Is he a full `fleetDriver.manage` writer — today's screen? `undefined` while asked. */
  fullManage: boolean | undefined;
  /** Where the licence-date pen is offered (`[]`: nowhere, `null`: every branch). */
  date: ReaderBranches;
  /** Where the licence-picture upload or replace is offered. */
  image: ReaderBranches;
}

export const useDriverLicenceActions = (): DriverLicenceActions => {
  const me = useAppSelector((state) => state.auth.me);
  const fullManage = useFleetFullEdit()('fleetDriver.manage');
  const active = getActiveBranch();
  return useMemo(
    () => ({
      fullManage,
      date: licenceActionBranches(me, 'fleetDriver.editLicenseExpiry', fullManage, active),
      image: licenceActionBranches(me, 'fleetDriver.uploadLicenseImage', fullManage, active),
    }),
    [me, fullManage, active],
  );
};
