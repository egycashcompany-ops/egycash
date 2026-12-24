// Marketing and Contracts — «إدارة التسويق والتعاقدات» (docs/12-planning/marketing-module-design.md):
// the client registry with its papers and its links to the three lists other modules keep, the module's
// own short lists (services, pricing areas, paper kinds), and the pricing area each bank branch is in.
// Contracts are in `marketing-contracts.ts`, their prices in `marketing-prices.ts`.
//
// Every record belongs to the whole company, and nothing is deleted: `isActive: false` retires a row,
// which keeps its name. No schema takes `code` (generated, «CL-00001») or `nameKey` (the service
// folds it), and every write schema is strict, so a stray key is refused rather than dropped.
import { z } from 'zod';
import { integer, utf16Max, zod3CoercedNumber, zod3Number } from '../common/zod-compat.js';
import { PaginationQuerySchema, booleanQuery, objectId } from '../common/index.js';
import { type LocalizedString } from '../common/localized.js';
import { MasterNameSchema } from '../common/master-name.js';
import {
  ClientKindSchema,
  ClientSourceSchema,
  type ClientKind,
  type ClientSourceKey,
} from '../platform/clients.js';
import { type ScanStatus } from '../platform/files.js';

// ── Shared field shapes ─────────────────────────────────────────────────────

const sortOrder = zod3Number().check(integer()).min(0).max(100_000);
const version = zod3Number().check(integer()).min(0);
/** The version beside a file or on a DELETE, which arrive as text. */
const textVersion = zod3CoercedNumber().check(integer()).min(0);
const search = z.string().trim().check(utf16Max(200));

/** What a duplicate refusal names (`MARKETING_DUPLICATE`'s detail `field`). */
export const MARKETING_DUPLICATE_FIELDS = ['name'] as const;
export type MarketingDuplicateField = (typeof MARKETING_DUPLICATE_FIELDS)[number];

// ── The short lists (§5.3) ──────────────────────────────────────────────────

/**
 * The line of business a service belongs to: which module's facts a price reads. Code, not a typed
 * value, since a new one needs the code that reads its facts (§4.2).
 */
export const MARKETING_SERVICE_LINES = ['cashTransport', 'atm', 'gold', 'valuables'] as const;
export const MarketingServiceLineSchema = z.enum(MARKETING_SERVICE_LINES);
export type MarketingServiceLine = z.infer<typeof MarketingServiceLineSchema>;

/** A row of any of the three lists. */
export interface MarketingListRowDto {
  id: string;
  name: LocalizedString;
  sortOrder: number;
  isActive: boolean;
  version: number;
  createdAt: string;
  updatedAt: string;
}

/** A service the company sells, «نقل الأموال»: what a contract is for and a price is of. */
export interface MarketingServiceDto extends MarketingListRowDto {
  line: MarketingServiceLine;
}
/** A pricing area «منطقة تسعير»: the smallest place any contract names, or a larger one around it. */
export interface MarketingAreaDto extends MarketingListRowDto {
  /** The larger area it sits inside (§5.3); null for none. */
  insideAreaId: string | null;
  insideAreaName: LocalizedString | null;
}
/** What a paper is: «سجل تجاري», «اتفاقية سرية». */
export type MarketingPaperKindDto = MarketingListRowDto;

const listRow = { name: MasterNameSchema, sortOrder: sortOrder.default(0) };
const listRowEdit = {
  name: MasterNameSchema.optional(),
  sortOrder: sortOrder.optional(),
  isActive: z.boolean().optional(),
  version,
};

export const CreateMarketingListRowSchema = z.object(listRow).strict();
export type CreateMarketingListRow = z.infer<typeof CreateMarketingListRowSchema>;

/** `isActive: false` retires the row. */
export const UpdateMarketingListRowSchema = z.object(listRowEdit).strict();
export type UpdateMarketingListRow = z.infer<typeof UpdateMarketingListRowSchema>;

/** The line is chosen here and never changes: no edit takes it. */
export const CreateMarketingServiceSchema = z
  .object({ ...listRow, line: MarketingServiceLineSchema })
  .strict();
export type CreateMarketingService = z.infer<typeof CreateMarketingServiceSchema>;

/** The area around it is chosen here and never changes: moving it would reprice old work. */
export const CreateMarketingAreaSchema = z
  .object({ ...listRow, insideAreaId: objectId().nullable().default(null) })
  .strict();
export type CreateMarketingArea = z.infer<typeof CreateMarketingAreaSchema>;

export const ListMarketingRowsQuerySchema = PaginationQuerySchema.extend({
  search: search.optional(),
  isActive: booleanQuery().optional(),
}).strict();
export type ListMarketingRowsQuery = z.infer<typeof ListMarketingRowsQuerySchema>;

// ── Clients (§5.1) ──────────────────────────────────────────────────────────

/** «CL-00001»: permanent, and never reused. */
export const MARKETING_CLIENT_CODE_PREFIX = 'CL';
export const MARKETING_CLIENT_CODE_DIGITS = 5;

export const formatMarketingClientCode = (seq: number): string =>
  `${MARKETING_CLIENT_CODE_PREFIX}-${String(seq).padStart(MARKETING_CLIENT_CODE_DIGITS, '0')}`;

/** The number a client's code carries, or null for a text the formatter does not write. */
export const parseMarketingClientCode = (code: string): number | null => {
  const digits = /^CL-(\d{5,})$/u.exec(code)?.[1];
  if (digits === undefined) return null;
  const seq = Number(digits);
  return Number.isSafeInteger(seq) && seq > 0 && formatMarketingClientCode(seq) === code
    ? seq
    : null;
};

/** Reality bounds each list a client holds, as a supplier's are. */
export const MARKETING_CLIENT_MAX_CONTACTS = 20;
export const MARKETING_CLIENT_MAX_PAPERS = 20;
export const MARKETING_CLIENT_MAX_LINKS = 20;

const phone = z.string().trim().check(utf16Max(30));
const email = z.string().trim().email().check(utf16Max(200));
const address = z.string().trim().check(utf16Max(500));
/** A registration number as the paper prints it; no format is imposed. */
const registryNumber = z.string().trim().min(1).check(utf16Max(50));
const notes = z.string().trim().check(utf16Max(2000));

export const MarketingClientContactSchema = z
  .object({
    name: z.string().trim().min(1).check(utf16Max(120)),
    role: z.string().trim().check(utf16Max(120)).optional(),
    phone: phone.optional(),
    email: email.optional(),
  })
  .strict();
export type MarketingClientContact = z.infer<typeof MarketingClientContactSchema>;
const contacts = z.array(MarketingClientContactSchema).max(MARKETING_CLIENT_MAX_CONTACTS);

/** A row of one of the three lists: Operations' banks, ATM's banks, Gold's companies. */
export const MarketingClientLinkSchema = z
  .object({ source: ClientSourceSchema, sourceId: objectId() })
  .strict();
export type MarketingClientLink = z.infer<typeof MarketingClientLinkSchema>;

/** `link`: the client is made from a row waiting to be linked, and tied to it in the same write. */
export const CreateMarketingClientSchema = z
  .object({
    name: MasterNameSchema,
    kind: ClientKindSchema,
    address: address.optional(),
    taxNumber: registryNumber.optional(),
    commercialRegistry: registryNumber.optional(),
    contacts: contacts.default([]),
    notes: notes.optional(),
    link: MarketingClientLinkSchema.optional(),
  })
  .strict();
export type CreateMarketingClient = z.infer<typeof CreateMarketingClientSchema>;

/** `null` clears a field; `contacts` replaces the whole list; `isActive: false` retires the client. */
export const UpdateMarketingClientSchema = z
  .object({
    name: MasterNameSchema.optional(),
    kind: ClientKindSchema.optional(),
    address: address.nullable().optional(),
    taxNumber: registryNumber.nullable().optional(),
    commercialRegistry: registryNumber.nullable().optional(),
    contacts: contacts.optional(),
    notes: notes.nullable().optional(),
    isActive: z.boolean().optional(),
    version,
  })
  .strict();
export type UpdateMarketingClient = z.infer<typeof UpdateMarketingClientSchema>;

/** `search` reads the code, both names and the two registration numbers. */
export const ListMarketingClientsQuerySchema = PaginationQuerySchema.extend({
  search: search.optional(),
  kind: ClientKindSchema.optional(),
  isActive: booleanQuery().optional(),
}).strict();
export type ListMarketingClientsQuery = z.infer<typeof ListMarketingClientsQuerySchema>;

/** A client's row in the register. */
export interface MarketingClientDto {
  id: string;
  code: string;
  name: LocalizedString;
  kind: ClientKind;
  taxNumber: string | null;
  commercialRegistry: string | null;
  /** The lists it is linked to, each once, in `CLIENT_SOURCES`' order. */
  linkedSources: ClientSourceKey[];
  isActive: boolean;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface MarketingClientContactDto {
  name: string;
  role: string | null;
  phone: string | null;
  email: string | null;
}

/**
 * How a link reads now: `linked` with its row's name; `missing` when the list answered and no longer
 * holds the row; `unavailable` when the list did not answer, which says nothing about the row.
 */
export const MARKETING_LINK_STATES = ['linked', 'missing', 'unavailable'] as const;
export type MarketingLinkState = (typeof MARKETING_LINK_STATES)[number];

export interface MarketingClientLinkDto extends MarketingClientLink {
  state: MarketingLinkState;
  /** The row's own name, and whether its list still uses it; null unless `linked`. */
  name: LocalizedString | null;
  isActive: boolean | null;
}

export interface MarketingClientPaperDto {
  /** What the paper's own read and removal name: `/clients/:id/papers/:paperId`. */
  paperId: string;
  kindId: string;
  /** The kind's name at read time; a retired kind still names itself. */
  kindName: LocalizedString | null;
  label: string;
  fileName: string;
  mime: string;
  size: number;
  addedByUserId: string;
  addedAt: string;
  /** The file's scan state, never stored. Null when the file is gone or archived. */
  scanStatus: ScanStatus | null;
}

/** A client as its page reads it. */
export interface MarketingClientDetailDto extends MarketingClientDto {
  address: string | null;
  contacts: MarketingClientContactDto[];
  notes: string | null;
  links: MarketingClientLinkDto[];
  papers: MarketingClientPaperDto[];
}

// ── A client's papers ───────────────────────────────────────────────────────

/** The file category a client's papers are filed in. */
export const MARKETING_CLIENT_PAPERS_FILE_CATEGORY = 'marketing-client-papers';
/** A phone photo of the paper, or the office scanner's PDF, each previewable in the browser. */
export const MARKETING_CLIENT_PAPER_MIMES = [
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
] as const;
export const MARKETING_CLIENT_PAPER_MAX_MB = 10;

/** The text fields sent beside the file. A paper's link is an edit of the client. */
export const AddMarketingClientPaperSchema = z
  .object({
    kindId: objectId(),
    label: z.string().trim().min(1).check(utf16Max(200)),
    version: textVersion,
  })
  .strict();
export type AddMarketingClientPaper = z.infer<typeof AddMarketingClientPaperSchema>;

/** `?version=` on the removal of a paper or a link — a DELETE carries no body. */
export const MarketingClientVersionQuerySchema = z.object({ version: textVersion }).strict();
export type MarketingClientVersionQuery = z.infer<typeof MarketingClientVersionQuerySchema>;

// ── Linking (§5.2) ──────────────────────────────────────────────────────────

export const AddMarketingClientLinkSchema = MarketingClientLinkSchema.extend({ version }).strict();
export type AddMarketingClientLink = z.infer<typeof AddMarketingClientLinkSchema>;

/** A row no client holds. */
export interface MarketingUnlinkedRowDto extends MarketingClientLink {
  name: LocalizedString;
  kind: ClientKind;
  isActive: boolean;
  /** The one client whose folded name is this row's, to offer; nothing is linked by itself. */
  suggestedClient: { id: string; code: string; name: LocalizedString; version: number } | null;
}

/** Every waiting row — the lists are short — and the lists that did not answer, by name. */
export interface MarketingUnlinkedRowsDto {
  rows: MarketingUnlinkedRowDto[];
  unavailable: ClientSourceKey[];
}

// ── Branches' areas (§5.4) ──────────────────────────────────────────────────

/** A bank of Operations' list, to choose. A client or not: a route may touch any bank. */
export interface MarketingBranchAreaBankDto {
  id: string;
  name: LocalizedString;
  isActive: boolean;
}

export const MARKETING_BRANCH_AREA_STATES = ['set', 'unset'] as const;
export const ListMarketingBranchAreasQuerySchema = PaginationQuerySchema.extend({
  /** The branch's name, its code, or its own area text. */
  search: search.optional(),
  state: z.enum(MARKETING_BRANCH_AREA_STATES).optional(),
  areaId: objectId().optional(),
}).strict();
export type ListMarketingBranchAreasQuery = z.infer<typeof ListMarketingBranchAreasQuerySchema>;

export interface MarketingBranchAreaDto {
  branchId: string;
  name: string;
  code: string;
  /** What Operations wrote as the branch's area: a hint, never a price. */
  areaText: string | null;
  isActive: boolean;
  /** The pricing area it is in; null when nobody has set one. */
  areaId: string | null;
  areaName: LocalizedString | null;
  /** The active area its text names, when it has none. Set only by a person. */
  suggestion: { id: string; name: LocalizedString } | null;
}

/** Beside the page's own block: how many of the bank's branches have no area, whatever is filtered. */
export interface MarketingBranchAreasMeta {
  unset: number;
}

/** The most branches one save changes. */
export const MARKETING_BRANCH_AREA_MAX_CHANGES = 200;

/**
 * Each branch changed, with the area the person saw and the one they chose; null is none. If any of
 * them has another area by now, nothing is saved.
 */
export const SaveMarketingBranchAreasSchema = z
  .object({
    changes: z
      .array(
        z
          .object({
            branchId: objectId(),
            seenAreaId: objectId().nullable(),
            areaId: objectId().nullable(),
          })
          .strict(),
      )
      .min(1)
      .max(MARKETING_BRANCH_AREA_MAX_CHANGES)
      .refine(
        (rows) => new Set(rows.map((row) => row.branchId.toLowerCase())).size === rows.length,
        { message: 'a branch is changed once in a save' },
      ),
  })
  .strict();
export type SaveMarketingBranchAreas = z.infer<typeof SaveMarketingBranchAreasSchema>;

export interface SaveMarketingBranchAreasResultDto {
  saved: number;
}
