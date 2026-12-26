// What a stock adjustment tells the rest of the system (P5 plan §10.3): one emitting helper per event,
// each an in-process emit after the act's commit, its payload written as an object literal, one key per
// line — the form the platform's publisher scan reads its keys in (design §8.1). Ids, the number and a
// count: no name and no word. Nothing that happens to a draft is an event, one returned and then
// cancelled among them, nor is a return, or a decision that does not settle the chain.
import { AdministrationEvents } from '@ecms/contracts';
import { emit } from '../../../../platform/kernel/event-bus';
import type { AdministrationStockAdjustmentDoc } from './stock-adjustment.model';

/** An adjustment sent to its chain (§7.3 row 2), and again after each return. */
export const announceStockAdjustmentSubmitted = async (
  doc: AdministrationStockAdjustmentDoc,
): Promise<void> => {
  await emit(AdministrationEvents.StockAdjustmentSubmitted, {
    stockAdjustmentId: String(doc._id),
    number: doc.number,
    branchId: String(doc.branchId),
    lineCount: doc.lines.length,
    warehouseId: String(doc.warehouseId),
  });
};

/** Its last approval moved the stock (row 3). */
export const announceStockAdjustmentPosted = async (
  doc: AdministrationStockAdjustmentDoc,
): Promise<void> => {
  await emit(AdministrationEvents.StockAdjustmentPosted, {
    stockAdjustmentId: String(doc._id),
    number: doc.number,
    branchId: String(doc.branchId),
    lineCount: doc.lines.length,
    warehouseId: String(doc.warehouseId),
  });
};

/** Its chain rejected it (row 4). */
export const announceStockAdjustmentRejected = async (
  doc: AdministrationStockAdjustmentDoc,
): Promise<void> => {
  await emit(AdministrationEvents.StockAdjustmentRejected, {
    stockAdjustmentId: String(doc._id),
    number: doc.number,
    branchId: String(doc.branchId),
    lineCount: doc.lines.length,
    warehouseId: String(doc.warehouseId),
  });
};

/** It was cancelled while it awaited its decision (row 7). */
export const announceStockAdjustmentCancelled = async (
  doc: AdministrationStockAdjustmentDoc,
): Promise<void> => {
  await emit(AdministrationEvents.StockAdjustmentCancelled, {
    stockAdjustmentId: String(doc._id),
    number: doc.number,
    branchId: String(doc.branchId),
    lineCount: doc.lines.length,
    warehouseId: String(doc.warehouseId),
  });
};
