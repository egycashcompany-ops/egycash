// What goods receipts move of a purchase order (P5 plan §7.8, §7.9): the one file that writes a line's
// `receivedQty`, and the order's receipt status with it, up as a receipt is posted and down as goods go
// back. A receipt and a supplier return call it inside their own transaction, so a miss throws and
// undoes all of theirs. And the order itself, read for a receipt that is still a draft.
//
// NO SCOPE: a keeper need not reach the branch of the buyer who ordered. What binds is the order's
// status and its lines, which the write's own filter holds.
import { PO_RECEIVABLE } from '@ecms/contracts';
import { Types, type ClientSession } from 'mongoose';
import { InternalError } from '../../../../shared/errors';
import { statusesWhere } from '../../shared/lifecycle';
import { everyLineHasRoom, everyLineHolds, type LineMove } from '../../shared/line-moves';
import {
  giveBackPurchaseRequestLines,
  settlePurchaseRequests,
  type AdministrationPurchaseRequestDoc,
  type MovedPurchaseRequest,
} from '../purchase-requests/index';
import { openClaimsOf } from './purchase-order-citations';
import { heldSourcesOf, releasedSourcesOf, type HeldSource } from './purchase-order-progress';
import { endedShort, receiptStatusOf, receivingRefusal } from './purchase-order-rules';
import { type AdministrationPurchaseOrderDoc } from './purchase-order.model';
import { administrationPurchaseOrderRepository as repository } from './purchase-order.repository';

/** Who posts the document that moves the order, and the instant of its posting. */
export interface ReceivingBy {
  userId: string;
  at: Date;
}

/** What a receipt accepted of one line of the order: 0 when it refused all of it. */
export interface ReceivedLine {
  /** Its place among the receipt's lines, which a refusal names. */
  index: number;
  poLineId: string;
  acceptedQty: number;
}

/** What a posted receipt did to its order, and to the requests that the order bought for. */
export interface ReceivedOrder {
  order: AdministrationPurchaseOrderDoc;
  /** Whether nothing more is to come, which closed the order. */
  closed: boolean;
  /** The requests that were written: none, unless the order closed. */
  requests: MovedPurchaseRequest[];
  closedRequests: AdministrationPurchaseRequestDoc[];
}

/** What a line of the order gave back to a request: two of its lines may buy for one line of a request. */
export interface GivenBackSource extends HeldSource {
  poLineId: string;
}

/** What a posted return did to the order its goods came on. */
export interface GivenBackOrder {
  /** As it stood: a correction may cancel a line whole, which names no store of its goods after that. */
  before: AdministrationPurchaseOrderDoc;
  order: AdministrationPurchaseOrderDoc;
  /** Whether the order got the quantity back: one that has ended is not given back real goods. */
  gaveBack: boolean;
  reopened: boolean;
  /** What went back to the requests, of an order that ended short, and the requests written. */
  sources: GivenBackSource[];
  requests: MovedPurchaseRequest[];
}

const broken = (id: string, what: string): InternalError =>
  new InternalError(new Error(`purchase order ${id} ${what}`));

/**
 * The order as a receipt's draft meets it, whole, or null (P5 plan §4.2). Whether the caller reaches a
 * store it goes to is the receipt's to ask, before a word of the order is told.
 */
export const purchaseOrderForReceipt = async (
  id: string,
): Promise<AdministrationPurchaseOrderDoc | null> => repository.forReceiving(id);

/**
 * What a posted receipt accepted, added to its order (P5 plan §7.8): every line of the receipt is the
 * order's, goes to the receipt's store and has that much to come. The order's version rises even when
 * the receipt accepted nothing, so an end of the order that was judged before it is refused. When
 * nothing is left to come the order closes, and settles its requests.
 */
export const receivePurchaseOrderLines = async (
  {
    purchaseOrderId,
    warehouseId,
    lines,
  }: { purchaseOrderId: string; warehouseId: string; lines: readonly ReceivedLine[] },
  by: ReceivingBy,
  session: ClientSession,
): Promise<ReceivedOrder> => {
  const deliveryWarehouseId = new Types.ObjectId(warehouseId);
  const moves = lines.map(({ poLineId, acceptedQty }): LineMove => ({
    lineId: new Types.ObjectId(poLineId),
    qty: acceptedQty,
  }));
  const arrived = await repository.moveReceived(
    purchaseOrderId,
    {
      status: { $in: statusesWhere(PO_RECEIVABLE) },
      $and: moves.map(({ lineId }) => ({
        lines: { $elemMatch: { _id: lineId, deliveryWarehouseId } },
      })),
      ...everyLineHasRoom(moves, 'receivedQty', 'cancelledQty'),
    },
    'receivedQty',
    moves,
    by.userId,
    session,
  );
  if (arrived === null) {
    const current = await repository.inTransaction(purchaseOrderId, session);
    throw (
      receivingRefusal(current, { warehouseId, lines }) ??
      broken(purchaseOrderId, 'refused a receipt that it has room for')
    );
  }

  const receiptStatus = receiptStatusOf(arrived.lines);
  const closed = receiptStatus === 'fullyReceived';
  const set = { receiptStatus, ...(closed && { status: 'closed' as const, closedAt: by.at }) };
  await repository.storeReceipt(purchaseOrderId, set, session);
  const order = { ...arrived, ...set };
  if (!closed) return { order, closed, requests: [], closedRequests: [] };
  const settled = await settlePurchaseRequests(
    { held: heldSourcesOf(order), givenBack: [] },
    { stillClaimed: openClaimsOf, at: by.at },
    session,
  );
  return { order, closed, requests: settled.written, closedRequests: settled.closed };
};

/** What goes back of each line of the order, by its id as the database spells it. */
const quantitiesBack = (
  lines: readonly { poLineId: string; qty: number }[],
): Map<string, number> => {
  const back = new Map<string, number>();
  for (const { poLineId, qty } of lines) {
    const id = poLineId.toLowerCase();
    back.set(id, (back.get(id) ?? 0) + qty);
  }
  return back;
};

/**
 * What a posted return does to the order its goods came on (P5 plan §7.9). An issued order is to
 * receive them again. One that has ended is not, so real goods leave it as it stands (OD-36 A); but a
 * receipt entered in error is undone (OD-84 B): an order that a receipt closed is issued again, its
 * requests as they are, and one that ended short stays ended, the quantity cancelled on it and given
 * back to its requests, the newest first.
 */
export const giveBackReceivedLines = async (
  {
    purchaseOrderId,
    lines,
    entryError,
  }: {
    purchaseOrderId: string;
    lines: readonly { poLineId: string; qty: number }[];
    entryError: boolean;
  },
  by: ReceivingBy,
  session: ClientSession,
): Promise<GivenBackOrder> => {
  const before = await repository.inTransaction(purchaseOrderId, session);
  const receives = before !== null && PO_RECEIVABLE[before.status];
  if (before === null || (!receives && before.status !== 'closed')) {
    throw broken(purchaseOrderId, 'has received nothing that could go back');
  }
  if (!receives && !entryError) {
    return { before, order: before, gaveBack: false, reopened: false, sources: [], requests: [] };
  }

  const back = quantitiesBack(lines);
  const moves = [...back].map(([lineId, qty]): LineMove => ({
    lineId: new Types.ObjectId(lineId),
    qty,
  }));
  const short = !receives && endedShort(before);
  const after = await repository.moveReceived(
    purchaseOrderId,
    { status: before.status, ...everyLineHolds(moves, 'receivedQty') },
    short ? { receivedQty: -1, cancelledQty: 1 } : { receivedQty: -1 },
    moves,
    by.userId,
    session,
  );
  if (after === null) throw broken(purchaseOrderId, 'did not receive what goes back of it');
  if (short) {
    const sources = before.lines.flatMap((line) =>
      releasedSourcesOf([line], back).map((source) => ({ ...source, poLineId: String(line._id) })),
    );
    const requests = await giveBackPurchaseRequestLines(sources, session);
    return { before, order: after, gaveBack: true, reopened: false, sources, requests };
  }
  const set = {
    receiptStatus: receiptStatusOf(after.lines),
    ...(!receives && { status: 'issued' as const, closedAt: null }),
  };
  await repository.storeReceipt(purchaseOrderId, set, session);
  return {
    before,
    order: { ...after, ...set },
    gaveBack: true,
    reopened: !receives,
    sources: [],
    requests: [],
  };
};
