// «الرفض حسب أقرب منطقة» — the summary above the refused attempts (owner,
// 2026-12-27: «ملخص لكل منطقة فيه عدد الموظفين اللي اترفضوا والمسافات»).
//
// The list says «على بعد 40 م من فرع المعادي» one press at a time. Twelve people saying it on one
// morning is an outline drawn tighter than the branch, and no row of the list says that. So the
// period is gathered by area: how many people, and how far from its edge they stood. An area whose
// people were refused near it comes first, and is marked when they are several and most of them.
//
// THE MARK IS A PROMPT TO LOOK, and the server's (`tight`): it is asked of the outline as it stands,
// so an area widened this morning loses it at once. The figures beside it are the whole period's,
// which is why a change made inside the period is dated on the row. People also press at the gate, on
// the way in, and nothing here can tell the two apart: whoever opens the map can.
import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  REFUSED_FAR_METERS,
  REFUSED_NEAR_METERS,
  type Locale,
  type RefusedAttemptsByAreaDto,
} from '@ecms/contracts';
import { useT } from '../../../../../platform/localization/useT';
import { useCan } from '../../../../../platform/rbac/Can';
import { useAppSelector } from '../../../../../store';
import { Badge, Button, DataTable, type Column } from '../../../../../shared/ui';
import { Card, CardHeader } from '../../../../../shared/ui/Card';
import { cn } from '../../../../../shared/lib/cn';
import { formatNumber } from '../../../../../shared/lib/format';
import { attemptDistanceText } from '../lib/distance-text';
import { attemptAccuracyText, attemptDay } from './AttemptDetailDialog';

/** The rows shown before «عرض كل المناطق»: the list under the summary must stay in sight. */
export const AREAS_SHOWN = 5;

const areaKey = (row: RefusedAttemptsByAreaDto): string => row.area?.id ?? 'none';

export const RefusedByArea = ({
  rows,
  loading,
  error,
  onRetry,
  since,
  areaId,
  onPick,
}: {
  rows: readonly RefusedAttemptsByAreaDto[];
  loading: boolean;
  error: unknown;
  onRetry: () => void;
  /** The instant the period begins: a change to an area after it is dated on its row. */
  since: string;
  /** The area the list below is narrowed to, or ''. */
  areaId: string;
  /** Pressed again, the picked area is let go of: ''. */
  onPick: (areaId: string) => void;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const canSeeAreas = useCan()('attendanceArea.view');
  const [all, setAll] = useState(false);

  const near = attemptDistanceText(REFUSED_NEAR_METERS, locale, t);
  const far = attemptDistanceText(REFUSED_FAR_METERS, locale, t);
  const first = rows.slice(0, AREAS_SHOWN);
  // The area the list is narrowed to stays in the short summary, wherever it ranks.
  const picked = rows.slice(AREAS_SHOWN).find((row) => row.area?.id === areaId);
  const shown = all ? rows : picked === undefined ? first : [...first, picked];

  const count = (n: number, strong = false): JSX.Element => (
    <span
      className={cn(
        'tabular-nums',
        n === 0
          ? 'text-slate-400 dark:text-slate-500'
          : strong
            ? 'font-semibold text-slate-900 dark:text-white'
            : 'text-slate-700 dark:text-slate-200',
      )}
    >
      {formatNumber(n, locale)}
    </span>
  );
  const measure = (text: string | null): JSX.Element => (
    <span className="whitespace-nowrap tabular-nums text-slate-700 dark:text-slate-200">
      {text ?? '—'}
    </span>
  );

  const columns: Column<RefusedAttemptsByAreaDto>[] = [
    {
      key: 'area',
      header: t('attendance.attempts.byArea.col.area'),
      render: ({ area, tight }) =>
        area === null ? (
          <span className="text-slate-500 dark:text-slate-400">
            {t('attendance.attempts.noActiveArea')}
          </span>
        ) : (
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <button
              type="button"
              aria-pressed={area.id === areaId}
              onClick={() => onPick(area.id === areaId ? '' : area.id)}
              title={t('attendance.attempts.filter.onlyThisArea')}
              className="text-start font-medium text-slate-800 hover:text-brand-700 hover:underline dark:text-slate-100 dark:hover:text-brand-300"
            >
              <bdi>{area.name}</bdi>
            </button>
            {area.state !== 'active' && (
              <Badge size="sm" className="whitespace-nowrap">
                {area.state === 'paused'
                  ? t('attendance.attempts.byArea.state.paused')
                  : t('attendance.attempts.byArea.state.removed')}
              </Badge>
            )}
            {tight && (
              <span data-area-tight={area.id} className="inline-flex">
                <Badge tone="warning" size="sm" className="whitespace-nowrap">
                  {t('attendance.attempts.byArea.tight')}
                </Badge>
              </span>
            )}
            {area.id === areaId && (
              <Badge tone="brand" size="sm" className="whitespace-nowrap">
                {t('attendance.attempts.byArea.picked')}
              </Badge>
            )}
            {area.changedAt !== null && area.changedAt >= since && (
              <p
                data-area-changed={area.id}
                className="w-full text-xs text-slate-500 dark:text-slate-400"
              >
                {t('attendance.attempts.byArea.changed', {
                  day: attemptDay(area.changedAt, locale),
                })}
              </p>
            )}
          </div>
        ),
    },
    {
      key: 'employees',
      header: t('attendance.attempts.byArea.col.employees'),
      align: 'center',
      render: (row) => count(row.employees, true),
    },
    {
      key: 'attempts',
      header: t('attendance.attempts.byArea.col.attempts'),
      align: 'center',
      render: (row) => count(row.attempts),
    },
    {
      key: 'near',
      header: t('attendance.attempts.byArea.col.near', { to: near }),
      align: 'center',
      render: (row) => count(row.byDistance.near, row.tight),
    },
    {
      key: 'middle',
      header: t('attendance.attempts.byArea.col.middle', { from: near, to: far }),
      align: 'center',
      render: (row) => count(row.byDistance.middle),
    },
    {
      key: 'far',
      header: t('attendance.attempts.byArea.col.far', { from: far }),
      align: 'center',
      render: (row) => count(row.byDistance.far),
    },
    {
      key: 'distance',
      header: t('attendance.attempts.byArea.col.distance'),
      render: (row) =>
        measure(
          row.typicalDistanceMeters === null
            ? null
            : attemptDistanceText(row.typicalDistanceMeters, locale, t),
        ),
    },
    {
      key: 'accuracy',
      header: t('attendance.attempts.byArea.col.accuracy'),
      render: (row) =>
        measure(
          row.typicalAccuracyMeters === null
            ? null
            : attemptAccuracyText(row.typicalAccuracyMeters, locale, t),
        ),
    },
  ];

  return (
    <section data-attempts-by-area={rows.length} aria-label={t('attendance.attempts.byArea.title')}>
      <Card>
        <CardHeader
          title={t('attendance.attempts.byArea.title')}
          description={t('attendance.attempts.byArea.hint')}
          actions={
            canSeeAreas ? (
              <Link
                to="/attendance/areas"
                className="text-sm font-medium text-brand-700 hover:underline dark:text-brand-300"
              >
                {t('attendance.attempts.byArea.edit')}
              </Link>
            ) : undefined
          }
        />
        <DataTable
          columns={columns}
          rows={[...shown]}
          rowKey={areaKey}
          loading={loading}
          error={error}
          onRetry={onRetry}
          rowClassName={(row) =>
            row.area !== null && row.area.id === areaId
              ? 'bg-brand-50 dark:bg-brand-950/40'
              : undefined
          }
          minColumnWidth={6}
          embedded
          hoverable
          dense
        />
        {(all || shown.length < rows.length) && (
          <div className="border-t border-slate-100 px-3 py-1.5 dark:border-slate-800">
            <Button
              size="sm"
              variant="ghost-brand"
              onClick={() => setAll(!all)}
              aria-expanded={all}
            >
              {all
                ? t('attendance.attempts.byArea.showFewer')
                : t('attendance.attempts.byArea.showAll', { count: rows.length })}
            </Button>
          </div>
        )}
        <ul className="list-disc space-y-1 border-t border-slate-100 py-3 pe-5 ps-9 text-xs text-slate-600 dark:border-slate-800 dark:text-slate-300">
          <li>{t('attendance.attempts.byArea.read.near', { to: near })}</li>
          <li>{t('attendance.attempts.byArea.read.far', { from: far })}</li>
          <li>{t('attendance.attempts.byArea.read.accuracy')}</li>
        </ul>
      </Card>
    </section>
  );
};
