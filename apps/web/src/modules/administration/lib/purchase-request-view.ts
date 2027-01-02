// How the purchase-request screens read a request (P2 plan §9.5): pure, so a spec proves each rule
// without a browser, after `lib/supplier-view.ts`.
//
//   • THE ACTS COME FROM THE RECORD (P2 plan §4.4; design §13.4 rule 1): one button per act the
//     server lists in `availableActions`, enabled or disabled with its reason, never derived here
//     from the status or the reader's keys. What is chosen here is where each one stands: a decision
//     and a return sit in the approval panel while it offers them (a trail flag holds), else in the
//     header; a withdrawal is not drawn while the same reader's cancel is enabled, since the one
//     route then cancels as the key's holder (design §22, P2.5 built).
//   • THE DEPARTMENT FILTER offers each company department once (P2 plan §9.4), every branch copy
//     behind it, folded by the contracts' `orgUnitGroupKeys` over every copy, retired ones too —
//     System Administration's `user-list-filters.ts` way, rebuilt here (no module imports another).
//   • A DAY ('YYYY-MM-DD') is read at local midnight, IT's `formatYmd` way, rebuilt here.
//   • THE REGISTER'S FIGURES (P2.W2) fold the summary's department copies into company departments
//     the way the filter does, so a figure and the filter's choice name the same department; a
//     month ('YYYY-MM') is said in the reader's words.
import {
  orgUnitGroupKeys,
  type AdministrationApprovalEntryDto,
  type AdministrationAvailableActionDto,
  type AdministrationPurchaseRequestAction,
  type AdministrationPurchaseRequestDetailDto,
  type AdministrationPurchaseRequestLineDto,
  type AdministrationPurchaseRequestStatus,
  type AdministrationPurchaseRequestSummaryDto,
  type ApprovalOutcome,
  type ApprovalTrailDto,
  type DirectoryProfileDto,
  type Locale,
  type LocalizedString,
  type OrgUnitOptionDto,
} from '@ecms/contracts';
import { formatDate } from '../../../shared/lib/format';
import { type Tone } from '../../../shared/ui/Badge';

// ── Words and tones ─────────────────────────────────────────────────────────

/** Each status's pill: a waiting request amber, as IT's tickets and HR leave write theirs. */
export const PURCHASE_REQUEST_STATUS_TONE: Readonly<
  Record<AdministrationPurchaseRequestStatus, Tone>
> = {
  draft: 'neutral',
  pendingApproval: 'warning',
  approved: 'success',
  rejected: 'danger',
  cancelled: 'neutral',
  closed: 'neutral',
};

/**
 * An archived entry's outcome tone, the approval panel's own (its map is not exported, so it is
 * written once here for the earlier rounds, which the panel does not draw).
 */
export const ROUND_OUTCOME_TONE: Readonly<Record<Exclude<ApprovalOutcome, 'pending'>, Tone>> = {
  approved: 'success',
  rejected: 'danger',
  skipped: 'neutral',
  covered: 'neutral',
  unreached: 'neutral',
};

/**
 * A stored day in the reader's words. Read at local midnight: read as an instant it is UTC
 * midnight, which prints as the day before anywhere west of Greenwich.
 */
export const formatYmd = (day: string, locale: Locale): string =>
  formatDate(`${day}T00:00:00`, locale);

/**
 * A person's name as the directory reads it now, Arabic first, then English, as the trail names a
 * decider; null — a fact's dash — for an account gone or a name not yet read.
 */
export const nameOf = (
  profile: Pick<DirectoryProfileDto, 'displayName'> | null | undefined,
): string | null =>
  profile === null || profile === undefined
    ? null
    : profile.displayName.ar.trim() || profile.displayName.en.trim() || null;

/**
 * The word a request without a number goes by: «مسودة» / "Draft" while it is one (P2 plan §9.5),
 * and «بلا رقم» / "No number" once it ended unsubmitted — a withdrawn or cancelled fresh draft,
 * whose pill already says «ملغى» and would otherwise sit beside «مسودة».
 */
export const unnumberedKey = (status: AdministrationPurchaseRequestStatus): string =>
  status === 'draft'
    ? 'administration.purchaseRequests.unnumbered'
    : 'administration.purchaseRequests.noNumber';

/** How far a line still reaches: its quantity less what was cut or cancelled of it (P4 plan §7.7). */
export const remainingQty = (
  line: Pick<AdministrationPurchaseRequestLineDto, 'qty' | 'cancelledQty'>,
): number => line.qty - line.cancelledQty;

/**
 * Whether ending the request asks a reason (P2 plan §7.4): always but on a draft that never took
 * a number. The server still decides; this only says whether the box is shown.
 */
export const cancelNeedsReason = (
  request: Pick<AdministrationPurchaseRequestDetailDto, 'status' | 'number'>,
): boolean => !(request.status === 'draft' && request.number === null);

/**
 * An archived rung's name (P2 plan §8.6; §1.2 item 27): its stored caption in the reader's
 * language, else its position — `null` here, which the screen words "Step n" with n = index + 1.
 */
export const roundStepCaption = (
  entry: Pick<AdministrationApprovalEntryDto, 'stepLabel'>,
  locale: Locale,
): string | null => {
  const caption = entry.stepLabel?.[locale] ?? '';
  return caption === '' ? null : caption;
};

// ── The acts ────────────────────────────────────────────────────────────────

/** The acts the record draws, in the contracts' order. */
export const REQUEST_RECORD_ACTS = [
  'edit',
  'submit',
  'decide',
  'return',
  'cancel',
  'cancelRemainder',
  'withdraw',
] as const satisfies readonly AdministrationPurchaseRequestAction[];

/** A listed act the record has a button for. */
export type RequestAct<Key extends string = (typeof REQUEST_RECORD_ACTS)[number]> =
  AdministrationAvailableActionDto & { key: Key };

/** Where the record draws each listed act. */
export interface RequestActs<Key extends string = RequestAct['key']> {
  /** The header's buttons, in the order the record draws its acts. */
  header: RequestAct<Key>[];
  /** The approval panel's buttons: the decision and the return while the panel offers them. */
  panel: RequestAct<Key>[];
}

/** Whether the approval panel draws its `actions`: only to a reader whose decision the chain takes. */
export const panelOffers = (trail: ApprovalTrailDto | null): boolean =>
  trail !== null && (trail.viewerMayDecide || trail.viewerMayOverride);

/**
 * A record's buttons, from what the server listed and nothing else: of the acts it `draws`, in their order, and
 * a listed act with any other key has no button, for the record has no dialog for it. While the panel offers no
 * act (`panelOffers`), a listed decision or return comes up to the header, so every listed act that has a button
 * is drawn exactly once. A material request's record is drawn so too, by its own acts (P6.W1b).
 */
export const actsDrawn = <Key extends string>(
  request: Pick<AdministrationPurchaseRequestDetailDto, 'availableActions' | 'approvalTrail'>,
  draws: readonly Key[],
): RequestActs<Key> => {
  const offers = panelOffers(request.approvalTrail);
  const cancelEnabled = request.availableActions.some((act) => act.key === 'cancel' && act.enabled);
  const header: RequestAct<Key>[] = [];
  const panel: RequestAct<Key>[] = [];
  const isDrawn = (act: AdministrationAvailableActionDto): act is RequestAct<Key> =>
    (draws as readonly string[]).includes(act.key);
  // In the record's order, whatever order the list came in: a screen shows the acts so.
  const listed = request.availableActions
    .filter(isDrawn)
    .sort((a, b) => draws.indexOf(a.key) - draws.indexOf(b.key));
  for (const act of listed) {
    if (act.key === 'withdraw' && cancelEnabled) continue;
    if ((act.key === 'decide' || act.key === 'return') && offers) panel.push(act);
    else header.push(act);
  }
  return { header, panel };
};

/** A purchase request's. */
export const requestActs = (
  request: Pick<AdministrationPurchaseRequestDetailDto, 'availableActions' | 'approvalTrail'>,
): RequestActs => actsDrawn(request, REQUEST_RECORD_ACTS);

/**
 * Why the record no longer lists a cancel its dialog was refused for: something on the request is
 * ordered, or it moved in some other way. A withdrawal ends with the round's first decision, long
 * before an order.
 */
export const cancelGoneFor = (
  request: Pick<AdministrationPurchaseRequestDetailDto, 'status' | 'lines'>,
  act: 'cancel' | 'withdraw',
): 'ordered' | 'moved' =>
  act === 'cancel' &&
  request.status === 'approved' &&
  request.lines.some((line) => line.orderedQty > 0)
    ? 'ordered'
    : 'moved';

/**
 * Why the record no longer lists a cancel of what is left that its dialog was refused for: nothing on
 * the request is ordered now, so the act is the cancel; nothing of it is left to buy; or it moved in
 * some other way.
 */
export const remainderGoneFor = ({
  status,
  lines,
}: Pick<AdministrationPurchaseRequestDetailDto, 'status' | 'lines'>):
  'nothingOrdered' | 'nothingOpen' | 'moved' => {
  if (status !== 'approved') return 'moved';
  if (lines.every(({ orderedQty }) => orderedQty === 0)) return 'nothingOrdered';
  return lines.every(({ qty, cancelledQty, orderedQty }) => qty - cancelledQty - orderedQty <= 0)
    ? 'nothingOpen'
    : 'moved';
};

/** The listed act of `key`, if the server listed it. */
export const actOf = (
  request: Pick<AdministrationPurchaseRequestDetailDto, 'availableActions'>,
  key: string,
): AdministrationAvailableActionDto | undefined =>
  request.availableActions.find((act) => act.key === key);

// ── The department filter ───────────────────────────────────────────────────

/** One department choice: a company department, standing for every branch copy of it. */
export interface DepartmentChoice {
  key: string;
  name: OrgUnitOptionDto['name'];
  ids: string[];
}

/** The choices, each company department once, by its Arabic name. */
export const departmentChoices = (departments: readonly OrgUnitOptionDto[]): DepartmentChoice[] => {
  const keys = orgUnitGroupKeys(departments);
  const choices = new Map<string, DepartmentChoice>();
  for (const unit of departments) {
    const key = keys.get(unit.id) ?? `unit:${unit.id}`;
    const choice = choices.get(key);
    if (choice === undefined) choices.set(key, { key, name: unit.name, ids: [unit.id] });
    else choice.ids.push(unit.id);
  }
  return [...choices.values()].sort((a, b) => a.name.ar.localeCompare(b.name.ar, 'ar'));
};

/**
 * An id no record carries, for a department key that resolves to nothing — a department closed
 * since the key was remembered, or options that could not be read. Sent so the register answers
 * "nobody" rather than dropping the filter and answering "everybody".
 */
export const NO_DEPARTMENT_MATCH = '000000000000000000000000';

/** The copies a chosen key sends as `departmentIds`; none chosen sends none. */
export const departmentIdsFor = (
  departments: readonly OrgUnitOptionDto[],
  key: string,
): string[] => {
  if (key === '') return [];
  const ids = departmentChoices(departments).find((choice) => choice.key === key)?.ids ?? [];
  return ids.length === 0 ? [NO_DEPARTMENT_MATCH] : ids;
};

// ── The register's figures (P2.W2) ──────────────────────────────────────────

/** One company department's count in the figures: every copy of it, folded as the filter folds. */
export interface DepartmentCount {
  key: string;
  /** The department's name as the filter names it; null for a copy no longer on file. */
  name: LocalizedString | null;
  count: number;
}

/**
 * The summary's copies folded into company departments (P2 plan §6.5, §9.4): the copies one
 * choice of the filter stands for are one row, named as that choice is; a copy the options do not
 * carry stands alone under the name the summary gave it. Most first, then by the Arabic name.
 */
export const departmentCounts = (
  rows: AdministrationPurchaseRequestSummaryDto['byDepartment'],
  departments: readonly OrgUnitOptionDto[],
): DepartmentCount[] => {
  const keys = orgUnitGroupKeys(departments);
  const names = new Map(departmentChoices(departments).map((choice) => [choice.key, choice.name]));
  const groups = new Map<string, DepartmentCount>();
  for (const row of rows) {
    const key = keys.get(row.departmentId) ?? `unit:${row.departmentId}`;
    const group = groups.get(key);
    if (group === undefined) {
      groups.set(key, { key, name: names.get(key) ?? row.name, count: row.count });
    } else {
      group.count += row.count;
    }
  }
  // A copy no longer on file, which has no name to sort by, comes after the named ones it ties.
  return [...groups.values()].sort(
    (a, b) =>
      b.count - a.count ||
      Number(a.name === null) - Number(b.name === null) ||
      (a.name?.ar ?? '').localeCompare(b.name?.ar ?? '', 'ar'),
  );
};

/**
 * A Cairo month, 'YYYY-MM', in the reader's words and digits — «نوفمبر 2026» (or «نوفمبر ٢٠٢٦» for a
 * reader who chose Arabic-Indic digits) / "November 2026". Read as the
 * first of the month at UTC midnight and said in UTC, so no reader's own zone moves it a month.
 */
export const formatYearMonth = (month: string, locale: Locale): string => {
  const [year, monthOfYear] = month.split('-').map(Number);
  if (year === undefined || monthOfYear === undefined || Number.isNaN(year + monthOfYear)) {
    return month;
  }
  return formatDate(new Date(Date.UTC(year, monthOfYear - 1, 1)), locale, {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
};

/**
 * How many of the band's cells share a row on a wide screen: as many as there are, from three to
 * six, so the band is one row on a computer and the board frame gives its height back to the rows
 * (six — the total and the five statuses P2 can reach — sit three a row on a tablet, two full rows,
 * and all six from `lg`); seven, four to a row. One or two cells still leave the rest of a
 * three-cell row empty: the shared band has no narrower row.
 */
export const summaryColumns = (cells: number): 3 | 4 | 5 | 6 => {
  if (cells <= 3) return 3;
  if (cells === 4) return 4;
  if (cells === 5) return 5;
  if (cells === 6) return 6;
  return 4;
};
