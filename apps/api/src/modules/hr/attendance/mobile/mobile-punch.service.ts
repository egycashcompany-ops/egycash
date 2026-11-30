// The employee's own phone check-in (D13) — «الحضور بالبصمة من الموبايل»: the welcome card's day,
// registering this phone, and the punch itself.
//
// OWN BY CONSTRUCTION. Every call resolves the employee from the signed-in account
// (`findByUserIdSystem`), never from an id in the request: there is nobody else a caller could
// name, so nobody to authorize onto — the routes authenticate and nothing more.
//
// NO APPROVAL (owner, 2026-11-30: «موضوع اعتماد الموبايل دا مش فعال قوي.. الغيه .. هو يسجل
// بالموبايل واحنا نسجل موبايله وخلاص»). The first phone a person registers is theirs at once; while
// it is, another is refused (`MOBILE_DEVICE_ALREADY_REGISTERED`) until HR removes it.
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
//      check-out that work date is the database's to refuse (E11000), answered as already
//      recorded; then the phone's last punch, the audit, `PunchRecorded`, and the day row
//      recomputed at once. A check-out within `DUPLICATE_PUNCH_WINDOW_MINUTES` of the counted
//      check-in is not written at all: it could never count, and it would take the work date's
//      one phone check-out from the real one;
//   8. the answer is the card's day, for the work date the punch was written for.
//
// THIS FILE IS THE ONE WRITER OF THE PHONE SOURCE (`punch-source-guards.spec.ts`).
import { randomUUID } from 'node:crypto';
import { Types } from 'mongoose';
import {
  DUPLICATE_PUNCH_WINDOW_MINUTES,
  ErrorCodes,
  HrAttendanceEvents,
  round6,
  type Locale,
  type LocalizedString,
  type MobileDeviceCreationOptionsDto,
  type MobilePosition,
  type MobilePunch,
  type MobilePunchKind,
  type MobilePunchOptions,
  type MobilePunchOptionsDto,
  type MobilePunchRefusal,
  type MyMobileAttendanceDto,
  type RegisterMobileDevice,
  type ReportClientPunchRefusal,
} from '@ecms/contracts';
import { AppError, ConflictError, NotFoundError, ValidationError } from '../../../../shared/errors';
import { type AuthContext } from '../../../../shared/types';
import { logger } from '../../../../infrastructure/logging/logger';
import { getCache } from '../../../../infrastructure/redis/cache';
import { auditService } from '../../../../platform/audit';
import { attendanceCredentials, type AttendanceCredentialOwner } from '../../../../platform/auth';
import { emit } from '../../../../platform/kernel/event-bus';
import { employeeRepository, type EmployeeDoc } from '../../employee-management/employees';
import { dateOnlyIso } from '../../shared/business-date';
import { shiftAssignmentService } from '../assignments';
import { attributedTo, countedPunches, dayRecordService } from '../day-records';
import { punchRepository, type AttendancePunchDoc } from '../punches';
import { shiftRepository, type ShiftDoc } from '../shifts';
import { attendanceAreaRepository } from './attendance-area.repository';
import { mobileAttendanceIndexesReady } from './mobile-indexes';
import { type MobileDeviceDoc } from './mobile-device.model';
import { mobileDeviceRepository } from './mobile-device.repository';
import {
  areaForPunch,
  areaIdsOf,
  attributionWindow,
  bindingRefusal,
  CLIENT_REFUSAL_DEDUPE_MS,
  devicePublicKeyObject,
  isPhoneUserAgent,
  nearestArea,
  positionRefusal,
  punchPurpose,
  punchSigningPayload,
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
  ip: string | null;
}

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

const DUPLICATE_PUNCH_WINDOW_MS = DUPLICATE_PUNCH_WINDOW_MINUTES * 60_000;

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

/** The day the card speaks for: its work date, its shift, and every punch in its window. */
interface CardDay {
  workDate: Date;
  shift: ShiftDoc | null;
  punches: AttendancePunchDoc[];
}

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

  private async shiftOn(employeeId: string, date: Date): Promise<ShiftDoc | null> {
    const shiftId = await shiftAssignmentService.resolveShiftIdForDate(employeeId, date);
    return shiftId === null ? null : shiftRepository.findById(shiftId);
  }

  /**
   * Every punch the engine attributes to the work date — the card counts them as it does: by time,
   * and a phone punch only on the work date it was written for (`attributedTo`).
   */
  private async punchesFor(
    employee: EmployeeDoc,
    workDate: Date,
    shift: ShiftDoc | null,
  ): Promise<AttendancePunchDoc[]> {
    const { from, to } = attributionWindow(workDate, shift);
    const rows = await punchRepository.listForWindow(employee._id, from, to);
    return rows.filter((row) => attributedTo(workDate, row));
  }

  /**
   * The work date at `now` (D3, `workDateFor`) — today on Cairo's calendar, unless yesterday's
   * night shift is still open — with its shift and punches. Yesterday's punches are read only
   * while its night shift can still be open.
   */
  private async currentDay(employee: EmployeeDoc, now: Date): Promise<CardDay> {
    const employeeId = String(employee._id);
    const { today, yesterday } = workDateCandidates(now);
    const [yesterdayShift, todayShift] = await Promise.all([
      this.shiftOn(employeeId, yesterday),
      this.shiftOn(employeeId, today),
    ]);
    const yesterdayPunches = yesterdayStillOpen(now, yesterdayShift, todayShift)
      ? await this.punchesFor(employee, yesterday, yesterdayShift)
      : null;
    const workDate = workDateFor({
      now,
      yesterdayShift,
      todayShift,
      yesterdayCounted: yesterdayPunches === null ? null : countedPunches(yesterdayPunches),
    });
    if (workDate.getTime() === yesterday.getTime()) {
      return { workDate, shift: yesterdayShift, punches: yesterdayPunches ?? [] };
    }
    return {
      workDate: today,
      shift: todayShift,
      punches: await this.punchesFor(employee, today, todayShift),
    };
  }

  /** The card's answer: the counted check-in and check-out (`countedPunches`), and the phone. */
  private async answer(
    ctx: AuthContext,
    employee: EmployeeDoc,
    day: CardDay,
    now: Date,
  ): Promise<MyMobileAttendanceDto> {
    const counted = countedPunches(day.punches);
    const [device, areaNames] = await Promise.all([
      mobileDeviceRepository.findActiveForEmployeeSystem(String(employee._id)),
      attendanceAreaRepository.namesByIdsSystem(areaIdsOf([counted.checkIn, counted.checkOut])),
    ]);
    return {
      workDate: dateOnlyIso(day.workDate),
      shift:
        day.shift === null
          ? null
          : {
              name: localized(day.shift.name, ctx.locale),
              startTime: day.shift.startTime,
              endTime: day.shift.endTime,
              crossesMidnight: day.shift.crossesMidnight,
            },
      checkIn: toMyPunch(counted.checkIn, areaNames),
      checkOut: toMyPunch(counted.checkOut, areaNames),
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
    if (!isPhoneUserAgent(client.userAgent, client.clientHintMobile)) {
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
    if (!isPhoneUserAgent(client.userAgent, client.clientHintMobile)) {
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
    if (devicePublicKeyObject(input.publicKey) === null) {
      throw new ValidationError([
        { field: 'publicKey', code: 'invalid', message: 'Not a usable P-256 public key' },
      ]);
    }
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

  async punch(
    ctx: AuthContext,
    client: MobileClient,
    input: MobilePunch,
  ): Promise<MyMobileAttendanceDto> {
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
      phone: isPhoneUserAgent(client.userAgent, client.clientHintMobile),
      device,
      keyId: input.keyId,
      credentialId: input.assertion.id,
      rawCredentialId: input.assertion.rawId,
    });
    if (binding !== null) return refuse(binding);
    if (device === null) return refuse('deviceNotRegistered');

    // 3. The fingerprint.
    const fingerprint = await attendanceCredentials.verifyAssertion({
      userId: ctx.userId,
      challenge,
      response: input.assertion,
      credential: {
        id: device.credentialId,
        publicKey: device.credentialPublicKey,
        counter: device.counter,
        transports: device.transports,
      },
    });
    if (!fingerprint.verified) return refuse('fingerprintFailed');
    if (fingerprint.newCounter !== device.counter) {
      await mobileDeviceRepository.updateCounter(device._id, fingerprint.newCounter);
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
    const { checkIn } = countedPunches(day.punches);
    if (
      input.kind === 'out' &&
      checkIn !== null &&
      now.getTime() - checkIn.at.getTime() <= DUPLICATE_PUNCH_WINDOW_MS
    ) {
      // Within the window of the counted check-in, a check-out is the same punch (D13.5): it could
      // never count, and written it would take the work date's one phone check-out — the real one,
      // hours later, would then be «already recorded». Nothing is written: the day as it stands.
      return this.answer(ctx, employee, day, now);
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
    const punches = await this.punchesFor(employee, day.workDate, day.shift);
    return this.answer(ctx, employee, { ...day, punches }, now);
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
