// How one day of somebody's went, in a few words and the colour of its state: the one thing a line of
// their record has to say.
import type { SheetBucket } from '../sheet-buckets';
import { lateWord, stateWord } from './stamps';
import { shortDuration } from './view-format';
import type { ViewLabels } from './view-labels';
import type { EmployeeDay, ViewStatus } from './view-types';

const COLOUR: Record<ViewStatus, SheetBucket> = {
  present: 'onTime',
  mission: 'onTime',
  late: 'late',
  lateAndEarly: 'late',
  earlyLeave: 'earlyLeaveCol',
  incomplete: 'onTime',
  checkedOutOnly: 'noCheckIn',
  absent: 'absent',
  onLeave: 'onLeave',
  notYetIn: 'notYetIn',
  noSchedule: 'noSchedule',
  noRecord: 'noRecord',
  dayOff: 'offDay',
  holiday: 'offDay',
  substituteDay: 'offDay',
  other: 'other',
};

/** `live`: the day is not over, so a check-out nobody made yet is not missing. */
export const dayVerdict = (
  d: Pick<
    EmployeeDay,
    'status' | 'lateMinutes' | 'completedShift' | 'earlyLeave' | 'shortfall' | 'expected'
  >,
  words: Pick<ViewLabels, 't' | 'status'>,
  live: boolean,
): { text: string; colour: SheetBucket } => {
  const { t } = words;
  const late = d.lateMinutes ?? 0;
  const early = d.status === 'earlyLeave' || d.status === 'lateAndEarly' ? (d.earlyLeave ?? 0) : 0;
  // With no hours to be on time for, they came.
  const came = d.expected === null ? words.status('present') : t('onTime');
  const said = [
    ...(late > 0 ? [lateWord(d, words)] : []),
    ...(early > 0 ? [t('earlyBy', { time: shortDuration(early) })] : []),
    ...(d.status === 'incomplete' && !live ? [...(late > 0 ? [] : [came]), t('noCheckOut')] : []),
  ];
  if (said.length > 0) {
    return {
      text: said.join(' · '),
      colour: late === 0 ? COLOUR[d.status] : d.completedShift ? 'lateDone' : 'late',
    };
  }
  // There on time, but the hours came out short.
  if (d.status === 'present' && (d.shortfall ?? 0) > 0) {
    return {
      text: t('shortBy', { time: shortDuration(d.shortfall ?? 0) }),
      colour: 'earlyLeaveCol',
    };
  }
  return d.status === 'present' || d.status === 'incomplete'
    ? { text: came, colour: 'onTime' }
    : { text: stateWord(d.status, words, live), colour: COLOUR[d.status] };
};
