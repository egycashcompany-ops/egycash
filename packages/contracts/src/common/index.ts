import { z } from 'zod';
import {
  firstCheckedOption,
  integer,
  validBeforeTransform,
  zod3CoercedNumber,
} from './zod-compat.js';

export * from './localized.js';
export * from './cairo-date.js';
export * from './arabic-amount.js';
export * from './salary-breakdown.js';
export { MASTER_NAME_MAX } from './master-name.js';

// ── Identifiers ─────────────────────────────────────────────────────────────

export const objectId = () =>
  z.string().regex(/^[0-9a-fA-F]{24}$/, { message: 'must be a 24-hex-char ObjectId' });

/**
 * A boolean carried in a query string. NOT `z.coerce.boolean()`: coercion follows JavaScript
 * truthiness, so the literal string `'false'` coerces to `true` — a filter that asks for the
 * negative case would silently return the positive one.
 */
export const booleanQuery = () =>
  z
    .union([
      z.boolean(),
      z
        .enum(['true', 'false'])
        .check(validBeforeTransform())
        .transform((v) => v === 'true'),
    ])
    .check(firstCheckedOption());

/**
 * A filter that accepts SEVERAL answers, carried in one query parameter.
 *
 * "Which statuses am I looking at?" is usually answered with more than one, so the queue filters
 * take a list. The wire format is comma-separated (`?status=waiting,accepted`) because it stays
 * readable in a URL a recruiter might share, and because a bare `?status=waiting` — every link and
 * bookmark that exists today, plus the status-as-tab usage — still parses, now as a one-item list.
 * A repeated parameter works too, since that is what some clients send.
 *
 * Empty means absent, not "match nothing": `?status=` is a filter the user has cleared.
 */
/**
 * A comma-separated multi-value filter.
 *
 * `max` defaults to 50 — the size a human-authored filter reaches — and is raised only where a
 * caller is machine-generating the list. A caller that raises it owes the reader a reason, because
 * the cap is the difference between "your filter was applied" and "the first N of it were".
 */
export const listQuery = <T extends z.ZodTypeAny>(item: T, max = 50) =>
  z.preprocess((raw) => {
    if (raw === undefined || raw === null) return undefined;
    const parts = Array.isArray(raw) ? raw : String(raw).split(',');
    const cleaned = parts.map((p) => String(p).trim()).filter((p) => p !== '');
    return cleaned.length === 0 ? undefined : cleaned;
  }, z.array(item).min(1).max(max).optional());

// ── Lists of FREE-TEXT names ─────────────────────────────────────────────────
//
// A name somebody typed — an ATM bank or area label, an IT asset's name — may itself hold a comma
// («Raml, Station»), and `listQuery` splits on every comma, which cut such a name in two and the
// filter matched nothing. A name list keeps the platform's own shape — ONE comma-separated value,
// in the API query and in a page's address bar alike — and escapes the two characters that would
// break it: `\,` is a comma inside a name, `\\` a backslash. A list whose names hold neither
// reads exactly as a plain list does, so every link written before this keeps working.

const escapeListName = (name: string): string => name.replace(/\\/g, '\\\\').replace(/,/g, '\\,');

/** Names → one list value. The inverse of `splitNameList`. */
export const joinNameList = (names: readonly string[]): string =>
  names.map(escapeListName).join(',');

/**
 * One list value → the names it carries: split on the commas that are not escaped, each name
 * trimmed (as `listQuery` trims), empty ones dropped. A backslash before any character keeps that
 * character; a lone trailing backslash is kept as written.
 */
export const splitNameList = (raw: string): string[] => {
  const names: string[] = [];
  let current = '';
  for (let index = 0; index < raw.length; index += 1) {
    const char = raw.charAt(index);
    if (char === '\\' && index + 1 < raw.length) {
      current += raw.charAt(index + 1);
      index += 1;
    } else if (char === ',') {
      names.push(current);
      current = '';
    } else {
      current += char;
    }
  }
  names.push(current);
  return names.map((name) => name.trim()).filter((name) => name !== '');
};

/**
 * A name list as a query field — `listQuery`'s contract (absent or empty means "not narrowed"; a
 * repeated parameter is accepted too, each occurrence read the same way) with the escape above,
 * so a name holding a comma arrives whole.
 */
export const nameListQuery = (max = 50) =>
  z.preprocess(
    (raw) => {
      if (raw === undefined || raw === null) return undefined;
      const parts = Array.isArray(raw) ? raw : [raw];
      const names = parts.flatMap((part) => splitNameList(String(part)));
      return names.length === 0 ? undefined : names;
    },
    z.array(z.string().min(1)).min(1).max(max).optional(),
  );

// ── Data scopes (ADR-004; ADR-015 org model; ADR-017 hierarchical scopes) ────
// The organizational visibility ladder, narrowest → widest:
//   own (Self) ⊂ section ⊂ department ⊂ branch ⊂ organization (Company).
// The tokens `own` and `organization` are kept (backward compatible — they map to
// the business terms "Self" and "Company"); `section` and `department` are added.

export const DATA_SCOPES = ['own', 'section', 'department', 'branch', 'organization'] as const;
export const DataScopeSchema = z.enum(DATA_SCOPES);
export type DataScope = z.infer<typeof DataScopeSchema>;

/** Widest wins when a user holds the same permission at several scopes. */
export const DATA_SCOPE_RANK: Record<DataScope, number> = {
  own: 0,
  section: 1,
  department: 2,
  branch: 3,
  organization: 4,
};

export const widerScope = (a: DataScope, b: DataScope): DataScope =>
  DATA_SCOPE_RANK[a] >= DATA_SCOPE_RANK[b] ? a : b;

// ── Standard record assignment (Review R17 — backs the `own` scope) ─────────

export const ASSIGNEE_ROLES = ['owner', 'assignee', 'watcher'] as const;
export const AssigneeSchema = z.object({
  userId: objectId(),
  role: z.enum(ASSIGNEE_ROLES),
  at: z.coerce.date(),
});
export type Assignee = z.infer<typeof AssigneeSchema>;

// ── Pagination (API Standards §4) ───────────────────────────────────────────

export const MAX_PAGE_SIZE = 100;

export const PaginationQuerySchema = z.object({
  page: zod3CoercedNumber().check(integer()).min(1).default(1),
  pageSize: zod3CoercedNumber().check(integer()).min(1).max(MAX_PAGE_SIZE).default(25),
  sortBy: z.string().optional(),
  sortDir: z.enum(['asc', 'desc']).default('desc'),
});
export type PaginationQuery = z.infer<typeof PaginationQuerySchema>;

export interface PageMeta {
  page: number;
  pageSize: number;
  totalItems: number;
  totalPages: number;
}

export interface Paginated<T> {
  items: T[];
  meta: PageMeta;
}

// ── Response envelope (API Standards §2) ────────────────────────────────────

/**
 * `meta` is the pagination block on lists (API Standards §4). An ACTION may carry its own typed
 * `meta` beside an unchanged `data` — how an answer grows without breaking a client that reads
 * only `data` (the ATM mail accept's refusals, `AtmMailAcceptMetaDto`). The default stays
 * `PageMeta`, so every existing reader of the envelope is untouched.
 */
export interface ApiSuccess<T, M = PageMeta> {
  success: true;
  data: T;
  meta?: M;
}

export interface ApiErrorDetail {
  field?: string;
  code: string;
  message: string;
}

export interface ApiFailure {
  success: false;
  error: {
    code: string;
    message: string;
    details?: ApiErrorDetail[];
    requestId: string;
  };
}

export type ApiEnvelope<T, M = PageMeta> = ApiSuccess<T, M> | ApiFailure;

// ── Entity references (audit, files, workflow all share this shape) ─────────

export const EntityRefSchema = z.object({
  moduleId: z.string().min(1),
  entityType: z.string().min(1),
  entityId: z.string().min(1),
});
export type EntityRef = z.infer<typeof EntityRefSchema>;

export * from './value-objects.js';
export * from './field-rules.js';
export * from './egypt-geography.js';
export * from './fold-name.js';
export * from './fold-text.js';
export * from './currency-kind.js';
