// A price table «جدول الأسعار» (marketing-module-design §5.7, §10), as the owner's approved drawing has
// it: which document it belongs to and from which day, the accounting units, the prices, and «جرّب السعر».
//
// NOTHING IS SENT UNTIL «حفظ المسودة»: a unit and a row go into the table on the screen, which is saved
// whole, finished or not. Leaving with anything unsaved asks first. What is still to be completed before
// the document may be submitted is named on the page, by the check the server makes. A save refused because
// somebody else saved lays this reader's changes over theirs, and says so.
//
// The submission is the document's own act, offered here too, where the prices are typed: with anything
// unsaved it saves first.
import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  MARKETING_PRICED_LINES,
  MARKETING_PRICE_MAX_ROWS,
  MARKETING_PRICE_MAX_UNITS,
  marketingPriceProblems,
  type Locale,
  type MarketingPriceTableDto,
  type MarketingPrices,
} from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { PageContainer, PageHeader } from '../../../platform/layout/PageContainer';
import { errorMessage } from '../../../shared/lib/errors';
import { formatNumber, localized } from '../../../shared/lib/format';
import { useUnsavedGuard } from '../../../shared/lib/useUnsavedGuard';
import { Button } from '../../../shared/ui/Button';
import { Card, CardBody, CardHeader } from '../../../shared/ui/Card';
import { toast } from '../../../shared/ui/toast/toast-store';
import { useAgreement, useRereadAgreement } from '../api/agreements-queries';
import { usePriceTable, useRereadPriceTable, useSavePriceTable } from '../api/price-tables-queries';
import { ConfirmActDialog } from '../components/AgreementActDialogs';
import { AgreementStatus } from '../components/AgreementStatus';
import { AskDialog } from '../components/AskDialog';
import { Fact } from '../components/Fact';
import { PriceRowDialog } from '../components/PriceRowDialog';
import { PriceRowsCard, PriceUnitsCard } from '../components/PriceTableCards';
import { PriceTrial } from '../components/PriceTrial';
import { PriceUnitDialog } from '../components/PriceUnitDialog';
import { RebaseDialog } from '../components/RebaseDialog';
import { RecordNotShown } from '../components/RecordNotShown';
import { formatDay } from '../lib/agreement-view';
import {
  mergedPrices,
  pricesOf,
  problemText,
  rowTitle,
  samePrices,
  withRow,
  withUnit,
  withoutRow,
  withoutUnit,
  type PriceWords,
} from '../lib/price-table';
import { isStale } from '../lib/refusals';

const P = 'marketing.prices';

const AMBER =
  'mb-4 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:bg-amber-950/40 dark:text-amber-200';

/** The table as it was opened for writing, and as it stands on the screen. */
interface Held {
  opened: MarketingPriceTableDto;
  prices: MarketingPrices;
}

/** A unit or a row in its dialog; `key` null for a new one. */
interface Written {
  what: 'unit' | 'row';
  key: string | null;
}

const Table = ({ id }: { id: string }): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const { data: table, isPending, error, refetch } = usePriceTable(id);
  const kind = table?.annex == null ? 'contract' : 'annex';
  const documentId = table === undefined ? '' : (table.annex?.id ?? table.contract.id);
  const { data: document } = useAgreement(kind, documentId);
  const rereadAgreement = useRereadAgreement();
  const rereadTable = useRereadPriceTable();

  const [held, setHeld] = useState<Held | null>(null);
  const [failure, setFailure] = useState<unknown>(null);
  const [merged, setMerged] = useState(false);
  const [writing, setWriting] = useState<Written | null>(null);
  const [removing, setRemoving] = useState<{ what: 'unit' | 'row'; key: string } | null>(null);
  const [rebasing, setRebasing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const saveTable = useSavePriceTable();

  const drop = (): void => {
    setHeld(null);
    setFailure(null);
    setMerged(false);
  };
  const dirty = held !== null && !samePrices(held.prices, held.opened);
  const guard = useUnsavedGuard({ dirty, onLeave: drop });

  const words = useMemo(
    (): PriceWords => ({
      t,
      locale,
      areas: table?.areas ?? [],
      currencies: table?.currencies ?? null,
    }),
    [t, locale, table],
  );

  if (table === undefined) {
    return <RecordNotShown isPending={isPending} error={error} onRetry={() => void refetch()} />;
  }

  const prices = held?.prices ?? pricesOf(table);
  const { currencies, contract, annex } = table;
  const priced = table.services.filter((service) => MARKETING_PRICED_LINES.includes(service.line));
  // Without the currencies nothing can be named, nor saved.
  const mayWrite = table.mayEdit && currencies !== null && priced.length > 0;
  const change = (next: MarketingPrices): void => {
    setHeld({ opened: held?.opened ?? table, prices: next });
    setFailure(null);
  };

  /** True once the table on the screen is the one that is kept. */
  const save = async (): Promise<boolean> => {
    if (held === null || !dirty) return true;
    setFailure(null);
    setMerged(false);
    try {
      await saveTable.mutateAsync({
        id: table.id,
        body: { ...held.prices, version: held.opened.version },
      });
      setHeld(null);
      toast.success(t(`${P}.saved`));
      return true;
    } catch (refusal) {
      setFailure(refusal);
      if (!isStale(refusal)) return false;
      const fresh = await rereadTable(table.id).catch(() => null);
      if (fresh === null) return false;
      setFailure(null);
      if (!fresh.mayEdit) {
        // Submitted meanwhile: nothing of it can be written any more.
        setHeld(null);
        toast.error(t(`${P}.closed`));
        return false;
      }
      setHeld({ opened: fresh, prices: mergedPrices(held.opened, held.prices, fresh) });
      setMerged(true);
      return false;
    }
  };
  const submit = async (): Promise<void> => {
    if (!(await save())) return;
    // The save moved the document's version with the table's.
    await rereadAgreement(kind, documentId).catch(() => null);
    setSubmitting(true);
  };

  const problems = table.mayEdit
    ? marketingPriceProblems(
        prices,
        priced.map((service) => service.id),
      )
    : [];
  const annexName = (no: number): string =>
    t('marketing.annexes.numbered', { no: formatNumber(no, locale) });
  const documentName =
    annex === null ? contract.title : `${annexName(annex.no)} — ${annex.subject}`;
  const documentPath =
    annex === null
      ? `/marketing/contracts/${contract.id}`
      : `/marketing/contracts/annexes/${annex.id}`;
  const editing = (what: 'unit' | 'row', full: boolean) => ({
    full,
    onAdd: () => setWriting({ what, key: null }),
    onEdit: (key: string) => setWriting({ what, key }),
    onRemove: (key: string) => setRemoving({ what, key }),
  });
  const removed =
    removing === null
      ? ''
      : removing.what === 'unit'
        ? (prices.units.find((unit) => unit.key === removing.key)?.name ?? '')
        : prices.rows
            .filter((row) => row.key === removing.key)
            .map((row) => rowTitle(row, words))
            .join('');

  return (
    <PageContainer>
      <PageHeader
        title={t(`${P}.title`)}
        breadcrumbs={[
          { label: t('marketing.module.title') },
          { label: t('marketing.nav.contracts'), to: '/marketing/contracts' },
          { label: contract.code, to: `/marketing/contracts/${contract.id}` },
          ...(annex === null ? [] : [{ label: annexName(annex.no), to: documentPath }]),
          { label: t(`${P}.title`) },
        ]}
        aside={<AgreementStatus status={table.status} />}
        actions={
          mayWrite ? (
            <>
              {dirty && (
                <span className="text-sm text-slate-600 dark:text-slate-300" role="status">
                  {t(`${P}.unsaved`)}
                </span>
              )}
              <Button
                size="sm"
                variant="secondary"
                disabled={!dirty}
                loading={saveTable.isPending}
                onClick={() => void save()}
              >
                {t(`${P}.save`)}
              </Button>
              {document?.acts.includes('submit') === true && (
                <Button size="sm" disabled={saveTable.isPending} onClick={() => void submit()}>
                  {t('marketing.agreements.acts.submit')}
                </Button>
              )}
            </>
          ) : undefined
        }
      />

      {failure !== null && (
        <p
          role="alert"
          data-marketing-refusal=""
          className="mb-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950/40 dark:text-red-300"
        >
          {errorMessage(failure, locale)}
        </p>
      )}
      {merged && (
        <p role="alert" className={AMBER} data-price-merged="">
          {t(`${P}.merged`)}
        </p>
      )}
      {table.mayEdit && currencies === null && (
        <p role="status" className={AMBER}>
          {t(`${P}.currenciesFailed`)}
        </p>
      )}
      {priced.length === 0 && (
        <p role="status" className={AMBER}>
          {t(`${P}.noPricedService`)}
        </p>
      )}
      {table.outdated && (
        <p role="status" className={AMBER} data-price-outdated="">
          {t(`${P}.outdated`)}
        </p>
      )}
      {table.laterTable !== null && (
        <p role="status" className={AMBER} data-price-later="">
          {t(`${P}.later`, {
            date: formatDay(table.laterTable.effectiveFrom, locale),
            document:
              table.laterTable.annexNo === null
                ? t(`${P}.tables.ofContract`)
                : annexName(table.laterTable.annexNo),
          })}
        </p>
      )}

      <div className="space-y-4">
        <Card>
          <CardHeader
            title={t(`${P}.sections.facts`)}
            {...(mayWrite && annex !== null
              ? {
                  actions: (
                    <Button size="sm" variant="secondary" onClick={() => setRebasing(true)}>
                      {t(`${P}.rebase.action`)}
                    </Button>
                  ),
                }
              : {})}
          />
          <CardBody>
            <dl className="grid gap-x-6 sm:grid-cols-2 lg:grid-cols-4">
              <div className="py-2">
                <dt className="text-xs text-slate-500 dark:text-slate-400">
                  {t(`${P}.fields.document`)}
                </dt>
                <dd className="mt-0.5 text-sm text-slate-800 dark:text-slate-100">
                  <Link
                    to={documentPath}
                    className="text-brand-700 hover:underline dark:text-brand-300"
                  >
                    <span dir="auto">{documentName}</span>
                  </Link>
                </dd>
              </div>
              <Fact
                label={t('marketing.contracts.fields.client')}
                value={localized(contract.client.name, locale)}
              />
              <Fact
                label={t(`${P}.fields.effectiveFrom`)}
                value={formatDay(table.effectiveFrom, locale)}
              />
              <Fact
                label={t(`${P}.fields.base`)}
                value={
                  table.base === null
                    ? null
                    : t(`${P}.baseFrom`, { date: formatDay(table.base.effectiveFrom, locale) })
                }
              />
            </dl>
          </CardBody>
        </Card>

        <PriceUnitsCard
          table={table}
          prices={prices}
          words={words}
          {...(mayWrite
            ? { edit: editing('unit', prices.units.length >= MARKETING_PRICE_MAX_UNITS) }
            : {})}
        />
        <PriceRowsCard
          table={table}
          prices={prices}
          words={words}
          {...(mayWrite
            ? { edit: editing('row', prices.rows.length >= MARKETING_PRICE_MAX_ROWS) }
            : {})}
        />

        {problems.length > 0 && (
          <Card>
            <CardHeader title={t(`${P}.sections.problems`)} />
            <CardBody>
              <ul className="list-disc space-y-1 ps-5 text-sm text-amber-700 dark:text-amber-400">
                {problems.map((problem, index) => (
                  <li key={index} data-price-problem={problem.problem}>
                    {problemText(problem, prices, table.services, words)}
                  </li>
                ))}
              </ul>
            </CardBody>
          </Card>
        )}

        <PriceTrial prices={prices} services={table.services} words={words} />
      </div>

      {writing?.what === 'unit' && (
        <PriceUnitDialog
          open
          onClose={() => setWriting(null)}
          unit={prices.units.find((unit) => unit.key === writing.key) ?? null}
          currencies={currencies ?? []}
          onSave={(unit) => change(withUnit(prices, unit))}
        />
      )}
      {writing?.what === 'row' && (
        <PriceRowDialog
          open
          onClose={() => setWriting(null)}
          row={prices.rows.find((row) => row.key === writing.key) ?? null}
          units={prices.units}
          services={priced}
          words={words}
          onSave={(row) => change(withRow(prices, row))}
        />
      )}
      <AskDialog
        open={removing !== null}
        title={t(`${P}.remove.${removing?.what ?? 'row'}`)}
        keep={t('common.cancel')}
        drop={t('common.delete')}
        onKeep={() => setRemoving(null)}
        onDrop={() => {
          if (removing === null) return;
          change((removing.what === 'unit' ? withoutUnit : withoutRow)(prices, removing.key));
          setRemoving(null);
        }}
      >
        {t(`${P}.remove.${removing?.what ?? 'row'}Body`, { name: removed })}
      </AskDialog>
      <AskDialog
        open={guard.leaveOpen}
        title={t(`${P}.leave.title`)}
        keep={t(`${P}.leave.keep`)}
        drop={t(`${P}.leave.drop`)}
        onKeep={guard.cancel}
        onDrop={guard.confirm}
      >
        {t(`${P}.leave.body`)}
      </AskDialog>
      {annex !== null && (
        <RebaseDialog
          open={rebasing}
          onClose={() => setRebasing(false)}
          table={table}
          onDone={drop}
        />
      )}
      {document !== undefined && (
        <ConfirmActDialog
          act="submit"
          open={submitting}
          onClose={() => setSubmitting(false)}
          of={{ kind, id: document.id, version: document.version }}
          about={documentName}
        />
      )}
    </PageContainer>
  );
};

export const PriceTablePage = (): JSX.Element => {
  const { tableId = '' } = useParams<{ tableId: string }>();
  return <Table key={tableId} id={tableId} />;
};
