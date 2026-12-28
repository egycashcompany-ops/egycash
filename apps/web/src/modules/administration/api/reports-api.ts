// The calls of the stock's reports (ADR-013; P5 plan §4.1, §13.2), one typed function per endpoint
// `apps/api/src/modules/administration/reports/report.routes.ts` serves: an item's card and a store's, a page
// or a file of each, and the integrity report. Then each card read whole, as its paper prints it, and the
// names a paper needs: of the branch or of the category it was narrowed to. Every one only reads.
import {
  ErrorCodes,
  MAX_PAGE_SIZE,
  cairoYmd,
  type AdministrationItemCardDto,
  type AdministrationItemCategoryDto,
  type AdministrationStockIntegrityDto,
  type AdministrationWarehouseCardDto,
  type OrgUnitOptionDto,
  type PageMeta,
} from '@ecms/contracts';
import {
  ApiError,
  buildQuery,
  downloadExport,
  get,
  getWithMeta,
} from '../../../shared/lib/api-client';
import {
  MAX_WHOLE_PAGES,
  listCategories,
  readWhole,
  type AdministrationListParams,
} from './catalog-api';

/** A card with one page of its rows. */
export interface CardPage<Card> {
  card: Card;
  /** Of the rows alone: the two balances of an item's card are not counted. */
  meta: PageMeta;
}

interface OfRows {
  rows: readonly unknown[];
}

/** Read with its own `meta`: `getPage` knows an answer that is a list, and a card is not one. */
const readCard = async <Card extends OfRows>(path: string): Promise<CardPage<Card>> => {
  const { data, meta } = await getWithMeta<Card, PageMeta>(path);
  const { length } = data.rows;
  return {
    card: data,
    meta: meta ?? { page: 1, pageSize: length, totalItems: length, totalPages: 1 },
  };
};

export const getItemCard = (
  params: AdministrationListParams,
): Promise<CardPage<AdministrationItemCardDto>> =>
  readCard(`/administration/reports/item-card${buildQuery(params)}`);

export const getWarehouseCard = (
  params: AdministrationListParams,
): Promise<CardPage<AdministrationWarehouseCardDto>> =>
  readCard(`/administration/reports/warehouse-card${buildQuery(params)}`);

/** Every store's without one. */
export const getStockIntegrity = (
  warehouseId: string | null,
): Promise<AdministrationStockIntegrityDto> =>
  get<AdministrationStockIntegrityDto>(
    `/administration/reports/stock-integrity${buildQuery({ warehouseId })}`,
  );

/** A card's file, named by whose card it is and by the Cairo day: by the day alone before a card has come. */
const cardFile = (card: string, code?: string): string =>
  `${code === undefined ? card : `${card}-${code}`}-${cairoYmd(new Date())}.csv`;

/**
 * The whole card, written to a file by the server and named as it names it, by the item's code. The question
 * goes without the page's page, which this query refuses.
 */
export const exportItemCard = (
  question: AdministrationListParams,
  itemCode?: string,
): Promise<void> =>
  downloadExport(
    `/administration/reports/item-card/export${buildQuery(question)}`,
    cardFile('item-card', itemCode),
  );

export const exportWarehouseCard = (
  question: AdministrationListParams,
  warehouseCode?: string,
): Promise<void> =>
  downloadExport(
    `/administration/reports/warehouse-card/export${buildQuery(question)}`,
    cardFile('warehouse-card', warehouseCode),
  );

// ── A card read whole ───────────────────────────────────────────────────────

/** The card is not the one its first page was of: what was read is no whole card. */
export class CardChangedError extends Error {
  constructor() {
    super('the card changed between two of its pages');
    this.name = 'CardChangedError';
  }
}

/**
 * Every row of a card, for its paper. Not by `readWhole`, whose sort this query refuses; and one page after
 * another, for the server folds the item's whole history for each. The card itself is the last answer's, so
 * that its closing is no older than its rows. It is whole or it fails: a part is never handed over as the card.
 */
const readWholeCard = async <Card extends OfRows>(
  read: (params: AdministrationListParams) => Promise<CardPage<Card>>,
  question: AdministrationListParams,
): Promise<Card> => {
  const page = (number: number): Promise<CardPage<Card>> =>
    read({ ...question, page: number, pageSize: MAX_PAGE_SIZE });
  let last = await page(1);
  const { totalItems, totalPages } = last.meta;
  if (totalPages > MAX_WHOLE_PAGES) {
    // The server's own refusal of a read too long, whose words say to narrow the period.
    throw new ApiError(ErrorCodes.QUERY_TIMEOUT, 'the card has too many pages to print', 503);
  }
  const rows = [...last.card.rows];
  for (let number = 2; number <= totalPages; number += 1) {
    last = await page(number);
    if (last.meta.totalItems !== totalItems) throw new CardChangedError();
    rows.push(...last.card.rows);
  }
  return { ...last.card, rows };
};

export const readWholeItemCard = (
  question: AdministrationListParams,
): Promise<AdministrationItemCardDto> => readWholeCard(getItemCard, question);

export const readWholeWarehouseCard = (
  question: AdministrationListParams,
): Promise<AdministrationWarehouseCardDto> => readWholeCard(getWarehouseCard, question);

// ── What a paper was narrowed to, by its name ───────────────────────────────

/** Without its name a paper would not say what narrowed it, so there is none. */
const named = <Of extends { id: string }>(all: readonly Of[], id: string, what: string): Of => {
  const one = all.find((each) => each.id === id);
  if (one === undefined) {
    throw new ApiError(ErrorCodes.INTERNAL, `the ${what} is not among the options`, 500);
  }
  return one;
};

/**
 * Every branch by its name, the closed ones too: the platform's own options, which any signed-in reader may
 * read. For the paper of a card that the top bar's branch narrowed.
 */
export const listBranchNames = (): Promise<OrgUnitOptionDto[]> =>
  get<OrgUnitOptionDto[]>('/platform/branches/options?includeInactive=true');

export const readBranchName = async (id: string): Promise<OrgUnitOptionDto['name']> =>
  named(await listBranchNames(), id, 'branch').name;

/** The category a store's card was asked for, whose name no row says for sure: it may say a subcategory's. */
export const readCategory = async (id: string): Promise<AdministrationItemCategoryDto> =>
  named(await readWhole(listCategories), id, 'category');
