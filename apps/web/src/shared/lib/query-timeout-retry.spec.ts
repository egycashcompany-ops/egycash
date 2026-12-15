// A read the server stopped at its time limit (`QUERY_TIMEOUT`, 503: the api's ceiling on one
// database read, MONGO_QUERY_TIME_LIMIT_MS) is not sent a second time: the same read would run as
// long again, and the screen asks the reader to narrow it instead. Every other failed read is
// still tried once more, as before. Driven through the REAL client.
import { QueryObserver } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ErrorCodes } from '@ecms/contracts';
import { ApiError } from './api-client';
import { queryClient, retryRead } from './query-client';

const timedOut = (): ApiError =>
  new ApiError(ErrorCodes.QUERY_TIMEOUT, 'The request took too long; narrow it and try again', 503);
const serverFault = (): ApiError => new ApiError(ErrorCodes.INTERNAL, 'Unexpected error', 500);

afterEach(() => {
  queryClient.clear();
});

/** How many times the client sends a read that always fails with `error`. */
const sendsOf = async (key: string, error: () => Error): Promise<number> => {
  const queryFn = vi.fn((): Promise<string> => Promise.reject(error()));
  const observer = new QueryObserver(queryClient, {
    queryKey: ['spec', 'query-timeout', key],
    queryFn,
    retryDelay: 0,
  });
  const unsubscribe = observer.subscribe(() => undefined);
  try {
    await vi.waitFor(() => expect(observer.getCurrentResult().status).toBe('error'));
  } finally {
    unsubscribe();
  }
  return queryFn.mock.calls.length;
};

describe('a read the server stopped at its time limit', () => {
  it('is what the client decides every read by', () => {
    expect(queryClient.getDefaultOptions().queries?.retry).toBe(retryRead);
  });

  it('is never tried again; any other failure is tried once more, and only once', () => {
    expect(retryRead(0, timedOut())).toBe(false);
    expect(retryRead(0, serverFault())).toBe(true);
    expect(retryRead(0, new TypeError('Failed to fetch'))).toBe(true);
    expect(retryRead(1, serverFault())).toBe(false);
  });

  it('is sent once, where a server fault is sent twice', async () => {
    expect(await sendsOf('timeout', timedOut)).toBe(1);
    expect(await sendsOf('internal', serverFault)).toBe(2);
  });
});
