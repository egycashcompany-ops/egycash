// The stock's cards on paper (P5 plan §4.1, §7.13): every row of the days asked for, whatever page is open.
// An item's movements stand between the same two balances as its page draws, on a sheet turned wide where
// they are of every store; a store's items in the columns of theirs, on one turned wide too. On the company's
// report form, which is Fleet's and pure, as the IT registers print (§8.2 settles that import): a list that
// nobody signs, so it has no signature block.
//
// A PAPER IS READ WITHOUT ITS PAGE AND ITS READER, so it says what stood around the page: that the card is of
// every store or of those within the reach of the account that printed it, for «نطاقك» on a filed sheet is
// nobody's, the branch chosen in the top bar where it narrows what that account reads, and the category that a
// store's card was narrowed to.
//
// In Arabic whatever the language of the page, as the module's papers are, and in Latin figures.
import {
  type AdministrationItemCardDto,
  type AdministrationItemCardRowDto,
  type AdministrationWarehouseCardDto,
  type LocalizedString,
} from '@ecms/contracts';
import {
  formatBusinessDateTime,
  formatNumber,
  localized,
  withLatinFigures,
} from '../../../shared/lib/format';
import { openFleetReport, type FleetReport } from '../../fleet/lib/fleet-report-print';
import { word } from './administration-letterhead';
import { formatYmd } from './purchase-request-view';
import {
  itemCardLines,
  itemCardNotMovedKey,
  itemCardParty,
  type ItemCardLine,
} from './stock-card-view';

const S = 'administration.stock';
const K = 'administration.stock.itemCard';
const C = 'administration.stock.warehouseCard';
const M = 'administration.stock.movements';

const named = (name: LocalizedString, code: string): string => `${localized(name, 'ar')} (${code})`;

const quantity = (qty: number): string => formatNumber(qty, 'ar');

/** One fact of the line under the title, after what it is. */
const labelled = (key: string, name: string): string => `${word(key)}: ${name}`;

const ofBranch = (name: LocalizedString | null): string[] =>
  name === null ? [] : [labelled('administration.rfqs.paper.branch', localized(name, 'ar'))];

/** «من تاريخ … إلى تاريخ …», or from the first movement of all. */
const daysOf = ({ from, to }: Pick<AdministrationItemCardDto, 'from' | 'to'>): string =>
  [
    from === null
      ? word(`${K}.sinceFirst`)
      : `${word(`${M}.filters.from`)} ${formatYmd(from, 'ar')}`,
    ...(to === null ? [] : [`${word(`${M}.filters.to`)} ${formatYmd(to, 'ar')}`]),
  ].join(' ');

const partyOf = (movement: AdministrationItemCardRowDto): string => {
  const party = itemCardParty(movement);
  if (party === null) return '—';
  if ('supplier' in party) return localized(party.supplier, 'ar');
  if ('department' in party) return localized(party.department, 'ar');
  const { reasonKey, reason } = party;
  return [reasonKey === null ? null : word(reasonKey), reason]
    .filter((part) => part !== null)
    .join(' — ');
};

export const itemCardReport = (
  card: AdministrationItemCardDto,
  {
    wholeCompany,
    branchName,
    today,
  }: {
    /** The reader holds the stock for the whole company, so that every store is every store. */
    wholeCompany: boolean;
    /** The branch of the top bar that narrows a card of every store for this account, or null. */
    branchName: LocalizedString | null;
    today: string;
  },
): FleetReport =>
  withLatinFigures(() => {
    const { item, warehouse } = card;
    const unit = item.unitName === null ? '' : ` ${localized(item.unitName, 'ar')}`;

    /** The page's own columns: a store's only on the card of every store. */
    const ofStore = (cell: string): string[] => (warehouse === null ? [cell] : []);
    /** A line that is no movement: its words, and what it holds where it is a balance. */
    const said = (words: string, balance = ''): string[] => [
      ...['', '', words, ''],
      ...ofStore(''),
      ...['', '', balance],
    ];
    const moved = (movement: AdministrationItemCardRowDto): string[] => {
      const { warehouseName, warehouseCode, direction } = movement;
      const qty = quantity(movement.qty);
      return [
        formatBusinessDateTime(movement.at, 'ar'),
        movement.document.number,
        word(`${S}.kind.${movement.kind}`),
        partyOf(movement),
        ...ofStore(
          warehouseName === null || warehouseCode === null
            ? '—'
            : named(warehouseName, warehouseCode),
        ),
        ...(direction === 'in' ? [qty, '—'] : ['—', qty]),
        quantity(movement.balanceAfter),
      ];
    };
    const rowOf = (line: ItemCardLine): string[] => {
      switch (line.is) {
        case 'movement':
          return moved(line.movement);
        case 'opening':
        case 'closing':
          return said(word(`${K}.${line.is}`), `${quantity(line.qty)}${unit}`);
        case 'before':
        case 'after':
          return said(word(`${K}.${line.is}`, { count: quantity(line.count) }));
        case 'notMoved':
          return said(
            word(`${K}.${warehouse === null ? 'paperNotMoved' : itemCardNotMovedKey(card, today)}`),
          );
      }
    };

    return {
      title: word(`${K}.title`),
      department: word('administration.paper.department.stores'),
      subtitle: [
        ...(warehouse === null
          ? [word(wholeCompany ? `${S}.allWarehouses` : `${K}.paperReach`), ...ofBranch(branchName)]
          : [named(warehouse.name, warehouse.code)]),
        named(item.name, item.code),
        ...(item.unitName === null
          ? []
          : [labelled(`${S}.columns.unit`, localized(item.unitName, 'ar'))]),
        daysOf(card),
      ].join(' · '),
      header: [
        word(`${M}.columns.at`),
        word(`${M}.columns.document`),
        word(`${M}.columns.kind`),
        word(`${K}.party`),
        ...ofStore(word(`${S}.columns.warehouse`)),
        word(`${M}.columns.in`),
        word(`${M}.columns.out`),
        word(`${K}.balance`),
      ],
      rows: itemCardLines(card, { before: 0, after: 0 }).map(rowOf),
      totals: [],
      // With the store's column there are nine, where an upright sheet cuts each number over three lines.
      orientation: warehouse === null ? 'landscape' : 'portrait',
      serialHeader: word('administration.rfqs.paper.columns.n'),
      // Never drawn: the balances are rows.
      emptyLabel: '',
    };
  });

export const warehouseCardReport = (
  card: AdministrationWarehouseCardDto,
  {
    category,
  }: {
    /** The category asked for, as the page's own box names it, or null where every item is on the card. */
    category: string | null;
  },
): FleetReport =>
  withLatinFigures(() => {
    const { warehouse } = card;
    return {
      title: word(`${C}.title`),
      department: word('administration.paper.department.stores'),
      subtitle: [
        named(warehouse.name, warehouse.code),
        ...ofBranch(warehouse.branchName),
        ...(category === null ? [] : [labelled('administration.items.columns.category', category)]),
        daysOf(card),
      ].join(' · '),
      header: [
        word(`${S}.columns.itemCode`),
        word(`${S}.columns.item`),
        word(`${S}.columns.unit`),
        word(`${C}.opening`),
        word(`${M}.columns.in`),
        word(`${M}.columns.out`),
        word(`${C}.closing`),
      ],
      rows: card.rows.map((row) => [
        row.itemCode,
        localized(row.itemName, 'ar'),
        row.unitName === null ? '—' : localized(row.unitName, 'ar'),
        ...[row.openingQty, row.inQty, row.outQty, row.closingQty].map(quantity),
      ]),
      // Quantities of different units add up to nothing.
      totals: [],
      orientation: 'landscape',
      serialHeader: word('administration.rfqs.paper.columns.n'),
      emptyLabel: word(`${C}.${category === null ? 'empty' : 'emptyCategory'}`),
    };
  });

/**
 * Prints a card. Its tab opens before anything is read, inside the click, where a browser lets one open: null
 * where it was blocked, and nothing is then read. One that could not be read whole closes the tab.
 */
export const printStockCard = async (
  waiting: string,
  compose: () => Promise<FleetReport>,
): Promise<FleetReport | null> => {
  let tab: ReturnType<typeof openFleetReport>;
  try {
    tab = openFleetReport(waiting);
  } catch {
    return null;
  }
  try {
    const report = await compose();
    tab.fill(report);
    return report;
  } catch (error) {
    tab.close();
    throw error;
  }
};
