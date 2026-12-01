// Which van the CIT crew board counts as CASH — D3 (docs/12-planning/atm-crew-board.md §5.2, App. B.3).
//
// Owner C1: «العربيات اللى ظاهره هناك نقل اموال بس», and Q-class: «مش الحركة فى داتا بتاعت العربيات
// كلها واقدر افلتر نقل اموال ولا ATM هى دى الداتا اللى انت تعرف منها». A van is cash by Fleet's
// «التشغيل» (`vehicle.operationId`): the Operations setting `operations.cashTransferOperationIds` when
// it names anything, else Fleet's own classification (`fleetOperationIdsOfKind('cash')`, the rule
// Fleet's dashboard counts cash vans with). Fleet owns the rule; this file only says which of the
// two answers the board takes, because the setting is Operations' own (R-3).
//
// Read ONCE per request — the board, the pool and the save each ask once and pass the set down.
import { OperationsSettingKeys } from '@ecms/contracts';
import { settingsService } from '../../../platform/settings';
import { fleetOperationIdsOfKind } from '../fleet-boundary';

/** Organization scope, as every crew read of a setting (crew.service.ts `ORG_SUBJECT`). */
const ORG_SUBJECT = { userId: null, branchId: null };

/** D3 — the «التشغيل» items whose vans are cash: the setting when it names any, else Fleet's rule. */
export const cashOperationIds = async (): Promise<ReadonlySet<string>> => {
  const configured = await settingsService.resolve<string[]>(
    OperationsSettingKeys.CashTransferOperationIds,
    ORG_SUBJECT,
  );
  return new Set(configured.length > 0 ? configured : await fleetOperationIdsOfKind('cash'));
};

/** A van with no «التشغيل» is never cash (G-1): nobody said what it runs as. */
export const isCashVan = (ids: ReadonlySet<string>, operationId: string | null): boolean =>
  operationId !== null && ids.has(operationId);
