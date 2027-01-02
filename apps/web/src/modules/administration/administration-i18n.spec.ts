// Every string the Administrative Affairs screens ask for must resolve in BOTH locales.
//
// `translate()` falls back to returning the key, so a missing translation is invisible to
// typecheck, lint and every render test — the reader is simply shown `administration.…`. Two halves,
// as IT's guard has (`it/it-i18n.spec.ts`):
//   • the vocabulary half fails the moment a value is added to a contracts enum, or a tab or a
//     refusal word to the module, without its label — those are asked through TEMPLATE keys;
//   • the source half scans the module for every literal `'administration.…'` its sources hold —
//     a `t('…')` call, a key kept in a table, or one picked by a ternary inside `t(…)`.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  ADMINISTRATION_AWARDED_LINE_ORDER_STATES,
  ADMINISTRATION_MATERIAL_REQUEST_ACTION_REASONS,
  ADMINISTRATION_MATERIAL_REQUEST_ISSUE_STATUSES,
  ADMINISTRATION_MATERIAL_REQUEST_REMAINDER_DOORS,
  ADMINISTRATION_OPENING_BALANCE_ACTIONS,
  ADMINISTRATION_POLICY_MAX_BANDS,
  ADMINISTRATION_POSTING_STATUSES,
  ADMINISTRATION_PURCHASE_ORDER_ACTION_REASONS,
  ADMINISTRATION_PURCHASE_ORDER_RECEIPT_STATUSES,
  ADMINISTRATION_PURCHASE_ORDER_STATUSES,
  ADMINISTRATION_PURCHASE_REQUEST_ACTION_REASONS,
  ADMINISTRATION_PURCHASE_REQUEST_ORDER_STATUSES,
  ADMINISTRATION_PURCHASE_REQUEST_STATUSES,
  ADMINISTRATION_QUOTATION_ACTIONS,
  ADMINISTRATION_QUOTATION_STATUSES,
  ADMINISTRATION_REJECTION_REASONS,
  ADMINISTRATION_RETURN_OUTCOMES,
  ADMINISTRATION_RFQ_ACTION_REASONS,
  ADMINISTRATION_RFQ_STATUSES,
  ADMINISTRATION_SIGNATORY_ROLES,
  ADMINISTRATION_STOCK_ADJUSTMENT_REASON_CODES,
  ADMINISTRATION_STOCK_ADJUSTMENT_STATUSES,
  ADMINISTRATION_STOCK_BALANCE_LEVELS,
  ADMINISTRATION_STOCK_DOCUMENT_ACTION_REASONS,
  ADMINISTRATION_STOCK_INTEGRITY_CHECKS,
  ADMINISTRATION_STOCK_MOVEMENT_KINDS,
  ADMINISTRATION_STOCK_RETURN_CONDITIONS,
  ADMINISTRATION_STOCK_RETURN_REASONS,
  ADMINISTRATION_SUPPLIER_RETURN_REASONS,
  ADMINISTRATION_WAREHOUSE_TYPES,
  type Locale,
} from '@ecms/contracts';
import { translate } from '../../platform/localization/i18n';
import { ADJUSTMENT_DIRECTIONS } from './lib/quotation-form';
import {
  ADJUSTMENT_REFUSAL_KEYS,
  AWARD_REFUSAL_KEYS,
  OPENING_REFUSAL_KEYS,
  ORDER_REFUSAL_KEYS,
  QUOTATION_REFUSAL_KEYS,
  RECEIPT_REFUSAL_KEYS,
  REFUSAL_FIELD_KEYS,
  REMAINDER_REFUSAL_KEYS,
  REQUEST_REFUSAL_KEYS,
  RETURN_REFUSAL_KEYS,
  RFQ_REFUSAL_KEYS,
} from './lib/refusals';
import { GOODS_RECEIPT_RECORD_ACTS } from './lib/goods-receipt-view';
import { MATERIAL_REFUSAL_KEYS } from './lib/material-request-refusals';
import { ISSUE_REFUSAL_KEYS } from './lib/stock-issue-refusals';
import { STOCK_RETURN_REFUSAL_KEYS } from './lib/stock-return-refusals';
import { MATERIAL_RECORD_ACTS } from './lib/material-request-view';
import { STOCK_ISSUE_RECORD_ACTS } from './lib/stock-issue-view';
import { STOCK_RETURN_RECORD_ACTS } from './lib/stock-return-view';
import { PURCHASE_ORDER_RECORD_ACTS } from './lib/purchase-order-view';
import { REQUEST_RECORD_ACTS } from './lib/purchase-request-view';
import { OFFER_MARKS, RFQ_RECORD_ACTS } from './lib/rfq-view';
import { STOCK_ADJUSTMENT_RECORD_ACTS } from './lib/stock-adjustment-view';
import { type StockEmpty } from './lib/stock-view';
import { SUPPLIER_RETURN_RECORD_ACTS } from './lib/supplier-return-view';
import { PAPER_CHIPS } from './lib/supplier-view';
import { CATALOG_TABS } from './pages/CatalogsPage';

const LOCALES: Locale[] = ['en', 'ar'];
const HERE = dirname(fileURLToPath(import.meta.url));

const VOCABULARIES: { name: string; keys: readonly string[] }[] = [
  {
    name: 'warehouse kind',
    keys: ADMINISTRATION_WAREHOUSE_TYPES.map((type) => `administration.warehouses.type.${type}`),
  },
  { name: 'catalogs tab', keys: CATALOG_TABS.map((tab) => `administration.catalogs.tab.${tab}`) },
  // Each tab's own add, edit and empty words (`administration.catalogs.${kind}.…`).
  ...(['add', 'edit', 'empty'] as const).map((word) => ({
    name: `catalogs tab ${word}`,
    keys: CATALOG_TABS.map((tab) => `administration.catalogs.${tab}.${word}`),
  })),
  { name: 'a refusal beside its field', keys: REFUSAL_FIELD_KEYS },
  // A purchase request's status pill, its acts' buttons and the reason a listed act is not
  // enabled — each picked from the record's own vocabulary (P2.W1).
  {
    name: 'purchase request status',
    keys: ADMINISTRATION_PURCHASE_REQUEST_STATUSES.map(
      (status) => `administration.purchaseRequests.status.${status}`,
    ),
  },
  {
    name: 'purchase request act',
    keys: REQUEST_RECORD_ACTS.map((act) => `administration.purchaseRequests.acts.${act}`),
  },
  {
    name: 'purchase request act reason',
    keys: ADMINISTRATION_PURCHASE_REQUEST_ACTION_REASONS.map(
      (reason) => `administration.purchaseRequests.reasons.${reason}`,
    ),
  },
  { name: 'a purchase request refusal’s detail', keys: REQUEST_REFUSAL_KEYS },
  { name: 'a refused cancel of a part’s detail', keys: REMAINDER_REFUSAL_KEYS },
  {
    name: 'why a request lists no cancel of what is left',
    keys: ['nothingOrdered', 'nothingOpen', 'moved'].map(
      (why) => `administration.purchaseRequests.refusals.${why}`,
    ),
  },
  // How far a request is bought (P4.W1), and what became of a line an RFQ awarded.
  {
    name: 'purchase request order state',
    keys: ADMINISTRATION_PURCHASE_REQUEST_ORDER_STATUSES.map(
      (state) => `administration.purchaseRequests.orderStatus.${state}`,
    ),
  },
  {
    name: 'an awarded line’s order',
    keys: ADMINISTRATION_AWARDED_LINE_ORDER_STATES.map(
      (state) => `administration.purchaseRequests.sourcing.order.${state}`,
    ),
  },
  // A purchase order's pill, the acts its record draws, and the reasons the API gives for one it lists
  // and does not enable (P4.W1, P4.W3); the print and the issue joined its acts in P4.W4.
  {
    name: 'purchase order status',
    keys: ADMINISTRATION_PURCHASE_ORDER_STATUSES.map(
      (status) => `administration.purchaseOrders.status.${status}`,
    ),
  },
  {
    name: 'purchase order act',
    keys: PURCHASE_ORDER_RECORD_ACTS.map((act) => `administration.purchaseOrders.acts.${act}`),
  },
  {
    name: 'purchase order act reason',
    keys: ADMINISTRATION_PURCHASE_ORDER_ACTION_REASONS.map(
      (reason) => `administration.purchaseOrders.reasons.${reason}`,
    ),
  },
  // Picked from `purchaseOrderReasonKey`, where the order is one to end short (P5.W5b).
  {
    name: 'a held cancel of the last unit to come',
    keys: ['administration.purchaseOrders.reasons.nothingLeftClose'],
  },
  // What has arrived of it (P5.W5a).
  {
    name: 'an order’s supply',
    keys: ADMINISTRATION_PURCHASE_ORDER_RECEIPT_STATUSES.map(
      (status) => `administration.purchaseOrders.receiptStatus.${status}`,
    ),
  },
  {
    name: 'what was taken of a draft order’s line',
    keys: ['Offer', 'Source'].flatMap((of) => [
      `administration.purchaseOrders.lines.taken${of}`,
      `administration.purchaseOrders.lines.taken${of}None`,
    ]),
  },
  {
    name: 'a purchase order’s step',
    keys: [
      'submittedAt',
      'submittedBy',
      'approvedAt',
      'rejectedAt',
      'decidedBy',
      'rejectionReason',
      'returnedAt',
      'returnedBy',
      'returnReason',
      'issuedAt',
      'issuedBy',
      'remainderCancelledAt',
      'remainderCancelledBy',
      'remainderCancelReason',
      'cancelledAt',
      'cancelledBy',
      'cancelReason',
      // How it closed (P5.W5a).
      'closedAt',
      'closedBy',
      'closeReason',
      // How often its paper was printed, and when it last was (P4.W4).
      'printCount',
      'lastPrintedAt',
    ].map((field) => `administration.purchaseOrders.fields.${field}`),
  },
  {
    name: 'a refused order’s re-read',
    keys: ['stale', 'staleUnread'].map((word) => `administration.purchaseOrders.refusals.${word}`),
  },
  { name: 'a purchase order refusal’s detail', keys: ORDER_REFUSAL_KEYS },
  {
    name: 'what became of an order’s submission, issue, cancel or short-close that no answer came to',
    keys: ['submit', 'issue', 'cancel', 'close'].flatMap((act) =>
      ['landed', 'overtaken'].map((word) => `administration.purchaseOrders.dialogs.${act}.${word}`),
    ),
  },
  // Picked from `issueWarning`, beneath what the issue says (P4.W4).
  {
    name: 'the issue’s warning of its paper',
    keys: ['notPrinted', 'printedBeforeCut'].map(
      (warning) => `administration.purchaseOrders.dialogs.issue.${warning}`,
    ),
  },
  // The same of a request for quotation (P3.W1); its acts are those the screens draw.
  {
    name: 'RFQ status',
    keys: ADMINISTRATION_RFQ_STATUSES.map((status) => `administration.rfqs.status.${status}`),
  },
  { name: 'RFQ act', keys: RFQ_RECORD_ACTS.map((act) => `administration.rfqs.acts.${act}`) },
  {
    name: 'RFQ act reason',
    keys: ADMINISTRATION_RFQ_ACTION_REASONS.map(
      (reason) => `administration.rfqs.reasons.${reason}`,
    ),
  },
  { name: 'an RFQ refusal’s detail', keys: RFQ_REFUSAL_KEYS },
  // A quotation's pill and acts, the way its adjustment goes, what an offer is marked with, and the
  // details of its refusals and the award's (P3.W2).
  {
    name: 'quotation status',
    keys: ADMINISTRATION_QUOTATION_STATUSES.map(
      (status) => `administration.rfqs.quotations.status.${status}`,
    ),
  },
  {
    name: 'quotation act',
    keys: ADMINISTRATION_QUOTATION_ACTIONS.map(
      (act) => `administration.rfqs.quotations.acts.${act}`,
    ),
  },
  {
    name: 'adjustment direction',
    keys: ADJUSTMENT_DIRECTIONS.map(
      (direction) => `administration.rfqs.quotations.totals.${direction}`,
    ),
  },
  {
    name: 'offer mark',
    keys: OFFER_MARKS.map((mark) => `administration.rfqs.comparison.marks.${mark}`),
  },
  { name: 'a quotation refusal’s detail', keys: QUOTATION_REFUSAL_KEYS },
  { name: 'an award refusal’s detail', keys: AWARD_REFUSAL_KEYS },
  // Who signs the purchasing papers, by role, and which papers each signs (P3.W3).
  ...(['roles', 'signs'] as const).map((word) => ({
    name: `signatory ${word}`,
    keys: ADMINISTRATION_SIGNATORY_ROLES.map(
      (role) => `administration.procurementPolicy.signatories.${word}.${role}`,
    ),
  })),
  // The stock's levels, each with the choice of all of them; what an empty list of balances says; the
  // kinds of movement; and an adjustment's reasons, which its movements repeat (P5.W1a).
  {
    name: 'stock level',
    keys: ['all', ...ADMINISTRATION_STOCK_BALANCE_LEVELS].map(
      (level) => `administration.stock.level.${level}`,
    ),
  },
  {
    name: 'an empty list of balances',
    keys: Object.keys({
      none: true,
      filtered: true,
      low: true,
    } satisfies Record<StockEmpty, true>).map((word) => `administration.stock.empty.${word}`),
  },
  {
    name: 'stock movement kind',
    keys: ADMINISTRATION_STOCK_MOVEMENT_KINDS.map((kind) => `administration.stock.kind.${kind}`),
  },
  // P5.W6b: a check's name, what it holds equal, and what it counts.
  ...['check', 'checkIs', 'compared'].map((what) => ({
    name: `stock integrity ${what}`,
    keys: ADMINISTRATION_STOCK_INTEGRITY_CHECKS.map(
      (check) => `administration.stock.integrity.${what}.${check}`,
    ),
  })),
  {
    name: 'stock adjustment reason',
    keys: ADMINISTRATION_STOCK_ADJUSTMENT_REASON_CODES.map(
      (code) => `administration.stockAdjustments.lineReasons.${code}`,
    ),
  },
  // What a store gave of a material request (P6.W1a).
  {
    name: 'material request issue state',
    keys: ADMINISTRATION_MATERIAL_REQUEST_ISSUE_STATUSES.map(
      (status) => `administration.materialRequests.issueStatus.${status}`,
    ),
  },
  {
    name: 'an empty register of material requests',
    keys: ['filtered', 'none', 'noneCreate'].map(
      (word) => `administration.materialRequests.empty.${word}`,
    ),
  },
  // Its acts and why one is held, in any request's words, and what a refusal says that is its own (P6.W1b).
  {
    name: 'material request act',
    keys: MATERIAL_RECORD_ACTS.map((act) => `administration.purchaseRequests.acts.${act}`),
  },
  {
    name: 'material request act reason',
    keys: ADMINISTRATION_MATERIAL_REQUEST_ACTION_REASONS.map(
      (reason) => `administration.purchaseRequests.reasons.${reason}`,
    ),
  },
  { name: 'a material request refusal’s detail', keys: MATERIAL_REFUSAL_KEYS },
  // The cancel of what is left of one, by whose act it is: its button and its dialog, and its stamp (P6.W5a).
  {
    name: 'the cancel of what is left of a material request',
    keys: ADMINISTRATION_MATERIAL_REQUEST_REMAINDER_DOORS.flatMap((door) => [
      `administration.materialRequests.acts.cancelRemainder.${door}`,
      ...['at', 'by', 'reason'].map(
        (part) => `administration.materialRequests.fields.remainder.${door}.${part}`,
      ),
    ]),
  },
  // A stock issue's acts that its record draws and why the API holds one, what an empty register of them
  // says, what its acts say when they are refused, and what became of one no answer came to (P6.W3a, P6.W5a).
  {
    name: 'stock issue act',
    keys: STOCK_ISSUE_RECORD_ACTS.map((act) => `administration.stockIssues.acts.${act}`),
  },
  {
    // The edit and the posting need a request that still takes an issue.
    name: 'stock issue act reason',
    keys: ['outOfReach', 'notIssuable'].map(
      (reason) => `administration.stockIssues.reasons.${reason}`,
    ),
  },
  {
    name: 'an empty register of stock issues',
    keys: ['filtered', 'none', 'noneCreate'].map(
      (word) => `administration.stockIssues.empty.${word}`,
    ),
  },
  {
    name: 'a stock issue’s act refused, or answered by none',
    keys: [
      'refusals.stale',
      'refusals.staleUnread',
      'refusals.moved',
      'dialogs.post.title',
      'dialogs.post.unread',
      'dialogs.post.notFound',
      ...['post', 'cancel'].flatMap((act) =>
        ['landed', 'overtaken'].map((word) => `dialogs.${act}.${word}`),
      ),
    ].map((word) => `administration.stockIssues.${word}`),
  },
  { name: 'a stock issue refusal’s detail', keys: ISSUE_REFUSAL_KEYS },
  // What the form of an issue says, and what is asked of one of its boxes (P6.W3b).
  {
    name: 'a stock issue’s editor',
    keys: [
      'editor.newTitle',
      'editor.startsFromRequest',
      'editor.nothingLeft',
      'editor.recipientHint',
      'editor.linesHint',
      'editor.recordUnknown',
      'editor.drafts',
      'editor.notEditable',
      'editor.movedOn',
      'editor.record',
      'editor.unread',
      'editor.issuableUnread',
      'editor.issuableNeverRead',
      'editor.stale',
      'editor.staleUnread',
      'errors.qty',
      'lines.leftIs',
      'lines.onHandIs',
      'lines.askedNotes',
    ].map((word) => `administration.stockIssues.${word}`),
  },
  // A stock return's acts and why the API holds one, in which condition and why its goods came back, what an
  // empty register says, what its acts say when they are refused, and what became of one no answer came to
  // (P6.W4a).
  {
    name: 'stock return act',
    keys: STOCK_RETURN_RECORD_ACTS.map((act) => `administration.stockReturns.acts.${act}`),
  },
  // Nobody decides a return, and nobody is held from posting their own.
  { name: 'stock return act reason', keys: ['administration.stockReturns.reasons.outOfReach'] },
  {
    name: 'the condition goods came back in',
    keys: ADMINISTRATION_STOCK_RETURN_CONDITIONS.map(
      (condition) => `administration.stockReturns.conditions.${condition}`,
    ),
  },
  {
    name: 'why goods came back',
    keys: ADMINISTRATION_STOCK_RETURN_REASONS.map(
      (reason) => `administration.stockReturns.reasonCodes.${reason}`,
    ),
  },
  {
    name: 'an empty register of stock returns',
    keys: ['filtered', 'none', 'noneCreate'].map(
      (word) => `administration.stockReturns.empty.${word}`,
    ),
  },
  {
    name: 'a stock return’s act refused, or answered by none',
    keys: [
      'refusals.stale',
      'refusals.staleUnread',
      'refusals.moved',
      'dialogs.post.notFound',
      ...['post', 'cancel'].flatMap((act) =>
        ['landed', 'overtaken'].map((word) => `dialogs.${act}.${word}`),
      ),
    ].map((word) => `administration.stockReturns.${word}`),
  },
  { name: 'a stock return refusal’s detail', keys: STOCK_RETURN_REFUSAL_KEYS },
  // What the form of a return says (P6.W4b).
  {
    name: 'a stock return’s editor',
    keys: [
      'newTitle',
      'startsFromIssue',
      'nothingLeft',
      'recipientAgain',
      'returnerAgain',
      'notFound',
      'recordUnknown',
      'drafts',
      'notEditable',
      'movedOn',
      'record',
      'unread',
      'returnableNeverRead',
      'stale',
      'staleUnread',
    ].map((word) => `administration.stockReturns.editor.${word}`),
  },
  // An adjustment's pill, the acts its record draws and why the API holds one of them, its steps, what
  // its refusals say, what became of an act no answer came to, and what its evidence lacks (P5.W1b).
  {
    name: 'stock adjustment status',
    keys: ADMINISTRATION_STOCK_ADJUSTMENT_STATUSES.map(
      (status) => `administration.stockAdjustments.status.${status}`,
    ),
  },
  {
    name: 'stock adjustment act',
    keys: STOCK_ADJUSTMENT_RECORD_ACTS.map((act) => `administration.stockAdjustments.acts.${act}`),
  },
  {
    // An adjustment is written on no order, and on no request.
    name: 'stock adjustment act reason',
    keys: ADMINISTRATION_STOCK_DOCUMENT_ACTION_REASONS.filter(
      (reason) => reason !== 'notReceivable' && reason !== 'notIssuable',
    ).map((reason) => `administration.stockAdjustments.reasons.${reason}`),
  },
  {
    name: 'a stock adjustment’s step',
    keys: [
      'submittedAt',
      'submittedBy',
      'postedAt',
      'rejectedAt',
      'decidedBy',
      'rejectionReason',
      'returnedAt',
      'returnedBy',
      'returnReason',
      'cancelledAt',
      'cancelledBy',
      'cancelReason',
    ].map((field) => `administration.stockAdjustments.fields.${field}`),
  },
  {
    name: 'a refused adjustment’s re-read',
    keys: ['stale', 'staleUnread'].map(
      (word) => `administration.stockAdjustments.refusals.${word}`,
    ),
  },
  { name: 'a stock adjustment refusal’s detail', keys: ADJUSTMENT_REFUSAL_KEYS },
  {
    name: 'what became of an adjustment’s act that no answer came to',
    keys: [
      // The edit is a page, which says its own of a save that no answer came to; the print changes nothing.
      ...STOCK_ADJUSTMENT_RECORD_ACTS.filter((act) => act !== 'edit' && act !== 'print').map(
        (act) => `${act}.landed`,
      ),
      // Another reader's submission or cancel is told from this one's; a decision and a return are not.
      'submit.overtaken',
      'cancel.overtaken',
    ].map((word) => `administration.stockAdjustments.dialogs.${word}`),
  },
  // What the editor of a draft says that no table or enum lists (P5.W1c).
  {
    name: 'an adjustment’s editor',
    keys: [
      'newTitle',
      'editTitle',
      'noLines',
      'linesFull',
      'neededToSubmit',
      'notEditable',
      'recordUnknown',
      'stale',
      'staleUnread',
      'unread',
    ].map((word) => `administration.stockAdjustments.editor.${word}`),
  },
  {
    name: 'the way to an adjustment’s editor, and what its lines say',
    keys: [
      'create',
      'empty.noneCreate',
      'acts.edit',
      'lines.reason',
      'lines.onHandNone',
      'lines.moreThanOnHand',
    ].map((word) => `administration.stockAdjustments.${word}`),
  },
  {
    name: 'what a write-off lacks to show for it',
    keys: ['needed', 'neededOther'].map(
      (need) => `administration.stockAdjustments.attachments.${need}`,
    ),
  },
  // An opening balance's pill, the acts its record draws and why the API holds one of them, what its two
  // dialogs and its refusals say, what became of an act no answer came to, and its editor (P5.W2).
  {
    name: 'posting status',
    keys: ADMINISTRATION_POSTING_STATUSES.map((status) => `administration.postingStatus.${status}`),
  },
  {
    name: 'opening balance act',
    keys: ADMINISTRATION_OPENING_BALANCE_ACTIONS.map(
      (act) => `administration.openingBalances.acts.${act}`,
    ),
  },
  {
    // Nobody decides an opening, so it waits on no rung; and it is written on no order and no request.
    name: 'opening balance act reason',
    keys: ADMINISTRATION_STOCK_DOCUMENT_ACTION_REASONS.filter(
      (reason) =>
        reason !== 'notYourStep' && reason !== 'notReceivable' && reason !== 'notIssuable',
    ).map((reason) => `administration.openingBalances.reasons.${reason}`),
  },
  {
    name: 'a refused opening’s re-read',
    keys: ['stale', 'staleUnread'].map((word) => `administration.openingBalances.refusals.${word}`),
  },
  { name: 'an opening balance refusal’s detail', keys: OPENING_REFUSAL_KEYS },
  {
    name: 'what became of an opening’s act that no answer came to',
    keys: ['post', 'cancel'].flatMap((act) =>
      ['landed', 'overtaken'].map(
        (word) => `administration.openingBalances.dialogs.${act}.${word}`,
      ),
    ),
  },
  {
    name: 'an empty register of openings',
    keys: ['filtered', 'none', 'noneCreate'].map(
      (word) => `administration.openingBalances.empty.${word}`,
    ),
  },
  {
    name: 'an opening’s editor',
    keys: [
      'editor.editTitle',
      'editor.leaveOut',
      'editor.noLines',
      'editor.linesFull',
      'editor.notEditable',
      'editor.movedOn',
      'editor.record',
      'editor.pickAgain',
      'editor.recordUnknown',
      'editor.shortYear',
      'editor.stale',
      'editor.staleUnread',
      'editor.unread',
      'lines.costHint',
      'lines.costHintNoUnit',
      'lines.costWas',
    ].map((word) => `administration.openingBalances.${word}`),
  },
  // A goods receipt's acts and why the API holds one of them, why goods are refused, what its cancel
  // says of an act no answer came to, and what is said above a draft and under its lines (P5.W3a); what
  // its form says, and what a refused save is told (P5.W3b); what its posting says of itself (P5.W4b).
  {
    name: 'goods receipt act',
    keys: GOODS_RECEIPT_RECORD_ACTS.map((act) => `administration.goodsReceipts.acts.${act}`),
  },
  {
    // Nobody decides a receipt; whoever approved the order is held from its posting.
    name: 'goods receipt act reason',
    keys: ADMINISTRATION_STOCK_DOCUMENT_ACTION_REASONS.filter(
      (reason) => reason !== 'notYourStep' && reason !== 'notIssuable',
    ).map((reason) => `administration.goodsReceipts.reasons.${reason}`),
  },
  {
    name: 'why goods were refused',
    keys: ADMINISTRATION_REJECTION_REASONS.map(
      (reason) => `administration.goodsReceipts.rejectionReasons.${reason}`,
    ),
  },
  {
    name: 'a refused receipt’s re-read',
    keys: ['stale', 'staleUnread', 'moved'].map(
      (word) => `administration.goodsReceipts.refusals.${word}`,
    ),
  },
  {
    name: 'what the posting of a receipt says of itself first',
    keys: [
      'noLines',
      'dialogs.post.body',
      'dialogs.post.nothingAccepted',
      'dialogs.post.nothingKept',
      'dialogs.post.notKept',
      'dialogs.post.unread',
    ].map((word) => `administration.goodsReceipts.${word}`),
  },
  {
    name: 'what became of a receipt’s act that no answer came to',
    keys: ['post', 'cancel'].flatMap((act) =>
      ['landed', 'overtaken'].map((word) => `administration.goodsReceipts.dialogs.${act}.${word}`),
    ),
  },
  { name: 'a goods receipt refusal’s detail', keys: RECEIPT_REFUSAL_KEYS },
  {
    name: 'an empty register of receipts',
    keys: ['filtered', 'none', 'noneCreate'].map(
      (word) => `administration.goodsReceipts.empty.${word}`,
    ),
  },
  {
    name: 'a receipt’s editor, and the way into it',
    keys: [
      'receivable.record',
      'receivable.recordOf',
      'editor.newTitle',
      'editor.startsFromOrder',
      'editor.linesHint',
      'editor.neededToPost',
      'editor.notEditable',
      'editor.movedOn',
      'editor.record',
      'editor.orderEnded',
      'editor.recordUnknown',
      'editor.drafts',
      'editor.stale',
      'editor.staleUnread',
      'editor.unread',
      'editor.dueUnread',
      'editor.dueNeverRead',
      'editor.emptyOrder',
      'errors.delivered',
      'errors.accepted',
      'errors.acceptedOverDelivered',
      'lines.toComeIs',
      'lines.surplus',
    ].map((word) => `administration.goodsReceipts.${word}`),
  },
  {
    name: 'what is said above a draft receipt',
    keys: [
      'approver',
      'orderEnded',
      'otherDraft',
      'otherDraftOf',
      'sameNote',
      'sameNoteOf',
      'sameNoteClosed',
      'sameNoteDraft',
      'sameNoteDraftOf',
      'sameNoteDraftClosed',
      'open',
    ].map((note) => `administration.goodsReceipts.notes.${note}`),
  },
  {
    name: 'a mark under a draft receipt’s line',
    keys: ['overToCome', 'reasonMissing', 'reasonWordsMissing', 'unitNow'].map(
      (word) => `administration.goodsReceipts.lines.${word}`,
    ),
  },
  // What a supplier return is, why, and what it did to its order, under the receipt it takes back from
  // (P5.W5a).
  {
    name: 'why goods went back',
    keys: ADMINISTRATION_SUPPLIER_RETURN_REASONS.map(
      (reason) => `administration.supplierReturns.reasonCodes.${reason}`,
    ),
  },
  {
    name: 'which of the two a return is, and what it did to the order',
    keys: ['kinds.goods', 'kinds.correction', 'order.tookBack', 'order.unchanged'].map(
      (word) => `administration.supplierReturns.${word}`,
    ),
  },
  // A return's own record (P5.W4a): its acts and why the API holds one, what becomes of the order before
  // it is posted, what its posting is refused for, and what is said of an act no answer came to.
  {
    name: 'supplier return act',
    keys: SUPPLIER_RETURN_RECORD_ACTS.map((act) => `administration.supplierReturns.acts.${act}`),
  },
  {
    // Nobody decides a return, and nobody is held from posting their own.
    name: 'supplier return act reason',
    keys: ADMINISTRATION_STOCK_DOCUMENT_ACTION_REASONS.filter(
      (reason) => reason === 'outOfReach',
    ).map((reason) => `administration.supplierReturns.reasons.${reason}`),
  },
  {
    name: 'what posting a return does to its order',
    keys: ADMINISTRATION_RETURN_OUTCOMES.map(
      (outcome) => `administration.supplierReturns.effects.${outcome}`,
    ),
  },
  {
    name: 'a refused return’s re-read',
    keys: ['stale', 'staleUnread', 'moved'].map(
      (word) => `administration.supplierReturns.refusals.${word}`,
    ),
  },
  {
    name: 'what became of a return’s act that no answer came to',
    keys: ['post', 'cancel'].flatMap((act) =>
      ['landed', 'overtaken'].map(
        (word) => `administration.supplierReturns.dialogs.${act}.${word}`,
      ),
    ),
  },
  { name: 'a supplier return refusal’s detail', keys: RETURN_REFUSAL_KEYS },
  {
    name: 'a mark under a draft return’s line',
    keys: ['overReturnable', 'reasonWordsMissing'].map(
      (word) => `administration.supplierReturns.lines.${word}`,
    ),
  },
  {
    name: 'an empty register of returns',
    keys: ['filtered', 'none', 'noneCreate'].map(
      (word) => `administration.supplierReturns.empty.${word}`,
    ),
  },
  // What the form of a return says, and what is asked of one of its boxes (P5.W4b).
  {
    name: 'a return’s editor',
    keys: [
      'editor.newTitle',
      'editor.startsFromReceipt',
      'editor.nothingLeft',
      'editor.correctionIs',
      'editor.linesHint',
      'editor.neededToPost',
      'editor.recordUnknown',
      'editor.drafts',
      'editor.notEditable',
      'editor.movedOn',
      'editor.record',
      'editor.unread',
      'editor.returnableUnread',
      'editor.returnableNeverRead',
      'editor.stale',
      'editor.staleUnread',
      'errors.qty',
      'lines.returnableIs',
    ].map((word) => `administration.supplierReturns.${word}`),
  },
  // The status words every register and the item's record show, picked by a ternary.
  {
    name: 'status',
    keys: ['active', 'inactive', 'filterActive', 'filterInactive', 'filterAll'].map(
      (word) => `administration.status.${word}`,
    ),
  },
  // A supplier paper's scan chip and its size's unit (P1b.W).
  {
    name: 'paper scan chip',
    keys: PAPER_CHIPS.map((chip) => `administration.suppliers.papers.scan.${chip}`),
  },
  {
    name: 'paper size unit',
    keys: ['kb', 'mb'].map((unit) => `administration.suppliers.papers.size.${unit}`),
  },
  // A request file's scan chip and its size's unit (P2.W2), picked as the supplier papers' are.
  {
    name: 'request file scan chip',
    keys: PAPER_CHIPS.map((chip) => `administration.purchaseRequests.attachments.scan.${chip}`),
  },
  {
    name: 'request file size unit',
    keys: ['kb', 'mb'].map((unit) => `administration.purchaseRequests.attachments.size.${unit}`),
  },
  // The sidebar rows' labels are the page titles (the routes spec holds them word for word).
  {
    name: 'nav row',
    keys: [
      'home',
      'warehouses',
      'items',
      'catalogs',
      'suppliers',
      'purchaseRequests',
      'rfqs',
      'purchaseOrders',
      'stock',
      'goodsReceipts',
      'supplierReturns',
      'stockAdjustments',
      'materialRequests',
      'stockIssues',
      'stockReturns',
      'procurementPolicy',
    ].map((page) => `administration.nav.${page}`),
  },
];

const sources = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) return sources(full);
    return /\.tsx?$/u.test(entry.name) && !entry.name.includes('.spec.') ? [full] : [];
  });

/**
 * Every literal `'administration.…'` in the module's sources: a `t('…')` call, a key held in a
 * table and handed to `t()` later (the home's tiles, the level labels), or one picked by a ternary
 * inside `t(…)` (the status words). In this module such a literal is only ever a catalog key — a
 * permission is `administrationX.…` and a path `/administration/…`. Template keys are covered by
 * VOCABULARIES.
 */
const usedKeys = (): string[] => {
  const found = new Set<string>();
  for (const file of sources(resolve(HERE))) {
    const source = readFileSync(file, 'utf8');
    // A file that names its keys' common start once (`const P = 'administration.…';`) writes them
    // as `${P}.rest`: each whole one is a key, and the start alone is none. One with a second
    // `${…}` is a vocabulary's.
    const starts = [
      ...source.matchAll(/const ([A-Z][A-Z_]*) = '(administration\.[a-zA-Z0-9_.]+)';/gu),
    ].flatMap(([, name, start]) =>
      name === undefined || start === undefined ? [] : [{ name, start }],
    );
    for (const match of source.matchAll(/'(administration\.[a-zA-Z0-9_.]+)'/gu)) {
      const key = match[1];
      if (key !== undefined && !starts.some((prefix) => prefix.start === key)) found.add(key);
    }
    for (const { name, start } of starts) {
      for (const match of source.matchAll(
        new RegExp(`\`\\$\\{${name}\\}\\.([a-zA-Z0-9_.]+)\``, 'gu'),
      )) {
        if (match[1] !== undefined) found.add(`${start}.${match[1]}`);
      }
    }
  }
  return [...found].sort();
};

describe('the module’s vocabularies are translated in every locale', () => {
  for (const locale of LOCALES) {
    for (const vocabulary of VOCABULARIES) {
      it(`${vocabulary.name} — ${locale}`, () => {
        for (const key of vocabulary.keys) {
          const label = translate(locale, key);
          expect(label, `${key} has no ${locale} label`).not.toBe(key);
          expect(label.trim()).not.toBe('');
        }
      });
    }
  }
});

describe('a toast’s title is read whole on a phone', () => {
  // The shared toast cuts its title to one line and wraps its description, so a longer sentence is
  // the description (P3.W1).
  it.each(
    [
      ...[
        'created',
        'updated',
        'createFailed',
        'createUnanswered',
        'outcomes.issued',
        'outcomes.biddingClosed',
        'outcomes.cancelled',
        'paper.failed',
        // P3.W2.
        'outcomes.quotationRecorded',
        'outcomes.quotationSaved',
        'outcomes.quotationFileReplaced',
        'outcomes.quotationWithdrawn',
        'outcomes.awarded',
        'signedCopy.saved',
        'signedCopy.removed',
        'comparison.exportFailed',
      ].map((key) => `rfqs.${key}`),
      ...['submitted', 'decided', 'returned', 'cancelled', 'remainderCancelled', 'withdrawn'].map(
        (key) => `purchaseRequests.outcomes.${key}`,
      ),
      'purchaseOrders.updated',
      'purchaseOrders.outcomes.submitted',
      'purchaseOrders.outcomes.cancelled',
      // P5.W5b.
      'purchaseOrders.outcomes.closed',
      'purchaseOrders.outcomes.remainderCancelled',
      // P4.W4: the print's own title is the RFQ's, and so are the signed copy's two.
      'purchaseOrders.exportFailed',
      'purchaseOrders.outcomes.issued',
      // The return's outcome is the notice its order then wears.
      'purchaseOrders.returnedNotice',
      // P5.W1b: the return's is its notice, as an order's; an approval that posts has a title of its own.
      'stockAdjustments.outcomes.submitted',
      'stockAdjustments.outcomes.posted',
      'stockAdjustments.outcomes.cancelled',
      'stockAdjustments.returnedNotice',
      // P5.W1c.
      'stockAdjustments.updated',
      // P5.W2.
      'openingBalances.updated',
      'openingBalances.outcomes.posted',
      'openingBalances.outcomes.cancelled',
      // P5.W3a.
      'goodsReceipts.outcomes.cancelled',
      // P5.W3b.
      'goodsReceipts.updated',
      // P5.W4a.
      'supplierReturns.outcomes.posted',
      'supplierReturns.outcomes.cancelled',
      // P5.W4b.
      'goodsReceipts.outcomes.posted',
      'supplierReturns.updated',
      // P6.W3a.
      'stockIssues.outcomes.cancelled',
      // P6.W5a. The cancel of what is left of a material request says what a purchase request's does.
      'stockIssues.outcomes.posted',
      // P6.W3b.
      'stockIssues.updated',
      // P6.W4a.
      'stockReturns.outcomes.posted',
      'stockReturns.outcomes.cancelled',
      // P6.W4b.
      'stockReturns.updated',
      // P5.W6a.
      'stock.exportFailed',
      'stock.movements.exportFailed',
      'goodsReceipts.exportFailed',
      // P5.W6b: a card's print is titled as the RFQ's.
      'stock.itemCard.exportFailed',
      'stock.warehouseCard.exportFailed',
      'procurementPolicy.bands.saved',
      'procurementPolicy.signatories.saved',
    ].map((key) => ({ key: `administration.${key}` })),
  )('$key', ({ key }) => {
    for (const locale of LOCALES) {
      const title = translate(locale, key);
      expect(title, `${locale}: ${key}`).not.toBe(key);
      expect(title.length, `${locale}: ${title}`).toBeLessThanOrEqual(40);
    }
  });
});

describe('a sentence that sends the reader to the top bar’s branches', () => {
  it.each([
    { key: 'administration.rfqs.refusals.branchOutOfReach' },
    { key: 'administration.purchaseRequests.refusals.branchOutOfReach' },
    { key: 'administration.purchaseOrders.refusals.branchOutOfReach' },
    { key: 'administration.stockAdjustments.refusals.branchOutOfReach' },
    { key: 'administration.refusals.otherBranch' },
  ])('names the choice of all of them by the words the list has for it — $key', ({ key }) => {
    for (const locale of LOCALES) {
      const words = translate(locale, key);
      // One for who sees the whole company, the other for who holds several branches.
      for (const choice of ['all', 'mine']) {
        expect(words, locale).toContain(translate(locale, `nav.branchSwitcher.${choice}`));
      }
    }
  });
});

describe('the sentence of a policy that takes no more bands', () => {
  it('says the number the contract allows, in words in Arabic (P3.W3)', () => {
    const key = 'administration.procurementPolicy.bands.full';
    expect(translate('en', key)).toContain(` ${String(ADMINISTRATION_POLICY_MAX_BANDS)} `);
    expect(ADMINISTRATION_POLICY_MAX_BANDS).toBe(10);
    expect(translate('ar', key)).toContain('لعشر شرائح');
  });
});

describe('the stock’s words that would mislead by another', () => {
  // Every other spec reads a word by its key, so two swapped would pass them all (P5.W1a).
  it.each([
    ['stock.movements.columns.in', 'وارد', 'In'],
    ['stock.movements.columns.out', 'صادر', 'Out'],
    ['stock.movements.filters.from', 'من تاريخ', 'From'],
    ['stock.movements.filters.to', 'إلى تاريخ', 'To'],
    ['stock.kind.adjustmentIn', 'تسوية بالزيادة', 'Adjustment in'],
    ['stock.kind.adjustmentOut', 'تسوية بالنقص', 'Adjustment out'],
    ['stock.kind.goodsReceipt', 'توريد', 'Receipt'],
    ['stock.kind.supplierReturn', 'مرتجع مشتريات', 'Supplier return'],
    ['stock.kind.issue', 'صرف', 'Issue'],
    ['stock.kind.issueReturn', 'مرتجع صرف', 'Stock return'],
    ['stock.level.low', 'بلغ الحد الأدنى', 'At or below minimum'],
    ['stock.belowMin', 'بلغ الحد الأدنى', 'At or below minimum'],
    ['stock.level.out', 'نفد الرصيد', 'Out of stock'],
    ['stock.columns.onHand', 'الرصيد', 'On hand'],
    ['stock.columns.minQty', 'الحد الأدنى', 'Minimum'],
    [
      'stock.issuedOnPaper',
      'لا يُخصم من الرصيد ما صُرف من المخزن بأذون ورقية حتى يُسجَّل بتسوية مخزنية.',
      'What was issued on paper is not taken off the balance until a stock adjustment records it.',
    ],
    // An item's card, as the plan gives its words (P5.W6b): the balance it opens with is no opening
    // balance, and each sentence of nothing moved is true of its own question alone.
    ['stock.itemCard.title', 'كارت صنف', 'Item card'],
    ['stock.itemCard.party', 'الطرف الآخر', 'Other party'],
    ['stock.itemCard.balance', 'الرصيد', 'Balance'],
    ['stock.itemCard.opening', 'رصيد أول المدة', 'Balance at start of period'],
    ['stock.itemCard.closing', 'رصيد آخر المدة', 'Balance at end of period'],
    ['stock.kind.openingBalance', 'رصيد افتتاحي', 'Opening balance'],
    ['stock.itemCard.allWarehouses', 'كل المخازن ضمن نطاقك', 'All warehouses within your reach'],
    ['stock.allWarehouses', 'كل المخازن', 'All warehouses'],
    [
      'stock.itemCard.paperReach',
      'كل المخازن ضمن نطاق الحساب الذي طبع الكارت',
      'All warehouses within the reach of the account that printed the card',
    ],
    [
      'stock.itemCard.notMoved',
      'لم يتحرك هذا الصنف في المخزن خلال هذه الفترة.',
      'This item did not move in the warehouse in this period.',
    ],
    [
      'stock.itemCard.neverMoved',
      'لم يتحرك هذا الصنف في المخزن.',
      'This item has not moved in the warehouse.',
    ],
    [
      'stock.itemCard.notMovedAnywhere',
      'لم يتحرك هذا الصنف خلال هذه الفترة في أي مخزن ضمن نطاقك وفي حدود الفرع المختار في الشريط العلوي.',
      'This item did not move in this period in a warehouse within your reach and the branch chosen in the top bar.',
    ],
    [
      'stock.itemCard.paperNotMoved',
      'لم يتحرك هذا الصنف في هذه المخازن خلال هذه الفترة.',
      'This item did not move in these warehouses in this period.',
    ],
    [
      'stock.itemCard.before',
      'حركات في الصفحات السابقة: {{count}}',
      'Movements on earlier pages: {{count}}',
    ],
    [
      'stock.itemCard.after',
      'حركات في الصفحات التالية: {{count}}',
      'Movements on later pages: {{count}}',
    ],
    ['stock.itemCard.sinceFirst', 'منذ أول حركة', 'From the first movement'],
    [
      'stock.itemCard.notFound',
      'تعذّر العثور على الصنف أو المخزن.',
      'The item or the warehouse could not be found.',
    ],
    ['stock.itemCard.itemNotFound', 'تعذّر العثور على الصنف.', 'The item could not be found.'],
    // A store's card (P5.W6b): the two ends of the days, and what an empty one says of the category.
    ['stock.warehouseCard.title', 'كارت مخزن', 'Warehouse card'],
    ['stock.warehouseCard.opening', 'أول المدة', 'Start of period'],
    ['stock.warehouseCard.closing', 'آخر المدة', 'End of period'],
    [
      'stock.warehouseCard.empty',
      'لم يتحرك أي صنف في هذا المخزن حتى نهاية هذه الفترة.',
      'No item has moved in this warehouse by the end of this period.',
    ],
    [
      'stock.warehouseCard.emptyCategory',
      'لم يتحرك أي صنف من هذا التصنيف في هذا المخزن حتى نهاية هذه الفترة.',
      'No item of this category has moved in this warehouse by the end of this period.',
    ],
    [
      'stock.warehouseCard.notFound',
      'تعذّر العثور على المخزن.',
      'The warehouse could not be found.',
    ],
    // The integrity report's (P5.W6b): who may run it, what a clean one says, and the two figures of a
    // difference, which a swap would turn round.
    ['stock.integrity.title', 'مطابقة الأرصدة', 'Stock integrity'],
    [
      'stock.integrity.readsOnly',
      'يعرض هذا التقرير الفروق ولا يصحّح شيئًا.',
      'This report shows differences and corrects nothing.',
    ],
    [
      'stock.integrity.wholeCompany',
      'لا يضيّق الفرع المختار في الشريط العلوي هذا التقرير.',
      'The branch chosen in the top bar does not narrow this report.',
    ],
    [
      'stock.integrity.orgOnly',
      'يتطلب هذا التقرير صلاحية عرض المخزون على مستوى الشركة كلها.',
      'This report needs the stock view permission for the whole company.',
    ],
    [
      'stock.integrity.clean',
      'كل الأرصدة مطابقة لحركاتها.',
      'Every balance matches its movements.',
    ],
    ['stock.integrity.none', 'لا توجد فروق.', 'No differences.'],
    [
      'stock.integrity.notOfOne',
      'لم يُجرَ هذا الفحص، لأنه لا يخص مخزنًا بعينه، ويُجرى عند مطابقة كل المخازن.',
      'This check did not run, because it is not of one warehouse. It runs when all warehouses are checked.',
    ],
    [
      'stock.integrity.tooLong',
      'استغرقت القراءة وقتًا أطول من المسموح.',
      'Reading took longer than allowed.',
    ],
    [
      'stock.integrity.oneWarehouse',
      'يمكن إجراء المطابقة لمخزن واحد.',
      'The check can be run for one warehouse.',
    ],
    ['stock.integrity.found', 'فروق', 'Differences'],
    ['stock.integrity.figureColumn', 'موضع الفرق', 'What differs'],
    ['stock.integrity.expected', 'المتوقع', 'Expected'],
    ['stock.integrity.actual', 'المسجّل', 'Recorded'],
    ['stock.integrity.itemGone', 'صنف غير موجود', 'An item that is not there'],
    ['stock.integrity.warehouseGone', 'مخزن غير موجود', 'A warehouse that is not there'],
    ['stock.integrity.check.balances', 'الأرصدة وحركاتها', 'Balances and their movements'],
    [
      'stock.integrity.check.documents',
      'المستندات المُرحَّلة وحركاتها',
      'Posted documents and their movements',
    ],
    [
      'stock.integrity.check.counters',
      'كميات البنود ومستنداتها',
      'Line quantities and their documents',
    ],
    ['stock.integrity.check.requests', 'طلبات لم تُغلق', 'Requests left open'],
    [
      'stock.integrity.checkIs.documents',
      'تُقارَن بنود المستندات المُرحَّلة بالحركات التي سجّلتها، ويُبحث عن كل حركة بلا مستند.',
      'The lines of posted documents are compared with the movements they recorded, and every movement without a document is looked for.',
    ],
    // An opening balance's, as the plan gives them (P5.W2).
    ['postingStatus.draft', 'مسودة', 'Draft'],
    ['postingStatus.posted', 'مُرحَّل', 'Posted'],
    ['postingStatus.cancelled', 'ملغى', 'Cancelled'],
    ['openingBalances.fields.asOfDate', 'تاريخ الجرد', 'Count date'],
    ['openingBalances.fields.preparedBy', 'أعدّه', 'Prepared by'],
    ['openingBalances.fields.postedBy', 'رحَّله', 'Posted by'],
    [
      'openingBalances.reasons.separationOfDuties',
      'من يكتب الرصيد الافتتاحي أو يعدّله لا يرحّله — يرحّله شخص آخر.',
      'Whoever writes or edits an opening balance does not post it: another person does.',
    ],
    // The cost may be left empty, so only the quantity holds a posting.
    [
      'openingBalances.lines.unitNow',
      'أصبحت وحدة هذا الصنف {{unit}} — يجب كتابة كميته من جديد قبل الترحيل، ومعها تكلفة الوحدة إن عُرفت.',
      'This item is now counted in {{unit}} — its quantity has to be written again before it is posted, and what one of it cost, if it is known.',
    ],
    [
      'openingBalances.editor.leaveOut',
      'لا تُدرج ما ورد على أمر شراء لم يُرحَّل إذن استلامه بعد، فترحيله يضيفه إلى الرصيد.',
      'Leave out what came on a purchase order whose goods receipt is not posted yet: posting it adds it to the balance.',
    ],
    // A goods receipt's, and those of what is still to come, as the plan gives them (P5.W3a).
    ['nav.goodsReceipts', 'أذون الاستلام', 'Goods receipts'],
    ['home.dueDeliveries', 'توريدات منتظرة إلى مخازنك', 'Deliveries due at your warehouses'],
    ['goodsReceipts.receivable.title', 'بانتظار التوريد', 'Lines due'],
    ['goodsReceipts.receivable.late', 'متأخر', 'Late'],
    ['goodsReceipts.receivable.ordered', 'المطلوب', 'Ordered'],
    ['goodsReceipts.receivable.received', 'المستلم', 'Received'],
    [
      'goodsReceipts.receivable.empty',
      'لا يوجد ما ينتظر توريده إلى مخازنك في حدود الفرع المختار في الشريط العلوي.',
      'Nothing is still to come to your warehouses within the branch chosen in the top bar.',
    ],
    [
      'goodsReceipts.receivable.emptyOrder',
      'لم يبقَ في أمر الشراء هذا ما ينتظر توريده إلى مخازنك في حدود الفرع المختار في الشريط العلوي.',
      'Nothing on this purchase order is still to come to your warehouses within the branch chosen in the top bar.',
    ],
    ['goodsReceipts.rejected', 'به مرفوض', 'Has refused goods'],
    [
      'goodsReceipts.fields.deliveryNoteNo',
      'رقم إذن تسليم المورد',
      'Supplier’s delivery-note number',
    ],
    ['goodsReceipts.lines.delivered', 'المُسلَّم من المورد', 'Delivered by the supplier'],
    ['goodsReceipts.lines.accepted', 'المقبول', 'Accepted'],
    ['goodsReceipts.lines.refused', 'المرفوض', 'Refused'],
    ['goodsReceipts.lines.toCome', 'المتبقي توريده', 'Still to come'],
    ['goodsReceipts.rejectionReasons.damaged', 'تالف', 'Damaged'],
    ['goodsReceipts.rejectionReasons.offSpec', 'مخالف للمواصفات', 'Off specification'],
    ['goodsReceipts.rejectionReasons.expired', 'منتهي الصلاحية', 'Expired'],
    ['goodsReceipts.rejectionReasons.surplus', 'زائد عن المطلوب', 'Surplus'],
    ['goodsReceipts.rejectionReasons.other', 'أخرى', 'Other'],
    [
      'goodsReceipts.notes.approver',
      'اعتمدت أمر الشراء هذا، فلا يجوز لك ترحيل إذن استلامه.',
      'You approved this purchase order, so you may not post its goods receipt.',
    ],
    [
      'goodsReceipts.reasons.notReceivable',
      'لم يعد يُستلم شيء على أمر الشراء هذا.',
      'Nothing is received on this purchase order any more.',
    ],
    ['goodsReceipts.attachments.title', 'مستندات التوريد', 'Delivery documents'],
    // What the three papers of the warehouses are titled, and who signs each (P5.W6a).
    ['paper.department.stores', 'المخازن', 'Warehouses'],
    ['goodsReceipts.paper.title', 'إذن استلام', 'Goods receipt'],
    ['goodsReceipts.paper.signature.postedBy', 'القائم بالترحيل', 'Posted by'],
    ['goodsReceipts.paper.signature.deliveredBy', 'القائم بالتسليم', 'Delivered by'],
    ['supplierReturns.paper.title', 'مرتجع مشتريات', 'Supplier return'],
    [
      'supplierReturns.paper.signature.supplier',
      'مندوب المورد المستلم',
      'Supplier’s representative who takes the goods',
    ],
    ['stockAdjustments.paper.title', 'تسوية مخزنية', 'Stock adjustment'],
    ['stockAdjustments.paper.signature.submittedBy', 'مقدِّم التسوية', 'Submitted by'],
    // And the copy of each once it is signed.
    ['goodsReceipts.signedCopy.title', 'إذن الاستلام الموقّع', 'Signed goods receipt'],
    ['supplierReturns.signedCopy.title', 'مرتجع المشتريات الموقّع', 'Signed supplier return'],
    ['stockAdjustments.signedCopy.title', 'التسوية المخزنية الموقّعة', 'Signed stock adjustment'],
    [
      'stockAdjustments.signedCopy.stale',
      'رُفعت هذه النسخة قبل آخر تقديم للتسوية، فقد لا تطابق ما قُدِّم بعدها.',
      'This copy was filed before the stock adjustment was last submitted, so it may not match what was submitted since.',
    ],
    // P5.W3b.
    ['goodsReceipts.receivable.record', 'تسجيل الاستلام', 'Record the receipt'],
    [
      'goodsReceipts.editor.startsFromOrder',
      'يبدأ إذن الاستلام من أمر شراء ومخزن',
      'A goods receipt starts from a purchase order and a warehouse',
    ],
    // What has arrived of an order and how it closed, as the plan gives them (P5.W5a).
    ['purchaseOrders.fields.supply', 'التوريد', 'Supply'],
    ['purchaseOrders.columns.supply', 'التوريد', 'Supply'],
    ['purchaseOrders.receiptStatus.notReceived', 'لم يصل منه شيء', 'Nothing has arrived'],
    ['purchaseOrders.receiptStatus.partiallyReceived', 'وصل جزء منه', 'Partly arrived'],
    // True of one received whole and of one ended short, so it never says "received in full".
    [
      'purchaseOrders.receiptStatus.fullyReceived',
      'لم يبقَ منه ما يُورَّد',
      'Nothing left to come',
    ],
    ['purchaseOrders.lines.received', 'المستلم: {{qty}}', 'Received: {{qty}}'],
    ['goodsReceipts.lines.toComeIs', 'المتبقي توريده: {{qty}}', 'Still to come: {{qty}}'],
    ['purchaseOrders.fields.closedAt', 'تاريخ الإغلاق', 'Closed on'],
    ['purchaseOrders.fields.closedBy', 'أنهاه', 'Ended by'],
    ['purchaseOrders.fields.closeReason', 'سبب الإنهاء', 'Reason for ending it'],
    [
      'purchaseOrders.closedByReceipt',
      'أُغلق باكتمال توريده',
      'Closed when its delivery was complete',
    ],
    // The figures under them do not change: once goods came, neither is what is still on order.
    [
      'purchaseOrders.lines.held',
      'نصيبه من الأمر الآن: {{qty}}',
      'Its part of the order now: {{qty}}',
    ],
    [
      'purchaseOrders.totals.remaining',
      'قيمة الأمر بعد الإلغاء قبل الضريبة',
      'Order value after the cancellation, before tax',
    ],
    [
      'purchaseOrders.receipts.none',
      'لا يوجد إذن استلام على أمر الشراء هذا بعد.',
      'No goods receipt on this purchase order yet.',
    ],
    // Of the receipts alone: the order's own failed read has other words.
    [
      'purchaseOrders.receipts.behind',
      'تعذّرت قراءة أذون الاستلام من جديد — ما يظهر هنا من آخر قراءة، وربما تغيّر بعدها.',
      'The goods receipts could not be read again — what shows here is from the last read, and may have changed since.',
    ],
    [
      'purchaseOrders.signedCopy.kept',
      'أُغلق أمر الشراء، فلا يمكن إزالة النسخة الموقّعة، ويمكن استبدالها.',
      'This order has closed, so its signed copy can no longer be removed; it can still be replaced.',
    ],
    ['purchaseRequests.fields.closedAt', 'تاريخ الإغلاق', 'Closed on'],
    // A condition and never a forecast: its reader may not see every order.
    [
      'purchaseRequests.dialogs.cancelRemainder.body',
      'يبقى المدرج في أوامر الشراء كما هو. خفِّض الكمية لتُبقي جزءًا من البند، أو امسح الخانة لتُبقيه كله. ويُغلق الطلب معه إذا لم يبقَ منه ما يُشترى، ولم يبقَ مفتوحًا أي أمر شراء يشمل شيئًا منه.',
      'What is on purchase orders stays. Lower a quantity to keep part of a line, or clear the box to keep it all. The request closes with it if nothing is then left to buy and no order that holds any of it is still open.',
    ],
    // A return's two kinds, and what became of the quantity on the order.
    ['supplierReturns.kinds.goods', 'إرجاع بضاعة إلى المورد', 'Goods sent back to the supplier'],
    [
      'supplierReturns.kinds.correction',
      'تصحيح خطأ في إدخال الاستلام',
      'Correction of a receipt typed wrong',
    ],
    [
      'supplierReturns.order.tookBack',
      'خُصمت الكمية مما استُلم على أمر الشراء.',
      'The quantity was taken off what the order received.',
    ],
    [
      'supplierReturns.order.unchanged',
      'لم يتغيّر ما استُلم على أمر الشراء.',
      'What the order received did not change.',
    ],
    ['supplierReturns.reasonCodes.damaged', 'تالف', 'Damaged'],
    ['supplierReturns.reasonCodes.offSpec', 'مخالف للمواصفات', 'Off specification'],
    ['supplierReturns.reasonCodes.expired', 'منتهي الصلاحية', 'Expired'],
    ['supplierReturns.reasonCodes.entryError', 'خطأ في إدخال الاستلام', 'Receipt typed wrong'],
    ['supplierReturns.reasonCodes.other', 'أخرى', 'Other'],
    // Why goods came back to the store, in the words of the movements' file (P6.W4a).
    ['stockReturns.reasonCodes.surplus', 'زائد عن الحاجة', 'Surplus'],
    ['stockReturns.reasonCodes.issuedInError', 'صُرف خطأً', 'Issued in error'],
    ['stockReturns.reasonCodes.defective', 'عيب في الصنف', 'Defective'],
    ['stockReturns.reasonCodes.other', 'أخرى', 'Other'],
    // How an order ends once goods came of it, and what its paper says of a cut (P5.W5b).
    ['purchaseOrders.acts.close', 'إنهاء أمر الشراء', 'End purchase order'],
    ['purchaseOrders.dialogs.close.title', 'إنهاء أمر الشراء', 'End the purchase order'],
    [
      'purchaseOrders.dialogs.close.body',
      'لن يصل المتبقي توريده. يُلغى ويعود إلى طلبات الشراء، ويُغلق أمر الشراء ولا يمكن إعادة فتحه.',
      'What is still to come will not arrive. It is cancelled and goes back to the purchase requests, and the order closes for good.',
    ],
    [
      'purchaseOrders.dialogs.close.issued',
      'صدر أمر الشراء هذا للمورد — اطبعه بعد إنهائه وأرسل إليه تلك النسخة، ففيها ما أُلغي.',
      'This order was issued to the supplier — once it is ended, print it and send them that copy, which says what was cancelled.',
    ],
    [
      'purchaseOrders.dialogs.close.landed',
      'هذا الإنهاء مسجَّل باسمك — راجع أمر الشراء في هذه الصفحة.',
      'This ending is recorded in your name — check the order on this page.',
    ],
    [
      'purchaseOrders.dialogs.close.overtaken',
      'لم يؤكد الخادم إنهاءك أمر الشراء هذا، وقد أنهاه مستخدم آخر.',
      'The server did not confirm your ending. Another user ended this order.',
    ],
    ['purchaseOrders.outcomes.closed', 'أُنهي أمر الشراء', 'Purchase order ended'],
    [
      'purchaseOrders.closedRequests',
      // Worded to hold for one request and for several.
      'ما يُلغى من نصيب طلب شراء سبق إغلاقه ({{numbers}}) لا يمكن شراؤه من جديد.',
      'What is cancelled for a purchase request that has closed already ({{numbers}}) cannot be ordered again.',
    ],
    [
      'purchaseOrders.dialogs.cancelRemainder.bodyClose',
      'تعود الكميات الملغاة إلى طلبات الشراء، ويبقى أمر الشراء قائمًا بإجمالياته المعتمدة. ولإلغاء كل المتبقي توريده استخدم «إنهاء أمر الشراء».',
      'What you cancel goes back to its purchase requests; the order and its approved totals stay. To cancel all that is still to come, end the order.',
    ],
    [
      'purchaseOrders.reasons.nothingLeftClose',
      'لم يبقَ في أمر الشراء ما يُورَّد إلا وحدة واحدة — استخدم «إنهاء أمر الشراء».',
      'One unit is all that is still to come on this order — end the order instead.',
    ],
    [
      'purchaseOrders.refusals.nothingLeftClose',
      'لن يبقى في أمر الشراء ما يُورَّد — استخدم «إنهاء أمر الشراء».',
      'This leaves nothing still to come on the order — end the order instead.',
    ],
    // Each says which act ends the order (P5 plan §16, criterion 8).
    [
      'purchaseOrders.reasons.nothingLeft',
      'لم يتبقَّ في أمر الشراء إلا وحدة واحدة — ألغِ أمر الشراء نفسه.',
      'One unit is left on this order — cancel the order itself.',
    ],
    [
      'purchaseOrders.refusals.nothingLeft',
      'لن يبقى في أمر الشراء شيء — ألغِ أمر الشراء نفسه.',
      'This leaves nothing on the order — cancel the order itself.',
    ],
    [
      'purchaseOrders.refusals.receiptPosted',
      'رُحِّل على أمر الشراء هذا إذن استلام — استخدم «إنهاء أمر الشراء».',
      'A goods receipt was posted on this order: end the order instead.',
    ],
    [
      'purchaseOrders.refusals.receiptNone',
      'لم يُرحَّل على أمر الشراء هذا إذن استلام — استخدم «إلغاء أمر الشراء».',
      'No goods receipt was posted on this order: cancel the order instead.',
    ],
    ['purchaseOrders.lines.left', 'بعد الإلغاء: {{qty}}', 'After the cancellation: {{qty}}'],
    // The supplier returns', and what a receipt says of its own (P5.W4a).
    ['nav.supplierReturns', 'مرتجعات المشتريات', 'Supplier returns'],
    ['goodsReceipts.lines.returned', 'المرتجع', 'Returned'],
    ['goodsReceipts.lines.value', 'قيمة المقبول قبل الضريبة', 'Value accepted before tax'],
    ['supplierReturns.columns.reasons', 'الأسباب', 'Reasons'],
    ['supplierReturns.fields.receipt', 'إذن الاستلام', 'Goods receipt'],
    ['supplierReturns.lines.qty', 'الكمية المرتجعة', 'Quantity returned'],
    ['supplierReturns.lines.returnable', 'المتاح للإرجاع', 'Left to return'],
    ['supplierReturns.lines.value', 'قيمة المرتجع قبل الضريبة', 'Value returned before tax'],
    [
      'supplierReturns.effects.comesAgain',
      'عند الترحيل تعود الكمية إلى المتبقي توريده على أمر الشراء.',
      'Once posted, the quantity is still to come on the purchase order again.',
    ],
    [
      'supplierReturns.effects.reopensOrder',
      'أُغلق أمر الشراء باكتمال توريده، فيُعاد فتحه عند الترحيل وتعود الكمية إلى المتبقي توريده عليه.',
      'The purchase order closed when its delivery was complete: posting this reopens it, and the quantity is still to come on it again.',
    ],
    [
      'supplierReturns.effects.backToRequests',
      'أُنهي أمر الشراء قبل اكتمال توريده، فيبقى مغلقًا وتعود الكمية عند الترحيل إلى طلبات الشراء.',
      'The purchase order was ended before all of it came: it stays closed, and once posted the quantity goes back to the purchase requests.',
    ],
    [
      'supplierReturns.effects.orderUnchanged',
      'أمر الشراء مغلق، فلا يتغير بهذا المرتجع ولا يُنتظر عليه توريد بديل.',
      'The purchase order is closed: this return does not change it, and nothing comes on it in its place.',
    ],
    [
      'supplierReturns.dialogs.post.body',
      'تُخصم كميات هذه البنود من رصيد المخزن لأنها تُعاد إلى المورد، ولا يمكن تعديل المرتجع بعد ترحيله أبدًا.',
      'These quantities are taken off the warehouse’s balance, as they go back to the supplier. A posted supplier return is never edited.',
    ],
    [
      'supplierReturns.dialogs.post.bodyCorrection',
      'تُخصم كميات هذه البنود من رصيد المخزن لأنها سُجِّلت خطأً في إذن الاستلام، ولا يعود شيء إلى المورد. ولا يمكن تعديل المرتجع بعد ترحيله أبدًا.',
      'These quantities are taken off the warehouse’s balance, as they were typed wrong on the goods receipt. Nothing goes back to the supplier. A posted supplier return is never edited.',
    ],
    [
      'supplierReturns.dialogs.post.nothingMoves',
      'لم يدخل أي من هذه البنود رصيد المخزن عند استلامه، فلا يتغير الرصيد. ولا يمكن تعديل المرتجع بعد ترحيله أبدًا.',
      'None of these lines entered the warehouse’s balance when received, so the balance does not change. A posted supplier return is never edited.',
    ],
    [
      'supplierReturns.dialogs.post.landed',
      'هذا الترحيل مسجَّل باسمك — راجع المرتجع في هذه الصفحة.',
      'This posting is recorded in your name — check the supplier return on this page.',
    ],
    [
      'supplierReturns.dialogs.post.overtaken',
      'لم يؤكد الخادم ترحيلك هذا المرتجع، وقد رحَّله مستخدم آخر.',
      'The server did not confirm your posting. Another user posted this supplier return.',
    ],
    [
      'supplierReturns.dialogs.cancel.landed',
      'هذا الإلغاء مسجَّل باسمك — راجع المرتجع في هذه الصفحة.',
      'This cancellation is recorded in your name — check the supplier return on this page.',
    ],
    [
      'supplierReturns.dialogs.cancel.overtaken',
      'لم يؤكد الخادم إلغاءك هذا المرتجع، وقد ألغاه مستخدم آخر.',
      'The server did not confirm your cancellation. Another user cancelled this supplier return.',
    ],
    ['supplierReturns.outcomes.posted', 'رُحِّل مرتجع المشتريات', 'Supplier return posted'],
    ['supplierReturns.outcomes.cancelled', 'أُلغي مرتجع المشتريات', 'Supplier return cancelled'],
    // A receipt's posting and the return written of it (P5.W4b).
    ['goodsReceipts.acts.post', 'ترحيل', 'Post'],
    ['goodsReceipts.acts.return', 'مرتجع إلى المورد', 'Return to supplier'],
    [
      'goodsReceipts.reasons.separationOfDuties',
      'اعتمدت أمر الشراء هذا، فلا يجوز لك ترحيل إذن استلامه.',
      'You approved this purchase order, so you may not post its goods receipt.',
    ],
    [
      'goodsReceipts.dialogs.post.body',
      'تُضاف الكميات المقبولة إلى رصيد المخزن وتُخصم من المتبقي توريده، ولا يمكن تعديل إذن الاستلام بعد ترحيله أبدًا — وما قُبل فيه خطأً يُصحَّح بمرتجع نوعه «تصحيح خطأ في إدخال الاستلام».',
      'The accepted quantities are added to the warehouse’s balance and taken off what is still to come. A posted goods receipt is never edited; a quantity accepted by mistake is corrected by a return of the kind “Correction of a receipt typed wrong”.',
    ],
    [
      'goodsReceipts.dialogs.post.nothingAccepted',
      'لم يُقبل شيء من هذا التوريد، فلا يتغير رصيد المخزن ولا المتبقي توريده. ولا يمكن تعديل إذن الاستلام بعد ترحيله أبدًا.',
      'Nothing of this delivery was accepted, so neither the warehouse’s balance nor what is still to come changes. A posted goods receipt is never edited.',
    ],
    [
      'goodsReceipts.dialogs.post.nothingKept',
      'لا يُحفظ رصيد للأصناف المقبولة في هذا التوريد، فلا يتغير رصيد المخزن، وتُخصم الكميات من المتبقي توريده. ولا يمكن تعديل إذن الاستلام بعد ترحيله أبدًا.',
      'No warehouse keeps the items accepted here, so the balance does not change. The quantities are taken off what is still to come. A posted goods receipt is never edited.',
    ],
    [
      'goodsReceipts.dialogs.post.landed',
      'هذا الترحيل مسجَّل باسمك — راجع إذن الاستلام في هذه الصفحة.',
      'This posting is recorded in your name — check the goods receipt on this page.',
    ],
    [
      'goodsReceipts.dialogs.post.overtaken',
      'لم يؤكد الخادم ترحيلك هذا الإذن، وقد رحَّله مستخدم آخر.',
      'The server did not confirm your posting. Another user posted this goods receipt.',
    ],
    ['goodsReceipts.outcomes.posted', 'رُحِّل إذن الاستلام', 'Goods receipt posted'],
    ['supplierReturns.updated', 'حُفظ مرتجع المشتريات', 'Supplier return saved'],
    [
      'supplierReturns.editor.nothingLeft',
      'لم يبقَ في إذن الاستلام هذا ما يمكن إرجاعه.',
      'Nothing on this goods receipt is left to return.',
    ],
    [
      'supplierReturns.editor.correctionIs',
      'لا تعود بهذا المرتجع بضاعة إلى المورد: يصحح ما كُتب في إذن الاستلام، وينقص رصيد المخزن بما أضافه الإذن من هذه الكمية.',
      'Nothing goes back to the supplier: this corrects what the goods receipt says, and the warehouse’s balance goes down by what the receipt added of this quantity.',
    ],
    [
      'supplierReturns.refusals.mixed',
      'لا يجتمع تصحيح إذن الاستلام وإرجاع البضاعة في مرتجع واحد.',
      'A correction of the receipt and goods sent back do not stand on one supplier return.',
    ],
  ])('%s', (key, arabic, english) => {
    expect(translate('ar', `administration.${key}`)).toBe(arabic);
    expect(translate('en', `administration.${key}`)).toBe(english);
  });

  it('name, for an item that has moved, the adjustment’s reason as its list does (P5.W2)', () => {
    for (const locale of LOCALES) {
      expect(translate(locale, 'administration.openingBalances.refusals.alreadyMoved')).toContain(
        translate(locale, 'administration.stockAdjustments.lineReasons.lateOpening'),
      );
    }
  });

  it('name, for goods refused in words of the writer’s own, the reason as its list does (P5.W3a)', () => {
    for (const locale of LOCALES) {
      expect(translate(locale, 'administration.goodsReceipts.lines.reasonWordsMissing')).toContain(
        translate(locale, 'administration.goodsReceipts.rejectionReasons.other'),
      );
    }
  });

  it('name, for goods that go back in words of the writer’s own, the reason as its list does (P5.W4a)', () => {
    for (const locale of LOCALES) {
      expect(
        translate(locale, 'administration.supplierReturns.lines.reasonWordsMissing'),
      ).toContain(translate(locale, 'administration.supplierReturns.reasonCodes.other'));
    }
  });

  it('name, for what was accepted by mistake, the kind of return that corrects it as its form does (P5.W4b)', () => {
    for (const locale of LOCALES) {
      expect(translate(locale, 'administration.goodsReceipts.dialogs.post.body')).toContain(
        translate(locale, 'administration.supplierReturns.kinds.correction'),
      );
    }
  });

  it('name, where they send the reader to the act that ends an order, that act by its own title (P5.W5b)', () => {
    const say = (key: string): string => translate('ar', `administration.purchaseOrders.${key}`);
    for (const key of [
      'dialogs.cancelRemainder.bodyClose',
      'reasons.nothingLeftClose',
      'refusals.nothingLeftClose',
      'refusals.receiptPosted',
    ]) {
      expect(say(key), key).toContain(`«${say('acts.close')}»`);
    }
    expect(say('refusals.receiptNone')).toContain(`«${say('acts.cancel')}»`);
    expect(say('dialogs.close.title')).toBe(say('acts.close'));
  });

  it('name, for more than was to come, the reason as its list does, and the lines due by their title (P5.W3b)', () => {
    for (const locale of LOCALES) {
      const say = (key: string): string => translate(locale, `administration.goodsReceipts.${key}`);
      expect(say('lines.surplus')).toContain(say('rejectionReasons.surplus'));
      for (const key of ['empty.noneCreate', 'refusals.otherWarehouse']) {
        expect(say(key), key).toContain(say('receivable.title'));
      }
    }
  });

  it('name the department that asked, beside whoever took the goods, as the movements’ file does (P6.W3a)', () => {
    expect(translate('en', 'administration.stockIssues.fields.department')).toBe(
      'Asking department',
    );
    expect(translate('ar', 'administration.stockIssues.fields.department')).toBe('الإدارة الطالبة');
  });

  it('name, of an issue and of a request ended with some of it ungiven, each act by whoever does it (P6.W5a)', () => {
    const said = (key: string): string[] =>
      LOCALES.map((locale) => translate(locale, `administration.${key}`));
    // A department wants no more of it, or its store cannot give it: the two must not change places.
    expect(said('materialRequests.acts.cancelRemainder.department')).toEqual([
      'Cancel what is left to issue',
      'إلغاء المتبقي للصرف',
    ]);
    expect(said('materialRequests.acts.cancelRemainder.keeper')).toEqual([
      'The rest cannot be issued',
      'تعذّر صرف المتبقي',
    ]);
    // It names a state, so «not done» is said of its recording.
    expect(said('materialRequests.dialogs.cancelRemainder.keeperAct')).toEqual([
      'Recording that the rest cannot be issued',
      'تسجيل تعذّر صرف المتبقي',
    ]);
    // What the posting does to the balance, and by what goods come back.
    expect(translate('ar', 'administration.stockIssues.dialogs.post.body')).toMatch(
      /تُخصم.*من رصيد المخزن.*بمرتجع صرف/u,
    );
    expect(translate('en', 'administration.stockIssues.dialogs.post.body')).toMatch(
      /taken off.*stock return/u,
    );
    // The home's count says what the stock's filter calls these balances.
    expect(said('home.lowStock')).toEqual([
      'Balances at or below minimum',
      'أرصدة بلغت الحد الأدنى',
    ]);
  });

  it('name the two returns apart, and each of a stock return’s people and departments (P6.W4a)', () => {
    const said = (key: string): string[] =>
      LOCALES.map((locale) => translate(locale, `administration.${key}`));
    expect(said('nav.stockReturns')).toEqual(['Stock returns', 'مرتجعات الصرف']);
    expect(said('nav.supplierReturns')).toEqual(['Supplier returns', 'مرتجعات المشتريات']);
    // Whose consumption it was is the issue's asking department; these two are of whoever brought it back.
    expect(said('stockReturns.fields.returnedBy')).toEqual(['Returned by', 'من أعاد الأصناف']);
    expect(said('stockReturns.fields.returnedByDepartment')).toEqual([
      'Returner’s department',
      'إدارة من أعاد الأصناف',
    ]);
    expect(said('stockReturns.conditions.good')).toEqual(['Good', 'سليم']);
    expect(said('stockReturns.conditions.damaged')).toEqual(['Damaged', 'تالف']);
  });

  it('call a return of an issue’s goods, where it is begun, by where they go back to (P6.W4b)', () => {
    const begins = LOCALES.map((locale) =>
      translate(locale, 'administration.stockIssues.acts.return'),
    );
    expect(begins).toEqual(['Return to warehouse', 'مرتجع إلى المخزن']);
    // A receipt's own returns its goods to whoever supplied them.
    expect(begins).not.toContain(translate('ar', 'administration.goodsReceipts.acts.return'));
    for (const locale of LOCALES) {
      // The form starts from an issue as the register says one is: posted.
      expect(
        translate(locale, 'administration.stockReturns.editor.startsFromIssue').toLowerCase(),
        locale,
      ).toContain(translate(locale, 'administration.postingStatus.posted').toLowerCase());
    }
  });

  it('say of damaged goods, before the posting and after it, what takes them off the balance by its own name (P6.W4a)', () => {
    for (const key of ['damagedOnHand', 'dialogs.post.damaged']) {
      expect(translate('ar', `administration.stockReturns.${key}`), key).toContain(
        translate('ar', 'administration.stock.kind.writeOff'),
      );
      expect(translate('en', `administration.stockReturns.${key}`).toLowerCase(), key).toContain(
        translate('en', 'administration.stock.kind.writeOff').toLowerCase(),
      );
    }
  });

  it('name, of an item’s card, the box that is left empty for its whole history (P5.W6b)', () => {
    expect(translate('ar', 'administration.stock.itemCard.fromStart')).toContain(
      `«${translate('ar', 'administration.stock.movements.filters.from')}»`,
    );
    expect(translate('en', 'administration.stock.itemCard.fromStart')).toContain(
      `Leave ${translate('en', 'administration.stock.movements.filters.from')} empty`,
    );
  });

  it('say, of a receipt or a return of either kind out of reach, that the top bar’s branch may be why (P5.W3a, P5.W4a, P6.W4a)', () => {
    for (const [locale, permission, topBar] of [
      ['ar', /صلاحيتك/u, 'الفرع المختار في الشريط العلوي'],
      ['en', /your permission/iu, 'the branch chosen in the top bar'],
    ] as const) {
      // The server narrows the reader's reach to that branch, and does not say which of the two it was.
      for (const key of [
        'goodsReceipts.reasons.outOfReach',
        'goodsReceipts.notes.sameNoteClosed',
        'goodsReceipts.notes.sameNoteDraftClosed',
        'supplierReturns.reasons.outOfReach',
        'stockIssues.reasons.outOfReach',
        'stockReturns.reasons.outOfReach',
      ]) {
        const words = translate(locale, `administration.${key}`);
        expect(words, key).toMatch(permission);
        expect(words, key).toContain(topBar);
      }
    }
  });
});

describe('every literal key the module’s screens use exists in both locales', () => {
  const keys = usedKeys();

  it('finds the keys to check (the scan itself must not silently match nothing)', () => {
    expect(keys.length).toBeGreaterThan(100);
    // A key reached only through a ternary is found too.
    expect(keys).toEqual(
      expect.arrayContaining(['administration.status.active', 'administration.status.inactive']),
    );
    // And a key written from its file's common start (the purchase-request screens, P2.W1).
    expect(keys).toEqual(
      expect.arrayContaining([
        'administration.purchaseRequests.dialogs.decide.title',
        'administration.purchaseRequests.editor.newTitle',
        'administration.purchaseRequests.refusals.noLines',
      ]),
    );
  });

  for (const locale of LOCALES) {
    it(`resolves all of them — ${locale}`, () => {
      expect(
        keys.filter((key) => translate(locale, key) === key),
        `untranslated in ${locale}`,
      ).toEqual([]);
    });
  }

  it('leaves the same blanks to fill in both — no sentence loses a figure or a name in one', () => {
    const blanks = (locale: Locale, key: string): string[] =>
      [...new Set(translate(locale, key).match(/\{\{\w+\}\}/gu) ?? [])].sort();
    const asked = [...keys, ...VOCABULARIES.flatMap((vocabulary) => vocabulary.keys)];
    expect(asked.filter((key) => blanks('ar', key).length > 0).length).toBeGreaterThan(50);
    expect(asked.filter((key) => blanks('ar', key).join() !== blanks('en', key).join())).toEqual(
      [],
    );
  });

  it('words the Arabic in Arabic — no Arabic label is the English one', () => {
    const same = keys.filter(
      (key) =>
        translate('ar', key) === translate('en', key) && /[A-Za-z]{3}/u.test(translate('en', key)),
    );
    expect(same).toEqual([]);
  });
});
