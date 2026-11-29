// The register's grouped counts (P2 plan §9.5; design §14.5's grouping): what the register lists
// under its filters, counted — the total and each status as one band above the rows, and, behind
// the header's «الأرقام», how many each company department raised and how many each month saw.
// Read from `GET /purchase-requests/summary` under the register's own filters and reach (P2.7), so
// the band's total is the register's own; a figure the read has not answered is a dash, never 0.
//
// Each status's cell is also a view of the list below: pressing it narrows the register to that
// status, and pressing it again lets the narrowing go, as System Administration's active-users
// band does. The total narrows nothing, so it is a plain readout. A company department's copies
// are folded into one row as the department filter folds them (P2 plan §9.4).
//
// The figures, once opened, always answer: a loading line while they are read, a line saying they
// could not be read, and why, with its retry when the read failed, never an open toggle over
// nothing. Both are a line, not the shared error panel: the band's height is what the board frame
// gives back to the rows, and the panel, page-sized, would push the filters and every row below the
// fold. The departments' list folds copies by the department names, so it waits for them as the
// filter does — loading while they are read, the same failure line with their retry when they could
// not be — and never lists copies unfolded. When the register cannot ask for its rows at all — a
// held department whose names could not be read — the figures are not asked either: the band
// dashes and the figures say so with the table's retry, the table's own panel below giving the why,
// so the band never counts a set the table does not list.
import { type ReactNode } from 'react';
import {
  type AdministrationPurchaseRequestStatus,
  type Locale,
  type OrgUnitOptionDto,
} from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { Button } from '../../../shared/ui/Button';
import { Card, CardBody } from '../../../shared/ui/Card';
import { StatStrip, type StatStripItem } from '../../../shared/ui/StatStrip';
import { panelMessage } from '../../../shared/ui/states/ErrorState';
import { formatNumber, localized } from '../../../shared/lib/format';
import { type AdministrationListParams } from '../api/catalog-api';
import { usePurchaseRequestSummary } from '../api/purchase-requests-queries';
import { departmentCounts, formatYearMonth, summaryColumns } from '../lib/purchase-request-view';

const P = 'administration.purchaseRequests';

/**
 * The figures could not be read: one line and a small retry, about as tall as the loading line. The
 * line says why when nothing else on the page does (`message`, the error panel's own words, so an
 * Arabic reader never meets an English sentence), after IT's mobile lines summary.
 */
const FiguresFailed = ({
  onRetry,
  message,
}: {
  onRetry: () => void;
  message?: string;
}): JSX.Element => {
  const t = useT();
  return (
    <div className="flex flex-wrap items-center gap-3" data-request-figures-failed="">
      <p role="alert" className="text-sm text-red-600 dark:text-red-400">
        {message === undefined
          ? t('common.error.title')
          : `${t('common.error.title')} — ${message}`}
      </p>
      <Button size="sm" variant="secondary" onClick={onRetry}>
        {t('common.retry')}
      </Button>
    </div>
  );
};

/** One ranked list of the figures: a name and its count, the figures at the line's end. */
const FigureList = ({
  kind,
  title,
  rows,
  instead,
}: {
  kind: 'byDepartment' | 'byMonth';
  title: string;
  rows: { key: string; label: string; count: string }[];
  /** What stands in the rows' place while they cannot be counted yet: a loading or failure line. */
  instead?: ReactNode;
}): JSX.Element => {
  const t = useT();
  return (
    <section data-request-figures={kind}>
      <h3 className="mb-2 text-xs font-semibold text-slate-600 dark:text-slate-300">{title}</h3>
      {instead !== undefined ? (
        instead
      ) : rows.length === 0 ? (
        <p className="text-sm text-slate-500 dark:text-slate-400">{t(`${P}.summary.none`)}</p>
      ) : (
        // Its own scroll on a computer, so a long list never takes the rows' height from the board.
        <dl className="divide-y divide-slate-100 lg:max-h-48 lg:overflow-y-auto dark:divide-slate-800">
          {rows.map((row) => (
            <div key={row.key} className="flex items-baseline justify-between gap-3 py-1.5 text-sm">
              <dt className="min-w-0 truncate text-slate-700 dark:text-slate-200">{row.label}</dt>
              <dd className="shrink-0 font-medium tabular-nums text-slate-900 dark:text-white">
                {row.count}
              </dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  );
};

export const PurchaseRequestSummary = ({
  filters,
  enabled,
  statuses,
  onStatus,
  figuresOpen,
  departments,
  departmentsFailed,
  unread,
}: {
  /** The register's own filters, no page and no order: the figures and the rows agree. */
  filters: AdministrationListParams;
  /** False while the register itself waits (a remembered department not yet resolved). */
  enabled: boolean;
  /**
   * What keeps the register from asking at all — the department names behind a held department,
   * unread — as the table's retry; the figures then say it rather than wait for it, and the
   * table's own panel says why.
   */
  unread?: { onRetry: () => void } | undefined;
  /** The statuses the register narrows to now. */
  statuses: readonly AdministrationPurchaseRequestStatus[];
  /** Narrow the register to one status, or let the narrowing go (`null`). */
  onStatus: (status: AdministrationPurchaseRequestStatus | null) => void;
  figuresOpen: boolean;
  /**
   * Every department copy, retired ones too — the population the filter folds; undefined until
   * the names are read.
   */
  departments: readonly OrgUnitOptionDto[] | undefined;
  /** The names could not be read: why, and their retry (the filter's). */
  departmentsFailed?: { error: unknown; onRetry: () => void } | undefined;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const summary = usePurchaseRequestSummary(filters, enabled && unread === undefined);
  // An earlier answer kept as the placeholder counts other filters: unknown, so dashed.
  const data = unread === undefined ? summary.data : undefined;
  // Held, not dashed, while the register itself waits: the figure is coming, not unknown.
  const loading = unread === undefined && summary.isPending;

  const items: StatStripItem[] = [
    {
      key: 'total',
      label: t(`${P}.summary.total`),
      loading,
      ...(data === undefined ? {} : { value: formatNumber(data.total, locale) }),
    },
    ...(data?.byStatus ?? []).map(({ status, count }): StatStripItem => {
      const active = statuses.length === 1 && statuses[0] === status;
      return {
        key: status,
        label: t(`${P}.status.${status}`),
        value: formatNumber(count, locale),
        active,
        onClick: () => onStatus(active ? null : status),
      };
    }),
  ];

  const loadingLine = (
    <p className="text-sm text-slate-500 dark:text-slate-400">{t('common.loading')}</p>
  );
  // The departments' list folds by the names, so it waits for them, as the filter does.
  const departmentsPending =
    departments !== undefined ? undefined : departmentsFailed !== undefined ? (
      <FiguresFailed
        onRetry={departmentsFailed.onRetry}
        message={panelMessage(departmentsFailed.error, locale)}
      />
    ) : (
      loadingLine
    );

  return (
    <div className="space-y-4" data-request-summary="">
      <StatStrip items={items} columns={summaryColumns(items.length)} />
      {figuresOpen && data === undefined && (
        <Card>
          <CardBody>
            {unread !== undefined ? (
              <FiguresFailed onRetry={unread.onRetry} />
            ) : summary.isError ? (
              <FiguresFailed
                onRetry={() => void summary.refetch()}
                message={panelMessage(summary.error, locale)}
              />
            ) : (
              loadingLine
            )}
          </CardBody>
        </Card>
      )}
      {figuresOpen && data !== undefined && (
        <Card>
          <CardBody className="grid gap-6 sm:grid-cols-2">
            <FigureList
              kind="byDepartment"
              title={t(`${P}.summary.byDepartment`)}
              instead={departmentsPending}
              rows={
                departments === undefined
                  ? []
                  : departmentCounts(data.byDepartment, departments).map((row) => ({
                      key: row.key,
                      label:
                        row.name === null
                          ? t(`${P}.filters.unknownDepartment`)
                          : localized(row.name, locale),
                      count: formatNumber(row.count, locale),
                    }))
              }
            />
            <FigureList
              kind="byMonth"
              title={t(`${P}.summary.byMonth`)}
              rows={data.byMonth.map((row) => ({
                key: row.month,
                label: formatYearMonth(row.month, locale),
                count: formatNumber(row.count, locale),
              }))}
            />
          </CardBody>
        </Card>
      )}
    </div>
  );
};
