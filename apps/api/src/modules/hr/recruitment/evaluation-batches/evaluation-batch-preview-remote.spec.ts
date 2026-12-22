// «معاينة الكشف» on a server whose API has no PDF driver (production: chromium is on the worker only).
// The job runs inline in tests and the cache is in memory, so the whole round trip is exercised:
// queued → rendered by the handler → answered under a single-use key → collected by the request.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  driver: true,
  rendered: null as Buffer | null,
  fail: false,
  asked: [] as { part: string; userId: string }[],
}));

vi.mock('../../../../platform/pdf', () => ({ pdfDriverEnabled: () => h.driver }));
vi.mock('./evaluation-batch.repository', () => ({
  evaluationBatchRepository: {
    findByIdSystem: async (id: string) => (id === 'missing' ? null : { _id: id }),
  },
}));
vi.mock('./evaluation-batch-package', () => ({
  renderEvaluationBatchPreview: async (_doc: unknown, part: string, userId: string) => {
    h.asked.push({ part, userId });
    if (h.fail) throw new Error('chromium crashed');
    return h.rendered;
  },
}));

import { registerJobHandler } from '../../../../infrastructure/queue/jobs';
import { evaluationBatchPreviewJobHandlers, renderPreviewInWorker } from './evaluation-batch-preview-remote';

for (const job of evaluationBatchPreviewJobHandlers) {
  registerJobHandler(job.queue, job.jobName, job.handler);
}

beforeEach(() => {
  h.driver = true;
  h.rendered = Buffer.from('%PDF-preview');
  h.fail = false;
  h.asked = [];
});

describe('the preview rendered by the worker', () => {
  it('hands back exactly what the worker rendered, for the part and the person asked', async () => {
    const pdf = await renderPreviewInWorker('batch', 'cards', 'user-1');
    expect(pdf?.toString()).toBe('%PDF-preview');
    expect(h.asked).toEqual([{ part: 'cards', userId: 'user-1' }]);
  });

  it('says «nothing to print» when the part is empty, or the batch is gone', async () => {
    h.rendered = null;
    expect(await renderPreviewInWorker('batch', 'cards', 'user-1')).toBeNull();
    expect(await renderPreviewInWorker('missing', 'list', 'user-1')).toBeNull();
  });

  it('refuses plainly when the worker has no PDF driver either', async () => {
    h.driver = false;
    await expect(renderPreviewInWorker('batch', 'list', 'user-1')).rejects.toThrow(/not configured/);
  });

  it('reports a failed render as an error, not as an empty preview', async () => {
    h.fail = true;
    await expect(renderPreviewInWorker('batch', 'list', 'user-1')).rejects.toThrow(/could not be rendered/);
  });
});
