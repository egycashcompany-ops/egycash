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
): string =>
  detail.kind === 'purchaseRequest'
    ? t('executive.decision.purchaseRequest', { count: formatNumber(detail.lineCount, locale) })
    : t('executive.decision.leaveRequest', {
        type:
          detail.leaveType === null
            ? t('executive.decision.leave')
            : localized(detail.leaveType, locale),
        name: requesterName,
      });

/** The line under it: its number, who asked, from where, and the days that matter. */
export const decisionMeta = (
  t: Translate,
  locale: Locale,
  decision: ExecutiveDecisionDto,
  branchName: string | null,
): string => {
  const { detail } = decision;
  const days =
    detail.kind === 'purchaseRequest'
      ? detail.neededBy === null
        ? null
        : t('executive.decision.neededBy', { day: formatDate(detail.neededBy, locale) })
      : t('executive.decision.leaveDays', {
          from: formatDate(detail.startDate, locale),
          to: formatDate(detail.endDate, locale),
          days: formatNumber(detail.days, locale),
        });
  return [
    decision.number,
    detail.kind === 'purchaseRequest' ? decision.requesterName : null,
    decision.departmentName === null ? null : localized(decision.departmentName, locale),
    branchName,
    days,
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
