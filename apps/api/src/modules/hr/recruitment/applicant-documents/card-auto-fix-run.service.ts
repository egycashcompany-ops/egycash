// «Fix every ID card photo»: one run over every National-ID card image already on applicants' files,
// tidying each one exactly as a new card is tidied when it is filed (`autoFixCardFile`).
//
// THE SHAPE. A chain of small jobs, each looking at a handful of cards and then queueing the next,
// walking the files in a fixed order (by file group) from where the last one stopped:
//
//   * ONE CARD AT A TIME. The reader that cuts the cards is the same one that checks every card sent
//     through the apply link; a run must not crowd it out. One card at a time takes a few seconds
//     each, so a few thousand cards is an afternoon, and nobody filling in the form notices.
//   * STOPPABLE AND RESUMABLE. Progress is saved after every card, so «stop» is heard within one, and
//     pressing the button again carries on from the card after the last one looked at.
//   * SAFE TO RUN AGAIN. A card the automatic cut was ever filed on is skipped — including one HR has
//     since restored as it came, which is HR's decision to keep. So a second run, or a run over cards
//     that were tidied when they were filed, changes nothing that was already settled.
//   * NOTHING IS LOST. Every cut is the card's next version; the photo as it came stays version 1,
//     one click away in the card's history.
//
// A worker that dies mid-run leaves the run «running» with an old heartbeat. Looking at the run (the
// page polls it while it is open) picks it up again; so does pressing the button.
import { Types } from 'mongoose';
import {
  nationalIdCardTag,
  type CardAutoFixOverviewDto,
  type CardAutoFixRunDto,
} from '@ecms/contracts';
import { isTest } from '../../../../infrastructure/config/env';
import { enqueue } from '../../../../infrastructure/queue/jobs';
import { logger } from '../../../../infrastructure/logging/logger';
import { auditService } from '../../../../platform/audit';
import { fileService } from '../../../../platform/files';
import { userService } from '../../../../platform/users';
import { BusinessRuleError } from '../../../../shared/errors';
import { type AuthContext } from '../../../../shared/types';
import { autoFixCardFile, canCutNationalIdCards, type CardAutoFixResult } from '../applicants';
import { resolveNationalIdCardCategoryId } from '../applicants/national-id-card.files';
import {
  CardAutoFixRunModel,
  type CardAutoFixCounts,
  type CardAutoFixRunDoc,
} from './card-auto-fix-run.model';

export const CARD_AUTO_FIX_RUN_JOB = 'hr.applicant.cardAutoFixRun';

/** Cards looked at per job: a crash costs at most these, and other work gets its turn between. */
const PER_JOB = 10;
/** A job holds the run this long past its last card; a duplicate job finds it held and leaves it. */
const LEASE_MS = 2 * 60_000;
/** A running run that has not moved in this long has lost its worker, and is picked up again. */
const STALE_MS = 5 * 60_000;
/**
 * The reader not answering is asked again, after these pauses, before the run stops: a moment's
 * hiccup should not stop a long run, and a reader that is down should not be hammered.
 */
const READER_RETRY_PAUSES_MS = isTest ? [0, 0] : [3_000, 10_000];

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** The writer every fix is filed under: whoever started the run, so the history says who. */
const runnerContext = (startedBy: Types.ObjectId | null): AuthContext =>
  ({
    userId: startedBy === null ? null : String(startedBy),
    sessionId: 'system',
    branchId: null,
    departmentId: null,
    sectionId: null,
    locale: 'ar',
    permissions: {},
    permissionVersion: 0,
    isPrivileged: false,
  }) as unknown as AuthContext;

/** The cards a run walks: front, back and untagged card images on applicants. Never the face. */
const walked = (categoryId: string) => ({
  moduleId: 'hr',
  entityType: 'applicant',
  categoryId,
  mimePrefix: 'image/',
  excludeTags: [nationalIdCardTag('portrait')],
});

const COUNT_OF: Record<CardAutoFixResult['outcome'], keyof CardAutoFixCounts> = {
  fixed: 'fixed',
  alreadyFine: 'alreadyFine',
  alreadyDone: 'alreadyDone',
  notFound: 'notFound',
  notImage: 'failed',
  // Not reached: a run stops rather than counting a card the reader never answered for.
  unavailable: 'failed',
};

class CardAutoFixRunService {
  /** What the page shows: whether anything can be fixed, how many cards there are, the last run. */
  async overview(): Promise<CardAutoFixOverviewDto> {
    const categoryId = await resolveNationalIdCardCategoryId();
    const [cardImages, last] = await Promise.all([
      fileService.countLiveFilesInCategory(walked(categoryId)),
      CardAutoFixRunModel.findOne({ isDeleted: false })
        .sort({ startedAt: -1 })
        .lean<CardAutoFixRunDoc>(),
    ]);
    if (last !== null && last.status === 'running' && this.isStale(last)) await this.pickUp(last);
    return {
      available: canCutNationalIdCards(),
      cardImages,
      lastRun: last === null ? null : await this.toDto(last),
    };
  }

  /**
   * Start a run, or carry on the last one if it was stopped or lost its worker. One run at a time:
   * pressing the button while one is going answers that run.
   */
  async start(ctx: AuthContext): Promise<CardAutoFixRunDto> {
    if (!canCutNationalIdCards()) {
      throw new BusinessRuleError(
        'The National ID reader is not available, so no card can be fixed now',
      );
    }
    const last = await CardAutoFixRunModel.findOne({ isDeleted: false })
      .sort({ startedAt: -1 })
      .lean<CardAutoFixRunDoc>();
    if (last !== null && last.status === 'running') {
      if (this.isStale(last)) await this.pickUp(last);
      return this.toDto(last);
    }
    if (last !== null && last.status === 'stopped') {
      const resumed = await CardAutoFixRunModel.findOneAndUpdate(
        { _id: last._id, status: 'stopped' },
        {
          $set: {
            status: 'running',
            stopReason: null,
            finishedAt: null,
            heartbeatAt: new Date(),
            leaseUntil: null,
          },
        },
        { new: true },
      ).lean<CardAutoFixRunDoc>();
      if (resumed !== null) {
        await this.audit(ctx, String(resumed._id), 'resumed');
        await this.queueNext(String(resumed._id));
        return this.toDto(resumed);
      }
    }
    const categoryId = await resolveNationalIdCardCategoryId();
    const total = await fileService.countLiveFilesInCategory(walked(categoryId));
    const startedBy = ctx.userId === null ? null : new Types.ObjectId(ctx.userId);
    let run: CardAutoFixRunDoc;
    try {
      const created = await CardAutoFixRunModel.create({
        status: 'running',
        total,
        startedBy,
        startedAt: new Date(),
        heartbeatAt: new Date(),
        createdBy: startedBy,
      });
      run = created.toObject() as CardAutoFixRunDoc;
    } catch (error) {
      // Somebody else started one a moment ago: theirs is the run.
      const running = await CardAutoFixRunModel.findOne({
        status: 'running',
      }).lean<CardAutoFixRunDoc>();
      if (running === null) throw error;
      return this.toDto(running);
    }
    await this.audit(ctx, String(run._id), 'started');
    await this.queueNext(String(run._id));
    return this.toDto(run);
  }

  /** Stop the running run. Heard before the next card; nothing already filed is undone. */
  async stop(ctx: AuthContext): Promise<CardAutoFixRunDto | null> {
    const stopped = await CardAutoFixRunModel.findOneAndUpdate(
      { status: 'running' },
      {
        $set: { status: 'stopped', stopReason: 'byUser', finishedAt: new Date(), leaseUntil: null },
      },
      { new: true },
    ).lean<CardAutoFixRunDoc>();
    if (stopped === null) return null;
    await this.audit(ctx, String(stopped._id), 'stopped');
    return this.toDto(stopped);
  }

  /** One job's turn: a handful of cards, then the next job — or the end of the walk. */
  async runChunk(runId: string): Promise<void> {
    if (!Types.ObjectId.isValid(runId)) return;
    const now = new Date();
    const run = await CardAutoFixRunModel.findOneAndUpdate(
      {
        _id: new Types.ObjectId(runId),
        status: 'running',
        $or: [{ leaseUntil: null }, { leaseUntil: { $lt: now } }],
      },
      { $set: { leaseUntil: new Date(now.getTime() + LEASE_MS), heartbeatAt: now } },
      { new: true },
    ).lean<CardAutoFixRunDoc>();
    // Stopped, finished, or another job is on it.
    if (run === null) return;

    // The app has a reader (it let the run start) and this worker does not: `NATIONAL_ID_OCR_URL`
    // is missing on the worker. Asking again cannot change that, so the run stops at once, before
    // any card, and says why — rather than «the reader stopped answering», which sends people to
    // a reader that is fine.
    if (!canCutNationalIdCards()) {
      await CardAutoFixRunModel.updateOne(
        { _id: run._id, status: 'running' },
        {
          $set: {
            status: 'stopped',
            stopReason: 'readerNotSetUp',
            finishedAt: new Date(),
            leaseUntil: null,
          },
        },
      );
      logger.error(
        { runId },
        'national-id card run: this worker has no card reader — set NATIONAL_ID_OCR_URL on the worker; the run is stopped',
      );
      return;
    }

    const categoryId = await resolveNationalIdCardCategoryId();
    const page = await fileService.liveFileIdsInCategory({
      ...walked(categoryId),
      afterGroupId: run.cursor === null ? null : String(run.cursor),
      limit: PER_JOB,
    });
    const writer = runnerContext(run.startedBy);
    for (const { fileId, groupId } of page) {
      // A stop is heard between cards.
      const still = await CardAutoFixRunModel.exists({ _id: run._id, status: 'running' });
      if (still === null) return;
      const result = await this.fixOne(fileId, writer);
      if (result === 'readerDown') {
        await CardAutoFixRunModel.updateOne(
          { _id: run._id, status: 'running' },
          {
            $set: {
              status: 'stopped',
              stopReason: 'readerDown',
              finishedAt: new Date(),
              leaseUntil: null,
            },
          },
        );
        logger.warn(
          { runId },
          'national-id card run: the reader stopped answering — the run is stopped',
        );
        return;
      }
      const counted = COUNT_OF[result.outcome];
      await CardAutoFixRunModel.updateOne(
        { _id: run._id },
        {
          $set: {
            cursor: new Types.ObjectId(groupId),
            heartbeatAt: new Date(),
            leaseUntil: new Date(Date.now() + LEASE_MS),
          },
          $inc: {
            'counts.checked': 1,
            [`counts.${counted}`]: 1,
            ...(result.notWhole ? { 'counts.notWhole': 1 } : {}),
          },
        },
      );
    }
    if (page.length < PER_JOB) {
      await CardAutoFixRunModel.updateOne(
        { _id: run._id, status: 'running' },
        { $set: { status: 'done', finishedAt: new Date(), leaseUntil: null } },
      );
      logger.info({ runId }, 'national-id card run: every card has been looked at');
      return;
    }
    await CardAutoFixRunModel.updateOne({ _id: run._id }, { $set: { leaseUntil: null } });
    await this.queueNext(runId);
  }

  /** One card, asking the reader again on a hiccup. A failure to read or save counts as failed. */
  private async fixOne(
    fileId: string,
    writer: AuthContext,
  ): Promise<CardAutoFixResult | 'readerDown'> {
    for (let attempt = 0; ; attempt += 1) {
      let result: CardAutoFixResult;
      try {
        result = await autoFixCardFile({ fileId, actor: writer, skipIfDoneBefore: true });
      } catch (error) {
        logger.warn(
          { err: error, fileId },
          'national-id card run: a card could not be read or saved',
        );
        return { outcome: 'notImage', shows: null, notWhole: false, fileVersion: null };
      }
      if (result.outcome !== 'unavailable') return result;
      const pause = READER_RETRY_PAUSES_MS[attempt];
      if (pause === undefined) return 'readerDown';
      await sleep(pause);
    }
  }

  private isStale(run: CardAutoFixRunDoc): boolean {
    return Date.now() - new Date(run.heartbeatAt).getTime() > STALE_MS;
  }

  /** A running run whose worker is gone: free it and queue its next job. */
  private async pickUp(run: CardAutoFixRunDoc): Promise<void> {
    const freed = await CardAutoFixRunModel.updateOne(
      { _id: run._id, status: 'running', heartbeatAt: run.heartbeatAt },
      { $set: { leaseUntil: null, heartbeatAt: new Date() } },
    );
    if (freed.modifiedCount === 1) {
      logger.info(
        { runId: String(run._id) },
        'national-id card run: picked up again after its worker went away',
      );
      await this.queueNext(String(run._id));
    }
  }

  private async queueNext(runId: string): Promise<void> {
    try {
      await enqueue('scheduled', CARD_AUTO_FIX_RUN_JOB, { runId });
    } catch (error) {
      // The run stays «running» with an old heartbeat, and is picked up the next time it is looked at.
      logger.warn({ err: error, runId }, 'national-id card run: could not queue the next cards');
    }
  }

  private async audit(
    ctx: AuthContext,
    runId: string,
    what: 'started' | 'resumed' | 'stopped',
  ): Promise<void> {
    await auditService.record({
      entityRef: { moduleId: 'hr', entityType: 'cardAutoFixRun', entityId: runId },
      action: 'update',
      changes: [{ field: 'status', old: null, new: what }],
    });
    logger.info({ runId, by: ctx.userId, what }, 'national-id card run');
  }

  private async toDto(run: CardAutoFixRunDoc): Promise<CardAutoFixRunDto> {
    const fresh = (await CardAutoFixRunModel.findById(run._id).lean<CardAutoFixRunDoc>()) ?? run;
    const starter =
      fresh.startedBy === null
        ? null
        : await userService.findByIdSystem(String(fresh.startedBy)).catch(() => null);
    // A run saved before a count existed reads it as nothing.
    const c: Partial<CardAutoFixCounts> = fresh.counts ?? {};
    const counts: CardAutoFixCounts = {
      checked: c.checked ?? 0,
      fixed: c.fixed ?? 0,
      alreadyFine: c.alreadyFine ?? 0,
      alreadyDone: c.alreadyDone ?? 0,
      notFound: c.notFound ?? 0,
      failed: c.failed ?? 0,
      notWhole: c.notWhole ?? 0,
    };
    return {
      id: String(fresh._id),
      status: fresh.status,
      stopReason: fresh.stopReason,
      startedAt: new Date(fresh.startedAt).toISOString(),
      startedByName:
        starter === null
          ? null
          : `${starter.profile.firstName.ar} ${starter.profile.lastName.ar}`.trim() ||
            starter.email,
      finishedAt: fresh.finishedAt === null ? null : new Date(fresh.finishedAt).toISOString(),
      total: fresh.total,
      ...counts,
    };
  }
}

export const cardAutoFixRunService = new CardAutoFixRunService();

export const cardAutoFixRunJobHandlers = [
  {
    queue: 'scheduled' as const,
    jobName: CARD_AUTO_FIX_RUN_JOB,
    handler: async (data: unknown): Promise<void> => {
      const runId = (data as { runId?: unknown }).runId;
      if (typeof runId !== 'string') {
        logger.error({ data }, 'national-id card run: job without a run id');
        return;
      }
      await cardAutoFixRunService.runChunk(runId);
    },
  },
];
