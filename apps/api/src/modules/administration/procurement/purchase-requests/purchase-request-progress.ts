// How far a purchase request has been bought (P4 plan §7.5; design §5.12): the one file that moves a
// line's `orderedQty` once the request is approved, and `orderStatus` with it. A purchase order calls
// it inside its own transaction — a claim as it is submitted, a give-back as it is rejected, returned
// or cancelled, whole or in part, and the settlement as it closes — and signals each request once that
// commits. No act both gives back and settles, so two orders that share requests always take them in
// one order.
//
// THE INVARIANT it keeps with the order: a line's `orderedQty` is the sum, over the orders that count
// (`PO_COUNTS_AS_ORDERED`), of what each of their sources still holds of it.
//
// WHAT CLOSES A REQUEST (P5 plan §7.11): the settlement here, and its own cancel of what is left. What
// comes back to one that is closed is not bought again, so it counts as cancelled there.
//
// A MISS THROWS. A null handed back inside `unitOfWork` would let it commit the number, the order and
// the requests already written; the throw undoes them all, and the order then says, from a read
// outside the transaction, which line was taken and what is left of it (`sourceableLines`).
//
// ONE UPDATE PER REQUEST, in ascending id, so two orders that claim the same two requests meet on the
// first. `unitOfWork` runs the one that loses again from its start, and its filter is judged anew.
import { PR_SOURCEABLE } from '@ecms/contracts';
import { Types, type ClientSession, type QueryFilter } from 'mongoose';
import { InternalError, StaleDocumentError } from '../../../../shared/errors';
import { statusesWhere } from '../../shared/lifecycle';
import { everyLineHasRoom, everyLineHolds, type LineMove } from '../../shared/line-moves';
import { closeCondition, orderStatusOf } from './purchase-request-lifecycle';
import { type PurchaseOrderClaimReader } from './purchase-request-orders';
import { type AdministrationPurchaseRequestDoc } from './purchase-request.model';
import { administrationPurchaseRequestRepository as repository } from './purchase-request.repository';

/** A quantity of one request line that an order takes, or gives back. */
export interface PurchaseRequestQuantity {
  purchaseRequestId: string;
  prLineId: string;
  qty: number;
}

/** A request that was written: what its signal needs, once the order's transaction is committed. */
export interface MovedPurchaseRequest {
  id: string;
  branchId: string;
}

/**
 * A line no longer has what the order asks of it, or its request is no longer approved. Whoever
 * submits an order answers it line by line; left alone it is a 409, as any write that came second.
 */
export class PurchaseRequestClaimMissed extends StaleDocumentError {
  constructor() {
    super('a purchase request no longer has what this order asks of it');
  }
}

/** The quantities as one list of line moves per request, a line once, in ascending request id. */
const movesByRequest = (
  quantities: readonly PurchaseRequestQuantity[],
): [id: string, moves: LineMove[]][] => {
  const requests = new Map<string, Map<string, number>>();
  for (const { purchaseRequestId, prLineId, qty } of quantities) {
    // A source cancelled in full holds nothing, and a line that does not move has no condition.
    if (qty === 0) continue;
    const id = purchaseRequestId.toLowerCase();
    const lineId = prLineId.toLowerCase();
    const lines = requests.get(id) ?? new Map<string, number>();
    lines.set(lineId, (lines.get(lineId) ?? 0) + qty);
    requests.set(id, lines);
  }
  return [...requests]
    .sort(([one], [other]) => (one < other ? -1 : 1))
    .map(([id, lines]) => [
      id,
      [...lines].map(([lineId, qty]) => ({ lineId: new Types.ObjectId(lineId), qty })),
    ]);
};

/** The physical status that a request's lines give, stored right after they moved. */
const restated = async (
  id: string,
  { lines, branchId }: AdministrationPurchaseRequestDoc,
  session: ClientSession,
): Promise<MovedPurchaseRequest> => {
  await repository.storeOrderStatus(id, { orderStatus: orderStatusOf(lines) }, session);
  return { id, branchId: String(branchId) };
};

/**
 * What an order gives back to one request, or null when the request does not hold it. An approved one
 * is asked first, and written even when nothing comes back to it; one that has closed takes the
 * quantity as cancelled, and is left alone without any.
 */
const returnTo = async (
  id: string,
  moves: readonly LineMove[],
  session: ClientSession,
): Promise<AdministrationPurchaseRequestDoc | null> => {
  const holds = moves.length === 0 ? {} : everyLineHolds(moves, 'orderedQty');
  const returned = await repository.moveOrdered(
    id,
    { status: { $in: statusesWhere(PR_SOURCEABLE) }, ...holds },
    { orderedQty: -1 },
    moves,
    session,
  );
  if (returned !== null || moves.length === 0) return returned;
  return repository.moveOrdered(
    id,
    { status: 'closed', ...holds },
    { orderedQty: -1, cancelledQty: 1 },
    moves,
    session,
  );
};

/** The invariant is broken, which no caller can mend: an internal error, and the order stays as it was. */
const doesNotHold = (id: string): InternalError =>
  new InternalError(new Error(`purchase request ${id} does not hold what an order gives back`));

/**
 * An order's claim on its sources, in its submission's transaction: each request still approved, and
 * each line with that much open. All of them, or a throw that leaves none.
 */
export const claimPurchaseRequestLines = async (
  quantities: readonly PurchaseRequestQuantity[],
  session: ClientSession,
): Promise<MovedPurchaseRequest[]> => {
  const claimed: MovedPurchaseRequest[] = [];
  for (const [id, moves] of movesByRequest(quantities)) {
    const condition = {
      status: { $in: statusesWhere(PR_SOURCEABLE) },
      ...everyLineHasRoom(moves, 'orderedQty', 'cancelledQty'),
    } as QueryFilter<AdministrationPurchaseRequestDoc>;
    const request = await repository.moveOrdered(id, condition, 'orderedQty', moves, session);
    if (request === null) throw new PurchaseRequestClaimMissed();
    claimed.push(await restated(id, request, session));
  }
  return claimed;
};

/**
 * What an order held, or the part of it that is cancelled, given back to its sources as it is
 * rejected, returned or cancelled, or as a receipt of one ended short proves to be an error: to an
 * approved request, or to one that has closed.
 */
export const giveBackPurchaseRequestLines = async (
  quantities: readonly PurchaseRequestQuantity[],
  session: ClientSession,
): Promise<MovedPurchaseRequest[]> => {
  const returned: MovedPurchaseRequest[] = [];
  for (const [id, moves] of movesByRequest(quantities)) {
    const request = await returnTo(id, moves, session);
    if (request === null) throw doesNotHold(id);
    returned.push(await restated(id, request, session));
  }
  return returned;
};

/**
 * The requests an order held as it closed, by the receipt that completed it or short, each written
 * once with what the act gives back to it, and closed when that settles the last of it. The order is
 * written before this is called, so its own claim is no longer open.
 *
 * One that gets nothing back is written all the same: of two last receipts of two orders that buy for
 * one request, each reads the other order open. They meet on the request, and the one that is run again
 * closes it.
 */
export const settlePurchaseRequests = async (
  {
    held,
    givenBack,
  }: {
    held: readonly { purchaseRequestId: string }[];
    givenBack: readonly PurchaseRequestQuantity[];
  },
  { stillClaimed, at }: { stillClaimed: PurchaseOrderClaimReader; at: Date },
  session: ClientSession,
): Promise<{ written: MovedPurchaseRequest[]; closed: AdministrationPurchaseRequestDoc[] }> => {
  const moves = new Map(movesByRequest(givenBack));
  const ids = new Set(
    [...held, ...givenBack].map(({ purchaseRequestId }) => purchaseRequestId.toLowerCase()),
  );
  const requests: AdministrationPurchaseRequestDoc[] = [];
  for (const id of [...ids].sort()) {
    const back = moves.get(id) ?? [];
    const request = await returnTo(id, back, session);
    if (request !== null) requests.push(request);
    // Closed since, under an order that was reopened: it has nothing to settle.
    else if (back.length > 0) throw doesNotHold(id);
  }

  const bought = requests
    .filter(
      ({ status, lines }) =>
        PR_SOURCEABLE[status] && closeCondition({ lines, hasOpenClaim: false }),
    )
    .map(({ _id }) => String(_id));
  const claimed = bought.length === 0 ? null : await stillClaimed(bought, session);
  const settled = new Set(bought.filter((id) => claimed?.has(id) !== true));
  const written: MovedPurchaseRequest[] = [];
  const closed: AdministrationPurchaseRequestDoc[] = [];
  for (const request of requests) {
    const id = String(request._id);
    const closes = settled.has(id);
    const set = {
      orderStatus: orderStatusOf(request.lines),
      ...(closes && { status: 'closed' as const, closedAt: at }),
    };
    await repository.storeOrderStatus(id, set, session);
    written.push({ id, branchId: String(request.branchId) });
    if (closes) closed.push({ ...request, ...set });
  }
  return { written, closed };
};
