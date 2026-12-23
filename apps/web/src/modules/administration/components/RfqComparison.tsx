// The offers of an RFQ side by side, «مقارنة العروض» (P3 plan §7.6, §9.4; P3.W2): what the policy asks
// of a valid award, each line's offers under its item, and each quotation's totals. The record mounts it
// once the RFQ is issued, and hands it the read, whose failure the page's own alert says.
//
// THE SERVER JUDGES AND THIS DRAWS: which price is the lowest, which quotation is valid and why another is
// not come with each offer, worked out at each read. No row is moved for its price, since the lowest is a
// mark and never a rank, and it may stand on an offer nobody can award.
//
// THE MINIMUM AND THE COUNT ARE OF THE WHOLE REQUEST, never of a line (P3Q-7), and are drawn while the
// server answers them: from the issue to the award. Once awarded, the award's own card says what it came
// to; once cancelled, nothing is asked of its offers and none is said to be valid or not.
//
// An offer's own note is on its quotation and not in the comparison, so it is read from the list the
// quotations' card draws. While that list could not be read a line says so: a dash would say there is no
// note. Each row names its item for a screen reader, since the line over its offers is no row header.
import { memo, useState, type ReactNode } from 'react';
import {
  ADMINISTRATION_QUOTATION_CURRENCY,
  type AdministrationQuotationBand,
  type AdministrationQuotationDto,
  type AdministrationRfqComparisonDto,
  type AdministrationRfqComparisonLineDto,
  type AdministrationRfqComparisonQuotationDto,
  type AdministrationRfqDetailDto,
  type AdministrationRfqOfferDto,
  type Locale,
} from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { Can } from '../../../platform/rbac/Can';
import { useAppSelector } from '../../../store';
import { errorMessage, hasError } from '../../../shared/lib/errors';
import { cn } from '../../../shared/lib/cn';
import { formatMoney, formatNumber, localized } from '../../../shared/lib/format';
import { Badge } from '../../../shared/ui/Badge';
import { Button } from '../../../shared/ui/Button';
import { Card, CardBody, CardHeader } from '../../../shared/ui/Card';
import { DataTable, type Column } from '../../../shared/ui/DataTable';
import { DownloadIcon } from '../../../shared/ui/icons';
import { ErrorState } from '../../../shared/ui/states/ErrorState';
import { LoadingState } from '../../../shared/ui/states/LoadingState';
import { toast } from '../../../shared/ui/toast/toast-store';
import { exportRfqComparison } from '../api/rfqs-api';
import { actOf, formatYmd } from '../lib/purchase-request-view';
import { readRefused } from '../lib/refusals';
import { OFFER_MARK_TONE, invalidReasons, offerMarks, type OfferMark } from '../lib/rfq-view';
import { type QuotationsRead } from './QuotationsCard';

const R = 'administration.rfqs';
const P = 'administration.rfqs.comparison';

/** The module's heading of a part inside a card. */
const PART_HEADING = 'mb-2 text-xs font-semibold text-slate-600 dark:text-slate-300';

/**
 * On the box around a card's header: its buttons go under the title where the two do not fit one line.
 * The shared header narrows its title alone, which on a phone would leave this one a single letter.
 */
export const WRAPS_HEADER = '[&>div:first-child]:flex-wrap';

/** As wide as a phone's screen leaves it: the table keeps this line at its start while it scrolls. */
const LINE_LABEL_WIDTH = 'max-w-[calc(100vw-8rem)]';

/** The marks beside a supplier's name; the price's and the quantity's stand beside theirs. */
const SUPPLIER_MARKS: readonly OfferMark[] = [
  'awarded',
  'expired',
  'fileBlocked',
  'fileUnavailable',
  'supplierInactive',
];

type Translate = ReturnType<typeof useT>;

/** A band of the policy by the awards it is for: up to an amount, any higher, or any at all. */
export const bandWords = (
  { upTo }: Pick<AdministrationQuotationBand, 'upTo'>,
  bands: readonly AdministrationQuotationBand[],
  locale: Locale,
  t: Translate,
): string =>
  upTo === null
    ? t(bands.length === 1 ? `${P}.bandAny` : `${P}.bandHigher`)
    : t(`${P}.bandUpTo`, { amount: formatMoney(upTo, ADMINISTRATION_QUOTATION_CURRENCY, locale) });

/**
 * A quotation's adjustment in words, or null when it has none: a bare minus can end up on the wrong
 * side of a figure in an Arabic line.
 */
export const adjustmentWords = (
  {
    adjustment,
    currency,
  }: Pick<AdministrationRfqComparisonQuotationDto, 'adjustment' | 'currency'>,
  locale: Locale,
  t: Translate,
): string | null =>
  adjustment === 0
    ? null
    : t(adjustment < 0 ? `${P}.discount` : `${P}.addition`, {
        amount: formatMoney(Math.abs(adjustment), currency, locale),
      });

/** The read of the comparison, as the record holds it for its alert and this card alike. */
export interface ComparisonRead {
  data: AdministrationRfqComparisonDto | undefined;
  error: unknown;
  isFetching: boolean;
  refetch: () => Promise<unknown>;
}

/** One offer, on the line it is for. */
interface OfferRow {
  line: AdministrationRfqComparisonLineDto;
  offer: AdministrationRfqOfferDto;
}

const Marks = ({ marks }: { marks: readonly OfferMark[] }): JSX.Element | null => {
  const t = useT();
  if (marks.length === 0) return null;
  return (
    <span className="mt-1 flex flex-wrap gap-1 whitespace-nowrap">
      {marks.map((mark) => (
        <Badge key={mark} size="sm" tone={OFFER_MARK_TONE[mark]}>
          {t(`${P}.marks.${mark}`)}
        </Badge>
      ))}
    </span>
  );
};

/** A supplier in a row: the name in its own direction, its code, and the paper's own number. */
const SupplierName = ({
  supplier,
  reference = null,
}: {
  supplier: AdministrationRfqOfferDto['supplier'];
  reference?: string | null;
}): JSX.Element => {
  const locale = useAppSelector((state): Locale => state.locale.locale);
  return (
    <>
      <p className="font-medium text-slate-800 dark:text-slate-100">
        <span dir="auto">{localized(supplier.name, locale)}</span>
      </p>
      <p className="flex flex-wrap gap-x-2 text-slate-500 dark:text-slate-400">
        <span dir="ltr" className="whitespace-nowrap font-mono text-xs">
          {supplier.code}
        </span>
        {reference !== null && (
          <span dir="ltr" className="break-all font-mono text-xs">
            {reference}
          </span>
        )}
      </p>
    </>
  );
};

/** A line, named over its offers: its item, how much was asked for, and its note. */
const LineLabel = ({ line }: { line: AdministrationRfqComparisonLineDto }): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  return (
    <span className={`inline-flex flex-wrap items-baseline gap-x-3 gap-y-0.5 ${LINE_LABEL_WIDTH}`}>
      <span>{localized(line.itemName, locale)}</span>
      <span dir="ltr" className="whitespace-nowrap font-mono text-xs">
        {line.itemCode}
      </span>
      <span className="whitespace-nowrap tabular-nums">
        {t(`${R}.dialogs.award.asked`, {
          qty: formatNumber(line.qty, locale),
          unit: line.unitName === null ? '' : localized(line.unitName, locale),
        }).trim()}
      </span>
      {line.notes !== null && (
        <span dir="auto" className="font-normal">
          {line.notes}
        </span>
      )}
    </span>
  );
};

/**
 * A supplier's own words in a cell, or a dash. The notes run to 2,000 characters, and a column squeezed to
 * what the figures leave it would make a row taller than the screen: so the cell is as wide as its words
 * are, up to what a phone shows of a line.
 */
const said = (words: string | null): JSX.Element | string =>
  words === null ? (
    '—'
  ) : (
    <span dir="auto" className="block w-max max-w-80 break-words">
      {words}
    </span>
  );

/**
 * What the policy asks of an award by its value, and how many of the quotations are valid. The server
 * answers both from the issue to the award and neither after, so an RFQ that ended has no such part.
 */
const Minimums = ({
  comparison,
}: {
  comparison: AdministrationRfqComparisonDto;
}): JSX.Element | null => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const { quotationBands: bands, validQuotations: valid, quotations } = comparison;
  if (bands === null || valid === null) return null;
  const facts: readonly (readonly [label: string, count: number])[] = [
    ...bands.map((band) => [bandWords(band, bands, locale, t), band.minimumQuotations] as const),
    [t(`${P}.valid`), valid],
    ...(quotations.length === valid ? [] : [[t(`${P}.recorded`), quotations.length] as const]),
  ];
  return (
    <section data-comparison-minimums="">
      <h4 className={PART_HEADING}>{t(`${P}.minimums`)}</h4>
      <dl className="grid gap-x-6 sm:grid-cols-2 lg:grid-cols-4">
        {facts.map(([label, count]) => (
          <div key={label} className="py-2">
            <dt className="text-xs text-slate-500 dark:text-slate-400">{label}</dt>
            <dd className="mt-0.5 text-sm tabular-nums text-slate-800 dark:text-slate-100">
              {formatNumber(count, locale)}
            </dd>
          </div>
        ))}
      </dl>
      <p className="text-xs text-slate-500 dark:text-slate-400">{t(`${P}.valueNote`)}</p>
    </section>
  );
};

/**
 * Every offer under the line it is for, in the order the quotations were recorded. Memoised: there may be
 * 2,000 of them, and the record draws again at each dialog it opens and each read it starts.
 */
const OffersByLine = memo(function OffersByLine({
  comparison,
  quotations,
  unread,
}: {
  comparison: AdministrationRfqComparisonDto;
  /** The quotations' list, which holds the offers' notes; undefined while none was read. */
  quotations: readonly AdministrationQuotationDto[] | undefined;
  /** The last read of that list came to nothing. */
  unread: boolean;
}): JSX.Element {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const rows = comparison.lines.flatMap((line) =>
    line.offers.map((offer): OfferRow => ({ line, offer })),
  );
  const lines = new Map(comparison.lines.map((line) => [line.lineId, line]));
  const notes = new Map(
    (quotations ?? []).flatMap((quotation) =>
      quotation.lines.map((line) => [line.lineId, line.notes] as const),
    ),
  );
  const unoffered = comparison.lines.flatMap((line, index) =>
    line.offers.length === 0
      ? [
          t(`${R}.quotations.lines.box`, {
            n: formatNumber(index + 1, locale),
            label: localized(line.itemName, locale),
          }),
        ]
      : [],
  );

  const columns: Column<OfferRow>[] = [
    {
      key: 'supplier',
      header: t(`${P}.columns.supplier`),
      render: ({ line, offer }) => (
        <div className="w-32">
          <span className="sr-only">{localized(line.itemName, locale)}</span>
          <SupplierName supplier={offer.supplier} />
          <Marks marks={offerMarks(offer).filter((mark) => SUPPLIER_MARKS.includes(mark))} />
        </div>
      ),
    },
    {
      key: 'unitPrice',
      header: t(`${P}.columns.unitPrice`),
      align: 'end',
      render: ({ offer }) => (
        <>
          <span className="whitespace-nowrap tabular-nums">
            {formatMoney(offer.unitPrice, ADMINISTRATION_QUOTATION_CURRENCY, locale)}
          </span>
          {offer.lowest && (
            <span className="mt-1 flex justify-end whitespace-nowrap">
              <Badge size="sm" tone={OFFER_MARK_TONE.lowest}>
                {t(`${P}.marks.lowest`)}
              </Badge>
            </span>
          )}
        </>
      ),
    },
    {
      key: 'offeredQty',
      header: t(`${P}.columns.offeredQty`),
      align: 'end',
      render: ({ offer }) => (
        <>
          <span className="whitespace-nowrap tabular-nums">
            {formatNumber(offer.offeredQty, locale)}
          </span>
          {offer.partial && (
            <span className="mt-1 flex justify-end whitespace-nowrap">
              <Badge size="sm" tone={OFFER_MARK_TONE.partial}>
                {t(`${P}.marks.partial`)}
              </Badge>
            </span>
          )}
        </>
      ),
    },
    {
      key: 'lineTotal',
      header: t(`${P}.columns.lineTotal`),
      align: 'end',
      render: ({ offer }) => (
        <span className="whitespace-nowrap tabular-nums">
          {formatMoney(offer.lineTotal, ADMINISTRATION_QUOTATION_CURRENCY, locale)}
        </span>
      ),
    },
    {
      key: 'leadTime',
      header: t(`${P}.columns.leadTime`),
      align: 'end',
      render: ({ offer }) =>
        offer.leadTimeDays === null ? (
          '—'
        ) : (
          <span className="whitespace-nowrap tabular-nums">
            {formatNumber(offer.leadTimeDays, locale)}
          </span>
        ),
    },
    {
      key: 'notes',
      header: t(`${P}.columns.notes`),
      render: ({ offer }) => {
        const note = notes.get(offer.quotationLineId);
        // Not read is not «none»: the cell stays empty, and the line under the table says it.
        if (note === undefined) return null;
        return said(note);
      },
    },
  ];

  return (
    <section data-comparison-offers="">
      <h4 className={PART_HEADING}>{t(`${P}.byLine`)}</h4>
      {comparison.status === 'awarded' && (
        <p className="mb-2 text-xs text-slate-500 dark:text-slate-400">{t(`${P}.judgedAtAward`)}</p>
      )}
      <DataTable
        embedded
        dense
        // Narrower than the table's own floor, so a phone shows the supplier, the unit price and its
        // mark before any scroll.
        minColumnWidth={6.5}
        columns={columns}
        rows={rows}
        rowKey={({ offer }) => offer.quotationLineId}
        group={{
          of: ({ line }) => line.lineId,
          label: (id) => {
            const line = lines.get(id);
            return line === undefined ? null : <LineLabel line={line} />;
          },
          count: (n) => formatNumber(n, locale),
        }}
      />
      {unread && rows.some(({ offer }) => !notes.has(offer.quotationLineId)) && (
        <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">{t(`${P}.notesUnread`)}</p>
      )}
      {unoffered.length > 0 && (
        <div className="mt-2 text-sm" data-comparison-unoffered="">
          <p className="text-slate-600 dark:text-slate-300">{t(`${P}.linesWithoutOffers`)}</p>
          <ul className="mt-1 list-disc space-y-0.5 ps-5 text-slate-800 dark:text-slate-100">
            {unoffered.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
});

/** Each quotation's own figures: whether it counts, until when, and what it comes to. */
const Totals = ({ comparison }: { comparison: AdministrationRfqComparisonDto }): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const money = (amount: number, currency: string): JSX.Element => (
    <span className="whitespace-nowrap tabular-nums">{formatMoney(amount, currency, locale)}</span>
  );
  const columns: Column<AdministrationRfqComparisonQuotationDto>[] = [
    {
      key: 'supplier',
      header: t(`${P}.columns.supplier`),
      render: (quotation) => (
        <div className="w-32">
          <SupplierName supplier={quotation.supplier} reference={quotation.supplierQuoteRef} />
        </div>
      ),
    },
    // A cancelled RFQ says of no quotation that it counts, or that it does not.
    ...(comparison.quotations.every(({ valid }) => valid === null)
      ? []
      : [
          {
            key: 'validity',
            header: t(`${P}.totals.validity`),
            render: (quotation: AdministrationRfqComparisonQuotationDto) =>
              quotation.valid === null ? (
                '—'
              ) : quotation.valid ? (
                <Badge size="sm" tone="success">
                  {t(`${P}.isValid`)}
                </Badge>
              ) : (
                <>
                  <Badge size="sm" tone="warning">
                    {t(`${P}.notValid`)}
                  </Badge>
                  {/* An award made before its reasons were stored has none to say. */}
                  <Marks marks={invalidReasons(quotation, comparison)} />
                </>
              ),
          },
        ]),
    {
      key: 'validUntil',
      header: t(`${R}.quotations.fields.validUntil`),
      render: ({ validUntil }) => (
        <span className="whitespace-nowrap">{formatYmd(validUntil, locale)}</span>
      ),
    },
    {
      key: 'linesTotal',
      header: t(`${P}.totals.lines`),
      align: 'end',
      render: ({ linesTotal, currency }) => money(linesTotal, currency),
    },
    {
      key: 'adjustment',
      header: t(`${P}.totals.adjustment`),
      align: 'end',
      render: (quotation) => {
        const words = adjustmentWords(quotation, locale, t);
        return words === null ? (
          '—'
        ) : (
          <span className="whitespace-nowrap tabular-nums">{words}</span>
        );
      },
    },
    {
      key: 'tax',
      header: t(`${P}.totals.tax`),
      align: 'end',
      render: ({ tax, currency }) => money(tax, currency),
    },
    {
      key: 'total',
      header: t(`${P}.totals.total`),
      align: 'end',
      render: ({ total, currency }) => (
        <span className="font-semibold">{money(total, currency)}</span>
      ),
    },
    {
      key: 'deliveryTerms',
      header: t(`${R}.quotations.fields.deliveryTerms`),
      render: ({ deliveryTerms }) => said(deliveryTerms),
    },
    {
      key: 'paymentTerms',
      header: t('administration.suppliers.fields.paymentTerms'),
      render: ({ paymentTerms }) => said(paymentTerms),
    },
    {
      key: 'notes',
      header: t(`${P}.columns.notes`),
      render: ({ notes }) => said(notes),
    },
  ];

  return (
    <section data-comparison-totals="">
      <h4 className={PART_HEADING}>{t(`${P}.byQuotation`)}</h4>
      <DataTable
        embedded
        dense
        columns={columns}
        rows={comparison.quotations}
        rowKey={(quotation) => quotation.quotationId}
      />
    </section>
  );
};

/**
 * The comparison as a file: the server's own columns, under a key of its own that no act of the record
 * lists, so this is the one place these screens ask for a key. The toast's title is cut to one line, so
 * the reason is its description.
 */
const ExportButton = ({
  rfq,
}: {
  rfq: Pick<AdministrationRfqDetailDto, 'id' | 'number'>;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const [exporting, setExporting] = useState(false);
  const run = async (): Promise<void> => {
    setExporting(true);
    try {
      await exportRfqComparison(rfq.id, rfq.number);
    } catch (failure) {
      toast.error(t(`${P}.exportFailed`), errorMessage(failure, locale));
    } finally {
      setExporting(false);
    }
  };
  return (
    <Button
      size="sm"
      variant="secondary"
      loading={exporting}
      leftIcon={<DownloadIcon className="h-4 w-4" />}
      data-comparison-export=""
      onClick={() => void run()}
    >
      {t(`${P}.export`)}
    </Button>
  );
};

export const RfqComparison = ({
  rfq,
  read,
  quotations,
  actions,
  className,
}: {
  rfq: Pick<AdministrationRfqDetailDto, 'id' | 'number' | 'availableActions'>;
  read: ComparisonRead;
  /** The read of the quotations' list, for the notes of their offers. */
  quotations: Pick<QuotationsRead, 'data' | 'error'>;
  /** What the record hands this card's header: the award sheet's print. */
  actions?: ReactNode;
  className?: string;
}): JSX.Element => {
  const t = useT();
  const { data, error, refetch } = read;
  // A read that is refused says the comparison is out of the reader's reach: nothing it held stays.
  const comparison = readRefused(error) ? undefined : data;
  const offered = comparison?.lines.some((line) => line.offers.length > 0) === true;

  return (
    <Card className={cn(WRAPS_HEADER, className)}>
      <CardHeader
        title={t(`${P}.title`)}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {actions}
            {/* With no offer the file would hold its headings alone. */}
            {offered && (
              <Can permission="administrationRfq.export">
                <ExportButton rfq={rfq} />
              </Can>
            )}
          </div>
        }
      />
      <CardBody className="space-y-4">
        {comparison === undefined ? (
          hasError(error) ? (
            <ErrorState error={error} onRetry={() => void refetch()} />
          ) : (
            <LoadingState />
          )
        ) : (
          <>
            <Minimums comparison={comparison} />
            {offered ? (
              <>
                <OffersByLine
                  comparison={comparison}
                  quotations={readRefused(quotations.error) ? undefined : quotations.data}
                  unread={hasError(quotations.error)}
                />
                <Totals comparison={comparison} />
              </>
            ) : (
              <p className="text-sm text-slate-500 dark:text-slate-400">
                {t(
                  actOf(rfq, 'recordQuotation') === undefined
                    ? `${R}.quotations.none`
                    : `${R}.quotations.empty`,
                )}
              </p>
            )}
          </>
        )}
      </CardBody>
    </Card>
  );
};
