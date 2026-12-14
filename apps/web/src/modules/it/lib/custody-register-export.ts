// The custody register as a file — «عايز يبقي فى زرارين بجانب تسليم عهدة بيـ Extract أكسيل و PDF
// للجدول المعمول (وأعتمد الفلتر طبعاً)». What every IT register's file shares — the walk over every
// page the filters match, the report form, the tab opened before the rows are gathered — is
// `register-export.ts`; this is what the custody table says.
//
// The columns are the table's, in its order, with the two codes the table stacks under a name given
// columns of their own: in a sheet a code is something to filter and sort by, not a caption. One
// column the table does not show — «تزود سيريال الأصول لما أعمل Extract»: the asset's serial, right
// after its code, written as TEXT, so a serial of digits keeps its leading zeros and is never summed.
// A department's interval (2026-11-19) writes «إدارة …» as its holder, and its place and who signed
// for it in «الموقع» and «المسؤول» — blank for an employee's.
import {
  IT_ASSIGNMENT_RECEIPT_STATES,
  type ItAssetAssignmentDto,
  type ItAssignmentReceiptState,
  type Locale,
} from '@ecms/contracts';
import { formatDate, withLatinFigures } from '../../../shared/lib/format';
import { type FleetReport } from '../../fleet/lib/fleet-report-print';
import {
  holderCode,
  holderMain,
  holderOfAssignment,
  locationText,
  responsibleText,
} from './custody-holder';
import {
  filterLine,
  itRegisterReport,
  namedFilter,
  namedFilters,
  namesPhrase,
  type Translate,
} from './register-export';

export interface CustodyRegisterContext {
  t: Translate;
  locale: Locale;
  /** Branch id → its name, as the table resolves it. */
  branchName: ReadonlyMap<string, string>;
}

/** The status filter's three values — the screen's `open` param. */
export type CustodyOpenFilter = 'true' | 'false' | 'all';

/** The heading row, in the table's order — each code right after the name it belongs to. */
export const custodyRegisterHeader = (t: Translate): string[] => [
  t('it.custody.asset'),
  t('it.custody.export.assetCode'),
  t('it.assets.columns.serial'),
  t('it.custody.assignedAt'),
  t('it.custody.holder'),
  t('it.custody.export.holderCode'),
  t('it.custody.department.location'),
  t('it.custody.department.responsible'),
  t('it.assets.columns.branch'),
  t('it.custody.expectedReturnAt'),
  t('it.assets.columns.status'),
  t('it.custody.returnedAt'),
  t('it.custody.receipt.column'),
];

/**
 * One interval as a line of the file. `empty` is what a blank cell holds: nothing in the sheet,
 * where an empty cell is a filterable blank, and «—» on paper, where an empty box reads as
 * something left out.
 */
export const custodyRegisterLine = (
  row: ItAssetAssignmentDto,
  { t, locale, branchName }: CustodyRegisterContext,
  empty: string,
): string[] =>
  // A file is Latin for everyone, whoever makes it (`withLatinFigures`).
  withLatinFigures(() => {
    const day = (iso: string | null): string => (iso === null ? empty : formatDate(iso, locale));
    const holder = holderOfAssignment(row);
    const department = holder.kind === 'department';
    return [
      // The table's own fallbacks: an asset outside the reader's scope says so, and a holder HR
      // cannot name is shown by the id the row carries rather than by a guess.
      row.assetName ?? t('it.custody.assetUnknown'),
      row.assetCode ?? empty,
      // A blank for an asset registered without one — and for one outside the reader's scope, whose
      // serial is no more theirs to read than its name.
      row.assetSerialNumber ?? empty,
      day(row.assignedAt),
      holderMain(holder, locale, t),
      holderCode(holder) ?? empty,
      department ? locationText(holder, locale) : empty,
      department ? responsibleText(holder) : empty,
      branchName.get(row.branchId) ?? empty,
      day(row.expectedReturnAt),
      row.returnedAt === null ? t('it.custody.open') : t('it.custody.closed'),
      day(row.returnedAt),
      // The receipt column's words, as its badge: signed, or waiting for the signature. An interval
      // with no receipt — handed over before receipts existed — has nothing to say.
      row.receiptId === null
        ? empty
        : row.receiptSigned === true
          ? t('it.custody.receipt.signed')
          : t('it.custody.receipt.awaitingSignature'),
    ];
  });

/** The screen's `receipt` param as a receipt state — anything else is no receipt filter at all. */
export const receiptStateOf = (value: string): ItAssignmentReceiptState | null =>
  (IT_ASSIGNMENT_RECEIPT_STATES as readonly string[]).includes(value)
    ? (value as ItAssignmentReceiptState)
    : null;

/**
 * The screen's `holderExited` param — «حالة المستلِم»: `true` the intervals whose holder HR shows
 * as having left (the dashboard's «أصول مع موظفين تركوا العمل», opened as a list), `false` the
 * others. Anything else is no filter at all, rather than a refused request.
 */
export const holderExitedOf = (value: string | null): boolean | null =>
  value === 'true' ? true : value === 'false' ? false : null;

/** A date window as paper writes it — each bound a day in the reader's words, null when open. */
export interface CustodyDayWindow {
  from: string | null;
  to: string | null;
}

/** The filters in force, as the printed page names them — `null` where a filter is not set. */
export interface CustodyRegisterFilters {
  open: CustodyOpenFilter;
  branch: string | null;
  holder: string | null;
  /** «حالة المستلِم» — left (true) or still employed (false); null when not set. */
  holderExited: boolean | null;
  /** «جهة الاستلام» — an employee's intervals, or a department's; null when not set. */
  holderKind: 'employee' | 'department' | null;
  /** «الإدارة» / «الموقع» by name — `''` for one set but not among the options. */
  department: string | null;
  location: string | null;
  /** The department intervals one person signed for — their page's link — by name. */
  responsible: string | null;
  /** «بحث» — the asset's code, name or serial, as typed. */
  search: string | null;
  /** The categories chosen, by name — `''` for one set but not among the options. */
  categories: string[] | null;
  /** «الصنف» — the asset names picked, in the order they were picked. */
  assetNames: string[] | null;
  /** «تاريخ التسليم»; null when neither bound is set. */
  assigned: CustodyDayWindow | null;
  /** Only what is still out past «موعد الإعادة». */
  overdue: boolean;
  /** «تاريخ الاسترجاع»; null when neither bound is set. */
  returned: CustodyDayWindow | null;
  receipt: ItAssignmentReceiptState | null;
}

/**
 * A day the reader PICKED, written for paper. The screen holds it as `YYYY-MM-DD`; read as an
 * instant that is UTC midnight, which prints as the day before anywhere west of Greenwich. Read at
 * local midnight it is the day that was picked, wherever the page is printed.
 */
const pickedDay = (day: string, locale: Locale): string => formatDate(`${day}T00:00:00`, locale);

const dayWindow = (from: string, to: string, locale: Locale): CustodyDayWindow | null =>
  from === '' && to === ''
    ? null
    : {
        from: from === '' ? null : pickedDay(from, locale),
        to: to === '' ? null : pickedDay(to, locale),
      };

/**
 * The screen's filters, named for paper.
 *
 * A FILTER IN FORCE IS NEVER DROPPED. A register narrowed to one person or one branch that printed
 * without saying so would read as the company's — and an empty one as «nobody holds anything
 * anywhere». So when a filter is set and its name cannot be had, the line still says it is set:
 *   · the holder by the gathered rows' own name first (every one of them is that person's), then
 *     the chip's, then the id the table itself falls back to;
 *   · the branch and each category by name, or «فرع محدد» / «فئة محددة» when the id is not among
 *     the options (a closed branch, an archived category, options not loaded yet) — an id on paper
 *     says nothing to the reader.
 * Every category and every «الصنف» chosen is named — the request asked for all of them. The status
 * is read the way the request reads it: anything but «true» or «all» is the returned.
 */
export const custodyRegisterFilters = ({
  locale,
  openParam,
  branchId,
  branchName,
  employeeId,
  holderLabel,
  holderExited,
  holderKind = '',
  departmentId = '',
  departmentName,
  locationId = '',
  locationName,
  responsibleId = '',
  responsibleLabel = '',
  search,
  categoryIds,
  categoryName,
  assetNames,
  assignedFrom,
  assignedTo,
  overdue,
  returnedFrom,
  returnedTo,
  receipt,
  rows,
}: {
  locale: Locale;
  openParam: string;
  branchId: string;
  branchName: ReadonlyMap<string, string>;
  employeeId: string;
  holderLabel: string;
  holderExited: boolean | null;
  /** «جهة الاستلام» — the screen's `holderKind` param, '' when not set. */
  holderKind?: string;
  departmentId?: string;
  /** Department id → «تقنية المعلومات — أسيوط», as the filter's select names it. */
  departmentName?: ReadonlyMap<string, string>;
  locationId?: string;
  /** Place id → its name, as the filter's select names it. */
  locationName?: ReadonlyMap<string, string>;
  /** Who signed — the person page's link — and the name its chip shows. */
  responsibleId?: string;
  responsibleLabel?: string;
  search: string;
  categoryIds: readonly string[];
  categoryName: ReadonlyMap<string, string>;
  assetNames: readonly string[];
  assignedFrom: string;
  assignedTo: string;
  overdue: boolean;
  returnedFrom: string;
  returnedTo: string;
  receipt: string;
  rows: readonly ItAssetAssignmentDto[];
}): CustodyRegisterFilters => ({
  open: openParam === 'all' ? 'all' : openParam === 'true' ? 'true' : 'false',
  branch: branchId === '' ? null : (branchName.get(branchId) ?? ''),
  holder:
    employeeId === ''
      ? null
      : rows.find((row) => row.assignedToEmployeeId === employeeId)?.assignedToEmployeeName ||
        holderLabel ||
        employeeId,
  holderExited,
  holderKind: holderKind === 'employee' || holderKind === 'department' ? holderKind : null,
  department: departmentId === '' ? null : (departmentName?.get(departmentId) ?? ''),
  location: locationId === '' ? null : (locationName?.get(locationId) ?? ''),
  responsible:
    responsibleId === ''
      ? null
      : rows.find((row) => row.responsibleEmployeeId === responsibleId)?.responsibleEmployeeName ||
        responsibleLabel ||
        responsibleId,
  search: search.trim() === '' ? null : search.trim(),
  categories: categoryIds.length === 0 ? null : categoryIds.map((id) => categoryName.get(id) ?? ''),
  assetNames: assetNames.length === 0 ? null : [...assetNames],
  assigned: dayWindow(assignedFrom, assignedTo, locale),
  overdue,
  returned: dayWindow(returnedFrom, returnedTo, locale),
  receipt: receiptStateOf(receipt),
});

/** «من … إلى …», or the one bound that is set. */
const windowText = (t: Translate, window: CustodyDayWindow): string =>
  window.from !== null && window.to !== null
    ? t('it.export.dayRange', { from: window.from, to: window.to })
    : window.from !== null
      ? t('it.export.dayFrom', { from: window.from })
      : t('it.export.dayTo', { to: window.to ?? '' });

/** The receipt filter in the receipt column's own words. */
const receiptText = (t: Translate, state: ItAssignmentReceiptState): string =>
  state === 'signed'
    ? t('it.custody.receipt.signed')
    : state === 'unsigned'
      ? t('it.custody.receipt.awaitingSignature')
      : t('it.custody.receipt.none');

/**
 * What the printed page is a view OF, under its title: the status filter, the branch, then every
 * other filter that is set — the holder and «حالة المستلِم» beside it, the search, the categories
 * and the «الصنف» picked from them, the two date windows, «موعد الإعادة», the receipt — and the day
 * it was taken: a register on paper is only true as of a date. A branch set but unnamed (`''`) prints as «فرع محدد», a
 * category as «فئة محددة».
 */
export const custodyRegisterSubtitle = (
  t: Translate,
  filters: CustodyRegisterFilters & { asOf: string },
): string =>
  // A file is Latin for everyone, whoever makes it (`withLatinFigures`).
  withLatinFigures(() => {
    const assetNames = namesPhrase(filters.assetNames);
    return filterLine([
      filters.open === 'true'
        ? t('it.custody.filterOpen')
        : filters.open === 'false'
          ? t('it.custody.filterClosed')
          : t('it.custody.filterAll'),
      namedFilter(t, filters.branch, { all: 'it.assets.allBranches', one: 'it.export.oneBranch' }),
      filters.holder === null ? null : t('it.export.holderIs', { name: filters.holder }),
      filters.holderExited === null
        ? null
        : t('it.custody.export.holderStateIs', {
            state: filters.holderExited
              ? t('it.custody.filters.holderExited')
              : t('it.custody.filters.holderEmployed'),
          }),
      filters.holderKind === null
        ? null
        : t('it.custody.department.export.holderKindIs', {
            kind: t(`it.custody.department.kind.${filters.holderKind}`),
          }),
      filters.department === null
        ? null
        : t('it.custody.department.export.departmentIs', {
            name: filters.department || t('it.custody.department.export.oneDepartment'),
          }),
      filters.location === null
        ? null
        : t('it.custody.department.export.locationIs', {
            name: filters.location || t('it.custody.department.export.oneLocation'),
          }),
      filters.responsible === null
        ? null
        : t('it.custody.department.export.responsibleIs', { name: filters.responsible }),
      filters.search === null ? null : t('it.export.searchIs', { q: filters.search }),
      filters.categories === null
        ? null
        : namedFilters(t, filters.categories, {
            all: 'it.assets.allCategories',
            one: 'it.export.oneCategory',
          }),
      assetNames === null ? null : t('it.custody.export.assetIs', { name: assetNames }),
      filters.assigned === null
        ? null
        : t('it.custody.export.assignedIs', { range: windowText(t, filters.assigned) }),
      filters.overdue ? t('it.custody.filters.overdue') : null,
      filters.returned === null
        ? null
        : t('it.custody.export.returnedIs', { range: windowText(t, filters.returned) }),
      filters.receipt === null
        ? null
        : t('it.custody.export.receiptIs', { state: receiptText(t, filters.receipt) }),
      t('it.export.asOf', { date: filters.asOf }),
    ]);
  });

/** The printed register: the company's report form, landscape for thirteen columns, nobody signs it. */
export const custodyRegisterReport = (
  rows: readonly ItAssetAssignmentDto[],
  context: CustodyRegisterContext,
  subtitle: string,
): FleetReport =>
  // A file is Latin for everyone, whoever makes it (`withLatinFigures`).
  withLatinFigures(() =>
    itRegisterReport({
      t: context.t,
      title: context.t('it.nav.custody'),
      header: custodyRegisterHeader(context.t),
      rows: rows.map((row) => custodyRegisterLine(row, context, '—')),
      subtitle,
      orientation: 'landscape',
    }),
  );
