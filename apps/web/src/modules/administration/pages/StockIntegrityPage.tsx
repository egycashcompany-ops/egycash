// The integrity report «مطابقة الأرصدة» (P5 plan §7.15, §9.4): the ledger, the documents and the counters set
// side by side by four checks, with what each compared and the differences it found. From the stock's header
// alone: no row in the sidebar, no print and no file. It is read down, so the page scrolls as a whole.
//
// IT CORRECTS NOTHING, and says so before anything else. A difference is a fault of the system or a hand on its
// database, so what is done about one is said once, over the checks, and no button here does it.
//
// ONLY A PRESS RUNS IT, for it reads the whole ledger: nothing is asked on arrival, and no signal reads it
// again. While it runs, or after it failed, no older answer stands under it.
//
// IT IS OF THE WHOLE COMPANY. The server gives it to a holder of the stock's key at that scope alone, and
// `can()` knows no scope: so the page looks for itself, and a narrower holder is told why, with nothing asked.
// The branch chosen in the top bar does not narrow it, and that is said while one is chosen.
//
// WHAT THE REPORT SAYS OF ITSELF COMES FROM THE ANSWER: the store it was run for and when it was read, never
// the box, which may have changed since.
import { type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  ErrorCodes,
  type AdministrationStockDifferenceDto,
  type AdministrationStockIntegrityCheckDto,
  type AdministrationStockIntegrityDto,
  type Locale,
} from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { useHasAnyPermission } from '../../../platform/rbac/Can';
import { PageContainer, PageHeader } from '../../../platform/layout/PageContainer';
import { Button } from '../../../shared/ui/Button';
import { Card, CardBody, CardHeader } from '../../../shared/ui/Card';
import { DataTable, type Column } from '../../../shared/ui/DataTable';
import { LockIcon, ShieldIcon } from '../../../shared/ui/icons';
import { EmptyState } from '../../../shared/ui/states/EmptyState';
import { ErrorState } from '../../../shared/ui/states/ErrorState';
import { LoadingState } from '../../../shared/ui/states/LoadingState';
import { ApiError, getActiveBranch } from '../../../shared/lib/api-client';
import { formatBusinessDateTime, formatNumber, localized } from '../../../shared/lib/format';
import { useStockIntegrity } from '../api/reports-queries';
import { Figure } from '../components/DocumentFacts';
import { LinkChip } from '../components/LinkChip';
import { ReferencePicker } from '../components/ReferencePicker';
import { DocumentNumber, NameOverCode, StockCode } from '../components/StockMovementCells';
import { useWarehouseFilter } from '../components/WarehousePicker';
import { holdsOrgWide } from '../lib/purchase-order-view';
import { wasNotFound } from '../lib/refusals';
import {
  STOCK_DIFFERENCE_COLUMNS,
  STOCK_DIFFERENCE_DOCUMENTS,
  STOCK_FIGURE_KEYS,
  stockDifferencePath,
  stockIntegrityClean,
} from '../lib/stock-integrity-view';

const P = 'administration.stock';
const I = 'administration.stock.integrity';

const NOTE = 'text-xs text-slate-500 dark:text-slate-400';
const TEXT = 'text-sm text-slate-600 dark:text-slate-300';

// ── A difference ────────────────────────────────────────────────────────────

/** Its kind over its number, which opens it for a reader with a key of its own. */
const DifferenceDocument = ({
  document,
}: {
  document: NonNullable<AdministrationStockDifferenceDto['document']>;
}): JSX.Element => {
  const t = useT();
  const canAny = useHasAnyPermission();
  return (
    <>
      <span className="block min-w-36">{t(STOCK_DIFFERENCE_DOCUMENTS[document.kind].word)}</span>
      <span className="block">
        {document.number === null ? (
          <span className={NOTE}>{t('administration.purchaseRequests.noNumber')}</span>
        ) : (
          <DocumentNumber path={stockDifferencePath(document, canAny)} number={document.number} />
        )}
      </span>
    </>
  );
};

/** An item or a store by its name and its code, or that it is there no more: neither has either then. */
const Named = ({
  of,
  gone,
}: {
  of: NonNullable<AdministrationStockDifferenceDto['item']>;
  gone: string;
}): JSX.Element => {
  const { name, code } = of;
  if (name === null) return code === null ? <>{gone}</> : <StockCode value={code} />;
  return <NameOverCode name={name} code={code} />;
};

/** The differences of one check. Its columns are what the check is of, between what differs and by how much. */
const Differences = ({
  check,
  differences,
}: Pick<AdministrationStockIntegrityCheckDto, 'check' | 'differences'>): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  type Row = AdministrationStockDifferenceDto & { place: number };
  const said = (value: number | 'approved' | 'closed'): JSX.Element => (
    <span className="whitespace-nowrap tabular-nums">
      {typeof value === 'number'
        ? formatNumber(value, locale)
        : t(`administration.purchaseRequests.status.${value}`)}
    </span>
  );
  const ofWhat = {
    document: {
      header: t(`${P}.movements.columns.document`),
      render: ({ document }: Row): ReactNode =>
        document === null ? '—' : <DifferenceDocument document={document} />,
    },
    item: {
      header: t(`${P}.columns.item`),
      render: ({ item }: Row): ReactNode =>
        item === null ? '—' : <Named of={item} gone={t(`${I}.itemGone`)} />,
    },
    warehouse: {
      header: t(`${P}.columns.warehouse`),
      render: ({ warehouse }: Row): ReactNode =>
        warehouse === null ? '—' : <Named of={warehouse} gone={t(`${I}.warehouseGone`)} />,
    },
  };
  const columns: Column<Row>[] = [
    {
      key: 'figure',
      header: t(`${I}.figureColumn`),
      render: ({ figure }) => t(STOCK_FIGURE_KEYS[figure]),
    },
    ...STOCK_DIFFERENCE_COLUMNS[check].map((key) => ({ key, ...ofWhat[key] })),
    {
      key: 'expected',
      header: t(`${I}.expected`),
      align: 'end',
      render: ({ expected }) => said(expected),
    },
    {
      key: 'actual',
      header: t(`${I}.actual`),
      align: 'end',
      render: ({ actual }) => said(actual),
    },
  ];
  return (
    <DataTable
      embedded
      columns={columns}
      rows={differences.map((difference, place) => ({ ...difference, place }))}
      // By its place: two lines of one order with one item are alike in all that the answer names.
      rowKey={({ place }) => String(place)}
    />
  );
};

// ── The report ──────────────────────────────────────────────────────────────

/** One check. One that did not run has no figure: its zeroes compared nothing. */
const Check = ({
  check: { check, ran, compared, found, differences },
}: {
  check: AdministrationStockIntegrityCheckDto;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const figure = (value: number): string => formatNumber(value, locale);
  return (
    <Card>
      <CardHeader title={t(`${I}.check.${check}`)} description={t(`${I}.checkIs.${check}`)} />
      <CardBody className="space-y-3">
        {ran ? (
          <>
            <div className="max-w-sm space-y-1">
              <Figure label={t(`${I}.compared.${check}`)} value={figure(compared)} />
              <Figure label={t(`${I}.found`)} value={figure(found)} />
            </div>
            {found === 0 ? (
              <p className={TEXT}>{t(`${I}.none`)}</p>
            ) : (
              <Differences check={check} differences={differences} />
            )}
            {found > differences.length && (
              <p className={NOTE}>
                {t(`${I}.first`, { listed: figure(differences.length), found: figure(found) })}
              </p>
            )}
          </>
        ) : (
          <p className={TEXT}>{t(`${I}.notOfOne`)}</p>
        )}
      </CardBody>
    </Card>
  );
};

const Report = ({ report }: { report: AdministrationStockIntegrityDto }): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const { checkedAt, warehouse, checks } = report;
  return (
    <>
      <div className="space-y-1">
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm font-medium text-slate-800 dark:text-slate-100">
          {warehouse === null ? (
            <span>{t(`${P}.allWarehouses`)}</span>
          ) : (
            <>
              <span>{localized(warehouse.name, locale)}</span>
              <StockCode value={warehouse.code} />
            </>
          )}
        </p>
        {/* Cairo's clock for every reader, as every time of the stock. */}
        <p className={NOTE}>
          {t(`${I}.readAt`, { at: formatBusinessDateTime(checkedAt, locale) })}
        </p>
        {stockIntegrityClean(report) && (
          <p role="status" className="text-sm font-medium text-emerald-700 dark:text-emerald-300">
            {t(`${I}.clean`)}
          </p>
        )}
      </div>
      {checks.some(({ found }) => found > 0) && (
        <div className={`space-y-1 ${TEXT}`}>
          <p>{t(`${I}.remedy`)}</p>
          <p>{t(`${I}.noAdjustment`)}</p>
        </div>
      )}
      {checks.map((check) => (
        <Check key={check.check} check={check} />
      ))}
    </>
  );
};

/** The words of a failure that the shared ones would say wrongly here, or undefined where they serve. */
const failureKeys = (error: unknown, ofOne: boolean): readonly string[] | undefined => {
  if (!(error instanceof ApiError)) return undefined;
  if (error.code === ErrorCodes.FORBIDDEN) return [`${I}.orgOnly`];
  // The shared words narrow a period, and this has none.
  if (error.code === ErrorCodes.QUERY_TIMEOUT) {
    return ofOne ? [`${I}.tooLong`] : [`${I}.tooLong`, `${I}.oneWarehouse`];
  }
  // Never that it may be of another branch: the top bar does not narrow this read.
  return ofOne && wasNotFound(error) ? [`${P}.warehouseCard.notFound`] : undefined;
};

/** The box, the press and what it brought. A component of its own: a reader told no asks for nothing. */
const Integrity = (): JSX.Element => {
  const t = useT();
  const [sp, setSp] = useSearchParams();
  const warehouseId = sp.get('warehouse') ?? '';
  const ofOne = warehouseId !== '';
  const { data, error, isFetching, run } = useStockIntegrity(ofOne ? warehouseId : null);
  const store = useWarehouseFilter({
    id: warehouseId,
    ofRow: data?.warehouse?.name,
    noRow: data === undefined,
  });
  const patchStore = (id: string): void => {
    const next = new URLSearchParams(sp);
    if (id === '') next.delete('warehouse');
    else next.set('warehouse', id);
    setSp(next);
  };

  // A run in flight and one that failed both keep the answer before them, so each is asked before it.
  const results = (): JSX.Element => {
    if (isFetching) return <LoadingState label={t(`${I}.running`)} />;
    if (error !== null) {
      const keys = failureKeys(error, ofOne);
      return (
        <ErrorState
          error={error}
          {...(keys === undefined ? {} : { description: keys.map((key) => t(key)).join(' ') })}
          onRetry={run}
        />
      );
    }
    return data === undefined ? (
      <EmptyState icon={<ShieldIcon className="h-10 w-10" />} title={t(`${I}.notRun`)} />
    ) : (
      <Report report={data} />
    );
  };

  return (
    <div className="space-y-4">
      <div role="note" className={`space-y-1 ${NOTE}`}>
        <p>{t(`${I}.readsOnly`)}</p>
        {getActiveBranch() !== null && <p>{t(`${I}.wholeCompany`)}</p>}
      </div>
      <Card>
        <CardBody className="flex flex-wrap items-center gap-3">
          {ofOne && !store.allowed ? (
            <LinkChip
              of="warehouse"
              label={store.label}
              clearLabel={t('administration.warehouses.picker.clearPick')}
              onClear={() => patchStore('')}
            />
          ) : (
            <div className="w-64">
              <ReferencePicker
                {...store.box}
                searchLabel={t(`${P}.columns.warehouse`)}
                onChange={(id, _label, row) => {
                  store.pick(id, row);
                  patchStore(id);
                }}
              />
            </div>
          )}
          {!ofOne && <span className={TEXT}>{t(`${P}.allWarehouses`)}</span>}
          <Button size="sm" loading={isFetching} data-stock-integrity-run="" onClick={run}>
            {t(`${I}.run`)}
          </Button>
        </CardBody>
      </Card>
      {results()}
    </div>
  );
};

export const StockIntegrityPage = (): JSX.Element => {
  const t = useT();
  const me = useAppSelector((state) => state.auth.me);
  return (
    <PageContainer>
      <PageHeader
        title={t(`${I}.title`)}
        breadcrumbs={[
          { label: t('administration.module.title'), to: '/administration' },
          { label: t('administration.nav.stock'), to: '/administration/stock' },
          { label: t(`${I}.title`) },
        ]}
      />
      {holdsOrgWide(me, 'administrationStock.view') ? (
        <Integrity />
      ) : (
        <EmptyState icon={<LockIcon className="h-10 w-10" />} title={t(`${I}.orgOnly`)} />
      )}
    </PageContainer>
  );
};
