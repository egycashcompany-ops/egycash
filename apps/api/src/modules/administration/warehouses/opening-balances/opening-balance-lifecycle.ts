// The opening balance's state machine (P5 plan §7.2) — PURE: no database, no clock, no request. Its table
// is that of every document that posts once (`shared/posting-lifecycle.ts`), under the one key that
// writes it, posts it and cancels it.
import {
  POSTING_CONTENT_EDITABLE,
  type AdministrationOpeningBalanceAction,
  type AdministrationPostingStatus,
} from '@ecms/contracts';
import { statusesWhere, type ActDef } from '../../shared/lifecycle';
import { postingTransitions } from '../../shared/posting-lifecycle';

/** Held at the company's level alone (`shared/org-authority.ts`). */
export const OPEN = 'administrationStock.openBalance';

export const OPENING_BALANCE_TRANSITIONS = postingTransitions(OPEN);

/** The acts a record may offer (P5 plan §4.4), each with the guard set its write starts from. */
export const OPENING_BALANCE_ACTS: readonly ActDef<
  AdministrationPostingStatus,
  AdministrationOpeningBalanceAction
>[] = [
  { key: 'edit', from: statusesWhere(POSTING_CONTENT_EDITABLE) },
  { key: 'post', from: statusesWhere(POSTING_CONTENT_EDITABLE) },
  { key: 'cancel', from: statusesWhere(POSTING_CONTENT_EDITABLE) },
];
