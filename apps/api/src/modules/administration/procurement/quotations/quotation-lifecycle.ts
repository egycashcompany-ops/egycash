// The quotation's state machine (design §5.5; P3 plan §7.2) — PURE: no database, no clock, no
// request.
//
//   — → received ──withdraw──▶ withdrawn
//          │
//          ├──select─────▶ selected       the RFQ's award (P3.6)
//          └──notSelect──▶ notSelected    the RFQ's award, or its cancel
//
// The last two are system rows: nobody settles one quotation, the end of its RFQ settles them all in
// the same transaction. Whether an offer has expired is no status. It is read from its validity date
// each time, so nothing has to run at midnight.
import {
  QUOTATION_EDITABLE,
  type AdministrationQuotationAction,
  type AdministrationQuotationStatus,
} from '@ecms/contracts';
import { statusesWhere, type ActDef, type TransitionTable } from '../../shared/lifecycle';

/** The table's actions: the dispatch keys, the audit mapping (design §10.2). */
export type QuotationTransitionAction = 'record' | 'withdraw' | 'select' | 'notSelect';

/** A quotation has no key of its own: whoever edits its RFQ records and withdraws. */
const EDIT = 'administrationRfq.edit';

/** P3 plan §7.2's rows, in its order. */
export const QUOTATION_TRANSITIONS: TransitionTable<
  AdministrationQuotationStatus,
  QuotationTransitionAction
> = [
  // Q1. From the supplier's paper, already uploaded.
  { action: 'record', from: null, to: 'received', permission: EDIT },
  // Q2. It no longer stands, for the reason given; its supplier may be recorded again.
  {
    action: 'withdraw',
    from: 'received',
    to: 'withdrawn',
    permission: EDIT,
    stamps: 'withdrawn',
    requiresReason: true,
  },
  // Q3. The award chose at least one of its lines.
  { action: 'select', from: 'received', to: 'selected', permission: null, system: true },
  // Q4. The award chose none of its lines, or the RFQ was cancelled.
  { action: 'notSelect', from: 'received', to: 'notSelected', permission: null, system: true },
];

/**
 * The acts a quotation may offer (P3 plan §4.4), each from the statuses its write starts from. The
 * RFQ's own status decides too, which the record's actions ask beside this.
 */
export const QUOTATION_ACTS: readonly ActDef<
  AdministrationQuotationStatus,
  AdministrationQuotationAction
>[] = [
  { key: 'edit', from: statusesWhere(QUOTATION_EDITABLE) },
  { key: 'replaceFile', from: statusesWhere(QUOTATION_EDITABLE) },
  { key: 'withdraw', from: statusesWhere(QUOTATION_EDITABLE) },
];

/** The key each act of the quotation runs under. */
export const QUOTATION_ACT_KEYS: Readonly<Record<AdministrationQuotationAction, string>> = {
  edit: EDIT,
  replaceFile: EDIT,
  withdraw: EDIT,
};

/**
 * Whether an offer valid until `validUntil` (a Cairo date, stored at UTC midnight) has expired on
 * `cairoDay`, 'YYYY-MM-DD': from the day after, so it holds all of its last day.
 */
export const isExpired = (validUntil: Date, cairoDay: string): boolean =>
  validUntil.toISOString().slice(0, 10) < cairoDay;
