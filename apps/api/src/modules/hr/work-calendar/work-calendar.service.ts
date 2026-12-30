// The shared HR business calendar (Leave design §5): weekend days (org setting) + public
// holidays, and the day-counting primitives Leave uses now and Attendance reuses later.
// All date parameters are UTC-midnight date-only values (business-date.ts, R10).
import {
  ErrorCodes,
  HrHolidayEvents,
  HrLeaveSettingKeys,
  type CreateHoliday,
  type HolidayDto,
  type UpdateHoliday,
  type WorkCalendarDto,
} from '@ecms/contracts';
import { BusinessRuleError, ConflictError, NotFoundError } from '../../../shared/errors';
import { isDuplicateWrite } from '../../../shared/base/master-data';
import { type AuthContext } from '../../../shared/types';
import { auditService } from '../../../platform/audit';
import { emit } from '../../../platform/kernel/event-bus';
import { settingsService } from '../../../platform/settings';
import { addDays, calendarDaysInclusive, dateOnlyIso, isoWeekday, toDateOnly } from '../shared/business-date';
import { HolidayModel, type HolidayDoc } from './holiday.model';
import { holidayRepository } from './holiday.repository';

const entityRef = (id: string) => ({ moduleId: 'hr', entityType: 'holiday', entityId: id });

export const toHolidayDto = (doc: HolidayDoc): HolidayDto => ({
  id: String(doc._id),
  date: dateOnlyIso(doc.date),
  name: doc.name,
  active: doc.active !== false,
  version: doc.__v,
});

const dateTaken = (): ConflictError =>
  new ConflictError('a holiday already exists on this date', ErrorCodes.HOLIDAY_DATE_TAKEN);

/** A write that raced past the check: `ux_date` refused it, and it reads as the check does. */
const refuseTakenDate = (error: unknown): never => {
  throw isDuplicateWrite(error) ? dateTaken() : error;
};

/** The day this holiday gives everybody off, or null while it is switched off. */
const dayOff = (doc: Pick<HolidayDoc, 'date' | 'active'>): string | null =>
  doc.active === false ? null : dateOnlyIso(doc.date);

class WorkCalendarService {
  async weekendDays(): Promise<number[]> {
    return settingsService.resolve<number[]>(HrLeaveSettingKeys.WeekendDays, {
      userId: null,
      branchId: null,
    });
  }

  /** The holidays in force: what attendance, the leave count and the calendars read. */
  async listHolidays(from: Date, to: Date): Promise<HolidayDoc[]> {
    return (await this.holidayCatalogue(from, to)).filter((h) => h.active !== false);
  }

  /** Every holiday of the range, the ones switched off included: the administration page's list. */
  async holidayCatalogue(from: Date, to: Date): Promise<HolidayDoc[]> {
    return HolidayModel.find({
      isDeleted: false,
      date: { $gte: toDateOnly(from), $lte: toDateOnly(to) },
    })
      .sort({ date: 1 })
      .lean<HolidayDoc[]>()
      .exec();
  }

  async calendar(from: Date, to: Date): Promise<WorkCalendarDto> {
    if (calendarDaysInclusive(toDateOnly(from), toDateOnly(to)) > 400) {
      throw new BusinessRuleError('calendar range is limited to 400 days');
    }
    const [weekendDays, holidays] = await Promise.all([
      this.weekendDays(),
      this.listHolidays(from, to),
    ]);
    return { weekendDays, holidays: holidays.map(toHolidayDto) };
  }

  /** Holiday date-only set for a range — the counting primitive. */
  private async holidaySet(from: Date, to: Date): Promise<Set<string>> {
    const rows = await this.listHolidays(from, to);
    return new Set(rows.map((r) => dateOnlyIso(r.date)));
  }

  /**
   * Count leave days in [from, to] (date-only, inclusive): `calendarDays` counts every day;
   * `workdays` skips weekends + holidays. Half-day flags subtract 0.5 when their boundary day
   * counts. Frozen at request submission (R7) — never recomputed.
   */
  async countLeaveDays(params: {
    from: Date;
    to: Date;
    countingMode: 'workdays' | 'calendarDays';
    halfDayStart: boolean;
    halfDayEnd: boolean;
  }): Promise<number> {
    const from = toDateOnly(params.from);
    const to = toDateOnly(params.to);
    const weekend = new Set(await this.weekendDays());
    const holidays =
      params.countingMode === 'workdays' ? await this.holidaySet(from, to) : new Set<string>();

    let days = 0;
    let firstCounts = false;
    let lastCounts = false;
    for (let d = from; d.getTime() <= to.getTime(); d = addDays(d, 1)) {
      const counts =
        params.countingMode === 'calendarDays' ||
        (!weekend.has(isoWeekday(d)) && !holidays.has(dateOnlyIso(d)));
      if (counts) {
        days += 1;
        if (d.getTime() === from.getTime()) firstCounts = true;
        if (d.getTime() === to.getTime()) lastCounts = true;
      }
    }
    if (params.halfDayStart && firstCounts) days -= 0.5;
    if (params.halfDayEnd && lastCounts && to.getTime() !== from.getTime()) days -= 0.5;
    return days;
  }

  // ── Holiday administration (workCalendar.manage) ──────────────────────────

  /** One holiday a date, switched off or not. */
  private async assertDateFree(date: Date): Promise<void> {
    const existing = await HolidayModel.findOne({ date, isDeleted: false }).lean().exec();
    if (existing !== null) throw dateTaken();
  }

  /** Says which dates became a day off or stopped being one, for the days already written (§5). */
  private async announce(id: string, before: string | null, after: string | null): Promise<void> {
    if (before === after) return;
    await emit(HrHolidayEvents.Changed, {
      holidayId: id,
      dates: [before, after].filter((date): date is string => date !== null),
    });
  }

  async createHoliday(ctx: AuthContext, input: CreateHoliday): Promise<HolidayDoc> {
    const date = toDateOnly(input.date);
    await this.assertDateFree(date);
    const doc = await holidayRepository
      .create({ date, name: input.name }, { by: ctx.userId })
      .catch(refuseTakenDate);
    await auditService.record({
      entityRef: entityRef(String(doc._id)),
      action: 'create',
      changes: [{ field: 'date', old: null, new: dateOnlyIso(date) }],
    });
    await this.announce(String(doc._id), null, dayOff(doc));
    return doc;
  }

  async updateHoliday(ctx: AuthContext, id: string, input: UpdateHoliday): Promise<HolidayDoc> {
    const current = await holidayRepository.findById(id);
    if (current === null) throw new NotFoundError('holiday not found');
    const patch: Partial<HolidayDoc> = {};
    if (input.date !== undefined) patch.date = toDateOnly(input.date);
    if (input.name !== undefined) patch.name = input.name;
    if (input.active !== undefined) patch.active = input.active;
    if (patch.date !== undefined && patch.date.getTime() !== toDateOnly(current.date).getTime()) {
      await this.assertDateFree(patch.date);
    }
    const updated = await holidayRepository
      .updateById(id, patch, { by: ctx.userId, version: input.version })
      .catch(refuseTakenDate);
    await auditService.record({
      entityRef: entityRef(id),
      action: 'update',
      changes: [
        { field: 'date', old: dateOnlyIso(current.date), new: dateOnlyIso(updated.date) },
        { field: 'name.ar', old: current.name.ar, new: updated.name.ar },
        { field: 'name.en', old: current.name.en, new: updated.name.en },
        { field: 'active', old: current.active !== false, new: updated.active !== false },
      ].filter((change) => change.old !== change.new),
    });
    await this.announce(id, dayOff(current), dayOff(updated));
    return updated;
  }

  async deleteHoliday(ctx: AuthContext, id: string): Promise<void> {
    const current = await holidayRepository.findById(id);
    if (current === null) throw new NotFoundError('holiday not found');
    await holidayRepository.softDeleteById(id, { by: ctx.userId });
    await auditService.record({
      entityRef: entityRef(id),
      action: 'delete',
      changes: [{ field: 'date', old: dateOnlyIso(current.date), new: null }],
    });
    await this.announce(id, dayOff(current), null);
  }
}

export const workCalendarService = new WorkCalendarService();
