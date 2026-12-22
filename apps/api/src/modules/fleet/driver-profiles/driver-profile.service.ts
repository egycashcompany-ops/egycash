// Driver profiles (fleet design §2.3, FR-11). Creation validates the employee through the
// platform directory seam — Fleet never imports HR — and refuses an exited employee: a profile
// is an operational capability, and you cannot enroll someone who is no longer employed.
// No domain events: the frozen surface (§8) has none for profiles; enrollment is configuration.
import {
  FLEET_DASHBOARD_LICENCE_MONTHS,
  FLEET_LICENCE_GREY_DAYS,
  FleetEvents,
  addDaysYmd,
  calendarDayBounds,
  licenceWindows,
  parseFleetSort,
  ymdOf,
  type CreateFleetDriverProfile,
  type FleetCatalogKind,
  type ListFleetDriversQuery,
  type Paginated,
  type SetFleetDriverLicenseExpiry,
  type UpdateFleetDriverProfile,
} from '@ecms/contracts';
import { Types, type QueryFilter } from 'mongoose';
import {
  ConflictError,
  NotFoundError,
  StaleDocumentError,
  ValidationError,
} from '../../../shared/errors';
import { type AuthContext } from '../../../shared/types';
import {
  assertDriverInReach,
  branchInReach,
  driverInReach,
  type FleetBranches,
} from '../fleet-reach';
import { auditService } from '../../../platform/audit';
import {
  getDirectoryEmployee,
  listDirectoryEmployeesByJobTitles,
} from '../../../platform/directory';
import { jobTitleRepository } from '../../../platform/organization';
import { emit } from '../../../platform/kernel/event-bus';
import { fileService, type FileDoc, type UploadedBinary } from '../../../platform/files';
import { diffChanges } from '../../../shared/utils/diff';
import { fleetCatalogItemRepository } from '../catalogs/catalog-item.repository';
import { licenceWriteContext, resolveDriverDocsCategoryId } from './driver-files';
import { fleetDriverProfileRepository } from './driver-profile.repository';
import {
  matchesFleetFilters,
  matchesRosterBranch,
  sortDriverRows,
  type DriverProfileFacts,
} from './driver-roster';
import { drivingSeatEmployeeIds, drivingSeatRoster } from './driving-seat-roster';
import { DRIVER_PROFILE_KIND, type FleetDriverProfileDoc } from './driver-profile.model';

/**
 * What the fleet dashboard reads off the drivers registry (R-08, R-10) — counts only, each one the
 * `totalItems` of a `/fleet/drivers` link (see `registryDigest`).
 */
export interface FleetDriverRegistryDigest {
  /** Everyone in a driving seat (in the HR branch, when one is named) — `?branch=`'s total. */
  total: number;
  licence: {
    /** Expiry on or before today (Q-02: expired ON the expiry day). */
    expired: number;
    /** today < expiry ≤ today + warnDays. */
    expiring: number;
    /** today + warnDays < expiry ≤ today + 60 (0 when warnDays ≥ 60). */
    soon: number;
    /** A profile on file whose licence expiry nobody recorded — «بلا تاريخ». */
    notRecorded: number;
    /** A seat-holder with no profile at all — «غير مسجّلين» (no list parameter: named exception). */
    unregistered: number;
    /**
     * The files by the Cairo month their licence expires, `FLEET_DASHBOARD_LICENCE_MONTHS` months
     * from today's (key 'YYYY-MM', zeros kept, this month first) — each the total of
     * `?licExpFrom=<its first day>&licExpBefore=<its last day>`, suspended files included.
     */
    months: { key: string; count: number }[];
    /**
     * «أقرب رخص السائقين»: the files whose licence runs out on or before today + 60 (the expired
     * included), the longest-expired first (then by employee), at most `nearestLimit` of them;
     * `total` = `?licExpBefore=<today + 60>`'s total = expired + expiring + soon (suspended
     * included) while `warnDays` ≤ 60.
     */
    nearest: { rows: FleetDriverLicenceRow[]; total: number };
  };
  /**
   * `drivers` = the catalog alone (`?specializationId=`'s total, the screen's «التخصص»); `legacy` =
   * the profiles only the old «التخصص» enum classifies — a figure APART, never inside `drivers`.
   */
  cash: { drivers: number; legacy: number };
  atm: { drivers: number; legacy: number };
}

/** One file of «أقرب رخص السائقين» — the dashboard names the driver from `/fleet/people`. */
export interface FleetDriverLicenceRow {
  profileId: string;
  employeeId: string;
  /** The expiry's day, 'YYYY-MM-DD'. */
  expiresAt: string;
  /** The licence type, by catalog id — the caller names it; `null` when none was chosen. */
  licenceTypeId: string | null;
  /** `false`: the file is suspended («الملف موقوف»). */
  active: boolean;
}

/** 'YYYY-MM' → its first and last calendar day, 'YYYY-MM-DD'. */
const monthDays = (key: string): { first: string; last: string } => {
  const year = Number(key.slice(0, 4));
  const month = Number(key.slice(5, 7));
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return { first: `${key}-01`, last: `${key}-${String(lastDay).padStart(2, '0')}` };
};

/** `count` month keys ('YYYY-MM') from the month of `ymd`, in order. */
export const monthKeysFrom = (ymd: string, count: number): string[] => {
  const year = Number(ymd.slice(0, 4));
  const month = Number(ymd.slice(5, 7)) - 1;
  return Array.from({ length: count }, (_, i) => {
    const at = new Date(Date.UTC(year, month + i, 1));
    return `${String(at.getUTCFullYear()).padStart(4, '0')}-${String(at.getUTCMonth() + 1).padStart(2, '0')}`;
  });
};

/** The legacy enum's reading of a profile nobody re-classified — `both` counts on both sides. */
const legacyKinds = (profile: DriverProfileFacts): { cash: boolean; atm: boolean } => {
  if (profile.specializationId != null) return { cash: false, atm: false };
  return {
    cash: profile.specialization === 'cashTransport' || profile.specialization === 'both',
    atm: profile.specialization === 'atm' || profile.specialization === 'both',
  };
};

const entityRef = (id: string) => ({
  moduleId: 'fleet',
  entityType: 'driverProfile',
  entityId: id,
});

const ref = (id: Types.ObjectId | null | undefined): string | null =>
  id == null ? null : String(id);

const snapshot = (doc: FleetDriverProfileDoc) => ({
  employeeId: String(doc.employeeId),
  licenseNumber: doc.licenseNumber,
  licenseExpiresAt: doc.licenseExpiresAt,
  jobId: ref(doc.jobId),
  specializationId: ref(doc.specializationId),
  licenseTypeId: ref(doc.licenseTypeId),
  specialization: doc.specialization,
  area: doc.area,
  isActive: doc.isActive,
  // `== null` covers both "no scan" (null) and "row predates the field" (absent from the BSON).
  licenseImage: doc.licenseImage == null ? null : String(doc.licenseImage.fileId),
});

/** Case-insensitive substring match with the user's input treated as text, not as a pattern. */
const rx = (term: string): RegExp => new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');

/**
 * The three «الوظيفة / التخصص / الرخصة» references, checked before they are stored.
 *
 * The dropdowns already offer one kind's active rows each, so this can only fire on a request the
 * screen did not compose — but that is exactly the request worth refusing. Storing a `sparePart`
 * id in `jobId` would leave a profile whose grade column renders a dash forever, with nothing
 * anywhere saying why, and the FIX would be a data repair rather than an edit.
 *
 * `null` clears the reference and is always allowed: «not classified yet» is the state every
 * profile starts in, and un-saying a wrong grade must not need a right one.
 */
const assertCatalogRef = async (
  field: string,
  kind: FleetCatalogKind,
  id: string | null | undefined,
): Promise<Types.ObjectId | null> => {
  if (id === undefined || id === null) return null;
  const item = await fleetCatalogItemRepository.findActiveOfKind(id, kind);
  if (item === null) {
    throw new ValidationError([
      { field: `body.${field}`, code: 'UNKNOWN', message: `no active ${kind} with this id` },
    ]);
  }
  return item._id as Types.ObjectId;
};

class FleetDriverProfileService {
  /**
   * What a new driver file asks, whoever opens it: the driver inside the reach, a known employee
   * (400, `field` names where the id came from), still employed (409), and no file yet (409).
   */
  private async assertEnrollable(
    employeeId: string,
    reach: FleetBranches,
    field: string,
  ): Promise<void> {
    // A3 — a driver of another branch is not one this writer may open a file for: 404, as a profile
    // outside the reach answers — asked FIRST, so to a branch writer an id of another branch and an
    // id nobody has answer alike (an organization-wide writer still hears «employee not found»).
    await assertDriverInReach(reach, employeeId);
    const employee = await getDirectoryEmployee(employeeId);
    if (employee === null) {
      throw new ValidationError([{ field, code: 'UNKNOWN', message: 'employee not found' }]);
    }
    if (employee.status === 'exited') {
      throw new ConflictError('an exited employee cannot be enrolled as a driver');
    }
    const existing = await fleetDriverProfileRepository.findDriverByEmployeeId(employeeId);
    if (existing !== null) {
      throw new ConflictError(`employee ${employee.code} already has a driver profile`);
    }
  }

  async create(
    input: CreateFleetDriverProfile,
    by: string,
    reach: FleetBranches,
  ): Promise<FleetDriverProfileDoc> {
    await this.assertEnrollable(input.employeeId, reach, 'body.employeeId');

    const doc = await fleetDriverProfileRepository.create(
      {
        employeeId: new Types.ObjectId(input.employeeId),
        kind: DRIVER_PROFILE_KIND,
        // `?? null` and not `input.x`: both are optional now, and `undefined` would leave the key
        // off the document entirely rather than storing the fact that nobody has given it yet.
        licenseNumber: input.licenseNumber ?? null,
        licenseExpiresAt: input.licenseExpiresAt ?? null,
        jobId: await assertCatalogRef('jobId', 'driverJob', input.jobId),
        specializationId: await assertCatalogRef(
          'specializationId',
          'driverSpecialization',
          input.specializationId,
        ),
        licenseTypeId: await assertCatalogRef(
          'licenseTypeId',
          'driverLicenseType',
          input.licenseTypeId,
        ),
        specialization: null,
        area: input.area ?? null,
        isActive: true,
        licenseImage: null,
      },
      { by },
    );
    await auditService.record({
      entityRef: entityRef(String(doc._id)),
      action: 'create',
      changes: diffChanges({}, snapshot(doc)),
    });
    return doc;
  }

  /**
   * The registry: every DRIVER, with whatever Fleet has recorded about them.
   *
   * WHO IS A DRIVER IS THE ORG CHART. Every employed person whose job title requires a driving
   * test — the flag the company already sets on the seat, which recruitment already reads as
   * `isDriver`. Fleet asks the same flag through the platform, so a driver hired this morning is
   * on the registry this morning and a second list of drivers never has to be maintained.
   *
   * This replaces membership-by-profile, which was unreachable: a row existed only if a profile
   * did, and the only thing that could create one was an endpoint no screen ever called. The
   * registry therefore showed nothing however many drivers were hired.
   *
   * PAGINATED IN MEMORY, deliberately. The roster comes from HR and the profiles from Fleet —
   * two collections the FR-11 boundary forbids joining in the database — so the join happens here
   * and the page is cut afterwards. That is sound at this size: the roster is the company's
   * drivers, hundreds at most, and it is the same trade Operations' crew directory already makes.
   * What it buys is a page that cannot lie: a filter is applied to the whole roster, never to one
   * fetched page of it.
   */
  async listRoster(
    query: ListFleetDriversQuery,
    reach: FleetBranches,
  ): Promise<
    Paginated<{
      employeeId: string;
      branchId: string | null;
      profile: FleetDriverProfileDoc | null;
    }>
  > {
    const jobTitleIds = await jobTitleRepository.idsRequiringDrivingTestSystem();
    const roster = await listDirectoryEmployeesByJobTitles(jobTitleIds);
    const profiles = await fleetDriverProfileRepository.findForEmployeesSystem(
      roster.map((employee) => employee.employeeId),
    );
    const byEmployee = new Map(profiles.map((doc) => [String(doc.employeeId), doc]));

    // The branch comes along on the roster row, from the same seam that named the driver: it is
    // the fact «الفرع» filters on, and having it here is what lets that filter be answered without
    // an HR page — see `ListFleetDriversQuerySchema.branchId` for what asking HR cost.
    let rows = roster.map((employee) => ({
      employeeId: employee.employeeId,
      branchId: employee.branchId,
      profile: byEmployee.get(employee.employeeId) ?? null,
      // The HR half, carried for the ORDER — «عاوز هنا يكون فيه سهم ... اسم السائق و كود الموظف و
      // المحافظة رقم الموبايل تاريخ التعيين». The screen shows these through HR's own endpoint one
      // page at a time, which cannot order a registry that is paged here; the seam already read
      // them for this roster, so ordering by them costs no extra query. They stay OUT of the DTO:
      // the browser reads HR's own record for what it prints, and this is only how rows are ranked.
      hr: {
        fullNameAr: employee.fullNameAr,
        code: employee.code,
        governorate: employee.governorate,
        phone: employee.phone,
        hiredAt: employee.hiredAt,
      },
    }));

    // The reader's branches first (A1: a driver is his HR branch's), then «الفرع» inside them — a
    // pick outside the reach therefore empties the page instead of naming another branch's drivers.
    rows = rows.filter((row) => branchInReach(reach, row.branchId));
    rows = rows.filter((row) => matchesRosterBranch(row.branchId, query.branchId));
    // The HR half of the filter bar, already resolved to ids by the browser (FR-11): Fleet narrows
    // its own roster by them and asks HR nothing more.
    if (query.employeeIds !== undefined) {
      const wanted = new Set(query.employeeIds);
      rows = rows.filter((row) => wanted.has(row.employeeId));
    }
    // Every Fleet-owned filter asks about the PROFILE, so a driver with none cannot match one —
    // which is right: "licence expiring before March" is not a question about somebody whose
    // licence was never recorded, and answering it with them would be a false positive.
    rows = rows.filter((row) => matchesFleetFilters(row.profile, query));

    const sorted = sortDriverRows(rows, query.sortBy, query.sortDir, parseFleetSort(query.sort));
    const page = query.page;
    const pageSize = query.pageSize;
    return {
      items: sorted.slice((page - 1) * pageSize, page * pageSize),
      meta: {
        page,
        pageSize,
        totalItems: sorted.length,
        totalPages: Math.max(1, Math.ceil(sorted.length / pageSize)),
      },
    };
  }

  /**
   * The registry's figures for the fleet dashboard — R-08's population, R-10's windows.
   *
   * THE SAME ROWS AND THE SAME FILTER AS THE SCREEN. The population is `drivingSeatRoster()` — the
   * seat-holders `listRoster` lists — joined to their profiles; the branch is the HR branch, read
   * by `matchesRosterBranch` exactly as `?branch=` reads it; and every count is the number of rows
   * `matchesFleetFilters` keeps for the query the figure's link sends. So «منتهية N» is the total
   * of `/fleet/drivers?licExpBefore=<today>` by construction, not by a second spelling of it.
   *
   * The licence windows are `licenceWindows` (contracts), turned into instants by
   * `calendarDayBounds` — the first and last instant of the named days, the bounds the page sends.
   *
   * «نقل أموال» / «ATM» (T3.6/T3.8): `drivers` = the catalog ids the caller resolved (`cashSpecIds`,
   * `atmSpecIds`) — what `?spec=` matches, so the figure is the list's total and the screen's
   * «التخصص» (D13). The profiles still classified only by the legacy enum, which `?spec=` cannot
   * list, are `legacy` — counted apart, never added in («و N سائقين بتصنيف قديم لم يُحدَّد تخصصهم»).
   * A profile with a catalog specialization is read by it alone.
   */
  async registryDigest(input: {
    today: string;
    warnDays: number;
    /**
     * The HR branches the figures cover, read as `?branch=a,b` reads them: `null` = everyone; a
     * list (the dashboard reader's branches) = the drivers placed in one of them. `[]` — a reader
     * with no branch to cover — is NOBODY, never everybody (`matchesRosterBranch` reads an empty
     * ask as «no filter», so it is answered here before the roster is read).
     */
    branchIds: readonly string[] | null;
    cashSpecIds: readonly string[];
    atmSpecIds: readonly string[];
    /** How many of «أقرب رخص السائقين»'s files to return (`nearest.rows`). */
    nearestLimit: number;
  }): Promise<FleetDriverRegistryDigest> {
    const nobody = input.branchIds !== null && input.branchIds.length === 0;
    const roster = nobody ? [] : await drivingSeatRoster();
    const placed = roster.filter((employee) =>
      matchesRosterBranch(employee.branchId, input.branchIds ?? undefined),
    );
    const profiles = await fleetDriverProfileRepository.findForEmployeesSystem(
      placed.map((employee) => employee.employeeId),
    );
    const byEmployee = new Map(profiles.map((doc) => [String(doc.employeeId), doc]));
    const rows = placed.map((employee) => byEmployee.get(employee.employeeId) ?? null);

    const count = (query: Parameters<typeof matchesFleetFilters>[1]): number =>
      rows.filter((profile) => matchesFleetFilters(profile, query)).length;
    const windows = licenceWindows(input.today, input.warnDays);
    const between = (from: string, to: string): number => {
      const bounds = calendarDayBounds(from, to);
      return count({ licenseExpiresFrom: bounds.from, licenseExpiresBefore: bounds.before });
    };

    // `drivers` is the catalog alone — the very rows `?specializationId=` lists and the drivers
    // screen's «التخصص» tallies (D13). `legacy` is a figure APART, never added in: the profiles the
    // old enum alone classifies, which neither the list nor the screen can name (a `both` one is in
    // each card's `legacy`, and in neither card's `drivers`).
    const kind = (specIds: readonly string[], legacy: 'cash' | 'atm') => ({
      drivers: specIds.length === 0 ? 0 : count({ specializationId: [...specIds] }),
      legacy: rows.filter((profile) => profile !== null && legacyKinds(profile)[legacy]).length,
    });

    // «أقرب رخص السائقين»: the very files `?licExpBefore=<today + 60>` keeps, nearest first.
    const horizon = addDaysYmd(input.today, FLEET_LICENCE_GREY_DAYS);
    const within = rows
      .filter(
        (profile): profile is NonNullable<typeof profile> =>
          profile !== null &&
          matchesFleetFilters(profile, {
            licenseExpiresBefore: calendarDayBounds(horizon, horizon).before,
          }),
      )
      .sort(
        (a, b) =>
          (a.licenseExpiresAt?.getTime() ?? 0) - (b.licenseExpiresAt?.getTime() ?? 0) ||
          String(a.employeeId).localeCompare(String(b.employeeId)),
      );

    return {
      total: rows.length,
      licence: {
        expired: count({
          licenseExpiresBefore: calendarDayBounds(windows.expired.to, windows.expired.to).before,
        }),
        expiring: between(windows.expiring.from, windows.expiring.to),
        soon: windows.soon === null ? 0 : between(windows.soon.from, windows.soon.to),
        notRecorded: count({ licenseNotRecorded: true }),
        unregistered: rows.filter((profile) => profile === null).length,
        months: monthKeysFrom(input.today, FLEET_DASHBOARD_LICENCE_MONTHS).map((key) => {
          const { first, last } = monthDays(key);
          return { key, count: between(first, last) };
        }),
        nearest: {
          rows: within.slice(0, Math.max(0, input.nearestLimit)).map((profile) => ({
            profileId: String(profile._id),
            employeeId: String(profile.employeeId),
            expiresAt: ymdOf(profile.licenseExpiresAt as Date),
            licenceTypeId: ref(profile.licenseTypeId),
            active: profile.isActive,
          })),
          total: within.length,
        },
      },
      cash: kind(input.cashSpecIds, 'cash'),
      atm: kind(input.atmSpecIds, 'atm'),
    };
  }

  async list(query: ListFleetDriversQuery): Promise<Paginated<FleetDriverProfileDoc>> {
    const clauses: QueryFilter<FleetDriverProfileDoc>[] = [];
    if (query.specialization !== undefined) {
      clauses.push({ specialization: query.specialization });
    }
    if (query.isActive !== undefined) clauses.push({ isActive: query.isActive });
    if (query.licenseExpiresBefore !== undefined) {
      // A profile with NO expiry on file is not an answer to «whose licence runs out before X».
      // `$lte` already excludes null in Mongo's ordering — null sorts below every date — but only
      // by accident of that ordering, so the absence is stated rather than relied upon.
      clauses.push({ licenseExpiresAt: { $ne: null, $lte: query.licenseExpiresBefore } });
    }
    if (query.licenseExpiresFrom !== undefined) {
      clauses.push({ licenseExpiresAt: { $ne: null, $gte: query.licenseExpiresFrom } });
    }
    if (query.licenseNotRecorded !== undefined) {
      clauses.push(
        query.licenseNotRecorded ? { licenseExpiresAt: null } : { licenseExpiresAt: { $ne: null } },
      );
    }
    if (query.search !== undefined) {
      // A regex against null matches nothing, which is the right answer: a driver whose number is
      // not on file is not found BY a number.
      clauses.push({ licenseNumber: rx(query.search) });
    }
    if (query.area !== undefined) clauses.push({ area: rx(query.area) });
    if (query.hasLicenseImage !== undefined) {
      // `$ne: null` rather than `$exists`, and that is the whole point: a profile written before
      // the field existed has NO key, so `{ licenseImage: { $exists: true } }` would call it
      // "has an image" for the absent-vs-null distinction and `{ $exists: false }` would miss
      // every row explicitly set to null. `$ne: null` treats absent and null as the same answer,
      // which is what the question "does this driver have a scan on file?" actually means.
      clauses.push(
        query.hasLicenseImage ? { licenseImage: { $ne: null } } : { licenseImage: null },
      );
    }
    if (query.employeeIds !== undefined) {
      // The HR half of the filter bar, already resolved to ids by the caller. Fleet narrows on its
      // OWN column and asks HR nothing — the join happened in the browser, against HR's endpoint,
      // with HR's own permission. The schema caps the list at one HR page, so this can never be a
      // silently truncated `$in`.
      clauses.push({
        employeeId: { $in: query.employeeIds.map((id) => new Types.ObjectId(id)) },
      });
    }
    return fleetDriverProfileRepository.listDrivers({
      filter: clauses.length === 0 ? {} : { $and: clauses },
      page: query.page,
      pageSize: query.pageSize,
      sortBy: query.sortBy,
      sortDir: query.sortDir,
      // …and the rest of the reader's order behind it. `sortBy` stays the first column
      // so nothing that only speaks the pagination contract is left sorting by nothing.
      sorts: parseFleetSort(query.sort),
    });
  }

  /** One profile — 404, as a missing one, when its driver's HR branch is outside the reach (A3). */
  async getById(id: string, reach: FleetBranches): Promise<FleetDriverProfileDoc> {
    const doc = await fleetDriverProfileRepository.getById(id);
    if (!(await driverInReach(reach, String(doc.employeeId)))) throw new NotFoundError();
    return doc;
  }

  async update(
    id: string,
    input: UpdateFleetDriverProfile,
    by: string,
    reach: FleetBranches,
  ): Promise<FleetDriverProfileDoc> {
    const before = await this.getById(id, reach);
    const set: Partial<FleetDriverProfileDoc> = {};
    if (input.licenseNumber !== undefined) set.licenseNumber = input.licenseNumber;
    if (input.licenseExpiresAt !== undefined) set.licenseExpiresAt = input.licenseExpiresAt;
    // Each reference is written only when the caller SAID something about it, and `null` is one of
    // the things it can say — so an omitted key leaves the stored grade alone while an explicit
    // null clears it.
    if (input.jobId !== undefined)
      set.jobId = await assertCatalogRef('jobId', 'driverJob', input.jobId);
    if (input.specializationId !== undefined) {
      set.specializationId = await assertCatalogRef(
        'specializationId',
        'driverSpecialization',
        input.specializationId,
      );
    }
    if (input.licenseTypeId !== undefined) {
      set.licenseTypeId = await assertCatalogRef(
        'licenseTypeId',
        'driverLicenseType',
        input.licenseTypeId,
      );
    }
    if (input.area !== undefined) set.area = input.area ?? null;
    if (input.isActive !== undefined) set.isActive = input.isActive;

    return this.writeAndAudit(before, set, by, input.version);
  }

  /** The write every profile edit makes: one versioned update (409 when stale), then its audit row. */
  private async writeAndAudit(
    before: FleetDriverProfileDoc,
    set: Partial<FleetDriverProfileDoc>,
    by: string,
    version: number,
  ): Promise<FleetDriverProfileDoc> {
    const id = String(before._id);
    const updated = await fleetDriverProfileRepository.updateById(id, set, { by, version });
    await auditService.record({
      entityRef: entityRef(id),
      action: 'update',
      changes: diffChanges(snapshot(before), snapshot(updated)),
    });
    return updated;
  }

  // ── The licence's two facts, for a branch user (owner, 2026-12-14 and 2026-12-22) ──────────
  //
  // By the EMPLOYEE, not the file: «السائقين» lists every person in a driving seat, and a person
  // nobody has filed yet is a row too. The first fact recorded opens his file with that fact
  // alone, every other field empty — what `create` would store from an employee id and that one
  // field. Only for a person in a driving seat (M7): a branch user must not open a hidden file for
  // anyone else of his branch.

  /** A file carrying only what `fields` gives, for a driver of the reach who has none yet. */
  private async openBareFile(
    employeeId: string,
    fields: { licenseExpiresAt?: Date },
    by: string,
    reach: FleetBranches,
  ): Promise<FleetDriverProfileDoc> {
    await this.assertEnrollable(employeeId, reach, 'params.employeeId');
    if (!(await drivingSeatEmployeeIds()).includes(employeeId)) throw new NotFoundError();
    const doc = await fleetDriverProfileRepository.create(
      {
        employeeId: new Types.ObjectId(employeeId),
        kind: DRIVER_PROFILE_KIND,
        licenseNumber: null,
        licenseExpiresAt: fields.licenseExpiresAt ?? null,
        jobId: null,
        specializationId: null,
        licenseTypeId: null,
        specialization: null,
        area: null,
        isActive: true,
        licenseImage: null,
      },
      { by },
    );
    await auditService.record({
      entityRef: entityRef(String(doc._id)),
      action: 'create',
      changes: diffChanges({}, snapshot(doc)),
    });
    return doc;
  }

  /**
   * «تعديل تاريخ انتهاء الرخصة» — the date alone, never emptied (the schema refuses it). `version` is
   * the file the client read, `null` for «no file yet»: a file opened or withdrawn since is 409.
   * The audit row is the full edit's; no domain event, as no profile edit emits one.
   */
  async setLicenseExpiry(
    employeeId: string,
    input: SetFleetDriverLicenseExpiry,
    by: string,
    reach: FleetBranches,
  ): Promise<FleetDriverProfileDoc> {
    await assertDriverInReach(reach, employeeId);
    const before = await fleetDriverProfileRepository.findDriverByEmployeeId(employeeId);
    if (before === null) {
      if (input.version !== null) throw new StaleDocumentError();
      return this.openBareFile(employeeId, { licenseExpiresAt: input.licenseExpiresAt }, by, reach);
    }
    if (input.version === null) throw new StaleDocumentError();
    return this.writeAndAudit(
      before,
      { licenseExpiresAt: input.licenseExpiresAt },
      by,
      input.version,
    );
  }

  /**
   * «رفع صورة رخصة السائق أو تغييرها» — upload, or replace (the old one stays in the file's history);
   * never delete. The picture is held to the category's rules BEFORE a file is opened for it, and a
   * file opened here is withdrawn again if the upload then fails, so the driver is as he was.
   *
   * `version` is the file the client read, `null` for «no file yet»: a file opened, changed or
   * withdrawn since is 409, so a picture someone else put there is never replaced without the
   * screen's question.
   *
   * The Files service is handed a copy of the caller's context that may write THIS file's picture
   * and nothing else (`licenceWriteContext`): the platform's own file routes never carry it.
   */
  async putLicenseImageForEmployee(
    ctx: AuthContext,
    employeeId: string,
    binary: UploadedBinary,
    version: number | null,
    reach: FleetBranches,
  ): Promise<FleetDriverProfileDoc> {
    await assertDriverInReach(reach, employeeId);
    await fileService.assertAcceptable(await resolveDriverDocsCategoryId(), binary);
    const existing = await fleetDriverProfileRepository.findDriverByEmployeeId(employeeId);
    if (
      (existing === null) !== (version === null) ||
      (existing !== null && existing.__v !== version)
    )
      throw new StaleDocumentError();
    const profile = existing ?? (await this.openBareFile(employeeId, {}, ctx.userId, reach));
    const id = String(profile._id);
    try {
      return await this.setLicenseImage(licenceWriteContext(ctx, id), id, binary, reach);
    } catch (error) {
      if (existing === null) await this.withdrawBareFile(profile, ctx.userId);
      throw error;
    }
  }

  /** Undo `openBareFile` after the picture it was opened for was refused. */
  private async withdrawBareFile(profile: FleetDriverProfileDoc, by: string): Promise<void> {
    const id = String(profile._id);
    await fleetDriverProfileRepository.softDeleteById(id, { by });
    await auditService.record({ entityRef: entityRef(id), action: 'delete' });
  }

  // ── Licence image (Files owns the bytes, the profile owns the link) ───────

  /**
   * Attach or REPLACE the driver's licence scan.
   *
   * Replace rather than a second row: a driver has one current licence document, and the previous
   * one is not lost — `fileService.replace` keeps it as an earlier version of the same file group,
   * so the history survives while the profile keeps pointing at exactly one thing.
   *
   * The whole intake rule set (mime, size) is the file CATEGORY's, enforced inside the Files
   * service. Nothing here re-implements it — this method's job is the profile-side invariants.
   */
  async setLicenseImage(
    ctx: AuthContext,
    id: string,
    binary: UploadedBinary,
    reach: FleetBranches,
  ): Promise<FleetDriverProfileDoc> {
    const before = await this.getById(id, reach);
    // `== null` covers both "no image yet" (null) and "row predates the field" (undefined);
    // `=== null` would send a legacy profile down the REPLACE path with nothing to replace.
    const current = before.licenseImage ?? null;
    const isFirst = current === null;
    let file: FileDoc;
    if (current === null) {
      file = await fileService.upload(
        ctx,
        {
          moduleId: 'fleet',
          entityType: 'driverProfile',
          entityId: id,
          categoryId: await resolveDriverDocsCategoryId(),
          // The number when there is one; the profile id when there is not. A file called
          // «null — driver license» in a document list is worse than one named by an id.
          displayName: `${before.licenseNumber ?? id} — driver license`,
          visibility: 'private',
          tags: [],
        },
        binary,
      );
    } else {
      file = await fileService.replace(ctx, String(current.fileId), binary);
    }

    let updated: FleetDriverProfileDoc;
    try {
      updated = await fleetDriverProfileRepository.updateById(
        id,
        {
          licenseImage: {
            fileId: file._id,
            fileName: file.originalName,
            mime: file.mime,
            size: file.size,
            uploadedAt: new Date(),
          },
        },
        { by: ctx.userId, version: before.__v },
      );
    } catch (error) {
      // The bytes are already stored, and the link never landed. A FIRST upload leaves a file
      // group nothing references — a true orphan — so it is withdrawn here; the version guard
      // above can lose the race to a concurrent edit, which is exactly when this fires.
      //
      // A REPLACE needs no compensation: it added version n+1 to the group the profile already
      // points at, so the profile still resolves to version n and the extra version is retained
      // history, not an orphan. Deleting it would throw away a document instead of a dangling one.
      if (isFirst) await fileService.softDelete(ctx, String(file._id)).catch(() => undefined);
      throw error;
    }
    await auditService.record({
      entityRef: entityRef(id),
      action: 'update',
      changes: [
        {
          field: 'licenseImage',
          old: before.licenseImage == null ? null : String(before.licenseImage.fileId),
          new: String(file._id),
        },
      ],
    });
    await emit(FleetEvents.DriverLicenseImageUploaded, {
      driverProfileId: id,
      employeeId: String(updated.employeeId),
      fileId: String(file._id),
    });
    return updated;
  }

  /**
   * The bytes, for rendering.
   *
   * Authorization is the caller's `fleetDriver.view`, applied on the route; the Files service then
   * re-asks Fleet through the ADR-023 authorizer, so the check is made twice by two independent
   * paths.
   *
   * `readEntityOwnedBuffer`, not `readBuffer`: the latter additionally demands the platform's
   * `file.download` grant for a private file, which no fleet role holds — every licence image
   * would 403 for exactly the people who own it.
   */
  async readLicenseImage(
    ctx: AuthContext,
    id: string,
    reach: FleetBranches,
  ): Promise<{ buffer: Buffer; mime: string; fileName: string }> {
    const profile = await this.getById(id, reach);
    if (profile.licenseImage == null) {
      throw new NotFoundError('this driver has no license image');
    }
    const { doc, buffer } = await fileService.readEntityOwnedBuffer(
      ctx,
      String(profile.licenseImage.fileId),
    );
    return { buffer, mime: doc.mime, fileName: doc.originalName };
  }

  /**
   * Detach the licence image. The PROFILE is untouched beyond losing the link, and the file is
   * soft-deleted rather than purged — the same "delete is recoverable" rule the rest of the module
   * follows. A profile with no image is not an error to delete from: it is a no-op worth refusing
   * so the UI never shows a delete action that does nothing.
   */
  async deleteLicenseImage(
    ctx: AuthContext,
    id: string,
    reach: FleetBranches,
  ): Promise<FleetDriverProfileDoc> {
    const before = await this.getById(id, reach);
    if (before.licenseImage == null) {
      throw new ConflictError('this driver has no license image to delete');
    }
    const fileId = String(before.licenseImage.fileId);
    const updated = await fleetDriverProfileRepository.updateById(
      id,
      { licenseImage: null },
      { by: ctx.userId, version: before.__v },
    );
    // After the profile write, so a failed detach never leaves the row pointing at a deleted file.
    await fileService.softDelete(ctx, fileId).catch(() => undefined);
    await auditService.record({
      entityRef: entityRef(id),
      action: 'update',
      changes: [{ field: 'licenseImage', old: fileId, new: null }],
    });
    await emit(FleetEvents.DriverLicenseImageDeleted, {
      driverProfileId: id,
      employeeId: String(updated.employeeId),
      fileId: null,
    });
    return updated;
  }

  /** `hr.employee.exited` subscription (design §9.1): leaving the company leaves the pool. */
  async deactivateForExitedEmployee(employeeId: string): Promise<void> {
    const profile = await fleetDriverProfileRepository.findDriverByEmployeeId(employeeId);
    if (profile === null || !profile.isActive) return;
    await fleetDriverProfileRepository.updateById(
      String(profile._id),
      { isActive: false },
      { by: null, version: profile.__v },
    );
    await auditService.record({
      entityRef: entityRef(String(profile._id)),
      action: 'update',
      changes: [{ field: 'isActive', old: true, new: false }],
    });
  }
}

export const fleetDriverProfileService = new FleetDriverProfileService();
