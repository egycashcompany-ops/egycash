// Pure view logic shared by the settlement pages (docs/12-planning/atm-settlements-phase1.md §9.3):
// the words and tones of a line's status, a run, an issue; the plan's state chip; the cassette
// chips; the bag count. Kept out of the components so each rule is one testable fact.
//
// ONE WORD PER CONCEPT (DS-32): a slot is «كاسيت», a bag «شوال», a cassette seal «سيلز». Every word
// here is an i18n key — the papers' words live in `papers/settlement-paper-wording.ts`, not here.
import {
  ATM_BAG_CASSETTES,
  ATM_CASSETTE_NOTES_MAX,
  ATM_NOTES_ROUNDING,
  ATM_LAYOUT_IMPORT_OUTCOMES,
  ErrorCodes,
  bagAllocation,
  fromMinorUnits,
  isPlanned,
  type Locale,
  type AtmPlanLineIssue,
  type AtmPlanLineStatus,
  type AtmPlanRun,
  type AtmPlanSlot,
  type AtmPreparationStatus,
  type AtmSettlementPlanDto,
} from '@ecms/contracts';
import { ApiError } from '../../../shared/lib/api-client';
import { errorMessage } from '../../../shared/lib/errors';
import { formatMoney, formatNumber } from '../../../shared/lib/format';
import { type Tone } from '../../../shared/ui/Badge';

type Translate = (key: string, params?: Record<string, string | number>) => string;

/**
 * «تحديث من فئات الماكينة» is offered on a draft machine line whose machine changed since the line
 * was filled: its slots or labels (`LAYOUT_CHANGED`), or the standard load a refresh would take
 * (`STANDARD_LOAD_CHANGED` — a layout save that only re-points it, FIT-3).
 */
export const offersLayoutRefresh = (line: {
  status: AtmPlanLineStatus;
  kind: 'machine' | 'spare';
  issues: readonly { code: string }[];
}): boolean =>
  line.status === 'draft' &&
  line.kind === 'machine' &&
  line.issues.some((i) => i.code === 'LAYOUT_CHANGED' || i.code === 'STANDARD_LOAD_CHANGED');

/** «مسودة» / «معتمدة» / «جاهزة» / «ملغاة». */
export const lineStatusKey = (status: AtmPlanLineStatus): string =>
  `atm.settlement.status.${status}`;

/** The draft waits on Settlements, an issued line on Preparation; a ready one is done. */
export const LINE_STATUS_TONE: Readonly<Record<AtmPlanLineStatus, Tone>> = {
  draft: 'warning',
  issued: 'info',
  prepared: 'success',
  cancelled: 'neutral',
};

/** «لم تبدأ» / «ناقصة» / «مكتملة» / «جاهزة». */
export const preparationStatusKey = (status: AtmPreparationStatus): string =>
  `atm.settlement.prep.${status}`;

export const PREPARATION_STATUS_TONE: Readonly<Record<AtmPreparationStatus, Tone>> = {
  none: 'neutral',
  partial: 'warning',
  complete: 'info',
  prepared: 'success',
};

/** «التغذية الأولى» … «التغذية الثالثة» (S-5, DS-31). */
export const runLabel = (run: AtmPlanRun, t: Translate): string => t(`atm.settlement.run.${run}`);

/**
 * A run column's list reads first, second, third — its NUMBER first, then its time — not the
 * alphabet's first, third, second (`ColumnOrderOf`, `shared/lib/column-filter.ts`).
 */
export const runFirst = (line: { run: AtmPlanRun }, key: string): string | null =>
  key === 'run' ? String(line.run) : null;

/**
 * One issue of §3.7 in the reader's words; a slot issue names its cassette, and «ليس من مضاعفات
 * 100» takes its 100 from the rule itself (`ATM_NOTES_ROUNDING`) — a figure in the reader's digits,
 * as the cassette's is, never one written into the text.
 */
export const issueText = (issue: AtmPlanLineIssue, t: Translate): string =>
  t(
    `atm.settlement.issue.${issue.code}`,
    issue.slot === undefined ? undefined : { slot: issue.slot, step: ATM_NOTES_ROUNDING },
  );

export type AtmPlanState = 'draft' | 'issued' | 'partlyIssued';

/**
 * The plan's chip: no line issued yet → «مسودة»; every non-cancelled line issued or prepared →
 * «معتمدة»; issued lines beside drafts → «معتمدة جزئيًا». An empty plan is a draft.
 */
export const planState = (
  summary: Pick<AtmSettlementPlanDto['summary'], 'byStatus'>,
): AtmPlanState => {
  const issued = summary.byStatus.issued + summary.byStatus.prepared;
  if (issued === 0) return 'draft';
  return summary.byStatus.draft === 0 ? 'issued' : 'partlyIssued';
};

export const PLAN_STATE_TONE: Readonly<Record<AtmPlanState, Tone>> = {
  draft: 'warning',
  issued: 'success',
  partlyIssued: 'info',
};

/** The mockup's chip colours per denomination: [background, text]. */
export const DENOMINATION_COLOURS: Readonly<Record<number, readonly [string, string]>> = {
  200: ['#e0e7ff', '#3730a3'],
  100: ['#d1fae5', '#065f46'],
  50: ['#fef3c7', '#92400e'],
  20: ['#ffe4e6', '#9f1239'],
  10: ['#f1f5f9', '#334155'],
  5: ['#f1f5f9', '#334155'],
};
const OTHER_COLOURS = ['#f1f5f9', '#334155'] as const;

export interface LineChip {
  slot: number;
  denomination: number;
  notes: number;
  bag: 1 | 2 | null;
  background: string;
  colour: string;
}

/**
 * «الكاسيتات (الفئة × عدد الورق)»: one chip per PLANNED slot, in slot order (DS-4: a deposit,
 * empty or foreign slot carries no notes and no chip). The caller formats `notes`.
 */
export const lineChips = (slots: readonly AtmPlanSlot[]): LineChip[] =>
  slots
    .filter(isPlanned)
    .sort((a, b) => a.slot - b.slot)
    .map((s) => {
      const denomination = s.denomination ?? 0;
      const [background, colour] = DENOMINATION_COLOURS[denomination] ?? OTHER_COLOURS;
      return { slot: s.slot, denomination, notes: s.notes, bag: s.bag, background, colour };
    });

/**
 * A bag's heading: «الشوال الثاني — الكاسيتات ٥ إلى ٨», or «الشوال الثاني — الكاسيت ٥» when it holds
 * one cassette (a 5-cassette machine's second bag). The slot numbers in the UI's digits.
 */
export const bagSlotsText = (
  bag: 1 | 2,
  slots: readonly number[],
  t: Translate,
  locale: Locale,
): string => {
  const name = t(`atm.settlement.bag.${String(bag)}`);
  const from = slots[0] ?? 0;
  const to = slots[slots.length - 1] ?? 0;
  return from === to
    ? t('atm.settlement.bag.slot', { bag: name, slot: formatNumber(from, locale) })
    : t('atm.settlement.bag.slots', {
        bag: name,
        from: formatNumber(from, locale),
        to: formatNumber(to, locale),
      });
};

// ── Toasts ───────────────────────────────────────────────────────────────────

/** About what one line of the shared toast's title holds (a 384 px card, 14 px text). */
export const TOAST_TITLE_MAX = 40;

export interface SettlementToast {
  title: string;
  description?: string;
}

/**
 * A settlements sentence as a toast. The shared Toaster shows its title on ONE line and cuts the
 * rest — only the description wraps — so a sentence longer than that line goes in the description,
 * under a short title of its own (the map's convention, docs/12-planning/atm-map-zones.md §8.10).
 * Otherwise «…يُرجى التحديث والمحاولة» would lose exactly the instruction.
 */
export const toastWords = (
  text: string,
  kind: 'failed' | 'notice' | 'done',
  t: Translate,
): SettlementToast =>
  text.length <= TOAST_TITLE_MAX
    ? { title: text }
    : { title: t(`atm.settlement.toast.${kind}`), description: text };

/** A refused request as a toast: {@link settlementErrorText} under a short title when it is long. */
export const settlementErrorToast = (
  error: unknown,
  t: Translate,
  locale: Locale,
): SettlementToast => toastWords(settlementErrorText(error, t, locale), 'failed', t);

/** One formatter for {@link serialText}, made once: Latin, grouped as the screens write it. */
const SERIAL_FORMAT = new Intl.NumberFormat('en-US');

/**
 * A line's serial — «مسلسل 1,012» — the Note's own number: the desk types it to find the line
 * («المسلسل أو رقم الماكينة»), the duplicate warning quotes it and the paper prints it. An
 * IDENTIFIER (the owner's decision 5: serials keep their digits), so Latin whatever the reader
 * chose, in both languages, and grouped as these screens have always written it.
 */
export const serialText = (serial: number): string => SERIAL_FORMAT.format(serial);

/**
 * «شوال واحد» / «شوالان (4 كاسيتات في الشوال)» — a line has one or two bags (S-6). The
 * cassettes per bag are a count, in the reader's digits (`translate`'s number params).
 */
export const bagsText = (bags: number, t: Translate): string =>
  bags > 1
    ? t('atm.settlement.bags.two', { count: ATM_BAG_CASSETTES })
    : t('atm.settlement.bags.one');

// ── What a line is called, and how many bags it has ─────────────────────────

/** A line's machine ID as the screens print it: the machine's code, a spare's code, or «—». */
export const lineCode = (line: { machineCode: string | null; spareCode: string | null }): string =>
  line.machineCode ?? line.spareCode ?? '—';

/**
 * The line's bags: an issued line's slots carry their bag (set at issue); a draft's are what the
 * issue will give it — `bagAllocation` over the planned slots (S-6, §6.5 S18).
 */
export const lineBags = (slots: readonly AtmPlanSlot[]): { bag: 1 | 2; slots: number[] }[] => {
  const issued = slots.filter(isPlanned).some((s) => s.bag !== null);
  if (!issued) return bagAllocation(slots);
  const bags = new Map<1 | 2, number[]>();
  for (const s of [...slots].sort((a, b) => a.slot - b.slot)) {
    if (s.bag === null) continue;
    bags.set(s.bag, [...(bags.get(s.bag) ?? []), s.slot]);
  }
  return [...bags.entries()].sort(([a], [b]) => a - b).map(([bag, list]) => ({ bag, slots: list }));
};

// ── Why a page cannot work, and a refusal in the reader's words ─────────────

export type SettlementBlocked = 'chooseBranch' | 'noBranch';

/**
 * The work branch could not be resolved (DS-22): S1 says so in `blocked`, every other read answers
 * 422 `ATM_WORK_BRANCH_REQUIRED` with `CHOOSE_BRANCH` / `NO_BRANCH` — one state for both (§6.2).
 */
export const blockedOf = (error: unknown): SettlementBlocked | null => {
  if (!(error instanceof ApiError) || error.code !== ErrorCodes.ATM_WORK_BRANCH_REQUIRED) {
    return null;
  }
  return error.details?.some((d) => d.code === 'NO_BRANCH') === true ? 'noBranch' : 'chooseBranch';
};

/** «اختر فرعًا محددًا من القائمة العلوية.» / «لا يوجد فرع ضمن صلاحيتك لهذه الصفحة.» */
export const blockedKey = (blocked: SettlementBlocked): string => `atm.settlement.${blocked}`;

/** The detail code a 400 carried, when it carried one of these. */
const detailCode = (error: ApiError, codes: readonly string[]): string | undefined =>
  error.details?.find((d) => codes.includes(d.code))?.code;

const detailCount = (error: ApiError, field: string): number =>
  Number(error.details?.find((d) => d.field === field)?.message ?? 0) || 0;

/** `bags[0].qr` / `seals[slot=3]` (§6.8 P4) → «QR الشوال الأول» / «سيلز الكاسيت 3». */
export const missingFieldLabel = (field: string, t: Translate): string => {
  const bag = /^bags\[(\d+)\]\.qr$/.exec(field);
  if (bag !== null) return t(`atm.prep.qrLabel.${String(Number(bag[1]) + 1)}`);
  const seal = /^seals\[slot=(\d+)\]$/.exec(field);
  if (seal !== null) return t('atm.prep.sealLabel', { slot: Number(seal[1]) });
  return field;
};

/** The workbook's missing sheet or headers (§5.2), named as the file names them. */
const layoutNames = (error: ApiError): string =>
  (error.details ?? [])
    .filter((d) => d.code === 'MISSING_HEADER' || d.code === 'MISSING_SHEET')
    .map((d) => d.message)
    .join('، ');

/**
 * A settlement refusal in the reader's words (§6.1 codes, §9.4–§9.7). The named 409 / 422 codes
 * and the field codes the pages act on have their own sentence; everything else — a stale
 * document, a missing key — is the app's shared wording (`errorMessage`).
 */
export const settlementErrorText = (error: unknown, t: Translate, locale: Locale): string => {
  if (!(error instanceof ApiError)) return errorMessage(error, locale);
  const blocked = blockedOf(error);
  if (blocked !== null) return t(blockedKey(blocked));
  switch (error.code) {
    case ErrorCodes.ATM_SETTLEMENT_BANK_NOT_ENABLED:
      return t('atm.plan.error.bankNotEnabled');
    case ErrorCodes.ATM_PLAN_EXISTS:
      return t('atm.plan.error.exists');
    case ErrorCodes.ATM_PLAN_FULL:
      return t('atm.plan.error.full');
    case ErrorCodes.ATM_PLAN_LINE_STATE:
      return t('atm.plan.error.lineState');
    case ErrorCodes.ATM_PLAN_LINE_HAS_CAPTURES:
      return t('atm.plan.error.hasCaptures');
    case ErrorCodes.ATM_PLAN_ISSUE_BLOCKED:
      return t('atm.plan.error.issueBlocked');
    case ErrorCodes.ATM_STANDARD_LOAD_IN_USE:
      return t('atm.layouts.error.inUse', {
        layouts: formatNumber(detailCount(error, 'layouts'), locale),
        draftLines: formatNumber(detailCount(error, 'draftLines'), locale),
      });
    case ErrorCodes.ATM_LAYOUT_IMPORT_FILE_CHANGED:
      return t('atm.layoutImport.error.fileChanged');
    case ErrorCodes.ATM_LAYOUT_IMPORT_RUNNING:
      return t('atm.layoutImport.error.running');
    case ErrorCodes.ATM_LAYOUT_IMPORT_UNSUPPORTED_BANK:
      return t('atm.layoutImport.error.unsupported');
    case ErrorCodes.ATM_LAYOUT_IMPORT_LAYOUT:
      return detailCode(error, ['TOO_LARGE']) !== undefined
        ? t('atm.layoutImport.error.tooLarge')
        : t('atm.layoutImport.error.layout', { names: layoutNames(error) });
    case ErrorCodes.ATM_PREPARATION_LOCKED:
      return t('atm.prep.error.locked');
    case ErrorCodes.ATM_PREPARATION_INCOMPLETE:
      return t('atm.prep.error.incomplete', {
        list: (error.details ?? []).map((d) => missingFieldLabel(d.field ?? '', t)).join('، '),
      });
    default:
      break;
  }
  const field = detailCode(error, [
    'SLOT_NOT_FILLABLE',
    'DUPLICATE_IN_RUN',
    'CASSETTE_NOTES_MAX',
    'INVALID_SEAL',
    'DUPLICATE_NAME',
    'MOVED',
    'UNREADABLE',
  ]);
  if (field === 'SLOT_NOT_FILLABLE') return t('atm.plan.error.slotNotFillable');
  // A draft moved onto a run its machine already has (§6.5 S16): the add dialog's own words.
  if (field === 'DUPLICATE_IN_RUN') return t('atm.plan.refused.duplicateInRun');
  if (field === 'CASSETTE_NOTES_MAX') {
    return t('atm.plan.error.cassetteNotesMax', {
      max: formatNumber(ATM_CASSETTE_NOTES_MAX, locale),
    });
  }
  if (field === 'INVALID_SEAL') return t('atm.prep.error.invalidSeal');
  if (field === 'DUPLICATE_NAME') return t('atm.control.error.duplicateName');
  if (field === 'MOVED') return t('atm.control.error.moved');
  if (field === 'UNREADABLE') return t('atm.registerImport.error.unreadable');
  return errorMessage(error, locale);
};

/** A 409 the page answers by re-reading what it shows (`STALE_DOCUMENT`, incl. a route `MOVED`). */
export const isStale = (error: unknown): boolean =>
  error instanceof ApiError && error.code === ErrorCodes.STALE_DOCUMENT;

/**
 * The version a write from an open dialog sends: the record's CURRENT version in the query data,
 * not the one the dialog kept when it opened. After a 409 the page re-reads (a Control move bumps a
 * line's and a route's version — SEC-3), so a retry from the same dialog must send the new one.
 */
export const currentVersion = <T extends { id: string; version: number }>(
  items: readonly T[] | null | undefined,
  snapshot: T,
): number => items?.find((item) => item.id === snapshot.id)?.version ?? snapshot.version;

// ── Money (DS-28) ───────────────────────────────────────────────────────────

/** EGP minor units on a screen: converted ONCE with `fromMinorUnits`, then `formatMoney`. */
export const formatEgp = (minor: number, locale: Locale): string =>
  formatMoney(fromMinorUnits(minor), 'EGP', locale);

/** A denomination's notes as money: `notes × d × 100` minor units, converted once. */
export const denominationMinor = (denomination: number, notes: number): number =>
  notes * denomination * 100;

// ── The last import, from its run's counts (§9.5, §4.8) ─────────────────────

/** The outcomes whose row found a machine of the branch (§5.3). */
const MATCHED_OUTCOMES = [
  'new',
  'same',
  'changed',
  'changedManual',
  'archived',
  'noRegisterBank',
  'otherBank',
] as const;

/** The outcomes a person has to look at: not applied by the import, and not «غير موجودة». */
const REVIEW_OUTCOMES = [
  'invalid',
  'duplicateInFile',
  'archived',
  'noRegisterBank',
  'otherBank',
  'changedManual',
] as const;

/**
 * The strip «آخر استيراد …: {{rows}} صفًا في الملف · {{matched}} طابقت … · {{notFound}} غير موجودة
 * … · {{flags}} تحتاج مراجعة» from a run's counts. A run row keeps counts per outcome only — no
 * row and no flag (§4.8) — so «تحتاج مراجعة» counts the rows whose OUTCOME needs a person.
 */
export const lastImportFigures = (
  counts: Readonly<Record<string, number>>,
): { rows: number; matched: number; notFound: number; review: number } => {
  const of = (key: string): number => counts[key] ?? 0;
  return {
    rows: ATM_LAYOUT_IMPORT_OUTCOMES.reduce((sum, o) => sum + of(o), 0),
    matched: MATCHED_OUTCOMES.reduce((sum, o) => sum + of(o), 0),
    notFound: of('notFound'),
    review: REVIEW_OUTCOMES.reduce((sum, o) => sum + of(o), 0),
  };
};

// ── A Preparation line's state (§6.5 «preparationStatus», §9.6) ─────────────

/**
 * The state a Preparation row shows: a cancelled line says so; otherwise the preparation's — ready
 * when marked, complete when every required value is in, incomplete when some value is, not
 * started when none is (the server's `preparationStatus` rule, §6.5).
 */
export const prepStateOf = (line: {
  lineStatus: AtmPlanLineStatus;
  preparation: {
    status: 'open' | 'prepared';
    bags: readonly { qr: string | null }[];
    seals: readonly { value: string | null }[];
  };
  progress: { captured: number; required: number };
}): AtmPreparationStatus | 'cancelled' => {
  if (line.lineStatus === 'cancelled') return 'cancelled';
  if (line.preparation.status === 'prepared') return 'prepared';
  const any =
    line.preparation.bags.some((b) => b.qr !== null) ||
    line.preparation.seals.some((s) => s.value !== null);
  if (!any) return 'none';
  return line.progress.captured >= line.progress.required ? 'complete' : 'partial';
};
