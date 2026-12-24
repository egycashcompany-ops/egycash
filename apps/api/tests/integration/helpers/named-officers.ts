// Groups that name their officers as PEOPLE. Groups name job titles since P-ORG-4, and the API adds no
// person to one; the groups made before keep the people they had, so a spec about them writes the row as
// production holds it and brings the grants in line, as the save that made it did.
import { foldOrgUnitName } from '@ecms/contracts';
import { Types } from 'mongoose';
import { syncOfficerGrants } from '../../../src/modules/hr/attendance/status-officers';
import { StatusOfficerGroupModel } from '../../../src/modules/hr/attendance/status-officers/group.model';

const oids = (ids: readonly string[] = []): Types.ObjectId[] =>
  ids.map((id) => new Types.ObjectId(id));

/** The new group's id. */
export const createNamedGroup = async (group: {
  name: string;
  officerEmployeeIds: string[];
  branchIds?: string[] | undefined;
  includeEmployeeIds?: string[] | undefined;
  excludeEmployeeIds?: string[] | undefined;
}): Promise<string> => {
  const doc = await StatusOfficerGroupModel.create({
    name: group.name,
    nameKey: foldOrgUnitName(group.name),
    officerEmployeeIds: oids(group.officerEmployeeIds),
    filter: { branchIds: oids(group.branchIds) },
    includeEmployeeIds: oids(group.includeEmployeeIds),
    excludeEmployeeIds: oids(group.excludeEmployeeIds),
    isActive: true,
  });
  await syncOfficerGrants();
  return String(doc._id);
};

/** The people an existing group names, whoever they were. */
export const nameOfficers = async (groupId: string, employeeIds: string[]): Promise<void> => {
  await StatusOfficerGroupModel.updateOne(
    { _id: new Types.ObjectId(groupId) },
    { $set: { officerEmployeeIds: oids(employeeIds) } },
  ).exec();
  await syncOfficerGrants();
};
