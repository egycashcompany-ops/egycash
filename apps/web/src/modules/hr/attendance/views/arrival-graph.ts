// The measurements of the arrivals graph: how wide its columns are, where it begins and ends, and who
// stands in each column.
import type {
  AttendanceArrivalSlotDto,
  AttendanceSheetArrival,
  AttendanceShiftStartDepartmentDto,
  AttendanceShiftStartDto,
} from '@ecms/contracts';

/** A stretch of the day, in minutes after midnight; `to` is not in it. */
export interface CameBetween {
  from: number;
  to: number;
}

export interface ArrivalColumn extends CameBetween {
  onTime: number;
  /** Late, their hours not completed. */
  late: number;
  /** Late, and stayed on until they were. */
  lateDone: number;
  /** Nobody came for a long while before this one, and those hours are left out. */
  afterGap: boolean;
  /** Where its middle stands along the graph, 0 to 1. */
  along: number;
}

/** A time written under the graph, where it stands along it, 0 to 1. */
export interface ArrivalTime {
  at: number;
  along: number;
  /** A narrow screen has no room for it. */
  minor: boolean;
  /** People start work then: whose hour it is, unless it is most people's. Null: only a time. */
  start: AttendanceShiftStartDepartmentDto[] | null;
  /** The start before it is so near that its words go a line lower. */
  low: boolean;
}

export interface ArrivalAxis {
  columns: ArrivalColumn[];
  /** How wide it is, in columns, the cuts with them. */
  width: number;
  times: ArrivalTime[];
}

/** Wider columns when people came over a long stretch, so there are never too many to press. */
const STEPS = [5, 10, 15, 30, 60];
const MOST_COLUMNS = 40;
/** The graph always shows this much either side of the start of work. */
const AROUND = 30;
/** With no start of work to stand around, a few people's graph reaches this far either side of them. */
const AROUND_FEW = 60;
const FEW = 10;
/** An empty stretch longer than this is cut out, so a night shift does not squeeze the morning. */
const EMPTY = 60;
/** The room a time takes under the graph, and the room of a start of work with its words. */
const TIME_ROOM = 0.085;
/** The room of a time on a phone. */
const NARROW_ROOM = 0.24;
const START_ROOM = 0.16;
/** How far apart, in minutes, the plain times may be written. */
const APART = [30, 60, 120, 180, 240, 360];
/** The width of a cut, in columns. */
export const GAP_COLUMNS = 2;

/** The stretches of the day somebody came in, each on whole columns. */
const stretches = (times: readonly number[], step: number): CameBetween[] => {
  const found: CameBetween[] = [];
  for (const at of [...times].sort((a, b) => a - b)) {
    const from = Math.floor(at / step) * step;
    const last = found.at(-1);
    if (last !== undefined && from - last.to <= EMPTY) last.to = Math.max(last.to, from + step);
    else found.push({ from, to: from + step });
  }
  return found;
};

/** The arrivals of the people on time, of the late, or of the late who completed their hours. */
export const arrivalsOf = (
  everybody: readonly AttendanceArrivalSlotDto[],
  who: 'all' | AttendanceSheetArrival,
): AttendanceArrivalSlotDto[] =>
  who === 'all'
    ? [...everybody]
    : everybody
        .map(({ slot, count, late, lateDone }) => ({
          slot,
          count: { onTime: count - late - lateDone, late, lateDone }[who],
          late: who === 'late' ? late : 0,
          lateDone: who === 'lateDone' ? lateDone : 0,
        }))
        .filter((one) => one.count > 0);

/** `among`: everybody's arrivals, which set the hours, so they stay put when `slots` are only some. */
export const arrivalAxis = (
  slots: readonly AttendanceArrivalSlotDto[],
  dayStart: number | null,
  among: readonly AttendanceArrivalSlotDto[] = slots,
  shiftStarts: readonly AttendanceShiftStartDto[] = [],
): ArrivalAxis | null => {
  if (slots.length === 0) return null;
  const came = among.map((one) => one.slot);
  // A handful of arrivals in columns of minutes would be all peaks, and one alone a hill over the page.
  const few = dayStart === null && among.reduce((sum, one) => sum + one.count, 0) < FEW;
  const marks = [
    ...came,
    ...(few
      ? came.flatMap((at) => [Math.max(0, at - AROUND_FEW), Math.min(1439, at + AROUND_FEW)])
      : []),
    ...(dayStart === null ? [] : [Math.max(0, dayStart - AROUND), dayStart + AROUND]),
  ];
  const widthOf = (step: number): number =>
    stretches(marks, step).reduce((sum, one) => sum + (one.to - one.from) / step + GAP_COLUMNS, 0) -
    GAP_COLUMNS;
  const step = STEPS.find((one) => widthOf(one) <= MOST_COLUMNS && (!few || one >= 15)) ?? 60;
  const width = widthOf(step);

  const apart = (room: number): number =>
    APART.find((minutes) => minutes / step / width >= room) ?? 720;
  const every = apart(TIME_ROOM);
  const everyNarrow = apart(NARROW_ROOM);

  const columns: ArrivalColumn[] = [];
  const times: ArrivalAxis['times'] = [];
  let before = 0;
  for (const part of stretches(marks, step)) {
    const offset = before;
    const along = (at: number): number => (offset + (at - part.from) / step) / width;
    for (let from = part.from; from < part.to; from += step) {
      const here = slots.filter((one) => one.slot >= from && one.slot < from + step);
      const late = here.reduce((sum, one) => sum + one.late, 0);
      const lateDone = here.reduce((sum, one) => sum + one.lateDone, 0);
      columns.push({
        from,
        to: from + step,
        onTime: here.reduce((sum, one) => sum + one.count, 0) - late - lateDone,
        late,
        lateDone,
        afterGap: from === part.from && offset > 0,
        along: along(from + step / 2),
      });
    }
    const first = Math.ceil(part.from / every) * every;
    const plain: number[] = [];
    // A stretch too short to hold a round time is named by its own beginning.
    if (first > part.to) plain.push(part.from);
    for (let at = first; at <= part.to; at += every) plain.push(at);
    const starts = new Map<number, AttendanceShiftStartDepartmentDto[]>();
    for (const one of shiftStarts) starts.set(one.at, one.departments);
    if (dayStart !== null) starts.set(dayStart, []);
    const here = [...starts].filter(([at]) => at >= part.from && at <= part.to);
    const previous = times.at(-1)?.along ?? -1;
    // A start is always written, and a plain time only where that leaves it room.
    const free = plain.filter(
      (at) =>
        along(at) - previous >= TIME_ROOM &&
        here.every(([start]) => Math.abs(along(start) - along(at)) >= TIME_ROOM),
    );
    const written = [...free.map((at) => [at, null] as const), ...here].sort((a, b) => a[0] - b[0]);
    for (const [at, start] of written) {
      const last = times.findLast((one) => one.start !== null);
      times.push({
        at,
        along: along(at),
        minor: start === null && plain.length > 1 && at % everyNarrow !== 0,
        start,
        low:
          start !== null && last !== undefined && !last.low && along(at) - last.along < START_ROOM,
      });
    }
    before += (part.to - part.from) / step + GAP_COLUMNS;
  }
  return { columns, width, times };
};

export interface ArrivalWave {
  /** SVG paths, one unit to a column and 1 high: the line of the people on time, of them
   *  and the late who completed their hours, and of everybody. */
  onTimeLine: string;
  doneLine: string;
  allLine: string;
  /** How high the wave is over each column, 0 to 1: its own count, on the scale. */
  heights: number[];
  /** The scale: a few round counts, each with how high it stands. */
  scale: { count: number; height: number }[];
}

const SCALE_STEPS = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000];
const MOST_MARKS = 4;

type Point = readonly [x: number, y: number];

/** A curve through every point that never rises above, or dips below, the counts either side of it. */
const curve = (points: readonly Point[]): string => {
  const at = (i: number): Point => points[Math.min(Math.max(i, 0), points.length - 1)] ?? [0, 0];
  const rise = (i: number): number => {
    const [ax, ay] = at(i);
    const [bx, by] = at(i + 1);
    return bx === ax ? 0 : (by - ay) / (bx - ax);
  };
  const slope = (i: number): number => {
    const [before, after] = [rise(i - 1), rise(i)];
    // Level at a peak and at a hollow; between, the gentler side decides.
    return before * after <= 0 ? 0 : (2 * before * after) / (before + after);
  };
  const text = (x: number, y: number): string => `${x.toFixed(3)},${(1 - y).toFixed(4)}`;
  return points
    .map(([x, y], i) => {
      if (i === 0) return `M${text(x, y)}`;
      const [px, py] = at(i - 1);
      const third = (x - px) / 3;
      return `C${text(px + third, py + slope(i - 1) * third)} ${text(x - third, y - slope(i) * third)} ${text(x, y)}`;
    })
    .join('');
};

/** A few round counts up the side of a graph whose highest is `most`, and the count at its top edge. */
export const countScale = (most: number): { top: number; marks: ArrivalWave['scale'] } => {
  const step = SCALE_STEPS.find((one) => most / one <= MOST_MARKS) ?? Math.ceil(most / MOST_MARKS);
  const top = most * 1.04;
  return {
    top,
    marks: Array.from({ length: Math.floor(most / step) }, (_, i) => ({
      count: (i + 1) * step,
      height: ((i + 1) * step) / top,
    })),
  };
};

/** The columns as a wave: it stands at each column's true count, and at nothing in a cut. */
export const arrivalWave = ({ columns, width }: ArrivalAxis): ArrivalWave => {
  const everybody = (one: ArrivalColumn): number => one.onTime + one.lateDone + one.late;
  const { top, marks } = countScale(Math.max(...columns.map(everybody), 1));
  const line = (count: (one: ArrivalColumn) => number): string => {
    const points: Point[] = [];
    columns.forEach((one, i) => {
      const x = one.along * width;
      if (one.afterGap) points.push([(columns[i - 1]?.along ?? 0) * width + 1, 0]);
      if (i === 0 || one.afterGap) points.push([x - 1, 0]);
      points.push([x, count(one) / top]);
      if (i === columns.length - 1) points.push([x + 1, 0]);
    });
    return curve(points);
  };
  return {
    onTimeLine: line((one) => one.onTime),
    doneLine: line((one) => one.onTime + one.lateDone),
    allLine: line(everybody),
    heights: columns.map((one) => everybody(one) / top),
    scale: marks,
  };
};
