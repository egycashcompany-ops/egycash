// The supplier return's state machine (P5 plan §7.2) — PURE: no database, no clock, no request. Its table is
// that of every document that posts once (`shared/posting-lifecycle.ts`), under the one key that writes it
// and cancels it, and that will post it (P5.7b): the posting's route, and its act here, come with that slice.
import {
  POSTING_CONTENT_EDITABLE,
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
  { key: 'cancel', from: statusesWhere(POSTING_CONTENT_EDITABLE) },
];
