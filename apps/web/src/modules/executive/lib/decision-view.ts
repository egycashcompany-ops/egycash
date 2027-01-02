// What a request awaiting a decision is called, and how long it has waited — one wording for the
// decisions page and its dialogs, the overview's short list and the printed brief.
import { isPastPeriodLeave, type ExecutiveDecisionDto, type Locale } from '@ecms/contracts';
import {
  formatDate,
  formatMoney,
  formatNumber,
  formatRelativeTime,
  localized,
} from '../../../shared/lib/format';
import { type Translate } from './figure-view';

export const decisionTitle = (
  t: Translate,
  locale: Locale,
  { detail, requesterName }: Pick<ExecutiveDecisionDto, 'detail' | 'requesterName'>,
): string => {
  switch (detail.kind) {
    case 'purchaseRequest':
      return t('executive.decision.purchaseRequest', {
        count: formatNumber(detail.lineCount, locale),
      });
    case 'purchaseOrder':
      return t('executive.decision.purchaseOrder', {
        count: formatNumber(detail.lineCount, locale),
      });
    case 'stockAdjustment':
      return t('executive.decision.stockAdjustment', {
        count: formatNumber(detail.lineCount, locale),
      });
    case 'materialRequest':
      return t('executive.decision.materialRequest', {
        count: formatNumber(detail.lineCount, locale),
      });
    case 'leaveRequest':
      return t('executive.decision.leaveRequest', {
        type:
          detail.leaveType === null
            ? t('executive.decision.leave')
            : localized(detail.leaveType, locale),
        name: requesterName,
      });
    case 'marketingContract':
      return t('executive.decision.marketingContract', { title: detail.title });
    case 'marketingAnnex':
      return t('executive.decision.marketingAnnex', { title: detail.title });
  }
};

/**
 * What matters most of it: the days, from whom an order buys and for how much, the warehouse an adjustment
 * puts right or a request asks, or whose contract it is.
 */
const decisionFacts = (
  t: Translate,
  locale: Locale,
  { detail, waitingSince }: ExecutiveDecisionDto,
): (string | null)[] => {
  switch (detail.kind) {
    case 'purchaseRequest':
      return [
        detail.neededBy === null
          ? null
          : t('executive.decision.neededBy', { day: formatDate(detail.neededBy, locale) }),
      ];
    case 'purchaseOrder':
      // Both null to a reader who may not open the order.
      return [
        detail.supplierName === null ? null : localized(detail.supplierName, locale),
        detail.finalTotal === null ? null : formatMoney(detail.finalTotal, detail.currency, locale),
      ];
    case 'stockAdjustment':
    case 'materialRequest':
      return [localized(detail.warehouseName, locale)];
    case 'leaveRequest':
      return [
        t('executive.decision.leaveDays', {
          from: formatDate(detail.startDate, locale),
          to: formatDate(detail.endDate, locale),
          days: formatNumber(detail.days, locale),
        }),
        isPastPeriodLeave({ startDate: detail.startDate, filedAt: waitingSince })
          ? t('leave.request.pastPeriod')
          : null,
      ];
    case 'marketingContract':
    case 'marketingAnnex':
      return [localized(detail.clientName, locale)];
  }
};

/** The line under it: its number, who asked, from where, and what matters most of it. */
export const decisionMeta = (
  t: Translate,
  locale: Locale,
  decision: ExecutiveDecisionDto,
  branchName: string | null,
): string =>
  [
    decision.number,
    // A leave's title names its person.
    decision.detail.kind === 'leaveRequest' ? null : decision.requesterName,
    decision.departmentName === null ? null : localized(decision.departmentName, locale),
    branchName,
    ...decisionFacts(t, locale, decision),
  ]
    .filter((part) => part !== null && part !== '')
    .join(' · ');

/** It and no other, for a button's name: two orders of two lines each share a title. */
export const decisionName = (
  t: Translate,
  locale: Locale,
  decision: Pick<ExecutiveDecisionDto, 'detail' | 'requesterName' | 'number'>,
): string => {
  const title = decisionTitle(t, locale, decision);
  return decision.number === null ? title : `${title} · ${decision.number}`;
};

/** All that its row says of it but its branch: what a dialog asks about, away from the row. */
export const decisionInFull = (
  t: Translate,
  locale: Locale,
  decision: ExecutiveDecisionDto,
): string =>
  [decisionTitle(t, locale, decision), decisionMeta(t, locale, decision, null)]
    .filter((part) => part !== '')
    .join(' · ');

const MINUTE = 60_000;

/** «قبل 3 أيام» — in minutes for the first hour, in hours until a day has passed, then in days. */
export const waitedFor = (since: string, now: Date, locale: Locale): string => {
  const minutes = Math.max(1, Math.floor((now.getTime() - new Date(since).getTime()) / MINUTE));
  if (minutes < 60) return formatRelativeTime(-minutes, 'minute', locale);
  const hours = Math.floor(minutes / 60);
  return hours < 24
    ? formatRelativeTime(-hours, 'hour', locale)
    : formatRelativeTime(-Math.floor(hours / 24), 'day', locale);
};
