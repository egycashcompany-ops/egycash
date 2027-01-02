// What a posted stock issue moves of its material request (P6 plan §7.4): the one file that raises a line's
// `issuedQty`, and the request's issue status with it. Nothing lowers it: goods that come back are a stock
// return's, and the request stays as it was served. The issue calls it inside its own transaction.
//
// NO SCOPE: whoever keeps the store need not reach the department that asked. What binds is the request's
// status, its store and its lines, which the write's own filter holds.
import { MR_ISSUABLE } from '@ecms/contracts';
import { Types, type ClientSession } from 'mongoose';
import { statusesWhere } from '../../shared/lifecycle';
import { everyLineHasRoom } from '../../shared/line-moves';
import { issueStatusOf } from './material-request-progress';
import { type AdministrationMaterialRequestDoc } from './material-request.model';
import { administrationMaterialRequestRepository as repository } from './material-request.repository';

/** Awaited by an issue's posting before it opens its transaction, where a first write may build no collection. */
export const materialRequestsReady = repository.ensureCollection;

/** What a posted issue did to its request. */
export interface IssuedMaterialRequest {
  request: AdministrationMaterialRequestDoc;
  /** Whether nothing more is to issue of it, which closed it. */
  closed: boolean;
}

/**
 * What a posted issue gave out, added to its request: every line of it or none. The request is approved, its
 * store is the issue's, and each line has that much left. Null when nothing matched; why, `issuingProblems`
 * says of the request read again on the same session. When nothing is left to issue the request closes.
 */
export const issueMaterialRequestLines = async (
  {
    materialRequestId,
    warehouseId,
    lines,
  }: {
    materialRequestId: string;
    warehouseId: Types.ObjectId;
    lines: readonly { mrLineId: string; qty: number }[];
  },
  by: { userId: string; at: Date },
  session: ClientSession,
): Promise<IssuedMaterialRequest | null> => {
  const moves = lines.map(({ mrLineId, qty }) => ({ lineId: new Types.ObjectId(mrLineId), qty }));
  const issued = await repository.moveIssued(
    materialRequestId,
    {
      status: { $in: statusesWhere(MR_ISSUABLE) },
      warehouseId,
      ...everyLineHasRoom(moves, 'issuedQty', 'cancelledQty'),
    },
    moves,
    by.userId,
    session,
  );
  if (issued === null) return null;

  const issueStatus = issueStatusOf(issued.lines);
  const closed = issueStatus === 'fullyIssued';
  const set = { issueStatus, ...(closed && { status: 'closed' as const, closedAt: by.at }) };
  await repository.storeIssued(materialRequestId, set, session);
  return { request: { ...issued, ...set }, closed };
};
