// «الأرقام» — every file the BROWSER makes is Latin for everyone (the owner's answer C of
// 8 December 2026): an xlsx, a csv, a printed paper carry Latin digits whoever downloads or
// prints them, whatever digits they chose for their screens. Server-made papers are not here
// (decision 4): they never meet the reader's choice.
//
// A writer builds its file through the shared helpers — the same columns, dates and counts its
// screen shows in the reader's digits — so it builds it inside `withLatinFigures`, which every
// helper honours (`format.ts`). This pins, by name, every writer the survey found (plan2 §4): each
// one's source wraps its build, and none pins an Arabic tag or an Arabic-Indic digit map of its
// own. The writers that write raw strings only (the HR ID card and its receipt) are pinned to
// carry no Arabic-Indic digit and to take no reader helper at all.
//
// A source that MENTIONS the wrap can still format a figure before it — a date hoisted above the
// call, a subtitle built in render. So each writer is also classed, below, as RUNTIME — its own
// spec builds the file under the Arabic-Indic reader and refuses any Arabic-Indic figure in it — or
// STATIC_ONLY, with the reason no spec builds it yet; a writer cannot drop out of both unseen.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  formatDate,
  formatNumber,
  formatPercent,
  toReaderNumeral,
  withLatinFigures,
} from './format';
import { withReaderDigits } from './reader-digits-fixture';
import { translate } from '../../platform/localization/i18n';

/** `apps/web/src`. */
const WEB = join(dirname(fileURLToPath(import.meta.url)), '../..');
const source = (file: string): string => readFileSync(join(WEB, file), 'utf8');

/**
 * The writers that build with the shared helpers, and where each builds inside the wrap: the lib
 * function that makes the file, or the screen that gathers the rows and builds it.
 */
const WRAPPED: readonly { file: string; what: string }[] = [
  // IT — the registers (Excel + PDF), built by the six list screens after their fetch.
  { file: 'modules/it/pages/AssetsListPage.tsx', what: 'asset register xlsx + print' },
  { file: 'modules/it/pages/ConsumablesPage.tsx', what: 'consumable register xlsx + print' },
  {
    file: 'modules/it/pages/ConsumableMovementsPage.tsx',
    what: 'consumable movement register xlsx + print',
  },
  { file: 'modules/it/pages/CustodyPage.tsx', what: 'custody register xlsx + print' },
  { file: 'modules/it/pages/MobileLinesPage.tsx', what: 'mobile line register xlsx + print' },
  { file: 'modules/it/pages/VehicleChecksPage.tsx', what: 'vehicle check export xlsx + print' },
  // IT — the papers (formerly Arabic-Indic through a pinned `ar-EG`).
  { file: 'modules/it/lib/custody-receipt-print.ts', what: 'custody receipt paper' },
  { file: 'modules/it/lib/consumable-memo-print.ts', what: 'consumable memo paper' },
  { file: 'modules/it/lib/mobile-line-receipt-print.ts', what: 'mobile line receipt paper' },
  // IT — the fingerprint leavers check's workbook.
  { file: 'modules/it/lib/fp-leavers-xlsx.ts', what: 'fingerprint leavers check xlsx' },
  // ATM.
  { file: 'modules/atm/lib/statement-files.ts', what: 'operation statement xlsx + print' },
  { file: 'modules/atm/lib/atm-crew-export.ts', what: 'ATM crew board xlsx' },
  { file: 'modules/atm/lib/papers/import-report-xlsx.ts', what: 'layout import report xlsx' },
  { file: 'modules/atm/lib/papers/rep-tape-xlsx.ts', what: 'rep tape xlsx' },
  {
    file: 'modules/atm/lib/papers/settlement-print.ts',
    what: 'settlement papers (note, receipt, handover)',
  },
  // Administrative Affairs — the request each invited supplier is handed, the sheet its award is
  // signed on, the order the supplier signs, and the warehouses' three papers; and the stock's cards, on
  // the report form that Fleet and IT print on, which writes no figure of its own but the row's number.
  { file: 'modules/administration/lib/rfq-print.ts', what: 'RFQ papers (request, award sheet)' },
  { file: 'modules/administration/lib/purchase-order-print.ts', what: 'purchase order paper' },
  { file: 'modules/administration/lib/goods-receipt-print.ts', what: 'goods receipt paper' },
  { file: 'modules/administration/lib/supplier-return-print.ts', what: 'supplier return paper' },
  { file: 'modules/administration/lib/stock-adjustment-print.ts', what: 'stock adjustment paper' },
  { file: 'modules/administration/lib/stock-card-print.ts', what: 'item card, warehouse card' },
  // Gold — the papers and the screens that fill them.
  { file: 'modules/gold/lib/gold-print.ts', what: 'gold papers (stamp)' },
  { file: 'modules/gold/lib/key-slip.ts', what: 'key handover slip' },
  { file: 'modules/gold/components/ReceivingEditorDialog.tsx', what: 'receiving receipt' },
  { file: 'modules/gold/components/TransferEditorDialog.tsx', what: 'transfer receipt' },
  { file: 'modules/gold/components/DeliveryEditorDialog.tsx', what: 'delivery receipt' },
  { file: 'modules/gold/pages/GoldVaultsBoardPage.tsx', what: 'drawer audit minutes' },
  { file: 'modules/gold/pages/GoldReportsPage.tsx', what: 'gold reports and fund closing' },
  { file: 'modules/gold/portal/pages/PortalReportsPage.tsx', what: 'portal reports' },
  // Operations.
  { file: 'modules/operations/lib/crew-plan-export.ts', what: 'crew plan + standing crew xlsx' },
  { file: 'modules/operations/lib/report-export.ts', what: 'report sheets + pages' },
  { file: 'modules/operations/components/ReportBoard.tsx', what: 'report board xlsx + print' },
  { file: 'modules/operations/lib/vault-receipt-print.ts', what: 'vault receipt paper' },
  { file: 'modules/operations/lib/van-load-sheet.ts', what: 'van load sheet paper' },
  { file: 'modules/operations/pages/VaultHandoverPage.tsx', what: 'van load sheet print' },
  // Organization.
  { file: 'modules/organization/org-chart/lib/chart-print.ts', what: 'org chart print' },
];

/** The writers that write stored strings only — no helper, so nothing to wrap — and must stay so. */
const RAW: readonly { file: string; what: string }[] = [
  { file: 'modules/hr/employee-management/employees/id-card/card-render.ts', what: 'HR ID card' },
  {
    file: 'modules/hr/employee-management/employees/id-card/card-receipt.ts',
    what: 'ID card handover receipt',
  },
];

/**
 * The writers whose own spec BUILDS the file under the Arabic-Indic reader and refuses any
 * Arabic-Indic figure in it — the writer, and the spec that does it.
 */
const RUNTIME: readonly { file: string; spec: string }[] = [
  {
    file: 'modules/administration/lib/rfq-print.ts',
    spec: 'modules/administration/lib/rfq-print.spec.ts',
  },
  {
    file: 'modules/administration/lib/purchase-order-print.ts',
    spec: 'modules/administration/lib/purchase-order-print.spec.ts',
  },
  {
    file: 'modules/administration/lib/goods-receipt-print.ts',
    spec: 'modules/administration/lib/goods-receipt-print.spec.ts',
  },
  {
    file: 'modules/administration/lib/supplier-return-print.ts',
    spec: 'modules/administration/lib/supplier-return-print.spec.ts',
  },
  {
    file: 'modules/administration/lib/stock-adjustment-print.ts',
    spec: 'modules/administration/lib/stock-adjustment-print.spec.ts',
  },
  {
    file: 'modules/administration/lib/stock-card-print.ts',
    spec: 'modules/administration/lib/stock-card-print.spec.ts',
  },
  {
    file: 'modules/it/lib/custody-receipt-print.ts',
    spec: 'modules/it/lib/custody-receipt-print.spec.ts',
  },
  {
    file: 'modules/it/lib/consumable-memo-print.ts',
    spec: 'modules/it/lib/consumable-memo-print.spec.ts',
  },
  {
    file: 'modules/it/lib/mobile-line-receipt-print.ts',
    spec: 'modules/it/lib/mobile-line-receipt-print.spec.ts',
  },
  {
    file: 'modules/it/lib/consumable-register-export.ts',
    spec: 'modules/it/lib/consumable-register-export.spec.ts',
  },
  {
    file: 'modules/it/lib/consumable-movement-register-export.ts',
    spec: 'modules/it/lib/consumable-movement-register-export.spec.ts',
  },
  {
    file: 'modules/it/lib/custody-register-export.ts',
    spec: 'modules/it/lib/custody-register-export.spec.ts',
  },
  {
    file: 'modules/it/lib/vehicle-check-export.ts',
    spec: 'modules/it/lib/vehicle-check-export.spec.ts',
  },
  { file: 'modules/it/lib/fp-leavers-xlsx.ts', spec: 'modules/it/lib/fp-leavers-xlsx.spec.ts' },
  { file: 'modules/atm/lib/statement-files.ts', spec: 'modules/atm/lib/statement-files.spec.ts' },
  {
    file: 'modules/atm/lib/papers/settlement-print.ts',
    spec: 'modules/atm/lib/papers/settlement-print.spec.ts',
  },
  { file: 'modules/gold/lib/gold-print.ts', spec: 'modules/gold/lib/gold-print.spec.ts' },
  { file: 'modules/gold/lib/key-slip.ts', spec: 'modules/gold/lib/key-slip.spec.ts' },
  {
    file: 'modules/operations/lib/vault-receipt-print.ts',
    spec: 'modules/operations/lib/vault-receipt-print.spec.ts',
  },
  {
    file: 'modules/operations/lib/van-load-sheet.ts',
    spec: 'modules/operations/lib/van-load-sheet.spec.ts',
  },
  {
    file: 'modules/organization/org-chart/lib/chart-print.ts',
    spec: 'modules/organization/org-chart/lib/chart-print.spec.ts',
  },
  {
    file: 'modules/hr/employee-management/employees/id-card/card-receipt.ts',
    spec: 'modules/hr/employee-management/employees/id-card/card-receipt.spec.ts',
  },
];

/**
 * The writers no spec builds under the Arabic-Indic reader yet — the wrap is checked in their
 * source only. Each is a screen that gathers its rows and builds inside the wrap at the call
 * site, or a lib whose figures are numbers and stored text; named so the gap stays in sight.
 */
const STATIC_ONLY: ReadonlySet<string> = new Set([
  // The IT list screens: their lib builders wrap themselves; the screen's own subtitle and
  // «بتاريخ …» are built inside the screen's wrap after the fetch.
  'modules/it/pages/AssetsListPage.tsx',
  'modules/it/pages/ConsumablesPage.tsx',
  'modules/it/pages/ConsumableMovementsPage.tsx',
  'modules/it/pages/CustodyPage.tsx',
  'modules/it/pages/MobileLinesPage.tsx',
  'modules/it/pages/VehicleChecksPage.tsx',
  // ATM workbooks of stored text and numbers.
  'modules/atm/lib/atm-crew-export.ts',
  'modules/atm/lib/papers/import-report-xlsx.ts',
  'modules/atm/lib/papers/rep-tape-xlsx.ts',
  // Gold: the screens that fill `gold-print` (whose own output is checked at run time).
  'modules/gold/components/ReceivingEditorDialog.tsx',
  'modules/gold/components/TransferEditorDialog.tsx',
  'modules/gold/components/DeliveryEditorDialog.tsx',
  'modules/gold/pages/GoldVaultsBoardPage.tsx',
  'modules/gold/pages/GoldReportsPage.tsx',
  'modules/gold/portal/pages/PortalReportsPage.tsx',
  // Operations' report files and crew sheets, and the screens that build them.
  'modules/operations/lib/crew-plan-export.ts',
  'modules/operations/lib/report-export.ts',
  'modules/operations/components/ReportBoard.tsx',
  'modules/operations/pages/VaultHandoverPage.tsx',
  // The HR ID card: a canvas of stored strings (RAW below).
  'modules/hr/employee-management/employees/id-card/card-render.ts',
]);

/** A quoted Arabic tag, or a digit map / code-point builder that writes Arabic-Indic digits. */
const ARABIC_TAG = /(['"`])ar-[A-Za-z0-9-]+\1/u;
const ARABIC_DIGIT_MAP = /[٠-٩]|\\u066[0-9]|0x0*66[0-9]\b|\b16(?:3[2-9]|4[01])\b/u;
/** Comments blanked, as the guards read code. */
const code = (file: string): string =>
  source(file)
    .replace(/(^|[\s{(,;])\/\*[\s\S]*?\*\//gu, '$1')
    .replace(/(^|[^:'"`\\])\/\/[^\n]*/gu, '$1');

describe('«الأرقام» — the files the browser makes are Latin for everyone', () => {
  it('lists every writer once', () => {
    const files = [...WRAPPED, ...RAW].map((entry) => entry.file);
    expect(new Set(files).size).toBe(files.length);
    expect(files.length).toBeGreaterThanOrEqual(30);
  });

  it.each(WRAPPED)('$what ($file) builds inside `withLatinFigures`', ({ file }) => {
    const text = code(file);
    expect(text).toContain('withLatinFigures(');
    expect(text).toMatch(
      /import \{[^}]*\bwithLatinFigures\b[^}]*\} from '[./]*shared\/lib\/format'/u,
    );
    expect(text).not.toMatch(ARABIC_TAG);
    expect(text).not.toMatch(ARABIC_DIGIT_MAP);
  });

  it.each(RAW)(
    '$what ($file) writes its stored strings in Latin, with no digit map',
    ({ file }) => {
      const text = code(file);
      expect(text).not.toMatch(ARABIC_TAG);
      expect(text).not.toMatch(ARABIC_DIGIT_MAP);
      expect(text).not.toContain('toArabicDigits');
      expect(text).not.toMatch(/from '[./]*shared\/lib\/format'/u);
    },
  );

  it('classes every writer once: built under the Arabic-Indic reader by its spec, or named here', () => {
    const writers = [...WRAPPED, ...RAW].map((entry) => entry.file);
    const runtime = RUNTIME.map((entry) => entry.file);
    expect(runtime.filter((file) => STATIC_ONLY.has(file))).toEqual([]);
    // Every writer is one or the other — a lib a screen builds through counts for the lib.
    const classed = new Set([...runtime, ...STATIC_ONLY]);
    expect(writers.filter((file) => !classed.has(file))).toEqual([]);
    // …and a static-only name is a writer this list names.
    expect([...STATIC_ONLY].filter((file) => !writers.includes(file))).toEqual([]);
  });

  it.each(RUNTIME)(
    '$file — its spec builds the file under the Arabic-Indic reader',
    ({ file, spec }) => {
      const text = source(spec);
      // It imports the writer…
      const name = (file.split('/').pop() ?? '').replace(/\.tsx?$/u, '');
      expect(text).toMatch(new RegExp(`from '\\./${name}'`, 'u'));
      // …builds under the Arabic-Indic reader…
      expect(text).toMatch(
        /withReaderDigits(?:Async)?\('arab'|builtForBothReaders\(|setReaderDigits\('arab'\)/u,
      );
      // …and refuses an Arabic-Indic figure in what it built.
      expect(text).toMatch(/ARABIC_INDIC_FIGURE|\[٠-٩٫٬٪\]|\[٠-٩\]/u);
    },
  );

  it('the wrap makes every helper a writer uses write Latin under the Arabic-Indic reader', () => {
    const build = (): string[] => [
      formatNumber(1234.5, 'ar'),
      formatPercent(57, 'ar'),
      formatDate('2026-11-07T10:00:00.000Z', 'ar'),
      toReaderNumeral(42, 'ar'),
      translate('ar', 'it.vehicleChecks.period.7', { n: 7 }),
    ];
    const latin = build();
    const file = withReaderDigits('arab', () => withLatinFigures(build));
    expect(file).toEqual(latin);
    expect(file.join(' ')).not.toMatch(/[٠-٩٫٬٪]/u);
    // …and the same helpers on the screen beside it follow the reader.
    expect(withReaderDigits('arab', build).join(' ')).toMatch(/[٠-٩]/u);
  });
});
