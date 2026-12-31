// «كود الموظف» on «جاهزون للتعيين» — the code kept for each candidate on «عقد جديد», read from the
// same record, so the two screens can never show different codes.
//
// Its own file, importing neither the candidates' service nor the employees': those read the offers,
// and the offers list reads this.
import { type Types } from 'mongoose';
import { branchRepository } from '../../../../platform/organization';
import { buildEmployeeCode } from '../../employee-management/employees/employee-number';
import { candidateDraftRepository } from './candidate-draft.repository';

interface OfferForCode {
  _id: Types.ObjectId;
  status: string;
  hiredEmployeeId: Types.ObjectId | null;
  acceptedSnapshot: { terms: { branchId: Types.ObjectId } } | null;
}

/** Each waiting candidate's code by offer: the accepted branch's three digits, then the number kept. */
export const keptEmployeeCodes = async (
  offers: readonly OfferForCode[],
): Promise<Map<string, string>> => {
  const branchOf = new Map<string, string>();
  const waiting: Types.ObjectId[] = [];
  for (const offer of offers) {
    // `== null`: a row written before the field existed reads as undefined.
    if (
      offer.status !== 'accepted' ||
      offer.hiredEmployeeId != null ||
      offer.acceptedSnapshot == null
    )
      continue;
    waiting.push(offer._id);
    branchOf.set(String(offer._id), String(offer.acceptedSnapshot.terms.branchId));
  }
  const numbers = await candidateDraftRepository.numbersKeptFor(waiting);
  if (numbers.size === 0) return new Map();
  const branches = await branchRepository.findByIdsSystem([...branchOf.values()]);
  const branchCodes = new Map(branches.map((branch) => [String(branch._id), branch.code]));
  const codes = new Map<string, string>();
  for (const [offerId, number] of numbers) {
    const branchCode = branchCodes.get(branchOf.get(offerId) ?? '');
    if (branchCode !== undefined) codes.set(offerId, buildEmployeeCode(branchCode, number));
  }
  return codes;
};
