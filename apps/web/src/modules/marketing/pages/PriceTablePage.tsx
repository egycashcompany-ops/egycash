// A price table «جدول الأسعار» (marketing-module-design §5.7, §10), as the owner's approved drawing has
// it: which document it belongs to and from which day, the accounting units, the prices, and «جرّب السعر».
//
// NOTHING IS SENT UNTIL «حفظ المسودة»: a unit and a row go into the table on the screen, which is saved
// whole, finished or not. Leaving with anything unsaved asks first. What is still to be completed before
// the document may be submitted is named on the page, by the check the server makes. A save refused because
// somebody else saved lays this reader's changes over theirs, and says so.
//
// WHAT IS SHOWN IS WHAT IS KEPT, unless something is unsaved and may still be saved (`unsavedOf`). So prices
// somebody else saved reach the page, and prices typed over a table sent for approval meanwhile leave it.
// A dialog works on the prices as they were when it opened: a re-read behind it resets nothing typed, and
// a change made over prices saved since is laid over them by the refused save, like any other. While a save
// or a submission is on its way nothing is changed: what it answers with replaces what is on the page.
//
// The submission is the document's own act, offered here too, where the prices are typed: with anything
// unsaved it saves first.
import { useEffect, useMemo, useState } from 'react';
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
  heldOf,
  mergedPrices,
  pricesOf,
  problemText,
  rowTitle,
  samePrices,
  unsavedOf,
  withRow,
  withUnit,
  withoutRow,
  withoutUnit,
  type HeldPrices,
  type PriceWords,
} from '../lib/price-table';
import { hasMoved, isStale } from '../lib/refusals';

const P = 'marketing.prices';

const AMBER =
  'mb-4 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:bg-amber-950/40 dark:text-amber-200';

/** What did not load, and the way to ask for it again. */
const NotLoaded = ({
  text,
  loading,
  onRetry,
}: {
  text: string;
  loading: boolean;
  onRetry: () => void;
}): JSX.Element => {
  const t = useT();
  return (
    <div
      role="status"
      className={`${AMBER} flex flex-col items-start gap-2 sm:flex-row sm:items-center sm:gap-x-3`}
    >
      <p className="min-w-0 sm:flex-1">{text}</p>
      <Button size="sm" variant="secondary" loading={loading} onClick={onRetry}>
        {t('common.retry')}
      </Button>
    </div>
  );
};

/** A unit or a row in its dialog, among the prices the dialog opened on; `key` null for a new one. */
interface Written {
  what: 'unit' | 'row';
  key: string | null;
  from: HeldPrices;
}

const Table = ({ id }: { id: string }): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const { data: table, isPending, isFetching, error, refetch } = usePriceTable(id);
  const kind = table?.annex == null ? 'contract' : 'annex';
  const documentId = table === undefined ? '' : (table.annex?.id ?? table.contract.id);
  const sent = useAgreement(kind, documentId);
  const document = sent.data;
  // A renewal's prices are copied again with the raise its contract states.
  const { data: renewed } = useAgreement(
    'contract',
    table?.annex?.kind === 'renewal' ? table.contract.id : '',
  );
  const rereadAgreement = useRereadAgreement();
  const rereadTable = useRereadPriceTable();

  const [held, setHeld] = useState<HeldPrices | null>(null);
  const [failure, setFailure] = useState<unknown>(null);
  /** What the page has to say about the prices on it, over them. */
  const [notice, setNotice] = useState<'merged' | 'changed' | 'closed' | null>(null);
  const [writing, setWriting] = useState<Written | null>(null);
  const [removing, setRemoving] = useState<(Written & { key: string }) | null>(null);
  /** The table as it was when its copying again was opened: that version is the one replaced. */
  const [rebasing, setRebasing] = useState<MarketingPriceTableDto | null>(null);
  /** The version of the document being submitted: the one whose prices were on the page. */
  const [submitting, setSubmitting] = useState<number | null>(null);
  /** A save or a submission, until the last of what it reads has answered. */
  const [busy, setBusy] = useState<'save' | 'submit' | null>(null);
  const saveTable = useSavePriceTable();

  const drop = (): void => {
    setHeld(null);
    setFailure(null);
    setNotice(null);
  };
  const unsaved = table === undefined ? null : unsavedOf(held, table);
  const dirty = unsaved !== null;
  const guard = useUnsavedGuard({ dirty, onLeave: drop });

  // Sent for approval meanwhile: nothing typed over it can be saved any more, so it goes, and is said.
  const closed = table !== undefined && !table.mayEdit;
  useEffect(() => {
    if (!closed) {
      // Open for writing again: what was said of it no longer holds.
      setNotice((said) => (said === 'closed' ? null : said));
      return;
    }
    const lost =
      writing !== null ||
      removing !== null ||
      rebasing !== null ||
      (held !== null && !samePrices(held.prices, held.opened));
    setHeld(null);
    setWriting(null);
    setRemoving(null);
    setRebasing(null);
    if (lost) {
      setFailure(null);
      setNotice('closed');
    }
  }, [closed, held, writing, removing, rebasing]);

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

  const prices = unsaved?.prices ?? pricesOf(table);
  const { currencies, contract, annex } = table;
  const priced = table.services.filter((service) => MARKETING_PRICED_LINES.includes(service.line));
  // Without the currencies nothing can be named, nor saved.
  const mayWrite = table.mayEdit && currencies !== null && priced.length > 0;
  const change = ({ opened }: HeldPrices, next: MarketingPrices): void => {
    setHeld({ opened, prices: next });
    setFailure(null);
    setNotice(null);
  };

  /** The table as it is kept, once it is the one on the screen; null when it could not be saved. */
  const save = async (): Promise<MarketingPrices | null> => {
    if (unsaved === null) return table;
    setFailure(null);
    setNotice(null);
    try {
      const saved = await saveTable.mutateAsync({
        id: table.id,
        body: { ...unsaved.prices, version: unsaved.opened.version },
      });
      setHeld(null);
      toast.success(t(`${P}.saved`));
      return saved;
    } catch (refusal) {
      setFailure(refusal);
      if (!hasMoved(refusal)) return null;
      const fresh = await rereadTable(table.id).catch(() => null);
      // One that may no longer be written is said, and what was typed let go, as the page reads it.
      if (fresh === null || !fresh.mayEdit) return null;
      if (!isStale(refusal)) return null;
      setFailure(null);
      setHeld({ opened: fresh, prices: mergedPrices(unsaved.opened, unsaved.prices, fresh) });
      setNotice('merged');
      return null;
    }
  };
  const submit = async (): Promise<void> => {
    const seen = await save();
    if (seen === null) return;
    setNotice(null);
    // The document first, then its prices: a save between the two leaves its version behind, and the
    // submission is refused. The save above moved both.
    try {
      const now = await rereadAgreement(kind, documentId);
      const kept = await rereadTable(table.id);
      if (!kept.mayEdit) setNotice('closed');
      else if (samePrices(kept, seen)) setSubmitting(now.version);
      else setNotice('changed');
    } catch (refusal) {
      setFailure(refusal);
    }
  };
  const run = async (what: 'save' | 'submit'): Promise<void> => {
    setBusy(what);
    try {
      await (what === 'save' ? save() : submit());
    } finally {
      setBusy(null);
    }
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
  const editing = (what: 'unit' | 'row', max: number) => ({
    max,
    busy: busy !== null,
    onAdd: () => setWriting({ what, key: null, from: heldOf(held, table) }),
    onEdit: (key: string) => setWriting({ what, key, from: heldOf(held, table) }),
    onRemove: (key: string) => setRemoving({ what, key, from: heldOf(held, table) }),
  });
  const removed =
    removing === null
      ? ''
      : removing.what === 'unit'
        ? (removing.from.prices.units.find((unit) => unit.key === removing.key)?.name ?? '')
        : removing.from.prices.rows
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
                disabled={!dirty || busy !== null}
                loading={busy === 'save'}
                onClick={() => void run('save')}
              >
                {t(`${P}.save`)}
              </Button>
              {document?.acts.includes('submit') === true && (
                <Button
                  size="sm"
                  disabled={busy !== null}
                  loading={busy === 'submit'}
                  onClick={() => void run('submit')}
                >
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
      {notice !== null && (
        <p role="alert" className={AMBER} data-price-notice={notice}>
          {t(`${P}.${notice}`)}
        </p>
      )}
      {table.mayEdit && currencies === null && (
        <NotLoaded
          text={t(`${P}.currenciesFailed`)}
          loading={isFetching}
          onRetry={() => void refetch()}
        />
      )}
      {mayWrite && document === undefined && sent.isError && (
        <NotLoaded
          text={t(`${P}.documentFailed`)}
          loading={sent.isFetching}
          onRetry={() => void sent.refetch()}
        />
      )}
      {priced.length === 0 && (
        <p role="status" className={AMBER}>
          {t(`${P}.noPricedService`)}
        </p>
      )}
      {table.outdated && (
        <p role="status" className={AMBER} data-price-outdated="">
          {t(table.status === 'draft' ? `${P}.outdated` : `${P}.outdatedSent`)}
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
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={busy !== null}
                      onClick={() => setRebasing(table)}
                    >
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
          {...(mayWrite ? { edit: editing('unit', MARKETING_PRICE_MAX_UNITS) } : {})}
        />
        <PriceRowsCard
          table={table}
          prices={prices}
          words={words}
          {...(mayWrite ? { edit: editing('row', MARKETING_PRICE_MAX_ROWS) } : {})}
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
          unit={writing.from.prices.units.find((unit) => unit.key === writing.key) ?? null}
          currencies={currencies ?? []}
          onSave={(unit) => change(writing.from, withUnit(writing.from.prices, unit))}
        />
      )}
      {writing?.what === 'row' && (
        <PriceRowDialog
          open
          onClose={() => setWriting(null)}
          row={writing.from.prices.rows.find((row) => row.key === writing.key) ?? null}
          units={writing.from.prices.units}
          services={priced}
          words={words}
          onSave={(row) => change(writing.from, withRow(writing.from.prices, row))}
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
          const without = removing.what === 'unit' ? withoutUnit : withoutRow;
          change(removing.from, without(removing.from.prices, removing.key));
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
          open={rebasing !== null}
          onClose={() => setRebasing(null)}
          table={rebasing ?? table}
          raiseOf={renewed?.renewal.increaseBasisPoints ?? null}
          onDone={drop}
        />
      )}
      {document !== undefined && (
        <ConfirmActDialog
          act="submit"
          onPriceTable
          open={submitting !== null}
          onClose={() => setSubmitting(null)}
          of={{ kind, id: document.id, version: submitting ?? document.version }}
          about={`${documentName} — ${contract.code}`}
        />
      )}
    </PageContainer>
  );
};

export const PriceTablePage = (): JSX.Element => {
  const { tableId = '' } = useParams<{ tableId: string }>();
  return <Table key={tableId} id={tableId} />;
};
