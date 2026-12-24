// When people came, as one wave: time runs along the bottom, how many came up the side. Green
// came on time, orange came late, violet came late and completed the shift. Pressing a time lists who came then.
import { useId, useMemo, type CSSProperties } from 'react';
import type {
  AttendanceArrivalSlotDto,
  AttendanceShiftStartDepartmentDto,
  AttendanceShiftStartDto,
} from '@ecms/contracts';
import { arrivalAxis, arrivalWave, type CameBetween } from './arrival-graph';
import { bucketName } from '../sheet-buckets';
import { clock, num, timeSpan } from './view-format';
import { useViewLabels } from './view-labels';

const KINDS = ['onTime', 'lateDone', 'late'] as const;

export const ArrivalWave = ({
  arrivals,
  among,
  dayStart,
  shiftStarts,
  measured,
  came,
  onCame,
}: {
  arrivals: readonly AttendanceArrivalSlotDto[];
  /** Everybody's, so that the hours stay where they are when only some are drawn. */
  among: readonly AttendanceArrivalSlotDto[];
  dayStart: number | null;
  /** Every hour somebody here is due to start at. */
  shiftStarts: readonly AttendanceShiftStartDto[];
  /** Hours are in force; with none, nobody is on time or late. */
  measured: boolean;
  /** The time pressed. */
  came: CameBetween | null;
  onCame: (next: CameBetween | null) => void;
}): JSX.Element => {
  const { t, locale } = useViewLabels();
  const id = useId();
  const drawn = useMemo(() => {
    const axis = arrivalAxis(arrivals, dayStart, among, shiftStarts);
    return axis === null ? null : { axis, wave: arrivalWave(axis) };
  }, [arrivals, among, dayStart, shiftStarts]);
  if (drawn === null) return <p className="aw-none">{t('noArrivals')}</p>;
  const { axis, wave } = drawn;
  const nameOf = (kind: (typeof KINDS)[number]): string => t(bucketName(kind, measured));
  const comma = locale === 'ar' ? '، ' : ', ';
  const departmentOf = ({ name, branches }: AttendanceShiftStartDepartmentDto): string =>
    branches === null || branches.length === 0
      ? name[locale]
      : `${name[locale]} (${branches.length === 1 ? (branches[0]?.[locale] ?? '') : t('someBranches')})`;
  /** Which branches «some» are, for whoever points at it. */
  const branchesOf = (start: readonly AttendanceShiftStartDepartmentDto[]): string | undefined => {
    const some = start.flatMap(({ branches }) => branches ?? []).map((name) => name[locale]);
    return some.length > 0 ? [...new Set(some)].join(comma) : undefined;
  };
  return (
    <div
      className="aw"
      role="group"
      aria-label={t('arrivalsGraph')}
      data-came={came !== null}
      style={{ '--one': `${String(100 / axis.width)}%` } as CSSProperties}
    >
      <div className="aw-plot">
        <div className="aw-scale" aria-hidden>
          {wave.scale.map((mark) => (
            <span key={mark.count} style={{ '--y': mark.height } as CSSProperties}>
              {num(mark.count)}
            </span>
          ))}
        </div>
        <div className="aw-sea" aria-hidden>
          {/* For other people of the same day the lines move to their new place (`d` in sheet-look). */}
          <svg viewBox={`0 0 ${String(axis.width)} 1`} preserveAspectRatio="none">
            <defs>
              {KINDS.map((kind) => (
                <linearGradient key={kind} id={`${id}${kind}`} x1="0" x2="0" y1="0" y2="1">
                  <stop data-kind={kind} offset="0" stopOpacity={0.85} />
                  <stop data-kind={kind} offset="1" stopOpacity={kind === 'onTime' ? 0.12 : 0.6} />
                </linearGradient>
              ))}
            </defs>
            {/* Each of the late is what stands between its line and the one under it. */}
            <path
              data-kind="late"
              d={`${wave.allLine}Z${wave.doneLine}Z`}
              fillRule="evenodd"
              fill={`url(#${id}late)`}
            />
            <path
              data-kind="lateDone"
              d={`${wave.doneLine}Z${wave.onTimeLine}Z`}
              fillRule="evenodd"
              fill={`url(#${id}lateDone)`}
            />
            <path data-kind="onTime" d={`${wave.onTimeLine}Z`} fill={`url(#${id}onTime)`} />
            <path data-kind="late" className="aw-line" d={wave.allLine} />
            <path data-kind="lateDone" className="aw-line" d={wave.doneLine} />
            <path data-kind="onTime" className="aw-line" d={wave.onTimeLine} />
          </svg>
        </div>
        {axis.columns.map((column, at) => {
          if (column.onTime + column.late + column.lateDone === 0) return null;
          const picked = came?.from === column.from && came.to === column.to;
          return (
            <button
              key={column.from}
              type="button"
              style={{ '--x': column.along, '--y': wave.heights[at] } as CSSProperties}
              aria-pressed={picked}
              aria-label={`${timeSpan(column.from, column.to)}: ${KINDS.filter(
                (kind) => measured || kind === 'onTime',
              )
                .map((kind) => `${nameOf(kind)} ${num(column[kind])}`)
                .join(', ')}`}
              onClick={() => onCame(picked ? null : { from: column.from, to: column.to })}
            >
              <span className="aw-tip">
                <b>{timeSpan(column.from, column.to)}</b>
                {KINDS.filter((kind) => column[kind] > 0).map((kind) => (
                  <span key={kind}>
                    <i data-kind={kind} />
                    {nameOf(kind)} <b>{num(column[kind])}</b>
                  </span>
                ))}
              </span>
            </button>
          );
        })}
      </div>
      <div className="aw-floor" data-low={axis.times.some((one) => one.low)}>
        <div>
          {axis.columns
            .filter((column) => column.afterGap)
            .map((column) => (
              <i
                key={column.from}
                style={{ '--x': column.along - 1.5 / axis.width } as CSSProperties}
              />
            ))}
          {axis.times.map((time) => (
            <span
              key={time.at}
              style={{ '--x': time.along } as CSSProperties}
              data-start={time.start !== null}
              data-minor={time.minor}
              data-low={time.low}
              data-edge={time.along < 0.15 ? 'start' : time.along > 0.85 ? 'end' : undefined}
            >
              {clock(time.at)}
              {time.start !== null && (
                <small>
                  {t('startOfWork')}
                  {time.start.length > 0 && time.start.length <= 2 && (
                    <span title={branchesOf(time.start)}>
                      {' · '}
                      {time.start.map(departmentOf).join(comma)}
                    </span>
                  )}
                </small>
              )}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
};
