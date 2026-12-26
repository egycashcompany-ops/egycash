// How a contract and an annex are read on their pages (design §7, §10): the colours of their states, the
// order their acts stand in, and a day or a percentage in the reader's language. Pure.
import {
  BASIS_POINTS_IN_WHOLE,
  type ApprovalOutcome,
  type Locale,
  type MarketingAgreementAct,
  type MarketingAgreementKind,
  type MarketingAgreementStatus,
  type MarketingApprovalRoundDto,
  type MarketingContractDetailDto,
  type MarketingContractStanding,
} from '@ecms/contracts';
import { formatDate, formatPercent } from '../../../shared/lib/format';
import { type Tone } from '../../../shared/ui/Badge';

export const AGREEMENT_STATUS_TONE: Readonly<Record<MarketingAgreementStatus, Tone>> = {
  draft: 'neutral',
  underApproval: 'warning',
  approved: 'info',
  active: 'success',
  terminated: 'neutral',
};

export const STANDING_TONE: Readonly<Record<MarketingContractStanding, Tone>> = {
  endingSoon: 'warning',
  pastEnd: 'danger',
};

/** An earlier round holds only steps somebody decided, or that a decision passed over. */
export const ROUND_OUTCOME_TONE: Readonly<Record<ApprovalOutcome, Tone>> = {
  approved: 'success',
  rejected: 'danger',
  pending: 'warning',
  skipped: 'neutral',
  covered: 'neutral',
  unreached: 'neutral',
};

/**
 * The acts a page's header offers, in the order they stand there: what moves the document on is last,
 * where the eye ends. A decision stands in the approval panel, beside what it decides.
 */
export const HEADER_ACTS: readonly Exclude<MarketingAgreementAct, 'decide'>[] = [
  'delete',
  'edit',
  'withdraw',
  'reopen',
  'terminate',
  'addAnnex',
  'register',
  'submit',
  'sign',
];

/** An act's own word: a registration says of what, every other act the same of both. */
export const actWordKey = (act: MarketingAgreementAct, kind: MarketingAgreementKind): string =>
  `marketing.agreements.acts.${
    act === 'register' ? (kind === 'contract' ? 'registerContract' : 'registerAnnex') : act
  }`;

/** The round whose rejection made the document the draft it is now; null for any other draft. */
export const rejectedRound = (
  document: Pick<MarketingContractDetailDto, 'status' | 'rounds'>,
): MarketingApprovalRoundDto | null => {
  const last = document.rounds.at(-1);
  return document.status === 'draft' && last?.endedBy === 'rejected' ? last : null;
};

/** A Cairo day, read as the day it is wherever the browser is. */
export const formatDay = (day: string | null, locale: Locale): string =>
  formatDate(day === null ? null : `${day}T00:00:00`, locale);

/** Hundredths of a percent as a percentage: 1050 reads 10.5%. */
export const formatBasisPoints = (basisPoints: number | null, locale: Locale): string =>
  formatPercent(basisPoints === null ? null : basisPoints / 100, locale, {
    maximumFractionDigits: 2,
  });

/** A percentage as its box holds it. */
export const percentText = (basisPoints: number | null): string =>
  basisPoints === null ? '' : String(basisPoints / 100);

/**
 * What a percentage's box holds: null when it is empty, NaN when it is no percentage of two decimals
 * between nothing and `max`.
 */
export const basisPointsOf = (typed: string, max: number): number | null => {
  const value = typed.trim();
  if (value === '') return null;
  if (!/^\d+(\.\d{1,2})?$/u.test(value)) return Number.NaN;
  const basisPoints = Math.round(Number(value) * 100);
  return basisPoints <= max ? basisPoints : Number.NaN;
};

/** The most the contracts take: a yearly increase, or a raise, of ten times the price. */
export const INCREASE_MAX = BASIS_POINTS_IN_WHOLE * 10;

/** A whole number's box: null when it is empty, NaN when it is none of `min` to `max`. */
export const wholeNumberOf = (typed: string, min: number, max: number): number | null => {
  const value = typed.trim();
  if (value === '') return null;
  if (!/^\d+$/u.test(value)) return Number.NaN;
  return Number(value) >= min && Number(value) <= max ? Number(value) : Number.NaN;
};

/** Whether the page has an approval to show: the round that runs or an earlier one. A draft never submitted has neither. */
export const hasApproval = (
  document: Pick<MarketingContractDetailDto, 'trail' | 'rounds'>,
): boolean => document.trail !== null || document.rounds.length > 0;

/** How wide a page's cards stand: beside the approval, or over the whole row when there is none. */
export const mainColumn = (
  document: Pick<MarketingContractDetailDto, 'trail' | 'rounds'>,
): string => (hasApproval(document) ? 'lg:col-span-2' : 'lg:col-span-3');
