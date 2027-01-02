// A purchase request's editor state and the bodies it sends (P2 plan §4.2, §5, §9.5), mirroring
// the contracts: pure, so a spec proves each rule without a browser. The server decides; these
// only shape what is sent and say what is missing before a round trip.
//
//   • A LINE KEEPS ITS ID while it is kept, also when its item is changed (P2 plan §4.2), so the
//     server keeps the line it already has; a line added here has none and is new. Lines keep the
//     order entered.
//   • AN EDIT SENDS WHAT CHANGED (design §13.6 E): a field the reader did not touch is not sent,
//     and `lines` goes whole once any line differs, since it replaces the list. A stale save
//     therefore merges the two lists line by line, by the id each keeps, and never as one value. A
//     line this reader's own unanswered save stored is matched to the one that sent it.
//   • A QUANTITY IS A WHOLE NUMBER from 1 to 1,000,000, in the item's base unit (design §2.1).
//   • A DECISION'S CUTS (OD-17 (ii); P2 plan §7.3) lower a line by 0 to what is left of it; only
//     those above 0 are sent, and none on a rejection. Cuts that would leave nothing on any line
//     are not sent at all: the approver rejects instead.
//   • AN ACT'S BODY carries the version of the record as the dialog holds it now — re-read after a
//     refused press — so the next press is judged against the request as it stands.
import {
  ADMINISTRATION_MAX_DOCUMENT_LINES,
  type AdministrationPurchaseRequestCut,
  type AdministrationPurchaseRequestDetailDto,
  type AdministrationPurchaseRequestLineDto,
  type ApprovalDecision,
  type CancelAdministrationPurchaseRequest,
  type CreateAdministrationPurchaseRequest,
  type DecideAdministrationPurchaseRequest,
  type LocalizedString,
  type ReturnAdministrationPurchaseRequest,
  type SubmitAdministrationPurchaseRequest,
  type UpdateAdministrationPurchaseRequest,
} from '@ecms/contracts';
import { carryEdits, type RequestRefusalPlace } from './refusals';
import { cancelNeedsReason, remainingQty } from './purchase-request-view';

/** The contracts' bounds, as the boxes write them. */
export const REQUEST_TEXT_MAX = 2000;
export const LINE_NOTES_MAX = 500;
export const QTY_MAX = 1_000_000;
export const MAX_LINES = ADMINISTRATION_MAX_DOCUMENT_LINES;
/** A return's, a rejection's or a cancel's reason (`reason` in the contracts). */
export const REASON_MAX = 1000;

/** One line as the editor holds it. */
export interface RequestLineForm {
  /** React's key: the line's id when it is kept, a local one when it is new. */
  key: string;
  /** The id of a line the request already has; null for a new one. */
  lineId: string | null;
  itemId: string;
  /** The item as its chip names it: the line's snapshot, or the row just picked. */
  itemCode: string;
  itemName: LocalizedString | null;
  unitName: LocalizedString | null;
  /**
   * The item's kind: the line's own copy, or the row just picked; null when unknown (a line saved
   * before the line copied its item's kind).
   */
  stockTracked: boolean | null;
  qty: string;
  notes: string;
}

export interface RequestForm {
  /** 'YYYY-MM-DD', or ''. */
  neededBy: string;
  justification: string;
  notes: string;
  lines: RequestLineForm[];
}

const lineFormOf = (line: AdministrationPurchaseRequestLineDto): RequestLineForm => ({
  key: line.lineId,
  lineId: line.lineId,
  itemId: line.itemId,
  itemCode: line.itemCode,
  itemName: line.itemName,
  unitName: line.unitName,
  stockTracked: line.stockTracked,
  qty: String(line.qty),
  notes: line.notes ?? '',
});

/** The form for a request, or an empty one for a new request. */
export const requestFormFrom = (
  request: AdministrationPurchaseRequestDetailDto | null,
): RequestForm => ({
  neededBy: request?.neededBy ?? '',
  justification: request?.justification ?? '',
  notes: request?.notes ?? '',
  lines: request === null ? [] : request.lines.map(lineFormOf),
});

/** An empty line, keyed `new-<n>` so two added lines never share a key. */
export const newLine = (n: number): RequestLineForm => ({
  key: `new-${String(n)}`,
  lineId: null,
  itemId: '',
  itemCode: '',
  itemName: null,
  unitName: null,
  stockTracked: null,
  qty: '',
  notes: '',
});

/** A whole number from 1 to 1,000,000, as typed. */
export const qtyOk = (qty: string): boolean => {
  if (!/^\d+$/u.test(qty.trim())) return false;
  const n = Number(qty.trim());
  return n >= 1 && n <= QTY_MAX;
};

/** Each line's two required values: its item and a quantity the contract takes. */
export const lineRequired = (line: RequestLineForm): { item: boolean; qty: boolean } => ({
  item: line.itemId !== '',
  qty: qtyOk(line.qty),
});

const sentLine = (line: RequestLineForm): { itemId: string; qty: number; notes?: string } => {
  const notes = line.notes.trim();
  return { itemId: line.itemId, qty: Number(line.qty.trim()), ...(notes === '' ? {} : { notes }) };
};

/** What a create sends: the texts that are set, and every line in the order entered. */
export const requestCreateBody = (form: RequestForm): CreateAdministrationPurchaseRequest => {
  const justification = form.justification.trim();
  const notes = form.notes.trim();
  return {
    ...(form.neededBy === '' ? {} : { neededBy: form.neededBy }),
    ...(justification === '' ? {} : { justification }),
    ...(notes === '' ? {} : { notes }),
    lines: form.lines.map(sentLine),
  };
};

/** The lines as an edit sends them: each kept line with its `lineId`, a new one without. */
const editLines = (form: RequestForm): NonNullable<UpdateAdministrationPurchaseRequest['lines']> =>
  form.lines.map((line) => ({
    ...(line.lineId === null ? {} : { lineId: line.lineId }),
    ...sentLine(line),
  }));

/**
 * What an edit sends besides the version: each field that changed since `base` (an emptied one as
 * `null`, which clears it), and the lines whole when any of them changed.
 */
export const requestChanges = (
  form: RequestForm,
  base: AdministrationPurchaseRequestDetailDto,
): Omit<UpdateAdministrationPurchaseRequest, 'version'> => {
  const opened = requestFormFrom(base);
  const text = (typed: string, was: string): string | null | undefined => {
    const now = typed.trim();
    if (now === was.trim()) return undefined;
    return now === '' ? null : now;
  };
  const changes: Omit<UpdateAdministrationPurchaseRequest, 'version'> = {};
  if (form.neededBy !== opened.neededBy) {
    changes.neededBy = form.neededBy === '' ? null : form.neededBy;
  }
  const justification = text(form.justification, opened.justification);
  if (justification !== undefined) changes.justification = justification;
  const notes = text(form.notes, opened.notes);
  if (notes !== undefined) changes.notes = notes;
  const lines = editLines(form);
  if (JSON.stringify(lines) !== JSON.stringify(editLines(opened))) changes.lines = lines;
  return changes;
};

/**
 * What the reader's typing is compared with: `opened`, but where `now` stores a value as one of their
 * unanswered saves sent it, that value. It is their own, so one they have put back since is a change.
 */
const asStored = <K extends string, F extends Record<K, string>>(
  opened: F,
  now: F,
  unanswered: readonly F[],
  fields: readonly K[],
): F => {
  const said = (form: F, field: K): string =>
    field === 'qty' ? String(Number(form[field])) : form[field].trim();
  const own = fields.filter((field) =>
    unanswered.some((sent) => said(sent, field) === said(now, field)),
  );
  return { ...opened, ...Object.fromEntries(own.map((field) => [field, now[field]])) };
};

/**
 * The lines after a stale save: the other save's, each with what the reader changed on it — its
 * item, its quantity, its notes — then the lines the reader added. A line either side took off stays
 * off, whatever the other had typed on it: sent again by its old id, it would be refused.
 *
 * "The other save" may be this reader's own, stored though its answer never came; `unanswered` holds
 * the lines such saves sent. A line they added is then stored under an id the form never learned: each
 * answers for one stored line that says the same, and takes its id, or it would be asked for twice.
 */
const mergedLines = (
  opened: readonly RequestLineForm[],
  typed: readonly RequestLineForm[],
  fresh: readonly RequestLineForm[],
  unanswered: readonly RequestLineForm[],
): RequestLineForm[] => {
  const was = new Map(opened.map((line) => [line.lineId, line]));
  const mine = new Map(typed.map((line) => [line.lineId ?? line.key, line]));
  const said = (line: RequestLineForm): string => JSON.stringify(sentLine(line));
  const stored = new Set<string>();
  const sentAs = (line: RequestLineForm): RequestLineForm | undefined => {
    const sent = unanswered.find(
      (one) => one.lineId === null && !stored.has(one.key) && said(one) === said(line),
    );
    if (sent !== undefined) stored.add(sent.key);
    return sent;
  };
  return [
    ...fresh.flatMap((line) => {
      const kept = was.get(line.lineId);
      const copies = unanswered.filter((one) => one.lineId === line.lineId);
      const before =
        kept === undefined
          ? sentAs(line)
          : asStored(kept, line, copies, ['itemId', 'qty', 'notes']);
      if (before === undefined) return [line];
      const held = mine.get(before.key);
      if (held === undefined) return [];
      const { qty, notes } = carryEdits(before, held, line);
      // An item comes with its name, unit and kind in one pick, so all of it is one side's.
      const item = held.itemId === before.itemId ? line : held;
      return [{ ...item, key: held.key, lineId: line.lineId, qty, notes }];
    }),
    ...typed.filter((line) => line.lineId === null && !stored.has(line.key)),
  ];
};

/**
 * What a stale save leaves the editor holding: the request as it now is for the next Save to be
 * judged against, and the form with the reader's own changes since `base` laid over it — a box
 * the reader did not touch takes the other save's value, and the lines are merged one by one, so the
 * next Save never undoes it. `unanswered` is the forms this reader's unanswered saves sent.
 */
export const rebaseAfterStale = (
  base: AdministrationPurchaseRequestDetailDto,
  form: RequestForm,
  fresh: AdministrationPurchaseRequestDetailDto,
  unanswered: readonly RequestForm[] = [],
): { base: AdministrationPurchaseRequestDetailDto; form: RequestForm } => {
  const opened = requestFormFrom(base);
  const now = requestFormFrom(fresh);
  const before = asStored(opened, now, unanswered, ['neededBy', 'justification', 'notes']);
  const sentLines = unanswered.flatMap((sent) => sent.lines);
  return {
    base: fresh,
    form: {
      ...carryEdits(before, form, now),
      lines: mergedLines(opened.lines, form.lines, now.lines, sentLines),
    },
  };
};

/**
 * Whether the form still holds what a refusal's detail is about: the line the refused save sent at
 * that index is still there, with the item or the quantity it was refused for. Taken off or changed,
 * it is answered and said nowhere: the lines number themselves again, so its number would name
 * another.
 */
export const refusalStands =
  (sent: readonly RequestLineForm[], form: RequestForm) =>
  (place: RequestRefusalPlace): boolean => {
    if (place === null || 'cut' in place) return true;
    const refused = sent[place.line];
    const held = form.lines.find((line) => line.key === refused?.key);
    return held !== undefined && held[place.part] === refused?.[place.part];
  };

// ── A decision's cuts ───────────────────────────────────────────────────────

/** What a cut reads of a line, of a purchase request or a material request (P6.W1b). */
type CutLine = Pick<AdministrationPurchaseRequestLineDto, 'cancelledQty' | 'lineId' | 'qty'>;

/** The amount typed to lower one line by, read as 0 when empty. */
const cutOf = (typed: string | undefined): number => {
  const value = (typed ?? '').trim();
  return value === '' ? 0 : Number(value);
};

/** A cut typed that is not a whole number from 0 to what is left of its line. */
export const cutProblem = (
  line: Omit<CutLine, 'lineId'>,
  typed: string | undefined,
): 'wholeNumber' | 'tooLarge' | null => {
  const value = (typed ?? '').trim();
  if (value === '') return null;
  if (!/^\d+$/u.test(value)) return 'wholeNumber';
  return Number(value) > remainingQty(line) ? 'tooLarge' : null;
};

/** What a line would leave after the cut typed for it. */
export const leftAfterCut = (line: Omit<CutLine, 'lineId'>, typed: string | undefined): number =>
  Math.max(0, remainingQty(line) - cutOf(typed));

/**
 * Whether the cuts typed would leave nothing on any line (P2 plan §7.3, `nothingLeft`). Asked only
 * of cuts within their lines' bounds, as the server asks it: a cut typed too large is that line's
 * own error, never a reason to tell the approver to reject.
 */
export const cutsLeaveNothing = (
  lines: readonly CutLine[],
  typed: Readonly<Record<string, string>>,
): boolean =>
  lines.length > 0 &&
  lines.every(
    (line) =>
      cutProblem(line, typed[line.lineId]) === null && leftAfterCut(line, typed[line.lineId]) === 0,
  );

/** The cuts an approval sends: each line lowered by more than 0, in the lines' order. */
export const decisionCuts = (
  lines: readonly CutLine[],
  typed: Readonly<Record<string, string>>,
): AdministrationPurchaseRequestCut[] =>
  lines.flatMap((line) => {
    const qty = cutOf(typed[line.lineId]);
    return qty > 0 ? [{ lineId: line.lineId, qty }] : [];
  });

// ── What each act sends ─────────────────────────────────────────────────────

type ActRecord = Pick<AdministrationPurchaseRequestDetailDto, 'version' | 'status' | 'number'> & {
  lines: readonly CutLine[];
};

/** A submission: the version the draft is held at. */
export const submitBody = (
  request: Pick<ActRecord, 'version'>,
): SubmitAdministrationPurchaseRequest => ({
  version: request.version,
});

/**
 * A decision, or null while a cut typed is out of its line's bounds — nothing is sent until the
 * approver corrects it. A rejection sends no cut and keeps its comment, which it requires; an empty
 * comment on an approval is sent as none.
 */
export const decisionBody = (
  decision: ApprovalDecision,
  comment: string,
  request: ActRecord,
  typed: Readonly<Record<string, string>>,
): DecideAdministrationPurchaseRequest | null => {
  const approving = decision === 'approved';
  if (approving && request.lines.some((line) => cutProblem(line, typed[line.lineId]) !== null)) {
    return null;
  }
  const cuts = approving ? decisionCuts(request.lines, typed) : [];
  return {
    decision,
    comment: comment.trim() === '' ? null : comment,
    version: request.version,
    ...(cuts.length === 0 ? {} : { cuts }),
  };
};

/** A return for amendment: the version and its reason, trimmed. */
export const returnBody = (
  request: Pick<ActRecord, 'version'>,
  reason: string,
): ReturnAdministrationPurchaseRequest => ({ version: request.version, reason: reason.trim() });

/** A cancel or a withdrawal: the version, and a reason wherever ending the request asks one. */
export const cancelBody = (
  request: Pick<ActRecord, 'version' | 'status' | 'number'>,
  reason: string,
): CancelAdministrationPurchaseRequest => ({
  version: request.version,
  ...(cancelNeedsReason(request) ? { reason: reason.trim() } : {}),
});
