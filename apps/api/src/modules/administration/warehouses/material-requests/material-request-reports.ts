// What the integrity report asks of the material requests (P5 plan §7.15; P6 plan §7.11), whoever asked for
// them.
import { MR_ISSUABLE } from '@ecms/contracts';
import { type ClientSession } from 'mongoose';
import { statusesWhere } from '../../shared/lifecycle';
import { nothingLeft } from '../../shared/line-cuts';
import { asCounted, type CountedDocument, type ReportRead } from '../../shared/report-read';
import {
  administrationMaterialRequestRepository as repository,
  type ReportedMaterialRequest,
} from './material-request.repository';

const issuedOf = ({ issuedQty }: { issuedQty: number }): number => issuedQty;

/** What every request says was issued of its lines. */
export const issuedCounters = async (read: ReportRead): Promise<CountedDocument[]> =>
  asCounted(await repository.forReport(read), issuedOf);

const approved = (read: ReportRead): Promise<ReportedMaterialRequest[]> =>
  repository.forReport(read, { status: { $in: statusesWhere(MR_ISSUABLE) } });

/** The approved requests, and whether nothing is left to issue of each. */
export const approvedMaterialRequests = async (
  read: ReportRead,
): Promise<{ id: string; served: boolean }[]> =>
  (await approved(read)).map(({ _id, lines }) => ({
    id: String(_id),
    served: nothingLeft(lines, issuedOf),
  }));

/**
 * Those of these requests that should have closed and are still approved, as `session` sees them. Nothing else
 * holds one open: the posting that gives out the last of it, and the cancel of what is left, close it.
 */
export const materialRequestsLeftOpen = async (
  ids: readonly string[],
  session: ClientSession,
): Promise<{ id: string; number: string | null }[]> =>
  (await approved({ ids, session })).flatMap(({ _id, number, lines }) =>
    nothingLeft(lines, issuedOf) ? [{ id: String(_id), number }] : [],
  );
