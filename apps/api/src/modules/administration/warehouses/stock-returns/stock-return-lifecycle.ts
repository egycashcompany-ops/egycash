// The stock return's state machine (P6 plan §7.2) — PURE: no database, no clock, no request. Its table is that
// of every document that posts once (`shared/posting-lifecycle.ts`), under the one key that writes it, posts it
// and cancels it. One person alone may write a return and post it: no pair names it (P6Q-3). Beside its own
// acts the record offers its form, which the key that opened it prints, and the copy of that which was signed.
import {
  POSTING_CONTENT_EDITABLE,
  POSTING_IS_POSTED,
  type AdministrationPostingStatus,
  type AdministrationStockReturnAction,
} from '@ecms/contracts';
import { statusesWhere, type ActDef } from '../../shared/lifecycle';
import { postingTransitions } from '../../shared/posting-lifecycle';

/** Held over the store's branch: whoever keeps a store writes what comes back into it (OD-10 A). */
export const CREATE = 'administrationStockReturn.create';
export const VIEW = 'administrationStockReturn.view';

export const STOCK_RETURN_TRANSITIONS = postingTransitions(CREATE);

/** The acts a record may offer (P6 plan §4.4), each with the guard set its write starts from. */
export const STOCK_RETURN_ACTS: readonly ActDef<
  AdministrationPostingStatus,
  AdministrationStockReturnAction
>[] = [
  { key: 'edit', from: statusesWhere(POSTING_CONTENT_EDITABLE) },
  { key: 'post', from: statusesWhere(POSTING_CONTENT_EDITABLE) },
  { key: 'cancel', from: statusesWhere(POSTING_CONTENT_EDITABLE) },
  { key: 'print', from: statusesWhere(POSTING_IS_POSTED) },
  { key: 'signedCopy', from: statusesWhere(POSTING_IS_POSTED) },
];

/** The key each act of the record runs under: the form is for whoever reads the return. */
export const STOCK_RETURN_ACT_KEYS: Readonly<Record<AdministrationStockReturnAction, string>> = {
  edit: CREATE,
  post: CREATE,
  cancel: CREATE,
  print: VIEW,
  signedCopy: CREATE,
};
