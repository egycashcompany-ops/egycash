// The goods receipt's state machine (P5 plan §7.2) — PURE: no database, no clock, no request. Its table is
// that of every document that posts once (`shared/posting-lifecycle.ts`), under the one key that writes
// it, posts it and cancels it. Beside its own acts the record offers its paper, the copy of it that was
// signed, and the return of it, which move no status here.
import {
  POSTING_CONTENT_EDITABLE,
  POSTING_IS_POSTED,
  POSTING_STANDS,
  type AdministrationGoodsReceiptAction,
  type AdministrationPostingStatus,
} from '@ecms/contracts';
import { statusesWhere, type ActDef } from '../../shared/lifecycle';
import { postingTransitions } from '../../shared/posting-lifecycle';

/** Held over the store's branch: whoever keeps a store writes what came into it (OD-10 A). */
export const CREATE = 'administrationGoodsReceipt.create';
export const VIEW = 'administrationGoodsReceipt.view';
export const PRINT = 'administrationGoodsReceipt.print';
/** Takes the register away as a file, within its own reach. */
export const EXPORT = 'administrationGoodsReceipt.export';
/** The supplier returns' own key, over the same branch: a return is another document. */
export const RETURN = 'administrationSupplierReturn.create';
/** What opens a return that its receipt names. */
export const RETURN_VIEW = 'administrationSupplierReturn.view';

export const GOODS_RECEIPT_TRANSITIONS = postingTransitions(CREATE);

/** The acts a record may offer (P5 plan §4.4), each with the guard set its write starts from. */
export const GOODS_RECEIPT_ACTS: readonly ActDef<
  AdministrationPostingStatus,
  AdministrationGoodsReceiptAction
>[] = [
  { key: 'edit', from: statusesWhere(POSTING_CONTENT_EDITABLE) },
  { key: 'post', from: statusesWhere(POSTING_CONTENT_EDITABLE) },
  { key: 'cancel', from: statusesWhere(POSTING_CONTENT_EDITABLE) },
  // A preview of a draft, then the paper of record; `printsAs` says which.
  { key: 'print', from: statusesWhere(POSTING_STANDS) },
  { key: 'signedCopy', from: statusesWhere(POSTING_IS_POSTED) },
  { key: 'return', from: statusesWhere(POSTING_IS_POSTED) },
];

/** The key each act of the record runs under. */
export const GOODS_RECEIPT_ACT_KEYS: Readonly<Record<AdministrationGoodsReceiptAction, string>> = {
  edit: CREATE,
  post: CREATE,
  cancel: CREATE,
  print: PRINT,
  signedCopy: CREATE,
  return: RETURN,
};
