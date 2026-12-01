// Which van the CIT crew board counts as CASH — D3 (docs/12-planning/atm-crew-board.md §5.2, App. B.3).
//
// Owner C1: «العربيات اللى ظاهره هناك نقل اموال بس», and Q-class: «مش الحركة فى داتا بتاعت العربيات
// كلها واقدر افلتر نقل اموال ولا ATM هى دى الداتا اللى انت تعرف منها». A van is cash by Fleet's
// «التشغيل» (`vehicle.operationId`): the Operations setting `operations.cashTransferOperationIds` when
// it names anything, else Fleet's own classification (`fleetOperationIdsOfKind('cash')`, the rule
// Fleet's dashboard counts cash vans with). Fleet owns the rule; this file only says which of the
// two answers the board takes, because the setting is Operations' own (R-3).
//
// S8 (§16) — «انا اصلا عاوز ميبقاش ف اوبشن ان نقل اموال تظهرلها اى حاجة منatm والعكس»: a van whose
// «التشغيل» Fleet classifies as ATM (`fleetOperationIdsOfKind('atm')`) is an ATM van, and never cash
// — EVEN IF the setting names that operation. So the cash ids are (the setting's ids when it names
// any, else Fleet's cash ids) MINUS Fleet's ATM ids, and the rule answers both sets: every
// cash-transfer crew screen leaves the ATM vans out, the ones the ATM board offers.
//
// Read ONCE per request — the board, the pool and the save each ask once and pass the sets down.
import { OperationsSettingKeys } from '@ecms/contracts';
import { settingsService } from '../../../platform/settings';
import { fleetOperationIdsOfKind } from '../fleet-boundary';

/** Organization scope, as every crew read of a setting (crew.service.ts `ORG_SUBJECT`). */
const ORG_SUBJECT = { userId: null, branchId: null };

/** Which «التشغيل» items are cash on a cash-transfer crew screen, and which are ATM (Fleet's). */
export interface CashVanRule {
  /** D3 minus `atm`: the setting's ids when it names any, else Fleet's cash ids. */
  cash: ReadonlySet<string>;
  /** Fleet's own ATM ids — never on a cash-transfer crew screen (S8). */
  atm: ReadonlySet<string>;
}

/** D3 and S8 — the cash ids (the setting, else Fleet's rule) less Fleet's ATM ids, and those. */
export const cashVanRule = async (): Promise<CashVanRule> => {
  const [configured, atmIds] = await Promise.all([
    settingsService.resolve<string[]>(OperationsSettingKeys.CashTransferOperationIds, ORG_SUBJECT),
    fleetOperationIdsOfKind('atm'),
  ]);
  const atm = new Set(atmIds);
  const named = configured.length > 0 ? configured : await fleetOperationIdsOfKind('cash');
  return { cash: new Set(named.filter((id) => !atm.has(id))), atm };
};

/** A van with no «التشغيل» is never cash (G-1): nobody said what it runs as. */
export const isCashVan = (ids: ReadonlySet<string>, operationId: string | null): boolean =>
  operationId !== null && ids.has(operationId);

/** S8 — is this van an ATM van by Fleet's «التشغيل»? With none, it is not. */
export const isAtmVan = (atm: ReadonlySet<string>, operationId: string | null): boolean =>
  operationId !== null && atm.has(operationId);
