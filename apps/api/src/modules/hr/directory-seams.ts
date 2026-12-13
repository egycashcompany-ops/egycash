// HR side of the employee-directory seam (platform/directory): the platform cannot import HR,
// so the employee lookup and the leave lookup register here at module load — the same pattern
// as `identity-seams`. Consumers today: Fleet (driver = employee + fleet-owned profile, design
// §9.1; availability reads approved/active leave when `fleet.availability.useHrLeave` is on).
// OP-6 adds the SELF lookup — "which employee is this login?" — which the captain-mobile read
// surface uses so a captain's identity comes from the token, never from a client-supplied id.
import { Types } from 'mongoose';
import { type EducationLevel, type MaritalStatus, type MilitaryStatus } from '@ecms/contracts';
import {
  type DirectoryEmployee,
  type DirectoryEmployeeListing,
  type DirectoryIdentityFacts,
  registerAttendanceDayLookup,
  registerDirectoryNameSource,
  registerEmployeeBatchLookup,
  registerEmployeeByCodeLookup,
  registerEmployeeLookup,
  registerEmployeeFacetsLookup,
  registerEmployeePhotoReader,
  registerEmployeeSearchLookup,
  registerEmployeesByDepartmentLookup,
  registerEmployeesByJobTitlesLookup,
  registerEmployeesByNamesLookup,
  registerIdentityFactsLookup,
  registerLeaveLookup,
  registerSelfEmployeeLookup,
} from '../../platform/directory';
import { employeeRepository } from './employee-management/employees/employee.repository';
import { EmployeeModel, type EmployeeDoc } from './employee-management/employees/employee.model';
import { matchEmployeesByName } from './employee-management/employees/employee-name-match';
import { employeeService } from './employee-management/employees/employee.service';
import { LeaveRequestModel } from './leave-management/leave-requests/leave-request.model';
import { AttendanceDayModel } from './attendance/day-records/day-record.model';

/**
 * «line1، city» — the one way an address becomes a line on this seam.
 *
 * Shared by the lookup's `address` and, from SEC-2b, the identity facts' `currentAddress`. One
 * helper rather than two spellings of the same join: a register printing «المهندسين، الجيزة» and
 * a police form printing «المهندسين الجيزة» for the same man is the drift this avoids.
 */
const joinAddress = (
  address: { line1?: string | null; city?: string | null } | null | undefined,
): string | null =>
  address == null
    ? null
    : [address.line1, address.city].filter((part) => part != null && part !== '').join('، ') ||
      null;

/**
 * ONE employee, as the platform sees them — the shape every registration below hands back.
 *
 * It used to be written out five times, which is five places for the seam's shape to drift and
 * five to edit when it grows. It grew (phone, governorate, hire date — the columns Fleet's
 * drivers registry sorts by), so it is one function now.
 *
 * The ADDRESS follows the same precedence the screens use: the official address first, the
 * current one behind it. Both may be absent, and then the governorate is `null` rather than a
 * guess — a driver with no address on file is not from Cairo.
 */
const toDirectoryEmployee = (employee: {
  _id: unknown;
  code: string;
  status: 'probation' | 'active' | 'onLeave' | 'suspended' | 'exited';
  branchId: unknown;
  departmentId: unknown;
  hiredAt?: Date | null;
  employment?: { jobTitleId?: unknown } | null;
  personal: {
    fullNameAr: string;
    contact?: { primaryPhone?: string | null } | null;
    officialAddress?: {
      governorate?: string | null;
      line1?: string | null;
      city?: string | null;
    } | null;
    currentAddress?: {
      governorate?: string | null;
      line1?: string | null;
      city?: string | null;
    } | null;
  };
}): DirectoryEmployee => {
  const address = employee.personal.officialAddress ?? employee.personal.currentAddress ?? null;
  return {
    employeeId: String(employee._id),
    code: employee.code,
    fullNameAr: employee.personal.fullNameAr,
    status: employee.status,
    branchId: String(employee.branchId),
    departmentId: String(employee.departmentId),
    phone: employee.personal.contact?.primaryPhone ?? null,
    governorate: address?.governorate ?? null,
    hiredAt: employee.hiredAt ?? null,
    // The seat, as an id — Operations' crew roster prints «الوظيفة» from it (Round 19), naming it
    // from the organization catalogue. `== null`: a projection that missed it reads as no seat.
    jobTitleId:
      employee.employment?.jobTitleId == null ? null : String(employee.employment.jobTitleId),
    // The same two parts the drivers registry has always printed, joined the same way. Joined
    // HERE rather than on the screen so the one seam answers with the one string — the registry
    // and the sheet exported from it were already sharing a helper to avoid exactly that drift.
    address: joinAddress(address),
  };
};

/**
 * The same person as a FORMAL DOCUMENT prints them — `DirectoryIdentityFacts`.
 *
 * One function for the same reason `toDirectoryEmployee` is one: the single lookup and its
 * batched twin hand back the same shape, and two spellings of it is one place for them to drift.
 * Written against the projection `IDENTITY_FACT_FIELDS` selects, so every field it reads is
 * optional — a projected document simply has no other key.
 */
const toIdentityFacts = (employee: {
  sectionId?: unknown;
  personal: {
    nationalId?: string | null;
    birthDate?: Date | null;
    placeOfBirth?: string | null;
    maritalStatus?: MaritalStatus | null;
    currentAddress?: { line1?: string | null; city?: string | null } | null;
    education?: { level?: EducationLevel } | null;
    military?: { status?: MilitaryStatus } | null;
  };
}): DirectoryIdentityFacts => ({
  nationalId: employee.personal.nationalId ?? null,
  sectionId: employee.sectionId == null ? null : String(employee.sectionId),
  birthDate: employee.personal.birthDate ?? null,
  educationLevel: employee.personal.education?.level ?? null,
  militaryStatus: employee.personal.military?.status ?? null,
  // SEC-2b — the three the relatives form prints. `currentAddress` is joined the same way
  // `toDirectoryEmployee` joins an address, but from the CURRENT one alone: that function picks
  // the official address first and this form has a cell for each.
  placeOfBirth: employee.personal.placeOfBirth ?? null,
  currentAddress: joinAddress(employee.personal.currentAddress),
  maritalStatus: employee.personal.maritalStatus ?? null,
});

/**
 * The same person as a REGISTER lists them — the three facts a register prints beyond the lookup's
 * shape. `exitedAt` is read only for someone who HAS left: a rehire starts a new employment, and
 * the date the previous one ended is not when this one did.
 */
const toDirectoryListing = (employee: EmployeeDoc): DirectoryEmployeeListing => ({
  ...toDirectoryEmployee(employee),
  // `== null`: a record filed before the login link existed carries no `userId` at all, and a
  // lean read hands back `undefined` rather than the schema's null default.
  userId: employee.userId == null ? null : String(employee.userId),
  jobTitleId: String(employee.employment.jobTitleId),
  exitedAt: employee.status === 'exited' ? (employee.exit?.effectiveDate ?? null) : null,
});

export const registerHrDirectorySeams = (): void => {
  registerEmployeeLookup(async (employeeId) => {
    const employee = await employeeRepository.findById(employeeId);
    if (employee === null) return null;
    return toDirectoryEmployee(employee);
  });

  // The first LIST on this seam: "who is in this part of the company". Operations' crew roster is
  // the org chart rather than a list it keeps, so it has to be able to ask.
  registerEmployeesByDepartmentLookup(async (departmentIds) => {
    const employees = await employeeRepository.listByDepartmentsSystem(departmentIds);
    return employees.map(toDirectoryEmployee);
  });

  // The same LIST question along the other axis: "who holds these seats". Fleet's drivers registry
  // is every employee whose job title requires a driving test, so the roster is the org chart
  // rather than a list Fleet keeps and has to remember to update.
  registerEmployeesByJobTitlesLookup(async (jobTitleIds, options) => {
    // `includeExited`: the same seats, with the people who have since left — a screen that
    // records history (a fine from last year) still has to be able to name them.
    const employees =
      options?.includeExited === true
        ? await employeeRepository.listByJobTitlesAnyStatusSystem(jobTitleIds)
        : await employeeRepository.listByJobTitlesSystem(jobTitleIds);
    return employees.map(toDirectoryEmployee);
  });

  // By code — «which employee is 0910026?» — for a consumer holding a file named for a person.
  registerEmployeeByCodeLookup(async (code) => {
    const employee = await employeeRepository.findByCodeSystem(code);
    if (employee === null) return null;
    return toDirectoryEmployee(employee);
  });

  // By NAME — «which employee is «مصطفى رسلان محمود رسلان»?» — for the go-live step bringing the
  // old fleet book across, where a driver is a spelling and nothing else. HR's rule
  // (`employee-name-match.ts`) answers with candidates; the consumer takes one, reports none or
  // several. Any status: a driver who has left still drove last year.
  registerEmployeesByNamesLookup(async (names) => {
    const employees = await employeeRepository.listAllForNameMatchSystem();
    const matched = matchEmployeesByName(
      names,
      employees.map((employee) => ({ name: employee.personal.fullNameAr, employee })),
    );
    return new Map(
      [...matched].map(([name, candidates]) => [
        name,
        candidates.map((candidate) => toDirectoryEmployee(candidate.employee)),
      ]),
    );
  });

  // What a document the employee signs prints about them: the national ID — raw, for the one
  // consumer that prints it and gates who sees it (IT's custody acknowledgment) — and the section.
  // Since SEC-1, three more of the same kind: the birth date, the qualification and the military
  // status, which Security's «بيانات الموظف الرئيسية» prints beside the national ID and the
  // professional-licence letters print on a police form. Read-only and additive, like everything
  // else on this seam — it answers a question and grants nothing.
  registerIdentityFactsLookup(
    async (employeeId) => {
      const employee = await employeeRepository.findById(employeeId);
      return employee === null ? null : toIdentityFacts(employee);
    },
    // The batched twin, for a register that prints these on every row of a page (SEC-1).
    async (employeeIds) => {
      const docs = await employeeRepository.findIdentityFactsByIdsSystem([...new Set(employeeIds)]);
      return new Map(docs.map((employee) => [String(employee._id), toIdentityFacts(employee)]));
    },
  );

  registerSelfEmployeeLookup(async (userId) => {
    const employee = await employeeRepository.findByUserIdSystem(userId);
    if (employee === null) return null;
    return toDirectoryEmployee(employee);
  });

  // The PHOTO — the bytes HR keeps, for another module's screen that shows faces: IT's employee
  // tasks put each person's photo in their round icon (it-employee-tasks design §13.2). A system
  // read under HR's own photo rules (`readPhotoForDirectory`); null when there is no photo.
  registerEmployeePhotoReader(async (employeeId) => {
    const photo = await employeeService.readPhotoForDirectory(employeeId);
    return photo === null ? null : { buffer: photo.buffer, mimeType: photo.mime };
  });

  // B5 adds the ATTENDANCE-DAY lookup. Read-only and batch: the Operations crew board shows a
  // day's attendance beside the roster, and attendance is NOT an eligibility gate there (legacy
  // never queried absence for the cash-transfer department at all — discovery §10.2), so this
  // seam deliberately answers a question and grants nothing. (Round 22: the owner made absence a
  // rule on the crew board — that rule is Operations', asked of this answer; the seam still
  // decides nothing.)
  registerAttendanceDayLookup(async (employeeIds, date) => {
    const rows = await AttendanceDayModel.find({
      employeeId: { $in: employeeIds },
      workDate: date,
      isDeleted: false,
    })
      .lean()
      .exec();
    return new Map(
      rows.map((row) => [
        String(row.employeeId),
        {
          employeeId: String(row.employeeId),
          status: row.status,
          onLeave: row.status === 'onLeave',
        },
      ]),
    );
  });

  // The directory as a REGISTER — searched and paged, for the consumer that has to FIND people
  // rather than resolve ids it already holds: IT names any employee in the company as a custody
  // holder, and lists them on its own employees screen, leavers included.
  registerEmployeeSearchLookup(async (query) => {
    const page = await employeeRepository.searchDirectory(query);
    return { items: page.items.map(toDirectoryListing), meta: page.meta };
  });

  // SEC-1b's filter bar — what its lists may be set to, which is whatever the people in scope
  // actually hold. HR answers it because HR owns the collection: one `$facet` over the same
  // matched set the register pages through, so the options and the rows cannot disagree about who
  // is in view.
  registerEmployeeFacetsLookup(async (scope) => employeeRepository.directoryFacets(scope));

  // IT-6 — the same fact, in bulk, for list screens. One `$in` per page rather than one query
  // per row; the shape is the single lookup's, so a consumer reads one type either way.
  registerEmployeeBatchLookup(async (employeeIds) => {
    const docs = await employeeRepository.findDirectoryByIdsSystem([...new Set(employeeIds)]);
    return new Map(docs.map((employee) => [String(employee._id), toDirectoryEmployee(employee)]));
  });

  // WHERE the names live, for a consumer that has to ORDER by one. HR declares the join; Fleet
  // performs it through the platform, never spelling this collection itself — see
  // `DirectoryNameSource`. The Arabic name, because that is the one every screen prints.
  registerDirectoryNameSource({
    collection: EmployeeModel.collection.name,
    nameField: 'personal.fullNameAr',
  });

  // approved/active only — a pending request is not yet a fact a roster may plan around.
  const covering = (date: Date) => ({
    status: { $in: ['approved', 'active'] as const },
    startDate: { $lte: date },
    endDate: { $gte: date },
  });
  registerLeaveLookup(
    async (employeeId, date) =>
      (await LeaveRequestModel.exists({ employeeId, ...covering(date) })) !== null,
    // The batched twin: one `distinct` for a whole roster instead of one `exists` per person.
    async (employeeIds, date) => {
      const ids = employeeIds.filter((id) => Types.ObjectId.isValid(id));
      if (ids.length === 0) return new Set();
      const onLeave = await LeaveRequestModel.distinct('employeeId', {
        employeeId: { $in: ids.map((id) => new Types.ObjectId(id)) },
        ...covering(date),
      }).exec();
      return new Set(onLeave.map((id) => String(id)));
    },
  );
};
