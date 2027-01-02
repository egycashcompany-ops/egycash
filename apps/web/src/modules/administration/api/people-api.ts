// The people the module names (§7.8), read through its own endpoint under its own keys — never
// HR's list under `employee.view`. `GET /administration/people` is asked for the document the form
// writes, and offers only those who work here today, within the reach of that document's own keys; it
// takes no status, so nobody named anew has left.
import {
  type AdministrationPeopleDocument,
  type AdministrationPersonDto,
  type Paginated,
} from '@ecms/contracts';
import { buildQuery, getPage } from '../../../shared/lib/api-client';

/** The picker's few rows for what was typed. */
export const PEOPLE_PICKER_ROWS = 8;

export const searchPeople = (
  of: AdministrationPeopleDocument,
  search: string,
): Promise<Paginated<AdministrationPersonDto>> =>
  getPage<AdministrationPersonDto>(
    `/administration/people${buildQuery({ for: of, search, pageSize: PEOPLE_PICKER_ROWS })}`,
  );
