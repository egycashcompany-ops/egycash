// How the RFQ screens read a request for quotation (P3 plan §7, §9.4): pure, so a spec proves each
// rule without a browser, after `lib/purchase-request-view.ts`.
//
//   • THE ACTS COME FROM THE RECORD (design §13.4 rule 1): one button per act the server lists in
//     `availableActions`, enabled or disabled with its reason. The only choice made here is which
//     acts THESE screens can run: one the server lists and no screen has a dialog for — a
//     quotation's, until the quotations come — draws no button, so the API may list it first.
//   • A CANCEL ASKS ITS REASON BY THE STATUS (P3 plan §7.1): from the issue on. A purchase request
//     asks by its number, which is another rule (`cancelNeedsReason`).
//   • A DRAFT IS FILED ON ITS CREATOR'S OWN BRANCH (OD-22 A), so the top bar's choice of another
//     branch holds the create back, in words, before anything is picked. The web knows the
//     account's home branch, the server the branch of the buyer's department: where the two differ
//     the server's answer stands, and its refusal is worded (`lib/refusals.ts`).
//   • AN OPEN RECORD READS ITSELF AGAIN WHEN THE RESPONSE TIME COMES: `beforeDue` is judged when
//     the record is read, nothing is written at that time, so no signal says it has come.
import {
  ADMINISTRATION_RFQ_MAX_SOURCES,
  type AdministrationAvailableActionDto,
  type AdministrationRfqAction,
  type AdministrationRfqActionReason,
  type AdministrationRfqDetailDto,
  type AdministrationRfqStatus,
} from '@ecms/contracts';
import { type Tone } from '../../../shared/ui/Badge';

// ── Words and tones ─────────────────────────────────────────────────────────

/** Each status's pill. An issued RFQ is still on its way to an award, so it is not green yet. */
export const RFQ_STATUS_TONE: Readonly<Record<AdministrationRfqStatus, Tone>> = {
  draft: 'neutral',
  issued: 'info',
  evaluating: 'brand',
  awarded: 'success',
  cancelled: 'neutral',
};

/**
 * The word an RFQ without a number goes by: «مسودة» / "Draft" while it is one, and «بلا رقم» / "No
 * number" once it was cancelled as a draft, whose pill already says «ملغى».
 */
export const rfqUnnumberedKey = (status: AdministrationRfqStatus): string =>
  status === 'draft' ? 'administration.rfqs.unnumbered' : 'administration.rfqs.noNumber';

/** Whether cancelling asks a reason: from the issue on. The server still decides. */
export const rfqNeedsReason = (status: AdministrationRfqStatus): boolean =>
  status === 'issued' || status === 'evaluating';

// ── The acts ────────────────────────────────────────────────────────────────

/** The acts the RFQ screens can run, in the order they are drawn. */
export const RFQ_RECORD_ACTS = [
  'edit',
  'issue',
  'closeBidding',
  'cancel',
] as const satisfies readonly AdministrationRfqAction[];

/** A listed act these screens have a way to run. */
export type RfqAct = AdministrationAvailableActionDto & { key: (typeof RFQ_RECORD_ACTS)[number] };

/** The record's buttons: what the server listed, of the acts drawn here, in their order. */
export const rfqActs = (rfq: Pick<AdministrationRfqDetailDto, 'availableActions'>): RfqAct[] =>
  RFQ_RECORD_ACTS.flatMap((key) =>
    rfq.availableActions.flatMap((act) => (act.key === key ? [{ ...act, key }] : [])),
  );

// ── Creating a draft ────────────────────────────────────────────────────────

/**
 * Whether the top bar's branch holds a create back: only when another branch than the account's
 * own is chosen. An account with no home branch is not held back here; the server answers it.
 */
export const branchHoldsBackCreate = (
  activeBranch: string | null,
  homeBranch: string | null,
): boolean => activeBranch !== null && homeBranch !== null && activeBranch !== homeBranch;

/** Whether an RFQ would cite more purchase-request lines than one takes. */
export const tooManySources = (count: number): boolean => count > ADMINISTRATION_RFQ_MAX_SOURCES;

// ── The response time ───────────────────────────────────────────────────────

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;

const BEFORE_DUE = 'beforeDue' satisfies AdministrationRfqActionReason;

/** The response time a listed close of the bidding still waits for, as an instant; else null. */
const awaitedDue = (
  rfq: Pick<AdministrationRfqDetailDto, 'availableActions' | 'responseDueAt'> | undefined,
): number | null => {
  const waits = rfq?.availableActions.some(
    (act) => act.key === 'closeBidding' && !act.enabled && act.reason === BEFORE_DUE,
  );
  const due = waits === true && rfq?.responseDueAt ? Date.parse(rfq.responseDueAt) : Number.NaN;
  return Number.isNaN(due) ? null : due;
};

/**
 * How long an open record waits before it reads itself again, or false for not at all: until the
 * response time while the bidding's close waits for it, never under a minute — a reader's clock may
 * run ahead of the server's — nor over an hour, and nothing once the act is enabled or gone.
 */
export const dueRecheckDelay = (
  rfq: Pick<AdministrationRfqDetailDto, 'availableActions' | 'responseDueAt'> | undefined,
  now: number,
): number | false => {
  const due = awaitedDue(rfq);
  return due === null ? false : Math.min(HOUR_MS, Math.max(MINUTE_MS, due - now));
};

/**
 * Whether the response time came while the tab was hidden: a hidden tab asks for nothing, so the
 * record is read as the reader comes back to it.
 */
export const dueCameUnread = (
  rfq: Pick<AdministrationRfqDetailDto, 'availableActions' | 'responseDueAt'> | undefined,
  now: number,
): boolean => {
  const due = awaitedDue(rfq);
  return due !== null && due <= now;
};
