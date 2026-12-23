// How the RFQ screens read a request for quotation (P3 plan §7, §9.4): pure, so a spec proves each
// rule without a browser, after `lib/purchase-request-view.ts`.
//
//   • THE ACTS COME FROM THE RECORD (design §13.4 rule 1): one button per act the server lists in
//     `availableActions`, enabled or disabled with its reason. The only choice made here is which
//     acts are buttons of the RECORD'S HEADER, in the server's own order (`ADMINISTRATION_RFQ_ACTIONS`):
//     every act but `signedCopy`, which its own card draws beside the file it is about.
//   • A CANCEL ASKS ITS REASON BY THE STATUS (P3 plan §7.1): from the issue on. A purchase request
//     asks by its number, which is another rule (`cancelNeedsReason`).
//   • A DRAFT IS FILED ON ITS CREATOR'S OWN BRANCH (OD-22 A), so the top bar's choice of another
//     branch holds the create back, in words, before anything is picked. The web knows the
//     account's home branch, the server the branch of the buyer's department: where the two differ
//     the server's answer stands, and its refusal is worded (`lib/refusals.ts`).
//   • AN OPEN RECORD READS ITSELF AGAIN WHEN THE RESPONSE TIME COMES: `beforeDue` is judged when
//     the record is read, nothing is written at that time, so no signal says it has come.
//   • WHAT AN OFFER IS WORTH IS THE SERVER'S (P3.W2; P3 plan §7.5, §7.6): the comparison says which
//     offer is the lowest, which quotation is valid and why another is not. The rules here only choose
//     what the award dialog opens with, sum what is chosen — in piasters, as the server does — and say
//     which reasons that choice asks for; `judgeAward` judges it again.
import {
  ADMINISTRATION_RFQ_MAX_SOURCES,
  QUOTATION_LIVE,
  sumMinorUnits,
  toMinorUnits,
  type AdministrationAvailableActionDto,
  type AdministrationQuotationBand,
  type AdministrationQuotationDto,
  type AdministrationQuotationStatus,
  type AdministrationRfqAction,
  type AdministrationRfqActionReason,
  type AdministrationRfqComparisonDto,
  type AdministrationRfqComparisonLineDto,
  type AdministrationRfqComparisonQuotationDto,
  type AdministrationRfqDetailDto,
  type AdministrationRfqOfferDto,
  type AdministrationRfqStatus,
  type AwardAdministrationRfq,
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

/** The acts the record's header draws, in the order the server lists them. */
export const RFQ_RECORD_ACTS = [
  'edit',
  'issue',
  'recordQuotation',
  'closeBidding',
  'award',
  'cancel',
] as const satisfies readonly AdministrationRfqAction[];

/** A listed act the header has a button for. */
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

// ── The quotations — «عروض الأسعار» (P3.W2) ──────────────────────────────────

/** Each quotation's pill: green for the one the award chose, and nothing to act on once settled. */
export const QUOTATION_STATUS_TONE: Readonly<Record<AdministrationQuotationStatus, Tone>> = {
  received: 'info',
  selected: 'success',
  notSelected: 'neutral',
  withdrawn: 'neutral',
};

/** How many quotations stand, and how many were withdrawn. */
export const quotationCounts = (
  quotations: readonly Pick<AdministrationQuotationDto, 'status'>[],
): { recorded: number; withdrawn: number } => {
  const recorded = quotations.filter(({ status }) => QUOTATION_LIVE[status]).length;
  return { recorded, withdrawn: quotations.length - recorded };
};

/** The suppliers who already have a quotation that stands: each has one of them on an RFQ. */
export const quotedSuppliers = (
  quotations: readonly Pick<AdministrationQuotationDto, 'status' | 'supplier'>[],
): ReadonlySet<string> =>
  new Set(
    quotations.flatMap(({ status, supplier }) =>
      QUOTATION_LIVE[status] ? [supplier.supplierId] : [],
    ),
  );

/** Whether a file's scan answered between two reads of the same quotations. */
export const scanAnswered = (
  before: readonly Pick<AdministrationQuotationDto, 'id' | 'quotationFile'>[] | undefined,
  after: readonly Pick<AdministrationQuotationDto, 'id' | 'quotationFile'>[],
): boolean =>
  after.some(({ id, quotationFile }) =>
    before?.some(
      (was) =>
        was.id === id &&
        was.quotationFile.fileId === quotationFile.fileId &&
        was.quotationFile.scanStatus !== quotationFile.scanStatus,
    ),
  );

// ── The comparison — «مقارنة العروض» (P3.W2) ─────────────────────────────────

/** Why a quotation is not valid, each a flag of its offers. */
const INVALID_MARKS = ['expired', 'fileBlocked', 'fileUnavailable', 'supplierInactive'] as const;

/** Every mark an offer may bear, in the order they are drawn. */
export const OFFER_MARKS = ['awarded', 'lowest', 'partial', ...INVALID_MARKS] as const;
export type OfferMark = (typeof OFFER_MARKS)[number];

/** Each mark's badge: the award's green, the lowest price told apart from it. */
export const OFFER_MARK_TONE: Readonly<Record<OfferMark, Tone>> = {
  awarded: 'success',
  lowest: 'info',
  partial: 'warning',
  expired: 'warning',
  fileBlocked: 'danger',
  fileUnavailable: 'neutral',
  supplierInactive: 'neutral',
};

/** The marks one offer bears; a blocked file that was then archived bears both of its two. */
export const offerMarks = (offer: Pick<AdministrationRfqOfferDto, OfferMark>): OfferMark[] =>
  OFFER_MARKS.filter((mark) => offer[mark]);

/**
 * Why a quotation is not valid, read from any of its offers: `valid` sits on the quotation and its
 * reasons on each offer, and a quotation has one line at least. An award made before P3.7 stored
 * none, so nothing is known of it but its expiry, and nothing is guessed.
 */
export const invalidReasons = (
  quotation: Pick<AdministrationRfqComparisonQuotationDto, 'quotationId'>,
  comparison: Pick<AdministrationRfqComparisonDto, 'lines'>,
): (typeof INVALID_MARKS)[number][] => {
  const offer = comparison.lines
    .flatMap((line) => line.offers)
    .find((one) => one.quotationId === quotation.quotationId);
  return offer === undefined ? [] : INVALID_MARKS.filter((mark) => offer[mark]);
};

/** The least the policy asks of any award. Its minimums need not rise with the value. */
export const smallestMinimum = (bands: readonly AdministrationQuotationBand[]): number =>
  Math.min(...bands.map((band) => band.minimumQuotations));

/** Whether the minimum depends on what the award comes to. */
export const minimumsDiffer = (bands: readonly AdministrationQuotationBand[]): boolean =>
  new Set(bands.map((band) => band.minimumQuotations)).size > 1;

// ── The award — «الترسية» (P3.W2) ────────────────────────────────────────────

/** What is chosen on each line: a quotation, null for left out, and nothing until it is answered. */
export type AwardChoices = Readonly<Record<string, string | null | undefined>>;

/** What the dialog opens with on a line: its lowest valid offer, or why it chooses none. */
export type DefaultPick =
  | { kind: 'lowest'; quotationId: string }
  | { kind: 'tie' }
  | { kind: 'lowestUnusable' }
  | { kind: 'noValid' };

type ValidityOf = readonly Pick<AdministrationRfqComparisonQuotationDto, 'quotationId' | 'valid'>[];

const validOffers = (
  line: Pick<AdministrationRfqComparisonLineDto, 'offers'>,
  quotations: ValidityOf,
): AdministrationRfqOfferDto[] => {
  const valid = new Set(quotations.flatMap((one) => (one.valid === true ? [one.quotationId] : [])));
  return line.offers.filter((offer) => valid.has(offer.quotationId));
};

/**
 * The one offer that is both the lowest and of a valid quotation, when there is one. `lowest` marks
 * an offer whether its quotation is valid or not, so the lowest may be one nobody can choose; and
 * two valid ones may tie, which is a person's to settle.
 */
export const defaultPick = (
  line: Pick<AdministrationRfqComparisonLineDto, 'offers'>,
  quotations: ValidityOf,
): DefaultPick => {
  const valid = validOffers(line, quotations);
  if (valid.length === 0) return { kind: 'noValid' };
  const [first, second] = valid.filter((offer) => offer.lowest);
  if (first === undefined) return { kind: 'lowestUnusable' };
  return second === undefined
    ? { kind: 'lowest', quotationId: first.quotationId }
    : { kind: 'tie' };
};

/** Whether a line has one valid offer alone (P3Q-7): said, and it asks nothing. */
export const singleValid = (
  line: Pick<AdministrationRfqComparisonLineDto, 'offers'>,
  quotations: ValidityOf,
): boolean => validOffers(line, quotations).length === 1;

/** The offer chosen on a line, or undefined when none is, or it is no longer among the line's. */
export const chosenOffer = (
  line: Pick<AdministrationRfqComparisonLineDto, 'lineId' | 'offers'>,
  choices: AwardChoices,
): AdministrationRfqOfferDto | undefined => {
  const pick = choices[line.lineId] ?? null;
  return pick === null ? undefined : line.offers.find((offer) => offer.quotationId === pick);
};

/**
 * What the chosen offers come to, in piasters; null while nothing is chosen. Their line totals
 * alone, before each quotation's adjustment and its tax, which is what the policy's bands are set by.
 */
export const awardedTotalOf = (
  lines: readonly AdministrationRfqComparisonLineDto[],
  choices: AwardChoices,
): number | null => {
  const totals = lines.flatMap((line) => {
    const offer = chosenOffer(line, choices);
    return offer === undefined ? [] : [toMinorUnits(offer.lineTotal)];
  });
  return totals.length === 0 ? null : sumMinorUnits(totals);
};

/**
 * The policy's band an award of `totalMinor` falls in, its limit included. The bands are in pounds and
 * the total in piasters, so the limit is converted, as the server's own `minimumFor` reads it.
 */
export const bandOf = (
  bands: readonly AdministrationQuotationBand[],
  totalMinor: number,
): AdministrationQuotationBand | undefined =>
  bands.find(({ upTo }) => upTo === null || totalMinor <= toMinorUnits(upTo));

/** Whether choosing this offer asks for its justification: any other than the lowest does. */
export const needsJustification = (offer: Pick<AdministrationRfqOfferDto, 'lowest'>): boolean =>
  !offer.lowest;

/** Whether fewer quotations are valid ON THE WHOLE REQUEST than the band asks (P3Q-7). */
export const needsShortfall = (
  validCount: number,
  band: Pick<AdministrationQuotationBand, 'minimumQuotations'>,
): boolean => validCount < band.minimumQuotations;

/**
 * What an award sends: the version the COMPARISON answered — never the record's, which may have been
 * read before it — and the chosen lines in their order, since a refusal names one by its place. A
 * line left out is not sent; a justification goes only with a choice that asks for one, and
 * `shortfallReason` is null while its box is closed.
 */
export const awardBody = (
  comparison: Pick<AdministrationRfqComparisonDto, 'version' | 'lines'>,
  choices: AwardChoices,
  reasons: {
    justifications: Readonly<Record<string, string | undefined>>;
    shortfallReason: string | null;
  },
): AwardAdministrationRfq => {
  const shortfallReason = reasons.shortfallReason?.trim() ?? '';
  return {
    version: comparison.version,
    selections: comparison.lines.flatMap((line) => {
      const offer = chosenOffer(line, choices);
      if (offer === undefined) return [];
      const justification = needsJustification(offer)
        ? (reasons.justifications[line.lineId] ?? '').trim()
        : '';
      return [
        {
          lineId: line.lineId,
          quotationId: offer.quotationId,
          ...(justification === '' ? {} : { justification }),
        },
      ];
    }),
    ...(shortfallReason === '' ? {} : { shortfallReason }),
  };
};

/** Whether a comparison read again shows a line's offers otherwise than the one it replaced. */
export const offersChanged = (
  before: Pick<AdministrationRfqComparisonDto, 'lines'>,
  after: Pick<AdministrationRfqComparisonDto, 'lines'>,
  lineId: string,
): boolean => {
  const offers = (comparison: Pick<AdministrationRfqComparisonDto, 'lines'>): string =>
    JSON.stringify(comparison.lines.find((line) => line.lineId === lineId)?.offers ?? []);
  return offers(before) !== offers(after);
};

/** Whether the quotation chosen on a line can no longer be: its offer is gone, or not valid now. */
export const pickLost = (
  line: Pick<AdministrationRfqComparisonLineDto, 'offers'>,
  quotations: ValidityOf,
  pick: string,
): boolean => !validOffers(line, quotations).some((offer) => offer.quotationId === pick);

/**
 * What the award dialog opens with: each line's one lowest valid offer; null where no offer is valid,
 * so the line goes without an award; and nothing where a person has to settle it.
 */
export const openingChoices = (
  comparison: Pick<AdministrationRfqComparisonDto, 'lines' | 'quotations'>,
): AwardChoices =>
  Object.fromEntries(
    comparison.lines.map((line) => {
      const pick = defaultPick(line, comparison.quotations);
      return [
        line.lineId,
        pick.kind === 'lowest' ? pick.quotationId : pick.kind === 'noValid' ? null : undefined,
      ];
    }),
  );

/** What a comparison read again did to a line: its offers moved, or it lost the one chosen on it. */
export type LineMoved = 'changed' | 'lost';

/**
 * The choices made on one comparison, carried to the one read after it: each stays on its own line,
 * and an offer that can no longer be awarded is let go, never replaced. A line that had no valid offer
 * was left out by nobody's choice, so it is asked about once it has one; and a line without an answer
 * that has none left, its offer let go or none chosen yet, goes without an award, as it would have
 * opened: it has nothing to choose, and would hold every other line back.
 */
export const rebaseChoices = (
  before: Pick<AdministrationRfqComparisonDto, 'lines' | 'quotations'>,
  after: Pick<AdministrationRfqComparisonDto, 'lines' | 'quotations'>,
  choices: AwardChoices,
): { choices: AwardChoices; moved: Readonly<Record<string, LineMoved>> } => {
  const kept: Record<string, string | null | undefined> = {};
  const moved: Record<string, LineMoved> = {};
  for (const line of after.lines) {
    const { lineId } = line;
    const pick = choices[lineId];
    const was = before.lines.find((one) => one.lineId === lineId);
    const hadNone = was === undefined || defaultPick(was, before.quotations).kind === 'noValid';
    const hasNone = defaultPick(line, after.quotations).kind === 'noValid';
    if (typeof pick === 'string' && pickLost(line, after.quotations, pick)) {
      kept[lineId] = hasNone ? null : undefined;
      moved[lineId] = 'lost';
      continue;
    }
    if (offersChanged(before, after, lineId)) moved[lineId] = 'changed';
    if (pick === null && hadNone && !hasNone) kept[lineId] = undefined;
    else if (pick === undefined && hasNone) kept[lineId] = null;
    else kept[lineId] = pick;
  }
  return { choices: kept, moved };
};
