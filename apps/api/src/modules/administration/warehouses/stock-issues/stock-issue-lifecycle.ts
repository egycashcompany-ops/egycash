// The stock issue's state machine (P6 plan §7.2) — PURE: no database, no clock, no request. Its table is that
// of every document that posts once (`shared/posting-lifecycle.ts`), under the one key that writes it and
// cancels it, and that will post it (P6.5): the posting's route, and its act here, come with that slice.
// Beside its own acts the record offers the return of it, which moves no status here.
import {
  POSTING_CONTENT_EDITABLE,
  POSTING_IS_POSTED,
  type AdministrationPostingStatus,
  type AdministrationStockIssueAction,
} from '@ecms/contracts';
import { statusesWhere, type ActDef } from '../../shared/lifecycle';
import { postingTransitions } from '../../shared/posting-lifecycle';

/** Held over the store's branch: whoever keeps a store writes what goes out of it (OD-10 A). */
export const CREATE = 'administrationStockIssue.create';
export const VIEW = 'administrationStockIssue.view';
/** The stock returns' own key, over the same branch: a return is another document. */
export const RETURN = 'administrationStockReturn.create';
/** What opens a return that its issue names. */
export const RETURN_VIEW = 'administrationStockReturn.view';

export const STOCK_ISSUE_TRANSITIONS = postingTransitions(CREATE);

/** The acts a record may offer (P6 plan §4.4), each with the guard set its write starts from. */
export const STOCK_ISSUE_ACTS: readonly ActDef<
  AdministrationPostingStatus,
  AdministrationStockIssueAction
>[] = [
  { key: 'edit', from: statusesWhere(POSTING_CONTENT_EDITABLE) },
  { key: 'cancel', from: statusesWhere(POSTING_CONTENT_EDITABLE) },
  { key: 'return', from: statusesWhere(POSTING_IS_POSTED) },
];

/** The key each act of the record runs under. */
export const STOCK_ISSUE_ACT_KEYS: Readonly<Record<AdministrationStockIssueAction, string>> = {
  edit: CREATE,
  cancel: CREATE,
  return: RETURN,
};
