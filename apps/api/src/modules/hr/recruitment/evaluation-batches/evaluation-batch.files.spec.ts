// The category's limit is stored in the DATABASE, and seeding never touches a category that exists:
// raising the number in the code alone would leave production refusing the same batch for ever.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { StaleDocumentError } from '../../../../shared/errors';

const h = vi.hoisted(() => ({ maxSizeMb: 0, update: vi.fn() }));

vi.mock('../../../../platform/files', () => ({
  fileCategoryService: {
    ensure: async () => ({ _id: 'cat', maxSizeMb: h.maxSizeMb, __v: 3 }),
    update: h.update,
  },
}));

const { ensureEvaluationBatchCategory, PACKAGE_FILE_MAX_BYTES } = await import('./evaluation-batch.files');

beforeEach(() => {
  h.update.mockReset().mockResolvedValue({});
});

describe('the limit of the batch files category', () => {
  it('is lifted on a database seeded with the first one', async () => {
    h.maxSizeMb = 100;
    await ensureEvaluationBatchCategory();
    expect(h.update).toHaveBeenCalledExactlyOnceWith('cat', { maxSizeMb: 500, version: 3 }, null);
    expect(PACKAGE_FILE_MAX_BYTES).toBe(500 * 1024 * 1024);
  });

  it.each([500, 60, 250])('is left alone at %i MB: new, or somebody chose it', async (maxSizeMb) => {
    h.maxSizeMb = maxSizeMb;
    await ensureEvaluationBatchCategory();
    expect(h.update).not.toHaveBeenCalled();
  });

  it('does not stop the boot when the other process lifted it first, and does for anything else', async () => {
    h.maxSizeMb = 100;
    h.update.mockRejectedValueOnce(new StaleDocumentError());
    await expect(ensureEvaluationBatchCategory()).resolves.toBeUndefined();
    h.update.mockRejectedValueOnce(new Error('the database is down'));
    await expect(ensureEvaluationBatchCategory()).rejects.toThrow('the database is down');
  });
});
