// Thin HTTP mapping only (ADR-003): the two cards of the stock, a page at a time and as files, and the
// integrity report. A card and its file are one read, each asked by the key of its own route.
import { type Request, type Response } from 'express';
import {
  type AdministrationItemCardQuery,
  type AdministrationStockIntegrityQuery,
  type AdministrationWarehouseCardQuery,
  type ExportAdministrationItemCardQuery,
  type ExportAdministrationWarehouseCardQuery,
  type PageMeta,
} from '@ecms/contracts';
import { ok, validated } from '../../../platform/web';
import { authContext } from '../../../platform/auth';
import {
  toAdministrationItemCardDto,
  toAdministrationWarehouseCardDto,
} from '../administration.mappers';
import { administrationStockService as stock } from '../warehouses/stock/index';
import { sendItemCardExport, sendWarehouseCardExport } from './card-export';
import { suppliersOnCard } from './item-card';
import { stockIntegrityFor } from './stock-integrity';

const VIEW = 'administrationStock.view';
const EXPORT = 'administrationStock.export';

const metaOf = (page: number, pageSize: number, totalItems: number): PageMeta => ({
  page,
  pageSize,
  totalItems,
  totalPages: Math.max(1, Math.ceil(totalItems / pageSize)),
});

export const getAdministrationItemCard = async (req: Request, res: Response): Promise<void> => {
  const {
    query: { page, pageSize, ...filters },
  } = validated<unknown, AdministrationItemCardQuery>(req);
  const card = await stock.itemCard(filters, { page, pageSize }, authContext(req), VIEW);
  ok(
    res,
    toAdministrationItemCardDto(card, await suppliersOnCard(card.rows), filters),
    metaOf(page, pageSize, card.totalItems),
  );
};

/** The item's card as a file, within the caller's `.export` reach. */
export const exportAdministrationItemCard = async (req: Request, res: Response): Promise<void> => {
  const { query } = validated<never, ExportAdministrationItemCardQuery>(req);
  const ctx = authContext(req);
  const card = await stock.itemCard(query, null, ctx, EXPORT);
  await sendItemCardExport(
    res,
    { card, suppliers: await suppliersOnCard(card.rows) },
    query,
    ctx.locale,
  );
};

export const getAdministrationWarehouseCard = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const {
    query: { page, pageSize, ...filters },
  } = validated<unknown, AdministrationWarehouseCardQuery>(req);
  const card = await stock.warehouseCard(filters, { page, pageSize }, authContext(req), VIEW);
  ok(res, toAdministrationWarehouseCardDto(card, filters), metaOf(page, pageSize, card.totalItems));
};

/** The store's card as a file, within the caller's `.export` reach. */
export const exportAdministrationWarehouseCard = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { query } = validated<never, ExportAdministrationWarehouseCardQuery>(req);
  const ctx = authContext(req);
  await sendWarehouseCardExport(
    res,
    await stock.warehouseCard(query, null, ctx, EXPORT),
    query,
    ctx.locale,
  );
};

export const getAdministrationStockIntegrity = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { query } = validated<never, AdministrationStockIntegrityQuery>(req);
  ok(res, await stockIntegrityFor(query, authContext(req)));
};
