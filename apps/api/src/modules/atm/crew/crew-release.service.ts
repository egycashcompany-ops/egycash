// When a day's plan goes out to its crew — «وقت نزول التشغيلة» (docs/12-planning/atm-crew-board.md §25).
//
// THE OWNER, 2026-12-23: «يبقى فيه زرار فوق بحدد الوقت اللى المفروض التشغيلة تروح فيه للقادة والاخصائيين
// … والوقت دا بختاره مره واحده واقدر اعدل عليه بس ادام اخترت يفضل موجود». One time a branch, a setting
// (`atm.crewRelease`), read fresh wherever it is asked: a day goes out once its time has come AND it
// is saved. Nothing is queued ahead, so a time changed at noon is the time that evening.
//
//   · Out is one fact, `releasedAt` on the day's head: from the stamp its crew may read the day
//     (my-crew.service.ts), and it is never cleared, whatever the time is changed to after. A time
//     alone shows nobody anything, so a wrong one corrected before the next minute did nothing.
//   · The minute's task (`atm.crewRelease`) sends the days whose time has come; a save that comes
//     after the time sends its day at once (`afterSave`), the task being its net.
//   · The stamp and the rows it sends are one transaction, on the head every save of the day moves: a
//     save is either in what goes out, or finds the day out and tells the people whose OWN row it
//     changed, and them alone. Nobody hears twice, and nobody taken off is left believing otherwise.
//   · Then the notices, and `crewToldAt` after the last: a crash between leaves it empty, and the next
//     minute tells the rest — one notice a person, branch and day (the platform's idempotency key).
//   · A day not saved when its time comes goes to nobody (an unsaved day only shows the standing crew:
//     the desk has not said it is the plan) — those who plan the branch are told, once.
import {
  ATM_CREW_SLOT_FIELDS,
  AtmCrewTemplates,
  AtmSettingKeys,
  addDaysYmd,
  atmCrewBoardDayRef,
  atmCrewReleaseAt,
  cairoYmd,
  type AtmCrewDayReleaseDto,
  type AtmCrewReleaseSetting,
  type LocalizedString,
  type SetAtmCrewRelease,
} from '@ecms/contracts';
import { logger } from '../../../infrastructure/logging/logger';
import { auditService } from '../../../platform/audit';
import { unitOfWork } from '../../../platform/kernel/unit-of-work';
import { searchDirectoryEmployees } from '../../../platform/directory';
import { notificationsService } from '../../../platform/notifications';
import { settingsService } from '../../../platform/settings';
import { type AuthContext } from '../../../shared/types';
import { asSettingsEditor } from '../shared/settings-authority';
import { type AtmCrewAssignmentDoc } from './crew-assignment.model';
import { atmCrewAssignmentRepository } from './crew-assignment.repository';
import { atmCrewActiveBranches, requireAtmCrewPlannable } from './crew-branch';
import { type AtmCrewDayDoc } from './crew-day.model';
import { signalCrewBoard } from './crew-signals';
import { atmCrewRowFacts } from './crew-snapshot';

/** How long after its time an unsaved day is still worth telling the desk of: the task's own misses. */
const NOT_SAVED_WINDOW_MS = 15 * 60 * 1000;
/** Logins read at a time. */
const LOGINS_PAGE = 100;

/** The day as a notice reads it: 24/12/2026, the same in both languages. */
const dayWords = (date: string): string => date.split('-').reverse().join('/');

/**
 * What each person of these rows works, as one comparable line: their row's van, shift, sector, line,
 * time and type, and their own slot on it. Who works beside them is not part of it: a colleague changed is
 * no change of theirs to be woken for. Pure.
 */
export const assignmentsOf = (
  rows: readonly AtmCrewAssignmentDoc[],
): ReadonlyMap<string, string> => {
  const lines = new Map<string, string[]>();
  for (const row of rows) {
    const facts = atmCrewRowFacts(row);
    for (const slot of ATM_CREW_SLOT_FIELDS) {
      const employeeId = facts[slot];
      if (employeeId === null) continue;
      const line = JSON.stringify([
        facts.shift,
        facts.vehicleId,
        facts.sectorId,
        facts.direction,
        facts.plannedTime,
        facts.shiftTypeId,
        slot,
      ]);
      lines.set(employeeId, [...(lines.get(employeeId) ?? []), line]);
    }
  }
  return new Map([...lines].map(([id, own]) => [id, own.sort().join('\n')]));
};

/** Who a save told what: put on the plan, changed on it, or taken off it. Pure. */
export const changesOf = (
  before: ReadonlyMap<string, string>,
  after: ReadonlyMap<string, string>,
): { added: string[]; changed: string[]; removed: string[] } => ({
  added: [...after.keys()].filter((id) => !before.has(id)),
  changed: [...after].flatMap(([id, line]) =>
    before.has(id) && before.get(id) !== line ? [id] : [],
  ),
  removed: [...before.keys()].filter((id) => !after.has(id)),
});

/** The logins of these employees; one with none is told nothing. */
const loginsOf = async (employeeIds: readonly string[]): Promise<Map<string, string>> => {
  const logins = new Map<string, string>();
  for (let at = 0; at < employeeIds.length; at += LOGINS_PAGE) {
    const { items } = await searchDirectoryEmployees({
      employeeIds: employeeIds.slice(at, at + LOGINS_PAGE),
      status: 'employed',
      page: 1,
      pageSize: LOGINS_PAGE,
    });
    for (const employee of items) {
      if (employee.userId !== null) logins.set(employee.employeeId, employee.userId);
    }
  }
  return logins;
};

/** What the board says of its day: the branch's time, when it falls, and whether the day went out. */
export const atmCrewDayRelease = (
  setting: AtmCrewReleaseSetting,
  date: string,
  head: AtmCrewDayDoc | null,
): AtmCrewDayReleaseDto => ({
  ...setting,
  dueAt: atmCrewReleaseAt(setting, date)?.toISOString() ?? null,
  releasedAt: head?.releasedAt?.toISOString() ?? null,
});

/** A day's save as `afterSave` takes it: the rows it found and left, and the head as it moved it. */
export interface AtmCrewDaySaved {
  branchId: string;
  date: string;
  before: readonly AtmCrewAssignmentDoc[];
  after: readonly AtmCrewAssignmentDoc[];
  head: AtmCrewDayDoc;
}

class AtmCrewReleaseService {
  /** The branch's time, as its desk chose it. */
  async settingOf(branchId: string): Promise<AtmCrewReleaseSetting> {
    return settingsService.resolve<AtmCrewReleaseSetting>(AtmSettingKeys.CrewRelease, {
      userId: null,
      branchId,
    });
  }

  /**
   * `PUT /atm/crew-board/release` — whoever plans the branch's board sets its time (the plan's own
   * key, over the platform's settings write, as ATM's settings pages do). Audited there, old and new.
   *
   * A branch's FIRST time does not send today's plan, whatever its hour: it is being worked already, by
   * people who had it another way. It is out from now — they may read it — and nobody is told.
   */
  async set(
    input: SetAtmCrewRelease,
    ctx: AuthContext,
    now: Date = new Date(),
  ): Promise<AtmCrewReleaseSetting> {
    const branch = await requireAtmCrewPlannable(ctx, input.branchId);
    const before = await this.settingOf(branch.branchId);
    const setting: AtmCrewReleaseSetting = { time: input.time, dayBefore: input.dayBefore };
    await settingsService.set(asSettingsEditor(ctx), {
      key: AtmSettingKeys.CrewRelease,
      scope: 'branch',
      scopeRef: branch.branchId,
      value: setting,
    });
    if (before.time === null && setting.time !== null) {
      await this.stamp(branch.branchId, cairoYmd(now), { releasedAt: now, crewToldAt: now });
    }
    await signalCrewBoard(branch.branchId, null);
    return setting;
  }

  /**
   * The minute's task: today's and tomorrow's day of every branch with a time — saved and due, it goes
   * out; due and not saved, its planners are told. One branch's failure stops no other's.
   */
  async releaseDue(now: Date = new Date()): Promise<{ released: number; failed: number }> {
    const run = { released: 0, failed: 0 };
    const today = cairoYmd(now);
    const dates = [today, addDaysYmd(today, 1)];
    for (const { id: branchId, name } of await atmCrewActiveBranches()) {
      for (const date of dates) {
        try {
          // Read as each comes up, never ahead: a branch's crew takes seconds to tell, and a desk may
          // save its day or move its time meanwhile.
          const dueAt = atmCrewReleaseAt(await this.settingOf(branchId), date);
          if (dueAt === null || dueAt > now) continue;
          const head = await atmCrewAssignmentRepository.dayHead(branchId, date);
          if (head === null) {
            if (now.getTime() - dueAt.getTime() <= NOT_SAVED_WINDOW_MS) {
              await this.tellNotSaved(branchId, name, date);
            }
          } else if (head.releasedAt == null) {
            if (await this.release(branchId, date, now)) run.released += 1;
          } else if (head.crewToldAt == null) {
            // Out, and the telling cut short: whoever was told already is not told again.
            await this.tellOut(
              branchId,
              date,
              await atmCrewAssignmentRepository.liveForBranchDay(branchId, date),
              now,
            );
          }
        } catch (error) {
          run.failed += 1;
          logger.error({ err: error, branchId, date }, 'atm crew plan: a day failed to go out');
        }
      }
    }
    if (run.released > 0 || run.failed > 0) logger.info(run, 'atm crew plan: days gone out');
    return run;
  }

  /** The day goes out: its crew may read it from the stamp, and each is told. False — it was out. */
  private async release(branchId: string, date: string, now: Date): Promise<boolean> {
    const rows = await this.stamp(branchId, date, { releasedAt: now, crewToldAt: null });
    if (rows === null) return false;
    await signalCrewBoard(branchId, date);
    await this.tellOut(branchId, date, rows, now);
    return true;
  }

  /** Out, for good, audited — and the rows as they stood at that instant; null — not saved, or out. */
  private async stamp(
    branchId: string,
    date: string,
    stamp: { releasedAt: Date; crewToldAt: Date | null },
  ): Promise<AtmCrewAssignmentDoc[] | null> {
    const out = await unitOfWork(async (session) => {
      const dayId = await atmCrewAssignmentRepository.stampReleased(branchId, date, stamp, session);
      return dayId === null
        ? null
        : {
            dayId,
            rows: await atmCrewAssignmentRepository.liveForBranchDay(branchId, date, session),
          };
    });
    if (out === null) return null;
    await auditService.record({
      entityRef: { moduleId: 'atm', entityType: 'crewBoard', entityId: out.dayId },
      action: 'update',
      changes: [{ field: 'releasedAt', old: null, new: stamp.releasedAt.toISOString() }],
    });
    return out.rows;
  }

  /** Everybody on a day out is told of it, and the day marked so. */
  private async tellOut(
    branchId: string,
    date: string,
    rows: readonly AtmCrewAssignmentDoc[],
    now: Date,
  ): Promise<void> {
    await this.tell(AtmCrewTemplates.Out, [...assignmentsOf(rows).keys()], branchId, date);
    await atmCrewAssignmentRepository.markCrewTold(branchId, date, now);
  }

  /**
   * After a save's commit, with the day as the save found it and as it left it: a day not out whose
   * time has come goes out now; one already out tells the people whose own row this save changed.
   * Best-effort — the plan is saved, whatever becomes of a notice; the task takes up a day this left.
   */
  async afterSave(
    { branchId, date, before, after, head }: AtmCrewDaySaved,
    now: Date = new Date(),
  ): Promise<void> {
    try {
      if (head.releasedAt == null) {
        const dueAt = atmCrewReleaseAt(await this.settingOf(branchId), date);
        if (dueAt !== null && dueAt <= now) await this.release(branchId, date, now);
        return;
      }
      const { added, changed, removed } = changesOf(assignmentsOf(before), assignmentsOf(after));
      // One notice a save: a row changed twice is told twice.
      const save = `:${head.version}`;
      await this.tell(AtmCrewTemplates.Out, added, branchId, date, save);
      await this.tell(AtmCrewTemplates.Changed, changed, branchId, date, save);
      await this.tell(AtmCrewTemplates.Off, removed, branchId, date, save);
    } catch (error) {
      logger.error(
        { err: error, branchId, date },
        'atm crew plan: the crew was not told of a save',
      );
    }
  }

  /** One notice to each of these employees who has a login; a failure stops nobody else's. */
  private async tell(
    template: string,
    employeeIds: readonly string[],
    branchId: string,
    date: string,
    save = '',
  ): Promise<void> {
    if (employeeIds.length === 0) return;
    await Promise.all(
      [...(await loginsOf(employeeIds))].map(async ([employeeId, userId]) => {
        try {
          await notificationsService.notify(
            {
              template,
              to: { userIds: [userId] },
              data: { date: dayWords(date) },
              entityRef: {
                moduleId: 'atm',
                entityType: 'myCrew',
                entityId: atmCrewBoardDayRef(branchId, date),
              },
            },
            // One a person (the platform's own half of the key), branch and day.
            { idempotencyKey: `${template}:${branchId}:${date}${save}` },
          );
        } catch (error) {
          logger.error(
            { err: error, employeeId, template, date },
            'atm crew plan: a notice failed',
          );
        }
      }),
    );
  }

  /** The branch's planners, once a day: its time came and the day is not saved. */
  private async tellNotSaved(branchId: string, name: LocalizedString, date: string): Promise<void> {
    await notificationsService.notify(
      {
        template: AtmCrewTemplates.NotSaved,
        to: { permission: 'atmCrew.plan', scope: 'branch', branchId },
        data: { date: dayWords(date), branch: name.ar },
        entityRef: {
          moduleId: 'atm',
          entityType: 'crewBoard',
          entityId: atmCrewBoardDayRef(branchId, date),
        },
      },
      { idempotencyKey: `${AtmCrewTemplates.NotSaved}:${branchId}:${date}` },
    );
  }
}

export const atmCrewReleaseService = new AtmCrewReleaseService();
