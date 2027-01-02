// Company figures — the numbers a company-wide screen shows, each owned and computed by its module
// (docs/12-planning/executive-module-design.md §4). The API's seam is
// `apps/api/src/platform/company-figures`; this file is what both sides agree on: which figures
// exist, what each one is, and when one of them is a problem.
import { z } from 'zod';

/** The departments the figures are grouped under, in the order the screens show them. */
export const COMPANY_DEPARTMENTS = [
  'operations',
  'atm',
  'fleet',
  'hr',
  'security',
  'it',
  'gold',
  'administration',
] as const;
export type CompanyDepartment = (typeof COMPANY_DEPARTMENTS)[number];
export const CompanyDepartmentSchema = z.enum(COMPANY_DEPARTMENTS);

export interface CompanyFigureDef {
  department: CompanyDepartment;
  /**
   * `rate` — so many OF so many, read as a percentage. `count` — a plain number. `money` — amounts,
   * one per currency, never added together. `weight` — grams.
   */
  unit: 'rate' | 'count' | 'money' | 'weight';
  /** `period` — over the days asked for. `now` — as it stands, whatever the period. */
  timing: 'period' | 'now';
  /** False when the figure has no ECMS branch to be split by: one company vault, one gold vault. */
  byBranch: boolean;
  /** When a branch, or the company, needs somebody to look. Absent: the figure is only told. */
  alert?: {
    when: 'below' | 'from';
    warn: number;
    critical: number | null;
    /**
     * Cairo's hour from which TODAY's own reading is judged. The day's work builds up: at nine in
     * the morning no branch has delivered its shipments, and a board of red cells every morning is
     * one nobody looks at. Before it, today's figure is shown and not judged.
     */
    todayFromHour?: number;
  };
}

/**
 * Every figure. A rate's thresholds are percentages; a count's are the count itself.
 *
 * Shipments carry no ECMS branch, only bank branches: one is counted under the branch of the car
 * that carried it (owner, 2026-12-23: «احسب الشحنة على فرع السيارة»), and one with no car yet under
 * no branch.
 */
export const COMPANY_FIGURES = {
  shipmentsDelivered: {
    department: 'operations',
    unit: 'rate',
    timing: 'period',
    byBranch: true,
    alert: { when: 'below', warn: 70, critical: 60, todayFromHour: 16 },
  },
  shipmentsWithoutVehicle: {
    department: 'operations',
    unit: 'count',
    timing: 'period',
    byBranch: false,
  },
  vaultShipments: { department: 'operations', unit: 'count', timing: 'now', byBranch: false },
  vaultHeld: { department: 'operations', unit: 'money', timing: 'now', byBranch: false },

  atmReplenished: {
    department: 'atm',
    unit: 'rate',
    timing: 'period',
    byBranch: true,
    alert: { when: 'below', warn: 85, critical: 70, todayFromHour: 16 },
  },
  atmMaintenanceDone: { department: 'atm', unit: 'rate', timing: 'period', byBranch: true },
  atmMaintenanceOpen: { department: 'atm', unit: 'count', timing: 'now', byBranch: true },
  atmMachines: { department: 'atm', unit: 'count', timing: 'now', byBranch: true },

  vehiclesAvailable: {
    department: 'fleet',
    unit: 'rate',
    timing: 'now',
    byBranch: true,
    alert: { when: 'below', warn: 85, critical: 70 },
  },
  vehicleLicencesDue: {
    department: 'fleet',
    unit: 'count',
    timing: 'now',
    byBranch: true,
    alert: { when: 'from', warn: 3, critical: null },
  },
  accidents: { department: 'fleet', unit: 'count', timing: 'period', byBranch: true },
  trafficViolations: { department: 'fleet', unit: 'count', timing: 'period', byBranch: true },

  attendance: {
    department: 'hr',
    unit: 'rate',
    timing: 'period',
    byBranch: true,
    alert: { when: 'below', warn: 85, critical: 70, todayFromHour: 11 },
  },
  employees: { department: 'hr', unit: 'count', timing: 'now', byBranch: true },
  employeesOnLeave: { department: 'hr', unit: 'count', timing: 'now', byBranch: true },
  requisitionsOpen: { department: 'hr', unit: 'count', timing: 'now', byBranch: true },

  incidentsOpen: {
    department: 'security',
    unit: 'count',
    timing: 'now',
    byBranch: true,
    alert: { when: 'from', warn: 3, critical: null },
  },
  weaponLicencesDue: { department: 'security', unit: 'count', timing: 'now', byBranch: true },
  practisingLicencesDue: { department: 'security', unit: 'count', timing: 'now', byBranch: true },
  visitorsInside: { department: 'security', unit: 'count', timing: 'now', byBranch: true },

  itTicketsOpen: {
    department: 'it',
    unit: 'count',
    timing: 'now',
    byBranch: true,
    alert: { when: 'from', warn: 6, critical: null },
  },
  itAssetsAssigned: { department: 'it', unit: 'count', timing: 'now', byBranch: true },
  itAssetsInStock: { department: 'it', unit: 'count', timing: 'now', byBranch: true },
  itAssetsUnderMaintenance: { department: 'it', unit: 'count', timing: 'now', byBranch: true },

  goldHeld: { department: 'gold', unit: 'weight', timing: 'now', byBranch: false },
  goldBars: { department: 'gold', unit: 'count', timing: 'now', byBranch: false },
  goldReceived: { department: 'gold', unit: 'weight', timing: 'period', byBranch: false },
  goldDelivered: { department: 'gold', unit: 'weight', timing: 'period', byBranch: false },

  purchaseRequestsAwaiting: {
    department: 'administration',
    unit: 'count',
    timing: 'now',
    byBranch: true,
  },
  purchaseRequestsSourcing: {
    department: 'administration',
    unit: 'count',
    timing: 'now',
    byBranch: true,
  },
  purchaseRequestsSubmitted: {
    department: 'administration',
    unit: 'count',
    timing: 'period',
    byBranch: true,
  },
  // Under the buyer's branch, which the order belongs to.
  purchaseOrdersAwaiting: {
    department: 'administration',
    unit: 'count',
    timing: 'now',
    byBranch: true,
  },
  // Under the branch of the store each one puts right.
  stockAdjustmentsAwaiting: {
    department: 'administration',
    unit: 'count',
    timing: 'now',
    byBranch: true,
  },
  // Under the branch of the request, which is its store's too.
  materialRequestsAwaiting: {
    department: 'administration',
    unit: 'count',
    timing: 'now',
    byBranch: true,
  },
  suppliersActive: { department: 'administration', unit: 'count', timing: 'now', byBranch: false },
} as const satisfies Record<string, CompanyFigureDef>;

export type CompanyFigureKey = keyof typeof COMPANY_FIGURES;
export const COMPANY_FIGURE_KEYS = Object.keys(COMPANY_FIGURES) as [
  CompanyFigureKey,
  ...CompanyFigureKey[],
];
export const CompanyFigureKeySchema = z.enum(COMPANY_FIGURE_KEYS);

/** What the vaults hold: amounts and weights, shown only to who holds the money key. */
export const isGuardedFigure = (key: CompanyFigureKey): boolean =>
  COMPANY_FIGURES[key].unit === 'money' || COMPANY_FIGURES[key].unit === 'weight';

/** One figure's definition, with its optional parts readable. */
export const companyFigure = (key: CompanyFigureKey): CompanyFigureDef => COMPANY_FIGURES[key];

export const companyFiguresOf = (department: CompanyDepartment): CompanyFigureKey[] =>
  COMPANY_FIGURE_KEYS.filter((key) => COMPANY_FIGURES[key].department === department);

/** `value`, and for a rate the `of` it is out of. */
export interface CompanyFigureValue {
  value: number;
  of: number | null;
}

export interface CompanyFigureBranch extends CompanyFigureValue {
  /** Null: what belongs to no branch — a shipment with no car yet, an asset filed nowhere. */
  branchId: string | null;
}

export interface CompanyFigureReading {
  key: CompanyFigureKey;
  total: CompanyFigureValue;
  /** Null for a figure that has no branches. */
  byBranch: CompanyFigureBranch[] | null;
  /** A `money` figure's amounts in major units, largest first; empty for every other. */
  money: { currency: string; amount: number }[];
  /** Branches whose work is filed under another's («أكتوبر» works as «المهندسين» in ATM). */
  filedUnder: { branchId: string; into: string }[];
}

/** A rate as a whole percentage; null while there is nothing to be a share of. */
export const figureRate = (figure: CompanyFigureValue): number | null =>
  figure.of === null || figure.of <= 0 ? null : Math.round((figure.value / figure.of) * 100);

export type CompanyFigureLevel = 'ok' | 'warn' | 'critical';

/**
 * How a reading stands against its figure's thresholds — one rule for the alerts and the screens'
 * colours. Null when the figure has no thresholds, or there is nothing to judge yet: `runningHour`
 * is Cairo's hour while the period is today alone, and null for any longer one.
 */
export const figureLevel = (
  key: CompanyFigureKey,
  figure: CompanyFigureValue,
  runningHour: number | null,
): CompanyFigureLevel | null => {
  const { alert, unit } = companyFigure(key);
  if (alert === undefined) return null;
  if (runningHour !== null && runningHour < (alert.todayFromHour ?? 0)) return null;
  const measured = unit === 'rate' ? figureRate(figure) : figure.value;
  if (measured === null) return null;
  const past = (limit: number): boolean =>
    alert.when === 'below' ? measured < limit : measured >= limit;
  if (alert.critical !== null && past(alert.critical)) return 'critical';
  return past(alert.warn) ? 'warn' : 'ok';
};
