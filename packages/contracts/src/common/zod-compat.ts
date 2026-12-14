// Zod 3 behaviour, kept on zod 4.
//
// The contracts moved from zod 3 to zod 4 for a security advisory (GHSA-mrhx-c7xc-m3w5: zod 3 can
// exhaust memory on an oversized constrained collection, and has no fixed release). The move came
// with one rule: nothing a client or a user sees changes — the same inputs are accepted and
// refused, parse to the same values, and a refusal carries the same `details` (field, code,
// message). Zod 4 differs from zod 3 in ways that would reach them, and this module is where each
// difference is undone, so the schemas themselves read as plain zod 4:
//
//   1. MESSAGES AND CODES. Zod 4 rewrote every default message and renamed several issue codes.
//      `zod3ErrorMap`, installed once below, answers with zod 3's English text and notes zod 3's
//      code on the issue; `zod3Issues` turns a zod 4 issue list into the list zod 3 reported. Every
//      place that shows an issue to a client reads it through `zod3Issues`.
//   2. CHECKS whose zod 4 built-in accepts or refuses other input than zod 3's did. Each is a zod 4
//      check that runs zod 3's rule: string lengths counted in UTF-16 units (`utf16Min`,
//      `utf16Max`, `utf16Length`; zod 4 counts code points), any integer (`integer`; zod 4's
//      `.int()` refuses one past 2^53), zod 3's datetime pattern (`zod3Datetime`) and URL test
//      (`zod3Url`; zod 4 trims the value). `.min(1)` and `.nonempty()` stay zod 4's own: a string
//      has at least one UTF-16 unit exactly when it has at least one code point. Two types are
//      zod 3's whole, each a zod 4 type of its own: `zod3Number` / `zod3CoercedNumber` (±Infinity
//      is a number, refused only by `.finite()` or a bound it breaks) and `zod3Record` (every key
//      and its value checked, `__proto__` included; a refused key does not stop the record).
//   3. OPTIONAL KEYS. Zod 4 fills a default inside `.optional()`, so `.partial()` of a schema with
//      defaults would write them on every update; `partialKeepAbsent` is zod 3's `.partial()`.
//   4. WHAT A FAILURE STOPS. Zod 3 failed a whole value when the value a `.transform()` reads
//      failed any check, and a union that failed answered with its first option that failed only on
//      checks; either decides whether a refinement on the object around them still runs (and adds
//      its own refusal). `validBeforeTransform` and `firstCheckedOption` give both rules back; every
//      `.transform()` and every `z.union()` carries one. A transform that refuses through
//      `ctx.addIssue` is wrapped in `zod3Transform`: in zod 3 its refusal let the object around it
//      go on checking, in zod 4 it stops every refinement above it.
//
// What zod 4 changed and cannot be given back is listed in CHANGELOG.md (zod 4 entry).
import { z } from 'zod';

// ── 1. Messages and codes ───────────────────────────────────────────────────

/** Zod 3's name for the type of a value (`getParsedType`), as its messages print it. */
const parsedTypeOf = (data: unknown): string => {
  switch (typeof data) {
    case 'undefined':
      return 'undefined';
    case 'string':
      return 'string';
    case 'number':
      return Number.isNaN(data) ? 'nan' : 'number';
    case 'boolean':
      return 'boolean';
    case 'function':
      return 'function';
    case 'bigint':
      return 'bigint';
    case 'symbol':
      return 'symbol';
    case 'object': {
      if (Array.isArray(data)) return 'array';
      if (data === null) return 'null';
      const thenable = data as { then?: unknown; catch?: unknown };
      if (typeof thenable.then === 'function' && typeof thenable.catch === 'function') {
        return 'promise';
      }
      if (data instanceof Map) return 'map';
      if (data instanceof Set) return 'set';
      if (data instanceof Date) return 'date';
      return 'object';
    }
    default:
      return 'unknown';
  }
};

/** Zod 4's `expected` → zod 3's, where the names differ. */
const ZOD3_EXPECTED: Readonly<Record<string, string>> = {
  int: 'integer',
  record: 'object',
  tuple: 'array',
};

const quoteValues = (values: readonly unknown[], separator = ' | '): string =>
  values.map((value) => (typeof value === 'string' ? `'${value}'` : String(value))).join(separator);

const bigintAsString = (_key: string, value: unknown): unknown =>
  typeof value === 'bigint' ? value.toString() : value;

const tooSmallMessage = (
  origin: string,
  exact: boolean,
  inclusive: boolean,
  minimum: number | bigint,
): string => {
  const bound = exact
    ? 'exactly equal to '
    : inclusive
      ? 'greater than or equal to '
      : 'greater than ';
  switch (origin) {
    case 'array':
      return `Array must contain ${exact ? 'exactly' : inclusive ? 'at least' : 'more than'} ${String(minimum)} element(s)`;
    case 'string':
      return `String must contain ${exact ? 'exactly' : inclusive ? 'at least' : 'over'} ${String(minimum)} character(s)`;
    case 'number':
    case 'bigint':
      return `Number must be ${bound}${String(minimum)}`;
    case 'date':
      return `Date must be ${bound}${String(new Date(Number(minimum)))}`;
    default:
      return 'Invalid input';
  }
};

const tooBigMessage = (
  origin: string,
  exact: boolean,
  inclusive: boolean,
  maximum: number | bigint,
): string => {
  const bound = exact ? 'exactly' : inclusive ? 'less than or equal to' : 'less than';
  switch (origin) {
    case 'array':
      return `Array must contain ${exact ? 'exactly' : inclusive ? 'at most' : 'less than'} ${String(maximum)} element(s)`;
    case 'string':
      return `String must contain ${exact ? 'exactly' : inclusive ? 'at most' : 'under'} ${String(maximum)} character(s)`;
    case 'number':
      return `Number must be ${bound} ${String(maximum)}`;
    case 'bigint':
      return `BigInt must be ${bound} ${String(maximum)}`;
    case 'date':
      return `Date must be ${exact ? 'exactly' : inclusive ? 'smaller than or equal to' : 'smaller than'} ${String(new Date(Number(maximum)))}`;
    default:
      return 'Invalid input';
  }
};

/** Zod 4's string format → the word zod 3's `Invalid …` used for it. */
const ZOD3_FORMAT_WORD: Readonly<Record<string, string>> = { guid: 'uuid' };

/**
 * The key the error map writes zod 3's code under, on the issue it is asked to word. Zod 4 builds
 * the reported issue from the raw issue's own keys, so the note travels with it; `zod3Issues` reads
 * it. Only issues zod 3 coded differently from zod 4 carry one.
 */
const ZOD3_CODE = 'zod3Code';

type RawIssue = z.core.$ZodRawIssue;

const defOf = (issue: RawIssue): { type?: string; values?: readonly unknown[] } | undefined =>
  issue.inst?._zod.def as { type?: string; values?: readonly unknown[] } | undefined;

const field = <T>(issue: RawIssue, key: string): T | undefined => issue[key] as T | undefined;

/**
 * Zod 3's English message for a zod 4 issue that carries none of its own (a `message` given to
 * the schema always wins, as it did in zod 3), with zod 3's code noted where it differs.
 */
export const zod3ErrorMap: z.core.$ZodErrorMap = (issue) => {
  const note = (code: string): void => {
    (issue as Record<string, unknown>)[ZOD3_CODE] = code;
  };
  switch (issue.code) {
    case 'invalid_type': {
      const expected = field<string>(issue, 'expected') ?? '';
      const input = issue.input;
      if (expected === 'date' && input instanceof Date) {
        note('invalid_date');
        return 'Invalid date';
      }
      // Zod 4's own number refuses ±Infinity as a wrong type (the expression engine's literal, the
      // one left; the contracts use `zod3Number`). There it sits under `.finite()`, which zod 3
      // answered with this.
      if (expected === 'number' && (input === Infinity || input === -Infinity)) {
        note('not_finite');
        return 'Number must be finite';
      }
      if (expected === 'int') return 'Expected integer, received float';
      const received = parsedTypeOf(input);
      if (received === 'undefined') return 'Required';
      return `Expected ${ZOD3_EXPECTED[expected] ?? expected}, received ${received}`;
    }
    case 'invalid_value': {
      const def = defOf(issue);
      const values = field<readonly unknown[]>(issue, 'values') ?? [];
      if (def?.type === 'literal') {
        note('invalid_literal');
        return `Invalid literal value, expected ${JSON.stringify(def.values?.[0], bigintAsString)}`;
      }
      // Zod 3's enum refused a non-string as a TYPE (`Required` when absent), a wrong string as a
      // value.
      if (typeof issue.input !== 'string') {
        note('invalid_type');
        const received = parsedTypeOf(issue.input);
        return received === 'undefined'
          ? 'Required'
          : `Expected ${quoteValues(values)}, received ${received}`;
      }
      note('invalid_enum_value');
      return `Invalid enum value. Expected ${quoteValues(values)}, received '${issue.input}'`;
    }
    case 'unrecognized_keys':
      return `Unrecognized key(s) in object: ${quoteValues(issue.keys, ', ')}`;
    case 'invalid_union':
      if (field<string>(issue, 'note') === 'No matching discriminator') {
        return `Invalid discriminator value. Expected ${quoteValues(field<readonly unknown[]>(issue, 'options') ?? [])}`;
      }
      return 'Invalid input';
    case 'invalid_format': {
      switch (issue.format) {
        case 'regex':
          return 'Invalid';
        case 'starts_with':
          return `Invalid input: must start with "${field<string>(issue, 'prefix') ?? ''}"`;
        case 'ends_with':
          return `Invalid input: must end with "${field<string>(issue, 'suffix') ?? ''}"`;
        case 'includes':
          return `Invalid input: must include "${field<string>(issue, 'includes') ?? ''}"`;
        default:
          return `Invalid ${ZOD3_FORMAT_WORD[issue.format] ?? issue.format}`;
      }
    }
    case 'too_small':
      return tooSmallMessage(
        issue.origin,
        issue.exact === true,
        issue.inclusive === true,
        issue.minimum,
      );
    case 'too_big':
      return tooBigMessage(
        issue.origin,
        issue.exact === true,
        issue.inclusive === true,
        issue.maximum,
      );
    case 'not_multiple_of':
      return `Number must be a multiple of ${String(issue.divisor)}`;
    case 'custom':
      return 'Invalid input';
    default:
      return undefined;
  }
};

/**
 * Installed for every schema in the process: zod 4 keeps its configuration on `globalThis`, so the
 * contracts and the API share it whichever copy of zod each resolves. `jitless`: zod 4 compiles
 * object parsers with `new Function` — zod 3 never generated code, and in the browser the attempt
 * alone is a Content-Security-Policy violation (`script-src` allows no eval, `apps/api/src/app.ts`).
 */
z.config({ customError: zod3ErrorMap, jitless: true });

/** An issue as zod 3 reported it: the fields a refusal's `details` and the API's callers read. */
export interface Zod3Issue {
  code: string;
  path: (string | number)[];
  message: string;
  /** A refinement's own data (`ctx.addIssue({ params })`), as zod 3 carried it. */
  params?: Record<string, unknown>;
}

interface FlatIssue extends Zod3Issue {
  /** Zod 3 stopped parsing the value here, so whatever holds it checked nothing more of it. */
  aborts: boolean;
  /** A wrong type: zod 3 ran none of the value's own checks after it. */
  wrongType: boolean;
  /** For a size issue: what was measured (`array`, `string`, …). */
  origin: string | undefined;
}

/** Marks an issue `validBeforeTransform` made fatal, so `zod3Issues` treats it as zod 3 did. */
const ZOD3_ABORTS = 'zod3Aborts';

/** Zod 4 code → zod 3 code, where an issue's code alone decides it. */
const ZOD3_CODE_OF: Readonly<Record<string, string>> = { invalid_format: 'invalid_string' };

/** The zod 3 codes after which zod 3 checked nothing more of the same value. */
const ABORTING_ZOD3_CODES: ReadonlySet<string> = new Set([
  'invalid_type',
  'invalid_literal',
  'invalid_enum_value',
  'invalid_union',
  'invalid_union_discriminator',
  'invalid_date',
]);

/** An issue zod 4 already reported, read as zod 3 would: its code, and whether zod 3 stopped there. */
const asZod3 = (issue: z.core.$ZodIssue): { code: string; aborts: boolean; wrongType: boolean } => {
  const raw = issue as unknown as Record<string, unknown>;
  const noted = raw[ZOD3_CODE];
  const code = typeof noted === 'string' ? noted : (ZOD3_CODE_OF[issue.code] ?? issue.code);
  // `.int()` failing is a check in zod 3, not a wrong type: the value's other checks still ran.
  const isIntCheck = code === 'invalid_type' && raw['expected'] === 'int';
  const wrongType = ABORTING_ZOD3_CODES.has(code) && !isIntCheck;
  const aborts = wrongType || raw[ZOD3_ABORTS] === true || raw['fatal'] === true;
  return { code, aborts, wrongType };
};

const pathOf = (prefix: readonly (string | number)[], path: readonly PropertyKey[]) => [
  ...prefix,
  ...path.map((key) => (typeof key === 'symbol' ? key.toString() : key)),
];

const flatten = (issue: z.core.$ZodIssue, prefix: readonly (string | number)[]): FlatIssue[] => {
  const path = pathOf(prefix, issue.path);
  switch (issue.code) {
    // A record's key (or a map's or set's element) carries its own issues; zod 3 listed them at
    // the key.
    case 'invalid_key':
    case 'invalid_element':
      return issue.issues.flatMap((inner) => flatten(inner, path));
    case 'invalid_union': {
      if ((issue as { note?: string }).note === 'No matching discriminator') {
        return [
          {
            code: 'invalid_union_discriminator',
            path,
            message: issue.message,
            aborts: true,
            wrongType: true,
            origin: undefined,
          },
        ];
      }
      // Zod 3 answered with the FIRST option that failed only on checks, as if it alone had been
      // asked; zod 4 does that only when no other option did.
      const options = issue.errors.map((list) => list.flatMap((inner) => flatten(inner, path)));
      const checked = options.find(
        (list) => list.length > 0 && list.every((inner) => !inner.aborts),
      );
      return (
        checked ?? [
          {
            code: 'invalid_union',
            path,
            message: issue.message,
            aborts: true,
            wrongType: true,
            origin: undefined,
          },
        ]
      );
    }
    default: {
      const raw = issue as unknown as Record<string, unknown>;
      const { code, aborts, wrongType } = asZod3(issue);
      const params = raw['params'];
      return [
        {
          code,
          path,
          message: issue.message,
          ...(params !== undefined && params !== null && typeof params === 'object'
            ? { params: params as Record<string, unknown> }
            : {}),
          aborts,
          wrongType,
          origin: typeof raw['origin'] === 'string' ? raw['origin'] : undefined,
        },
      ];
    }
  }
};

const isSize = (issue: FlatIssue): boolean =>
  issue.code === 'too_small' || issue.code === 'too_big';

/** A path as a map key: `[0]` and `['0']` stay apart, as `===` keeps them apart. */
const pathKey = (path: readonly (string | number)[]): string => JSON.stringify(path);

/** A placed issue in the reported order (a doubly linked list: an insert is O(1)). */
interface Placed {
  issue: FlatIssue;
  previous: Placed | undefined;
  next: Placed | undefined;
}

/**
 * A zod 4 issue list as zod 3 reported it: zod 3's codes and messages, a union's answer flattened
 * the way zod 3 chose it, and two orderings zod 4 changed put back —
 *   • zod 4 measures a value's length even after refusing its type (`[]` for a string is also "too
 *     short"); zod 3 stopped at the type, so that size issue is dropped;
 *   • zod 4 checks an array's size after its elements; zod 3 before, so the size issue moves ahead
 *     of the elements' issues: just before the first issue already placed under the array's path.
 * Linear in the issues (times their depth): a refused body of a megabyte can carry 100,000 issues,
 * and the walk runs on the request's thread.
 */
export const zod3Issues = (issues: readonly z.core.$ZodIssue[]): Zod3Issue[] => {
  const flat = issues.flatMap((issue) => flatten(issue, []));
  // The paths refused as a wrong type so far: a size issue after one at its path is dropped.
  const wrongTypeAt = new Set<string>();
  // For each path, the first placed issue under it (its path strictly longer and starting with it).
  const firstUnder = new Map<string, Placed>();
  let head: Placed | undefined;
  let tail: Placed | undefined;
  for (const issue of flat) {
    const key = pathKey(issue.path);
    const dropped = isSize(issue) && wrongTypeAt.has(key);
    if (issue.wrongType) wrongTypeAt.add(key);
    if (dropped) continue;
    const before = isSize(issue) && issue.origin === 'array' ? firstUnder.get(key) : undefined;
    const placed: Placed = { issue, previous: undefined, next: undefined };
    if (before === undefined) {
      placed.previous = tail;
      if (tail === undefined) head = placed;
      else tail.next = placed;
      tail = placed;
    } else {
      placed.previous = before.previous;
      placed.next = before;
      if (before.previous === undefined) head = placed;
      else before.previous.next = placed;
      before.previous = placed;
    }
    // The new issue is under every proper prefix of its path. Appended, it is the first under a
    // prefix that had none; put just before `before`, it takes over where `before` was first —
    // `before` is under every such prefix, so the first under it was `before` or came earlier.
    for (let length = 0; length < issue.path.length; length += 1) {
      const prefix = pathKey(issue.path.slice(0, length));
      const first = firstUnder.get(prefix);
      if (first === undefined || (before !== undefined && first === before)) {
        firstUnder.set(prefix, placed);
      }
    }
  }
  const ordered: Zod3Issue[] = [];
  for (let placed = head; placed !== undefined; placed = placed.next) {
    const { code, path, message, params } = placed.issue;
    ordered.push({ code, path, message, ...(params === undefined ? {} : { params }) });
  }
  return ordered;
};

// ── 2. Checks with zod 3's rule ─────────────────────────────────────────────

/** A check's message, as zod 3's `.max(n, message)` took it. */
export type CheckMessage = string | { message?: string | undefined };

const messageOf = (params: CheckMessage | undefined): { message?: string } => {
  const message = typeof params === 'string' ? params : params?.message;
  return message === undefined ? {} : { message };
};

/** The `check` names of the checks below, for code that reads a schema's checks. */
export const ZOD3_CHECKS = {
  utf16Min: 'utf16_min',
  utf16Max: 'utf16_max',
  utf16Length: 'utf16_length',
  integer: 'integer',
  datetime: 'zod3_datetime',
  url: 'zod3_url',
} as const;

export interface Utf16LengthCheckDef extends z.core.$ZodCheckDef {
  check: 'utf16_min' | 'utf16_max' | 'utf16_length';
  /** The bound, in UTF-16 units. */
  value: number;
}

const newCheck = <T>(
  def: z.core.$ZodCheckDef,
  check: (payload: z.core.ParsePayload<T>) => void,
): z.core.$ZodCheck<T> => {
  const made: z.core.$ZodCheck<T> = new z.core.$ZodCheck(def);
  made._zod.check = check;
  return made;
};

/**
 * A string length bound counted in UTF-16 units, as zod 3 counted (`'😀'.length` is 2; zod 4's
 * `.max()` counts it as 1). Like zod 3's, it is not run on a value that is not a string. It also
 * tells the schema its bound, so `schema.minLength` / `.maxLength` read as they did.
 */
const utf16Check = (
  kind: Utf16LengthCheckDef['check'],
  value: number,
  params: CheckMessage | undefined,
): z.core.$ZodCheck<string> => {
  const def: Utf16LengthCheckDef = { check: kind, value };
  const made = newCheck<string>(def, (payload) => {
    const units = payload.value.length;
    const short = kind === 'utf16_min' ? units < value : kind === 'utf16_length' && units < value;
    const long = kind === 'utf16_max' ? units > value : kind === 'utf16_length' && units > value;
    if (!short && !long) return;
    payload.issues.push({
      code: short ? 'too_small' : 'too_big',
      origin: 'string',
      ...(short ? { minimum: value } : { maximum: value }),
      inclusive: true,
      ...(kind === 'utf16_length' ? { exact: true } : {}),
      input: payload.value,
      inst: made,
      continue: true,
      ...messageOf(params),
    } as z.core.$ZodRawIssue);
  });
  made._zod.onattach.push((schema) => {
    const bag = schema._zod.bag;
    if (kind !== 'utf16_max') {
      const current = bag['minimum'];
      if (typeof current !== 'number' || current < value) bag['minimum'] = value;
    }
    if (kind !== 'utf16_min') {
      const current = bag['maximum'];
      if (typeof current !== 'number' || current > value) bag['maximum'] = value;
    }
  });
  return made;
};

/** At least `min` UTF-16 units — zod 3's `z.string().min(min)`. */
export const utf16Min = (min: number, params?: CheckMessage): z.core.$ZodCheck<string> =>
  utf16Check('utf16_min', min, params);

/** At most `max` UTF-16 units — zod 3's `z.string().max(max)`. */
export const utf16Max = (max: number, params?: CheckMessage): z.core.$ZodCheck<string> =>
  utf16Check('utf16_max', max, params);

/** Exactly `length` UTF-16 units — zod 3's `z.string().length(length)`. */
export const utf16Length = (length: number, params?: CheckMessage): z.core.$ZodCheck<string> =>
  utf16Check('utf16_length', length, params);

/**
 * An integer of any size — zod 3's `.int()`. Zod 4's `.int()` also refuses an integer beyond
 * ±(2^53 − 1), and stops checking the value when it refuses a fraction; zod 3's went on (so `1.5`
 * against `.int().min(2)` is told both).
 */
export const integer = (params?: CheckMessage): z.core.$ZodCheck<number> => {
  const made = newCheck<number>({ check: ZOD3_CHECKS.integer }, (payload) => {
    if (Number.isInteger(payload.value)) return;
    payload.issues.push({
      code: 'invalid_type',
      expected: 'int',
      input: payload.value,
      inst: made,
      continue: true,
      ...messageOf(params),
    } as z.core.$ZodRawIssue);
  });
  return made;
};

// Zod 3's `datetimeRegex` with `precision` unset: seconds and their fraction optional.
const DATE_PATTERN =
  '((\\d\\d[2468][048]|\\d\\d[13579][26]|\\d\\d0[48]|[02468][048]00|[13579][26]00)-02-29|\\d{4}-((0[13578]|1[02])-(0[1-9]|[12]\\d|3[01])|(0[469]|11)-(0[1-9]|[12]\\d|30)|(02)-(0[1-9]|1\\d|2[0-8])))';
const TIME_PATTERN = '([01]\\d|2[0-3]):[0-5]\\d(:[0-5]\\d(\\.\\d+)?)?';
const DATETIME_UTC = new RegExp(`^${DATE_PATTERN}T${TIME_PATTERN}(Z)$`);
const DATETIME_OFFSET = new RegExp(`^${DATE_PATTERN}T${TIME_PATTERN}(Z|([+-]\\d{2}:?\\d{2}))$`);

export interface Zod3DatetimeCheckDef extends z.core.$ZodCheckDef {
  check: 'zod3_datetime';
  offset: boolean;
}

/**
 * An ISO instant as zod 3's `.datetime()` read it: seconds optional, and with `offset` a `+hh:mm`,
 * `+hhmm` or `Z` ending. Zod 4's requires seconds and a colon in the offset.
 */
export const zod3Datetime = (
  options: { offset?: boolean; message?: string } = {},
): z.core.$ZodCheck<string> => {
  const offset = options.offset === true;
  const def: Zod3DatetimeCheckDef = { check: 'zod3_datetime', offset };
  const pattern = offset ? DATETIME_OFFSET : DATETIME_UTC;
  const made = newCheck<string>(def, (payload) => {
    if (pattern.test(payload.value)) return;
    payload.issues.push({
      code: 'invalid_format',
      format: 'datetime',
      input: payload.value,
      inst: made,
      continue: true,
      ...messageOf(options.message),
    } as z.core.$ZodRawIssue);
  });
  return made;
};

/**
 * A URL as zod 3's `.url()` tested it: `new URL(value)` parses. The value is left as sent — zod
 * 4's `.url()` trims it and strips tabs and line breaks, which also changes what a later `.max()`
 * measures.
 */
export const zod3Url = (params?: CheckMessage): z.core.$ZodCheck<string> => {
  const made = newCheck<string>({ check: ZOD3_CHECKS.url }, (payload) => {
    try {
      new URL(payload.value);
    } catch {
      payload.issues.push({
        code: 'invalid_format',
        format: 'url',
        input: payload.value,
        inst: made,
        continue: true,
        ...messageOf(params),
      } as z.core.$ZodRawIssue);
    }
  });
  return made;
};

/**
 * Zod 3's `.finite()`: refuses ±Infinity as `not_finite` «Number must be finite», and the value's
 * other checks still run (`Infinity` against `.finite().max(90)` is told both). Zod 4's `.finite()`
 * does nothing, because its number refuses ±Infinity as a wrong type.
 */
const finiteCheck = (params: CheckMessage | undefined): z.core.$ZodCheck<number> => {
  const made = newCheck<number>({ check: 'zod3_finite' }, (payload) => {
    if (Number.isFinite(payload.value)) return;
    payload.issues.push({
      code: 'custom',
      [ZOD3_CODE]: 'not_finite',
      message: messageOf(params).message ?? 'Number must be finite',
      input: payload.value,
      inst: made,
      continue: true,
    } as z.core.$ZodRawIssue);
  });
  return made;
};

/**
 * Zod 3's number: ±Infinity is a number (a JSON `1e400`, a query's `Infinity`), refused only by
 * `.finite()` or by a bound it breaks — zod 4's number refuses it as a wrong type before any check.
 * Everything else is zod 4's `ZodNumber` (its methods, checks, `instanceof z.ZodNumber`, its JSON
 * Schema); a schema built from it by `.min()`, `.optional()`, … keeps this rule.
 */
const Zod3Number: z.core.$constructor<z.ZodNumber> = z.core.$constructor(
  'Zod3Number',
  (inst, def) => {
    z.ZodNumber.init(inst, def);
    const parse = inst._zod.parse;
    inst._zod.parse = (payload, ctx) => {
      let value: unknown = payload.value;
      if (def.coerce === true) {
        try {
          value = Number(value);
        } catch {
          // A value `Number()` throws on (a symbol) is left to zod 4's own coercion and type check.
        }
      }
      if (value !== Infinity && value !== -Infinity) return parse(payload, ctx);
      // A number, as zod 3 said: the checks (`.min()`, `.max()`, `.finite()`, …) run on it.
      payload.value = value;
      return payload;
    };
    Object.defineProperty(inst, 'finite', {
      value: (params?: CheckMessage) => inst.check(finiteCheck(params)),
      configurable: true,
      writable: true,
      enumerable: false,
    });
  },
);

/** Whether a number is `zod3Number`'s (for the drift guard). */
export const isZod3Number = (schema: z.core.$ZodType): boolean =>
  schema._zod.traits.has('Zod3Number');

/** `z.number()` with zod 3's rule for ±Infinity (see `Zod3Number`). */
export const zod3Number = (params?: string | z.core.$ZodNumberParams): z.ZodNumber =>
  z.core._number(Zod3Number, params);

/** `z.coerce.number()` with zod 3's rule for ±Infinity: `'Infinity'` and `'1e400'` coerce to it. */
export const zod3CoercedNumber = <T = unknown>(
  params?: string | z.core.$ZodNumberParams,
): z.ZodCoercedNumber<T> =>
  z.core._coercedNumber(
    Zod3Number as unknown as z.core.$constructor<z.ZodCoercedNumber<T>>,
    params,
  );

// ── 3. Optional keys ────────────────────────────────────────────────────────

/**
 * `.partial()` as zod 3 parsed it: a key the input leaves out stays out. Zod 4's `.partial()`
 * wraps each key in `.optional()`, which now applies the key's default — an update that names one
 * field would also write every defaulted field back to its default. Here each key's default is
 * dropped before it is made optional, so an absent key stays absent and a key that is sent parses
 * exactly as before. The static type is `.partial()`'s: its input and output are the same.
 */
export const partialKeepAbsent = <
  S extends z.core.$ZodLooseShape,
  C extends z.core.$ZodObjectConfig,
>(
  schema: z.ZodObject<S, C>,
) => {
  const partial = schema.partial();
  const shape: Record<string, z.ZodType> = {};
  for (const [key, value] of Object.entries(schema.shape)) {
    shape[key] = (value instanceof z.ZodDefault ? value.removeDefault() : value).optional();
  }
  // Each key is `.optional()` of the key's own schema or of its default's inner schema: the
  // types `.partial()` reports for them parse the same input to the same output.
  return partial.clone({ ...partial.def, shape: shape as typeof partial.def.shape });
};

// ── 4. What a failure stops ─────────────────────────────────────────────────

/**
 * Put right before a `.transform()`: zod 3's transform read only a VALID value, so when the value
 * failed any check (a string too long, a pattern not matched) the whole value failed with it — a
 * refinement on the object holding it did not run, and a union did not answer with it. Zod 4 still
 * refuses such a value but lets the object around it go on checking, which can add a refusal zod 3
 * never gave. Runs on every issue the value raised, even after a wrong type.
 */
export const validBeforeTransform = (): z.core.$ZodCheck<unknown> =>
  newCheck<unknown>({ check: 'valid_before_transform', when: () => true }, (payload) => {
    // `continue` left unset, as on a wrong type: the parent skips its refinements, but a size
    // check of a list holding the value still runs (zod 3 measured a list before its items).
    payload.issues.forEach((issue, index) => {
      payload.issues[index] = { ...issue, continue: undefined, [ZOD3_ABORTS]: true };
    });
  });

/**
 * Put on every `z.union()`: when no option accepts the value, zod 3 answered with the FIRST option
 * that failed only on checks — its issues, and a value whose parent goes on checking (a refinement
 * on the object around it still runs). Zod 4 does that only when no other option failed that way,
 * and otherwise reports one union issue that stops the parent. Runs only on a failed union.
 */
export const firstCheckedOption = (): z.core.$ZodCheck<unknown> =>
  newCheck<unknown>({ check: 'first_checked_option', when: () => true }, (payload) => {
    const at = payload.issues.findIndex(
      (issue) => issue.code === 'invalid_union' && issue['note'] === undefined,
    );
    const union = payload.issues[at];
    if (union === undefined || union.code !== 'invalid_union') return;
    const checked = union.errors.find(
      (option) => option.length > 0 && option.every((issue) => !asZod3(issue).aborts),
    );
    if (checked === undefined) return;
    // The option's issues are already worded (zod 4 reports a union's options finished); raised
    // again as the union's own, unchanged. Their input was not kept, and nothing reads it.
    // One by one, not spread into `splice`: an option can carry more issues than a call takes
    // arguments.
    const after = payload.issues.slice(at + 1);
    payload.issues.length = at;
    for (const issue of checked)
      payload.issues.push({ ...issue, input: undefined, continue: true });
    for (const issue of after) payload.issues.push(issue);
  });

/** The functions `zod3Transform` returned. */
const ZOD3_TRANSFORMS = new WeakSet<object>();

/** Whether a transform's function came from `zod3Transform` (for the drift guard). */
export const isZod3Transform = (transform: unknown): boolean =>
  typeof transform === 'function' && ZOD3_TRANSFORMS.has(transform);

/**
 * Wrap a `.transform()` function that refuses through `ctx.addIssue`: zod 3 read such an issue as a
 * failed check — the value was refused, and the object around it went on checking (a refinement on
 * it still ran, and could add its own refusal). Zod 4's transform leaves the issue without
 * `continue`, which makes every refinement above it skip. Here an issue is raised with
 * `continue: true`, as zod 3's "dirty" did; `fatal: true` still stops them, as it did in zod 3.
 * The drift guard (`zod-compat.spec.ts`) names a transform that takes `ctx` without this.
 */
export const zod3Transform = <I, O>(
  transform: (value: I, ctx: z.core.$RefinementCtx<I>) => O,
): ((value: I, ctx: z.core.$RefinementCtx<I>) => O) => {
  const wrapped = (value: I, ctx: z.core.$RefinementCtx<I>): O => {
    const report = ctx.addIssue.bind(ctx);
    return transform(value, {
      ...ctx,
      addIssue: (issue) => {
        const raised =
          typeof issue === 'string' ? { code: 'custom' as const, message: issue } : issue;
        report(raised.fatal === true ? raised : { ...raised, continue: raised.continue ?? true });
      },
    });
  };
  ZOD3_TRANSFORMS.add(wrapped);
  return wrapped;
};

/** A key and its value, each as its schema answered (or will answer, when it is async). */
type RecordPair = readonly [
  key: string,
  keyResult: z.core.ParsePayload | Promise<z.core.ParsePayload>,
  valueResult: z.core.ParsePayload | Promise<z.core.ParsePayload>,
];

/**
 * Zod 3's record: every enumerable key of the input (`for…in`, `__proto__` included) is checked by
 * the key schema AND its value by the value schema, the key's issues just before its value's; the
 * output keeps each value under the key its schema gave back, but never under `__proto__`. Zod 4's
 * record skips a `__proto__` key unread (a JSON `{"__proto__": 1}` passed where zod 3 refused it),
 * skips the value of a key it refuses, and reports the key as one `invalid_key` without `continue`,
 * so every refinement above it skips (the record's own `.refine()` included). Everything else is
 * zod 4's `ZodRecord`: its definition (`keyType`, `valueType`), methods and JSON Schema.
 */
const Zod3Record: z.core.$constructor<z.ZodRecord> = z.core.$constructor(
  'Zod3Record',
  (inst, def) => {
    z.ZodRecord.init(inst, def);
    const parse = inst._zod.parse;
    inst._zod.parse = (payload, ctx) => {
      const input = payload.value;
      // Not an object: zod 4's own answer, the type refused as before.
      if (!z.core.util.isPlainObject(input)) return parse(payload, ctx);
      const pairs: RecordPair[] = [];
      let pending = false;
      // `for…in`, as zod 3 read a record (an own `__proto__` key from JSON included).
      for (const key in input) {
        const keyResult = def.keyType._zod.run({ value: key, issues: [] }, ctx);
        const valueResult = def.valueType._zod.run({ value: input[key], issues: [] }, ctx);
        if (keyResult instanceof Promise || valueResult instanceof Promise) pending = true;
        pairs.push([key, keyResult, valueResult]);
      }
      const finish = (
        settled: readonly (readonly [string, z.core.ParsePayload, z.core.ParsePayload])[],
      ): z.core.ParsePayload => {
        const output: Record<PropertyKey, unknown> = {};
        for (const [key, keyResult, valueResult] of settled) {
          // One by one, not spread: a body of a megabyte can hold 100,000 keys.
          for (const issue of z.core.util.prefixIssues(key, keyResult.issues))
            payload.issues.push(issue);
          for (const issue of z.core.util.prefixIssues(key, valueResult.issues))
            payload.issues.push(issue);
          const outKey = keyResult.value as PropertyKey;
          if (outKey !== '__proto__') output[outKey] = valueResult.value;
        }
        payload.value = output;
        return payload;
      };
      if (!pending) {
        return finish(
          pairs as unknown as readonly (readonly [
            string,
            z.core.ParsePayload,
            z.core.ParsePayload,
          ])[],
        );
      }
      return Promise.all(
        pairs.map(
          async ([key, keyResult, valueResult]) =>
            [key, await keyResult, await valueResult] as const,
        ),
      ).then(finish);
    };
  },
);

/** Whether a record is `zod3Record`'s (for the drift guard). */
export const isZod3Record = (schema: z.core.$ZodType): boolean =>
  schema._zod.traits.has('Zod3Record');

/** `z.record(keyType, valueType)` with zod 3's rules (see `Zod3Record`). */
export const zod3Record = <K extends z.core.$ZodRecordKey, V extends z.core.SomeType>(
  keyType: K,
  valueType: V,
): z.ZodRecord<K, V> =>
  new Zod3Record({
    type: 'record',
    keyType,
    valueType: valueType as unknown as z.core.$ZodType,
  }) as unknown as z.ZodRecord<K, V>;
