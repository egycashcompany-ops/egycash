// «لوحة التشغيلة» per branch — what the board says about its cash vans (docs/12-planning/atm-crew-
// board.md §7.10, DC-6, DC-13, DC-14). The owner, C1: «العربيات اللى ظاهره هناك نقل اموال بس».
//
// Three notices, between the bar and the grid beside the crew list's (`CrewRosterNotice`), each drawn
// only when the branch's answer calls for it — so a branch with cash vans, nothing saved on another
// car and nothing unattributed reads exactly as the board did:
//   · NO CASH VAN in the branch: where a vehicle's operation is set — Fleet's «التشغيل» field — with
//     a link to the vehicles for whoever may open them, and for everyone else who sets it;
//   · ROWS SAVED ON A CAR THAT IS NOT CASH (from before the rule): how many, and what to do — each such
//     van also carries its tag under its code, on the board;
//   · ROWS WITH NO BRANCH (an old row nothing could attribute, shown only to a company-wide reader):
//     how many, and that a save files them under this branch — each tagged «بلا فرع» on the board.
import { Link } from 'react-router-dom';
import type { Locale, OperationsCrewBranchBoardDto } from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useCan } from '../../../platform/rbac/Can';
import { formatNumber } from '../../../shared/lib/format';
import { useAppSelector } from '../../../store';

/** Fleet's vehicles screen, and the grant that opens it (`fleet/routes.tsx`). */
const FLEET_VEHICLES_ROUTE = '/fleet/vehicles';
const FLEET_VEHICLES_PERMISSION = 'fleetVehicle.view';

const NOTICE =
  'rounded-md bg-amber-50 px-2 py-1.5 text-xs text-amber-800 dark:bg-amber-950 dark:text-amber-200';

/** `board` undefined while the branch's board is loading — say nothing until the server answered. */
export const CrewCashNotice = ({
  board,
}: {
  board: OperationsCrewBranchBoardDto | undefined;
}): JSX.Element | null => {
  const t = useT();
  const can = useCan();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  if (board === undefined) return null;
  const notCash = board.rows.filter((row) => row.notCash).length;
  const unattributed = board.unattributedRowIds.length;
  if (board.cash.vehicles > 0 && notCash === 0 && unattributed === 0) return null;
  return (
    <>
      {board.cash.vehicles === 0 && (
        <p className={NOTICE} data-crew-cash-notice="none">
          {t('operations.crewPlan.cash.none')}{' '}
          {can(FLEET_VEHICLES_PERMISSION) ? (
            <Link to={FLEET_VEHICLES_ROUTE} className="font-medium underline">
              {t('operations.crewPlan.cash.noneLink')}
            </Link>
          ) : (
            <span>{t('operations.crewPlan.cash.noneElsewhere')}</span>
          )}
        </p>
      )}
      {notCash > 0 && (
        <p className={NOTICE} data-crew-cash-notice="saved">
          {t('operations.crewPlan.cash.saved', { count: formatNumber(notCash, locale) })}
        </p>
      )}
      {unattributed > 0 && (
        <p className={NOTICE} data-crew-cash-notice="unattributed">
          {t('operations.crewPlan.unattributed', { count: formatNumber(unattributed, locale) })}
        </p>
      )}
    </>
  );
};
