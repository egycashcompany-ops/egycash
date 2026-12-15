// Operations' reads bring their own retry rule (`retryUnless4xx`): «سجل الشحنات», the boards and
// the queues. It refuses a 4xx as before, and builds on the app's rule (`retryRead`), so a read
// the server stopped at its time limit (503 QUERY_TIMEOUT) is not run a second time either.
import { describe, expect, it } from 'vitest';
import { ErrorCodes } from '@ecms/contracts';
import { ApiError } from '../../../shared/lib/api-client';
import { retryUnless4xx } from './operations-queries';

describe('retryUnless4xx', () => {
  it('refuses a timed-out read and a 4xx, and tries any other failure once more', () => {
    const timedOut = new ApiError(ErrorCodes.QUERY_TIMEOUT, 'Too long', 503);
    const serverFault = new ApiError(ErrorCodes.INTERNAL, 'Unexpected error', 500);
    expect(retryUnless4xx(0, timedOut)).toBe(false);
    expect(retryUnless4xx(0, new ApiError(ErrorCodes.NOT_FOUND, 'Not found', 404))).toBe(false);
    expect(retryUnless4xx(0, serverFault)).toBe(true);
    expect(retryUnless4xx(0, new TypeError('Failed to fetch'))).toBe(true);
    expect(retryUnless4xx(1, serverFault)).toBe(false);
  });
});
