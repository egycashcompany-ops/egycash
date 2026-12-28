// Contracts and their annexes (docs/12-planning/marketing-module-design.md §5.5, §5.6, §7): what a
// contract is, the life the two share, and what its dates mean. What it charges is `marketing-prices.ts`.
//
// Pure, and shared: the server refuses by the rules a form shows. Days are Cairo calendar days written
// 'YYYY-MM-DD', on the wire and in the database, so they compare as text.
import { z } from 'zod';
import { addDaysYmd, isYmd } from '../common/cairo-date.js';
import { PaginationQuerySchema, objectId } from '../common/index.js';
import { LocaleSchema, type LocalizedString } from '../common/localized.js';
import { integer, utf16Max, zod3CoercedNumber, zod3Number } from '../common/zod-compat.js';
import {
  DecideApprovalSchema,
  type ApprovalEntryDto,
  type ApprovalStep,
  type ApprovalTrailDto,
} from '../platform/approvals.js';
import {
  MARKETING_CLIENT_PAPER_MIMES,
  type MarketingClientPaperDto,
  type MarketingServiceLine,
} from './marketing.js';
import {
  BASIS_POINTS_IN_WHOLE,
  type MarketingDatedTable,
  type MarketingPrices,
} from './marketing-prices.js';

// ── The life a contract and an annex share (§7.1) ───────────────────────────

export const MARKETING_AGREEMENT_STATUSES = [
  'draft',
  'underApproval',
  'approved',
  'active',
  'terminated',
] as const;
export const MarketingAgreementStatusSchema = z.enum(MARKETING_AGREEMENT_STATUSES);
export type MarketingAgreementStatus = z.infer<typeof MarketingAgreementStatusSchema>;

/** The two kinds of document, by the name the audit, the files and the realtime layer give them. */
export const MARKETING_AGREEMENT_KINDS = ['contract', 'annex'] as const;
export type MarketingAgreementKind = (typeof MARKETING_AGREEMENT_KINDS)[number];

/** What a document's state lets somebody do; the last two are a contract's alone. */
export const MARKETING_AGREEMENT_ACTS = [
  'edit',
  'delete',
  'submit',
  'withdraw',
  'decide',
  'reopen',
  'sign',
  'register',
  'addAnnex',
  'terminate',
] as const;
export type MarketingAgreementAct = (typeof MARKETING_AGREEMENT_ACTS)[number];

/** The states each act starts from. A paper may be added or let go of in any. */
export const MARKETING_ACT_FROM: Readonly<
  Record<MarketingAgreementAct, readonly MarketingAgreementStatus[]>
> = {
  edit: ['draft'],
  delete: ['draft'],
  submit: ['draft'],
  withdraw: ['underApproval'],
  decide: ['underApproval'],
  reopen: ['approved'],
  sign: ['approved'],
  register: ['draft'],
  addAnnex: ['active', 'terminated'],
  // Again from `terminated`, to correct the last day.
  terminate: ['active', 'terminated'],
};

/** The states in which a document counts: its days, and its prices. */
export const MARKETING_IN_FORCE_STATUSES = ['active', 'terminated'] as const;

/** How a round of approval ended with the document a draft again. */
export const MARKETING_ROUND_ENDINGS = ['rejected', 'withdrawn', 'reopened'] as const;
export type MarketingRoundEnding = (typeof MARKETING_ROUND_ENDINGS)[number];

/** The request types on the approval engine. */
export const MARKETING_APPROVAL_TYPES: Readonly<Record<MarketingAgreementKind, string>> = {
  contract: 'marketing.contract',
  annex: 'marketing.annex',
};

/** The chain both types start with (§13, D1): two steps, each on a key of its own. */
export const MARKETING_APPROVAL_STEPS: ApprovalStep[] = [
  {
    permissionKey: 'marketingContract.approve',
    level: 'organization',
    label: {
      ar: 'اعتماد مدير التسويق والتعاقدات',
      en: 'Approval of the marketing and contracts manager',
    },
  },
  {
    permissionKey: 'marketingContract.approveFinal',
    level: 'organization',
    label: { ar: 'اعتماد المدير العام', en: 'Approval of the general manager' },
  },
];

/** Why a submission found nobody to put the document to: `MARKETING_APPROVAL_CHAIN_MISSING`'s codes. */
export const MARKETING_CHAIN_PROBLEMS = ['noChain', 'emptyStep', 'onlySubmitter'] as const;
export type MarketingChainProblem = (typeof MARKETING_CHAIN_PROBLEMS)[number];

/** Why this reader may not decide: `MARKETING_APPROVAL_REFUSED`'s codes. */
export const MARKETING_DECISION_REFUSALS = [
  'ownSubmission',
  'decidedAnotherStep',
  'notYourStep',
] as const;
export type MarketingDecisionRefusal = (typeof MARKETING_DECISION_REFUSALS)[number];

// ── Codes ───────────────────────────────────────────────────────────────────

/** «MC-00001»: permanent, and never reused. */
export const MARKETING_CONTRACT_CODE_PREFIX = 'MC';
export const MARKETING_CONTRACT_CODE_DIGITS = 5;

export const formatMarketingContractCode = (seq: number): string =>
  `${MARKETING_CONTRACT_CODE_PREFIX}-${String(seq).padStart(MARKETING_CONTRACT_CODE_DIGITS, '0')}`;

/** The number a contract's code carries, or null for a text the formatter does not write. */
export const parseMarketingContractCode = (code: string): number | null => {
  const digits = /^MC-(\d{5,})$/u.exec(code)?.[1];
  if (digits === undefined) return null;
  const seq = Number(digits);
  return Number.isSafeInteger(seq) && seq > 0 && formatMarketingContractCode(seq) === code
    ? seq
    : null;
};

// ── Field shapes ────────────────────────────────────────────────────────────

const version = zod3Number().check(integer()).min(0);
/** The version beside a file or on a DELETE, which arrive as text. */
const textVersion = zod3CoercedNumber().check(integer()).min(0);
const day = z.string().refine(isYmd, { message: 'must be a real YYYY-MM-DD date' });
const text = (max: number) => z.string().trim().min(1).check(utf16Max(max));
const longText = text(4000).nullable();
const basisPoints = (max: number) => zod3Number().check(integer()).min(0).max(max);

export const MARKETING_CONTRACT_MAX_SERVICES = 10;
export const MARKETING_CONTRACT_MAX_SIGNATORIES = 10;
export const MARKETING_CONTRACT_MAX_PAPERS = 40;
export const MARKETING_CONTRACT_MAX_TERM_MONTHS = 600;

export const MARKETING_RENEWAL_MODES = ['automatic', 'byAgreement', 'none'] as const;
export const MarketingRenewalModeSchema = z.enum(MARKETING_RENEWAL_MODES);
export type MarketingRenewalMode = z.infer<typeof MarketingRenewalModeSchema>;

/** What happens at a contract's end, as the contract says it. */
export const MarketingRenewalSchema = z
  .object({
    mode: MarketingRenewalModeSchema,
    /** The notice to give before the end; null when the contract states none. */
    noticeDays: zod3Number().check(integer()).min(0).max(3650).nullable(),
    /** The yearly increase, in hundredths of a percent; null when it states none. */
    increaseBasisPoints: basisPoints(BASIS_POINTS_IN_WHOLE * 10).nullable(),
    note: text(1000).nullable(),
  })
  .strict();
export type MarketingRenewal = z.infer<typeof MarketingRenewalSchema>;

export const MarketingSignatorySchema = z
  .object({ name: text(200), role: text(200).nullable() })
  .strict();
export type MarketingSignatory = z.infer<typeof MarketingSignatorySchema>;

const contractFields = {
  clientId: objectId(),
  serviceIds: z
    .array(objectId())
    .min(1)
    .max(MARKETING_CONTRACT_MAX_SERVICES)
    .refine((ids) => new Set(ids.map((id) => id.toLowerCase())).size === ids.length, {
      message: 'a service is named once',
    }),
  title: text(200),
  /** The contract's number in the client's own files. */
  clientReference: text(100).nullable(),
  startsOn: day,
  termMonths: zod3Number()
    .check(integer())
    .min(1)
    .max(MARKETING_CONTRACT_MAX_TERM_MONTHS)
    .nullable(),
  /** Null: worked out from the term. */
  endsOn: day.nullable(),
  renewal: MarketingRenewalSchema,
  /** Null: the contract does not say. */
  vatBasisPoints: basisPoints(BASIS_POINTS_IN_WHOLE).nullable(),
  paymentTerms: longText,
  penalties: longText,
  notes: longText,
  ourSignatory: MarketingSignatorySchema.nullable(),
  clientSignatories: z.array(MarketingSignatorySchema).max(MARKETING_CONTRACT_MAX_SIGNATORIES),
};

/**
 * The contract's texts that may state an amount: sent, and taken, only where the prices are shown (§8).
 * `renewal.note` is one too.
 */
export const MARKETING_WITHHELD_CONTRACT_TEXTS = ['paymentTerms', 'penalties', 'notes'] as const;

export const CreateMarketingContractSchema = z
  .object({
    ...contractFields,
    clientReference: contractFields.clientReference.default(null),
    termMonths: contractFields.termMonths.default(null),
    endsOn: contractFields.endsOn.default(null),
    vatBasisPoints: contractFields.vatBasisPoints.default(null),
    paymentTerms: longText.default(null),
    penalties: longText.default(null),
    notes: longText.default(null),
    ourSignatory: contractFields.ourSignatory.default(null),
    clientSignatories: contractFields.clientSignatories.default([]),
  })
  .strict();
export type CreateMarketingContract = z.infer<typeof CreateMarketingContractSchema>;

/** Only while it is a draft. A field left out stays as it is; null clears one that may be empty. */
export const UpdateMarketingContractSchema = z
  .object({
    clientId: contractFields.clientId.optional(),
    serviceIds: contractFields.serviceIds.optional(),
    title: contractFields.title.optional(),
    clientReference: contractFields.clientReference.optional(),
    startsOn: contractFields.startsOn.optional(),
    termMonths: contractFields.termMonths.optional(),
    endsOn: contractFields.endsOn.optional(),
    renewal: contractFields.renewal.optional(),
    vatBasisPoints: contractFields.vatBasisPoints.optional(),
    paymentTerms: longText.optional(),
    penalties: longText.optional(),
    notes: longText.optional(),
    ourSignatory: contractFields.ourSignatory.optional(),
    clientSignatories: contractFields.clientSignatories.optional(),
    version,
  })
  .strict();
export type UpdateMarketingContract = z.infer<typeof UpdateMarketingContractSchema>;

export const MARKETING_ANNEX_KINDS = ['amendment', 'renewal', 'correction'] as const;
export const MarketingAnnexKindSchema = z.enum(MARKETING_ANNEX_KINDS);
export type MarketingAnnexKind = z.infer<typeof MarketingAnnexKindSchema>;

const annexFields = {
  /** Whoever reads the contract sees it, so no price is written here. */
  subject: text(200),
  notes: longText,
  effectiveFrom: day,
  /** The contract's end from now on; null leaves it. */
  newEndsOn: day.nullable(),
};

/** What a raise may be asked for: a copied table's prices, up by this much. */
const increase = basisPoints(BASIS_POINTS_IN_WHOLE * 10)
  .nullable()
  .default(null);

export const CreateMarketingAnnexSchema = z
  .object({
    ...annexFields,
    kind: MarketingAnnexKindSchema,
    notes: longText.default(null),
    newEndsOn: annexFields.newEndsOn.default(null),
    /** With a price table of its own, copied from the contract's latest on that day. */
    changesPrices: z.boolean(),
    increaseBasisPoints: increase,
  })
  .strict()
  .refine((annex) => annex.changesPrices || annex.increaseBasisPoints === null, {
    path: ['increaseBasisPoints'],
    message: 'a raise needs a price table',
  });
export type CreateMarketingAnnex = z.infer<typeof CreateMarketingAnnexSchema>;

export const UpdateMarketingAnnexSchema = z
  .object({
    subject: annexFields.subject.optional(),
    notes: longText.optional(),
    effectiveFrom: annexFields.effectiveFrom.optional(),
    newEndsOn: annexFields.newEndsOn.optional(),
    version,
  })
  .strict();
export type UpdateMarketingAnnex = z.infer<typeof UpdateMarketingAnnexSchema>;

// ── The acts' bodies ────────────────────────────────────────────────────────

/** A submission, and a reopening. */
export const MarketingAgreementActSchema = z.object({ version }).strict();
export type MarketingAgreementActBody = z.infer<typeof MarketingAgreementActSchema>;

/** `?version=` on a DELETE, which carries no body. */
export const MarketingAgreementVersionQuerySchema = z.object({ version: textVersion }).strict();
export type MarketingAgreementVersionQuery = z.infer<typeof MarketingAgreementVersionQuerySchema>;

export const DecideMarketingAgreementSchema = DecideApprovalSchema.extend({ version })
  .strict()
  .refine((body) => body.decision === 'approved' || (body.comment ?? '').trim() !== '', {
    path: ['comment'],
    message: 'a rejection says why',
  });
export type DecideMarketingAgreement = z.infer<typeof DecideMarketingAgreementSchema>;

/** Beside the signed copy, in a signing and in a registration. */
export const SignMarketingAgreementSchema = z
  .object({ signedOn: day, version: textVersion })
  .strict();
export type SignMarketingAgreement = z.infer<typeof SignMarketingAgreementSchema>;

export const TerminateMarketingContractSchema = z
  .object({
    /** The last day it covers. */
    terminatedOn: day,
    reason: text(1000),
    version,
  })
  .strict();
export type TerminateMarketingContract = z.infer<typeof TerminateMarketingContractSchema>;

/** `POST /price-tables/:id/base`: the table copied again from the contract's latest on its day. */
export const RebaseMarketingPriceTableSchema = z
  .object({ increaseBasisPoints: increase, version })
  .strict();
export type RebaseMarketingPriceTable = z.infer<typeof RebaseMarketingPriceTableSchema>;

// ── The arithmetic of a term (§5.5) ─────────────────────────────────────────

const pad = (value: number, width: number): string => String(value).padStart(width, '0');

/**
 * The last day of a term of `months` from `startsOn`: the day before the same day of the month that
 * many months later, or that month's last day when it has no such day.
 */
export const marketingTermEnd = (startsOn: string, months: number): string => {
  const [year = 0, month = 1, dayOfMonth = 1] = startsOn.split('-').map(Number);
  const at = year * 12 + (month - 1) + months;
  const toYear = Math.floor(at / 12);
  const toMonth = (at % 12) + 1;
  const daysInMonth = new Date(Date.UTC(toYear, toMonth, 0)).getUTCDate();
  const monthText = `${pad(toYear, 4)}-${pad(toMonth, 2)}`;
  return dayOfMonth > daysInMonth
    ? `${monthText}-${pad(daysInMonth, 2)}`
    : addDaysYmd(`${monthText}-${pad(dayOfMonth, 2)}`, -1);
};

/** The dates a contract is read by. */
export interface MarketingContractDates {
  startsOn: string;
  endsOn: string;
  termMonths: number | null;
  renewalMode: MarketingRenewalMode;
  /** The end an active annex gives, which stands before the contract's own. */
  annexEndsOn: string | null;
  terminatedOn: string | null;
}

/** The contract's end: an annex's, or its own. An automatic renewal goes on past it. */
export const marketingContractEnd = (
  contract: Pick<MarketingContractDates, 'endsOn' | 'annexEndsOn'>,
): string => contract.annexEndsOn ?? contract.endsOn;

/** The last day the contract covers; null when it renews by itself and nobody has ended it. */
export const marketingLastDay = (contract: MarketingContractDates): string | null => {
  const end = contract.renewalMode === 'automatic' ? null : marketingContractEnd(contract);
  if (contract.terminatedOn === null) return end;
  return end === null || contract.terminatedOn < end ? contract.terminatedOn : end;
};

/** Does a contract that is active or terminated cover this day? */
export const marketingCoversDay = (contract: MarketingContractDates, on: string): boolean => {
  const last = marketingLastDay(contract);
  return contract.startsOn <= on && (last === null || on <= last);
};

/** Do two contracts cover one day? Asked of two that are active or terminated. */
export const marketingPeriodsMeet = (
  left: MarketingContractDates,
  right: MarketingContractDates,
): boolean => {
  const startsBeforeEnd = (one: MarketingContractDates, other: MarketingContractDates): boolean => {
    const last = marketingLastDay(other);
    return last === null || one.startsOn <= last;
  };
  return startsBeforeEnd(left, right) && startsBeforeEnd(right, left);
};

/**
 * The end of the term `today` falls in. For a contract that renews by itself, the terms after its end
 * are counted from the day after it; for any other, and one ended early, its last day.
 */
export const marketingTermEndsOn = (contract: MarketingContractDates, today: string): string => {
  const end = marketingContractEnd(contract);
  if (contract.terminatedOn !== null) return marketingLastDay(contract) ?? contract.terminatedOn;
  if (contract.renewalMode !== 'automatic' || contract.termMonths === null) return end;
  const again = addDaysYmd(end, 1);
  let termEnd = end;
  for (let terms = 1; termEnd < today; terms += 1) {
    termEnd = marketingTermEnd(again, terms * contract.termMonths);
  }
  return termEnd;
};

/** Where an active contract stands: nothing to do, near the end of its term, or past its end. */
export const MARKETING_CONTRACT_STANDINGS = ['endingSoon', 'pastEnd'] as const;
export const MarketingContractStandingSchema = z.enum(MARKETING_CONTRACT_STANDINGS);
export type MarketingContractStanding = z.infer<typeof MarketingContractStandingSchema>;

/** The first day somebody is told of a term's end: the notice the contract asks for, and the lead. */
export const marketingWarnsFrom = (
  termEndsOn: string,
  noticeDays: number | null,
  leadDays: number,
): string => addDaysYmd(termEndsOn, -((noticeDays ?? 0) + leadDays));

/**
 * §7.1, never stored. Near the end of a term comes first, since that is when somebody has something to
 * decide; a contract past its end that renews by itself is then marked for review until then.
 */
export const marketingContractStanding = (
  contract: MarketingContractDates & {
    status: MarketingAgreementStatus;
    noticeDays: number | null;
  },
  today: string,
  leadDays: number,
): MarketingContractStanding | null => {
  if (contract.status !== 'active') return null;
  const termEnd = marketingTermEndsOn(contract, today);
  if (termEnd >= today && marketingWarnsFrom(termEnd, contract.noticeDays, leadDays) <= today) {
    return 'endingSoon';
  }
  return marketingContractEnd(contract) < today ? 'pastEnd' : null;
};

// ── What is wrong with a document's dates (`MARKETING_DATES_INVALID`) ────────

export const MARKETING_DATE_PROBLEMS = [
  /** Nothing says when it ends, or a renewal gives no new end. */
  'required',
  /** An end before its own start. */
  'beforeStart',
  /** Before the contract's first day. */
  'beforeContract',
  /** After the last day of a contract that was ended. */
  'afterLastDay',
  /** After a contract's end, which nothing moves. */
  'afterEnd',
  /** A day that has not come. */
  'inFuture',
] as const;
export type MarketingDateProblemKind = (typeof MARKETING_DATE_PROBLEMS)[number];
export interface MarketingDateProblem {
  field: string;
  problem: MarketingDateProblemKind;
}

/** A contract's own dates (§5.5), its end already worked out from the term where none was typed. */
export const marketingContractDateProblem = (contract: {
  startsOn: string;
  endsOn: string | null;
  termMonths: number | null;
  renewalMode: MarketingRenewalMode;
}): MarketingDateProblem | null => {
  if (contract.endsOn === null) return { field: 'endsOn', problem: 'required' };
  if (contract.endsOn < contract.startsOn) return { field: 'endsOn', problem: 'beforeStart' };
  // The terms after its end are as long as the one it states.
  if (contract.renewalMode === 'automatic' && contract.termMonths === null) {
    return { field: 'termMonths', problem: 'required' };
  }
  return null;
};

/** An annex's dates beside its contract's (§5.6). */
export const marketingAnnexDateProblem = (
  annex: { kind: MarketingAnnexKind; effectiveFrom: string; newEndsOn: string | null },
  contract: MarketingContractDates,
): MarketingDateProblem | null => {
  if (annex.effectiveFrom < contract.startsOn) {
    return { field: 'effectiveFrom', problem: 'beforeContract' };
  }
  if (contract.terminatedOn !== null && annex.effectiveFrom > contract.terminatedOn) {
    return { field: 'effectiveFrom', problem: 'afterLastDay' };
  }
  if (annex.newEndsOn === null) {
    if (annex.kind === 'renewal') return { field: 'newEndsOn', problem: 'required' };
    return contract.renewalMode !== 'automatic' &&
      annex.effectiveFrom > marketingContractEnd(contract)
      ? { field: 'effectiveFrom', problem: 'afterEnd' }
      : null;
  }
  return annex.newEndsOn < annex.effectiveFrom
    ? { field: 'newEndsOn', problem: 'beforeStart' }
    : null;
};

/** The last day a termination gives a contract. */
export const marketingTerminationProblem = (
  terminatedOn: string,
  contract: MarketingContractDates,
): MarketingDateProblem | null => {
  if (terminatedOn < contract.startsOn) return { field: 'terminatedOn', problem: 'beforeContract' };
  return contract.renewalMode !== 'automatic' && terminatedOn > marketingContractEnd(contract)
    ? { field: 'terminatedOn', problem: 'afterEnd' }
    : null;
};

/**
 * What a renewal annex starts from, for the person to change (§7.1): the day after the term that runs
 * `today`, since a contract that renews by itself may be terms past the end written in it.
 */
export const marketingRenewalDraft = (
  contract: MarketingContractDates & { increaseBasisPoints: number | null },
  today: string,
): { effectiveFrom: string; newEndsOn: string | null; increaseBasisPoints: number | null } => {
  const effectiveFrom = addDaysYmd(marketingTermEndsOn(contract, today), 1);
  return {
    effectiveFrom,
    newEndsOn:
      contract.termMonths === null ? null : marketingTermEnd(effectiveFrom, contract.termMonths),
    increaseBasisPoints: contract.increaseBasisPoints,
  };
};

// ── Papers ──────────────────────────────────────────────────────────────────

/** The file category a contract's and an annex's papers are filed in. */
export const MARKETING_CONTRACT_PAPERS_FILE_CATEGORY = 'marketing-contract-papers';
export const MARKETING_CONTRACT_PAPER_MIMES = MARKETING_CLIENT_PAPER_MIMES;
/** A scanned contract runs to many pages. */
export const MARKETING_CONTRACT_PAPER_MAX_MB = 20;

export interface MarketingAgreementPaperDto extends Omit<MarketingClientPaperDto, 'kindId'> {
  /** Null on the signed copy, which is of no kind of the list. */
  kindId: string | null;
  isSignedCopy: boolean;
}

// ── The register ────────────────────────────────────────────────────────────

const contractFilters = {
  /** The code, the title, the client's reference, and the client's code and names. */
  search: z.string().trim().check(utf16Max(200)).optional(),
  status: MarketingAgreementStatusSchema.optional(),
  clientId: objectId().optional(),
  serviceId: objectId().optional(),
  standing: MarketingContractStandingSchema.optional(),
};
export const ListMarketingContractsQuerySchema =
  PaginationQuerySchema.extend(contractFilters).strict();
export type ListMarketingContractsQuery = z.infer<typeof ListMarketingContractsQuerySchema>;

export const ExportMarketingContractsQuerySchema = z
  .object({ ...contractFilters, locale: LocaleSchema.default('ar') })
  .strict();
export type ExportMarketingContractsQuery = z.infer<typeof ExportMarketingContractsQuerySchema>;

export interface MarketingClientRefDto {
  id: string;
  code: string;
  name: LocalizedString;
}

export interface MarketingContractServiceDto {
  id: string;
  name: LocalizedString;
  line: MarketingServiceLine;
}

/** A contract's row in the register: no price, and no text that may state one. */
export interface MarketingContractDto {
  id: string;
  code: string;
  title: string;
  clientReference: string | null;
  client: MarketingClientRefDto;
  services: MarketingContractServiceDto[];
  status: MarketingAgreementStatus;
  startsOn: string;
  /** As the contract states it, and as an active annex does. */
  endsOn: string;
  annexEndsOn: string | null;
  /** The end of the term today falls in, or its last day once ended. */
  termEndsOn: string;
  terminatedOn: string | null;
  termMonths: number | null;
  renewalMode: MarketingRenewalMode;
  standing: MarketingContractStanding | null;
  /** Signed before the system, and entered without the chain (§7.2). */
  registered: boolean;
  version: number;
  createdAt: string;
  updatedAt: string;
}

/** A round that ended with the document a draft again. */
export interface MarketingApprovalRoundDto {
  round: number;
  endedBy: MarketingRoundEnding;
  at: string;
  /** Without their comments where the prices are withheld. */
  steps: ApprovalEntryDto[];
}

/** What a contract's page and an annex's page read alike. */
export interface MarketingAgreementDto {
  signedOn: string | null;
  submittedAt: string | null;
  submittedByName: string | null;
  /** Whether this reader sees prices, the papers and the texts that may state an amount (§8). */
  pricesShown: boolean;
  papers: MarketingAgreementPaperDto[];
  /** Null before the first submission of the round. */
  trail: ApprovalTrailDto | null;
  rounds: MarketingApprovalRoundDto[];
  /** What this reader may do now, by their keys, the document's state and the chain. */
  acts: MarketingAgreementAct[];
}

/** A table as the contract's page lists it. */
export interface MarketingPriceTableRefDto extends MarketingDatedTable {
  id: string;
  /** Null for the contract's own. */
  annexId: string | null;
  annexNo: number | null;
  status: MarketingAgreementStatus;
  /** The one that prices today. */
  inForceToday: boolean;
}

export interface MarketingAnnexDto {
  id: string;
  contractId: string;
  no: number;
  kind: MarketingAnnexKind;
  subject: string;
  status: MarketingAgreementStatus;
  signedOn: string | null;
  effectiveFrom: string;
  newEndsOn: string | null;
  /** Its price table; null when it changes none. */
  priceTableId: string | null;
  registered: boolean;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface MarketingContractDetailDto extends MarketingContractDto, MarketingAgreementDto {
  terminationReason: string | null;
  renewal: MarketingRenewal;
  vatBasisPoints: number | null;
  paymentTerms: string | null;
  penalties: string | null;
  notes: string | null;
  ourSignatory: MarketingSignatory | null;
  clientSignatories: MarketingSignatory[];
  /** By number, newest last. */
  annexes: MarketingAnnexDto[];
  /** By date, and by the order they became active in. */
  tables: MarketingPriceTableRefDto[];
}

export interface MarketingAnnexDetailDto extends MarketingAnnexDto, MarketingAgreementDto {
  notes: string | null;
  /** The contract it changes, with what its dates are checked against. */
  contract: MarketingContractDto;
}

// ── A price table's page ────────────────────────────────────────────────────

export interface MarketingPricedAreaDto {
  id: string;
  name: LocalizedString;
  insideAreaId: string | null;
  isActive: boolean;
}

export interface MarketingCurrencyDto {
  id: string;
  code: string;
  name: string;
  isActive: boolean;
  isPound: boolean;
}

/** A table with everything its page names, so that whoever reads the prices needs no other key. */
export interface MarketingPriceTableDto extends MarketingPrices {
  id: string;
  contract: Pick<MarketingContractDto, 'id' | 'code' | 'title' | 'client'>;
  annex: Pick<MarketingAnnexDto, 'id' | 'no' | 'kind' | 'subject'> | null;
  status: MarketingAgreementStatus;
  effectiveFrom: string;
  /** The table it was copied from; null for a contract's first, and after one never copied. */
  base: (MarketingPrices & { id: string; effectiveFrom: string }) | null;
  /** The base is no longer the contract's latest table on this one's date (§5.7). */
  outdated: boolean;
  /** A later-dated table already active: this change is not in it, and ends on its date. */
  laterTable: { id: string; effectiveFrom: string; annexNo: number | null } | null;
  /** The contract's services that take rows, first; the others take none yet. */
  services: MarketingContractServiceDto[];
  /** Every area, a retired one too: the routes name some, and others sit inside them. */
  areas: MarketingPricedAreaDto[];
  /** Null while Operations' list does not answer: the table can be read, and not saved. */
  currencies: MarketingCurrencyDto[] | null;
  mayEdit: boolean;
  version: number;
  updatedAt: string;
}

/** The lines of business whose services take price rows; the others' come with their phase (§12). */
export const MARKETING_PRICED_LINES: readonly MarketingServiceLine[] = ['cashTransport'];

// ── Settings and notices ────────────────────────────────────────────────────

export const MarketingSettingKeys = {
  /** Days of warning before a contract's notice period, or before its end when it states none. */
  EndWarningDays: 'marketing.contracts.endWarningDays',
  /** The last signing day a document may be registered with (§7.2); empty: none. */
  LastRegisteredSigningDay: 'marketing.contracts.lastRegisteredSigningDay',
} as const;

export const MarketingTemplates = {
  AwaitingDecision: 'marketing.agreement.awaitingDecision',
  Approved: 'marketing.agreement.approved',
  Rejected: 'marketing.agreement.rejected',
  ReadyToSign: 'marketing.agreement.readyToSign',
  TermEnding: 'marketing.contract.termEnding',
} as const;
