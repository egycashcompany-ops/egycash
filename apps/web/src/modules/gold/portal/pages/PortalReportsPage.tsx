// التقارير — معدل الحركة الشهرى and الإقفال الشهرى, for this customer alone.
//
// The same two reports the vault runs, and the SAME printed output: the customer prints the exact
// document their account manager would hand them. The server forces the fund filter to their own
// company, so the filters here are only the metal and the period.
//
// Both reports are about FUNDS — gold's own rule, in ported code this work does not edit. A
// customer registered as a company or an institution therefore has no rows, and is told why rather
// than left looking at an empty table.
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { type GoldFundClosingMonthDto } from '@ecms/contracts';
import { useT } from '../../../../platform/localization/useT';
import { Button } from '../../../../shared/ui/Button';
import { Card } from '../../../../shared/ui/Card';
import { Field, Input, Select } from '../../../../shared/ui/form';
import { DataTable, type Column } from '../../../../shared/ui/DataTable';
import { LoadingState } from '../../../../shared/ui/states/LoadingState';
import { PrinterIcon } from '../../../../shared/ui/icons';
import { toast } from '../../../../shared/ui/toast/toast-store';
import { metalLabel, metalOptions } from '../../components/gold-labels';
import { fmtDecimal2, fmtDigits, fmtNumber } from '../../lib/gold-format';
import { printFundClosingHtml, printReportHtml } from '../../lib/gold-print';
import {
  useGoldPortalClosing,
  useGoldPortalMe,
  useGoldPortalMovement,
} from '../api/portal-queries';
import { PortalSection } from '../PortalList';
import { useRememberedFilters } from '../../../../shared/lib/useRememberedFilters';
import { withLatinFigures } from '../../../../shared/lib/format';

/**
 * Remembered across visits, PER TAB: only the metal. The reporting PERIOD stays local and
 * time-relative on purpose — it opens on the current year and the months elapsed so far, and
 * restoring last spring's window would answer a question nobody asked.
 */
const REMEMBERED_FILTERS = ['metal'] as const;

const num = (value: number): string => fmtDecimal2(value);

/**
 * «نوع السبائك» — all five metals, as the old select offered them (METAL_LABELS, PortalApp.jsx:19),
 * not just gold and silver: a customer holding platinum asks for its report like any other. It
 * leads each report's own filter row, where the old screen had it, though the value itself lives
 * once in the address bar for the page.
 */
const MetalSelect = ({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}): JSX.Element => {
  const t = useT();
  return (
    <Field label={t('gold.common.metalType')}>
      <Select value={value} onChange={(e) => onChange(e.target.value)}>
        {metalOptions(t).map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </Select>
    </Field>
  );
};

/** A blocked popup used to say so (print.js:127, :273); a print that silently does nothing does not. */
export const announceIfBlocked = (opened: boolean, t: ReturnType<typeof useT>): void => {
  if (!opened) toast.error(t('gold.common.popupBlocked'));
};

interface MovementRow {
  companyId: string;
  name: string;
  inCount: number;
  outCount: number;
  inWeight: number;
  outWeight: number;
  netWeight: number;
  balanceCount: number;
  balanceWeight: number;
}

const MovementReport = ({
  metalType,
  onMetalType,
}: {
  metalType: string;
  onMetalType: (value: string) => void;
}): JSX.Element => {
  const t = useT();
  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [fromMonth, setFromMonth] = useState(1);
  const [toMonth, setToMonth] = useState(now.getMonth() + 1);
  const query = useGoldPortalMovement({ metalType, year, fromMonth, toMonth });

  const rows = (query.data?.rows ?? []) as MovementRow[];
  const totals = query.data?.totals;

  const head = [
    t('gold.reports.fundName'),
    t('gold.reports.inBars'),
    t('gold.reports.outBars'),
    t('gold.reports.inWeight'),
    t('gold.reports.outWeight'),
    t('gold.reports.netGrams'),
    t('gold.reports.barsCount'),
    t('gold.reports.closingBalance'),
  ];
  const asRow = (r: MovementRow): string[] => [
    r.name,
    fmtNumber(r.inCount),
    fmtNumber(r.outCount),
    num(r.inWeight),
    num(r.outWeight),
    num(r.netWeight),
    fmtNumber(r.balanceCount),
    num(r.balanceWeight),
  ];

  const print = (): void => {
    // A paper is Latin for everyone, whoever prints it: its rows are built inside the wrap.
    const opened = withLatinFigures(() =>
      printReportHtml({
        title: t('gold.reports.movementTitle', { metal: metalLabel(t, metalType) }),
        subtitle: t('gold.reports.period', { from: fromMonth, to: toMonth, year }),
        table: {
          head,
          rows: rows.map(asRow),
          ...(totals === undefined
            ? {}
            : {
                total: [
                  t('gold.reports.grandTotal'),
                  fmtNumber(totals.inCount),
                  fmtNumber(totals.outCount),
                  num(totals.inWeight),
                  num(totals.outWeight),
                  num(totals.netWeight),
                  fmtNumber(totals.balanceCount),
                  num(totals.balanceWeight),
                ],
              }),
        },
      }),
    );
    announceIfBlocked(opened, t);
  };

  const columns: Column<MovementRow>[] = head.map((header, index) => ({
    key: String(index),
    header,
    align: index === 0 ? 'start' : 'end',
    render: (row) => asRow(row)[index] ?? '—',
  }));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <MetalSelect value={metalType} onChange={onMetalType} />
        <Field label={t('gold.reports.year')}>
          <Input
            type="number"
            value={String(year)}
            onChange={(e) => setYear(Number(e.target.value) || now.getFullYear())}
          />
        </Field>
        <Field label={t('gold.reports.fromMonth')}>
          <Input
            type="number"
            value={String(fromMonth)}
            onChange={(e) => setFromMonth(Math.min(12, Math.max(1, Number(e.target.value) || 1)))}
          />
        </Field>
        <Field label={t('gold.reports.toMonth')}>
          <Input
            type="number"
            value={String(toMonth)}
            onChange={(e) => setToMonth(Math.min(12, Math.max(1, Number(e.target.value) || 12)))}
          />
        </Field>
        {/* Never disabled, as the old button never was (PortalApp.jsx:81): an empty period prints
            as a statement that nothing moved, which the customer may want on paper. */}
        <Button variant="secondary" onClick={print}>
          <PrinterIcon className="h-4 w-4" /> {t('common.print')}
        </Button>
      </div>
      {query.isLoading ? (
        <LoadingState />
      ) : (
        <DataTable
          columns={columns}
          rows={rows}
          rowKey={(r) => r.companyId}
          empty={
            <p className="py-8 text-center text-sm text-slate-500">
              {t('gold.portal.reports.noMovement')}
            </p>
          }
        />
      )}
    </div>
  );
};

/**
 * The on-screen closing table carries the SAME eight columns as the printed sheet
 * (gold-print.ts printFundClosingHtml), as the old screen did (PortalApp.jsx:112): a customer who
 * hands the print to an auditor must be able to read it against the screen, column for column.
 */
const closingColumns = (t: ReturnType<typeof useT>): Column<GoldFundClosingMonthDto>[] => [
  {
    key: 'month',
    header: t('gold.reports.monthYear'),
    render: (r) => fmtDigits(`${String(r.year)}-${String(r.month).padStart(2, '0')}`),
  },
  {
    key: 'inCount',
    header: t('gold.reports.inBars'),
    align: 'end',
    render: (r) => fmtNumber(r.inCount),
  },
  {
    key: 'outCount',
    header: t('gold.reports.outBars'),
    align: 'end',
    render: (r) => fmtNumber(r.outCount),
  },
  {
    key: 'inWeight',
    header: t('gold.reports.inWeight'),
    align: 'end',
    render: (r) => num(r.inWeight),
  },
  {
    key: 'outWeight',
    header: t('gold.reports.outWeight'),
    align: 'end',
    render: (r) => num(r.outWeight),
  },
  { key: 'net', header: t('gold.reports.netGrams'), align: 'end', render: (r) => num(r.netWeight) },
  {
    key: 'balanceCount',
    header: t('gold.reports.barsCount'),
    align: 'end',
    render: (r) => fmtNumber(r.balanceCount),
  },
  {
    key: 'balance',
    header: t('gold.reports.closingBalance'),
    align: 'end',
    render: (r) => num(r.balanceWeight),
  },
];

const ClosingReport = ({
  metalType,
  onMetalType,
}: {
  metalType: string;
  onMetalType: (value: string) => void;
}): JSX.Element => {
  const t = useT();
  const query = useGoldPortalClosing({ metalType });
  const funds = query.data?.funds ?? [];
  const columns = closingColumns(t);

  const print = (): void => {
    // A paper is Latin for everyone, whoever prints it: its rows are built inside the wrap.
    const opened = withLatinFigures(() =>
      printFundClosingHtml({
        metalLabel: metalLabel(t, metalType),
        funds: funds.map((fund) => ({ name: fund.name, rows: fund.rows })),
      }),
    );
    announceIfBlocked(opened, t);
  };

  // The filter row stays put while the figures load, as the old section's did: only the list
  // below gives way to the spinner.
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <MetalSelect value={metalType} onChange={onMetalType} />
        {/* Never disabled, as the old button never was (PortalApp.jsx:103): an empty closing
            sheet is still a record. */}
        <Button variant="secondary" onClick={print}>
          <PrinterIcon className="h-4 w-4" /> {t('common.print')}
        </Button>
      </div>
      {query.isLoading ? (
        <LoadingState />
      ) : (
        <div className="space-y-5">
          {funds.length === 0 && (
            <p className="py-4 text-center text-sm text-slate-500">{t('gold.reports.noData')}</p>
          )}
          {funds.map((fund) => (
            <div key={fund.companyId}>
              {/* The fund's name on the old gold banner above its table (PortalApp.jsx:110). */}
              <div className="mb-2 rounded-lg bg-brand-400/10 px-3 py-2 font-bold text-slate-900 ring-1 ring-brand-400/30 dark:text-slate-50">
                {fund.name}
              </div>
              <DataTable
                columns={columns}
                rows={fund.rows}
                rowKey={(r) => `${String(r.year)}-${String(r.month)}`}
              />
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export const PortalReportsPage = (): JSX.Element => {
  const t = useT();
  const me = useGoldPortalMe();
  // The metal lives in the URL so the report is shareable and survives a reload — and so the
  // remembered-filters hook has something to remember. Written with `replace`: choosing a metal is
  // a view of this report, not a place to go Back to.
  const [sp, setSp] = useSearchParams();
  const tab: 'movement' | 'closing' = sp.get('tab') === 'closing' ? 'closing' : 'movement';
  useRememberedFilters([sp, setSp], REMEMBERED_FILTERS, '', tab);
  const patch = (updates: Record<string, string | null>): void => {
    const next = new URLSearchParams(sp);
    for (const [name, value] of Object.entries(updates)) {
      if (value === null || value === '') next.delete(name);
      else next.set(name, value);
    }
    setSp(next, { replace: true });
  };
  const setTab = (value: 'movement' | 'closing'): void =>
    patch({ tab: value === 'movement' ? null : value });
  const metalType = sp.get('metal') ?? 'gold';
  const setMetalType = (value: string): void => patch({ metal: value === 'gold' ? null : value });

  return (
    <PortalSection
      title={t('gold.portal.tabs.reports')}
      description={me.data?.companyType === 'fund' ? undefined : t('gold.portal.reports.fundsOnly')}
    >
      <div className="flex flex-wrap gap-1">
        {(['movement', 'closing'] as const).map((key) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            className={`rounded-lg px-3 py-1.5 text-sm ${
              tab === key
                ? 'bg-brand-600 text-white'
                : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
            }`}
          >
            {t(`gold.portal.reports.${key}`)}
          </button>
        ))}
      </div>

      {/* The report sits in its own card under the two report buttons, as the old one did. */}
      <Card className="p-4">
        {tab === 'movement' ? (
          <MovementReport metalType={metalType} onMetalType={setMetalType} />
        ) : (
          <ClosingReport metalType={metalType} onMetalType={setMetalType} />
        )}
      </Card>
    </PortalSection>
  );
};
