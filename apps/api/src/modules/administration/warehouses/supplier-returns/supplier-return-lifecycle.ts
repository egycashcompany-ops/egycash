// The supplier return's state machine (P5 plan §7.2) — PURE: no database, no clock, no request. Its table is
// that of every document that posts once (`shared/posting-lifecycle.ts`), under the one key that writes it,
// posts it and cancels it. Its form is for whoever reads it, and the copy of it that was signed for whoever
// writes it: neither moves a status.
import {
  POSTING_CONTENT_EDITABLE,
  POSTING_IS_POSTED,
  type AdministrationPostingStatus,
  type AdministrationSupplierReturnAction,
} from '@ecms/contracts';
import { statusesWhere, type ActDef } from '../../shared/lifecycle';
import { postingTransitions } from '../../shared/posting-lifecycle';

/** Held over the store's branch: whoever keeps a store writes what goes back from it (OD-10 A). */
export const CREATE = 'administrationSupplierReturn.create';
export const VIEW = 'administrationSupplierReturn.view';

export const SUPPLIER_RETURN_TRANSITIONS = postingTransitions(CREATE);

/** The acts a record may offer (P5 plan §4.4), each with the guard set its write starts from. */
export const SUPPLIER_RETURN_ACTS: readonly ActDef<
  AdministrationPostingStatus,
  AdministrationSupplierReturnAction
>[] = [
  { key: 'edit', from: statusesWhere(POSTING_CONTENT_EDITABLE) },
  { key: 'post', from: statusesWhere(POSTING_CONTENT_EDITABLE) },
  { key: 'cancel', from: statusesWhere(POSTING_CONTENT_EDITABLE) },
  { key: 'print', from: statusesWhere(POSTING_IS_POSTED) },
  { key: 'signedCopy', from: statusesWhere(POSTING_IS_POSTED) },
];

/** The key each act of the record runs under. */
export const SUPPLIER_RETURN_ACT_KEYS: Readonly<
  Record<AdministrationSupplierReturnAction, string>
> = { edit: CREATE, post: CREATE, cancel: CREATE, print: VIEW, signedCopy: CREATE };
