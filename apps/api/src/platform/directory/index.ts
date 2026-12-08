// The employee-directory seam. Business modules may not import each other (module-hierarchy §1:
// Business Module → Business Module, never), yet Fleet must validate that a driver IS an HR
// employee and read HR leave for availability (fleet design §9.1, owner decision Q1). The same
// inversion `platform/auth/identity-seams` established: the OWNING module registers a closure
// here at load, and any module consumes it through the platform — neither imports the other.
//
// Unregistered behaviour is deliberate and asymmetric:
//   lookups  → null  (fail-closed: nothing can validate against an absent HR, so a driver
//              profile simply cannot be created in a deployment with no employee source)
//   leave    → false (best-effort read: availability degrades to fleet-owned records alone,
//              which is exactly what `fleet.availability.useHrLeave=false` means)

import {
  type AttendanceDayStatus,
  type EducationLevel,
  type MaritalStatus,
  type MilitaryStatus,
  type Paginated,
  type PractisingLicenceFacts,
  type WeaponLicenceFacts,
} from '@ecms/contracts';
import { type ScopeSelector } from '../../shared/types';

export interface DirectoryEmployee {
  employeeId: string;
  code: string;
  fullNameAr: string;
  /** HR employment status gates fleet eligibility regardless of the fleet-side profile switch. */
  status: 'probation' | 'active' | 'onLeave' | 'suspended' | 'exited';
  branchId: string | null;
  departmentId: string | null;
  /**
   * THREE MORE HR FACTS, for the consumer that has to ORDER by them.
   *
   * «عاوز هنا يكون فيه سهم ... اسم السائق و كود الموظف و المحافظة رقم الموبايل تاريخ التعيين».
   * Fleet's drivers registry is the org chart — it is built from this seam and paged in memory —
   * so a column it can SHOW through HR's own endpoint is still a column it cannot ORDER by
   * unless the fact travels with the roster. The name and the code already did; these three did
   * not, and they are exactly the three the owner asked for arrows on.
   *
   * READ-ONLY and additive, like everything else here: the seam answers a question and grants
   * nothing. `null` where HR has no answer — a driver with no address on file has no governorate,
   * and an invented one would sort them among the Giza drivers.
   */
  phone: string | null;
  governorate: string | null;
  hiredAt: Date | null;
  /**
   * The address as a screen prints it — the official one first, the current one behind it.
   *
   * The fourth fact added here for the same reason as the three above, and the last of them:
   * Fleet's drivers registry SHOWS it, and a registry that has to ask a second module for a
   * column is a registry whose reader needs that module's grant. See `FleetPersonDto`.
   */
  address: string | null;
  /**
   * The seat — the job title HR placed the person in, by id (its NAME is the organization
   * catalogue's, which a consumer reads through the platform).
   *
   * Round 19: «كشف طاقم العمليات» prints «الوظيفة» beside the name and filters by it, as the legacy
   * roster did, and that roster is built from `listDirectoryEmployeesByDepartment` — so the seat
   * has to travel with it, as the name and the code do, rather than be asked of a second lookup
   * per member. The register listing already carried it (`DirectoryEmployeeListing`).
   *
   * Optional ONLY so a source that cannot answer — a test double built before this field — reads
   * as "no seat on file"; HR's registration always answers it.
   */
  jobTitleId?: string | null;
}

/**
 * One employee's answer for one day, as attendance already computed it. Deliberately a SUBSET of
 * HR's day record: a consumer of this seam gets the status and the covering-leave flag, not the
 * punches, the hours or the regularization trail — those are HR's screens to show.
 */
export interface DirectoryAttendanceDay {
  employeeId: string;
  status: AttendanceDayStatus;
  /** True when the day is covered by an approved/active leave request. */
  onLeave: boolean;
}

type EmployeeLookup = (employeeId: string) => Promise<DirectoryEmployee | null>;
/**
 * The batch shape, for LIST reads (IT-6). One query per page instead of one per row.
 *
 * A list screen that resolved names through the single lookup would issue an N+1 the moment
 * somebody paged it — which is why this is a separate registration rather than a loop over the
 * one above. Missing ids are simply absent from the map: a name that cannot be read is a name
 * the caller renders as nothing, never a row it drops.
 */
type EmployeeBatchLookup = (
  employeeIds: readonly string[],
) => Promise<Map<string, DirectoryEmployee>>;
type LeaveLookup = (employeeId: string, date: Date) => Promise<boolean>;
/** The same question for many people in ONE read: the ids an approved/active leave covers. */
type LeaveBatchLookup = (employeeIds: string[], date: Date) => Promise<Set<string>>;
/**
 * A day's attendance answer for a SET of employees. Batch by design: the consumers are boards
 * that ask about a whole crew at once, and a per-employee call would make one screen N queries.
 *
 * Returns only the employees HR actually has a day record for. An ABSENT key is not "present" —
 * it is "attendance has not answered", which is a different thing and the caller must show it as
 * such rather than inventing a status.
 */
type AttendanceDayLookup = (
  employeeIds: string[],
  date: Date,
) => Promise<Map<string, DirectoryAttendanceDay>>;
/** The self lookup: which employee IS this login? Owned by HR, consumed by self-service surfaces. */
type SelfEmployeeLookup = (userId: string) => Promise<DirectoryEmployee | null>;
/**
 * Everyone currently employed in a set of departments.
 *
 * The seam's first LIST. Every lookup before it answers about one person a consumer already knew
 * to ask about; this one answers "who is in this part of the company" — which is the question a
 * module has to ask when membership of its roster is the org chart rather than a list it keeps.
 *
 * Employed only: an exited employee is not on anybody's roster, and making each consumer remember
 * to filter would be one forgotten filter away from crewing somebody who left.
 */
type EmployeesByDepartmentLookup = (departmentIds: string[]) => Promise<DirectoryEmployee[]>;

/**
 * Everyone EMPLOYED in a set of JOB TITLES — "who holds these seats".
 *
 * The sibling of the lookup above, asking along the other axis of the org chart. A department says
 * where somebody works; a job title says what they do, and some rosters are built from the second:
 * Fleet's drivers registry is every employee whose seat requires a driving test, because the
 * company already declares that on the job title and a second list of drivers would go stale the
 * first time somebody was hired.
 *
 * Employed only, for the reason the one above gives: a driver who has left is not on the road, and
 * making each consumer remember to filter is one forgotten filter away from dispatching them.
 */
/** `includeExited` — people who have LEFT count too; for screens that record history. */
export interface JobTitlesLookupOptions {
  includeExited?: boolean;
}
type EmployeesByJobTitlesLookup = (
  jobTitleIds: string[],
  options?: JobTitlesLookupOptions,
) => Promise<DirectoryEmployee[]>;

let employeeLookup: EmployeeLookup | null = null;
let employeeBatchLookup: EmployeeBatchLookup | null = null;
let leaveLookup: LeaveLookup | null = null;
let leaveBatchLookup: LeaveBatchLookup | null = null;
let attendanceDayLookup: AttendanceDayLookup | null = null;
let selfEmployeeLookup: SelfEmployeeLookup | null = null;
let employeesByDepartmentLookup: EmployeesByDepartmentLookup | null = null;
let employeesByJobTitlesLookup: EmployeesByJobTitlesLookup | null = null;

/** Idempotent — the last registration wins, so a test can install a fake over the real one. */
export const registerEmployeeLookup = (lookup: EmployeeLookup): void => {
  employeeLookup = lookup;
};

export const registerEmployeeBatchLookup = (lookup: EmployeeBatchLookup): void => {
  employeeBatchLookup = lookup;
};

/**
 * The leave provider: the one-person lookup and, optionally, its batched twin. One registration
 * sets BOTH (the last wins), so a test that installs a fake single lookup is never shadowed by the
 * real batch one; without a batch lookup, `approvedLeaveEmployeeIds` asks the single one per person.
 */
export const registerLeaveLookup = (lookup: LeaveLookup, batch?: LeaveBatchLookup): void => {
  leaveLookup = lookup;
  leaveBatchLookup = batch ?? null;
};

export const registerAttendanceDayLookup = (lookup: AttendanceDayLookup): void => {
  attendanceDayLookup = lookup;
};

export const registerSelfEmployeeLookup = (lookup: SelfEmployeeLookup): void => {
  selfEmployeeLookup = lookup;
};

export const registerEmployeesByDepartmentLookup = (lookup: EmployeesByDepartmentLookup): void => {
  employeesByDepartmentLookup = lookup;
};

export const registerEmployeesByJobTitlesLookup = (lookup: EmployeesByJobTitlesLookup): void => {
  employeesByJobTitlesLookup = lookup;
};

/**
 * WHERE AN EMPLOYEE'S NAME IS STORED — not the name itself, the place.
 *
 * Every other entry on this seam answers a question. This one answers «where do I look?», and it
 * exists because ORDERING is not a question that can be answered a row at a time: a register of
 * workshop visits or odometer readings is paged by the database, so «رتب بإسم السائق» has to
 * become part of the query that cuts the page. A name fetched afterwards can label the twenty-five
 * rows in hand; it cannot decide which twenty-five they are.
 *
 * So HR declares the join and a consumer performs it — the same inversion the rest of this file
 * uses, one level lower. Fleet never spells `hr_employees` and never imports HR; it asks the
 * platform where names live and hands the answer to its own sort machinery.
 *
 * Nothing registered means the join cannot be built, and the consumer's «اسم السائق» column simply
 * does not order — the fail-closed posture every lookup above takes, applied to a sort key.
 */
export interface DirectoryNameSource {
  /** The collection holding employees, as the database names it. */
  collection: string;
  /** The dotted path to the Arabic full name — what every Fleet screen prints. */
  nameField: string;
}

let nameSource: DirectoryNameSource | null = null;
export const registerDirectoryNameSource = (source: DirectoryNameSource): void => {
  nameSource = source;
};
export const getDirectoryNameSource = (): DirectoryNameSource | null => nameSource;

/**
 * By EMPLOYEE CODE — the identifier a person is known by outside the system (`0910026`), which is
 * what a file named for a driver carries. Fail-closed like the id lookup: nothing registered,
 * nobody found.
 */
type EmployeeByCodeLookup = (code: string) => Promise<DirectoryEmployee | null>;
let employeeByCodeLookup: EmployeeByCodeLookup | null = null;
export const registerEmployeeByCodeLookup = (lookup: EmployeeByCodeLookup): void => {
  employeeByCodeLookup = lookup;
};
export const getDirectoryEmployeeByCode = async (
  code: string,
): Promise<DirectoryEmployee | null> =>
  employeeByCodeLookup === null ? null : employeeByCodeLookup(code);

/**
 * By NAME — the only join a legacy export has.
 *
 * The old fleet system wrote a driver on every odometer row and every workshop visit as a NAME:
 * «مصطفى رسلان محمود رسلان», typed by whoever kept the book, sometimes two of four names,
 * sometimes with a hamza the HR file spells without. Bringing those rows across means asking
 * «which employee is this?» of a spelling, and HR is the one who may answer: how a name is
 * normalised and what counts as the same person are HR's rules, kept next to its search.
 *
 * The answer is CANDIDATES, not a verdict. One is a match; none is «add them in HR»; several is
 * an ambiguity the consumer must report rather than pick from — a reading credited to the wrong
 * driver is a mistake with somebody's name on it. Every employee HR knows is a candidate, exited
 * ones included: a reading taken last year by a driver who has since left is still their reading.
 *
 * Keyed by the name AS ASKED, so a consumer holding a list of spellings gets one answer each.
 * Fail-closed like every lookup here: no HR, no candidates.
 */
type EmployeesByNamesLookup = (
  names: readonly string[],
) => Promise<Map<string, DirectoryEmployee[]>>;
let employeesByNamesLookup: EmployeesByNamesLookup | null = null;
export const registerEmployeesByNamesLookup = (lookup: EmployeesByNamesLookup): void => {
  employeesByNamesLookup = lookup;
};
export const findDirectoryEmployeesByNames = async (
  names: readonly string[],
): Promise<Map<string, DirectoryEmployee[]>> =>
  employeesByNamesLookup === null || names.length === 0
    ? new Map()
    : employeesByNamesLookup([...names]);

/**
 * The directory as a REGISTER — searched, filtered by status, one page at a time.
 *
 * Every lookup above answers about people the consumer already knew to ask about, or about one
 * part of the org chart. IT's custody asks the other question: anybody in the company may hold a
 * laptop, so the screens that name them — a holder box, IT's employees register — have to FIND
 * them, by a name or a code, among the people who work here today or everybody who ever did.
 *
 * «يظهرله اسم الموظف من الاتش ار كل المواظفين سواء اللى مشى او اللى موجود» — and without handing
 * the reader HR's `employee.view`, which is the whole HR file. This answers with names, codes and
 * placement: what a register prints, and nothing a register does not.
 *
 * A PAGE, never the company (ADR-019 rule 5). Scoped when the caller hands a scope — the reader's
 * own grant, so a branch-scoped technician finds their branch — except a hand-over's box — and
 * unscoped when the caller has already bounded the population itself (IT's technicians are the IT
 * departments' people, whoever is asking; IT's hand-over recipients are the employed of every
 * branch, for whoever may hand something over, searched a few at a time). Fail-closed like every
 * lookup here: no HR, an empty page.
 */
export interface DirectoryEmployeeQuery {
  /** Free text over the code and the name, matched the way HR's own register matches it. */
  search?: string | undefined;
  /** `employed` — the four working statuses; `exited` — the leavers; `all` — both. */
  status: 'employed' | 'exited' | 'all';
  /** Any of these departments. Absent narrows nothing; EMPTY is nobody, never everybody. */
  departmentIds?: readonly string[] | undefined;
  branchId?: string | undefined;
  /**
   * The LISTS a register's own filter bar sends — any of these branches, jobs, qualifications or
   * military states. Each list is ORed within itself and ANDed with the others, which is what a
   * reader asking «المهندسين أو طنطا، وأدى الخدمة» means.
   *
   * `branchIds` sits beside the single `branchId` rather than replacing it: a dozen callers ask
   * about one branch, and widening their parameter would be a change to every one of them for no
   * gain. Both are applied when both are given.
   */
  branchIds?: readonly string[] | undefined;
  jobTitleIds?: readonly string[] | undefined;
  educationLevels?: readonly string[] | undefined;
  militaryStatuses?: readonly string[] | undefined;
  /**
   * WHEN THEY WERE TAKEN ON — a span over `hiredAt`, both bounds INCLUSIVE Cairo days
   * ('YYYY-MM-DD'), and either may stand alone.
   *
   * A RANGE where everything above is a list, because «تاريخ التعيين من / إلى» is one question
   * about a continuum, not a pick from a set: the days between the bounds are not values anybody
   * ticks. Strings rather than `Date`s on purpose — a day is what the asker means and what the
   * column prints, and the one place that turns a day into instants is the repository, so no
   * consumer has to rediscover that an inclusive end runs to that day's last moment.
   *
   * Absent narrows nothing. Unlike the lists here, an empty STRING is not «nobody»: it is a box
   * the reader has not filled in, so it is treated as absent.
   */
  hiredFrom?: string | undefined;
  hiredTo?: string | undefined;
  /** Exactly these people — a screen holding an id that wants the listing's facts for it. */
  employeeIds?: readonly string[] | undefined;
  sortBy?: 'name' | 'code' | undefined;
  sortDir?: 'asc' | 'desc' | undefined;
  scope?: ScopeSelector | undefined;
  /**
   * A person ANY of these selectors reaches — for a register several grants open, each with its
   * own reach (IT's people: the assets', the lines' or the consumables' read grant). The union is
   * exact: each selector is applied as the repository applies one, and their filters are OR-ed, so
   * no grant's reach is traded for another's. EMPTY is nobody, never everybody. Applied together
   * with `scope` when both are given.
   */
  anyOfScopes?: readonly ScopeSelector[] | undefined;
  page: number;
  pageSize: number;
}

/** A directory employee as a register lists them: the lookups' shape and three facts more. */
export interface DirectoryEmployeeListing extends DirectoryEmployee {
  /** The linked login (ADR-017) — what a ticket names a person by. Null until one is created. */
  userId: string | null;
  /** Always answered on a listing (the lookups' shape leaves it optional). */
  jobTitleId: string | null;
  /** When the current employment ended — null while employed. */
  exitedAt: Date | null;
}

type EmployeeSearchLookup = (
  query: DirectoryEmployeeQuery,
) => Promise<Paginated<DirectoryEmployeeListing>>;
let employeeSearchLookup: EmployeeSearchLookup | null = null;
export const registerEmployeeSearchLookup = (lookup: EmployeeSearchLookup): void => {
  employeeSearchLookup = lookup;
};

export const searchDirectoryEmployees = async (
  query: DirectoryEmployeeQuery,
): Promise<Paginated<DirectoryEmployeeListing>> => {
  const lookup = employeeSearchLookup;
  if (
    lookup === null ||
    query.departmentIds?.length === 0 ||
    query.employeeIds?.length === 0 ||
    query.anyOfScopes?.length === 0 ||
    query.branchIds?.length === 0 ||
    query.jobTitleIds?.length === 0 ||
    query.educationLevels?.length === 0 ||
    query.militaryStatuses?.length === 0
  ) {
    return {
      items: [],
      meta: { page: query.page, pageSize: query.pageSize, totalItems: 0, totalPages: 1 },
    };
  }
  return lookup(query);
};

export const getDirectoryEmployee = async (
  employeeId: string,
): Promise<DirectoryEmployee | null> =>
  employeeLookup === null ? null : employeeLookup(employeeId);

/**
 * What a register's filters may be set to — only the values its people actually hold.
 *
 * A filter offering a qualification nobody has is a filter whose every other pick empties the
 * table, and a reader learns to distrust it rather than to read it. So a consumer asks the
 * directory what is THERE, under its own scope, and offers that.
 *
 * DERIVED FROM EVERYBODY THE READER MAY SEE, not from the rows the current filters leave. Options
 * that shrank as filters were applied would mean a pick that vanishes while somebody is reading
 * it, and no way back to it except clearing the filter they just set.
 *
 * Ids, not names: the consumer already loads the organization catalogues to print these columns.
 */
export interface DirectoryEmployeeFacets {
  branchIds: string[];
  /** Every branch copy present — the consumer folds them to one name per company department. */
  departmentIds: string[];
  jobTitleIds: string[];
  educationLevels: string[];
  militaryStatuses: string[];
}

const EMPTY_FACETS: DirectoryEmployeeFacets = {
  branchIds: [],
  departmentIds: [],
  jobTitleIds: [],
  educationLevels: [],
  militaryStatuses: [],
};

type EmployeeFacetsLookup = (scope?: ScopeSelector) => Promise<DirectoryEmployeeFacets>;
let employeeFacetsLookup: EmployeeFacetsLookup | null = null;
export const registerEmployeeFacetsLookup = (lookup: EmployeeFacetsLookup): void => {
  employeeFacetsLookup = lookup;
};

/**
 * Fail-closed, like every other read on this seam: with nobody registered the consumer is handed
 * EMPTY LISTS, so its filter bar offers nothing rather than offering everything.
 */
export const getDirectoryEmployeeFacets = async (
  scope?: ScopeSelector,
): Promise<DirectoryEmployeeFacets> =>
  employeeFacetsLookup === null ? EMPTY_FACETS : employeeFacetsLookup(scope);

/**
 * What a document the employee SIGNS prints about them beyond the directory's shape.
 *
 * IT's custody acknowledgment reads «بطاقة رقم قومي … صادرة من قسم … – …»: the national ID, and
 * where in the company the person works. The section is one more placement fact; the national ID
 * is the reason this is a lookup of its own rather than two more fields on `DirectoryEmployee`.
 * That shape is read by every consumer of the directory, and a RAW national ID one careless
 * mapping away from a list DTO is what Security Architecture §3 forbids. Here it is asked for by
 * name, by the one consumer that prints it — which gates its egress behind a sensitive-data
 * grant of its own.
 */
export interface DirectoryIdentityFacts {
  /** As HR stores it — unmasked. The caller decides who may see it. */
  nationalId: string | null;
  sectionId: string | null;
  /**
   * THREE MORE FACTS A FORMAL DOCUMENT PRINTS — birth date, qualification, military status.
   *
   * They join the national ID here rather than `DirectoryEmployee` for the reason the national ID
   * is here at all: that shape is read by every consumer of the directory, and these three belong
   * on an identity page and a police letter, not on the roster a dispatch board pages through.
   * Security's «بيانات الموظف الرئيسية» prints all four together (security-module-design §2.1).
   *
   * OPTIONAL, like `DirectoryEmployee.jobTitleId`, so a source written before they existed — a
   * test double, a deployment mid-upgrade — reads as "HR did not answer" rather than failing to
   * compile. HR's registration always answers them.
   */
  birthDate?: Date | null;
  /** المؤهل العلمى — HR's `personal.education.level`. */
  educationLevel?: EducationLevel | null;
  /** الموقف التجنيدى — HR's `personal.military.status`. */
  militaryStatus?: MilitaryStatus | null;
  /**
   * THREE MORE, for the same reason and by the same rule (SEC-2b, design §4.1).
   *
   * The relatives form prints a man's place of birth, his marital status and where he lives NOW,
   * beside the four facts above. All three are HR's and all three are already on the employee
   * record, so the form reads them rather than asking a clerk to type them again — which would
   * be a second copy that drifts, and the drift would surface as a police form disagreeing with
   * the employee record about somebody's identity-card number.
   *
   * `currentAddress` is HR's `currentAddress` ALONE. `DirectoryEmployee.address` collapses the
   * official and the current one into the string every register prints; this form has a cell for
   * each, so it needs them apart.
   */
  placeOfBirth?: string | null;
  currentAddress?: string | null;
  maritalStatus?: MaritalStatus | null;
}

type IdentityFactsLookup = (employeeId: string) => Promise<DirectoryIdentityFacts | null>;
/**
 * The batch shape, for LIST reads (SEC-1) — one query per page instead of one per row, exactly as
 * `EmployeeBatchLookup` is to `EmployeeLookup`. Security's «بيانات الموظف الرئيسية» prints four
 * identity facts on every row of a paged register; resolving them through the single lookup would
 * issue an N+1 the moment somebody paged it. Missing ids are simply absent from the map.
 */
type IdentityFactsBatchLookup = (
  employeeIds: readonly string[],
) => Promise<Map<string, DirectoryIdentityFacts>>;
let identityFactsLookup: IdentityFactsLookup | null = null;
let identityFactsBatchLookup: IdentityFactsBatchLookup | null = null;

/**
 * The identity-facts provider: the one-person lookup and, optionally, its batched twin. One
 * registration sets BOTH (the last wins), so a test that installs a fake single lookup is never
 * shadowed by the real batch one — the posture `registerLeaveLookup` already takes.
 */
export const registerIdentityFactsLookup = (
  lookup: IdentityFactsLookup,
  batch?: IdentityFactsBatchLookup,
): void => {
  identityFactsLookup = lookup;
  identityFactsBatchLookup = batch ?? null;
};

/** Null when HR is absent or does not know the person — the document then leaves the lines blank. */
export const getDirectoryIdentityFacts = async (
  employeeId: string,
): Promise<DirectoryIdentityFacts | null> =>
  identityFactsLookup === null ? null : identityFactsLookup(employeeId);

/**
 * The identity facts for many people at once — id → facts, people HR cannot answer for omitted.
 *
 * Falls back to the single lookup, concurrently, when no batch provider is registered: a consumer
 * written against this never has to know which registration a deployment made. An EMPTY map when
 * neither is registered, which is the fail-closed answer every lookup here gives.
 */
export const getDirectoryIdentityFactsBatch = async (
  employeeIds: readonly string[],
): Promise<Map<string, DirectoryIdentityFacts>> => {
  if (employeeIds.length === 0) return new Map();
  if (identityFactsBatchLookup !== null) return identityFactsBatchLookup([...employeeIds]);
  const single = identityFactsLookup;
  if (single === null) return new Map();
  const facts = await Promise.all(employeeIds.map((id) => single(id)));
  return new Map(
    employeeIds.flatMap((id, index) => {
      const fact = facts[index];
      return fact === null || fact === undefined ? [] : [[id, fact] as const];
    }),
  );
};

/**
 * Display names for many employees at once — id → employee, missing ids omitted.
 *
 * Unregistered returns an EMPTY MAP rather than throwing, which is the same fail-closed posture as
 * the single lookup: a deployment with no employee source shows ids, and shows them honestly.
 */
export const getDirectoryEmployees = async (
  employeeIds: readonly string[],
): Promise<Map<string, DirectoryEmployee>> =>
  employeeBatchLookup === null ? new Map() : employeeBatchLookup(employeeIds);

/**
 * Everyone employed in these departments, or `[]` when HR is absent.
 *
 * Fail-closed like the single lookup, and for the same reason: a deployment with no employee
 * source cannot answer who is in a department, and inventing an empty answer is honest where
 * inventing a populated one would not be. An EMPTY `departmentIds` also answers `[]` — "nobody
 * asked about any department" is not "everybody".
 */
export const listDirectoryEmployeesByDepartment = async (
  departmentIds: readonly string[],
): Promise<DirectoryEmployee[]> =>
  employeesByDepartmentLookup === null || departmentIds.length === 0
    ? []
    : employeesByDepartmentLookup([...departmentIds]);

/**
 * Everyone employed in these job titles, or EMPTY when none is asked for or HR is not registered.
 *
 * Empty on an empty list is the honest answer and not a shortcut: "nobody holds none of the seats"
 * is true, and it is also what keeps a caller that has resolved no driving titles from accidentally
 * asking for the whole company.
 */
export const listDirectoryEmployeesByJobTitles = async (
  jobTitleIds: readonly string[],
  options: JobTitlesLookupOptions = {},
): Promise<DirectoryEmployee[]> =>
  employeesByJobTitlesLookup === null || jobTitleIds.length === 0
    ? []
    : employeesByJobTitlesLookup([...jobTitleIds], options);

/**
 * The employee behind a login, or null when the account is not linked to one.
 *
 * Fail-closed like `getDirectoryEmployee`: with no HR registered, a self-service surface can
 * identify nobody and therefore authorizes nobody — which is the safe direction for a screen whose
 * whole authorization model is "you may see your own work and only your own".
 */
export const getSelfDirectoryEmployee = async (
  userId: string,
): Promise<DirectoryEmployee | null> =>
  selfEmployeeLookup === null ? null : selfEmployeeLookup(userId);

/**
 * AN EMPLOYEE'S PHOTO — the bytes HR keeps, for another module's screen that shows faces.
 *
 * IT's employee tasks put each person's photo in their round icon (it-employee-tasks design
 * §13.2). HR keeps the photos and IT may not import HR, so HR registers the reader here and IT asks
 * the platform. A SYSTEM read: the consumer has already decided that its reader may see this person
 * on its own page, so the reader applies no caller scope. It answers the bytes and what they are,
 * or null when there is no such employee or no photo. Fail-closed like every lookup here: nothing
 * registered, no photo.
 */
export interface DirectoryEmployeePhoto {
  buffer: Buffer;
  mimeType: string;
}
type EmployeePhotoReader = (employeeId: string) => Promise<DirectoryEmployeePhoto | null>;
let employeePhotoReader: EmployeePhotoReader | null = null;
export const registerEmployeePhotoReader = (reader: EmployeePhotoReader): void => {
  employeePhotoReader = reader;
};
export const readEmployeePhoto = async (
  employeeId: string,
): Promise<DirectoryEmployeePhoto | null> =>
  employeePhotoReader === null ? null : employeePhotoReader(employeeId);

/**
 * A day's attendance for a set of employees, or an EMPTY map when no attendance source is
 * registered.
 *
 * Empty rather than throwing, and empty rather than fabricating "present": every consumer of this
 * is a read-only overlay, so a deployment without attendance degrades to showing nothing known —
 * which is honest — instead of degrading to showing everyone as fine, which is not.
 */
export const getDirectoryAttendanceDay = async (
  employeeIds: string[],
  date: Date,
): Promise<Map<string, DirectoryAttendanceDay>> =>
  attendanceDayLookup === null || employeeIds.length === 0
    ? new Map()
    : attendanceDayLookup(employeeIds, date);

/** True when an APPROVED or ACTIVE leave covers the date — pending requests are not yet facts. */
export const isOnApprovedLeave = async (employeeId: string, date: Date): Promise<boolean> =>
  leaveLookup === null ? false : leaveLookup(employeeId, date);

/**
 * Of these employees, the ones an APPROVED or ACTIVE leave covers on the date — one read for the
 * whole list when the provider registered a batch lookup (a roster asks it for every seat-holder on
 * every board read), else the single lookup per person, concurrently.
 */
export const approvedLeaveEmployeeIds = async (
  employeeIds: readonly string[],
  date: Date,
): Promise<Set<string>> => {
  if (employeeIds.length === 0) return new Set();
  if (leaveBatchLookup !== null) return leaveBatchLookup([...employeeIds], date);
  const single = leaveLookup;
  if (single === null) return new Set();
  const covered = await Promise.all(employeeIds.map((id) => single(id, date)));
  return new Set(employeeIds.filter((_, index) => covered[index] === true));
};

/**
 * THE WEAPON LICENCE — a fact about an employee that SECURITY owns, not HR (ADR-042).
 *
 * Every entry above is HR answering about its own employee. This one is the seam working the other
 * way: the Security module registers the lookup, and HR's contract template — which prints
 * «تاريخ انتهاء رخصة السلاح» on a guard's contract — reads it. Neither imports the other, which is
 * the whole point of this file, and it is why the decision to move the data out of the employee
 * record was affordable at all.
 *
 * A person may hold MORE THAN ONE licence (a company weapon handed back and a personal licence of
 * their own are two rows). What a consumer printing one line wants is the live one, and
 * `liveWeaponLicence` in the Security module is the single place that choice is made — not here,
 * because it is a rule about licences and this file knows nothing about them.
 */
type WeaponLicenceLookup = (employeeId: string) => Promise<WeaponLicenceFacts | null>;
/** The batch shape, for a register printing a licence on every row. Missing ids are absent. */
type WeaponLicenceBatchLookup = (
  employeeIds: readonly string[],
) => Promise<Map<string, WeaponLicenceFacts>>;
let weaponLicenceLookup: WeaponLicenceLookup | null = null;
let weaponLicenceBatchLookup: WeaponLicenceBatchLookup | null = null;

/**
 * The weapon-licence provider: the one-person lookup and, optionally, its batched twin. One
 * registration sets BOTH (the last wins) — the posture `registerLeaveLookup` and
 * `registerIdentityFactsLookup` already take, so a test installing a fake single lookup is never
 * shadowed by the real batch one.
 */
export const registerWeaponLicenceLookup = (
  lookup: WeaponLicenceLookup,
  batch?: WeaponLicenceBatchLookup,
): void => {
  weaponLicenceLookup = lookup;
  weaponLicenceBatchLookup = batch ?? null;
};

/**
 * This employee's live weapon licence, or null.
 *
 * NULL IS THREE ANSWERS AT ONCE, and every consumer must treat them the same way: Security is not
 * deployed, Security holds no licence for this person, or the licence it holds has no expiry. All
 * three mean "there is nothing to print", and a contract that printed a guess instead would be a
 * signed document with an invented date on it. Fail-closed, like every lookup in this file.
 */
export const getWeaponLicenceFacts = async (
  employeeId: string,
): Promise<WeaponLicenceFacts | null> =>
  weaponLicenceLookup === null ? null : weaponLicenceLookup(employeeId);

/**
 * The live licence for many people at once — id → facts, people with none omitted.
 *
 * Falls back to the single lookup, concurrently, when no batch provider is registered, and answers
 * an EMPTY map when neither is: the same shape `getDirectoryIdentityFactsBatch` takes, so a
 * consumer never has to know which registration a deployment made.
 */
export const getWeaponLicenceFactsBatch = async (
  employeeIds: readonly string[],
): Promise<Map<string, WeaponLicenceFacts>> => {
  if (employeeIds.length === 0) return new Map();
  if (weaponLicenceBatchLookup !== null) return weaponLicenceBatchLookup([...employeeIds]);
  const single = weaponLicenceLookup;
  if (single === null) return new Map();
  const facts = await Promise.all(employeeIds.map((id) => single(id)));
  return new Map(
    employeeIds.flatMap((id, index) => {
      const fact = facts[index];
      return fact === null || fact === undefined ? [] : [[id, fact] as const];
    }),
  );
};

// ── The practising licence «مزاولة المهنة» (SEC-4b) ─────────────────────────────────────────────
//
// The weapon seam's twin, and registered the same way. Operations' crew board carries «مزاولة
// المهنة» and «مزاولة مؤقتة» as flags somebody had to keep true; from SEC-4b they are read from
// the Security module's register through here, so the board cannot disagree with it.
//
// The facts, never the booleans: Operations' two questions are derived from the stage, the kind
// and the expiry (the contract's `PractisingLicenceFacts` says why).
type PractisingLicenceLookup = (employeeId: string) => Promise<PractisingLicenceFacts | null>;
type PractisingLicenceBatchLookup = (
  employeeIds: readonly string[],
) => Promise<Map<string, PractisingLicenceFacts>>;
let practisingLicenceLookup: PractisingLicenceLookup | null = null;
let practisingLicenceBatchLookup: PractisingLicenceBatchLookup | null = null;

/**
 * The practising-licence provider: the one-person lookup and, optionally, its batched twin. One
 * registration sets BOTH (the last wins) — the posture every registration in this file takes, so
 * a test installing a fake single lookup is never shadowed by the real batch one.
 */
export const registerPractisingLicenceLookup = (
  lookup: PractisingLicenceLookup,
  batch?: PractisingLicenceBatchLookup,
): void => {
  practisingLicenceLookup = lookup;
  practisingLicenceBatchLookup = batch ?? null;
};

/**
 * This employee's live practising-licence cycle, or null.
 *
 * NULL IS THREE ANSWERS AT ONCE, and every consumer must treat them the same way: Security is not
 * deployed, it holds no cycle for this person, or the cycle it holds is over. All three mean
 * «nothing to say», and a flag about who may legally guard money fails closed.
 */
export const getPractisingLicenceFacts = async (
  employeeId: string,
): Promise<PractisingLicenceFacts | null> =>
  practisingLicenceLookup === null ? null : practisingLicenceLookup(employeeId);

/**
 * The live cycle for many people at once — id → facts, people with none omitted.
 *
 * Falls back to the single lookup, concurrently, when no batch provider is registered, and answers
 * an EMPTY map when neither is: the same shape every batch read here takes, so a consumer never
 * has to know which registration a deployment made.
 */
export const getPractisingLicenceFactsBatch = async (
  employeeIds: readonly string[],
): Promise<Map<string, PractisingLicenceFacts>> => {
  if (employeeIds.length === 0) return new Map();
  if (practisingLicenceBatchLookup !== null) return practisingLicenceBatchLookup([...employeeIds]);
  const single = practisingLicenceLookup;
  if (single === null) return new Map();
  const facts = await Promise.all(employeeIds.map((id) => single(id)));
  return new Map(
    employeeIds.flatMap((id, index) => {
      const fact = facts[index];
      return fact === null || fact === undefined ? [] : [[id, fact] as const];
    }),
  );
};

export {
  clearEmployeeDocumentsProvider,
  getEmployeeDocuments,
  hasEmployeeDocumentsProvider,
  registerEmployeeDocumentsProvider,
  uploadEmployeeDocument,
  type EmployeeDocumentItem,
  type EmployeeDocumentSet,
  type EmployeeDocumentUpload,
  type EmployeeDocumentsProvider,
} from './employee-documents';
export { directoryProfileService } from './directory-profile.service';
export { buildDirectoryRouter } from './directory.routes';
