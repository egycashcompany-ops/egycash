// A person as a store's document copies them (design §2.1, D-22; P6 plan §6.2): whoever takes goods out of
// a store, by the name, and by the code, the job title and the department that HR has them under now. A
// requester's copy is another thing (`requester.ts`): it names the department their request is filed on.
// Here, not in `shared/`, because it reads people.
import { Types } from 'mongoose';
import { type DirectoryEmployee } from '../../../platform/directory';
import { administrationPeopleService, type AdministrationPersonSnap } from './people.service';

export interface PersonCopy {
  name: string;
  /** Null, the department's id too, where HR places them nowhere. */
  snap: Omit<AdministrationPersonSnap, 'departmentId'> & { departmentId: Types.ObjectId | null };
}

export const personCopied = async (employee: DirectoryEmployee): Promise<PersonCopy> => {
  const { name, snap } = await administrationPeopleService.resolvePerson(employee);
  return {
    name,
    snap: {
      ...snap,
      departmentId: snap.departmentId === null ? null : new Types.ObjectId(snap.departmentId),
    },
  };
};
