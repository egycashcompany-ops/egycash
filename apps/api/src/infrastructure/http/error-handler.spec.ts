// The central error handler, for a read the server stopped at the api's ceiling
// (`limitQueryTime`, MONGO_QUERY_TIME_LIMIT_MS): MongoDB's MaxTimeMSExpired (50) answers 503
// QUERY_TIMEOUT, said as such, where it fell through to an unexplained 500 before. Any other
// database error is still the 500 it was. On a real server: tests/integration/query-time-limit.spec.ts.
import { type NextFunction, type Request, type Response } from 'express';
import { describe, expect, it, vi } from 'vitest';
import { ErrorCodes, type ApiFailure } from '@ecms/contracts';
import { ValidationError } from '../../shared/errors';
import { logger } from '../logging/logger';
import { errorHandler } from './error-handler';

interface Answer {
  status: number | undefined;
  body: ApiFailure | undefined;
}

/** Hands `error` to the handler with a fake response, and returns what it answered. */
const answerTo = (error: unknown): Answer => {
  const answer: Answer = { status: undefined, body: undefined };
  const res = {
    status(code: number) {
      answer.status = code;
      return this;
    },
    json(body: ApiFailure) {
      answer.body = body;
      return this;
    },
    setHeader: vi.fn(),
  };
  errorHandler(
    error,
    { path: '/api/v1/spec/read' } as Request,
    res as unknown as Response,
    vi.fn() as NextFunction,
  );
  return answer;
};

describe('a read stopped at the time limit', () => {
  it('answers 503 QUERY_TIMEOUT for the driver error MongoDB sends', () => {
    const stopped = Object.assign(new Error('operation exceeded time limit'), {
      code: 50,
      codeName: 'MaxTimeMSExpired',
    });

    const { status, body } = answerTo(stopped);

    expect(status).toBe(503);
    expect(body?.success).toBe(false);
    expect(body?.error.code).toBe(ErrorCodes.QUERY_TIMEOUT);
    expect(body?.error.message).toBe('The request took too long; narrow it and try again');
    // Nothing of the server's own sentence travels with it.
    expect(body?.error.details).toBeUndefined();
  });

  it('knows it by its name alone', () => {
    const { status, body } = answerTo({ codeName: 'MaxTimeMSExpired' });
    expect(status).toBe(503);
    expect(body?.error.code).toBe(ErrorCodes.QUERY_TIMEOUT);
  });

  it('leaves any other database error the 500 it was', () => {
    const duplicate = Object.assign(new Error('E11000 duplicate key error'), {
      code: 11000,
      codeName: 'DuplicateKey',
    });

    const { status, body } = answerTo(duplicate);

    expect(status).toBe(500);
    expect(body?.error.code).toBe(ErrorCodes.INTERNAL);
  });
});

describe('a refused validation', () => {
  it('logs which fields were refused and by which rule, never the sentence or a value', () => {
    const info = vi.spyOn(logger, 'info').mockImplementation(() => undefined);
    const { status } = answerTo(
      new ValidationError([
        { field: 'body.phone', code: 'INVALID_STRING', message: 'received «01000000001»' },
      ]),
    );
    expect(status).toBe(400);
    expect(info.mock.calls.at(-1)?.[0]).toEqual({
      code: ErrorCodes.VALIDATION_FAILED,
      status: 400,
      path: '/api/v1/spec/read',
      fields: ['body.phone:INVALID_STRING'],
    });
    info.mockRestore();
  });
});
