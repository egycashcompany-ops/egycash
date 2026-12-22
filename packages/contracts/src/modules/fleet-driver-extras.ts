// «إضافي السائقين» — the days a driver worked an extra shift, and on what («التمام»).
//
// One record is one driver on one day: a driver has at most ONE extra shift a day (owner,
// 2026-12-08: «إضافي واحد بس في اليوم»), which the collection holds with a unique index over live
// rows. «التمام» is a Fleet catalog item of kind `extraShiftDuty` — ATM, عمليات, احتياطي and
// whatever the department adds in «قوائم الحركة» — never a string the record carries.
//
// The day is a CALENDAR day: the browser sends `YYYY-MM-DD`, the server stores it as UTC midnight
// of that day and returns it as an ISO string, like the roster's duty day. An instant with a time
// is the Cairo day it falls on — reduced to it HERE, by the schema, so every rule below (the end
// not before the start, the summary's cap) counts the Cairo days the service then filters and
// stores, never two raw instants.
import { z } from 'zod';
import {
  firstCheckedOption,
  integer,
  utf16Max,
  validBeforeTransform,
  zod3Number,
} from '../common/zod-compat.js';
import {
  MAX_PAGE_SIZE,
  PaginationQuerySchema,
  cairoCalendarDate,
  isYmd,
  listQuery,
  objectId,
} from '../common/index.js';
import { fleetSortQuery } from './fleet.js';

/** The longest period one summary covers, in days — the dashboard's rule, for the same reason. */
export const FLEET_DRIVER_EXTRA_MAX_PERIOD_DAYS = 366;

export interface FleetDriverExtraDto {
  id: string;
  employeeId: string;
  /** The day, as an ISO instant at UTC midnight. */
  date: string;
  /** A catalog item of kind `extraShiftDuty`. */
  dutyId: string;
  notes: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}

/**
 * The years a day may fall in: four digits, Cairo's day included (hence below 9999) — the
 * Cairo-day arithmetic is defined over `YYYY-MM-DD`, and anything wider would be a 500 rather
 * than a 400.
 */
const inDayYears = (year: number): boolean => year >= 1000 && year < 9999;

/**
 * A `YYYY-MM-DD` the server takes as a day here: a real calendar day (`isYmd`) in the years above.
 * Exported so the browser holds a filter from the address bar to the same test before it sends it
 * — `isYmd` alone passes `0202-12-08`, which the server refuses.
 */
export const isFleetDriverExtraYmd = (text: string): boolean =>
  isYmd(text) && inDayYears(Number(text.slice(0, 4)));

/** A full ISO instant: a 24-hour time and an explicit zone, `Z` or `±hh:mm`. */
const ISO_INSTANT =
  /^(\d{4}-\d{2}-\d{2})T([01]\d|2[0-3]):[0-5]\d(:[0-5]\d(\.\d{1,9})?)?(Z|[+-]([01]\d|2[0-3]):[0-5]\d)$/;

/**
 * The texts a day may be written as: `YYYY-MM-DD`, or a full ISO instant on a real calendar date.
 * Nothing `new Date()` would only GUESS at — `2027-02-30` (rolled into March), `1`, `2027`,
 * `12/31/2027`, an instant without a zone (read in the server's) — each of which would book the
 * shift on another day, and take that driver's one slot there, with no error.
 */
const isDayText = (text: string): boolean => {
  if (isYmd(text)) return true;
  const instant = ISO_INSTANT.exec(text);
  return instant !== null && isYmd(instant[1] ?? '');
};

const DAY_MESSAGE = 'a calendar day, YYYY-MM-DD';

/**
 * A day, as text or a Date — and nothing else. `z.coerce.date()` alone runs `new Date(input)`,
 * which turns `null`, `0` and `true` into 1970-01-01: a required date sent as null would be
 * recorded on the epoch, and a PATCH from a cleared date box would move the record there. Text is
 * held to `isDayText` first, and FATALLY: zod still runs a refinement on a value an earlier check
 * only marked as failed, and the year check below must never be handed a string.
 *
 * Then the CAIRO calendar day it names, as UTC midnight (`cairoCalendarDate`) — the value the
 * service stores and filters on. `YYYY-MM-DD` arrives as UTC midnight, which is 02:00 or 03:00
 * the same day in Cairo, and comes out unchanged; 21:30 UTC on 6 October is the 7th. Reduced
 * before the period's refinements run, so `2026-12-08T21:30Z … 2026-12-07T22:30Z` — one Cairo day,
 * the 8th — is a period of one day rather than one that ends before it starts, and the cap counts
 * Cairo days, as the service does. (The transform runs only on a value the year check passed.)
 */
const day = z
  .union([z.string(), z.date()])
  .check(firstCheckedOption())
  .superRefine((value, ctx) => {
    if (typeof value === 'string' && !isDayText(value)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: DAY_MESSAGE, fatal: true });
    }
  })
  .pipe(z.coerce.date())
  .refine((value) => inDayYears(value.getUTCFullYear()), DAY_MESSAGE)
  .check(validBeforeTransform())
  .transform((value) => cairoCalendarDate(value));
/** The same day rule, for another Fleet form that takes one calendar day (the licence date). */
export const FleetCalendarDaySchema = day;
const notes = z.string().trim().min(1).check(utf16Max(500));

export const CreateFleetDriverExtraSchema = z
  .object({
    employeeId: objectId(),
    date: day,
    dutyId: objectId(),
    notes: notes.nullish(),
  })
  .strict();
export type CreateFleetDriverExtra = z.infer<typeof CreateFleetDriverExtraSchema>;

/**
 * Every field may change, the driver included: a record entered under the wrong driver is fixed in
 * place rather than deleted and typed again. The one-per-day rule is checked again on the result.
 */
export const UpdateFleetDriverExtraSchema = z
  .object({
    employeeId: objectId().optional(),
    date: day.optional(),
    dutyId: objectId().optional(),
    notes: notes.nullish().optional(),
    version: zod3Number().check(integer()).min(0),
  })
  .strict();
export type UpdateFleetDriverExtra = z.infer<typeof UpdateFleetDriverExtraSchema>;

/**
 * The filters the list and the summary share. Code and name are resolved to ids in the browser
 * from the drivers' roster (the screen's picker searches both), so the server filters on ids:
 * at most a page's worth, and a caller whose search matches more refuses rather than send a
 * truncated `$in` — a filter that lies.
 */
const extraFilters = {
  driverEmployeeIds: listQuery(objectId(), MAX_PAGE_SIZE),
  dutyIds: listQuery(objectId()),
  /** The first day, inclusive. */
  from: day.optional(),
  /** The last day, inclusive. */
  to: day.optional(),
};

/** Both ends are Cairo days at UTC midnight by now (`day`), so the comparison is of days. */
const toNotBeforeFrom = (
  value: { from?: Date | undefined; to?: Date | undefined },
  ctx: z.RefinementCtx,
): void => {
  if (value.from !== undefined && value.to !== undefined && value.to < value.from) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['to'],
      message: 'the period cannot end before it starts',
    });
  }
};

export const ListFleetDriverExtrasQuerySchema = PaginationQuerySchema.extend({
  /** Several columns at once — see `parseFleetSort`. `sortBy`/`sortDir` still carry the first. */
  sort: fleetSortQuery(),
  ...extraFilters,
})
  .strict()
  .superRefine(toNotBeforeFrom);
export type ListFleetDriverExtrasQuery = z.infer<typeof ListFleetDriverExtrasQuerySchema>;

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Both ends are required here: a summary is always OF a period, and the period is capped — in
 * Cairo calendar days, both ends counted, which is what the service sums over: `day` has already
 * reduced each end to its Cairo day at UTC midnight, so the difference is a whole number of days.
 */
export const FleetDriverExtraSummaryQuerySchema = z
  .object({ ...extraFilters, from: day, to: day })
  .strict()
  .superRefine((value, ctx) => {
    toNotBeforeFrom(value, ctx);
    const days = Math.round((value.to.getTime() - value.from.getTime()) / DAY_MS) + 1;
    if (days > FLEET_DRIVER_EXTRA_MAX_PERIOD_DAYS) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['to'],
        message: `a summary covers at most ${String(FLEET_DRIVER_EXTRA_MAX_PERIOD_DAYS)} days`,
      });
    }
  });
export type FleetDriverExtraSummaryQuery = z.infer<typeof FleetDriverExtraSummaryQuerySchema>;

/** One driver over the period: how many extra shifts, and how many under each «التمام». */
export interface FleetDriverExtraSummaryRowDto {
  employeeId: string;
  count: number;
  byDuty: { dutyId: string; count: number }[];
}

export interface FleetDriverExtraSummaryDto {
  /** The period actually summarised, as `YYYY-MM-DD`. */
  from: string;
  to: string;
  /** Extra shifts in the period, over every driver. */
  total: number;
  /** One row per driver who had at least one, the most first. Not paged: a row per driver. */
  rows: FleetDriverExtraSummaryRowDto[];
}
