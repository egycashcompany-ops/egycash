// WHO IS THE SAME PERSON. An employee made from an application, records carrying the same national
// ID, and an old record HR confirmed. A shared name or phone joins nothing. One rule, asked for one
// person (their page) and for a whole page of the list (whose notes each row carries).
import { Types } from 'mongoose';
import { type InquiryGroup } from '@ecms/contracts';
import { type ApplicantDoc } from '../recruitment/applicants/applicant.model';
import { answerFor } from '../recruitment/past-applications/application-history.service';
import { type PastApplicationDoc } from '../recruitment/past-applications/past-application.model';
import { type EmployeeDoc } from '../employee-management/employees';
import { inquiryRepository, type Reach } from './inquiry.repository';

/** What joins an application, and an employee, to another record. */
type Applicant = Pick<ApplicantDoc, '_id' | 'nationalId'>;
type Employee = Pick<EmployeeDoc, '_id' | 'applicantId'> & {
  personal?: Pick<EmployeeDoc['personal'], 'nationalId'>;
};
export interface Known<A extends Applicant, E extends Employee> {
  applicants: Map<string, A>;
  employees: Map<string, E>;
}

const present = (value: string | null | undefined): value is string =>
  value != null && value !== '';

/**
 * Each record may name another (an application its employee, an employee a second application), so
 * `known` is read into until nothing new turns up.
 */
export const readTheRest = async <A extends Applicant, E extends Employee>(
  known: Known<A, E>,
  alsoApplications: readonly Types.ObjectId[],
  read: (
    applicantIds: readonly Types.ObjectId[],
    nationalIds: readonly string[],
  ) => Promise<readonly [readonly A[], readonly E[]]>,
): Promise<void> => {
  const { applicants, employees } = known;
  const applicantIds = new Map(alsoApplications.map((id) => [String(id), id]));
  for (let size = -1; size !== applicants.size + employees.size;) {
    size = applicants.size + employees.size;
    const nationalIds = [
      ...[...applicants.values()].map((a) => a.nationalId),
      ...[...employees.values()].map((e) => e.personal?.nationalId),
    ].filter(present);
    applicants.forEach((a, key) => applicantIds.set(key, a._id));
    employees.forEach((e) => {
      if (e.applicantId != null) applicantIds.set(String(e.applicantId), e.applicantId);
    });
    const [moreApplicants, moreEmployees] = await read(
      [...applicantIds.values()],
      [...new Set(nationalIds)],
    );
    moreApplicants.forEach((a) => applicants.set(String(a._id), a));
    moreEmployees.forEach((e) => employees.set(String(e._id), e));
  }
};

/**
 * The application HR last said this old record is. A later «not the same person» about another of
 * that person's applications takes it off them: `answerFor` is asked once those are known.
 */
export const confirmedAs = ({
  decisions,
}: Pick<PastApplicationDoc, 'decisions'>): Types.ObjectId | undefined =>
  decisions.filter((d) => d.samePerson).sort((a, b) => b.at.getTime() - a.at.getTime())[0]
    ?.applicantId;

interface Someone {
  applicants: Set<string>;
  /** Every record of theirs, applications included. */
  records: Set<string>;
  /** What another record joins them by: an application, a national ID. */
  keys: Set<string>;
}

/** Records that share a key are one person, and so are two joined by a third. PURE. */
export const peopleAmong = (
  applicants: Iterable<Applicant>,
  employees: Iterable<Employee>,
): Someone[] => {
  const byKey = new Map<string, Someone>();
  const add = (one: Someone): void => {
    const met = new Set([...one.keys].flatMap((key) => byKey.get(key) ?? []));
    for (const other of met) {
      other.applicants.forEach((id) => one.applicants.add(id));
      other.records.forEach((id) => one.records.add(id));
      other.keys.forEach((key) => one.keys.add(key));
    }
    one.keys.forEach((key) => byKey.set(key, one));
  };
  const national = (id: string | null | undefined): string[] => (present(id) ? [`n:${id}`] : []);
  for (const { _id, nationalId } of applicants) {
    const id = String(_id);
    add({
      applicants: new Set([id]),
      records: new Set([id]),
      keys: new Set([`a:${id}`, ...national(nationalId)]),
    });
  }
  for (const { _id, applicantId, personal } of employees) {
    const id = String(_id);
    add({
      applicants: new Set(),
      records: new Set([id]),
      keys: new Set([
        `e:${id}`,
        ...(applicantId == null ? [] : [`a:${String(applicantId)}`]),
        ...national(personal?.nationalId),
      ]),
    });
  }
  return [...new Set(byKey.values())];
};

/**
 * For each of these records, every record that is certainly the same person and within the reader's
 * reach, itself included.
 */
export const recordsBehind = async (
  reach: Reach,
  rows: readonly { group: InquiryGroup; id: string }[],
): Promise<Map<string, ReadonlySet<string>>> => {
  const idsOf = (group: InquiryGroup): Types.ObjectId[] =>
    rows.filter((row) => row.group === group).map((row) => new Types.ObjectId(row.id));
  const [asked, employees] = await Promise.all([
    reach.past === null ? [] : inquiryRepository.pastByIds(reach.past, idsOf('past')),
    reach.employees === null
      ? []
      : inquiryRepository.employeeKeysByIds(reach.employees, idsOf('employees')),
  ]);
  const known: Known<Applicant, Employee> = {
    applicants: new Map(),
    employees: new Map(employees.map((e) => [String(e._id), e])),
  };
  await readTheRest(
    known,
    [...idsOf('applicants'), ...asked.map(confirmedAs).filter((id) => id !== undefined)],
    (applicantIds, nationalIds) =>
      Promise.all([
        reach.applicants === null
          ? []
          : inquiryRepository.applicationsOf(reach.applicants, applicantIds, nationalIds, {
              nationalId: 1,
            }),
        reach.employees === null
          ? []
          : inquiryRepository.employmentOf(reach.employees, applicantIds, nationalIds, {
              applicantId: 1,
              'personal.nationalId': 1,
            }),
      ]),
  );
  const people = peopleAmong(known.applicants.values(), known.employees.values());
  if (reach.past !== null) {
    const applicantIds = [...known.applicants.values()].map((a) => a._id);
    for (const record of await inquiryRepository.pastCandidates(reach.past, applicantIds, [])) {
      for (const one of people) {
        if (answerFor(record, one.applicants)?.samePerson === true) {
          one.records.add(String(record._id));
        }
      }
    }
  }
  const personOf = new Map<string, Someone>();
  for (const one of people) one.records.forEach((id) => personOf.set(id, one));
  // An old record is asked for through the application it was confirmed as, as its own page is.
  const through = new Map(asked.map((record) => [String(record._id), confirmedAs(record)]));
  return new Map(
    rows.map(({ group, id }) => {
      const one = personOf.get(group === 'past' ? String(through.get(id)) : id);
      return [id, one?.records.has(id) === true ? one.records : new Set([id])];
    }),
  );
};
