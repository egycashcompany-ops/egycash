// The state machine of a document that posts once (P5 plan §7.2): the goods receipt, the supplier
// return and the opening balance. PURE: no database, no clock, no request.
//
//   — → draft ──post──▶ posted
//         │
//         └──cancel──▶ cancelled
//
// Nothing leaves `posted`: what a posting moved is corrected by a later document, never undone (ADR-050
// decision 5). A draft has told nobody and holds nothing, so its cancel asks no reason. The three rows
// run under the one key that writes the document, which each document names. An adjustment waits for an
// approval, so it has a machine of its own.
import { type AdministrationPostingStatus } from '@ecms/contracts';
import { type TransitionTable } from './lifecycle';

/** The table's actions: the dispatch keys, the audit mapping (design §10.2). */
export type PostingTransitionAction = 'create' | 'post' | 'cancel';

/** The three rows of a document whose lines are written, posted and cancelled under `key`. */
export const postingTransitions = (
  key: string,
): TransitionTable<AdministrationPostingStatus, PostingTransitionAction> => [
  { action: 'create', from: null, to: 'draft', permission: key },
  // Numbers the document, moves the goods and settles what it cites, in one transaction (§7.7).
  { action: 'post', from: 'draft', to: 'posted', permission: key, stamps: 'posted' },
  { action: 'cancel', from: 'draft', to: 'cancelled', permission: key, stamps: 'cancelled' },
];
