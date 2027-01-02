// How the integrity report says a difference (P5 plan §7.15): every figure and every document by words that
// both languages have, each document's record at the address and under the very keys that its route asks for,
// each check's own columns, and when the whole report may be called clean.
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  ADMINISTRATION_STOCK_DOCUMENT_KINDS,
  ADMINISTRATION_STOCK_INTEGRITY_CHECKS,
  ADMINISTRATION_STOCK_INTEGRITY_FIGURES,
} from '@ecms/contracts';
import { translate } from '../../../platform/localization/i18n';
import { stockIntegrity } from '../stock-fixtures';
import {
  STOCK_DIFFERENCE_COLUMNS,
  STOCK_DIFFERENCE_DOCUMENTS,
  STOCK_FIGURE_KEYS,
  stockDifferencePath,
  stockIntegrityClean,
} from './stock-integrity-view';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROUTES = readFileSync(resolve(HERE, '../routes.tsx'), 'utf8');

/** The keys, any one of which opens the route at `path`. */
const opensFor = (path: string): string[] => {
  const at = ROUTES.indexOf(`path="${path}"`);
  expect(at, path).toBeGreaterThan(-1);
  return [
    ...ROUTES.slice(at, ROUTES.indexOf('</RequirePermission>', at)).matchAll(
      /'(administration\w+\.\w+)'|permission="(administration\w+\.\w+)"/gu,
    ),
  ].map((m) => (m[1] ?? m[2]) as string);
};

describe('the words of a difference', () => {
  it('name what differs, each figure by a name of its own', () => {
    expect(Object.keys(STOCK_FIGURE_KEYS)).toEqual([...ADMINISTRATION_STOCK_INTEGRITY_FIGURES]);
    const said = (locale: 'ar' | 'en'): string[] =>
      Object.values(STOCK_FIGURE_KEYS).map((key) => translate(locale, key));
    expect(said('ar')).toEqual([
      'الرصيد',
      'عدد الحركات',
      'الكمية المحرَّكة',
      'المستلم على أمر الشراء',
      'المدرج في أوامر شراء',
      'المصروف',
      // Of a receipt and of an issue, which the row names beside it.
      'المرتجع',
      'الحالة',
    ]);
    expect(said('en')).toEqual([
      'On hand',
      'Number of movements',
      'Quantity moved',
      'Received on the order',
      'On purchase orders',
      'Issued',
      'Returned',
      'Status',
    ]);
  });

  it('name the document as its own paper is titled', () => {
    expect(
      Object.values(STOCK_DIFFERENCE_DOCUMENTS).map(({ word }) => [
        translate('ar', word),
        translate('en', word),
      ]),
    ).toEqual([
      ['إذن استلام', 'Goods receipt'],
      ['مرتجع مشتريات', 'Supplier return'],
      ['رصيد افتتاحي', 'Opening balance'],
      ['تسوية مخزنية', 'Stock adjustment'],
      ['صرف', 'Issue'],
      ['مرتجع صرف', 'Stock return'],
      ['أمر شراء', 'Purchase order'],
      ['طلب شراء', 'Purchase request'],
      ['طلب صرف', 'Material request'],
    ]);
  });
});

describe('the record of a difference’s document', () => {
  const KINDS = [
    ...ADMINISTRATION_STOCK_DOCUMENT_KINDS,
    'purchaseOrder',
    'purchaseRequest',
    'materialRequest',
  ] as const;

  // Their records join with their screens: an issue's in P6.W3a, a stock return's in P6.W4a.
  const TEXT = {
    stockIssue: ['administrationStockIssue.view'],
    stockReturn: ['administrationStockReturn.view'],
  };
  const SHOWN = KINDS.filter((kind) => !(kind in TEXT));

  it('stands at an address the module serves, and opens by any one of that route’s keys', () => {
    for (const kind of SHOWN) {
      const { path, openedBy } = STOCK_DIFFERENCE_DOCUMENTS[kind];
      const route = `${(path ?? '').replace('/administration/', '')}/:id`;
      expect([...openedBy].sort(), kind).toEqual(opensFor(route).sort());
      const record = `${path ?? ''}/d-1`;
      for (const key of openedBy) {
        const holds = (keys: string[]): boolean => keys.includes(key);
        expect(stockDifferencePath({ kind, id: 'd-1' }, holds), key).toBe(record);
      }
      expect(
        stockDifferencePath({ kind, id: 'd-1' }, () => false),
        kind,
      ).toBeNull();
    }
  });

  it('is text for a kind that has no screens yet, whatever the reader holds', () => {
    for (const kind of ['stockIssue', 'stockReturn'] as const) {
      expect(STOCK_DIFFERENCE_DOCUMENTS[kind].openedBy, kind).toEqual(TEXT[kind]);
      expect(
        stockDifferencePath({ kind, id: 'd-1' }, () => true),
        kind,
      ).toBeNull();
    }
  });

  it('has the approver’s key too, of what a decision is taken on', () => {
    const decided = KINDS.filter((kind) =>
      STOCK_DIFFERENCE_DOCUMENTS[kind].openedBy.some((key) => key.endsWith('.approve')),
    );
    expect(decided).toEqual([
      'stockAdjustment',
      'purchaseOrder',
      'purchaseRequest',
      'materialRequest',
    ]);
  });
});

describe('the columns of a check', () => {
  it('are what the check is of: a balance has no document, a counter no store, a request neither', () => {
    expect(Object.keys(STOCK_DIFFERENCE_COLUMNS)).toEqual([
      ...ADMINISTRATION_STOCK_INTEGRITY_CHECKS,
    ]);
    expect(STOCK_DIFFERENCE_COLUMNS).toEqual({
      balances: ['item', 'warehouse'],
      documents: ['document', 'item', 'warehouse'],
      counters: ['document', 'item'],
      requests: ['document'],
    });
  });
});

describe('a clean report', () => {
  const report = (...checks: [ran: boolean, found: number][]) =>
    stockIntegrity({
      checks: stockIntegrity().checks.map((check, i) => ({
        ...check,
        ran: checks[i]?.[0] ?? true,
        found: checks[i]?.[1] ?? 0,
      })),
    });

  it('is one whose every check that ran found nothing, and never one where none ran', () => {
    expect(stockIntegrityClean(report())).toBe(true);
    // One store's: two checks did not run, and say so for themselves.
    expect(stockIntegrityClean(report([true, 0], [true, 0], [false, 0], [false, 0]))).toBe(true);
    for (const at of [0, 1, 2, 3]) {
      const checks = [0, 1, 2, 3].map((i): [boolean, number] => [true, i === at ? 1 : 0]);
      expect(stockIntegrityClean(report(...checks)), String(at)).toBe(false);
    }
    expect(stockIntegrityClean(report([false, 0], [false, 0], [false, 0], [false, 0]))).toBe(false);
  });
});
