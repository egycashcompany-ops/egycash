// The central error handler — the only place errors become HTTP responses
// (Coding Standards §3). Unexpected errors leak no internals.
import { type NextFunction, type Request, type Response } from 'express';
import { ErrorCodes, type ApiFailure } from '@ecms/contracts';
import { AppError, RateLimitedError, ValidationError } from '../../shared/errors';
import { isProduction } from '../config/env';
import { isQueryTimeLimitError } from '../database/mongo';
import { logger } from '../logging/logger';
import { captureError } from '../observability/sentry';
import { getRequestId } from './request-context';

export const notFoundHandler = (_req: Request, res: Response): void => {
  const body: ApiFailure = {
    success: false,
    error: {
      code: ErrorCodes.NOT_FOUND,
      message: 'Route not found',
      requestId: getRequestId() ?? '',
    },
  };
  res.status(404).json(body);
};

const isTooLarge = (error: unknown): boolean =>
  typeof error === 'object' &&
  error !== null &&
  (error as { type?: unknown }).type === 'entity.too.large';

/**
 * Which fields a validation refused and by which rule — names only, never a value: without them a
 * client that sends what the schema refuses (a browser's own quirk) shows in the log as a bare 400.
 */
const refusedFields = (error: ValidationError): string[] =>
  (error.details ?? []).slice(0, 5).map((d) => `${d.field ?? ''}:${d.code}`.slice(0, 120));

export const errorHandler = (
  error: unknown,
  req: Request,
  res: Response,
  _next: NextFunction,
): void => {
  const requestId = getRequestId() ?? '';

  if (error instanceof AppError) {
    if (error.expected) {
      logger.info(
        {
          code: error.code,
          status: error.httpStatus,
          path: req.path,
          ...(error instanceof ValidationError ? { fields: refusedFields(error) } : {}),
        },
        error.message,
      );
    } else {
      logger.error({ err: error, path: req.path }, error.message);
      captureError(error, { requestId, path: req.path });
    }
    if (error instanceof RateLimitedError) {
      res.setHeader('Retry-After', String(error.retryAfterSeconds));
    }
    const body: ApiFailure = {
      success: false,
      error: {
        code: error.code,
        message: error.message,
        ...(error.details === undefined ? {} : { details: error.details }),
        requestId,
      },
    };
    res.status(error.httpStatus).json(body);
    return;
  }

  // body-parser's own refusal of a body past its limit: the client's fault, said as such.
  if (isTooLarge(error)) {
    logger.info({ path: req.path }, 'request body too large');
    const body: ApiFailure = {
      success: false,
      error: {
        code: ErrorCodes.PAYLOAD_TOO_LARGE,
        message: 'Request body is too large',
        requestId,
      },
    };
    res.status(413).json(body);
    return;
  }

  // A read the server stopped at the api's ceiling (`limitQueryTime`, MONGO_QUERY_TIME_LIMIT_MS):
  // said as such, 503, rather than as an unexplained 500. The connection's own warn line names the
  // command and the collection (mongo.ts).
  if (isQueryTimeLimitError(error)) {
    logger.warn({ path: req.path }, 'query time limit reached');
    captureError(error, { requestId, path: req.path });
    const body: ApiFailure = {
      success: false,
      error: {
        code: ErrorCodes.QUERY_TIMEOUT,
        message: 'The request took too long; narrow it and try again',
        requestId,
      },
    };
    res.status(503).json(body);
    return;
  }

  logger.error({ err: error, path: req.path }, 'unhandled error');
  captureError(error, { requestId, path: req.path });
  const body: ApiFailure = {
    success: false,
    error: {
      code: ErrorCodes.INTERNAL,
      message: 'Unexpected error',
      // Production leaks nothing. Everywhere else the cause travels with the response, because an
      // opaque 500 in a test run or a dev session costs far more than it protects.
      ...(isProduction || !(error instanceof Error)
        ? {}
        : { details: [{ code: error.name, message: error.message }] }),
      requestId,
    },
  };
  res.status(500).json(body);
};
