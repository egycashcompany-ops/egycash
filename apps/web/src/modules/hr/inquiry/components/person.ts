// Reading one person out of the records that are certainly theirs. PURE.
import { type InquiryGroup, type InquiryPersonDto, type InquiryRowDto } from '@ecms/contracts';

export interface Chapter {
  key: string;
  group: InquiryGroup;
  /** When it began; null for an old record whose sheet carried no date. */
  at: string | null;
}

/** Their name as the newest record has it: the employee's, else the last application's. */
export const nameOf = (person: InquiryPersonDto): { ar: string; en: string } => {
  const personal = person.employees[0]?.personal;
  const applicant = person.applications[0]?.applicant;
  const ar = personal?.fullNameAr ?? applicant?.fullNameAr ?? person.past[0]?.fullName ?? '';
  return { ar, en: personal?.fullNameEn ?? applicant?.fullNameEn ?? ar };
};

/** What they have been, oldest first. An undated old record is from before ECMS, so it leads. */
export const chaptersOf = (person: InquiryPersonDto): Chapter[] =>
  [
    ...person.past.map((r): Chapter => ({ key: r.id, group: 'past', at: r.examinedOn })),
    ...person.applications.map(({ applicant }): Chapter => ({
      key: applicant.id,
      group: 'applicants',
      at: applicant.createdAt,
    })),
    ...person.employees.map((e): Chapter => ({ key: e.id, group: 'employees', at: e.hiredAt })),
  ].sort((a, b) => (a.at ?? '').localeCompare(b.at ?? ''));

/** The newest thing they are, as the list would show it: an employee, else an applicant. */
export const newestOf = (person: InquiryPersonDto): InquiryRowDto | null => {
  const name = nameOf(person);
  const { photo } = person;
  const [employee] = person.employees;
  if (employee !== undefined) {
    return {
      group: 'employees',
      id: employee.id,
      name,
      photo,
      code: employee.code,
      status: employee.status,
      job: employee.placement.jobTitle?.name ?? null,
      branch: employee.placement.branch?.name ?? null,
    };
  }
  const same = (text: string | null) => (text === null ? null : { ar: text, en: text });
  const [application] = person.applications;
  if (application !== undefined) {
    const { applicant, steps, ending } = application;
    return {
      group: 'applicants',
      id: applicant.id,
      name,
      photo,
      code: applicant.code,
      status: applicant.status,
      stage: ending === null ? (steps.at(-1)?.stage ?? null) : ending.stage,
      job: same(applicant.placementLabel.position),
      branch: same(applicant.placementLabel.branch),
    };
  }
  const [record] = person.past;
  return record === undefined
    ? null
    : {
        group: 'past',
        id: record.id,
        name,
        photo,
        outcome: record.outcome,
        rejectedAt: record.rejectedAt,
        job: same(record.jobTitle),
        branch: same(record.site),
      };
};
