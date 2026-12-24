// How far a purchase request has been bought (P4 plan §7.5; design §5.12): the one file that moves a
// line's `orderedQty` once the request is approved, and `orderStatus` with it. A purchase order calls
// it inside its own transaction — a claim as it is submitted, a give-back as it is rejected, returned
// or cancelled — and signals each request once that commits.
//
// THE INVARIANT it keeps with the order: a line's `orderedQty` is the sum, over the orders that count
// (`PO_COUNTS_AS_ORDERED`), of what each of their sources still holds of it.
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
import { orderStatusOf } from './purchase-request-lifecycle';
import { type AdministrationPurchaseRequestDoc } from './purchase-request.model';
import {
  administrationPurchaseRequestRepository as repository,
  type LineMove,
} from './purchase-request.repository';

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

/**
 * That each line exists and still has open what is claimed of it. An `$expr` that finds the line by
 * its id, since `$elemMatch` cannot compare two fields of one element; it counts the lines that pass,
 * so a line that is not there fails too, where a comparison with a missing value would let it by.
 */
const everyLineOpen = (
  moves: readonly LineMove[],
): QueryFilter<AdministrationPurchaseRequestDoc> => ({
  $expr: {
    $and: moves.map(({ lineId, qty }) => ({
      $eq: [
        {
          $size: {
            $filter: {
              input: '$lines',
              as: 'line',
              cond: {
                $and: [
                  { $eq: ['$$line._id', lineId] },
                  {
                    $lte: [
                      { $add: ['$$line.orderedQty', qty] },
                      { $subtract: ['$$line.qty', '$$line.cancelledQty'] },
                    ],
                  },
                ],
              },
            },
          },
        },
        1,
      ],
    })),
  },
});

/** That each line still holds at least what is given back. */
const everyLineHolds = (
  moves: readonly LineMove[],
): QueryFilter<AdministrationPurchaseRequestDoc> => ({
  $and: moves.map(({ lineId, qty }) => ({
    lines: { $elemMatch: { _id: lineId, orderedQty: { $gte: qty } } },
  })),
});

/** One request moved, and its physical status after it; null when the condition did not hold. */
const move = async (
  id: string,
  condition: QueryFilter<AdministrationPurchaseRequestDoc>,
  moves: readonly LineMove[],
  session: ClientSession,
): Promise<MovedPurchaseRequest | null> => {
  const after = await repository.moveOrdered(id, condition, moves, session);
  if (after === null) return null;
  await repository.storeOrderStatus(id, orderStatusOf(after.lines), session);
  return { id, branchId: String(after.branchId) };
};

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
      ...everyLineOpen(moves),
    } as QueryFilter<AdministrationPurchaseRequestDoc>;
    const request = await move(id, condition, moves, session);
    if (request === null) throw new PurchaseRequestClaimMissed();
    claimed.push(request);
  }
  return claimed;
};

/**
 * What an order held, given back to its sources as it is rejected, returned or cancelled, whatever
 * their requests' status: what an order holds is its own to return. A miss means that the invariant is broken, which
 * no caller can mend, so it is an internal error and the order stays as it was.
 */
export const giveBackPurchaseRequestLines = async (
  quantities: readonly PurchaseRequestQuantity[],
  session: ClientSession,
): Promise<MovedPurchaseRequest[]> => {
  const returned: MovedPurchaseRequest[] = [];
  for (const [id, moves] of movesByRequest(quantities)) {
    const down = moves.map(({ lineId, qty }) => ({ lineId, qty: -qty }));
    const request = await move(id, everyLineHolds(moves), down, session);
    if (request === null) {
      throw new InternalError(
        new Error(`purchase request ${id} does not hold what an order gives back`),
      );
    }
    returned.push(request);
  }
  return returned;
};
