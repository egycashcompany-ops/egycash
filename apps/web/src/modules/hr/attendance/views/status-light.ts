// Each state's colour: the same in the graph, on its button and beside the people in it. The shades, one set
// for light and one for dark, are in `sheet-look.ts`.
import type { SheetBucket } from '../sheet-buckets';

export const STATUS_LIGHT: Record<SheetBucket, string> = {
  onTime: 'var(--st-ok)',
  late: 'var(--st-late)',
  lateDone: 'var(--st-done)',
  earlyLeaveCol: 'var(--st-early)',
  noCheckOut: 'var(--st-scan)',
  noCheckIn: 'var(--st-scan)',
  absent: 'var(--st-absent)',
  notYetIn: 'var(--st-plain)',
  onLeave: 'var(--st-leave)',
  noRecord: 'var(--st-plain)',
  noSchedule: 'var(--st-plain)',
  offDay: 'var(--st-plain)',
};

/** The same, bright enough for the dark card. */
export const STATUS_ON_CARD: Record<SheetBucket, string> = {
  onTime: 'var(--sea-ok)',
  late: 'var(--sea-late)',
  lateDone: 'var(--sea-done)',
  earlyLeaveCol: '#e8c14a',
  noCheckOut: '#7db4f5',
  noCheckIn: '#7db4f5',
  absent: '#ff7d8d',
  notYetIn: '#b4b9e2',
  onLeave: '#4fcbd6',
  noRecord: '#b4b9e2',
  noSchedule: '#b4b9e2',
  offDay: '#b4b9e2',
};
