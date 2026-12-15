// Zod validation at the route edge (ADR-007): controllers and services receive
// already-parsed, typed input and never re-validate.
import { type NextFunction, type Request, type RequestHandler, type Response } from 'express';
import { type ZodError, type ZodType } from 'zod';
import { zod3Issues, type ApiErrorDetail } from '@ecms/contracts';
import { ValidationError } from '../../shared/errors';

export interface ValidatedRequest<
  TBody = unknown,
  TQuery = unknown,
  TParams = unknown,
> extends Request {
  validated: { body: TBody; query: TQuery; params: TParams };
}

// The details are zod 3's issues, codes and messages, read through `zod3Issues` (zod-compat in
// the contracts): clients and the web screens branch on them, and they did not change with zod 4.
const toDetails = (error: ZodError, source: 'body' | 'query' | 'params'): ApiErrorDetail[] =>
  zod3Issues(error.issues).map((issue) => ({
    field: `${source}${issue.path.length > 0 ? '.' + issue.path.join('.') : ''}`,
    code: issue.code.toUpperCase(),
    message: issue.message,
  }));

// `ZodType` is `ZodType<unknown, unknown>`: any schema fits, defaults/transforms too. Handlers read
// the parsed types with `validated<…>()`; inferring them here at every route outgrew lint's heap.
export const validate = (schemas: {
  body?: ZodType;
  query?: ZodType;
  params?: ZodType;
}): RequestHandler => {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const details: ApiErrorDetail[] = [];
    const validated: { body: unknown; query: unknown; params: unknown } = {
      body: undefined,
      query: undefined,
      params: undefined,
    };

    if (schemas.body !== undefined) {
      const result = schemas.body.safeParse(req.body);
      if (result.success) validated.body = result.data;
      else details.push(...toDetails(result.error, 'body'));
    }
    if (schemas.query !== undefined) {
      const result = schemas.query.safeParse(req.query);
      if (result.success) validated.query = result.data;
      else details.push(...toDetails(result.error, 'query'));
    }
    if (schemas.params !== undefined) {
      const result = schemas.params.safeParse(req.params);
      if (result.success) validated.params = result.data;
      else details.push(...toDetails(result.error, 'params'));
    }

    if (details.length > 0) {
      next(new ValidationError(details));
      return;
    }
    (req as ValidatedRequest).validated = validated as ValidatedRequest['validated'];
    next();
  };
};

/** Typed accessor for handlers behind `validate(...)`. */
export const validated = <TBody = unknown, TQuery = unknown, TParams = unknown>(
  req: Request,
): { body: TBody; query: TQuery; params: TParams } =>
  (req as ValidatedRequest<TBody, TQuery, TParams>).validated;
