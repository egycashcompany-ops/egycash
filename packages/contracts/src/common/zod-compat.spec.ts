// The contracts keep zod 3's rules through zod-compat (see its header). A schema written later with
// zod 4's own `.max()`, `.int()`, `.uuid()`, `.datetime()`, `.url()`, `z.number()`, `z.record()`, a
// bare `.transform()`, a transform that raises an issue without `zod3Transform`, a bare
// `z.union()`, a default inside `.optional()`, a default zod 3 would have parsed differently, or a
// key that takes `undefined` without `.optional()` would quietly bring zod 4's rule back for that
// one field — so every exported schema is walked here, and any such node is named with its path.
import { isDeepStrictEqual } from 'node:util';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import * as contracts from '../index.js';
import {
  firstCheckedOption,
  integer,
  isZod3Number,
  isZod3Record,
  isZod3Transform,
  validBeforeTransform,
  ZOD3_CHECKS,
  zod3Issues,
  zod3Number,
  zod3Record,
  zod3Transform,
} from './zod-compat.js';

interface Def {
  type: string;
  checks?: { _zod: { def: { check: string; format?: string; minimum?: number } } }[];
  innerType?: z.ZodTypeAny;
  in?: z.ZodTypeAny;
  out?: z.ZodTypeAny;
  shape?: Record<string, z.ZodTypeAny>;
  catchall?: z.ZodTypeAny;
  element?: z.ZodTypeAny;
  keyType?: z.ZodTypeAny;
  valueType?: z.ZodTypeAny;
  options?: readonly z.ZodTypeAny[];
  discriminator?: string;
  items?: readonly z.ZodTypeAny[];
  left?: z.ZodTypeAny;
  right?: z.ZodTypeAny;
  transform?: (...args: never[]) => unknown;
  defaultValue?: unknown;
}

const defOf = (schema: z.ZodTypeAny): Def => schema._zod.def as Def;
/** A lazy's schema, as zod 4 caches it (`def.getter()` would build a new one on every call). */
const lazyOf = (schema: z.ZodTypeAny): z.ZodTypeAny | undefined =>
  defOf(schema).type === 'lazy'
    ? (schema._zod as unknown as { innerType: z.ZodTypeAny }).innerType
    : undefined;
const checksOf = (def: Def) => (def.checks ?? []).map((check) => check._zod.def);

/** Every node under `root` (the walk below, without its rules). */
const nodesOf = (root: z.ZodTypeAny): Set<z.ZodTypeAny> => {
  const nodes = new Set<z.ZodTypeAny>();
  const walk = (schema: z.ZodTypeAny | undefined): void => {
    if (schema === undefined || nodes.has(schema)) return;
    nodes.add(schema);
    const def = defOf(schema);
    for (const child of [
      def.innerType,
      def.in,
      def.out,
      def.catchall,
      def.element,
      def.keyType,
      def.valueType,
      def.left,
      def.right,
      lazyOf(schema),
      ...Object.values(def.shape ?? {}),
      ...(def.options ?? []),
      ...(def.items ?? []),
    ])
      walk(child);
  };
  walk(root);
  return nodes;
};

/**
 * The expression engine imports nothing but zod (`expression/`), so its one number is zod 4's:
 * `.finite()` there refused ±Infinity in zod 3 as zod 4's number does, and its validator reports
 * a path and a message only, the same message either way.
 */
const expressionNodes = nodesOf(contracts.ExpressionNodeSchema);

/** Whether zod 4 accepts `undefined` for this key where zod 3 also let the key be left out. */
const takesUndefined = (schema: z.ZodTypeAny): boolean => {
  try {
    return schema.safeParse(undefined).success;
  } catch {
    return false;
  }
};

/** Every node that brings a zod 4 rule back, as `path: what`. */
const zod4Rules = (root: z.ZodTypeAny, rootPath: string): string[] => {
  const found: string[] = [];
  const seen = new Set<z.ZodTypeAny>();
  const walk = (schema: z.ZodTypeAny, path: string): void => {
    if (seen.has(schema)) return;
    seen.add(schema);
    const def = defOf(schema);
    if (def.type === 'number' && !isZod3Number(schema) && !expressionNodes.has(schema)) {
      found.push(`${path}: z.number() refuses ±Infinity (zod3Number)`);
    }
    if (def.type === 'record' && !isZod3Record(schema)) {
      found.push(`${path}: z.record() skips a refused key's value and __proto__ (zod3Record)`);
    }
    if (def.type === 'pipe' && def.in !== undefined && def.out !== undefined) {
      const input = defOf(def.in);
      const output = defOf(def.out);
      // zod 3 parsed the value after a preprocess raised an issue; zod 4 stops the pipe there.
      if (input.type === 'transform' && (input.transform?.length ?? 0) >= 2) {
        found.push(`${path}: a z.preprocess() that takes ctx`);
      }
      const transform = output.type === 'transform' ? output.transform : undefined;
      if (transform !== undefined && transform.length >= 2 && !isZod3Transform(transform)) {
        found.push(`${path}: a .transform() that takes ctx without zod3Transform()`);
      }
    }
    if (def.type === 'optional' && def.innerType?._zod.optin === 'defaulted') {
      found.push(`${path}: a default inside .optional() is filled (partialKeepAbsent)`);
    }
    if (def.type === 'default' && def.innerType !== undefined) {
      // zod 3 parsed its default with the schema inside it; zod 4 hands the default over as is.
      const parsed = def.innerType.safeParse(def.defaultValue);
      if (!parsed.success || !isDeepStrictEqual(parsed.data, def.defaultValue)) {
        found.push(`${path}: .default() not parsed by its schema (.prefault())`);
      }
    }
    if (def.type === 'object') {
      for (const [key, child] of Object.entries(def.shape ?? {})) {
        // zod 3 let a key that takes `undefined` be left out; zod 4 asks for it unless optional.
        if (child._zod.optin === undefined && takesUndefined(child)) {
          found.push(`${path}.${key}: a key that takes undefined without .optional()`);
        }
      }
    }
    for (const check of checksOf(def)) {
      if (def.type === 'string') {
        if (check.check === 'max_length') found.push(`${path}: .max() counts code points`);
        if (check.check === 'length_equals') found.push(`${path}: .length() counts code points`);
        if (check.check === 'min_length' && (check.minimum ?? 0) > 1) {
          found.push(`${path}: .min(${String(check.minimum)}) counts code points`);
        }
        if (
          check.check === 'string_format' &&
          ['uuid', 'datetime', 'url'].includes(check.format ?? '')
        ) {
          found.push(`${path}: zod 4's .${String(check.format)}()`);
        }
      }
      if (check.check === 'number_format' && (check.format ?? '').includes('int')) {
        found.push(`${path}: zod 4's .int() (safe integers only)`);
      }
    }
    if (def.type === 'union' && def.discriminator === undefined) {
      if (!checksOf(def).some((check) => check.check === 'first_checked_option')) {
        found.push(`${path}: z.union() without firstCheckedOption()`);
      }
    }
    if (def.type === 'pipe' && def.out !== undefined && defOf(def.out).type === 'transform') {
      const input = def.in === undefined ? undefined : defOf(def.in);
      if (!checksOf(input ?? { type: '' }).some((c) => c.check === 'valid_before_transform')) {
        found.push(`${path}: .transform() without validBeforeTransform()`);
      }
    }
    const next: [z.ZodTypeAny | undefined, string][] = [
      [def.innerType, path],
      [def.in, path],
      [def.out, path],
      [def.catchall, `${path}.*`],
      [def.element, `${path}[]`],
      [def.keyType, `${path}{key}`],
      [def.valueType, `${path}{}`],
      [def.left, path],
      [def.right, path],
      [lazyOf(schema), path],
    ];
    for (const [key, child] of Object.entries(def.shape ?? {}))
      next.push([child, `${path}.${key}`]);
    (def.options ?? []).forEach((option, i) => next.push([option, `${path}|${String(i)}`]));
    (def.items ?? []).forEach((item, i) => next.push([item, `${path}[${String(i)}]`]));
    for (const [child, childPath] of next) if (child !== undefined) walk(child, childPath);
  };
  walk(root, rootPath);
  return found;
};

const isSchema = (value: unknown): value is z.ZodTypeAny =>
  typeof value === 'object' && value !== null && '_zod' in value;

const exported = Object.entries(contracts).flatMap(([name, value]) =>
  isSchema(value) ? [[name, value] as const] : [],
);

describe('zod 3 rules, kept in every exported schema', () => {
  it('finds the schemas — a walk over nothing would pass', () => {
    expect(exported.length).toBeGreaterThan(1000);
  });

  it('names a zod 4 rule where one is written — the walk is not blind', () => {
    const bare = z.object({
      name: z.string().max(3),
      count: z.number().int(),
      either: z.union([z.string(), z.number()]),
      upper: z.string().transform((value) => value.toUpperCase()),
    });
    expect(zod4Rules(bare, 'bare')).toEqual([
      'bare.name: .max() counts code points',
      'bare.count: z.number() refuses ±Infinity (zod3Number)',
      "bare.count: zod 4's .int() (safe integers only)",
      'bare.either: z.union() without firstCheckedOption()',
      'bare.either|1: z.number() refuses ±Infinity (zod3Number)',
      'bare.upper: .transform() without validBeforeTransform()',
    ]);
    const later = z.object({
      map: z.record(z.string(), z.string()),
      phone: z
        .string()
        .check(validBeforeTransform())
        .transform((value, ctx) => {
          ctx.addIssue({ code: 'custom', message: 'no' });
          return value;
        }),
      read: z.preprocess((value, ctx) => {
        ctx.addIssue({ code: 'custom', message: 'no' });
        return value;
      }, z.string()),
      patched: z.string().default('x').optional(),
      // zod 3's types let `{}` stand for `{ n: number }` here, its default filled by parsing.
      nested: z.object({ n: zod3Number().default(1) }).default({} as { n: number }),
      payload: z.unknown(),
    });
    expect(zod4Rules(later, 'later')).toEqual([
      'later.payload: a key that takes undefined without .optional()',
      "later.map: z.record() skips a refused key's value and __proto__ (zod3Record)",
      'later.phone: a .transform() that takes ctx without zod3Transform()',
      'later.read: a z.preprocess() that takes ctx',
      'later.patched: a default inside .optional() is filled (partialKeepAbsent)',
      'later.nested: .default() not parsed by its schema (.prefault())',
    ]);
    const kept = z.object({
      count: zod3Number().check(integer()),
      map: zod3Record(z.string(), z.string()),
      phone: z
        .string()
        .check(validBeforeTransform())
        .transform(
          zod3Transform((value: string, ctx) => {
            ctx.addIssue({ code: 'custom', message: 'no' });
            return value;
          }),
        ),
      nested: z.object({ n: zod3Number().default(1) }).prefault({}),
      payload: z.unknown().optional(),
    });
    expect(zod4Rules(kept, 'kept')).toEqual([]);
  });

  it('no exported schema brings back a zod 4 rule', () => {
    expect(exported.flatMap(([name, schema]) => zod4Rules(schema, name))).toEqual([]);
  });

  it('the checks name themselves as the catalogue reads them', () => {
    expect(ZOD3_CHECKS).toEqual({
      utf16Min: 'utf16_min',
      utf16Max: 'utf16_max',
      utf16Length: 'utf16_length',
      integer: 'integer',
      datetime: 'zod3_datetime',
      url: 'zod3_url',
    });
  });
});

describe('zod3Issues and the checks that stop a failure', () => {
  // Each answer is zod 3's for the same schema written without the zod-compat checks.
  const issues = (schema: z.ZodTypeAny, value: unknown) => {
    const result = schema.safeParse(value);
    return result.success
      ? []
      : zod3Issues(result.error.issues).map((i) => [i.path.join('.'), i.code, i.message]);
  };

  it('every check of a value read by a transform is reported, then the value fails whole', () => {
    const code = z
      .string()
      .regex(/^a/)
      .max(3)
      .check(validBeforeTransform())
      .transform((value) => value);
    expect(issues(code, 'bbbbb')).toStrictEqual([
      ['', 'invalid_string', 'Invalid'],
      ['', 'too_big', 'String must contain at most 3 character(s)'],
    ]);
    const row = z
      .object({
        id: z
          .string()
          .regex(/^a/)
          .check(validBeforeTransform())
          .transform((value) => value),
        n: z.number(),
      })
      .refine(() => false, 'whole');
    expect(issues(row, { id: 'b', n: 1 })).toStrictEqual([['id', 'invalid_string', 'Invalid']]);
  });

  it("a union's first option that failed only on checks lets the object go on checking", () => {
    const row = z
      .object({
        u: z.union([z.string().min(5), z.string().regex(/^\d+$/)]).check(firstCheckedOption()),
      })
      .refine(() => false, 'whole');
    expect(issues(row, { u: 'ab' })).toStrictEqual([
      ['u', 'too_small', 'String must contain at least 5 character(s)'],
      ['', 'custom', 'whole'],
    ]);
  });

  it("a list's size comes before its items, whose transform failed them", () => {
    const list = z.object({
      list: z
        .array(
          z
            .string()
            .check(validBeforeTransform())
            .transform((value) => value),
        )
        .min(3),
    });
    expect(issues(list, { list: [1, 'a'] })).toStrictEqual([
      ['list', 'too_small', 'Array must contain at least 3 element(s)'],
      ['list.0', 'invalid_type', 'Expected string, received number'],
    ]);
  });

  it('a megabyte of refused points is read back at once, in order (zod3Issues is linear)', () => {
    // PUT /atm/map/zones with 95 zones of 500 points, each out of range: 95,000 issues from a body
    // under the 1 MB limit. A quadratic reading took ~45 s of the request's thread here.
    const point = { lat: 91, lng: 181 };
    const creates = Array.from({ length: 95 }, (_, index) => ({
      tempId: `new-${String(index)}`,
      name: 'z',
      color: '#aaaaaa',
      points: Array.from({ length: 500 }, () => point),
    }));
    const result = contracts.SaveAtmMapZoneSetSchema.safeParse({
      branchId: '0123456789abcdef01234567',
      revision: 0,
      creates,
      updates: [],
      deletes: [],
      order: [],
    });
    expect(result.success).toBe(false);
    if (result.success) return;
    const raised = result.error.issues;
    const started = performance.now();
    const read = zod3Issues(raised);
    const took = performance.now() - started;
    expect(read).toHaveLength(95_000);
    expect(read.slice(0, 2)).toStrictEqual([
      {
        code: 'too_big',
        path: ['creates', 0, 'points', 0, 'lat'],
        message: 'Number must be less than or equal to 90',
      },
      {
        code: 'too_big',
        path: ['creates', 0, 'points', 0, 'lng'],
        message: 'Number must be less than or equal to 180',
      },
    ]);
    expect(took).toBeLessThan(2_000);
  });

  it('keeps the data a refinement attached to its issue', () => {
    const result = contracts.SetSettingSchema.superRefine((_value, ctx) => {
      ctx.addIssue({ code: 'custom', message: 'DUPLICATE', params: { code: 'DUPLICATE' } });
    }).safeParse({ key: 'a', scope: 'organization' });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(zod3Issues(result.error.issues)).toStrictEqual([
        { code: 'custom', path: [], message: 'DUPLICATE', params: { code: 'DUPLICATE' } },
      ]);
    }
  });
});
