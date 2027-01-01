// The requester on a document that asks for goods (design §2.1, D-22; P2 plan §6.5), as a purchase
// request and a material request both store them: the person beside the department the request is filed
// on. Here, not in `shared/`, because it reads people.
import { Types } from 'mongoose';
import { type DirectoryEmployee } from '../../../platform/directory';
import { administrationPeopleService, type AdministrationPersonSnap } from './people.service';

/** A request's copy of its requester: the name, and the snapshot printed beside it. */
export interface RequesterCopy {
  requesterName: string;
  requester: Omit<AdministrationPersonSnap, 'departmentId'> & { departmentId: Types.ObjectId };
}

/**
 * The requester as the request stores them: the directory's name, code and job title, beside the
 * department the request is FILED on. At the create the two departments are one; once HR moves the
 * person they part, and the request stays filed where it was made (P2 plan §4.2), so its snapshot
 * keeps naming that copy — never a copy the request does not lie in, and never HR's 'null' for a
 * department lost since — and the register's department and the record's agree (§6.5).
 */
export const requesterOn = async (
  employee: DirectoryEmployee,
  copyId: string,
): Promise<RequesterCopy> => {
  const person = await administrationPeopleService.resolvePerson({
    ...employee,
    departmentId: copyId,
  });
  return {
    requesterName: person.name,
    requester: { ...person.snap, departmentId: new Types.ObjectId(copyId) },
  };
};

/**
 * The requester as the directory answers now, for the snapshot a draft's save rewrites — or
 * null when it cannot say (no HR source, a person it no longer knows), and the stored copy stays.
 */
export const requesterNow = async (request: {
  requesterEmployeeId: unknown;
  departmentId: unknown;
}): Promise<RequesterCopy | null> => {
  const employee = await administrationPeopleService.find(String(request.requesterEmployeeId));
  return employee === null ? null : requesterOn(employee, String(request.departmentId));
};
