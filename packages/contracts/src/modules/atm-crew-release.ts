// When the ATM crew plan goes out to its crew, and what each of them sees of it
// (docs/12-planning/atm-crew-board.md §25).
//
// THE OWNER, 2026-12-23: «عاوز لما اعمل التشغيله يبقى فيه زرار فوق بحدد الوقت اللى المفروض التشغيلة تروح
// فيه للقادة والاخصائيين عشان هتظهر عندهم فى الموبايل والوقت دا بختاره مره واحده واقدر اعدل عليه بس ادام
// اخترت يفضل موجود». So the time is a fact about the BRANCH, chosen once and kept — a setting — and
// never about a day. A day goes out when that time comes and the day is saved, whichever is later
// (`atmCrewReleaseAt`), and once out it stays out, whatever becomes of the time (`releasedAt`).
import { z } from 'zod';
import { addDaysYmd, cairoWallClockInstant } from '../common/cairo-date.js';
import { type LocalizedString, objectId } from '../common/index.js';
import { type AtmCrewShift, type AtmCrewSlot } from './atm-crew.js';
import { ATM_SCHEDULE_TIME } from './atm-settlements.js';
import { type OperationsUncodedVehicleDto } from './operations-vehicle-codes.js';

/** `atm.crewRelease`, one a branch: the Cairo wall clock, and which evening or morning it is read on. */
export const AtmCrewReleaseSettingSchema = z
  .object({
    /** 'HH:mm'; null — no time chosen: the plan goes to nobody, as before there was one. */
    time: z.string().regex(ATM_SCHEDULE_TIME).nullable(),
    /** True: the day before the plan's own; false: the day itself. */
    dayBefore: z.boolean(),
  })
  .strict();
export type AtmCrewReleaseSetting = z.infer<typeof AtmCrewReleaseSettingSchema>;

/** No time chosen; the day before offered first — the board opens on tomorrow. */
export const ATM_CREW_RELEASE_NONE: AtmCrewReleaseSetting = { time: null, dayBefore: true };

/** The instant the plan of `date` is due to go out; null — no time is chosen. */
export const atmCrewReleaseAt = (setting: AtmCrewReleaseSetting, date: string): Date | null => {
  if (setting.time === null) return null;
  const [hour, minute] = setting.time.split(':').map(Number);
  const on = setting.dayBefore ? addDaysYmd(date, -1) : date;
  return cairoWallClockInstant(on, hour ?? 0, minute ?? 0);
};

/** `PUT /atm/crew-board/release` — «وقت نزول التشغيلة» of one branch. */
export const SetAtmCrewReleaseSchema = AtmCrewReleaseSettingSchema.extend({
  branchId: objectId(),
}).strict();
export type SetAtmCrewRelease = z.infer<typeof SetAtmCrewReleaseSchema>;

/** The branch's time, and what it means for the day on the board. */
export interface AtmCrewDayReleaseDto extends AtmCrewReleaseSetting {
  /** When this day is due to go out, ISO; null — no time is chosen. */
  dueAt: string | null;
  /** When it went out, ISO; null — it has not. */
  releasedAt: string | null;
}

// ── «تشغيلتي» — `GET /atm/my-crew` ───────────────────────────────────────────────────────────────

/** Somebody on the reader's row, by name alone: the crew of a van know each other by it. */
export interface MyAtmCrewSeatDto {
  slot: AtmCrewSlot;
  fullNameAr: string;
  self: boolean;
}

/** One row the reader is on: what the board shows of it, in words. */
export interface MyAtmCrewRowDto {
  shift: AtmCrewShift;
  /** «التوقيت», as the desk wrote it. */
  plannedTime: string | null;
  /** The van as the board names it — by its code, or `uncoded`; null — no van on the row yet. */
  vehicle: { vehicleCode: string; uncoded: OperationsUncodedVehicleDto | null } | null;
  sector: LocalizedString | null;
  /** «الاتجاه» — a line of the sector, or the text the desk wrote. */
  direction: string | null;
  type: LocalizedString | null;
  seats: MyAtmCrewSeatDto[];
  /** Fleet's drivers on the van that day, by name, as the board shows them. */
  drivers: string[];
}

/**
 * `out` — it went out, and here are the reader's rows; `off` — it went out without them; `waiting` —
 * not out yet: before its time, or the desk has not saved it. A day not out says nothing of the
 * reader's own seat.
 */
export type MyAtmCrewDayState = 'out' | 'off' | 'waiting';

export interface MyAtmCrewDayDto {
  /** 'YYYY-MM-DD'. */
  date: string;
  state: MyAtmCrewDayState;
  /** While waiting: when it is due, ISO. Past — its time came and the desk has not saved it. */
  dueAt: string | null;
  rows: MyAtmCrewRowDto[];
}

/** The reader's own days, and nobody else's: today and tomorrow — and last night's until it ends. */
export interface MyAtmCrewDto {
  /** Cairo's today. */
  today: string;
  /** Empty: not of an ATM crew, or their branch chose no time — there is nothing to show. */
  days: MyAtmCrewDayDto[];
}

/** Until when, by Cairo's clock, last night's «مسائي» rows are still the reader's day. */
export const MY_ATM_CREW_NIGHT_ENDS_HOUR = 6;

/** The notices (`notificationsService.notify`). None says more than the day: the lock screen shows it. */
export const AtmCrewTemplates = {
  /** The plan went out, with a seat for its reader. */
  Out: 'atm.crewPlan.out',
  /** The reader's own row changed after it went out. */
  Changed: 'atm.crewPlan.changed',
  /** The reader was taken off a plan that went out. */
  Off: 'atm.crewPlan.off',
  /** To those who plan the branch: its time came and the day is not saved. */
  NotSaved: 'atm.crewPlan.notSaved',
} as const;

/**
 * What the planners' notice names (`EntityRef.entityId` of `atm/crewBoard`): the board's branch and
 * day in one id, so its tap opens that board (`notificationTargetPath`).
 */
export const atmCrewBoardDayRef = (branchId: string, date: string): string => `${branchId}_${date}`;
