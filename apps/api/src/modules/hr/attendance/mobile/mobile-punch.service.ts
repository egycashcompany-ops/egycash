// The employee's own phone check-in (D13) — «الحضور بالبصمة من الموبايل»: the welcome card's day,
// registering this phone, and the punch itself.
//
// OWN BY CONSTRUCTION. Every call resolves the employee from the signed-in account
// (`findByUserIdSystem`), never from an id in the request: there is nobody else a caller could
// name, so nobody to authorize onto — the routes authenticate and nothing more.
//
// NO APPROVAL (owner, 2026-11-30: «موضوع اعتماد الموبايل دا مش فعال قوي.. الغيه .. هو يسجل
// بالموبايل واحنا نسجل موبايله وخلاص»). The first phone a person registers is theirs at once; while
// it is, another is refused (`MOBILE_DEVICE_ALREADY_REGISTERED`) until HR removes it. The same phone
// in a browser that does not hold its key is not another phone: it confirms itself (`confirmDevice`).
//
// THE PUNCH, in the order its checks run. Every refusal from step 2 on is KEPT in
// `hr_attendance_punch_attempts` and answered 422 `MOBILE_PUNCH_REFUSED`, the reason in
// `details[0].code`:
//   1. this session's challenge for this kind, consumed — none left: 409, nothing kept (nothing was
//      attempted that a reviewer could read);
//   2. from a phone; a phone registered to the person; THAT phone — its key and its credential;
//   3. the fingerprint (WebAuthn, user verification required); the authenticator's counter is kept
//      even when a later step refuses, because the authenticator has already moved on;
//   4. the phone's own key signed this challenge, this kind and this position;
//   5. the position is fresh and fine enough;
//   6. it lies inside an active area, with the GPS's edge tolerance;
//   7. the punch is written — at the SERVER's time, for the D3 work date — and a second check-in or
//      check-out that work date is the database's to refuse (E11000), answered `alreadyRecorded`;
//      then the phone's last punch, the audit, `PunchRecorded`, and the day row recomputed at once.
//      Nothing is written, and the outcome says why, for a punch from a card that is out of date
//      (`stale`: the work date the card offered is no longer the one a punch made now belongs to,
//      or a check-out for a day with no check-in), and for one the engine could never count
//      (`held`): a punch no date's window holds yet (`punchCountsOn` — the card holds the button
//      until `dayOpensAt`), and one less than the organization's `minPunchGapMinutes` after the
//      last scan the engine keeps while the day still lacks what it is for (`punchHeldBack` — the
//      card holds the button until `retapOpensAt`). Either would take the work date's one phone
//      check-in or check-out from the real one;
//   8. the answer is the card's day, for the work date the punch was meant for, and the outcome.
//
// THE CARD'S PUNCHES ARE THE DAY ROW'S. They are read the way `computeDay` reads them, with the
// engine's own pieces and nothing of its own: the same expectation (the shift assignment, else the
// department's hours or the branch's default pattern, `defaultPatternFor`), the same window
// (`punchWindowFor`), the same attribution (`attributePunches` — a phone punch on its own work date
// only) and the same counting (`countedPair`, re-taps collapsed by the same setting). So the
// check-in the card shows is the punch the day row pairs as the arrival, whichever device it came
// from.
//
// THE DAY'S VERDICT IS NOT THE CARD'S. What `deriveDay` resolves BEFORE it counts — approved leave,
// a public holiday, the weekly rest day, a manager's live decision — is the day row's alone: the
// card shows the person's own punches and offers the next one, and never says late, absent or
// present. So on a Friday the card shows the 09:00 check-in while the day row reads «عطلة» with no
// times; under a manager's «edit times» the day row's arrival is the vouched-for 08:30 while the
// card still names the phone's 09:10 punch. Punching stays open on all of those days — somebody
// working a Friday records it, and the day row decides what it is worth.
//
// THIS FILE IS THE ONE WRITER OF THE PHONE SOURCE (`punch-source-guards.spec.ts`).
import { randomUUID } from 'node:crypto';
import { Types } from 'mongoose';
import {
  ErrorCodes,
  HrAttendanceEvents,
  HrAttendanceSettingKeys,
  round6,
  type ConfirmMobileDevice,
  type Locale,
  type LocalizedString,
  type MobileDeviceCreationOptionsDto,
  type MobilePosition,
  type MobilePunch,
  type MobilePunchKind,
  type MobilePunchOptions,
  type MobilePunchOptionsDto,
  type MobilePunchOutcome,
  type MobilePunchPlaceDto,
  type MobilePunchPlaceQuery,
  type MobilePunchRefusal,
  type MobilePunchResultDto,
  type MyMobileAttendanceDto,
  type RegisterMobileDevice,
  type ReportClientPunchRefusal,
} from '@ecms/contracts';
import { AppError, ConflictError, NotFoundError, ValidationError } from '../../../../shared/errors';
import { type AuthContext } from '../../../../shared/types';
import { logger } from '../../../../infrastructure/logging/logger';
import { getCache } from '../../../../infrastructure/redis/cache';
import { auditService } from '../../../../platform/audit';
import { settingsService } from '../../../../platform/settings';
import { attendanceCredentials, type AttendanceCredentialOwner } from '../../../../platform/auth';
import { emit } from '../../../../platform/kernel/event-bus';
import { employeeRepository, type EmployeeDoc } from '../../employee-management/employees';
import { dateOnlyIso } from '../../shared/business-date';
import { shiftAssignmentService } from '../assignments';
import {
  countedPair,
  dayRecordService,
  defaultPatternFor,
  departmentHoursMap,
  arrivalOn,
  loadWindowFor,
  punchesOfDate,
  workingTimesEnabled,
  type EnginePunch,
  type EngineShift,
} from '../day-records';
import { punchRepository, type AttendancePunchDoc } from '../punches';
import { shiftRepository, type ShiftDoc } from '../shifts';
import { attendanceAreaRepository } from './attendance-area.repository';
import { mobileAttendanceIndexesReady } from './mobile-indexes';
import { type MobileDeviceDoc } from './mobile-device.model';
import { mobileDeviceRepository } from './mobile-device.repository';
import {
  areaForPunch,
  areaIdsOf,
  bindingRefusal,
  CLIENT_REFUSAL_DEDUPE_MS,
  dayOpensAt,
  devicePublicKeyObject,
  isPhoneUserAgent,
  nearestArea,
  phoneRecordedOf,
  placeAgainstAreas,
  positionRefusal,
  punchCountsOn,
  punchHeldBack,
  punchPurpose,
  punchSigningPayload,
  retapOpensAt,
  toMyPunch,
  verifyDeviceSignature,
  workDateCandidates,
  workDateFor,
  yesterdayStillOpen,
} from './mobile-punch.logic';
import { type PunchAttemptNearestArea } from './punch-attempt.model';
import { punchAttemptRepository } from './punch-attempt.repository';

/** What the request says about the browser it came from — read by the controller, never stored raw. */
export interface MobileClient {
  userAgent: string | null;
  /** The `Sec-CH-UA-Mobile` client hint (`?1` on a phone), when the browser sends one. */
  clientHintMobile: string | null;
  /** `PHONE_DESKTOP_SITE_HEADER` (`1`), from a phone whose browser asks for the desktop site. */
  phoneDesktopSite: string | null;
  ip: string | null;
}

const isFromPhone = (client: MobileClient): boolean =>
  isPhoneUserAgent(client.userAgent, client.clientHintMobile, client.phoneDesktopSite);

/** A user-agent is evidence, not a document: what is kept of one is bounded. */
const USER_AGENT_KEPT = 512;

/** The refusals in plain words for the API's own message; the screen words them from the code. */
const REFUSAL_TEXT: Record<MobilePunchRefusal, string> = {
  outsideAreas: 'The position is outside every attendance area',
  lowAccuracy: 'The position is too rough to tell inside from outside',
  locationUnavailable: 'No fresh position was available',
  locationDenied: 'Location access was denied',
  deviceNotRegistered: 'No phone is registered for this person',
  deviceMismatch: 'This is not the phone registered for this person',
  fingerprintFailed: 'The fingerprint check did not pass',
  notAPhone: 'Attendance is recorded from a phone only',
};

/** 422 `MOBILE_PUNCH_REFUSED`, the reason in `details[0].code` — what the card reads. */
export const mobilePunchRefused = (reason: MobilePunchRefusal): AppError =>
  new AppError(ErrorCodes.MOBILE_PUNCH_REFUSED, 422, `Phone punch refused: ${reason}`, {
    details: [{ code: reason, message: REFUSAL_TEXT[reason] }],
  });

const challengeExpired = (): AppError =>
  new AppError(
    ErrorCodes.MOBILE_PUNCH_CHALLENGE_EXPIRED,
    409,
    'The challenge was used, has expired or belongs to another session — ask for a new one',
  );

const alreadyRegistered = (): AppError =>
  new AppError(
    ErrorCodes.MOBILE_DEVICE_ALREADY_REGISTERED,
    409,
    'A phone is already registered for this person — HR removes it before another is registered',
  );

const phoneTaken = (): AppError =>
  new AppError(
    ErrorCodes.MOBILE_DEVICE_TAKEN,
    409,
    'This phone is registered to another employee — HR removes that registration first',
  );

const unusableKey = (): AppError =>
  new ValidationError([
    { field: 'publicKey', code: 'invalid', message: 'Not a usable P-256 public key' },
  ]);

/** What a phone's own confirmation challenge may answer: never a punch, nor a punch's this. */
const CONFIRM_PURPOSE = 'device-confirm';

/** The lease that makes «one client report per person, kind and reason» atomic. */
const clientRefusalLeaseKey = (input: {
  employeeId: string;
  kind: MobilePunchKind;
  reason: MobilePunchRefusal;
}): string => `attendance-attempt-report:${input.employeeId}:${input.kind}:${input.reason}`;

const ownerOf = (ctx: AuthContext): AttendanceCredentialOwner => ({
  userId: ctx.userId,
  sessionId: ctx.sessionId,
});

const localized = (name: LocalizedString, locale: Locale): string =>
  locale === 'en' ? name.en : name.ar;

/**
 * What a work date expects of the person, exactly as `computeDay` resolves it: the engine's
 * expectation, and the shift document behind it when it came from an assignment. A pattern has no
 * document — the card then shows its hours and no shift name.
 */
interface Expectation {
  shiftDoc: ShiftDoc | null;
  shift: EngineShift | null;
}

/** A punch as the engine counts it, with the area a phone punch was accepted in for the card. */
type CountedRow = EnginePunch & { areaId: Types.ObjectId | null };

/** The day the card speaks for: its work date, its expectation, the punches the engine counts. */
interface CardDay {
  workDate: Date;
  expectation: Expectation;
  /** Attributed to the work date (`attributePunches`), any order. */
  punches: CountedRow[];
  /** The organization's re-tap gap (`hr.attendance.minPunchGapMinutes`), as the day row uses it. */
  minPunchGapMinutes: number;
}

/** The organization subject: the re-tap gap has no branch or person override. */
const ORG_SUBJECT = { userId: null, branchId: null };

/** The engine's reading of a punch row — the fields `computeDay` maps, and the phone's area. */
const toCountedRow = (row: AttendancePunchDoc): CountedRow => ({
  at: row.at,
  direction: row.direction,
  source: row.source,
  branchIdAtPunch: row.branchIdAtPunch === null ? null : String(row.branchIdAtPunch),
  // D13 — a phone punch belongs to the work date it was written for (`attributePunches`).
  workDate: row.workDate ?? null,
  areaId: row.areaId ?? null,
});

/** A shift document narrowed to the expectation the engine derives against. */
const engineShiftOf = (shift: ShiftDoc): EngineShift => ({
  startTime: shift.startTime,
  endTime: shift.endTime,
  crossesMidnight: shift.crossesMidnight,
  breakMinutes: shift.breakMinutes,
  graceInMinutes: shift.graceInMinutes,
  graceOutMinutes: shift.graceOutMinutes,
});

/** One refused attempt, as it is kept. */
interface RefusedAttempt {
  ctx: AuthContext;
  employee: EmployeeDoc;
  client: MobileClient;
  kind: MobilePunchKind;
  reason: MobilePunchRefusal;
  position: MobilePosition | null;
  nearest: PunchAttemptNearestArea | null;
  device: MobileDeviceDoc | null;
  keyId: string | null;
  at: Date;
}

class MobilePunchService {
  /** The employee this login is — the only person any of these calls is ever about. */
  private async own(ctx: AuthContext): Promise<EmployeeDoc> {
    const employee = await employeeRepository.findByUserIdSystem(ctx.userId);
    if (employee === null) throw new NotFoundError('no employee is linked to this login');
    return employee;
  }

  /** The shift assigned for the date — nobody's while working times are switched off. */
  private async shiftOn(employeeId: string, date: Date): Promise<ShiftDoc | null> {
    if (!(await workingTimesEnabled())) return null;
    const shiftId = await shiftAssignmentService.resolveShiftIdForDate(employeeId, date);
    return shiftId === null ? null : shiftRepository.findById(shiftId);
  }

  /**
   * The department's working hours, else the branch's default pattern — dated nothing, and nobody's
   * while working times are switched off.
   */
  private async patternOf(employee: EmployeeDoc): Promise<EngineShift | null> {
    if (!(await workingTimesEnabled())) return null;
    return defaultPatternFor(
      String(employee.employment.branchId),
      employee.employment.departmentId == null ? null : String(employee.employment.departmentId),
    );
  }

  /**
   * What yesterday and today expect of the person — `computeDay`'s resolution, step for step: the
   * shift the assignment names (a missing document falls through, as it does there), else the
   * department's working hours or the branch's default pattern. The pattern does not depend on the
   * date, so it is read once for both, and only when one of them has no assignment.
   */
  private async expectationsOn(
    employee: EmployeeDoc,
    yesterday: Date,
    today: Date,
  ): Promise<{ yesterday: Expectation; today: Expectation }> {
    const employeeId = String(employee._id);
    const [yesterdayDoc, todayDoc] = await Promise.all([
      this.shiftOn(employeeId, yesterday),
      this.shiftOn(employeeId, today),
    ]);
    const pattern =
      yesterdayDoc === null || todayDoc === null ? await this.patternOf(employee) : null;
    const expectationOf = (shiftDoc: ShiftDoc | null): Expectation =>
      shiftDoc === null
        ? { shiftDoc: null, shift: pattern }
        : { shiftDoc, shift: engineShiftOf(shiftDoc) };
    return { yesterday: expectationOf(yesterdayDoc), today: expectationOf(todayDoc) };
  }

  /**
   * What TOMORROW expects of the person — read only when the card speaks for tomorrow (once
   * today's window is over, `workDateFor`), resolved the same way.
   */
  private async expectationOn(employee: EmployeeDoc, date: Date): Promise<Expectation> {
    const shiftDoc = await this.shiftOn(String(employee._id), date);
    return shiftDoc === null
      ? { shiftDoc: null, shift: await this.patternOf(employee) }
      : { shiftDoc, shift: engineShiftOf(shiftDoc) };
  }

  /** The organization's re-tap gap — the number the day row collapses re-taps by. */
  private async minPunchGapMinutes(): Promise<number> {
    return settingsService.resolve<number>(HrAttendanceSettingKeys.MinPunchGapMinutes, ORG_SUBJECT);
  }

  /**
   * Every punch the day row counts on the work date — read from the engine's window for the date
   * (`loadWindowFor`) and attributed by the engine's rule (`punchesOfDate`: by direction, and a
   * phone punch only on the work date it was written for). With no expectation, by the scans
   * themselves (`punchesByScan`), as the day row does.
   */
  private async punchesFor(
    employee: EmployeeDoc,
    workDate: Date,
    shift: EngineShift | null,
  ): Promise<CountedRow[]> {
    const { from, to } = loadWindowFor(workDate, shift);
    const rows = await punchRepository.listForWindow(employee._id, from, to);
    const punches = rows.map(toCountedRow);
    return punchesOfDate(workDate, shift, punches, {
      departmentHours: await this.departmentHours(employee),
      minPunchGapMinutes: await this.minPunchGapMinutes(),
    });
  }

  /** The hours stored for the person's department: how long a check-in of theirs can stay open. */
  private async departmentHours(employee: EmployeeDoc): Promise<number | null> {
    const { departmentId } = employee.employment;
    if (departmentId == null) return null;
    return (await departmentHoursMap())[String(departmentId)]?.hours ?? null;
  }

  /**
   * The work date at `now` (D3, `workDateFor`) — today on Cairo's calendar, unless yesterday is
   * still open or today's window is already over — with its expectation and punches. Yesterday's
   * punches are read only while yesterday can still be open, tomorrow's expectation only when the
   * card speaks for tomorrow.
   */
  private async currentDay(employee: EmployeeDoc, now: Date): Promise<CardDay> {
    const { yesterday, today, tomorrow } = workDateCandidates(now);
    const [expected, minPunchGapMinutes] = await Promise.all([
      this.expectationsOn(employee, yesterday, today),
      this.minPunchGapMinutes(),
    ]);
    const { yesterday: yesterdayExpected, today: todayExpected } = expected;
    const yesterdayPunches = yesterdayStillOpen(now, yesterdayExpected.shift, todayExpected.shift)
      ? await this.punchesFor(employee, yesterday, yesterdayExpected.shift)
      : null;
    // With no hours to end yesterday by, today's own arrival can (`phoneCheckInOpen`).
    const arrivedTodayAt =
      yesterdayExpected.shift === null
        ? arrivalOn(today, await this.punchesFor(employee, today, todayExpected.shift))
        : null;
    const workDate = workDateFor({
      now,
      yesterdayShift: yesterdayExpected.shift,
      todayShift: todayExpected.shift,
      yesterdayCounted:
        yesterdayPunches === null
          ? null
          : {
              ...countedPair(yesterdayPunches, minPunchGapMinutes),
              phoneRecorded: phoneRecordedOf(yesterdayPunches),
            },
      departmentHours: await this.departmentHours(employee),
      arrivedTodayAt,
    });
    if (workDate.getTime() === yesterday.getTime()) {
      return {
        workDate,
        expectation: yesterdayExpected,
        punches: yesterdayPunches ?? [],
        minPunchGapMinutes,
      };
    }
    const expectation =
      workDate.getTime() === tomorrow.getTime()
        ? await this.expectationOn(employee, tomorrow)
        : todayExpected;
    return {
      workDate,
      expectation,
      punches: await this.punchesFor(employee, workDate, expectation.shift),
      minPunchGapMinutes,
    };
  }

  /**
   * The card's answer: the day row's counted arrival and departure (`countedPair`), the
   * expectation, when the work date's window opens if it has not (`dayOpensAt`), the re-tap gap and
   * when a punch would no longer be folded into the last scan (`retapOpensAt`), which of the date's
   * phone punches are spent, and the phone.
   */
  private async answer(
    ctx: AuthContext,
    employee: EmployeeDoc,
    day: CardDay,
    now: Date,
  ): Promise<MyMobileAttendanceDto> {
    const { arrival, departure } = countedPair(day.punches, day.minPunchGapMinutes);
    const [device, areaNames] = await Promise.all([
      mobileDeviceRepository.findActiveForEmployeeSystem(String(employee._id)),
      attendanceAreaRepository.namesByIdsSystem(areaIdsOf([arrival, departure])),
    ]);
    const { shift, shiftDoc } = day.expectation;
    const opensAt = dayOpensAt(now, day.workDate, shift);
    const retapOpens = retapOpensAt(now, day.punches, day.minPunchGapMinutes);
    return {
      workDate: dateOnlyIso(day.workDate),
      shift:
        shift === null
          ? null
          : {
              // A pattern is not a shift: its hours are shown, and no name is made up for it.
              name: shiftDoc === null ? null : localized(shiftDoc.name, ctx.locale),
              startTime: shift.startTime,
              endTime: shift.endTime,
              crossesMidnight: shift.crossesMidnight,
            },
      checkIn: toMyPunch(arrival, areaNames),
      checkOut: toMyPunch(departure, areaNames),
      dayOpensAt: opensAt === null ? null : opensAt.toISOString(),
      minPunchGapMinutes: day.minPunchGapMinutes,
      retapOpensAt: retapOpens === null ? null : retapOpens.toISOString(),
      phoneRecorded: phoneRecordedOf(day.punches),
      device:
        device === null
          ? { status: 'none' }
          : {
              status: 'active',
              deviceId: String(device._id),
              keyId: device.keyId,
              label: device.label,
              registeredAt: device.registeredAt.toISOString(),
            },
      serverTime: now.toISOString(),
    };
  }

  /**
   * A refused attempt, kept for review — never beside the punches (the engine reads those).
   *
   * The registered phone is named on the attempt only when the attempt came from it, as far as the
   * request says: it named that phone's key, and it was not refused as ANOTHER phone
   * (`deviceMismatch` — the key or the credential was not the phone's, or its signature did not
   * verify). Otherwise the attempt names no phone — HR reads «unknown phone», and the key, the
   * address and the browser it did send stay on it as the evidence — never the employee's own phone
   * for an attempt made from a different one or from a computer.
   */
  private async keep(attempt: RefusedAttempt): Promise<void> {
    await mobileAttendanceIndexesReady();
    const { ctx, employee, client, position } = attempt;
    const device =
      attempt.device !== null &&
      attempt.keyId === attempt.device.keyId &&
      attempt.reason !== 'deviceMismatch'
        ? attempt.device
        : null;
    await punchAttemptRepository.create(
      {
        employeeId: employee._id,
        userId: new Types.ObjectId(ctx.userId),
        employeeBranchId: employee.employment.branchId,
        at: attempt.at,
        kind: attempt.kind,
        reason: attempt.reason,
        position:
          position === null
            ? null
            : {
                lat: position.lat,
                lng: position.lng,
                accuracyMeters: position.accuracyMeters,
                fixedAt: position.fixedAt,
              },
        nearestArea: attempt.nearest,
        deviceId: device === null ? null : device._id,
        deviceLabel: device === null ? null : device.label,
        keyId: attempt.keyId,
        ip: client.ip,
        userAgent: client.userAgent === null ? null : client.userAgent.slice(0, USER_AGENT_KEPT),
      },
      { by: ctx.userId },
    );
  }

  /** The day row follows the punch at once; a frozen month stays frozen, and a failure is logged. */
  private async recompute(employeeId: string, workDate: Date): Promise<void> {
    try {
      // 'frozen' is an answer, not an error: the punch is evidence all the same, and a frozen
      // month is the payroll run's to reopen, never a phone's.
      await dayRecordService.computeDay(employeeId, workDate);
    } catch (error) {
      // The punch is written; the nightly compute and any later recompute will derive the day.
      logger.error({ err: error, employeeId }, 'attendance: phone punch recompute failed');
    }
  }

  // ── The card ──────────────────────────────────────────────────────────────

  async me(ctx: AuthContext): Promise<MyMobileAttendanceDto> {
    const employee = await this.own(ctx);
    const now = new Date();
    return this.answer(ctx, employee, await this.currentDay(employee, now), now);
  }

  // ── Registering this phone ────────────────────────────────────────────────

  /**
   * The fingerprint credential's challenge — from a phone, for a person with no registered phone.
   *
   * No credential is excluded. The only one that could matter is an ACTIVE phone's, and a person
   * with one is refused above. A REMOVED phone's credential must not be excluded: the phone may
   * still hold it (clearing the site's data does not remove it), and the platform would then refuse
   * to make a new one there — the very phone HR removed so the person could register it again
   * (its key lost, say) could never be registered.
   */
  async deviceOptions(
    ctx: AuthContext,
    client: MobileClient,
  ): Promise<MobileDeviceCreationOptionsDto> {
    const employee = await this.own(ctx);
    if (!isFromPhone(client)) {
      throw mobilePunchRefused('notAPhone');
    }
    const active = await mobileDeviceRepository.findActiveForEmployeeSystem(String(employee._id));
    if (active !== null) throw alreadyRegistered();
    return attendanceCredentials.registrationOptions({
      owner: ownerOf(ctx),
      userName: `الحضور · ${employee.code}`,
      displayName: `الحضور · ${employee.personal.fullNameAr}`,
      excludeCredentials: [],
    });
  }

  /**
   * «تسجيل هذا الموبايل»: the fingerprint credential verified, the phone's key read, and the phone
   * registered `active` — the person's phone at once. The one-active rule is the database's, so two
   * registrations racing cannot both win.
   */
  async registerDevice(
    ctx: AuthContext,
    client: MobileClient,
    input: RegisterMobileDevice,
  ): Promise<MyMobileAttendanceDto> {
    const employee = await this.own(ctx);
    const employeeId = String(employee._id);
    if (!isFromPhone(client)) {
      throw mobilePunchRefused('notAPhone');
    }
    // The challenge is consumed here, whatever follows.
    const verified = await attendanceCredentials.verifyRegistration({
      owner: ownerOf(ctx),
      response: input.credential,
    });
    if (!verified.ok) {
      throw verified.reason === 'expired'
        ? challengeExpired()
        : mobilePunchRefused('fingerprintFailed');
    }
    // A key that cannot verify would refuse every punch it signs: refused now, not then.
    if (devicePublicKeyObject(input.publicKey) === null) throw unusableKey();
    if ((await mobileDeviceRepository.findActiveForEmployeeSystem(employeeId)) !== null) {
      throw alreadyRegistered();
    }

    await mobileAttendanceIndexesReady();
    const now = new Date();
    const outcome = await mobileDeviceRepository.createActive(
      {
        employeeId: employee._id,
        userId: new Types.ObjectId(ctx.userId),
        employeeBranchId: employee.employment.branchId,
        keyId: input.keyId,
        publicKey: input.publicKey,
        credentialId: verified.credential.id,
        credentialPublicKey: verified.credential.publicKey,
        counter: verified.credential.counter,
        transports: verified.credential.transports,
        label: input.label,
        platform: input.platform,
        registeredAt: now,
        lastPunchAt: null,
        revokedAt: null,
        revokedBy: null,
        reason: null,
      },
      ctx.userId,
    );
    if ('duplicate' in outcome) {
      if (outcome.duplicate === 'activeEmployee') throw alreadyRegistered();
      // The key lives on the phone, one for the browser whoever signs in (device-key.ts): a key
      // some active registration holds is another employee's registered phone.
      if (outcome.duplicate === 'key') throw phoneTaken();
      throw new ConflictError('This fingerprint credential is already registered');
    }
    const device = outcome.created;
    await auditService.record({
      entityRef: {
        moduleId: 'hr',
        entityType: 'attendanceMobileDevice',
        entityId: String(device._id),
      },
      action: 'create',
      changes: [
        { field: 'employeeId', old: null, new: employeeId },
        { field: 'status', old: null, new: device.status },
        { field: 'label', old: null, new: device.label },
        { field: 'platform', old: null, new: device.platform },
      ],
    });
    return this.answer(ctx, employee, await this.currentDay(employee, now), now);
  }

  // ── The registered phone, in a browser that does not hold its key ─────────

  /**
   * The challenge the registered phone confirms itself against, naming its own fingerprint
   * credential — and only as the phone's own (`internal`): not a passkey reached on another phone
   * by a QR code.
   */
  async confirmOptions(ctx: AuthContext, client: MobileClient): Promise<MobilePunchOptionsDto> {
    const employee = await this.own(ctx);
    if (!isFromPhone(client)) {
      throw mobilePunchRefused('notAPhone');
    }
    const device = await mobileDeviceRepository.findActiveForEmployeeSystem(String(employee._id));
    if (device === null) throw mobilePunchRefused('deviceNotRegistered');
    return attendanceCredentials.authenticationOptions({
      owner: ownerOf(ctx),
      purpose: CONFIRM_PURPOSE,
      credential: { id: device.credentialId, transports: ['internal'] },
    });
  }

  /**
   * «هذا موبايلي المسجّل»: the key lives in one browser's storage and the fingerprint credential in
   * the phone, so a registered phone opened in another browser, or whose browser lost its storage,
   * is still told apart from any other phone — by the credential made at its registration. Once
   * that answers, this browser's key takes the registration's place, and HR has nothing to do.
   *
   * Every punch still needs both the credential and the key. What this gives up is only the case the
   * key alone covered: a credential the platform copies to the person's other devices (an iPhone's,
   * through iCloud Keychain) can move the registration to one of them. It is the person's own
   * device, one at a time, and every move is in the audit log.
   */
  async confirmDevice(
    ctx: AuthContext,
    client: MobileClient,
    input: ConfirmMobileDevice,
  ): Promise<MyMobileAttendanceDto> {
    const employee = await this.own(ctx);
    if (!isFromPhone(client)) {
      throw mobilePunchRefused('notAPhone');
    }
    // The challenge is consumed here, whatever follows.
    const challenge = await attendanceCredentials.takeChallenge({
      owner: ownerOf(ctx),
      purpose: CONFIRM_PURPOSE,
    });
    if (challenge === null) throw challengeExpired();
    const device = await mobileDeviceRepository.findActiveForEmployeeSystem(String(employee._id));
    if (device === null) throw mobilePunchRefused('deviceNotRegistered');
    // Some browsers offer the QR code whatever the transports say: the registered phone, near by,
    // would then answer for this one.
    if (input.assertion.authenticatorAttachment === 'cross-platform') {
      throw mobilePunchRefused('deviceMismatch');
    }
    if (!(await this.fingerprintAnswered(ctx, device, challenge, input.assertion))) {
      throw mobilePunchRefused('fingerprintFailed');
    }
    // A key that cannot verify would refuse every punch it signs: refused now, not then.
    if (devicePublicKeyObject(input.publicKey) === null) throw unusableKey();

    await mobileAttendanceIndexesReady();
    const outcome = await mobileDeviceRepository.rebindKey(
      device._id,
      { keyId: input.keyId, publicKey: input.publicKey, label: input.label },
      ctx.userId,
    );
    // HR removed the phone while the prompt was open.
    if (outcome === null) throw mobilePunchRefused('deviceNotRegistered');
    // The one rule a key can meet: it is another employee's registered phone.
    if ('duplicate' in outcome) throw phoneTaken();
    if (outcome.replaced.keyId !== input.keyId) {
      await auditService.record({
        entityRef: {
          moduleId: 'hr',
          entityType: 'attendanceMobileDevice',
          entityId: String(device._id),
        },
        action: 'update',
        changes: [
          { field: 'keyId', old: outcome.replaced.keyId, new: input.keyId },
          { field: 'label', old: outcome.replaced.label, new: input.label },
        ],
      });
    }
    const now = new Date();
    return this.answer(ctx, employee, await this.currentDay(employee, now), now);
  }

  /**
   * Did the registered phone's credential answer `challenge`, with the fingerprint? Its counter is
   * kept whatever the caller decides next: the authenticator has already moved on.
   */
  private async fingerprintAnswered(
    ctx: AuthContext,
    device: MobileDeviceDoc,
    challenge: string,
    response: MobilePunch['assertion'],
  ): Promise<boolean> {
    const fingerprint = await attendanceCredentials.verifyAssertion({
      userId: ctx.userId,
      challenge,
      response,
      credential: {
        id: device.credentialId,
        publicKey: device.credentialPublicKey,
        counter: device.counter,
        transports: device.transports,
      },
    });
    if (!fingerprint.verified) return false;
    if (fingerprint.newCounter !== device.counter) {
      await mobileDeviceRepository.updateCounter(device._id, fingerprint.newCounter);
    }
    return true;
  }

  // ── The punch ─────────────────────────────────────────────────────────────

  /**
   * A challenge for one punch of this kind, naming the registered phone's credential. No phone
   * registered: refused and NOT kept — nothing was attempted yet.
   */
  async punchOptions(ctx: AuthContext, input: MobilePunchOptions): Promise<MobilePunchOptionsDto> {
    const employee = await this.own(ctx);
    const device = await mobileDeviceRepository.findActiveForEmployeeSystem(String(employee._id));
    if (device === null) throw mobilePunchRefused('deviceNotRegistered');
    return attendanceCredentials.authenticationOptions({
      owner: ownerOf(ctx),
      purpose: punchPurpose(input.kind),
      credential: { id: device.credentialId, transports: device.transports },
    });
  }

  /**
   * «Am I inside?», before the press. The position is measured against the active areas and dropped:
   * no attempt is kept and nothing is written, because nobody has tried anything yet.
   */
  async place(ctx: AuthContext, input: MobilePunchPlaceQuery): Promise<MobilePunchPlaceDto> {
    await this.own(ctx);
    const point = { lat: round6(input.lat), lng: round6(input.lng) };
    return placeAgainstAreas(
      point,
      input.accuracyMeters,
      await attendanceAreaRepository.listActiveSystem(),
    );
  }

  async punch(
    ctx: AuthContext,
    client: MobileClient,
    input: MobilePunch,
  ): Promise<MobilePunchResultDto> {
    const employee = await this.own(ctx);
    const employeeId = String(employee._id);

    // 1. This session's challenge for this kind — consumed now, whatever follows.
    const challenge = await attendanceCredentials.takeChallenge({
      owner: ownerOf(ctx),
      purpose: punchPurpose(input.kind),
    });
    if (challenge === null) throw challengeExpired();

    const now = new Date();
    const device = await mobileDeviceRepository.findActiveForEmployeeSystem(employeeId);
    const refuse = async (
      reason: MobilePunchRefusal,
      nearest: PunchAttemptNearestArea | null = null,
    ): Promise<never> => {
      await this.keep({
        ctx,
        employee,
        client,
        kind: input.kind,
        reason,
        position: input.position,
        nearest,
        device,
        keyId: input.keyId,
        at: now,
      });
      throw mobilePunchRefused(reason);
    };

    // 2. A phone; a registered phone; that phone.
    const binding = bindingRefusal({
      phone: isFromPhone(client),
      device,
      keyId: input.keyId,
      credentialId: input.assertion.id,
      rawCredentialId: input.assertion.rawId,
    });
    if (binding !== null) return refuse(binding);
    if (device === null) return refuse('deviceNotRegistered');

    // 3. The fingerprint.
    if (!(await this.fingerprintAnswered(ctx, device, challenge, input.assertion))) {
      return refuse('fingerprintFailed');
    }

    // 4. The phone's own key signed this challenge, this kind and this position.
    const payload = punchSigningPayload(challenge, input.kind, input.position);
    if (!verifyDeviceSignature(device.publicKey, payload, input.deviceSignature)) {
      return refuse('deviceMismatch');
    }

    // 5. A fresh position, fine enough to place.
    const unusable = positionRefusal(input.position, now);
    if (unusable !== null) return refuse(unusable);

    // 6. Inside an active area.
    const point = { lat: round6(input.position.lat), lng: round6(input.position.lng) };
    const areas = await attendanceAreaRepository.listActiveSystem();
    const accepted = areaForPunch(point, input.position.accuracyMeters, areas);
    if (accepted === null) {
      const nearest = nearestArea(point, areas);
      return refuse(
        'outsideAreas',
        nearest === null
          ? null
          : {
              id: nearest.area._id,
              name: nearest.area.name,
              distanceMeters: Math.round(nearest.distanceMeters),
            },
      );
    }

    // 7. The punch, for the work date it belongs to — once a work date and direction.
    const day = await this.currentDay(employee, now);
    const unwritten = async (outcome: MobilePunchOutcome): Promise<MobilePunchResultDto> => ({
      ...(await this.answer(ctx, employee, day, now)),
      outcome,
    });
    if (input.workDate !== undefined && input.workDate !== dateOnlyIso(day.workDate)) {
      // The card offered this punch for another work date: it was read before a cut-over and
      // pressed after it (yesterday's check-out at 16:01, once tonight's window opened at 16:00).
      // Written for the date it now belongs to, a check-out would land on a day with no arrival and
      // spend that day's one phone check-out. Nothing is written: the new day, to choose again.
      return unwritten('stale');
    }
    if (!punchCountsOn(now, day.workDate, day.expectation.shift)) {
      // No date's window holds the punch yet — the card's date opens later (`dayOpensAt`: the first
      // day of a shift that starts late, a gap between two different shifts). The day row would
      // never load it, so it could count on no day, and written it would take the date's one phone
      // punch of this kind: the real check-in, when its window opens, would be «already recorded».
      // Nothing is written: the day as it stands, and the card holds its button until then.
      return unwritten('held');
    }
    const heldBack = punchHeldBack({
      kind: input.kind,
      now,
      punches: day.punches,
      minPunchGapMinutes: day.minPunchGapMinutes,
    });
    if (heldBack !== null) {
      // `held`: within the organization's re-tap gap of the last scan the engine keeps — the
      // counted check-in, a reader's check-out pressed by mistake, a reader scan with no direction
      // at the exit — the punch is folded into that scan (strictly less: exactly the gap apart is
      // two visits), so it could never count while the day still lacks it, and written it would
      // take the work date's one phone punch of its kind: the real one would be «already
      // recorded». `stale`: a check-out for a day with no check-in, which the card never offers.
      // Nothing is written: the day as it stands, the card holding its button until `retapOpensAt`.
      return unwritten(heldBack);
    }
    await mobileAttendanceIndexesReady();
    let recorded: AttendancePunchDoc | null = null;
    try {
      recorded = await punchRepository.create(
        {
          employeeId: employee._id,
          at: now,
          direction: input.kind,
          source: 'mobile',
          deviceId: null,
          // The phone stands in no branch's wall: the punch is placed where its owner is filed.
          branchIdAtPunch: employee.employment.branchId,
          employeeBranchId: employee.employment.branchId,
          importBatchId: null,
          supersededBy: null,
          note: null,
          recordedBy: new Types.ObjectId(ctx.userId),
          workDate: day.workDate,
          areaId: accepted.area._id,
          mobileDeviceId: device._id,
          geo: {
            lat: point.lat,
            lng: point.lng,
            accuracyMeters: input.position.accuracyMeters,
            fixedAt: input.position.fixedAt,
          },
        },
        { by: ctx.userId },
      );
    } catch (error) {
      // The one-a-day index (`ux_mobile_employee_workDate_direction`) — the only unique rule a
      // phone punch can meet: already recorded, so the answer is the day as it stands.
      if (!(error instanceof ConflictError)) throw error;
    }

    if (recorded !== null) {
      await mobileDeviceRepository.touchLastPunch(device._id, now);
      await auditService.record({
        entityRef: {
          moduleId: 'hr',
          entityType: 'attendancePunch',
          entityId: String(recorded._id),
        },
        action: 'create',
        changes: [
          { field: 'at', old: null, new: recorded.at.toISOString() },
          { field: 'source', old: null, new: recorded.source },
          { field: 'direction', old: null, new: recorded.direction },
          { field: 'workDate', old: null, new: dateOnlyIso(day.workDate) },
          { field: 'areaId', old: null, new: String(accepted.area._id) },
          { field: 'mobileDeviceId', old: null, new: String(device._id) },
        ],
      });
      await emit(HrAttendanceEvents.PunchRecorded, {
        punchId: String(recorded._id),
        employeeId,
        at: recorded.at.toISOString(),
        direction: recorded.direction,
        source: recorded.source,
      });
      await this.recompute(employeeId, day.workDate);
    }

    // 8. The day the punch was written for, as it now stands.
    const punches = await this.punchesFor(employee, day.workDate, day.expectation.shift);
    return {
      ...(await this.answer(ctx, employee, { ...day, punches }, now)),
      outcome: recorded === null ? 'alreadyRecorded' : 'recorded',
    };
  }

  /**
   * What the phone found on its own before it could ask (no location, location refused, not a
   * phone) — kept like any refusal, once per person, kind and reason in ten minutes: the card
   * reports it each time it is opened.
   *
   * «Once» is a lease taken atomically (`SET NX EX`), so reports sent at the same moment cannot
   * all pass a check before any of them is written; the stored attempts are read too, for when the
   * cache was emptied. A report that fails to be kept gives its lease back.
   */
  async reportClientRefusal(
    ctx: AuthContext,
    client: MobileClient,
    input: ReportClientPunchRefusal,
  ): Promise<void> {
    const employee = await this.own(ctx);
    const employeeId = String(employee._id);
    const now = new Date();
    const cache = getCache();
    const lease = clientRefusalLeaseKey({ employeeId, kind: input.kind, reason: input.reason });
    const token = randomUUID();
    if (!(await cache.setIfAbsent(lease, token, CLIENT_REFUSAL_DEDUPE_MS / 1000))) return;
    try {
      const already = await punchAttemptRepository.storedSinceSystem({
        employeeId,
        kind: input.kind,
        reason: input.reason,
        since: new Date(now.getTime() - CLIENT_REFUSAL_DEDUPE_MS),
      });
      if (already) return;
      await this.keep({
        ctx,
        employee,
        client,
        kind: input.kind,
        reason: input.reason,
        position: null,
        nearest: null,
        device: await mobileDeviceRepository.findActiveForEmployeeSystem(employeeId),
        keyId: input.keyId,
        at: now,
      });
    } catch (error) {
      await cache.delIfValue(lease, token).catch(() => undefined);
      throw error;
    }
  }
}

export const mobilePunchService = new MobilePunchService();
