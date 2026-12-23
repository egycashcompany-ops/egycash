// Fleet api/ surface (ADR-013): one typed function per backend endpoint, matching FL-2…FL-6
// exactly — no mock data, no client-side fallbacks; every page reads and writes through here.
// Derived values (km, alarms, inWorkshop, rollups, expected reading) are SERVER facts: the
// client renders them and never recomputes them (frozen fleet design, owner principle 3).
import {
  type ChangeFleetVehicleStatus,
  type CheckInFleetMaintenance,
  type CheckOutFleetMaintenance,
  type CorrectFleetOdometer,
  type CreateFleetAccident,
  type ApproveFleetFuelCharge,
  type CreateFleetFuelCard,
  type CreateFleetNotice,
  type CreateFleetLicenseExpense,
  type FleetLicenseExpenseDto,
  type FleetLicenseExpenseSettingsDto,
  type FleetLicenseExpenseTotalsDto,
  type SaveFleetLicenseExpenseSettings,
  type UpdateFleetLicenseExpense,
  type FleetDealershipInvoiceDto,
  type FleetFuelCardDto,
  type FleetFuelCardMovementDto,
  type FleetFuelCardSecretDto,
  type FleetFuelCardTotalsDto,
  type FleetFuelTransferResultDto,
  type FleetFuelTransferBatchResultDto,
  type RequestFleetFuelCharge,
  type TransferFleetFuelBalance,
  type TransferFleetFuelBatch,
  type UpdateFleetFuelCardMovement,
  type UpdateFleetFuelCard,
  type FleetDealershipTotalsDto,
  type FleetNoticeDto,
  type FleetNoticesSummaryDto,
  type FleetNoticeImageKind,
  type FleetNoticeSettingsDto,
  type FleetNoticeTemplate,
  type SaveFleetNoticeSettings,
  type SetFleetNoticeDone,
  type UpdateFleetDealershipInvoice,
  type CreateFleetReceipt,
  type UpdateFleetReceipt,
  type FleetReceiptDto,
  type FleetReceiptTotalsDto,
  type FleetCustodySummaryDto,
  type FleetCustodyDashboardDto,
  type FleetCustodyMovementDto,
  type CreateFleetCustodyCharge,
  type CreateFleetCustodyMemo,
  type CreateFleetCustodyReplenishment,
  type CreateFleetCustodySettlement,
  type CancelFleetCustodyReplenishment,
  type ConfirmFleetCustodyTransfer,
  type FleetCustodyFundSummaryDto,
  type FleetCustodyLedgerRowDto,
  type FleetCustodyLedgerTotalsDto,
  type FleetCustodyMemoCandidatesDto,
  type FleetCustodyMemoCandidatesQuery,
  type FleetCustodyMemoDto,
  type FleetCustodyMemoRowDto,
  type FleetCustodyMemoTotalsDto,
  type FleetCustodyOperationDto,
  type FleetCustodyOutsideKindDto,
  type FleetCustodyPaperSettingsDto,
  type FleetCustodyReplenishCandidatesDto,
  type FleetCustodySettleCandidatesDto,
  type SaveFleetCustodyPaperSettings,
  type UpdateFleetCustodyMemo,
  type UpdateFleetNotice,
  type CreateFleetCatalogItem,
  type OrderFleetCatalog,
  type OrderFleetVehicleTypes,
  type CreateFleetDriverProfile,
  type CreateFleetUnavailability,
  type CreateFleetDriverExtra,
  type FleetDriverExtraDto,
  type FleetDriverExtraSummaryDto,
  type UpdateFleetDriverExtra,
  type CreateFleetVehicle,
  type CreateFleetVehicleType,
  type FleetAccidentCarBalanceDto,
  type FleetAccidentCarTransfersDto,
  type FleetAccidentDto,
  type FleetAccidentTotalsDto,
  type FleetCatalogItemDto,
  type FleetDefaultBranchDto,
  type FleetDriverProfileDto,
  type FleetDriverRowDto,
  type FleetDriverUnavailabilityDto,
  type FleetEditRightsDto,
  type FleetExpectedReadingDto,
  type FleetOdometerBracketDto,
  type FleetGrievanceDto,
  type FleetMaintenanceAlarmDto,
  type FleetMaintenanceVisitDto,
  type FleetOdometerListMetaDto,
  type FleetOdometerLogDto,
  type FleetGoLiveRunsDto,
  type FleetRosterDayDto,
  type FleetFixedRosterDto,
  type SaveFleetFixedRoster,
  type FleetVehicleDto,
  type FleetVehicleLicenseFixDto,
  type FleetVehicleLatestReadingDto,
  type FleetVehicleTypeDto,
  type FleetViolationDto,
  type FleetViolationDriverChoiceDto,
  type FleetViolationsListMeta,
  type FleetViolationRollupDto,
  type FleetViolationRollupQuery,
  type Paginated,
  type PlanFleetRoster,
  type RecordFleetDriverViolation,
  type RecordFleetOdometer,
  type RecordFleetDriverViolations,
  type RecordFleetVehicleViolation,
  type SetFleetAccidentStatus,
  type SetFleetGrievance,
  type UpdateFleetAccident,
  type UpdateFleetCatalogItem,
  type UpdateFleetDriverProfile,
  type UpdateFleetMaintenance,
  type UpdateFleetUnavailability,
  type UpdateFleetVehicle,
  type UpdateFleetVehicleType,
  type SetFleetViolationCollected,
  type MoveFleetViolations,
  type SetRollupCollected,
  type UpdateFleetViolation,
  type NameFleetViolationDriver,
  type FleetLicensingRowDto,
  type FleetPersonDto,
  type SetFleetLicensingMark,
  type SetFleetSetting,
} from '@ecms/contracts';
import {
  api,
  buildQuery,
  del,
  fetchBlob,
  get,
  getPage,
  getWithMeta,
  patch,
  post,
  upload,
  type QueryParams,
} from '../../../shared/lib/api-client';

export type FleetListParams = QueryParams;

const put = <T>(path: string, body: unknown): Promise<T> =>
  api<T>(path, { method: 'PUT', body: JSON.stringify(body) });

// ── Vehicle types (§2.2 — the maintenance rule lives on the TYPE) ───────────
export const listVehicleTypes = (
  params: FleetListParams,
): Promise<Paginated<FleetVehicleTypeDto>> =>
  getPage<FleetVehicleTypeDto>(`/fleet/vehicle-types${buildQuery(params)}`);
export const createVehicleType = (body: CreateFleetVehicleType): Promise<FleetVehicleTypeDto> =>
  post<FleetVehicleTypeDto>('/fleet/vehicle-types', body);
export const updateVehicleType = (
  id: string,
  body: UpdateFleetVehicleType,
): Promise<FleetVehicleTypeDto> => patch<FleetVehicleTypeDto>(`/fleet/vehicle-types/${id}`, body);

// ── «إعدادات الحركة»'s values ───────────────────────────────────────────────────
/**
 * Save one Fleet setting behind the screen's own key (`fleetMaintenanceRule.manage`), not the
 * platform's `setting.edit` — the server's fleet-settings.routes.ts. Values are still READ from the
 * platform's GET /settings/me.
 */
export const setFleetSetting = (body: SetFleetSetting): Promise<void> =>
  patch<void>('/fleet/settings/values', body);

// ── Catalogs (§2.10 — workshops, work types, spare parts, mission/violation types…) ─
export const listCatalogItems = (
  params: FleetListParams,
): Promise<Paginated<FleetCatalogItemDto>> =>
  getPage<FleetCatalogItemDto>(`/fleet/catalog-items${buildQuery(params)}`);
export const createCatalogItem = (body: CreateFleetCatalogItem): Promise<FleetCatalogItemDto> =>
  post<FleetCatalogItemDto>('/fleet/catalog-items', body);
/** One list's order, as dragged — `ids` first, the rest of the kind after them. */
export const orderCatalog = (body: OrderFleetCatalog): Promise<void> =>
  put<void>('/fleet/catalog-items/order', body);
/** «هيرتب برضو الماركات» — the makes' order, saved as the catalogs' is. */
export const orderVehicleTypes = (body: OrderFleetVehicleTypes): Promise<void> =>
  put<void>('/fleet/vehicle-types/order', body);
export const updateCatalogItem = (
  id: string,
  body: UpdateFleetCatalogItem,
): Promise<FleetCatalogItemDto> => patch<FleetCatalogItemDto>(`/fleet/catalog-items/${id}`, body);
/**
 * «او امسح بند انا ضيفته»: a licensing-expenses item somebody added, deleted (soft — the audit
 * keeps it). 204, no body. A seeded item or another list's is refused (409): those archive.
 */
export const deleteCatalogItem = (id: string): Promise<void> =>
  del<void>(`/fleet/catalog-items/${id}`);

// ── Vehicle registry (§2.1/§4.1 — `inWorkshop` arrives DERIVED from the server) ─
export const listVehicles = (params: FleetListParams): Promise<Paginated<FleetVehicleDto>> =>
  getPage<FleetVehicleDto>(`/fleet/vehicles${buildQuery(params)}`);
export const getVehicle = (id: string): Promise<FleetVehicleDto> =>
  get<FleetVehicleDto>(`/fleet/vehicles/${id}`);
export const createVehicle = (body: CreateFleetVehicle): Promise<FleetVehicleDto> =>
  post<FleetVehicleDto>('/fleet/vehicles', body);
export const updateVehicle = (id: string, body: UpdateFleetVehicle): Promise<FleetVehicleDto> =>
  patch<FleetVehicleDto>(`/fleet/vehicles/${id}`, body);
export const changeVehicleStatus = (
  id: string,
  body: ChangeFleetVehicleStatus,
): Promise<FleetVehicleDto> => post<FleetVehicleDto>(`/fleet/vehicles/${id}/status`, body);
export const deleteVehicle = (id: string): Promise<void> => del<void>(`/fleet/vehicles/${id}`);
/** The create form's branch default — a SERVER fact resolved from live branch data (§2.1). */
export const getDefaultVehicleBranch = (): Promise<FleetDefaultBranchDto> =>
  get<FleetDefaultBranchDto>('/fleet/vehicles/default-branch');

// ── Vehicle license image (§6/§8 — one current scan per vehicle) ────────────
export const uploadVehicleLicenseImage = (id: string, file: File): Promise<FleetVehicleDto> => {
  const form = new FormData();
  form.append('file', file);
  return upload<FleetVehicleDto>(`/fleet/vehicles/${id}/license-image`, form);
};
/**
 * The BYTES, not a URL. The file is guarded (ADR-023), so its signed URL needs a bearer token an
 * `<img src>` cannot carry — the caller turns this blob into an object URL to render it, and into
 * a data URL to print it.
 */
export const fetchVehicleLicenseImage = (id: string): Promise<Blob> =>
  fetchBlob(`/fleet/vehicles/${id}/license-image`);
/** The wand: the licence cut out of its photo and stood upright, as the photo's next version. */
export const fixVehicleLicenseImage = (id: string): Promise<FleetVehicleLicenseFixDto> =>
  post<FleetVehicleLicenseFixDto>(`/fleet/vehicles/${id}/license-image/fix`, {});
export const deleteVehicleLicenseImage = (id: string): Promise<FleetVehicleDto> =>
  del<FleetVehicleDto>(`/fleet/vehicles/${id}/license-image`);

// ── Driver profiles (§2.3 — HR-employee extensions, FR-11) ──────────────────
/** A row is a DRIVER — the person — with what Fleet has recorded about them, or null. */
export const listDrivers = (params: FleetListParams): Promise<Paginated<FleetDriverRowDto>> =>
  getPage<FleetDriverRowDto>(`/fleet/drivers${buildQuery(params)}`);
export const getDriver = (id: string): Promise<FleetDriverProfileDto> =>
  get<FleetDriverProfileDto>(`/fleet/drivers/${id}`);
export const createDriverProfile = (
  body: CreateFleetDriverProfile,
): Promise<FleetDriverProfileDto> => post<FleetDriverProfileDto>('/fleet/drivers', body);
export const updateDriverProfile = (
  id: string,
  body: UpdateFleetDriverProfile,
): Promise<FleetDriverProfileDto> => patch<FleetDriverProfileDto>(`/fleet/drivers/${id}`, body);

// ── Driver license image (one current scan per driver) ──────────────────────
export const uploadDriverLicenseImage = (
  id: string,
  file: File,
): Promise<FleetDriverProfileDto> => {
  const form = new FormData();
  form.append('file', file);
  return upload<FleetDriverProfileDto>(`/fleet/drivers/${id}/license-image`, form);
};
/** The BYTES, not a URL — same reason as the vehicle's scan: the file is guarded (ADR-023). */
export const fetchDriverLicenseImage = (id: string): Promise<Blob> =>
  fetchBlob(`/fleet/drivers/${id}/license-image`);
export const deleteDriverLicenseImage = (id: string): Promise<FleetDriverProfileDto> =>
  del<FleetDriverProfileDto>(`/fleet/drivers/${id}/license-image`);

// ── «السيارات» and «السائقين» for a branch user (owner, 2026-12-22) ──────────
/**
 * May the caller make each full write on the two screens? The server answers from his grants and
 * the full-edit branch it resolves by name; the browser never resolves that branch itself.
 */
export const getFleetEditRights = (): Promise<FleetEditRightsDto> =>
  get<FleetEditRightsDto>('/fleet/edit-rights');

/** What the licence-date form sends: one calendar day, and the file's version (`null`: no file). */
export interface DriverLicenseExpiryBody {
  licenseExpiresAt: string;
  version: number | null;
}

/** «تعديل تاريخ انتهاء الرخصة» — the date alone, by the driver's EMPLOYEE (a row with no file too). */
export const setDriverLicenseExpiry = (
  employeeId: string,
  body: DriverLicenseExpiryBody,
): Promise<FleetDriverProfileDto> =>
  patch<FleetDriverProfileDto>(`/fleet/drivers/employee/${employeeId}/license-expiry`, body);

/**
 * «رفع صورة رخصة السائق أو تغييرها» — upload or replace, never delete, by the EMPLOYEE. `version` is
 * the file the screen read (`null`: no file), so a picture put there since answers 409 instead of
 * being replaced without the screen's question.
 */
export const uploadDriverLicenceImageByEmployee = (
  employeeId: string,
  file: File,
  version: number | null,
): Promise<FleetDriverProfileDto> => {
  const form = new FormData();
  form.append('file', file);
  form.append('version', version === null ? '' : String(version));
  return upload<FleetDriverProfileDto>(`/fleet/drivers/employee/${employeeId}/license-image`, form);
};

// ── Driver unavailability — التمامات (§2.4) ─────────────────────────────────
export const listUnavailability = (
  params: FleetListParams,
): Promise<Paginated<FleetDriverUnavailabilityDto>> =>
  getPage<FleetDriverUnavailabilityDto>(`/fleet/availability${buildQuery(params)}`);
export const recordUnavailability = (
  body: CreateFleetUnavailability,
): Promise<FleetDriverUnavailabilityDto> =>
  post<FleetDriverUnavailabilityDto>('/fleet/availability', body);
export const updateUnavailability = (
  id: string,
  body: UpdateFleetUnavailability,
): Promise<FleetDriverUnavailabilityDto> =>
  patch<FleetDriverUnavailabilityDto>(`/fleet/availability/${id}`, body);
export const cancelUnavailability = (id: string): Promise<void> =>
  del<void>(`/fleet/availability/${id}`);

// ── Drivers' extra shifts — إضافي السائقين ──────────────────────────────────
export const listDriverExtras = (
  params: FleetListParams,
): Promise<Paginated<FleetDriverExtraDto>> =>
  getPage<FleetDriverExtraDto>(`/fleet/driver-extras${buildQuery(params)}`);
/** «ملخص الفترة»: one row per driver over a period, under the list's own filters. Not paged. */
export const driverExtraSummary = (params: FleetListParams): Promise<FleetDriverExtraSummaryDto> =>
  get<FleetDriverExtraSummaryDto>(`/fleet/driver-extras/summary${buildQuery(params)}`);
export const createDriverExtra = (body: CreateFleetDriverExtra): Promise<FleetDriverExtraDto> =>
  post<FleetDriverExtraDto>('/fleet/driver-extras', body);
export const updateDriverExtra = (
  id: string,
  body: UpdateFleetDriverExtra,
): Promise<FleetDriverExtraDto> => patch<FleetDriverExtraDto>(`/fleet/driver-extras/${id}`, body);
export const deleteDriverExtra = (id: string): Promise<void> =>
  del<void>(`/fleet/driver-extras/${id}`);

// ── Odometer (§4.3 — continuity; the SERVER computes km and the expected reading) ─
/**
 * A page of the log — and, when the request computed the alarm projection to order or filter its
 * rows by, what it hands back for the screen beside them: the projection's rows for the cars on
 * the page, and under an alarm filter the total (`FleetOdometerListMetaDto`). Absent otherwise.
 */
export type FleetOdometerLogPage = Paginated<FleetOdometerLogDto> &
  Pick<FleetOdometerListMetaDto, 'alarms' | 'summary'>;

export const listOdometerLogs = async (params: FleetListParams): Promise<FleetOdometerLogPage> => {
  const { data, meta } = await getWithMeta<FleetOdometerLogDto[], FleetOdometerListMetaDto>(
    `/fleet/odometer${buildQuery(params)}`,
  );
  // A page without a `meta` is the whole answer, as `getPage` reads one.
  const whole: FleetOdometerListMetaDto = {
    page: 1,
    pageSize: data.length,
    totalItems: data.length,
    totalPages: 1,
  };
  const { alarms, summary, ...block } = meta ?? whole;
  return {
    items: data,
    meta: block,
    ...(alarms === undefined ? {} : { alarms }),
    ...(summary === undefined ? {} : { summary }),
  };
};

/** «عاوز اقدر امسح قراءه» — a soft delete; the server re-links the reading before it. */
export const deleteOdometer = (id: string): Promise<void> => del<void>(`/fleet/odometer/${id}`);
export const expectedOdometerReading = (vehicleId: string): Promise<FleetExpectedReadingDto> =>
  get<FleetExpectedReadingDto>(`/fleet/odometer/expected${buildQuery({ vehicleId })}`);
/**
 * The odometer bracket for a vehicle on a date, through the ODOMETER's door.
 *
 * Two doors again, for the same reason the alarm projection has two: the people who type a
 * workshop counter hold maintenance permissions, not necessarily odometer ones, and a safety net
 * only the odometer audience can reach is a safety net missing from the audience that needs it.
 * `useOdometerBracket` picks the door once, by permission.
 */
export const odometerBracket = (vehicleId: string, on: string): Promise<FleetOdometerBracketDto> =>
  get<FleetOdometerBracketDto>(`/fleet/odometer/bracket${buildQuery({ vehicleId, on })}`);
/** The SAME answer, through the MAINTENANCE door — one handler on the server, one rule. */
export const odometerBracketForMaintenance = (
  vehicleId: string,
  on: string,
): Promise<FleetOdometerBracketDto> =>
  get<FleetOdometerBracketDto>(
    `/fleet/maintenance/odometer-bracket${buildQuery({ vehicleId, on })}`,
  );
/**
 * The alarm projection, through the ODOMETER's door (`fleetOdometer.view`).
 *
 * There are two doors to one answer — see `listMaintenanceAlarmsForMaintenance`. Which one a
 * reader goes through is decided ONCE, by permission, inside `useMaintenanceAlarms`; nothing
 * calls either of these directly.
 */
export const listMaintenanceAlarms = (): Promise<FleetMaintenanceAlarmDto[]> =>
  get<FleetMaintenanceAlarmDto[]>('/fleet/odometer/alarms');
/**
 * The SAME projection, through the MAINTENANCE door (`fleetMaintenance.view`).
 *
 * Same `computeAlarms()` behind the same handler on the server — the paths differ only in the
 * permission they demand, so these two functions return the same rows for the same fleet and
 * exist solely so a maintenance reader is not asked for the odometer log's permission.
 */
export const listMaintenanceAlarmsForMaintenance = (): Promise<FleetMaintenanceAlarmDto[]> =>
  get<FleetMaintenanceAlarmDto[]>('/fleet/maintenance/alarms');
/**
 * Every registry car's last reading, ANY status — the car card's «آخر قراءة عداد». One route for
 * both audiences the alarms serve (`fleetOdometer.view` or `fleetMaintenance.view`); the alarm
 * list covers active cars only, so it cannot answer for a car out of service.
 */
export const listLatestReadings = (): Promise<FleetVehicleLatestReadingDto[]> =>
  get<FleetVehicleLatestReadingDto[]>('/fleet/odometer/latest-readings');
export const recordOdometer = (body: RecordFleetOdometer): Promise<FleetOdometerLogDto> =>
  post<FleetOdometerLogDto>('/fleet/odometer', body);
export const correctOdometer = (
  id: string,
  body: CorrectFleetOdometer,
): Promise<FleetOdometerLogDto> => patch<FleetOdometerLogDto>(`/fleet/odometer/${id}`, body);

// ── Maintenance visits (§4.2 — check-in / check-out / reopen) ───────────────
export const listMaintenanceVisits = (
  params: FleetListParams,
): Promise<Paginated<FleetMaintenanceVisitDto>> =>
  getPage<FleetMaintenanceVisitDto>(`/fleet/maintenance${buildQuery(params)}`);

export const checkInMaintenance = (
  body: CheckInFleetMaintenance,
): Promise<FleetMaintenanceVisitDto> => post<FleetMaintenanceVisitDto>('/fleet/maintenance', body);
export const checkOutMaintenance = (
  id: string,
  body: CheckOutFleetMaintenance,
): Promise<FleetMaintenanceVisitDto> =>
  post<FleetMaintenanceVisitDto>(`/fleet/maintenance/${id}/check-out`, body);
export const reopenMaintenance = (id: string, version: number): Promise<FleetMaintenanceVisitDto> =>
  post<FleetMaintenanceVisitDto>(`/fleet/maintenance/${id}/reopen`, { version });
export const updateMaintenance = (
  id: string,
  body: UpdateFleetMaintenance,
): Promise<FleetMaintenanceVisitDto> =>
  patch<FleetMaintenanceVisitDto>(`/fleet/maintenance/${id}`, body);
export const deleteMaintenance = (id: string): Promise<void> =>
  del<void>(`/fleet/maintenance/${id}`);

// ── Daily roster (§4.5 — the board comes back with every save; drag-ready) ──
export const getRosterDay = (date: string): Promise<FleetRosterDayDto> =>
  get<FleetRosterDayDto>(`/fleet/roster${buildQuery({ date })}`);
export const planRoster = (
  body: PlanFleetRoster,
): Promise<FleetRosterDayDto & { changedCount: number }> =>
  post<FleetRosterDayDto & { changedCount: number }>('/fleet/roster', body);

export const getFixedRoster = (): Promise<FleetFixedRosterDto> =>
  get<FleetFixedRosterDto>('/fleet/fixed-roster');
export const saveFixedRoster = (
  body: SaveFleetFixedRoster,
): Promise<FleetFixedRosterDto & { changedCount: number }> =>
  post<FleetFixedRosterDto & { changedCount: number }>('/fleet/fixed-roster', body);

// ── Accidents (§4.6, FR-10) ─────────────────────────────────────────────────
export const listAccidents = (params: FleetListParams): Promise<Paginated<FleetAccidentDto>> =>
  getPage<FleetAccidentDto>(`/fleet/accidents${buildQuery(params)}`);
/**
 * The figures under the list, over EVERY accident the filters match.
 *
 * Takes the filters and nothing else — no page, no size. The endpoint's schema is strict and has
 * no room for them, so a caller cannot narrow the sum to a page even by mistake.
 */
export const accidentSummary = (params: FleetListParams): Promise<FleetAccidentTotalsDto> =>
  get<FleetAccidentTotalsDto>(`/fleet/accidents/summary${buildQuery(params)}`);
/**
 * «خدت من مين او ادت ل مين» — one car's transfers, both directions, and what it has left. The same
 * `remaining` the server caps a new transfer by.
 */
export const accidentCarTransfers = (vehicleId: string): Promise<FleetAccidentCarTransfersDto> =>
  get<FleetAccidentCarTransfersDto>(`/fleet/accidents/transfers${buildQuery({ vehicleId })}`);
/** Remove one transfer: the amount goes back to the files it was drawn from. */
/** Every car with more than zero remaining — what «كود السيارة المأخوذ منها» offers. */
export const accidentCarBalances = (): Promise<FleetAccidentCarBalanceDto[]> =>
  get<FleetAccidentCarBalanceDto[]>('/fleet/accidents/car-balances');
export const voidAccidentTransfer = (accidentId: string, transferId: string): Promise<void> =>
  del<void>(`/fleet/accidents/${accidentId}/transfers/${transferId}`);
export const createAccident = (body: CreateFleetAccident): Promise<FleetAccidentDto> =>
  post<FleetAccidentDto>('/fleet/accidents', body);
export const updateAccident = (id: string, body: UpdateFleetAccident): Promise<FleetAccidentDto> =>
  patch<FleetAccidentDto>(`/fleet/accidents/${id}`, body);
export const setAccidentStatus = (
  id: string,
  body: SetFleetAccidentStatus,
): Promise<FleetAccidentDto> => post<FleetAccidentDto>(`/fleet/accidents/${id}/status`, body);
export const deleteAccident = (id: string): Promise<void> => del<void>(`/fleet/accidents/${id}`);

// ── Violations + grievances (§4.7, FR-9 — amounts and rollups are server-derived) ─
/**
 * One page of the register — and, on EVERY page alike, two sums over the WHOLE filter: every row
 * the filter finds, all pages, never only the rows a reader has loaded.
 *   · `meta.totalAmount` — every listed fine's amount, collected and owed (rev 1.35). The drivers'
 *     footer «إجمالي السائقين» prints it, so it follows «الحالة»: الكل is collected + owed.
 *   · `meta.outstandingAmount` — what is still owed (D03). Under the dashboard's owed links, which
 *     open the list at «غير محصّل» (`dset=false`), the two are equal, so the footer still names
 *     the «قائمة على السائقين» figure that opened it.
 */
export interface FleetViolationsPage {
  items: FleetViolationDto[];
  meta: FleetViolationsListMeta;
}
export const listViolations = async (params: FleetListParams): Promise<FleetViolationsPage> => {
  // `getPage` hands the envelope's `meta` through whole; this endpoint's carries both sums.
  const page = await getPage<FleetViolationDto>(`/fleet/violations${buildQuery(params)}`);
  return page as FleetViolationsPage;
};
export const violationRollup = (
  /** SEVERAL years, ORed — one comma-separated `year` parameter, which is what the API parses. */
  years: readonly number[] | undefined,
  /** SEVERAL cars, by the code the picker writes — resolved against the registry server-side. */
  vehicleCodes?: readonly string[],
  /** The vehicle set a dashboard link narrows the screen to — type, operation, branch ids. */
  vehicleSet: Pick<FleetViolationRollupQuery, 'typeIds' | 'operationIds' | 'branchIds'> = {},
): Promise<FleetViolationRollupDto[]> =>
  get<FleetViolationRollupDto[]>(
    `/fleet/violations/rollup${buildQuery({
      // Comma-separated, which is the shape `listQuery` parses on the other side.
      year: years === undefined ? undefined : years.map(String),
      vehicleCodes: vehicleCodes === undefined ? undefined : [...vehicleCodes],
      typeIds: vehicleSet.typeIds,
      operationIds: vehicleSet.operationIds,
      branchIds: vehicleSet.branchIds,
    })}`,
  );
export const recordVehicleViolation = (
  body: RecordFleetVehicleViolation,
): Promise<FleetViolationDto> => post<FleetViolationDto>('/fleet/violations/vehicle', body);
export const recordDriverViolation = (
  body: RecordFleetDriverViolation,
): Promise<FleetViolationDto> => post<FleetViolationDto>('/fleet/violations/driver', body);
export const updateViolation = (
  id: string,
  body: UpdateFleetViolation,
): Promise<FleetViolationDto> => patch<FleetViolationDto>(`/fleet/violations/${id}`, body);
/** One vehicle's driver fines in one act — all of them or none (see the contract). */
export const recordDriverViolations = (
  body: RecordFleetDriverViolations,
): Promise<FleetViolationDto[]> =>
  post<FleetViolationDto[]>('/fleet/violations/driver/batch', body);
export const setViolationCollected = (
  id: string,
  body: SetFleetViolationCollected,
): Promise<FleetViolationDto> =>
  patch<FleetViolationDto>(`/fleet/violations/${id}/collected`, body);
/**
 * Carry several driver fines onto one car's year-block — one request, all of them or none.
 *
 * N PATCHes would each carry their own `version`, so a stale one anywhere would leave the move
 * half-applied with nothing on the screen saying which half.
 */
export const moveViolations = (body: MoveFleetViolations): Promise<{ moved: number }> =>
  patch<{ moved: number }>('/fleet/violations/move', body);
/** Tick or untick a WHOLE (vehicle, year) — the board's own tick, one request rather than N. */
export const setRollupCollected = (body: SetRollupCollected): Promise<{ changed: number }> =>
  patch<{ changed: number }>('/fleet/violations/collected', body);
export const setGrievance = (body: SetFleetGrievance): Promise<FleetGrievanceDto> =>
  put<FleetGrievanceDto>('/fleet/violations/grievance', body);
export const deleteViolation = (id: string): Promise<void> => del<void>(`/fleet/violations/${id}`);
/**
 * «حدد السائق» (owner, 2026-12-14, B3): a «مجهول» fine gets a driver of its car's branch, once. The
 * server answers 409 when it is no longer «مجهول» at this version, and 400 `DRIVER_OUTSIDE_BRANCH`
 * when the driver is not one of that branch's drivers.
 */
export const nameViolationDriver = (
  id: string,
  body: NameFleetViolationDriver,
): Promise<FleetViolationDto> => patch<FleetViolationDto>(`/fleet/violations/${id}/driver`, body);
/** The naming dialog's only list: the drivers of the fine's car's branch, current or departed. */
export const violationDriverChoices = (id: string): Promise<FleetViolationDriverChoiceDto[]> =>
  get<FleetViolationDriverChoiceDto[]>(`/fleet/violations/${id}/driver-choices`);

/**
 * What the boot-time go-live steps recorded — the vehicle import, the drivers' licence scans.
 * Read-only: a run that needs starting, retrying or resetting is a code change, not a button.
 */
export const getFleetGoLiveRuns = (): Promise<FleetGoLiveRunsDto> =>
  get<FleetGoLiveRunsDto>('/fleet/go-live');

// ── Licensing board (التراخيص) ────────────────────────────────────────────────

/**
 * Every car whose licence class is a «… ت» one, its four papers beside it.
 *
 * Unpaginated: the board is a checklist read top to bottom, and which cars are on it is decided
 * by the registry rather than by anything the reader typed — so there is no page to ask for.
 */
export const licensingBoard = (): Promise<FleetLicensingRowDto[]> =>
  get<FleetLicensingRowDto[]>('/fleet/licensing');

/** Tick or untick ONE square. Answers with the refreshed board — the pair colours together. */
export const setLicensingMark = (body: SetFleetLicensingMark): Promise<FleetLicensingRowDto[]> =>
  post<FleetLicensingRowDto[]>('/fleet/licensing/mark', body);

// ── Fleet's own people ───────────────────────────────────────────────────────

/**
 * The people Fleet may name — its drivers, and nobody else.
 *
 * Read instead of HR's employee endpoint so a Fleet screen needs no HR grant: see
 * `FleetPersonDto`. Unpaginated, because every consumer is a lookup table a screen holds while it
 * renders, and «who is this id» must not depend on which page happened to be fetched.
 */
export const listFleetPeople = (includeExited = false): Promise<FleetPersonDto[]> =>
  get<FleetPersonDto[]>(`/fleet/people${includeExited ? '?includeExited=true' : ''}`);

// ── Insurance notices (الإخطارات) ─────────────────────────────────────────────
export const listNotices = (params: FleetListParams): Promise<Paginated<FleetNoticeDto>> =>
  getPage<FleetNoticeDto>(`/fleet/notices${buildQuery(params)}`);
/** «الإحصائيات» of the notices screen, over the same filters as the table. */
export const noticesSummary = (params: FleetListParams): Promise<FleetNoticesSummaryDto> =>
  get<FleetNoticesSummaryDto>(`/fleet/notices/summary${buildQuery(params)}`);
export const getNotice = (id: string): Promise<FleetNoticeDto> =>
  get<FleetNoticeDto>(`/fleet/notices/${id}`);
export const createNotice = (body: CreateFleetNotice): Promise<FleetNoticeDto> =>
  post<FleetNoticeDto>('/fleet/notices', body);
export const updateNotice = (id: string, body: UpdateFleetNotice): Promise<FleetNoticeDto> =>
  patch<FleetNoticeDto>(`/fleet/notices/${id}`, body);
export const deleteNotice = (id: string): Promise<void> => del<void>(`/fleet/notices/${id}`);
/** «✓» — close a notice (needs the cheque scan) or open it again. */
export const setNoticeDone = (id: string, body: SetFleetNoticeDone): Promise<FleetNoticeDto> =>
  post<FleetNoticeDto>(`/fleet/notices/${id}/done`, body);
export const uploadNoticeImage = (
  id: string,
  kind: FleetNoticeImageKind,
  file: File,
): Promise<FleetNoticeDto> => {
  const form = new FormData();
  form.append('file', file);
  return upload<FleetNoticeDto>(`/fleet/notices/${id}/images/${kind}`, form);
};
/** The BYTES — the file is guarded, so an `<img src>` could not fetch it. */
export const fetchNoticeImage = (id: string, kind: FleetNoticeImageKind): Promise<Blob> =>
  fetchBlob(`/fleet/notices/${id}/images/${kind}`);
export const deleteNoticeImage = (
  id: string,
  kind: FleetNoticeImageKind,
): Promise<FleetNoticeDto> => del<FleetNoticeDto>(`/fleet/notices/${id}/images/${kind}`);
export const getNoticeSettings = (template: FleetNoticeTemplate): Promise<FleetNoticeSettingsDto> =>
  get<FleetNoticeSettingsDto>(`/fleet/notices/settings/${template}`);
export const saveNoticeSettings = (
  template: FleetNoticeTemplate,
  body: SaveFleetNoticeSettings,
): Promise<FleetNoticeSettingsDto> =>
  put<FleetNoticeSettingsDto>(`/fleet/notices/settings/${template}`, body);

// ── Dealership invoices (التوكيل) — rows opened by the workshop check-out ──────
export const listDealershipInvoices = (
  params: FleetListParams,
): Promise<Paginated<FleetDealershipInvoiceDto>> =>
  getPage<FleetDealershipInvoiceDto>(`/fleet/dealership${buildQuery(params)}`);
export const dealershipSummary = (params: FleetListParams): Promise<FleetDealershipTotalsDto> =>
  get<FleetDealershipTotalsDto>(`/fleet/dealership/summary${buildQuery(params)}`);
export const updateDealershipInvoice = (
  id: string,
  body: UpdateFleetDealershipInvoice,
): Promise<FleetDealershipInvoiceDto> =>
  patch<FleetDealershipInvoiceDto>(`/fleet/dealership/${id}`, body);
export const deleteDealershipInvoice = (id: string): Promise<void> =>
  del<void>(`/fleet/dealership/${id}`);
export const uploadDealershipImage = (
  id: string,
  file: File,
): Promise<FleetDealershipInvoiceDto> => {
  const form = new FormData();
  form.append('file', file);
  return upload<FleetDealershipInvoiceDto>(`/fleet/dealership/${id}/image`, form);
};
/** The BYTES, as the licence image — the file is guarded, so an `<img src>` could not fetch it. */
export const fetchDealershipImage = (id: string): Promise<Blob> =>
  fetchBlob(`/fleet/dealership/${id}/image`);
export const deleteDealershipImage = (id: string): Promise<FleetDealershipInvoiceDto> =>
  del<FleetDealershipInvoiceDto>(`/fleet/dealership/${id}/image`);

// ── Fuel cards (الفيز) ────────────────────────────────────────────────────────
export const listFuelCards = (params: FleetListParams): Promise<Paginated<FleetFuelCardDto>> =>
  getPage<FleetFuelCardDto>(`/fleet/fuel-cards${buildQuery(params)}`);
export const fuelCardSummary = (params: FleetListParams): Promise<FleetFuelCardTotalsDto> =>
  get<FleetFuelCardTotalsDto>(`/fleet/fuel-cards/summary${buildQuery(params)}`);
export const revealFuelCardPassword = (id: string): Promise<FleetFuelCardSecretDto> =>
  get<FleetFuelCardSecretDto>(`/fleet/fuel-cards/${id}/password`);
export const createFuelCard = (body: CreateFleetFuelCard): Promise<FleetFuelCardDto> =>
  post<FleetFuelCardDto>('/fleet/fuel-cards', body);
export const updateFuelCard = (id: string, body: UpdateFleetFuelCard): Promise<FleetFuelCardDto> =>
  patch<FleetFuelCardDto>(`/fleet/fuel-cards/${id}`, body);
export const deleteFuelCard = (id: string): Promise<void> => del<void>(`/fleet/fuel-cards/${id}`);
/**
 * The photo, and (6d) its blurred thumbnail as the part `thumb` — made in the browser
 * (`lib/fuel-card-thumb.ts`); a photo sent without one reads «no thumbnail» (`imageThumb: false`).
 */
export const uploadFuelCardImage = (
  id: string,
  file: File,
  thumb?: Blob,
): Promise<FleetFuelCardDto> => {
  const form = new FormData();
  form.append('file', file);
  if (thumb !== undefined) form.append('thumb', thumb, 'thumb.jpg');
  return upload<FleetFuelCardDto>(`/fleet/fuel-cards/${id}/image`, form);
};
/**
 * The FULL photo — it shows the PIN on its sticker, so the server answers it only to a holder of
 * `fleetFuelCard.reveal` (403 otherwise). Never called without that grant.
 */
export const fetchFuelCardImage = (id: string): Promise<Blob> =>
  fetchBlob(`/fleet/fuel-cards/${id}/image`);
/** The photo's thumbnail (6d) — `fleetFuelCard.view`; 404 with no photo or no thumbnail. */
export const fetchFuelCardThumb = (id: string): Promise<Blob> =>
  fetchBlob(`/fleet/fuel-cards/${id}/image/thumb`);
/** Back-fills the thumbnail of the photo the card already has — `.edit` + `.reveal`. */
export const uploadFuelCardThumb = (id: string, thumb: Blob): Promise<FleetFuelCardDto> => {
  const form = new FormData();
  form.append('thumb', thumb, 'thumb.jpg');
  return upload<FleetFuelCardDto>(`/fleet/fuel-cards/${id}/image/thumb`, form);
};
export const deleteFuelCardImage = (id: string): Promise<FleetFuelCardDto> =>
  del<FleetFuelCardDto>(`/fleet/fuel-cards/${id}/image`);
export const requestFuelCharge = (
  id: string,
  body: RequestFleetFuelCharge,
): Promise<FleetFuelCardDto> => patch<FleetFuelCardDto>(`/fleet/fuel-cards/${id}/request`, body);
export const approveFuelCharge = (
  id: string,
  body: ApproveFleetFuelCharge,
): Promise<FleetFuelCardDto> => post<FleetFuelCardDto>(`/fleet/fuel-cards/${id}/approve`, body);
export const transferFuelBalance = (
  body: TransferFleetFuelBalance,
): Promise<FleetFuelTransferResultDto> =>
  post<FleetFuelTransferResultDto>('/fleet/fuel-cards/transfer', body);
/** Several transfers in one press — each one card to one card or more. */
export const transferFuelBatch = (
  body: TransferFleetFuelBatch,
): Promise<FleetFuelTransferBatchResultDto> =>
  post<FleetFuelTransferBatchResultDto>('/fleet/fuel-cards/transfers', body);
export const listFuelCardMovements = (
  params: FleetListParams,
): Promise<Paginated<FleetFuelCardMovementDto>> =>
  getPage<FleetFuelCardMovementDto>(`/fleet/fuel-cards/movements${buildQuery(params)}`);
export const updateFuelCardMovement = (
  id: string,
  body: UpdateFleetFuelCardMovement,
): Promise<FleetFuelCardMovementDto> =>
  patch<FleetFuelCardMovementDto>(`/fleet/fuel-cards/movements/${id}`, body);
export const deleteFuelCardMovement = (id: string): Promise<void> =>
  del<void>(`/fleet/fuel-cards/movements/${id}`);

// ── Receipts (خصم الإيصالات) and the custody ledger (العهدة) ─────────────────
export const listReceipts = (params: FleetListParams): Promise<Paginated<FleetReceiptDto>> =>
  getPage<FleetReceiptDto>(`/fleet/receipts${buildQuery(params)}`);
export const receiptSummary = (params: FleetListParams): Promise<FleetReceiptTotalsDto> =>
  get<FleetReceiptTotalsDto>(`/fleet/receipts/summary${buildQuery(params)}`);
export const createReceipt = (body: CreateFleetReceipt): Promise<FleetReceiptDto> =>
  post<FleetReceiptDto>('/fleet/receipts', body);
export const updateReceipt = (id: string, body: UpdateFleetReceipt): Promise<FleetReceiptDto> =>
  patch<FleetReceiptDto>(`/fleet/receipts/${id}`, body);
export const deleteReceipt = (id: string): Promise<void> => del<void>(`/fleet/receipts/${id}`);
export const uploadReceiptImage = (id: string, file: File): Promise<FleetReceiptDto> => {
  const form = new FormData();
  form.append('file', file);
  return upload<FleetReceiptDto>(`/fleet/receipts/${id}/image`, form);
};
export const fetchReceiptImage = (id: string): Promise<Blob> =>
  fetchBlob(`/fleet/receipts/${id}/image`);
export const deleteReceiptImage = (id: string): Promise<FleetReceiptDto> =>
  del<FleetReceiptDto>(`/fleet/receipts/${id}/image`);
export const custodySummary = (params: FleetListParams): Promise<FleetCustodySummaryDto> =>
  get<FleetCustodySummaryDto>(`/fleet/custody/summary${buildQuery(params)}`);
/** «لوحة تحكم» — the figures' filters, everything about them. */
export const custodyDashboard = (params: FleetListParams): Promise<FleetCustodyDashboardDto> =>
  get<FleetCustodyDashboardDto>(`/fleet/custody/dashboard${buildQuery(params)}`);
export const listCustodyMovements = (
  params: FleetListParams,
): Promise<Paginated<FleetCustodyMovementDto>> =>
  getPage<FleetCustodyMovementDto>(`/fleet/custody/movements${buildQuery(params)}`);

// ── Custody memos («المذكرات») — the receipts gathered onto his papers, per kind ──────────────
// Their own router under the custody prefix. Reads ride `fleetCustody.view`; writes need it and
// the matching «إيصالات العهدة» grant as well (`fleetReceipt.create|edit|delete`).
export const listCustodyMemos = (
  params: FleetListParams,
): Promise<Paginated<FleetCustodyMemoRowDto>> =>
  getPage<FleetCustodyMemoRowDto>(`/fleet/custody/memos${buildQuery(params)}`);
/** The strip's count, receipts and total over EVERY memo the filters match — never the page. */
export const custodyMemoTotals = (params: FleetListParams): Promise<FleetCustodyMemoTotalsDto> =>
  get<FleetCustodyMemoTotalsDto>(`/fleet/custody/memos/summary${buildQuery(params)}`);
/** «إيصالات لم تدخل أي مذكرة بعد» — one line per custody kind, zeros kept. */
export const custodyMemosOutside = (): Promise<FleetCustodyOutsideKindDto[]> =>
  get<FleetCustodyOutsideKindDto[]>('/fleet/custody/memos/outside');
/** What a memo of `kind` can hold: every receipt in no memo yet (and, editing, its own lines). */
export const custodyMemoCandidates = (
  query: FleetCustodyMemoCandidatesQuery,
): Promise<FleetCustodyMemoCandidatesDto> =>
  get<FleetCustodyMemoCandidatesDto>(
    `/fleet/custody/memos/candidates${buildQuery({ kind: query.kind, memoId: query.memoId })}`,
  );
export const getCustodyMemo = (id: string): Promise<FleetCustodyMemoDto> =>
  get<FleetCustodyMemoDto>(`/fleet/custody/memos/${id}`);
export const createCustodyMemo = (body: CreateFleetCustodyMemo): Promise<FleetCustodyMemoDto> =>
  post<FleetCustodyMemoDto>('/fleet/custody/memos', body);
export const updateCustodyMemo = (
  id: string,
  body: UpdateFleetCustodyMemo,
): Promise<FleetCustodyMemoDto> => patch<FleetCustodyMemoDto>(`/fleet/custody/memos/${id}`, body);
/** A soft delete: the row stays, its receipts go back to «لم تدخل أي مذكرة بعد». */
export const deleteCustodyMemo = (id: string): Promise<void> =>
  del<void>(`/fleet/custody/memos/${id}`);

// ── «إعداد المذكرات» — the names every paper prints with ───────────────────────────────────────
/** His own names (`version: null`) until somebody saves. */
export const getCustodyPaperSettings = (): Promise<FleetCustodyPaperSettingsDto> =>
  get<FleetCustodyPaperSettingsDto>('/fleet/custody/paper-settings');
export const saveCustodyPaperSettings = (
  body: SaveFleetCustodyPaperSettings,
): Promise<FleetCustodyPaperSettingsDto> =>
  put<FleetCustodyPaperSettingsDto>('/fleet/custody/paper-settings', body);

// ── The fund itself: «شحن / استعاضة / تسوية العهدة» and «سجل العهدة» ──────────────────────────
/** «إجمالي العهدة» and what made it — unfiltered; the tabs' badges and the ledger's tiles. */
export const getCustodyFundSummary = (): Promise<FleetCustodyFundSummaryDto> =>
  get<FleetCustodyFundSummaryDto>('/fleet/custody/fund/summary');
export const listCustodyLedger = (
  params: FleetListParams,
): Promise<Paginated<FleetCustodyLedgerRowDto>> =>
  getPage<FleetCustodyLedgerRowDto>(`/fleet/custody/fund/ledger${buildQuery(params)}`);
/** How many operations and spend lines the filters match — the count chip, never the page. */
export const custodyLedgerTotals = (
  params: FleetListParams,
): Promise<FleetCustodyLedgerTotalsDto> =>
  get<FleetCustodyLedgerTotalsDto>(`/fleet/custody/fund/ledger/summary${buildQuery(params)}`);
export const getCustodyOperation = (id: string): Promise<FleetCustodyOperationDto> =>
  get<FleetCustodyOperationDto>(`/fleet/custody/fund/operations/${id}`);
/** The memos not replenished yet, oldest number first, and the receipts in no memo. */
export const custodyReplenishCandidates = (): Promise<FleetCustodyReplenishCandidatesDto> =>
  get<FleetCustodyReplenishCandidatesDto>('/fleet/custody/fund/replenish/candidates');
/** The licence parts not settled yet — renewal and extension of one record are two. */
export const custodySettleCandidates = (): Promise<FleetCustodySettleCandidatesDto> =>
  get<FleetCustodySettleCandidatesDto>('/fleet/custody/fund/settle/candidates');
export const chargeCustody = (body: CreateFleetCustodyCharge): Promise<FleetCustodyOperationDto> =>
  post<FleetCustodyOperationDto>('/fleet/custody/fund/charge', body);
export const replenishCustody = (
  body: CreateFleetCustodyReplenishment,
): Promise<FleetCustodyOperationDto> =>
  post<FleetCustodyOperationDto>('/fleet/custody/fund/replenish', body);
export const settleCustody = (
  body: CreateFleetCustodySettlement,
): Promise<FleetCustodyOperationDto> =>
  post<FleetCustodyOperationDto>('/fleet/custody/fund/settle', body);
/** «تأكيد التحويل» — a held replenishment's money arrived: it is done, and the fund grows. */
export const confirmCustodyTransfer = (
  id: string,
  body: ConfirmFleetCustodyTransfer,
): Promise<FleetCustodyOperationDto> =>
  post<FleetCustodyOperationDto>(`/fleet/custody/fund/operations/${id}/transfer`, body);
/** «إلغاء الاستعاضة المعلّقة» — the letter stays, cancelled; its memos are free again. */
export const cancelCustodyReplenishment = (
  id: string,
  body: CancelFleetCustodyReplenishment,
): Promise<FleetCustodyOperationDto> =>
  post<FleetCustodyOperationDto>(`/fleet/custody/fund/operations/${id}/cancel`, body);

// ── Licensing expenses (مصروفات التراخيص) ─────────────────────────────────────
export const listLicenseExpenses = (
  params: FleetListParams,
): Promise<Paginated<FleetLicenseExpenseDto>> =>
  getPage<FleetLicenseExpenseDto>(`/fleet/license-expenses${buildQuery(params)}`);
export const licenseExpenseSummary = (
  params: FleetListParams,
): Promise<FleetLicenseExpenseTotalsDto> =>
  get<FleetLicenseExpenseTotalsDto>(`/fleet/license-expenses/summary${buildQuery(params)}`);
export const getLicenseExpense = (id: string): Promise<FleetLicenseExpenseDto> =>
  get<FleetLicenseExpenseDto>(`/fleet/license-expenses/${id}`);
export const createLicenseExpense = (
  body: CreateFleetLicenseExpense,
): Promise<FleetLicenseExpenseDto> => post<FleetLicenseExpenseDto>('/fleet/license-expenses', body);
export const updateLicenseExpense = (
  id: string,
  body: UpdateFleetLicenseExpense,
): Promise<FleetLicenseExpenseDto> =>
  patch<FleetLicenseExpenseDto>(`/fleet/license-expenses/${id}`, body);
export const deleteLicenseExpense = (id: string): Promise<void> =>
  del<void>(`/fleet/license-expenses/${id}`);
export const getLicenseExpenseSettings = (): Promise<FleetLicenseExpenseSettingsDto> =>
  get<FleetLicenseExpenseSettingsDto>('/fleet/license-expenses/settings');
export const saveLicenseExpenseSettings = (
  body: SaveFleetLicenseExpenseSettings,
): Promise<FleetLicenseExpenseSettingsDto> =>
  put<FleetLicenseExpenseSettingsDto>('/fleet/license-expenses/settings', body);
