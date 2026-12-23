// Executive — «المواعيد والمتابعات» (docs/12-planning/executive-module-design.md §6).
//
// The two registers the secretariat keeps by hand: the general manager's appointments, and the
// follow-ups — who was asked to do what, by when. Everything else in the module is read from the
// modules that own it.
import { z } from 'zod';
import { integer, utf16Max, zod3Number } from '../common/zod-compat.js';
import { isYmd } from '../common/cairo-date.js';
import { PaginationQuerySchema, listQuery, objectId } from '../common/index.js';
import { type LocalizedString } from '../common/localized.js';
import { CompanyFigureKeySchema, type CompanyFigureKey } from '../platform/company-figures.js';

const ymd = () => z.string().refine(isYmd, 'must be a Cairo day');
const version = () => zod3Number().check(integer()).min(0);

// ── The general manager's appointments ──────────────────────────────────────

/** A Cairo wall-clock time, 24-hour. */
const HHMM = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'a time such as 09:30');

export interface ExecutiveAppointmentDto {
  id: string;
  /** Cairo day, 'YYYY-MM-DD'. */
  day: string;
  /** 'HH:mm'. */
  time: string;
  title: string;
  /** Where, with whom, what to bring. */
  detail: string | null;
  done: boolean;
  version: number;
}

export const CreateExecutiveAppointmentSchema = z
  .object({
    day: ymd(),
    time: HHMM,
    title: z.string().trim().min(1).check(utf16Max(200)),
    detail: z.string().trim().check(utf16Max(500)).nullable().default(null),
  })
  .strict();
export type CreateExecutiveAppointment = z.infer<typeof CreateExecutiveAppointmentSchema>;

export const UpdateExecutiveAppointmentSchema = z
  .object({
    day: ymd().optional(),
    time: HHMM.optional(),
    title: z.string().trim().min(1).check(utf16Max(200)).optional(),
    detail: z.string().trim().check(utf16Max(500)).nullable().optional(),
    done: z.boolean().optional(),
    version: version(),
  })
  .strict();
export type UpdateExecutiveAppointment = z.infer<typeof UpdateExecutiveAppointmentSchema>;

export const ListExecutiveAppointmentsQuerySchema = PaginationQuerySchema.extend({
  day: ymd(),
}).strict();
export type ListExecutiveAppointmentsQuery = z.infer<typeof ListExecutiveAppointmentsQuerySchema>;

// ── Follow-ups ──────────────────────────────────────────────────────────────

export const EXECUTIVE_FOLLOW_UP_STATUSES = ['notStarted', 'inProgress', 'done'] as const;
export type ExecutiveFollowUpStatus = (typeof EXECUTIVE_FOLLOW_UP_STATUSES)[number];

/** The alert a follow-up was made from: one figure, in one branch or in the whole company. */
export const ExecutiveAlertSourceSchema = z
  .object({ figure: CompanyFigureKeySchema, branchId: objectId().nullable() })
  .strict();
export interface ExecutiveAlertSource {
  figure: CompanyFigureKey;
  branchId: string | null;
}

export interface ExecutiveFollowUpDto {
  id: string;
  title: string;
  /** The department asked, from the company's department catalogue. */
  departmentId: string;
  departmentName: LocalizedString | null;
  /** The person asked, as the secretariat writes it; nobody is notified. */
  responsible: string | null;
  /** Cairo day it is due, 'YYYY-MM-DD'. */
  dueOn: string;
  status: ExecutiveFollowUpStatus;
  /** Days past `dueOn`, 0 while it is not late or once it is done. */
  daysLate: number;
  source: ExecutiveAlertSource | null;
  completedAt: string | null;
  createdAt: string;
  version: number;
}

export const CreateExecutiveFollowUpSchema = z
  .object({
    title: z.string().trim().min(1).check(utf16Max(300)),
    departmentId: objectId(),
    responsible: z.string().trim().min(1).check(utf16Max(120)).nullable().default(null),
    dueOn: ymd(),
    source: ExecutiveAlertSourceSchema.nullable().default(null),
  })
  .strict();
export type CreateExecutiveFollowUp = z.infer<typeof CreateExecutiveFollowUpSchema>;

export const UpdateExecutiveFollowUpSchema = z
  .object({
    title: z.string().trim().min(1).check(utf16Max(300)).optional(),
    departmentId: objectId().optional(),
    responsible: z.string().trim().min(1).check(utf16Max(120)).nullable().optional(),
    dueOn: ymd().optional(),
    status: z.enum(EXECUTIVE_FOLLOW_UP_STATUSES).optional(),
    version: version(),
  })
  .strict();
export type UpdateExecutiveFollowUp = z.infer<typeof UpdateExecutiveFollowUpSchema>;

/** «متأخر» is not a stored status: it is an open follow-up past its day. */
export const EXECUTIVE_FOLLOW_UP_VIEWS = ['open', 'late', 'done'] as const;
export type ExecutiveFollowUpView = (typeof EXECUTIVE_FOLLOW_UP_VIEWS)[number];

export const ListExecutiveFollowUpsQuerySchema = PaginationQuerySchema.extend({
  view: z.enum(EXECUTIVE_FOLLOW_UP_VIEWS).optional(),
  departmentIds: listQuery(objectId()),
}).strict();
export type ListExecutiveFollowUpsQuery = z.infer<typeof ListExecutiveFollowUpsQuerySchema>;

/** The page's three figures. */
export interface ExecutiveDiarySummaryDto {
  appointmentsToday: number;
  appointmentsDoneToday: number;
  followUpsOpen: number;
  followUpsLate: number;
}

export const ExecutiveIdParamSchema = z.object({ id: objectId() }).strict();
