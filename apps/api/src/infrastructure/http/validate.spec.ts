// The refusal a client receives from `validate()` — `details[].field / code / message` — is part of
// the API contract: the web screens and API callers branch on the codes and show the messages. They
// are zod 3's (ADR-007), and the move to zod 4 (2026-12, GHSA-mrhx-c7xc-m3w5) kept them: every case
// below is what zod 3 answered, written out, and holds on zod 4 through zod-compat in the contracts.
// The schemas built here use zod's API directly; the ones imported are the real contracts, for the
// rules zod 4 changed inside a check (string length units, integer size, uuid, datetime, url).
import { type Request, type Response } from 'express';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  AtmLegacyImportBodySchema,
  CreateFleetNoticeSchema,
  CreateItMobileLineSchema,
  CreateUserSchema,
  DeletePushSubscriptionSchema,
  ExitActionSchema,
  FleetFuelCardNameSchema,
  GeoPointSchema,
  ItVehicleCheckPhotoFieldsSchema,
  ListFleetFuelCardsQuerySchema,
  ListGoldBarsQuerySchema,
  MoneyCurrencySchema,
  MoneySchema,
  OpenSecurityVisitorVisitSchema,
  PaginationQuerySchema,
  PlanFleetRosterRowSchema,
  PreviewNotificationTemplateSchema,
  UpdateAttendanceAreaSchema,
  UpdateItMobileLineSchema,
  type ApiErrorDetail,
} from '@ecms/contracts';
import { AppError } from '../../shared/errors';
import { validate, type ValidatedRequest } from './validate';

type Schemas = Parameters<typeof validate>[0];

/** Runs the middleware; answers the refusal's details, or the parsed request when it passed. */
const run = (
  schemas: Schemas,
  req: { body?: unknown; query?: unknown; params?: unknown },
): { details: ApiErrorDetail[] } | { validated: ValidatedRequest['validated'] } => {
  const request = { body: req.body, query: req.query ?? {}, params: req.params ?? {} } as Request;
  let outcome: unknown = 'not called';
  validate(schemas)(request, {} as Response, (error?: unknown) => {
    outcome = error;
  });
  if (outcome instanceof AppError) return { details: outcome.details ?? [] };
  if (outcome !== undefined) throw new Error(`next() got ${String(outcome)}`);
  return { validated: (request as ValidatedRequest).validated };
};

const detailsOf = (schema: z.ZodTypeAny, body: unknown): ApiErrorDetail[] => {
  const result = run({ body: schema }, { body });
  if (!('details' in result)) throw new Error('expected a refusal');
  return result.details;
};

const bodyOf = (schema: z.ZodTypeAny, body: unknown): unknown => {
  const result = run({ body: schema }, { body });
  if (!('validated' in result)) throw new Error(`refused: ${JSON.stringify(result.details)}`);
  return result.validated.body;
};

describe('validate() — the codes and messages a refusal carries', () => {
  it('a missing, a wrong-typed and a null value', () => {
    const schema = z.object({ name: z.string(), count: z.number(), tags: z.array(z.string()) });
    expect(detailsOf(schema, { count: 'x', tags: null })).toEqual([
      { field: 'body.name', code: 'INVALID_TYPE', message: 'Required' },
      { field: 'body.count', code: 'INVALID_TYPE', message: 'Expected number, received string' },
      { field: 'body.tags', code: 'INVALID_TYPE', message: 'Expected array, received null' },
    ]);
    expect(detailsOf(z.object({ n: z.number() }), { n: Number.NaN })).toEqual([
      { field: 'body.n', code: 'INVALID_TYPE', message: 'Expected number, received nan' },
    ]);
    expect(detailsOf(z.object({ o: z.object({}) }), { o: [] })).toEqual([
      { field: 'body.o', code: 'INVALID_TYPE', message: 'Expected object, received array' },
    ]);
    expect(detailsOf(z.object({ r: z.record(z.string(), z.number()) }), { r: 'x' })).toEqual([
      { field: 'body.r', code: 'INVALID_TYPE', message: 'Expected object, received string' },
    ]);
  });

  it('string, array and number bounds', () => {
    const schema = z.object({
      short: z.string().min(3),
      long: z.string().max(2),
      exact: z.string().length(4),
      list: z.array(z.string()).min(1),
      many: z.array(z.string()).max(1),
      atLeast: z.number().min(1),
      atMost: z.number().max(10),
      positive: z.number().positive(),
      below: z.number().lt(5),
      step: z.number().multipleOf(5),
    });
    expect(
      detailsOf(schema, {
        short: 'ab',
        long: 'abc',
        exact: 'abc',
        list: [],
        many: ['a', 'b'],
        atLeast: 0,
        atMost: 11,
        positive: 0,
        below: 5,
        step: 7,
      }),
    ).toEqual([
      {
        field: 'body.short',
        code: 'TOO_SMALL',
        message: 'String must contain at least 3 character(s)',
      },
      {
        field: 'body.long',
        code: 'TOO_BIG',
        message: 'String must contain at most 2 character(s)',
      },
      {
        field: 'body.exact',
        code: 'TOO_SMALL',
        message: 'String must contain exactly 4 character(s)',
      },
      {
        field: 'body.list',
        code: 'TOO_SMALL',
        message: 'Array must contain at least 1 element(s)',
      },
      { field: 'body.many', code: 'TOO_BIG', message: 'Array must contain at most 1 element(s)' },
      {
        field: 'body.atLeast',
        code: 'TOO_SMALL',
        message: 'Number must be greater than or equal to 1',
      },
      { field: 'body.atMost', code: 'TOO_BIG', message: 'Number must be less than or equal to 10' },
      { field: 'body.positive', code: 'TOO_SMALL', message: 'Number must be greater than 0' },
      { field: 'body.below', code: 'TOO_BIG', message: 'Number must be less than 5' },
      { field: 'body.step', code: 'NOT_MULTIPLE_OF', message: 'Number must be a multiple of 5' },
    ]);
  });

  it('a date: unreadable, and before its bound', () => {
    const floor = new Date('2026-01-01T00:00:00.000Z');
    const schema = z.object({ at: z.coerce.date(), from: z.date().min(floor) });
    expect(
      detailsOf(schema, { at: 'not a date', from: new Date('2025-01-01T00:00:00.000Z') }),
    ).toEqual([
      { field: 'body.at', code: 'INVALID_DATE', message: 'Invalid date' },
      {
        field: 'body.from',
        code: 'TOO_SMALL',
        message: `Date must be greater than or equal to ${String(floor)}`,
      },
    ]);
  });

  it('an enum, a literal and a non-finite number', () => {
    const schema = z.object({
      kind: z.enum(['a', 'b']),
      other: z.enum(['a', 'b']),
      absent: z.enum(['a', 'b']),
      fixed: z.literal('x'),
      finite: z.number().finite(),
    });
    expect(
      detailsOf(schema, { kind: 'c', other: 1, fixed: 'y', finite: Number.POSITIVE_INFINITY }),
    ).toEqual([
      {
        field: 'body.kind',
        code: 'INVALID_ENUM_VALUE',
        message: "Invalid enum value. Expected 'a' | 'b', received 'c'",
      },
      { field: 'body.other', code: 'INVALID_TYPE', message: "Expected 'a' | 'b', received number" },
      { field: 'body.absent', code: 'INVALID_TYPE', message: 'Required' },
      {
        field: 'body.fixed',
        code: 'INVALID_LITERAL',
        message: 'Invalid literal value, expected "x"',
      },
      { field: 'body.finite', code: 'NOT_FINITE', message: 'Number must be finite' },
    ]);
  });

  it('string formats, with and without a message of their own', () => {
    const schema = z.object({
      code: z.string().regex(/^[A-Z]+$/),
      named: z.string().regex(/^[A-Z]+$/, 'capitals only'),
      email: z.string().email(),
      prefix: z.string().startsWith('ECMS-'),
    });
    expect(detailsOf(schema, { code: 'a', named: 'a', email: 'nobody', prefix: 'X' })).toEqual([
      { field: 'body.code', code: 'INVALID_STRING', message: 'Invalid' },
      { field: 'body.named', code: 'INVALID_STRING', message: 'capitals only' },
      { field: 'body.email', code: 'INVALID_STRING', message: 'Invalid email' },
      {
        field: 'body.prefix',
        code: 'INVALID_STRING',
        message: 'Invalid input: must start with "ECMS-"',
      },
    ]);
  });

  it('an unknown key on a strict object, and refinements', () => {
    const strict = z.object({ a: z.string() }).strict();
    expect(detailsOf(strict, { a: 'x', b: 1, c: 2 })).toEqual([
      {
        field: 'body',
        code: 'UNRECOGNIZED_KEYS',
        message: "Unrecognized key(s) in object: 'b', 'c'",
      },
    ]);
    const refined = z
      .object({ from: z.number(), to: z.number() })
      .refine((v) => v.to >= v.from)
      .superRefine((v, ctx) => {
        if (v.to > 10) {
          ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['to'], message: 'at most ten' });
        }
      });
    expect(detailsOf(refined, { from: 20, to: 11 })).toEqual([
      { field: 'body', code: 'CUSTOM', message: 'Invalid input' },
      { field: 'body.to', code: 'CUSTOM', message: 'at most ten' },
    ]);
  });

  it('unions: no discriminator match, the first option that failed only on checks, none', () => {
    const tagged = z.object({
      shape: z.discriminatedUnion('kind', [
        z.object({ kind: z.literal('a'), size: z.number() }),
        z.object({ kind: z.literal('b') }),
      ]),
    });
    expect(detailsOf(tagged, { shape: { kind: 'c' } })).toEqual([
      {
        field: 'body.shape.kind',
        code: 'INVALID_UNION_DISCRIMINATOR',
        message: "Invalid discriminator value. Expected 'a' | 'b'",
      },
    ]);
    expect(detailsOf(tagged, { shape: { kind: 'a' } })).toEqual([
      { field: 'body.shape.size', code: 'INVALID_TYPE', message: 'Required' },
    ]);
    const either = z.object({
      value: z.union([z.string().min(5), z.string().regex(/^\d+$/), z.number()]),
    });
    expect(detailsOf(either, { value: 'ab' })).toEqual([
      {
        field: 'body.value',
        code: 'TOO_SMALL',
        message: 'String must contain at least 5 character(s)',
      },
    ]);
    expect(detailsOf(either, { value: true })).toEqual([
      { field: 'body.value', code: 'INVALID_UNION', message: 'Invalid input' },
    ]);
  });

  it('a record key refused by its own schema is reported at that key', () => {
    const schema = z.object({ byCode: z.record(z.string().regex(/^[A-Z]{3}$/), z.number()) });
    expect(detailsOf(schema, { byCode: { EGP: 1, usd: 2 } })).toEqual([
      { field: 'body.byCode.usd', code: 'INVALID_STRING', message: 'Invalid' },
    ]);
  });

  it('a value of the wrong type is told only that, not also its length', () => {
    const schema = z.object({ name: z.string().min(3), list: z.array(z.string()).min(1) });
    expect(detailsOf(schema, { name: [], list: '' })).toEqual([
      { field: 'body.name', code: 'INVALID_TYPE', message: 'Expected string, received array' },
      { field: 'body.list', code: 'INVALID_TYPE', message: 'Expected array, received string' },
    ]);
  });

  it("a list's size is reported before its items", () => {
    const schema = z.object({ list: z.array(z.string()).min(3) });
    expect(detailsOf(schema, { list: [1, 'a'] })).toEqual([
      {
        field: 'body.list',
        code: 'TOO_SMALL',
        message: 'Array must contain at least 3 element(s)',
      },
      { field: 'body.list.0', code: 'INVALID_TYPE', message: 'Expected string, received number' },
    ]);
  });

  it('body, query and params each name their source, in that order', () => {
    const result = run(
      {
        body: z.object({ a: z.string() }),
        query: z.object({ q: z.string() }),
        params: z.object({ id: z.string().min(2) }),
      },
      { body: {}, query: {}, params: { id: 'x' } },
    );
    expect(result).toEqual({
      details: [
        { field: 'body.a', code: 'INVALID_TYPE', message: 'Required' },
        { field: 'query.q', code: 'INVALID_TYPE', message: 'Required' },
        {
          field: 'params.id',
          code: 'TOO_SMALL',
          message: 'String must contain at least 2 character(s)',
        },
      ],
    });
  });
});

describe('validate() — the contracts accept and refuse what they did', () => {
  it('an integer is any integer, and a fraction is told every rule it breaks', () => {
    expect(run({ query: PaginationQuerySchema }, { query: { page: '0.5' } })).toEqual({
      details: [
        { field: 'query.page', code: 'INVALID_TYPE', message: 'Expected integer, received float' },
        {
          field: 'query.page',
          code: 'TOO_SMALL',
          message: 'Number must be greater than or equal to 1',
        },
      ],
    });
    // Past 2^53 an integer is still an integer, as it was. (Built, not written out: a 16-digit
    // literal reads as a card number to the secret scan.)
    const pastSafe = (2n ** 53n + 1n).toString();
    const big = run({ query: PaginationQuerySchema }, { query: { page: pastSafe } });
    expect(big).toEqual({
      validated: {
        body: undefined,
        params: undefined,
        query: { page: 2 ** 53, pageSize: 25, sortDir: 'desc' },
      },
    });
  });

  it('a length is counted in UTF-16 units: an emoji is two', () => {
    const name = z.object({ name: FleetFuelCardNameSchema });
    expect(detailsOf(name, { name: '😀'.repeat(61) })).toEqual([
      {
        field: 'body.name',
        code: 'TOO_BIG',
        message: 'String must contain at most 120 character(s)',
      },
    ]);
    const currency = z.object({ currency: MoneyCurrencySchema });
    expect(bodyOf(currency, { currency: '😀A' })).toEqual({ currency: '😀A' });
    expect(detailsOf(currency, { currency: '😀😀' })).toEqual([
      {
        field: 'body.currency',
        code: 'TOO_BIG',
        message: 'String must contain exactly 3 character(s)',
      },
    ]);
  });

  it('a uuid is any 8-4-4-4-12 hex id', () => {
    const id = '11111111-1111-1111-1111-111111111111';
    expect(bodyOf(ItVehicleCheckPhotoFieldsSchema, { clientPhotoId: id })).toEqual({
      clientPhotoId: id,
    });
    expect(detailsOf(ItVehicleCheckPhotoFieldsSchema, { clientPhotoId: 'x' })).toEqual([
      { field: 'body.clientPhotoId', code: 'INVALID_STRING', message: 'Invalid uuid' },
    ]);
  });

  it('a datetime may leave out its seconds, and an offset its colon', () => {
    const entered = z.object({ at: OpenSecurityVisitorVisitSchema.shape.enteredAt });
    expect(bodyOf(entered, { at: '2026-01-15T10:20Z' })).toEqual({ at: '2026-01-15T10:20Z' });
    expect(detailsOf(entered, { at: '2026-01-15 10:20' })).toEqual([
      { field: 'body.at', code: 'INVALID_STRING', message: 'Invalid datetime' },
    ]);
    const cutover = z.object({ at: AtmLegacyImportBodySchema.shape.cutoverAt });
    expect(bodyOf(cutover, { at: '2026-01-15T10:20+0200' })).toEqual({
      at: '2026-01-15T10:20+0200',
    });
  });

  it('a value refused before its transform stops the checks of the object around it', () => {
    const person = '507f1f77bcf86cd799439011';
    expect(
      detailsOf(PlanFleetRosterRowSchema, {
        vehicleId: 'not an id',
        driver1EmployeeId: person,
        driver2EmployeeId: person,
      }),
    ).toEqual([
      {
        field: 'body.vehicleId',
        code: 'INVALID_STRING',
        message: 'must be a 24-hex-char ObjectId',
      },
    ]);
  });

  it("a union's first option that failed only on checks answers, and the object goes on", () => {
    expect(
      detailsOf(ExitActionSchema, {
        type: 'termination',
        eligibleForRehire: true,
        directReports: { reassignToEmployeeId: 'not an id', leaveUnassigned: true },
        effectiveDate: '2026-01-01',
        version: 1,
      }),
    ).toEqual([
      {
        field: 'body.directReports.reassignToEmployeeId',
        code: 'INVALID_STRING',
        message: 'must be a 24-hex-char ObjectId',
      },
      {
        field: 'body.directReports',
        code: 'UNRECOGNIZED_KEYS',
        message: "Unrecognized key(s) in object: 'leaveUnassigned'",
      },
      {
        field: 'body.reason',
        code: 'CUSTOM',
        message: 'a reason is required when terminating an employee',
      },
    ]);
  });

  it("a list's size is reported before its items, its items' transforms notwithstanding", () => {
    const area = z.object({ points: UpdateAttendanceAreaSchema.shape.points });
    expect(detailsOf(area, { points: [1, 'x'] })).toEqual([
      {
        field: 'body.points',
        code: 'TOO_SMALL',
        message: 'Array must contain at least 3 element(s)',
      },
      { field: 'body.points.0', code: 'INVALID_TYPE', message: 'Expected object, received number' },
      { field: 'body.points.1', code: 'INVALID_TYPE', message: 'Expected object, received string' },
    ]);
  });

  it('a url is kept exactly as sent', () => {
    const endpoint = ' https://push.example.com/a\t';
    expect(bodyOf(DeletePushSubscriptionSchema, { endpoint })).toEqual({ endpoint });
    expect(detailsOf(DeletePushSubscriptionSchema, { endpoint: 'not a url' })).toEqual([
      { field: 'body.endpoint', code: 'INVALID_STRING', message: 'Invalid url' },
    ]);
  });

  it("a transform's own refusal lets the object around it go on checking", () => {
    // POST /users: the phone is refused by its transform, and the account still has no login.
    const name = { ar: 'أ', en: 'A' };
    expect(detailsOf(CreateUserSchema, { firstName: name, lastName: name, phone: '123' })).toEqual([
      { field: 'body.phone', code: 'CUSTOM', message: 'invalid Egyptian mobile number' },
      {
        field: 'body.username',
        code: 'CUSTOM',
        message: 'an account needs at least one login identifier — an email or a username',
      },
    ]);
    // POST and PATCH /it/mobile-lines: the number, and the eSIM that names a card serial.
    const line = { phoneNumber: '123', simKind: 'esim', simSerial: '8920000000000000001' };
    const both = [
      { field: 'body.phoneNumber', code: 'CUSTOM', message: 'invalid Egyptian mobile number' },
      { field: 'body.simSerial', code: 'CUSTOM', message: 'an eSIM has no card serial' },
    ];
    expect(
      detailsOf(CreateItMobileLineSchema, {
        ...line,
        network: 'vodafone',
        branchId: '0123456789abcdef01234567',
      }),
    ).toEqual(both);
    expect(detailsOf(UpdateItMobileLineSchema, { ...line, version: 0 })).toEqual(both);
  });

  it('±Infinity is a number, refused only by a bound it breaks or by .finite()', () => {
    // A JSON `1e400` reads as Infinity; a query's `Infinity` and `1e400` coerce to it.
    expect(bodyOf(MoneySchema, JSON.parse('{"amount":1e400,"currency":"EGP"}'))).toEqual({
      amount: Number.POSITIVE_INFINITY,
      currency: 'EGP',
    });
    const gold = run({ query: ListGoldBarsQuerySchema }, { query: { minWeight: 'Infinity' } });
    expect(gold).toMatchObject({ validated: { query: { minWeight: Number.POSITIVE_INFINITY } } });
    const cards = run(
      { query: ListFleetFuelCardsQuerySchema },
      { query: { balanceBelow: '1e400' } },
    );
    expect(cards).toMatchObject({
      validated: { query: { balanceBelow: Number.POSITIVE_INFINITY } },
    });
    expect(detailsOf(MoneySchema, { amount: Number.NEGATIVE_INFINITY })).toEqual([
      {
        field: 'body.amount',
        code: 'TOO_SMALL',
        message: 'Number must be greater than or equal to 0',
      },
    ]);
    expect(run({ query: PaginationQuerySchema }, { query: { pageSize: '-Infinity' } })).toEqual({
      details: [
        {
          field: 'query.pageSize',
          code: 'INVALID_TYPE',
          message: 'Expected integer, received float',
        },
        {
          field: 'query.pageSize',
          code: 'TOO_SMALL',
          message: 'Number must be greater than or equal to 1',
        },
      ],
    });
    // `.finite()` refuses it, and the bounds are still told.
    expect(detailsOf(GeoPointSchema, { lat: Number.POSITIVE_INFINITY, lng: 0 })).toEqual([
      { field: 'body.lat', code: 'NOT_FINITE', message: 'Number must be finite' },
      { field: 'body.lat', code: 'TOO_BIG', message: 'Number must be less than or equal to 90' },
    ]);
  });

  it("a record checks a refused key's value, goes on checking, and reads a __proto__ key", () => {
    const notice = { template: 'misrInsurance' };
    expect(
      detailsOf(CreateFleetNoticeSchema, { ...notice, values: { __not_a_key__: 12345 } }),
    ).toEqual([
      { field: 'body.values.__not_a_key__', code: 'INVALID_STRING', message: 'Invalid' },
      {
        field: 'body.values.__not_a_key__',
        code: 'INVALID_TYPE',
        message: 'Expected string, received number',
      },
    ]);
    // 201 boxes, one under a refused key: the record's own refinement still counts them.
    const values: Record<string, string> = { '1bad': 'v' };
    for (let index = 0; index < 200; index += 1) values[`box${String(index)}`] = 'v';
    expect(detailsOf(CreateFleetNoticeSchema, { ...notice, values })).toEqual([
      { field: 'body.values.1bad', code: 'INVALID_STRING', message: 'Invalid' },
      { field: 'body.values', code: 'CUSTOM', message: 'too many boxes' },
    ]);
    // A JSON body's own `__proto__` key is a key like any other (and is never stored).
    expect(
      detailsOf(PreviewNotificationTemplateSchema, JSON.parse('{"data":{"__proto__":1}}')),
    ).toEqual([
      {
        field: 'body.data.__proto__',
        code: 'INVALID_TYPE',
        message: 'Expected string, received number',
      },
    ]);
  });
});
