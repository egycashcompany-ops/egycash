// What a request awaiting a decision is called, and how long it has waited — one wording for the
// decisions page, the overview's short list and the printed brief.
import { isPastPeriodLeave, type ExecutiveDecisionDto, type Locale } from '@ecms/contracts';
import {
  formatDate,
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

/** The days that matter, or whom the request is about. */
const particulars = (
  t: Translate,
  locale: Locale,
  detail: ExecutiveDecisionDto['detail'],
): string | null => {
  switch (detail.kind) {
    case 'purchaseRequest':
      return detail.neededBy === null
        ? null
        : t('executive.decision.neededBy', { day: formatDate(detail.neededBy, locale) });
    case 'leaveRequest':
      return t('executive.decision.leaveDays', {
        from: formatDate(detail.startDate, locale),
        to: formatDate(detail.endDate, locale),
        days: formatNumber(detail.days, locale),
      });
    default:
      return localized(detail.clientName, locale);
  }
};

/** The line under it: its number, who asked, from where, and the days or the client it is about. */
export const decisionMeta = (
  t: Translate,
  locale: Locale,
  decision: ExecutiveDecisionDto,
  branchName: string | null,
): string => {
  const { detail } = decision;
  return [
    decision.number,
    // A leave's title names its person.
    detail.kind === 'leaveRequest' ? null : decision.requesterName,
    decision.departmentName === null ? null : localized(decision.departmentName, locale),
    branchName,
    particulars(t, locale, detail),
    detail.kind === 'leaveRequest' &&
    isPastPeriodLeave({ startDate: detail.startDate, filedAt: decision.waitingSince })
      ? t('leave.request.pastPeriod')
      : null,
  ]
    .filter((part) => part !== null && part !== '')
    .join(' · ');
};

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
