// «القطاعات والخطوط» — ATM's own sectors, the lines inside them, and the types its crews work under
// (module `atm`; docs/12-planning/atm-crew-lists.md).
//
// The owner, 2026-12-22: «عاوز بيدج اقدر اعدل او اضيف او الغى تفعيل قطاع او اتجاه او النوع … وعاوز اقدر
// اعمل قطاع واضيف جوا القطاع كذا خط عشان لما افتح ل ناس الفروع كل واحد وفرعه … دا كله خاص بتشغيلة
// الatm». So:
//   · a sector belongs to a branch, and holds lines («خطوط»); a row's «الاتجاه» is one of them (CL-5);
//   · a sector copied from the list every branch shared has no branch until someone gives it one: it
//     is offered on every branch, and can hold no line (CL-4);
//   · nothing is deleted: a stopped sector, line or type is offered to no row, and a saved row that
//     holds it keeps it (CL-7).
import { z } from 'zod';
import { integer, partialKeepAbsent, utf16Max, zod3Number } from '../common/zod-compat.js';
import { objectId, type LocalizedString } from '../common/index.js';
import {
  CreateOperationsShiftTypeSchema,
  OPERATIONS_DIRECTION_MAX_LENGTH,
  UpdateOperationsShiftTypeSchema,
  foldOperationsAreaName,
  normalizeOperationsDirection,
  type OperationsShiftTypeDto,
} from './operations.js';

/** Lines added in one go: one pasted column of a workbook. */
export const ATM_CREW_LINES_PER_ADD = 200;

/**
 * What tells two lines of a sector apart: the name folded as «المناطق» are (spelling marks, «ة»/«ه»,
 * «ى»/«ي», «ال», punctuation), less a leading «خط» — «خط زايد» and «زايد» are one line. Empty for a
 * text that names nothing.
 */
export const atmLineKey = (name: string): string => {
  const folded = foldOperationsAreaName(name);
  return folded.startsWith('خط ') ? folded.slice('خط '.length) : folded;
};

const tidy = (value: string): string => normalizeOperationsDirection(value);
const names = (value: string): boolean => atmLineKey(value) !== '';

/** A name as a row will send it back: tidied, naming something, within the direction's ceiling. */
const lineName = () =>
  z
    .string()
    .overwrite(tidy)
    .min(1)
    .check(utf16Max(OPERATIONS_DIRECTION_MAX_LENGTH))
    .refine(names, { message: 'a line names at least one letter or digit' });

// ── The page (`GET /atm/crew-lists`) ────────────────────────────────────────────────────────────

export interface AtmCrewListsLineDto {
  id: string;
  name: string;
  isActive: boolean;
  version: number;
}

export interface AtmCrewListsSectorDto {
  id: string;
  /** Null — copied from the shared list and not yet given a branch: offered on every branch. */
  branchId: string | null;
  name: string;
  nameEn: string | null;
  isActive: boolean;
  version: number;
  /** In their order, stopped ones included. */
  lines: AtmCrewListsLineDto[];
}

/**
 * «النوع» — ATM's own list. The fields are the cash-transfer types', whose picker and colours the ATM
 * board draws with; the list is not theirs (L-7).
 */
export type AtmCrewTypeDto = OperationsShiftTypeDto;

export interface AtmCrewListsDto {
  /** The branches the caller reads, in the top bar's order. */
  branches: { id: string; name: LocalizedString; canManage: boolean }[];
  /** Their sectors and those with no branch, in their order, stopped ones included. */
  sectors: AtmCrewListsSectorDto[];
  /** In their order, stopped ones included. */
  types: AtmCrewTypeDto[];
  /** May he change what is the whole company's: the types, and a sector with no branch? */
  canManageCompany: boolean;
}

// ── The board's and the standing page's own view ────────────────────────────────────────────────

/** A line of a sector as the boards offer it. */
export interface AtmCrewLineDto {
  id: string;
  name: string;
  isActive: boolean;
  /** The keys (`atmLineKey`) of the names it had: a row that still says one means this line. */
  formerKeys: string[];
}

/** A sector as one branch's board knows it. */
export interface AtmCrewSectorDto {
  id: string;
  name: string;
  nameEn: string | null;
  /** Offered on this board: an active sector of its branch, or one with no branch. */
  isActive: boolean;
  /** None: its rows' «الاتجاه» is an area or typed, as before there were lines (CL-6). */
  lines: AtmCrewLineDto[];
}

// ── The writes ──────────────────────────────────────────────────────────────────────────────────

const sectorName = () => z.string().trim().min(1).check(utf16Max(60));
const version = () => zod3Number().check(integer()).min(0);
const lineNames = () => z.array(lineName()).min(1).max(ATM_CREW_LINES_PER_ADD);
const orderOf = (what: string) =>
  z
    .object({
      ids: z
        .array(objectId())
        .min(1)
        .max(1000)
        .refine((ids) => new Set(ids.map((id) => id.toLowerCase())).size === ids.length, {
          message: `A ${what} is listed twice`,
        }),
    })
    .strict();

const sectorCore = {
  branchId: objectId(),
  name: sectorName(),
  nameEn: sectorName().nullable().default(null),
};

/** `POST /atm/crew-lists/sectors` → 201, with its first lines when given. A taken name → 409. */
export const CreateAtmCrewSectorSchema = z
  .object({ ...sectorCore, lines: lineNames().optional() })
  .strict();
export type CreateAtmCrewSector = z.infer<typeof CreateAtmCrewSectorSchema>;

/** `PATCH /atm/crew-lists/sectors/:id` — a branch once given may be changed, never taken away. */
export const UpdateAtmCrewSectorSchema = partialKeepAbsent(z.object(sectorCore))
  .extend({ isActive: z.boolean().optional(), version: version() })
  .strict();
export type UpdateAtmCrewSector = z.infer<typeof UpdateAtmCrewSectorSchema>;

/**
 * `PUT /atm/crew-lists/sectors/order` → 204 — the sectors named share out the places they already
 * hold, in the order given; no other sector is written.
 */
export const OrderAtmCrewSectorsSchema = orderOf('sector');
export type OrderAtmCrewSectors = z.infer<typeof OrderAtmCrewSectorsSchema>;

/** `POST /atm/crew-lists/sectors/:id/lines` — a pasted column: one name per line. */
export const AddAtmCrewLinesSchema = z.object({ names: lineNames() }).strict();
export type AddAtmCrewLines = z.infer<typeof AddAtmCrewLinesSchema>;

/** What an add did: a name the sector already holds, or repeated in the paste, is skipped and said. */
export interface AddAtmCrewLinesResultDto {
  added: string[];
  skipped: string[];
}

/** `PATCH /atm/crew-lists/lines/:id`. */
export const UpdateAtmCrewLineSchema = z
  .object({
    name: lineName().optional(),
    isActive: z.boolean().optional(),
    version: version(),
  })
  .strict();
export type UpdateAtmCrewLine = z.infer<typeof UpdateAtmCrewLineSchema>;

/** `PUT /atm/crew-lists/sectors/:id/lines/order` → 204 — the lines named, as the sectors' order. */
export const OrderAtmCrewLinesSchema = orderOf('line');
export type OrderAtmCrewLines = z.infer<typeof OrderAtmCrewLinesSchema>;

/** `POST`, `PATCH …/:id` and `PUT …/order` of `/atm/crew-lists/types` — the shift types' shapes. */
export const CreateAtmCrewTypeSchema = CreateOperationsShiftTypeSchema.omit({ sortOrder: true });
export type CreateAtmCrewType = z.infer<typeof CreateAtmCrewTypeSchema>;
export const UpdateAtmCrewTypeSchema = UpdateOperationsShiftTypeSchema.omit({ sortOrder: true });
export type UpdateAtmCrewType = z.infer<typeof UpdateAtmCrewTypeSchema>;
export const OrderAtmCrewTypesSchema = orderOf('type');
export type OrderAtmCrewTypes = z.infer<typeof OrderAtmCrewTypesSchema>;
