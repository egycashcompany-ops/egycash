// «معاينة الكشف» rendered by the WORKER when this process has no PDF driver.
//
// Production installs chromium on the worker only (docs/09-guides/railway-deployment.md §3): every
// official PDF is built there. The preview is asked for by the page, so it reaches the API first —
// and the API answered «PDF rendering is not configured» (owner, 2026-12-17: «i could not access the
// preview pdfs»). Rather than install a second browser on the API, the API hands the render to the
// worker and waits for it: one job on the `files` queue, one answer under a single-use cache key.
//
// NOTHING IS STORED. The answer lives in Redis for at most REPLY_TTL_S, is taken (read and deleted
// in one step) by the request that asked, and is never filed. Who may see the preview was decided
// by the API before the job was queued; the worker only renders.
import { randomUUID } from 'node:crypto';
import { enqueue } from '../../../../infrastructure/queue/jobs';
import { getCache } from '../../../../infrastructure/redis/cache';
import { logger } from '../../../../infrastructure/logging/logger';
import { pdfDriverEnabled } from '../../../../platform/pdf';
import { AppError, BusinessRuleError } from '../../../../shared/errors';
import { evaluationBatchRepository } from './evaluation-batch.repository';
import { renderEvaluationBatchPreview, type BatchPreviewPart } from './evaluation-batch-package';

export const BATCH_PREVIEW_JOB = 'hr.evaluationBatch.preview';

/** How long an answer waits to be collected, and how long the asking request waits for it. */
const REPLY_TTL_S = 300;
const WAIT_MS = 120_000;
const POLL_MS = 400;

const replyKey = (ticket: string): string => `hr:evaluation-batch-preview:${ticket}`;

type Reply =
  | { status: 'ok'; pdf: string }
  | { status: 'empty' }
  | { status: 'noDriver' }
  | { status: 'failed' };

const NO_DRIVER = 'PDF rendering is not configured on this server (CHROMIUM_PATH)';

const delay = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** Ask the worker for one part of the preview and wait for it. Null: the part has nothing to print. */
export const renderPreviewInWorker = async (
  batchId: string,
  part: BatchPreviewPart,
  userId: string,
): Promise<Buffer | null> => {
  const ticket = randomUUID();
  // One try: a preview nobody is waiting for any more is not worth retrying.
  await enqueue(
    'files',
    BATCH_PREVIEW_JOB,
    { batchId, part, userId, ticket },
    { attempts: 1, removeOnComplete: true, removeOnFail: { count: 100 } },
  );
  const cache = getCache();
  const deadline = Date.now() + WAIT_MS;
  for (;;) {
    const raw = await cache.take(replyKey(ticket));
    if (raw !== null) {
      const reply = JSON.parse(raw) as Reply;
      if (reply.status === 'ok') return Buffer.from(reply.pdf, 'base64');
      if (reply.status === 'empty') return null;
      if (reply.status === 'noDriver') throw new BusinessRuleError(NO_DRIVER);
      throw new AppError('INTERNAL', 500, 'the preview could not be rendered');
    }
    if (Date.now() >= deadline) {
      throw new AppError('INTERNAL', 503, 'the preview took too long; try again');
    }
    await delay(POLL_MS);
  }
};

/** The worker's side: render the part asked for and leave it for the request to collect. */
export const evaluationBatchPreviewJobHandlers = [
  {
    queue: 'files' as const,
    jobName: BATCH_PREVIEW_JOB,
    handler: async (data: unknown): Promise<void> => {
      const { batchId, part, userId, ticket } = data as {
        batchId?: unknown;
        part?: unknown;
        userId?: unknown;
        ticket?: unknown;
      };
      if (typeof ticket !== 'string' || typeof batchId !== 'string' || typeof userId !== 'string') {
        logger.error({ data }, 'evaluation batch preview: malformed job');
        return;
      }
      const answer = (reply: Reply): Promise<void> =>
        getCache().set(replyKey(ticket), JSON.stringify(reply), REPLY_TTL_S);
      if (!pdfDriverEnabled()) {
        await answer({ status: 'noDriver' });
        return;
      }
      try {
        const doc = await evaluationBatchRepository.findByIdSystem(batchId);
        const pdf =
          doc === null
            ? null
            : await renderEvaluationBatchPreview(doc, part === 'cards' ? 'cards' : 'list', userId);
        await answer(pdf === null ? { status: 'empty' } : { status: 'ok', pdf: pdf.toString('base64') });
      } catch (error) {
        logger.error({ err: error, batchId }, 'evaluation batch preview: rendering failed');
        await answer({ status: 'failed' });
      }
    },
  },
];
