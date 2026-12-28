// What a write does to the shelf behind the dialog: read again after any that changed it, or may have.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { type QueryClient } from '@tanstack/react-query';
import { ErrorCodes } from '@ecms/contracts';
import type * as apiClient from '../../../shared/lib/api-client';
import { ApiError, unansweredAs } from '../../../shared/lib/api-client';
import { complianceKeys } from './compliance-keys';
import { complianceWriteCallbacks } from './compliance-queries';

vi.mock('../../../shared/lib/api-client', async (importOriginal) => ({
  ...(await importOriginal<typeof apiClient>()),
  unansweredAs: vi.fn(() => null),
}));

const invalidateQueries = vi.fn(() => Promise.resolve());
const { onSuccess, onError } = complianceWriteCallbacks({
  invalidateQueries,
} as unknown as QueryClient);
const refusal = (code: string): ApiError => new ApiError(code, 'x', 409);

beforeEach(() => {
  invalidateQueries.mockClear();
  vi.mocked(unansweredAs).mockReset().mockReturnValue(null);
});

describe('the shelf after a write', () => {
  it('is read again when it went through, and when the version had moved', () => {
    onSuccess();
    onError(refusal(ErrorCodes.STALE_DOCUMENT));
    expect(invalidateQueries.mock.calls).toEqual([
      [{ queryKey: complianceKeys.folders }],
      [{ queryKey: complianceKeys.folders }],
    ]);
  });

  it('is read again when nobody answered, or the upload was cancelled: it may be there', () => {
    vi.mocked(unansweredAs).mockReturnValueOnce('outcomeUnknown');
    onError(new TypeError('Network request failed'));
    onError(new DOMException('The upload was cancelled.', 'AbortError'));
    expect(invalidateQueries).toHaveBeenCalledTimes(2);
  });

  it('is left alone by any other refusal, and by a write that never left', () => {
    onError(refusal(ErrorCodes.COMPLIANCE_FILE_CONTENT_MISMATCH));
    vi.mocked(unansweredAs).mockReturnValueOnce('notSent');
    onError(new TypeError('Network request failed'));
    expect(invalidateQueries).not.toHaveBeenCalled();
  });
});
