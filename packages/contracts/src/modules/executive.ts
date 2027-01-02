// Executive — «الإدارة العليا»: the company-wide screens of the general manager and the secretariat
// (docs/12-planning/executive-module-design.md). One read serves every figure screen: it answers
// for the whole company with its branches beside it, and a screen shows the branch or the
// department its reader picked. What the two registers hold is in `executive-diary.ts`.
import { z } from 'zod';
import { integer, utf16Max, zod3Number } from '../common/zod-compat.js';
import { PaginationQuerySchema, objectId } from '../common/index.js';
import { type LocalizedString } from '../common/localized.js';
import {
  COMPANY_FIGURE_KEYS,
  CompanyDepartmentSchema,
  companyFigure,
  companyFiguresOf,
  figureLevel,
  type CompanyDepartment,
  type CompanyFigureBranch,
  type CompanyFigureKey,
  type CompanyFigureLevel,
  type CompanyFigureReading,
  type CompanyFigureValue,
} from '../platform/company-figures.js';
import { type ExecutiveAlertSource } from './executive-diary.js';

// ── The figures ─────────────────────────────────────────────────────────────

/** Today, the last 7 days and the last 30 days, each ending today. */
export const EXECUTIVE_PERIODS = ['day', 'week', 'month'] as const;
export type ExecutivePeriod = (typeof EXECUTIVE_PERIODS)[number];
export const EXECUTIVE_PERIOD_DAYS: Record<ExecutivePeriod, number> = {
  day: 1,
  week: 7,
  month: 30,
};

/** The days the shipments chart covers, whatever the period. */
export const EXECUTIVE_CHART_DAYS = 14;

/** «نظرة عامة»'s tiles, and its branches table, when no department is picked. */
export const EXECUTIVE_HEADLINE_FIGURES = [
  'attendance',
  'shipmentsDelivered',
  'vaultHeld',
  'atmReplenished',
  'vehiclesAvailable',
  'goldHeld',
] as const satisfies readonly CompanyFigureKey[];
export const EXECUTIVE_MATRIX_FIGURES = [
  'attendance',
  'shipmentsDelivered',
  'atmReplenished',
  'vehiclesAvailable',
  'itTicketsOpen',
  'vehicleLicencesDue',
] as const satisfies readonly CompanyFigureKey[];

/**
 * Every figure one answer holds: a department's own, or the company's selection. The server reads
 * these and a page knows by them whether the answer in its hand is the one it asked for.
 */
export const executiveFigureKeys = (
  department: CompanyDepartment | undefined,
): readonly CompanyFigureKey[] =>
  department === undefined
    ? [
        ...new Set<CompanyFigureKey>([
          ...EXECUTIVE_HEADLINE_FIGURES,
          ...EXECUTIVE_MATRIX_FIGURES,
          // Not a tile, but past its limit it is news: an alert may name it.
          'incidentsOpen',
        ]),
      ]
    : companyFiguresOf(department);

export const ExecutiveFiguresQuerySchema = z
  .object({
    period: z.enum(EXECUTIVE_PERIODS).default('day'),
    /** One department's figures in full; absent, the company's selection. */
    department: CompanyDepartmentSchema.optional(),
  })
  .strict();
export type ExecutiveFiguresQuery = z.infer<typeof ExecutiveFiguresQuerySchema>;

/** `hidden`: the reader does not hold the money key. `unavailable`: it could not be computed. */
export type ExecutiveFigureState = 'ready' | 'hidden' | 'unavailable';

export interface ExecutiveFigureDto extends CompanyFigureReading {
  state: ExecutiveFigureState;
  /** The equal span just before; null for a figure that is read as it stands, or not computed. */
  previous: { total: CompanyFigureValue; byBranch: CompanyFigureBranch[] | null } | null;
}

export interface ExecutiveFiguresDto {
  period: ExecutivePeriod;
  /** Cairo days, inclusive. */
  from: string;
  to: string;
  asOf: string;
  /** Cairo's hour while the period is today alone, else null (`figureLevel`). */
  runningHour: number | null;
  /** Active branches, and any other one a figure still counts something under. */
  branches: { id: string; name: LocalizedString }[];
  figures: ExecutiveFigureDto[];
  /** The figures past their limit that somebody already has a follow-up for. */
  followed: ExecutiveAlertSource[];
}

/** Shipments delivered, day by day; `days` null when they could not be computed. */
export interface ExecutiveShipmentTrendDto {
  days: { day: string; byBranch: { branchId: string | null; value: number }[] }[] | null;
}

export interface ExecutiveAlert extends ExecutiveAlertSource {
  level: Exclude<CompanyFigureLevel, 'ok'>;
  value: CompanyFigureValue;
  /** Somebody already has an open follow-up for it. */
  followed: boolean;
}

const LEVEL_ORDER = { critical: 0, warn: 1 } as const;

/**
 * What needs somebody to look, worst first: every branch past a figure's limit, and the company
 * itself for a figure with no branches. One rule for the four screens that list alerts, so the
 * overview never names a problem the branch's own page does not.
 */
export const executiveAlerts = (
  source: Pick<ExecutiveFiguresDto, 'figures' | 'followed' | 'runningHour'>,
): ExecutiveAlert[] => {
  const followed = new Set(source.followed.map((a) => `${a.figure}:${a.branchId ?? ''}`));
  return source.figures
    .filter((figure) => figure.state === 'ready' && companyFigure(figure.key).alert !== undefined)
    .flatMap((figure) =>
      // Work filed under no branch is nobody's branch to answer for: it stays in the total.
      (figure.byBranch === null
        ? [{ branchId: null, ...figure.total }]
        : figure.byBranch.filter((row) => row.branchId !== null)
      ).flatMap(({ branchId, value, of }) => {
        const level = figureLevel(figure.key, { value, of }, source.runningHour);
        return level === 'warn' || level === 'critical'
          ? [
              {
                figure: figure.key,
                branchId,
                level,
                value: { value, of },
                followed: followed.has(`${figure.key}:${branchId ?? ''}`),
              },
            ]
          : [];
      }),
    )
    .sort(
      (a, b) =>
        LEVEL_ORDER[a.level] - LEVEL_ORDER[b.level] ||
        COMPANY_FIGURE_KEYS.indexOf(a.figure) - COMPANY_FIGURE_KEYS.indexOf(b.figure),
    );
};

// ── «بانتظار القرار» ────────────────────────────────────────────────────────

/** What a waiting request is about, in its own module's words. */
export type ExecutiveDecisionDetail =
  | { kind: 'purchaseRequest'; lineCount: number; neededBy: string | null }
  | {
      kind: 'purchaseOrder';
      lineCount: number;
      /** Null, as the total is, to a reader who may not open the order: what it costs is not theirs. */
      supplierName: LocalizedString | null;
      finalTotal: number | null;
      currency: string;
    }
  // No amount: an adjustment has none.
  | { kind: 'stockAdjustment'; lineCount: number; warehouseName: LocalizedString }
  // The store that is asked; who asks, and for which department, every decision says.
  | { kind: 'materialRequest'; lineCount: number; warehouseName: LocalizedString }
  | {
      kind: 'leaveRequest';
      leaveType: LocalizedString | null;
      startDate: string;
      endDate: string;
      days: number;
    }
  | {
      kind: 'marketingContract' | 'marketingAnnex';
      title: string;
      clientName: LocalizedString;
    };

export interface ExecutiveDecisionNoteDto {
  id: string;
  note: string;
  byName: string;
  at: string;
}

export interface ExecutiveDecisionDto {
  /** The desk it came from: its module's name for this kind of request, which may cover several types. */
  requestType: string;
  id: string;
  /** The request's own number, where its module numbers them. */
  number: string | null;
  requesterName: string;
  departmentName: LocalizedString | null;
  branchId: string | null;
  detail: ExecutiveDecisionDetail;
  waitingSince: string;
  /** Its own screen, for whoever wants all of it. */
  path: string;
  /** Whether THIS reader may decide it now, by its own module's rules. */
  mayDecide: boolean;
  version: number;
  notes: ExecutiveDecisionNoteDto[];
}

export const ListExecutiveDecisionsQuerySchema = PaginationQuerySchema.pick({
  page: true,
  pageSize: true,
}).strict();
export type ListExecutiveDecisionsQuery = z.infer<typeof ListExecutiveDecisionsQuerySchema>;

export const ExecutiveDecisionParamSchema = z
  .object({ requestType: z.string().min(1).check(utf16Max(80)), id: objectId() })
  .strict();
export type ExecutiveDecisionParam = z.infer<typeof ExecutiveDecisionParamSchema>;

export const DecideExecutiveDecisionSchema = z
  .object({
    decision: z.enum(['approved', 'rejected']),
    comment: z.string().trim().min(1).check(utf16Max(1000)).nullable().default(null),
    version: zod3Number().check(integer()).min(0),
  })
  .strict()
  .refine((input) => input.decision === 'approved' || input.comment !== null, {
    path: ['comment'],
    message: 'a rejection says why',
  });
export type DecideExecutiveDecision = z.infer<typeof DecideExecutiveDecisionSchema>;

export const CreateExecutiveDecisionNoteSchema = z
  .object({ note: z.string().trim().min(1).check(utf16Max(500)) })
  .strict();
export type CreateExecutiveDecisionNote = z.infer<typeof CreateExecutiveDecisionNoteSchema>;

export const ExecutiveTemplates = {
  /** The secretariat wrote a note on a request, to whoever it waits on. */
  DecisionNote: 'executive.decision.note',
} as const;
