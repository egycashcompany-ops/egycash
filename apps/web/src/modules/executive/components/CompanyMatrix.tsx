// «الشركة كلها» — every branch against the same few figures, with only the problems coloured: a
// table where everything is coloured says nothing about where to look first.
//
// The total is the server's, not the rows added up here: a shipment with no car yet is in it and in
// no branch, which is what the «بدون فرع» row is for.
import {
  figureLevel,
  type CompanyFigureKey,
  type ExecutiveFigureDto,
  type ExecutiveFiguresDto,
  type Locale,
} from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { Card, CardHeader } from '../../../shared/ui/Card';
import { DataTable, type Column } from '../../../shared/ui/DataTable';
import { localized } from '../../../shared/lib/format';
import {
  branchNamer,
  countedWith,
  filedUnder,
  shareText,
  unplacedIn,
  valueIn,
} from '../lib/figure-view';
import { notJudgedYet } from '../lib/judged';
import { LevelChip, LevelLegend } from './LevelMark';

interface Row {
  id: string;
  name: string;
  kind: 'branch' | 'unplaced' | 'company';
}

export const CompanyMatrix = ({
  title,
  dto,
  figureKeys,
  branchId = '',
  onOpenBranch,
}: {
  title: string;
  dto: ExecutiveFiguresDto | undefined;
  figureKeys: readonly CompanyFigureKey[];
  /** Only this branch, above the company's line. */
  branchId?: string;
  onOpenBranch?: (branchId: string) => void;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const nameOf = branchNamer(dto, locale);
  const figures = figureKeys.flatMap((key) => {
    const found = dto?.figures.find((figure) => figure.key === key);
    return found === undefined ? [] : [found];
  });

  const rows: Row[] =
    dto === undefined
      ? []
      : [
          ...dto.branches
            .filter((branch) => branchId === '' || branch.id === branchId)
            .map((branch) => ({
              id: branch.id,
              name: localized(branch.name, locale),
              kind: 'branch' as const,
            })),
          ...(branchId === '' && figures.some((figure) => unplacedIn(figure) !== null)
            ? [{ id: 'unplaced', name: t('executive.matrix.unplaced'), kind: 'unplaced' as const }]
            : []),
          { id: 'company', name: t('executive.matrix.company'), kind: 'company' as const },
        ];

  const cell = (figure: ExecutiveFigureDto, row: Row): JSX.Element | string => {
    if (figure.state !== 'ready') return '—';
    if (row.kind === 'unplaced') {
      const left = unplacedIn(figure);
      return left === null ? '—' : shareText(t, locale, left);
    }
    if (row.kind === 'company') return shareText(t, locale, figure.total);
    const into = filedUnder(figure, row.id);
    if (into !== null) {
      return (
        <span className="text-slate-500 dark:text-slate-400">{countedWith(t, nameOf(into))}</span>
      );
    }
    const value = valueIn(figure, row.id);
    if (value === null || value.of === 0) return '—';
    const said = shareText(t, locale, value);
    const level = figureLevel(figure.key, value, dto?.runningHour ?? null);
    return level === 'warn' || level === 'critical' ? (
      <LevelChip level={level}>{said}</LevelChip>
    ) : (
      said
    );
  };

  const columns: Column<Row>[] = [
    {
      key: 'branch',
      header: t('executive.matrix.branch'),
      className: 'font-medium text-slate-900 dark:text-white',
      render: (row) =>
        row.kind === 'branch' && onOpenBranch !== undefined ? (
          <button
            type="button"
            onClick={() => onOpenBranch(row.id)}
            className="text-start font-medium text-brand-700 hover:underline dark:text-brand-300"
          >
            {row.name}
          </button>
        ) : row.kind === 'company' ? (
          <span className="font-semibold">{row.name}</span>
        ) : (
          row.name
        ),
    },
    ...figures.map((figure) => ({
      key: figure.key,
      header: t(`executive.figure.${figure.key}`),
      className: 'tabular-nums',
      render: (row: Row) => cell(figure, row),
    })),
  ];

  return (
    <Card>
      <CardHeader
        title={title}
        {...(dto !== undefined && notJudgedYet(dto)
          ? { description: t('executive.asOf.running') }
          : {})}
        actions={<LevelLegend className="hidden sm:flex" />}
      />
      {/* A phone has no room for it beside the title. */}
      <LevelLegend className="flex px-5 py-3 sm:hidden" />
      <DataTable
        columns={columns}
        rows={rows}
        rowKey={(row) => row.id}
        loading={dto === undefined}
        rowClassName={(row) =>
          row.kind === 'company'
            ? 'bg-slate-50 font-semibold text-slate-900 dark:bg-slate-800/60 dark:text-white'
            : undefined
        }
        embedded
      />
    </Card>
  );
};
