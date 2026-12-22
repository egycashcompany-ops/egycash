// «لوحة تحكم الحركة» — the fixtures the dashboard's web specs share: one R1 answer with every section,
// one R2 answer, the custody screen's own reads, and a renderer that mounts the real page in the node
// test environment (`renderToStaticMarkup` over seeded caches — no DOM, no fetch).
//
// The figures agree with each other the way the server's do: ready = rows − in the workshop −
// licence expired (33 = 40 − 5 − 2); the registry = available + absent + inactive + suspended +
// licence expired (52 = 44 + 5 + 1 + 1 + 1); the matrix adds up to the active cars (40), and each
// branch's cars by operation kind add up to its column (Σ cash = 24, Σ ATM = 11, «أخرى» 5); the alarm
// rows are the first 8 of the 3 red + 6 yellow (red first, the most overdue first); the longest stays
// are the 5 oldest of the 6 open visits (the oldest first, = `oldest`); every exit bar list adds up
// to the exits (19). The licence rows are the first 6 of the 2 expired + 4 expiring + 2 soon cars
// (`more` the other 2), the drivers' rows all 6 of theirs (1 + 3 + 2, one on a suspended file).
// The custody fund ties: 300,000 − 97,794 + 81,908 − 124,139.46 = 159,974.54, and what waits for
// replenishment, 97,794 − 81,908 = 15,886 = 4,000 held + 5,566 in two memos + 6,320 in none.
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  FLEET_DASHBOARD_LICENCE_MONTHS,
  FLEET_DASHBOARD_PAGE_KEYS,
  FLEET_DASHBOARD_PAGELESS_SECTIONS,
  addDaysYmd,
  fleetDashboardGateKeys,
  type FleetCustodyFundSummaryDto,
  type FleetCustodyHeldLetterDto,
  type FleetCustodyLedgerRowDto,
  type FleetCustodyMemoRowDto,
  type FleetCustodyOutsideKindDto,
  type FleetCustodySettleCandidateDto,
  type FleetDashboardLicenceMonthDto,
  type FleetDashboardNowDto,
  type FleetDashboardPeriodDto,
  type FleetLicenseExpenseDto,
  type DataScope,
  type Locale,
  type MeDto,
  type Paginated,
} from '@ecms/contracts';
import { localeSlice } from '../../store/localeSlice';
import { authSlice } from '../../store/authSlice';
import { translate } from '../../platform/localization/i18n';
import { custodyQueryKeys } from './api/fleet-queries';
import { CUSTODY_LEDGER_PARAMS } from './components/CustodyDashboardFund';
import { fleetDashboardKeys } from './api/fleet-dashboard-queries';
import { periodLiveness } from './lib/fleet-dashboard-refresh';
import { readPeriodFilters, toPeriodQuery } from './lib/fleet-dashboard-url';
import { FleetDashboardPage } from './pages/FleetDashboardPage';

export const ar = (key: string, params?: Record<string, string | number>): string =>
  translate('ar', key, params);

export const B1 = '650000000000000000000101';
export const B2 = '650000000000000000000102';
export const T1 = '650000000000000000000201';
export const T2 = '650000000000000000000202';
export const OP_CASH = '650000000000000000000301';
export const OP_ATM = '650000000000000000000302';
export const SP_CASH = '650000000000000000000401';
export const SP_ATM = '650000000000000000000402';
export const DRIVER = '64b1f0dddddddddddddddd01';
export const WT_TYRES = '650000000000000000000511';
export const WT_BRAKES_FX = '650000000000000000000512';
export const WS_COMPANY_FX = '650000000000000000000611';
export const WS_HARAMAIN = '650000000000000000000612';

const ARMOURED = { ar: 'مصفحة', en: 'Armoured' };
const JEEP = { ar: 'جيب', en: 'Jeep' };
const COMPANY_WS = { ar: 'ورشة الشركة', en: 'Company workshop' };
const HARAMAIN_WS = { ar: 'ورشة الحرمين', en: 'Haramain workshop' };
const TYRES = { ar: 'كاوتش', en: 'Tyres' };
const BRAKES = { ar: 'فرامل', en: 'Brakes' };
/** Licence classes: a «ت» class is on the licensing board (its cars carry their paper stages). */
const BARQASH_T = { ar: 'برقاش ت', en: 'Barqash T' };
const BARQASH_M = { ar: 'برقاش م', en: 'Barqash M' };
const AGOUZA_T = { ar: 'العجوزة ت', en: 'Agouza T' };
const FIRST = { ar: 'اولى', en: 'First' };
const SECOND = { ar: 'تانيه', en: 'Second' };

type AlarmRow = NonNullable<FleetDashboardNowDto['maintenanceAlarm']>['rows'][number];
const alarmRow = (
  code: string,
  level: 'red' | 'yellow',
  remainingKm: number,
  typeName: AlarmRow['typeName'],
  lastServiceAt: string | null,
  inWorkshop: AlarmRow['inWorkshop'] = null,
): AlarmRow => ({
  vehicleId: `v${code}`,
  code,
  typeName,
  level,
  remainingKm,
  sinceServiceKm: 10_000 - remainingKm,
  intervalKm: 10_000,
  lastServiceAt,
  inWorkshop,
});

/** Cairo today, and the server's clock at 10:00 Cairo (EET, UTC+2, after the October change). */
type FuelCardRow = NonNullable<FleetDashboardNowDto['fuelCardList']>['rows'][number];
/** One row of «كروت تحتاج متابعة»: a wataniya card on a live car unless told otherwise. */
const fuelCard = (
  over: Partial<FuelCardRow> & Pick<FuelCardRow, 'cardId' | 'number' | 'code' | 'states'>,
): FuelCardRow => ({
  company: 'wataniya',
  vehicleId: over.code === null ? null : `v${over.code}`,
  typeName: over.code === null ? null : ARMOURED,
  vehicleDeleted: false,
  label: null,
  balance: 1240,
  requestedAmount: null,
  expiresAt: '2027-06-15',
  ...over,
});

export const TODAY = '2026-11-01';
export const AS_OF = '2026-11-01T08:00:00.000Z';

/** The twelve months of «التراخيص المستحقة للتجديد», from TODAY's month (the server's keys). */
export const LICENCE_MONTH_KEYS: readonly string[] = Array.from(
  { length: FLEET_DASHBOARD_LICENCE_MONTHS },
  (_, i) => `${2026 + Math.floor((10 + i) / 12)}-${String(((10 + i) % 12) + 1).padStart(2, '0')}`,
);
const licenceMonths = (counts: readonly number[]): FleetDashboardLicenceMonthDto[] =>
  LICENCE_MONTH_KEYS.map((key, i) => ({ key, count: counts[i] ?? 0 }));

export const NOW_DTO: FleetDashboardNowDto = {
  today: TODAY,
  asOf: AS_OF,
  branchId: null,
  scopeBranches: null,
  vehicles: {
    active: 40,
    outOfService: 2,
    disposed: 1,
    outOfServiceList: [
      { vehicleId: 'v154', code: '154', reason: 'حادث' },
      { vehicleId: 'v260', code: '260', reason: null },
    ],
  },
  roster: {
    date: TODAY,
    licenceRule: 'flag',
    rows: 40,
    ready: 33,
    inWorkshop: 5,
    licenceExpired: 2,
    readyManned: 28,
    unmanned: 5,
    unmannedCrewGap: 2,
    unmannedStalePlan: 1,
    unmannedNoCrew: 2,
    crewGap: { vehicles: 2, otherReasons: 0, covered: 3, stalePlan: 1 },
    registry: 52,
    available: 44,
    availableWithoutVehicle: 6,
    availableLicenceNotRecorded: 2,
    availableNoProfile: 1,
    absent: { attendance: 3, leave: 2 },
    profileInactive: 1,
    notEmployed: 1,
    licenceExpiredDrivers: 1,
    // The lists agree with the counts: 5 unmanned = 2 crewGap + 1 stalePlan + 2 noCrew + 0
    // unassigned (all five listed, class then code); 5 absent = 3 «تمام» + 2 leave, crew first.
    unmannedRows: [
      {
        vehicleId: 'v121',
        code: '121',
        typeName: { ar: 'مصفحة', en: 'Armoured' },
        branch: { id: B1, name: { ar: 'القاهرة', en: 'Cairo' } },
        mission: { ar: 'نقل نقدية', en: 'Cash transit' },
        why: 'crewGap',
        absent: { employeeId: 'e-abs-1', reason: 'fleetUnavailability' },
      },
      {
        vehicleId: 'v133',
        code: '133',
        typeName: { ar: 'مصفحة', en: 'Armoured' },
        branch: { id: B2, name: { ar: 'الجيزة', en: 'Giza' } },
        mission: null,
        why: 'crewGap',
        absent: { employeeId: 'e-abs-4', reason: 'hrLeave' },
      },
      {
        vehicleId: 'v145',
        code: '145',
        typeName: { ar: 'جيب', en: 'Jeep' },
        branch: { id: B1, name: { ar: 'القاهرة', en: 'Cairo' } },
        mission: null,
        why: 'stalePlan',
        absent: { employeeId: 'e-abs-2', reason: 'fleetUnavailability' },
      },
      {
        vehicleId: 'v162',
        code: '162',
        typeName: { ar: 'جيب', en: 'Jeep' },
        branch: null,
        mission: null,
        why: 'noCrew',
        absent: null,
      },
      {
        vehicleId: 'v170',
        code: '170',
        typeName: { ar: 'مصفحة', en: 'Armoured' },
        branch: { id: B2, name: { ar: 'الجيزة', en: 'Giza' } },
        mission: null,
        why: 'noCrew',
        absent: null,
      },
    ],
    unmannedUnassigned: 0,
    absentDrivers: [
      {
        employeeId: 'e-abs-1',
        reason: 'fleetUnavailability',
        crewVehicle: { vehicleId: 'v121', code: '121' },
      },
      { employeeId: 'e-abs-4', reason: 'hrLeave', crewVehicle: { vehicleId: 'v133', code: '133' } },
      { employeeId: 'e-abs-2', reason: 'fleetUnavailability', crewVehicle: null },
      { employeeId: 'e-abs-3', reason: 'fleetUnavailability', crewVehicle: null },
      { employeeId: 'e-abs-5', reason: 'hrLeave', crewVehicle: null },
    ],
  },
  workshop: {
    open: 6,
    // The four parts add up to `open` (D06): no disposed car and no visit without a registry car here.
    openActive: 5,
    openOutOfService: 1,
    openDisposed: 0,
    openNoCar: 0,
    oldest: { vehicleId: 'v141', code: '141', inDate: '2026-10-23', days: 9, deleted: false },
    // The 5 oldest of the 6 open visits, the oldest first (`oldest` = the first).
    longest: [
      {
        visitId: 'w141',
        vehicleId: 'v141',
        code: '141',
        deleted: false,
        typeName: ARMOURED,
        inDate: '2026-10-23',
        days: 9,
        workshop: COMPANY_WS,
        workType: BRAKES,
      },
      {
        visitId: 'w158',
        vehicleId: 'v158',
        code: '158',
        deleted: false,
        typeName: JEEP,
        inDate: '2026-10-26',
        days: 6,
        workshop: HARAMAIN_WS,
        workType: TYRES,
      },
      {
        visitId: 'w187',
        vehicleId: 'v187',
        code: '187',
        deleted: false,
        typeName: ARMOURED,
        inDate: '2026-10-29',
        days: 3,
        workshop: COMPANY_WS,
        workType: null,
      },
      {
        visitId: 'w203',
        vehicleId: 'v203',
        code: '203',
        deleted: false,
        typeName: JEEP,
        inDate: '2026-10-31',
        days: 1,
        workshop: null,
        workType: BRAKES,
      },
      {
        visitId: 'w1',
        vehicleId: 'v231',
        code: '231',
        deleted: false,
        typeName: ARMOURED,
        inDate: TODAY,
        days: 0,
        workshop: HARAMAIN_WS,
        workType: TYRES,
      },
    ],
  },
  // 3 red (one past the limit) and 6 yellow; the table's 8 rows: red first, the most overdue first.
  maintenanceAlarm: {
    red: 3,
    overdue: 1,
    yellow: 6,
    codes: null,
    redKm: 300,
    yellowKm: 1000,
    rows: [
      alarmRow('141', 'red', -120, ARMOURED, '2026-06-02', { workshop: COMPANY_WS }),
      alarmRow('127', 'red', 140, ARMOURED, '2026-06-19'),
      alarmRow('166', 'red', 260, JEEP, null),
      alarmRow('112', 'yellow', 420, JEEP, '2026-07-04'),
      alarmRow('139', 'yellow', 560, ARMOURED, '2026-07-11'),
      alarmRow('174', 'yellow', 700, ARMOURED, '2026-07-20'),
      alarmRow('190', 'yellow', 830, JEEP, '2026-07-28'),
      alarmRow('214', 'yellow', 950, null, '2026-08-03'),
    ],
  },
  noReading: {
    days: 3,
    stale: [
      { vehicleId: 'v304', code: '304', lastDate: '2026-10-28' },
      { vehicleId: 'v112', code: '112', lastDate: '2026-10-22' },
    ],
    neverRead: [{ vehicleId: 'v318', code: '318' }],
    // The counts are the lists'; the rows the longest gap first (lastDate asc), days to TODAY.
    staleCount: 2,
    neverReadCount: 1,
    staleRows: [
      { vehicleId: 'v112', code: '112', typeName: JEEP, lastDate: '2026-10-22', days: 10 },
      { vehicleId: 'v304', code: '304', typeName: ARMOURED, lastDate: '2026-10-28', days: 4 },
    ],
    neverReadRows: [{ vehicleId: 'v318', code: '318', typeName: JEEP }],
  },
  distributionVehicles: {
    branches: [
      { id: B1, name: { ar: 'القاهرة', en: 'Cairo' } },
      { id: B2, name: { ar: 'الجيزة', en: 'Giza' } },
    ],
    rows: [
      {
        typeId: T1,
        name: { ar: 'مصفحة', en: 'Armoured' },
        counts: { [B1]: 16, [B2]: 8 },
        noBranch: 0,
        total: 24,
      },
      {
        typeId: T2,
        name: { ar: 'جيب', en: 'Jeep' },
        counts: { [B1]: 9, [B2]: 6 },
        noBranch: 1,
        total: 16,
      },
    ],
    totals: { counts: { [B1]: 25, [B2]: 14 }, noBranch: 1, total: 40 },
    branchCount: 2,
    cash: { vehicles: 24, operationIds: [OP_CASH] },
    atm: { vehicles: 11, operationIds: [OP_ATM] },
    // Each column by operation kind (25 = 15 + 7 + 3, 14 = 8 + 4 + 2, «بلا فرع» 1 = 1 + 0 + 0).
    kinds: {
      [B1]: { cash: 15, atm: 7, other: 3 },
      [B2]: { cash: 8, atm: 4, other: 2 },
    },
    noBranchKinds: { cash: 1, atm: 0, other: 0 },
    other: { vehicles: 5 },
  },
  distributionDrivers: {
    total: 52,
    cash: { drivers: 31, legacy: 2, specializationIds: [SP_CASH] },
    atm: { drivers: 15, legacy: 1, specializationIds: [SP_ATM] },
  },
  licenceVehicles: {
    warnDays: 30,
    expired: 2,
    expiring: 4,
    soon: 2,
    outOfServiceExpired: 1,
    // The «ت» cars carry their paper stages (the board's own); one car has no make or class recorded.
    list: [
      {
        vehicleId: 'v249',
        code: '249',
        expiresAt: '2026-10-14',
        days: -18,
        typeName: ARMOURED,
        licenceClass: BARQASH_T,
        papers: { insurance: 'open', tax: 'done' },
      },
      {
        vehicleId: 'v118',
        code: '118',
        expiresAt: '2026-10-26',
        days: -6,
        typeName: JEEP,
        licenceClass: BARQASH_M,
        papers: null,
      },
      {
        vehicleId: 'v152',
        code: '152',
        expiresAt: '2026-11-05',
        days: 4,
        typeName: ARMOURED,
        licenceClass: AGOUZA_T,
        papers: { insurance: 'none', tax: 'open' },
      },
      {
        vehicleId: 'v211',
        code: '211',
        expiresAt: '2026-11-09',
        days: 8,
        typeName: null,
        licenceClass: null,
        papers: null,
      },
      {
        vehicleId: 'v297',
        code: '297',
        expiresAt: '2026-11-17',
        days: 16,
        typeName: ARMOURED,
        licenceClass: BARQASH_M,
        papers: null,
      },
      {
        vehicleId: 'v176',
        code: '176',
        expiresAt: '2026-11-24',
        days: 23,
        typeName: JEEP,
        licenceClass: BARQASH_T,
        papers: { insurance: 'open', tax: 'open' },
      },
    ],
    more: 2,
    papersFailed: false,
    // This month holds the 4 expiring cars; the 2 «soon» ones run out in December.
    months: licenceMonths([4, 2, 5, 3, 0, 6, 2, 1, 4, 3, 0, 2]),
  },
  licenceDrivers: {
    warnDays: 30,
    expired: 1,
    expiring: 3,
    soon: 2,
    notRecorded: 2,
    unregistered: 1,
    months: licenceMonths([3, 2, 1, 4, 2, 0, 3, 1, 2, 2, 1, 0]),
    // All 6 (1 expired + 3 expiring + 2 soon): the expired one on a suspended file.
    list: {
      rows: [
        { id: '520', days: -4, licenceType: FIRST, active: false },
        { id: '487', days: 4, licenceType: SECOND, active: true },
        { id: '553', days: 11, licenceType: FIRST, active: true },
        { id: '702', days: 22, licenceType: null, active: true },
        { id: '438', days: 36, licenceType: FIRST, active: true },
        { id: '611', days: 51, licenceType: SECOND, active: true },
      ].map(({ id, days, licenceType, active }) => ({
        profileId: `p${id}`,
        employeeId: `e${id}`,
        expiresAt: addDaysYmd(TODAY, days),
        days,
        licenceType,
        active,
      })),
      more: 0,
    },
  },
  papers: { insurance: 3, tax: 1 },
  // The flagged cards («كروت تحتاج متابعة») are these figures' cards: 1 expired, 4 with a request,
  // 3 below yellow (1 of them below red, with a request too) and 3 expiring = 10 cards, the first 8
  // listed in the server's order (first state, then the car's code, a card on no car last); the one
  // card on no car is the company view's alone (`unassigned`).
  fuelCards: { warnDays: 30, expired: 1, expiring: 3, nearest: '2026-11-09' },
  fuelCharging: {
    wataniya: 84200,
    chillout: 31750,
    requested: { count: 4, amount: 6500 },
    low: { belowYellow: 3, belowRed: 1, yellowAt: 300, redAt: 100 },
    charged24h: 7500,
    cards: 24,
    companyCards: { wataniya: 15, chillout: 9 },
    unassigned: { count: 1, balance: 210 },
  },
  fuelCardList: {
    rows: [
      fuelCard({
        cardId: 'k1',
        number: '7045112000984417',
        code: '290',
        expiresAt: '2026-10-28',
        states: ['expired'],
      }),
      fuelCard({
        cardId: 'k2',
        number: '7045112000982583',
        code: '214',
        balance: 65,
        requestedAmount: 2000,
        states: ['critical', 'requested'],
      }),
      fuelCard({
        cardId: 'k3',
        number: '7045112000986390',
        code: '122',
        requestedAmount: 1500,
        states: ['requested'],
      }),
      fuelCard({
        cardId: 'k4',
        number: '7045112000981724',
        code: '167',
        requestedAmount: 1500,
        states: ['requested'],
      }),
      // A car deleted from the registry since: counted by its last branch, opened by the number.
      fuelCard({
        cardId: 'k5',
        company: 'chillout',
        number: '6011000000005068',
        code: '305',
        vehicleDeleted: true,
        requestedAmount: 1500,
        states: ['requested'],
      }),
      fuelCard({
        cardId: 'k6',
        company: 'chillout',
        number: '6011000000009472',
        code: '156',
        balance: 240,
        states: ['low'],
      }),
      // A card on no car: named by its label, in the company view only.
      fuelCard({
        cardId: 'k7',
        company: 'chillout',
        number: '6011000000000736',
        code: null,
        label: 'سفر 1',
        balance: 210,
        states: ['low'],
      }),
      fuelCard({
        cardId: 'k8',
        number: '7045112000980071',
        code: '141',
        expiresAt: '2026-11-09',
        states: ['expiring'],
      }),
    ],
    total: 10,
  },
  // Each company's last read sheet as it stood at its read: one with lines still undecided.
  fuelSheets: {
    wataniya: {
      sheetDate: '2026-10-29',
      readDay: '2026-10-29',
      differing: 5,
      undecided: 2,
      undecidedNet: -340.5,
    },
    chillout: {
      sheetDate: '2026-10-27',
      readDay: '2026-10-28',
      differing: 3,
      undecided: 0,
      undecidedNet: 0,
    },
  },
  // The three open notices missing an attachment, the oldest notice day first and the undated
  // (carless) one last: two miss a licence image, two the cheque image.
  notices: {
    open: 4,
    missingAny: 3,
    missingLicences: 2,
    missingCheckImage: 2,
    rows: [
      {
        noticeId: 'n1',
        template: 'misrInsurance',
        vehicleId: 'v207',
        code: '207',
        typeName: ARMOURED,
        noticeNumber: '24117',
        noticeDate: '2026-10-12',
        missing: { vehicleLicense: false, driverLicense: false, checkImage: true },
      },
      {
        noticeId: 'n2',
        template: 'deltaInsurance',
        vehicleId: 'v295',
        code: '295',
        typeName: JEEP,
        noticeNumber: '24130',
        noticeDate: '2026-10-20',
        missing: { vehicleLicense: true, driverLicense: false, checkImage: true },
      },
      {
        noticeId: 'n3',
        template: 'misrInsurance',
        vehicleId: null,
        code: null,
        typeName: null,
        noticeNumber: '7001',
        noticeDate: null,
        missing: { vehicleLicense: true, driverLicense: true, checkImage: false },
      },
    ],
  },
  dealershipPending: { rows: 3 },
  accidentsOpen: { count: 5, remaining: 23400 },
  violationsYear: {
    year: 2026,
    company: 4200,
    drivers: {
      total: 2250,
      attributed: 1650,
      unknown: { amount: 450, count: 3 },
      unlinked: { amount: 150, count: 1 },
    },
    total: 6450,
  },
  // Every year still owed: this year's (violationsYear) plus older statements and fines.
  violationsOpen: {
    company: { amount: 5600, count: 9 },
    // The drivers' parts add up to their total, amount and fines: 2,300 + 500 + 250 = 3,050, 5 + 1 + 1.
    drivers: {
      total: { amount: 3050, count: 7 },
      attributed: { amount: 2300, count: 5, drivers: 4 },
      unknown: { amount: 500, count: 1 },
      unlinked: { amount: 250, count: 1 },
    },
    total: { amount: 8650, count: 16 },
    // Of them, the fines on cars the registry never had (the company view only).
    bookOnly: { company: { amount: 1200, count: 2 }, drivers: { amount: 250, count: 1 } },
  },
  alerts: [
    { id: 'maintenanceRed', level: 'red', count: 3 },
    { id: 'vehicleLicenceExpired', level: 'red', count: 2 },
    { id: 'driverLicenceExpired', level: 'red', count: 1 },
    { id: 'fuelCardExpired', level: 'red', count: 1 },
    { id: 'crewAbsent', level: 'orange', count: 2 },
    { id: 'fuelRequests', level: 'orange', count: 4 },
    { id: 'fuelLow', level: 'orange', count: 3 },
    { id: 'dealershipPending', level: 'orange', count: 3 },
    { id: 'noticesMissing', level: 'orange', count: 3 },
    { id: 'noReading', level: 'orange', count: 2 },
  ],
  vehicleScope: null,
  unavailable: [],
};

export const PERIOD_DTO: FleetDashboardPeriodDto = {
  today: TODAY,
  asOf: AS_OF,
  range: { preset: 'thisMonth', from: TODAY, to: TODAY, days: 1, granularity: 'day' },
  vehicleScope: {
    count: null,
    typeIds: [],
    operationIds: [],
    vehicleCodes: [],
    branchId: null,
    scopeBranches: null,
  },
  km: {
    total: 4896,
    invalidRows: 0,
    perVehicleAvg: 122.4,
    // 41 active, one of them in the workshop all month: of = 41 − 1 − 0; every counted car read.
    coverage: { withReadings: 40, of: 40, active: 41, inWorkshop: 1, joinedAfter: 0 },
    noDistance: { cars: 0, neverRead: 0, codes: [], neverReadCodes: [] },
    invalidList: [],
    confirmedThrough: null,
    closedDays: 0,
    average: null,
    buckets: [],
    spans: { km: 0, count: 0 },
    byBranch: [],
    byType: null,
    unregistered: 0,
    bookOnRegistered: 0,
    top5: [],
    bottom5: [],
    withoutReadings: [],
  },
  // By EXIT day: each bar list adds up to the 19; one old-book exit (unranked).
  exits: {
    count: 19,
    avgStayDays: 2.6,
    byWorkType: [
      { id: WT_TYRES, name: TYRES, count: 11 },
      { id: WT_BRAKES_FX, name: BRAKES, count: 8 },
    ],
    byWorkshop: [
      { id: WS_COMPANY_FX, name: COMPANY_WS, count: 12 },
      { id: WS_HARAMAIN, name: HARAMAIN_WS, count: 7 },
    ],
    topVehicles: [
      {
        vehicleId: 'v295',
        code: '295',
        typeName: JEEP,
        visits: 2,
        lastInDate: '2026-10-29',
        lastWorkType: BRAKES,
      },
      {
        vehicleId: 'v207',
        code: '207',
        typeName: ARMOURED,
        visits: 1,
        lastInDate: '2026-10-30',
        lastWorkType: TYRES,
      },
    ],
    unregistered: 1,
  },
  accidents: {
    count: 4,
    open: 2,
    undated: 0,
    // The four files as they stand now: 2,500 + 600 − 2,300 + 400 − 200 = 1,000 (the closed ones owe 0).
    totals: {
      amountCollected: 2500,
      companyCost: 600,
      paidAmount: 2300,
      transferredIn: 400,
      transferredOut: 200,
      remaining: 1000,
    },
  },
  accidentList: null,
  // The month read of the overview and of «توزيع السيارات» draws none of the period-only parts:
  // the period specs seed them (PERIOD_FULL, PERIOD_YEAR).
  violations: null,
  violationList: null,
  opex: null,
  opexSeries: null,
  custodyStates: null,
  dealership: null,
  dealershipList: null,
  licenceSpend: null,
  unavailable: [],
};

// ── The custody screen's own reads (D3) ───────────────────────────────────────────────────────

const outside = (
  kind: FleetCustodyOutsideKindDto['kind'],
  count: number,
  total: number,
  stale: [number, number],
): FleetCustodyOutsideKindDto => ({
  kind,
  count,
  total,
  oldest: '2026-09-07',
  stale: { count: stale[0], total: stale[1] },
});

/** One kind with receipts past 30 days: ONE stale line on the fund's banner. */
export const CUSTODY_OUTSIDE: FleetCustodyOutsideKindDto[] = [
  outside('maintenance', 3, 5720, [0, 0]),
  outside('wash', 4, 600, [2, 300]),
];

/**
 * A day `n` days before the browser's own day — the custody board ages its rows by the clock, so a
 * row that must stay under 30 days old is dated from it; a late row has a fixed day long past.
 */
const daysAgo = (n: number): string => addDaysYmd(new Date().toISOString().slice(0, 10), -n);
const STAMP = '2026-11-01T08:00:00.000Z';

/** «في انتظار التحويل»: one letter, its three memos (4,000.00 over 17 receipts). */
export const CUSTODY_HELD_LETTER: FleetCustodyHeldLetterDto = {
  id: 'op-held',
  date: '2026-10-28',
  from: '2026-10-19',
  to: '2026-10-26',
  amount: 4000,
  receipts: 17,
  memos: [
    { id: 'm41', no: 41, kind: 'fuel', name: '', date: '2026-10-26', receipts: 9, total: 1850 },
    { id: 'm42', no: 42, kind: 'tyres', name: '', date: '2026-10-26', receipts: 2, total: 1400 },
    { id: 'm43', no: 43, kind: 'wash', name: '', date: '2026-10-26', receipts: 6, total: 750 },
  ],
};

export const CUSTODY_FUND: FleetCustodyFundSummaryDto = {
  fundTotal: 159974.54,
  charged: { count: 2, amount: 300000 },
  spent: { count: 126, amount: 97794 },
  replenished: { count: 1, amount: 81908, memos: 5 },
  settled: { count: 1, amount: 124139.46, parts: 3 },
  held: { count: 1, amount: 4000, memos: 3, receipts: 17, letters: [CUSTODY_HELD_LETTER] },
  cancelled: { count: 1, amount: 2500 },
  operations: 6,
  memos: { count: 10, pending: 2, pendingTotal: 5566 },
  outside: CUSTODY_OUTSIDE,
  // Batch 3's «العمليات المحذوفة» pill: none deleted, so the fund reads as it always did.
  deleted: { count: 0 },
};

const pendingMemo = (
  id: string,
  no: number,
  kind: FleetCustodyMemoRowDto['kind'],
  date: string,
  receipts: number,
  total: number,
): FleetCustodyMemoRowDto => ({
  id,
  no,
  kind,
  name: '',
  date,
  from: date,
  to: date,
  receipts,
  total,
  replenishment: null,
  version: 0,
  createdAt: STAMP,
  updatedAt: STAMP,
});
/** The two memos not replenished yet (5,566.00), the oldest first: one past 30 days. */
export const CUSTODY_PENDING_MEMOS: FleetCustodyMemoRowDto[] = [
  pendingMemo('m39', 39, 'maintenance', '2026-09-15', 7, 3416),
  pendingMemo('m44', 44, 'fuel', daysAgo(3), 11, 2150),
];

const settlePart = (
  expenseId: string,
  part: FleetCustodySettleCandidateDto['part'],
  date: string,
  codes: string[],
  visa: number,
  cash: number,
): FleetCustodySettleCandidateDto => ({
  expenseId,
  part,
  date,
  cars: codes.length,
  codes,
  visaTotal: visa,
  cashTotal: cash,
  total: visa + cash,
  expense: { id: expenseId, date } as unknown as FleetLicenseExpenseDto,
});
/**
 * «تنتظر التسوية»: seven licence parts (past the dashboard's six), the oldest first — one past 30
 * days; 10,320.00 in all, well inside the fund.
 */
export const CUSTODY_SETTLE_PARTS: FleetCustodySettleCandidateDto[] = [
  settlePart('lx1', 'renewal', '2026-09-25', ['249', '118'], 2400, 1200),
  settlePart('lx2', 'renewal', daysAgo(8), ['152'], 900, 300),
  settlePart('lx2', 'extension', daysAgo(8), ['152'], 600, 0),
  settlePart('lx3', 'renewal', daysAgo(6), ['211', '297'], 1500, 600),
  settlePart('lx4', 'extension', daysAgo(5), ['176'], 450, 150),
  settlePart('lx5', 'renewal', daysAgo(3), ['133'], 800, 400),
  settlePart('lx6', 'renewal', daysAgo(2), ['141'], 700, 320),
];

const ledgerLine = (over: Partial<FleetCustodyLedgerRowDto>): FleetCustodyLedgerRowDto => ({
  id: 'x',
  op: 'charge',
  status: 'done',
  date: '2026-09-01',
  dateTo: null,
  letterDate: null,
  amount: 0,
  before: 0,
  after: 0,
  latest: false,
  reason: null,
  from: null,
  to: null,
  memos: null,
  licence: null,
  receipts: null,
  byKind: null,
  memoNos: null,
  transfer: null,
  cancellation: null,
  ...over,
});
const spendRun = (from: string, to: string, amount: number, after: number, receipts: number) =>
  ledgerLine({
    id: `spend:${from}:${to}`,
    op: 'spend',
    date: from,
    dateTo: to,
    amount: -amount,
    before: after + amount,
    after,
    receipts,
    byKind: {
      maintenance: { count: receipts, amount, outside: 0 },
      fuel: { count: 0, amount: 0, outside: 0 },
      tyres: { count: 0, amount: 0, outside: 0 },
      wash: { count: 0, amount: 0, outside: 0 },
    },
    memoNos: [],
  });
/**
 * «سجل العهدة» newest first, as the board reads it (`CUSTODY_LEDGER_PARAMS`): two charges, four
 * «صرف» runs (97,794.00 over the 126 receipts), the 05/10 settlement, the transferred replenishment
 * (with its reference), a cancelled one and the held one — the fund after the latest done line is
 * 159,974.54.
 */
export const CUSTODY_LEDGER: Paginated<FleetCustodyLedgerRowDto> = (() => {
  const items: FleetCustodyLedgerRowDto[] = [
    ledgerLine({
      id: 'op-held',
      op: 'replenish',
      status: 'held',
      date: '2026-10-28',
      amount: 4000,
      before: 159974.54,
      after: 159974.54,
      from: '2026-10-19',
      to: '2026-10-26',
      memos: { count: 3, kinds: ['fuel', 'tyres', 'wash'] },
    }),
    ledgerLine({
      id: 'op-cancelled',
      op: 'replenish',
      status: 'cancelled',
      date: '2026-10-20',
      amount: 2500,
      before: 159974.54,
      after: 159974.54,
      memos: { count: 1, kinds: ['wash'] },
      cancellation: { reason: '', byName: null, at: STAMP },
    }),
    { ...spendRun('2026-10-13', '2026-10-18', 5286, 159974.54, 8), latest: true },
    ledgerLine({
      id: 'op-replenish',
      op: 'replenish',
      date: '2026-10-12',
      letterDate: '2026-10-08',
      amount: 81908,
      before: 83352.54,
      after: 165260.54,
      from: '2026-09-02',
      to: '2026-10-04',
      memos: { count: 5, kinds: ['maintenance', 'fuel', 'tyres', 'wash'] },
      transfer: { date: '2026-10-12', reference: '58203', note: '', byName: null, at: STAMP },
    }),
    spendRun('2026-10-06', '2026-10-11', 10000, 83352.54, 14),
    ledgerLine({
      id: 'op-settle',
      op: 'settle',
      date: '2026-10-05',
      amount: -124139.46,
      before: 217492,
      after: 93352.54,
      licence: { renewal: { count: 2, cars: 9 }, extension: { count: 1, cars: 3 } },
    }),
    spendRun('2026-09-22', '2026-10-04', 42508, 217492, 56),
    ledgerLine({
      id: 'op-charge-2',
      op: 'charge',
      date: '2026-09-21',
      amount: 150000,
      before: 110000,
      after: 260000,
    }),
    spendRun('2026-09-02', '2026-09-20', 40000, 110000, 48),
    ledgerLine({
      id: 'op-charge-1',
      op: 'charge',
      date: '2026-09-01',
      amount: 150000,
      after: 150000,
    }),
  ];
  return { items, meta: { page: 1, pageSize: 100, totalItems: items.length, totalPages: 1 } };
})();

export const seedCustody = (qc: QueryClient): void => {
  qc.setQueryData(custodyQueryKeys.fund(), CUSTODY_FUND);
  qc.setQueryData(custodyQueryKeys.candidates('replenish'), {
    memos: CUSTODY_PENDING_MEMOS,
    outside: CUSTODY_OUTSIDE,
    fundTotal: CUSTODY_FUND.fundTotal,
    chargedTotal: 300000,
  });
  qc.setQueryData(custodyQueryKeys.candidates('settle'), {
    parts: CUSTODY_SETTLE_PARTS,
    fundTotal: CUSTODY_FUND.fundTotal,
  });
  qc.setQueryData(custodyQueryKeys.ledger(CUSTODY_LEDGER_PARAMS), CUSTODY_LEDGER);
};

// ── Mounting the page ─────────────────────────────────────────────────────────────────────────

/** Every key the page's gates name, and the attendance screen's guard (a secondary link). */
export const ALL_KEYS: readonly string[] = [...FLEET_DASHBOARD_PAGE_KEYS, 'fleetAvailability.view'];
/**
 * ALL_KEYS and the PAGELESS sections' keys («مصروفات التراخيص»: it reads R2 but opens no page) —
 * a reader who sees every part of every tab.
 */
export const EVERY_KEY: readonly string[] = [
  ...ALL_KEYS,
  ...FLEET_DASHBOARD_PAGELESS_SECTIONS.flatMap((section) => fleetDashboardGateKeys(section)),
];

export const PERIOD_KEY = fleetDashboardKeys.period('live', { preset: 'thisMonth' });

/** R2's key for the filters a dashboard URL's address bar holds — the page's own read. */
export const pagePeriodKey = (url: string): readonly unknown[] => {
  const query = toPeriodQuery(readPeriodFilters(new URL(url, 'http://x').searchParams));
  return fleetDashboardKeys.period(periodLiveness(query, TODAY), query);
};

/**
 * The caches the page reads: R1 (`now`), «هذا الشهر» with no filter (`period`, the default page key
 * and the month read), the custody screen's reads, and — `page` — an R2 answer under the key the
 * URL's filters make (the page's own read when the address bar holds filters), beside R1.
 */
export const dashboardClient = (
  seed: {
    now?: FleetDashboardNowDto | null;
    period?: FleetDashboardPeriodDto | null;
    custody?: boolean;
    page?: { url: string; dto: FleetDashboardPeriodDto };
  } = {},
): QueryClient => {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity, refetchOnMount: false } },
  });
  if (seed.now !== null) qc.setQueryData(fleetDashboardKeys.now, seed.now ?? NOW_DTO);
  if (seed.period !== null) qc.setQueryData(PERIOD_KEY, seed.period ?? PERIOD_DTO);
  if (seed.page !== undefined) qc.setQueryData(pagePeriodKey(seed.page.url), seed.page.dto);
  if (seed.custody !== false) seedCustody(qc);
  return qc;
};

export const renderDashboard = ({
  permissions = ALL_KEYS,
  url = '/fleet',
  client = dashboardClient(),
  locale = 'ar',
  scopes = {},
}: {
  permissions?: readonly string[];
  url?: string;
  client?: QueryClient;
  locale?: Locale;
  /** A key held below organization scope (a branch holder's): every other key is organization-wide. */
  scopes?: Readonly<Record<string, DataScope>>;
} = {}): string => {
  const store = configureStore({
    reducer: { locale: localeSlice.reducer, auth: authSlice.reducer },
    preloadedState: {
      locale: { locale, dir: locale === 'ar' ? ('rtl' as const) : ('ltr' as const) },
      auth: {
        me: {
          id: 'u1',
          permissions: Object.fromEntries(
            permissions.map((key) => [key, scopes[key] ?? 'organization']),
          ),
        } as unknown as MeDto,
        status: 'signedIn' as const,
      },
    },
  });
  return renderToStaticMarkup(
    createElement(Provider, {
      store,
      children: createElement(
        QueryClientProvider,
        { client },
        createElement(MemoryRouter, { initialEntries: [url] }, createElement(FleetDashboardPage)),
      ),
    }),
  );
};
