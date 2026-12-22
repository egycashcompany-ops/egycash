// The RFQ's state machine (design §5.5; P3 plan §7.1) — PURE: no database, no clock, no request.
// The whole table ships at once (P3.2), its seven rows and their keys, so every slice after it
// reads one table; an act of a record joins `RFQ_ACTS` with the slice that ships its route.
//
//   — → draft ──issue──▶ issued ──closeBidding──▶ evaluating ──award──▶ awarded
//         │                 │                         │
//         └──cancel────▶ cancelled ◀──────────────────┘
//
// An RFQ is on no approval chain (design §4.2.4, step 9): its money is decided on the purchase
// order. RF6 and RF7 came with the issue (P3.3), so no issued RFQ is ever without a way out.
import {
  RFQ_AWARDABLE,
  RFQ_CANCELLABLE,
  RFQ_CONTENT_EDITABLE,
  RFQ_TAKES_QUOTATIONS,
  RFQ_TAKES_SIGNED_COPY,
  type AdministrationRfqAction,
  type AdministrationRfqStatus,
} from '@ecms/contracts';
import { statusesWhere, type ActDef, type TransitionTable } from '../../shared/lifecycle';

/** The table's actions: the dispatch keys, the audit mapping (design §10.2). */
export type RfqTransitionAction = 'create' | 'issue' | 'closeBidding' | 'award' | 'cancel';

const CREATE = 'administrationRfq.create';
const EDIT = 'administrationRfq.edit';
/** Never held beside the procurement policy's (OD-21): who sets the minimums does not choose. */
const AWARD = 'administrationRfq.award';

/** Design §5.5's rows, in its order. */
export const RFQ_TRANSITIONS: TransitionTable<AdministrationRfqStatus, RfqTransitionAction> = [
  // RF1. From chosen lines of approved purchase requests (OD-27 A).
  { action: 'create', from: null, to: 'draft', permission: CREATE },
  // RF2. Numbered and sent to the suppliers; its content is fixed from here.
  { action: 'issue', from: 'draft', to: 'issued', permission: CREATE, stamps: 'issued' },
  // RF3. The response time is over: the offers are compared.
  {
    action: 'closeBidding',
    from: 'issued',
    to: 'evaluating',
    permission: EDIT,
    stamps: 'biddingClosed',
  },
  // RF4. Line by line (OD-24 A). A justification and a shortfall's reason are asked by rule, not by
  // the row (P3 plan §7.5).
  { action: 'award', from: 'evaluating', to: 'awarded', permission: AWARD, stamps: 'awarded' },
  // RF5–RF7. A draft tells nobody and needs no reason; what the suppliers were sent does.
  { action: 'cancel', from: 'draft', to: 'cancelled', permission: EDIT, stamps: 'cancelled' },
  {
    action: 'cancel',
    from: 'issued',
    to: 'cancelled',
    permission: EDIT,
    stamps: 'cancelled',
    requiresReason: true,
  },
  {
    action: 'cancel',
    from: 'evaluating',
    to: 'cancelled',
    permission: EDIT,
    stamps: 'cancelled',
    requiresReason: true,
  },
];

/** The acts a record may offer (P3 plan §4.4), each with the guard set its write starts from. */
export const RFQ_ACTS: readonly ActDef<AdministrationRfqStatus, AdministrationRfqAction>[] = [
  { key: 'edit', from: statusesWhere(RFQ_CONTENT_EDITABLE) },
  { key: 'issue', from: statusesWhere(RFQ_CONTENT_EDITABLE) },
  { key: 'recordQuotation', from: statusesWhere(RFQ_TAKES_QUOTATIONS) },
  { key: 'closeBidding', from: statusesWhere(RFQ_TAKES_QUOTATIONS) },
  { key: 'award', from: statusesWhere(RFQ_AWARDABLE) },
  { key: 'cancel', from: statusesWhere(RFQ_CANCELLABLE) },
  { key: 'signedCopy', from: statusesWhere(RFQ_TAKES_SIGNED_COPY) },
];

/** The key each act of the record runs under. */
export const RFQ_ACT_KEYS: Readonly<Record<AdministrationRfqAction, string>> = {
  edit: EDIT,
  issue: CREATE,
  recordQuotation: EDIT,
  closeBidding: EDIT,
  award: AWARD,
  cancel: EDIT,
  signedCopy: AWARD,
};
