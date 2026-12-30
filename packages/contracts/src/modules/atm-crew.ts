// «لوحة تشغيلة الصراف الآلي» and «القادة والأخصائيون» — the pure rules and the wire (module `atm`;
// docs/12-planning/atm-crew-board.md §8.1, §8.5–§8.7, §9.1, App. B.5).
//
// «operations/crew-board — الشاشة دى عاوز زيها بس للATM بس مع بعض التغيرات». One branch, one day.
// The owner's changes, each a rule below:
//   · B1 «القادة واحد بس و أخصائي 1 يبقى 1 بس و أخصائي 2 يبقى 1 بس» — one person per slot: each slot
//     is an id or null on the wire, never an array;
//   · B2 «وممكن احط اخصائى مكان القائد لكن العكس لا» — the leader's slot takes a leader or a
//     specialist, a specialist's slot a specialist only (`atmCrewSlotFits`); since §21 a reserve
//     («احتياطي», «خانة القائد بس») takes the leader's slot only, as a leader does. A person with no
//     role recorded reads as a specialist (D7) only on a seat he already holds — since §20 the save
//     refuses him newly placed in any slot (`NO_ROLE`);
//   · A3 / Q-shifts — a van opens as its morning row, «+» adds its evening row, or one row works
//     «صباحي ومسائي»; «ممكن حد يتكرر الصبح وبليل عادى»: morning and evening may repeat a person,
//     and a van holds at most one main row and one evening row (D6, `atmCrewPlanIssues`);
//   · A1 «القطاع» before «الاتجاه», which is a line («خط») of it — both, and «النوع», from ATM's own
//     lists (atm-crew-lists.ts); A2 «الملاحظات هنشيلها» — no notes anywhere.
//
// "Pure" means no I/O: the board's wire lives here too, so the API and the web read one shape. It
// is the first ATM contracts file to import an Operations one — the palette, the direction tidier
// and the uncoded-car DTO — the contract-level face of the documented web
// exception (§10.3): the ATM board is assembled from the CIT board's pieces.
import { z } from 'zod';
import { integer, utf16Max, validBeforeTransform, zod3Number } from '../common/zod-compat.js';
import { isYmd, objectId, type LocalizedString } from '../common/index.js';
import {
  OperationsCrewRowColourSchema,
  normalizeOperationsDirection,
  type OperationsCrewRowColourSetting,
} from './operations.js';
import { type OperationsUncodedVehicleDto } from './operations-vehicle-codes.js';
import { type AtmCrewSectorDto, type AtmCrewTypeDto } from './atm-crew-lists.js';
import { type AtmCrewDayReleaseDto } from './atm-crew-release.js';
import { ATM_BRANCH_LINKS_MAX } from './atm-settings.js';
import type { AtmCrewPeopleSource } from './atm-departments.js';

// ── The vocabularies ────────────────────────────────────────────────────────────────────────────

/** «صباحي» «مسائي» «صباحي ومسائي». */
export const ATM_CREW_SHIFTS = ['morning', 'evening', 'both'] as const;
export type AtmCrewShift = (typeof ATM_CREW_SHIFTS)[number];
/**
 * «قائد» «أخصائي» «احتياطي» — the third since §21 (the owner, 2026-12-08: «وانا احدد قائد ولا اخصائى
 * ولا احتياطى»), ATM's only: a reserve takes the leader's slot only («خانة القائد بس»).
 */
export const ATM_CREW_ROLES = ['leader', 'specialist', 'reserve'] as const;
export type AtmCrewRole = (typeof ATM_CREW_ROLES)[number];
/**
 * What «القادة والأخصائيون» records of a person: one of the three roles, or «ليس ضمن التشغيلة» (§26,
 * the owner, 2026-12-24: «عاوز يبقى فيه اوبشن رابع انه ليس ضمن التشغيله»). The fourth is no role: its
 * person is not of the crew (`inCrew: false`), so every rule that asks a role never meets it.
 */
export const ATM_CREW_ROLE_CHOICES = [...ATM_CREW_ROLES, 'notInCrew'] as const;
export type AtmCrewRoleChoice = (typeof ATM_CREW_ROLE_CHOICES)[number];
/** «القائد» «أخصائي 1» «أخصائي 2» — one person each (B1). */
export const ATM_CREW_SLOTS = ['leader', 'specialist1', 'specialist2'] as const;
export type AtmCrewSlot = (typeof ATM_CREW_SLOTS)[number];
/** A van's two rows of a day: its main row (morning or both) and its evening row (X-7). */
export const ATM_CREW_VAN_SLOTS = ['main', 'evening'] as const;
export type AtmCrewVanSlot = (typeof ATM_CREW_VAN_SLOTS)[number];
/**
 * «الطاقم الأول» «الطاقم الثاني» — a branch's two standing crews (§26, the owner, 2026-12-24: «يبقى فى
 * اتنين طقم ثابت مش واحد»). The first is the one an unsaved day shows by itself (SC-8); either is
 * loaded by the board's button.
 */
export const ATM_STANDING_ORDINALS = ['first', 'second'] as const;
export type AtmStandingOrdinal = (typeof ATM_STANDING_ORDINALS)[number];

/**
 * D10 — what the two words mean, on the Cairo wall clock: ATM's own two shift windows, the leader
 * cascade's 06:00–16:00 / 16:00–06:00 (`UpdateAtmReplenishmentSchema`, atm.ts;
 * apps/api/src/modules/atm/shared/cairo-time.ts).
 */
export const ATM_CREW_SHIFT_WINDOWS = {
  morning: ['06:00', '16:00'],
  evening: ['16:00', '06:00'],
} as const;

/**
 * A day that exists — '2026-02-30' and '2026-2-3' refused: `isYmd`, the pattern and a Date.UTC
 * round-trip (common/cairo-date.ts). ATM keys days as strings (DA-1).
 */
export const CrewDate: z.ZodType<string> = z
  .string()
  .refine(isYmd, { message: 'must be a real YYYY-MM-DD date' });

// ── The rules (App. B.5) ────────────────────────────────────────────────────────────────────────

/**
 * D7 — a person with no role recorded is a specialist. Since §20 (the owner, 2026-12-06: «هيعلم على
 * الناس بس اللى عنده ان يكون قائد او اخصائى») that answer is only for somebody ALREADY seated: the
 * board's pools offer nobody unrecorded, and the save newly seats nobody unrecorded (`NO_ROLE`).
 */
export const atmCrewRoleOf = (recorded: AtmCrewRole | null | undefined): AtmCrewRole =>
  recorded ?? 'specialist';

/**
 * B2 — the leader's slot takes any of the three roles (a leader, a specialist, a reserve); a
 * specialist's slot, a specialist only — so a reserve, like a leader, fits «القائد» alone (§21).
 */
export const atmCrewSlotFits = (role: AtmCrewRole, slot: AtmCrewSlot): boolean =>
  slot === 'leader' || role === 'specialist';

/** The shifts a row works: «صباحي ومسائي» works both. */
export const atmShiftCovers = (shift: AtmCrewShift): readonly ('morning' | 'evening')[] =>
  shift === 'both' ? ['morning', 'evening'] : [shift];

/** Do two rows' shifts share a covered shift? morning–evening do not; every other pair does. */
export const atmShiftsClash = (a: AtmCrewShift, b: AtmCrewShift): boolean =>
  atmShiftCovers(a).some((s) => atmShiftCovers(b).includes(s));

/** A row's place on its van: morning and «صباحي ومسائي» are the van's main row (X-7). */
export const atmVanSlotOf = (shift: AtmCrewShift): AtmCrewVanSlot =>
  shift === 'evening' ? 'evening' : 'main';

// ── The save (§8.7) ─────────────────────────────────────────────────────────────────────────────

const slot = () => objectId().nullable();

/**
 * A pair token (rev 5, the owner 2026-12-08: «لما بتكون صف من غير عربيه … خليه عادى يبقى فيه + ولما
 * احط العربيه تتحطلهم فيهم الاتنين»): what ties a «صباحي» row without a van to the «مسائي» row «+»
 * added for it, as a van ties its own two rows. Minted by the browser — 32 lowercase hex digits —
 * and opaque to the server.
 */
export const ATM_CREW_PAIR_TOKEN = /^[0-9a-f]{32}$/;

/** One row of the board's plan for the day. No `notes` (A2): the schema is strict. */
export const SaveAtmCrewRowSchema = z
  .object({
    /** A saved row of this board and date; absent → a new row. */
    id: objectId().optional(),
    /** Null — a row without a van. */
    vehicleId: objectId().nullable(),
    shift: z.enum(ATM_CREW_SHIFTS),
    /** «القطاع» → atm_crew_sectors. */
    sectorId: objectId().nullable(),
    /**
     * «الاتجاه» — tidied as the CIT board tidies it. A line of the row's sector, by its name, once the
     * sector has lines; else the CIT store rule (atm-crew-lists.md §5.4).
     */
    direction: z
      .string()
      .min(1)
      .check(validBeforeTransform())
      .transform(normalizeOperationsDirection)
      .nullable(),
    /** «التوقيت» — free text, as on the CIT board. */
    plannedTime: z.string().min(1).check(utf16Max(40)).nullable(),
    /** «النوع» → atm_crew_types. */
    shiftTypeId: objectId().nullable(),
    /**
     * The colour picked on the row — any shift, an evening row's too — or null for none: «عاوز
     * انا اللى احدد اللون … او محطش الوان خالص» (the owner, 2026-12-08, lifting DA-10).
     */
    rowColour: OperationsCrewRowColourSchema.nullable(),
    leaderEmployeeId: slot(),
    specialist1EmployeeId: slot(),
    specialist2EmployeeId: slot(),
    /**
     * The row's pair token (`ATM_CREW_PAIR_TOKEN`), on a row without a van only; null for none.
     * Absent → a saved row keeps the token it has while its shift is unchanged, a new row has none:
     * a tab opened before rev 5 sends no token. Such a tab still leaves out a pair's blank «صباحي»
     * row (it is no content there), and the whole-day save deletes it: reload open tabs.
     */
    pairToken: z.string().regex(ATM_CREW_PAIR_TOKEN).nullable().optional(),
  })
  .strict();
export type SaveAtmCrewRow = z.infer<typeof SaveAtmCrewRowSchema>;

export type AtmCrewPlanIssueCode =
  | 'DUPLICATE_ROW_ID'
  | 'SAME_PERSON_IN_ROW'
  | 'VAN_SHIFT_TAKEN'
  | 'PAIR_TAKEN'
  | 'PERSON_SHIFT_TAKEN';
export interface AtmCrewPlanIssue {
  path: ['rows', number, string];
  code: AtmCrewPlanIssueCode;
}

/** The three slots of a row, as the wire names them. */
export const ATM_CREW_SLOT_FIELDS = [
  'leaderEmployeeId',
  'specialist1EmployeeId',
  'specialist2EmployeeId',
] as const;
export type AtmCrewSlotField = (typeof ATM_CREW_SLOT_FIELDS)[number];
/** Each slot's field on the wire. */
export const ATM_CREW_SLOT_FIELD: Readonly<Record<AtmCrewSlot, AtmCrewSlotField>> = {
  leader: 'leaderEmployeeId',
  specialist1: 'specialist1EmployeeId',
  specialist2: 'specialist2EmployeeId',
};

/**
 * §8.1 — every issue of a plan, in this order: a saved row named twice, one person in two slots of
 * a row, a van's two clashing rows (D6's van half), a pair token on a row with a van or on two
 * clashing rows (rev 5: a pair is one «صباحي» row and one «مسائي» row, neither with a van), one
 * person in two clashing rows (D6's person half). An evening row takes a colour like any other (the
 * owner, 2026-12-08, lifting DA-10). A clash names the LATER row (or slot). The plan schema's
 * `superRefine` and the web's pre-save check run this one function. Ids are compared as the server
 * stores them — lowercased: `objectId()` takes capitals, and the save lowercases every id after this
 * check, so one id spelled in two cases is one row, one van, one person. A pair token is compared as
 * the browser minted it (lowercase only, `ATM_CREW_PAIR_TOKEN`).
 */
export const atmCrewPlanIssues = (rows: readonly SaveAtmCrewRow[]): AtmCrewPlanIssue[] => {
  const issues: AtmCrewPlanIssue[] = [];
  const add = (i: number, field: string, code: AtmCrewPlanIssueCode): void => {
    issues.push({ path: ['rows', i, field], code });
  };
  const same = (id: string | null): string | null => (id === null ? null : id.toLowerCase());
  const ids = new Set<string>();
  rows.forEach((row, i) => {
    if (row.id === undefined) return;
    const id = row.id.toLowerCase();
    if (ids.has(id)) add(i, 'id', 'DUPLICATE_ROW_ID');
    ids.add(id);
  });
  rows.forEach((row, i) => {
    const inRow = new Set<string>();
    for (const field of ATM_CREW_SLOT_FIELDS) {
      const person = same(row[field]);
      if (person === null) continue;
      if (inRow.has(person)) add(i, field, 'SAME_PERSON_IN_ROW');
      inRow.add(person);
    }
  });
  rows.forEach((row, i) => {
    const van = same(row.vehicleId);
    if (van === null) return;
    const earlier = rows.slice(0, i);
    if (earlier.some((r) => same(r.vehicleId) === van && atmShiftsClash(r.shift, row.shift))) {
      add(i, 'shift', 'VAN_SHIFT_TAKEN');
    }
  });
  rows.forEach((row, i) => {
    const pair = row.pairToken ?? null;
    if (pair === null) return;
    const earlier = rows.slice(0, i);
    if (
      row.vehicleId !== null ||
      earlier.some(
        (r) =>
          r.vehicleId === null &&
          (r.pairToken ?? null) === pair &&
          atmShiftsClash(r.shift, row.shift),
      )
    ) {
      add(i, 'pairToken', 'PAIR_TAKEN');
    }
  });
  rows.forEach((row, i) => {
    const earlier = rows.slice(0, i).filter((r) => atmShiftsClash(r.shift, row.shift));
    for (const field of ATM_CREW_SLOT_FIELDS) {
      const person = same(row[field]);
      if (
        person !== null &&
        earlier.some((r) => ATM_CREW_SLOT_FIELDS.some((f) => same(r[f]) === person))
      ) {
        add(i, field, 'PERSON_SHIFT_TAKEN');
      }
    }
  });
  return issues;
};

/**
 * The plan schema's `superRefine`. The validation edge reports a custom issue's code as `CUSTOM`
 * (apps/api/src/infrastructure/http/validate.ts), so the plan code travels in `message` — ATM's
 * convention (apps/web/src/modules/atm/lib/map-errors.ts); the field is `body.` + the path.
 */
export const atmCrewPlanIssuesToZod = (
  body: { rows: readonly SaveAtmCrewRow[] },
  ctx: z.RefinementCtx,
): void => {
  for (const issue of atmCrewPlanIssues(body.rows)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: issue.path, message: issue.code });
  }
};

/**
 * `POST /atm/crew-board` — the whole day of one branch (§8.7). The rows are the board's plan for the
 * date: a saved row no `id` names is deleted. `version` is the board branch's day head as read;
 * `filedAs` is the board's, sent back: its own branch alone. A page read before 2026-12-22, when
 * ATM's branch links still joined two branches on one board, sends both and is answered 409 stale.
 */
export const SaveAtmCrewPlanSchema = z
  .object({
    branchId: objectId(),
    date: CrewDate,
    version: zod3Number().check(integer()).min(0),
    /** The board's `filedAs`, sent back (§8.7 step 1). */
    filedAs: z
      .array(objectId())
      .min(1)
      .max(ATM_BRANCH_LINKS_MAX + 1),
    rows: z.array(SaveAtmCrewRowSchema).max(500),
  })
  .strict()
  .superRefine(atmCrewPlanIssuesToZod);
export type SaveAtmCrewPlan = z.infer<typeof SaveAtmCrewPlanSchema>;

// ── The reads (§8.5, §8.6, §9.1) ────────────────────────────────────────────────────────────────

/** `GET /atm/crew-board` — `branchId` required: the page sends the address's or the context's. */
export const AtmCrewBoardQuerySchema = z
  .object({ date: CrewDate.optional(), branchId: objectId() })
  .strict();
export type AtmCrewBoardQuery = z.infer<typeof AtmCrewBoardQuerySchema>;

/**
 * `GET /atm/crew-board/standing` — the day is named: it is the one on the screen. `ordinal` absent is
 * the first, the only one a tab opened before there were two asks for.
 */
export const AtmCrewStandingQuerySchema = z
  .object({
    date: CrewDate,
    branchId: objectId(),
    ordinal: z.enum(ATM_STANDING_ORDINALS).default('first'),
  })
  .strict();
export type AtmCrewStandingQuery = z.infer<typeof AtmCrewStandingQuerySchema>;

/** `GET /atm/crew-roles` — `branchId` required, as on the board. */
export const AtmCrewRolesQuerySchema = z.object({ branchId: objectId() }).strict();
export type AtmCrewRolesQuery = z.infer<typeof AtmCrewRolesQuerySchema>;

/** `PUT /atm/crew-roles/:employeeId` — B3 «وعاوز شاشة اقدر احدد برضو هو اخصائى ولا قائد». */
export const SetAtmCrewRoleSchema = z
  .object({ branchId: objectId(), role: z.enum(ATM_CREW_ROLE_CHOICES) })
  .strict();
export type SetAtmCrewRole = z.infer<typeof SetAtmCrewRoleSchema>;

/** «اسم الشهرة» — how long one may be: a name people are called by, not HR's four-part one. */
export const ATM_CREW_NICKNAME_MAX = 60;

/**
 * «اسم الشهرة» as it is recorded: the invisible marks a paste brings dropped, one space between its words,
 * none around it (`normalizeOperationsDirection`), and nothing left is no nickname (null). The roles page
 * asks this before it saves, so what it compares is what is stored.
 */
export const tidyAtmCrewNickname = (typed: string): string | null => {
  const tidied = normalizeOperationsDirection(typed);
  return tidied === '' ? null : tidied;
};

/**
 * `PUT /atm/crew-roles/:employeeId/nickname` — §27, the owner, 2026-12-30: «عاوز اضيف بعد الاسم nice name
 * اقدر اعمل سيرش به فى التشغيلة او الصيانات او التغذية يعتبر فى الatm كله». Null, or nothing but spaces,
 * takes it back. Two people may be called by one nickname.
 */
export const SetAtmCrewNicknameSchema = z
  .object({
    branchId: objectId(),
    nickname: z
      .string()
      .check(utf16Max(ATM_CREW_NICKNAME_MAX))
      .regex(/^[^\p{Cc}]*$/u)
      .check(validBeforeTransform())
      .transform(tidyAtmCrewNickname)
      .nullable(),
  })
  .strict();
export type SetAtmCrewNickname = z.infer<typeof SetAtmCrewNicknameSchema>;

/** `GET /atm/crew-board/context` — the branches the board and the roles screen may be read for. */
export interface AtmCrewContextDto {
  /** In the top bar's order, named as the top bar names them. */
  branches: { id: string; name: LocalizedString; canPlan: boolean }[];
  /**
   * Where the page opens when the address names no offered branch (`branchChoices`, §19): the top
   * bar's branch when it is offered, else the caller's own HR branch when it is offered, else the FIRST of `branches` (the first entry «الفرع» lists) — so the page opens
   * with data at once, and «الفرع» switches among several. Null only when `branches` is empty. Never
   * a security fact: the server checks every read and save against the caller's grants.
   */
  defaultBranchId: string | null;
}

/** One saved row of the board. */
export interface AtmCrewRowDto {
  id: string;
  vehicleId: string | null;
  shift: AtmCrewShift;
  sectorId: string | null;
  direction: string | null;
  plannedTime: string | null;
  shiftTypeId: string | null;
  rowColour: OperationsCrewRowColourSetting | null;
  leaderEmployeeId: string | null;
  specialist1EmployeeId: string | null;
  specialist2EmployeeId: string | null;
  /** A row without a van: the token tying it to its other shift's row (rev 5), or null. */
  pairToken: string | null;
  /** ISO instant — the van-less rows' creation order (DA-24). */
  createdAt: string;
}

/** One van of the board: a roster van, or a van a saved row holds (§8.6 step 4). */
export interface AtmCrewVanDto {
  vehicleId: string;
  vehicleCode: string;
  /** Named by its plate when its code names nothing (Round 32's rule). */
  uncoded: OperationsUncodedVehicleDto | null;
  /** Fleet has a duty row («تعيين السيارات») for it that day. */
  onRoster: boolean;
  /** Fleet's drivers that day, by name only (as on the CIT board). */
  drivers: { employeeId: string; fullNameAr: string | null }[];
  /** False → «لم تعد سيارة صراف آلي في هذا الفرع» (DA-14): shown, kept, never offered. */
  isAtmVan: boolean;
  /** Its saved morning or «صباحي ومسائي» row. */
  main: AtmCrewRowDto | null;
  evening: AtmCrewRowDto | null;
}

/** A van a van-less row may take: the branch's ATM vans no row of the board holds. */
export interface AtmCrewFreeVanDto {
  vehicleId: string;
  vehicleCode: string;
  uncoded: OperationsUncodedVehicleDto | null;
  inWorkshop: boolean;
}

/** A person of the board: the branch's ATM crew, and anybody seated on its rows. */
export interface AtmCrewPersonDto {
  employeeId: string;
  code: string;
  fullNameAr: string;
  /** «اسم الشهرة» (§27), or null: what the crew screens' searches find beside the name and the code. */
  nickname: string | null;
  status: string;
  jobTitle: { id: string; name: LocalizedString } | null;
  phone: string | null;
  branchId: string | null;
  /** «قائد», «أخصائي» or (§21) «احتياطي» — as recorded, or D7's specialist when none is. */
  role: AtmCrewRole;
  /**
   * False — no role set yet on «القادة والأخصائيون»: on neither of the board's pools, and refused
   * newly seated (`NO_ROLE`, §20); somebody already seated reads as a specialist (D7).
   */
  roleRecorded: boolean;
  /**
   * False — seated on a row of the day but not of the branch's ATM crew: HR moved them (DA-14), or
   * «القادة والأخصائيون» says «ليس ضمن التشغيلة» (§26).
   */
  inCrew: boolean;
  availability: 'absent' | 'onLeave' | null;
}

/** `GET /atm/crew-board` — one branch, one day (§8.6). */
export interface AtmCrewBoardDto {
  /** 'YYYY-MM-DD' — the Cairo day (DA-1). */
  date: string;
  /** ISO midnight UTC of Cairo today — what the web's `isCrewRecord` reads. */
  today: string;
  past: boolean;
  branch: { id: string; name: LocalizedString };
  canPlan: boolean;
  /** The board branch's day head; 0 before its first save. */
  version: number;
  /** The board's branch alone (atm-crew-lists.md CL-1) — sent back by the save (§8.7 step 1). */
  filedAs: string[];
  vans: AtmCrewVanDto[];
  vehiclelessRows: AtmCrewRowDto[];
  freeVans: AtmCrewFreeVanDto[];
  workshopVehicleIds: string[];
  /** Free ATM vans whose code and plate both name nothing — left out of `freeVans`, counted. */
  unidentifiedVehicles: number;
  people: AtmCrewPersonDto[];
  peopleSource: AtmCrewPeopleSource;
  /** How many of HR's ATM people of the branch are recorded «ليس ضمن التشغيلة» (§26). */
  notInCrew: number;
  /** The sectors offered on this board, each with its lines, then any other a row holds. */
  sectors: AtmCrewSectorDto[];
  /** «المناطق» — what «الاتجاه» offers on a row whose sector has no lines (CL-6). */
  directions: string[];
  shiftTypes: AtmCrewTypeDto[];
  /**
   * SC-9 — the standing crew «الطاقم الثابت» projected onto a day the board never
   * saved (§22.6): computed on each read, never written. Null on a saved day — even emptied —
   * and when no standing row holds a van of the branch.
   */
  projection: AtmCrewProjectionDto | null;
  /** §25 — the branch's «وقت نزول التشغيلة», and what it means for this day. */
  release: AtmCrewDayReleaseDto;
}

/** `POST /atm/crew-board`'s answer: the board as saved, and how many rows the save wrote. */
export type AtmCrewPlanResultDto = AtmCrewBoardDto & { changedCount: number };

// ── The standing crew on an unsaved day (docs/12-planning/atm-crew-board.md §22.6, §22.7.2) ─────
//
// «يظهر لوحده زي الحركة» (ST-alone): on a day the branch's board never saved, the read answers the
// standing crew «الطاقم الثابت» projected onto that day — cut by the day's facts with the save's own
// checks, computed on each read and never written (SC-9). The types live here, beside the board's
// own, so this file imports nothing new.

/** A standing row as the day allows it: no saved id, always a van, the colour carried (SC-3), no pair token (SC-2). */
export type AtmCrewProjectedRowDto = Omit<
  AtmCrewRowDto,
  'id' | 'vehicleId' | 'pairToken' | 'createdAt'
> & { vehicleId: string };

/** What the projection may leave off: a whole row, a seat, or a field (§22.6.2). */
export const ATM_STANDING_LEFT_OFF_WHAT = [
  'row',
  ...ATM_CREW_SLOT_FIELDS,
  'sectorId',
  'shiftTypeId',
  'direction',
] as const;
export type AtmStandingLeftOffWhat = (typeof ATM_STANDING_LEFT_OFF_WHAT)[number];

/**
 * Why it was left off — the save's own detail codes (`ATM_CREW_VEHICLE_REFUSED`, `…_TAKEN`,
 * `…_PERSON_REFUSED`, the catalogs', the direction's) and the plan issue codes (§22.6.2).
 */
export type AtmStandingLeftOffCode =
  | 'IN_WORKSHOP'
  | 'TAKEN'
  | 'NOT_ACTIVE'
  | 'NOT_CREW'
  | 'EXITED'
  | 'ABSENT'
  | 'ON_LEAVE'
  | 'NO_ROLE'
  | 'WRONG_SLOT'
  | 'RESERVE_SLOT'
  | 'TOO_SMALL'
  | 'TOO_BIG'
  | 'NOT_A_LINE'
  | 'SAME_PERSON_IN_ROW'
  | 'PERSON_SHIFT_TAKEN'
  | 'VAN_SHIFT_TAKEN';

/** One thing of the standing crew not carried onto the day, counted and said (SC-12, §22.9.2). */
export interface AtmCrewLeftOffDto {
  vehicleId: string;
  vehicleCode: string;
  vanSlot: AtmCrewVanSlot;
  /** The standing row's shift — for «{{van}} ({{shift}})». */
  shift: AtmCrewShift;
  what: AtmStandingLeftOffWhat;
  code: AtmStandingLeftOffCode;
  /** The person a seat's entry names, else null. */
  employeeId: string | null;
}

/** The standing crew projected onto an unsaved day (SC-9). */
export interface AtmCrewProjectionDto {
  rows: AtmCrewProjectedRowDto[];
  leftOff: AtmCrewLeftOffDto[];
}

/**
 * `GET /atm/crew-board/standing` — «تحميل الطاقم الثابت» (2026-12-23): one of the branch's two standing
 * crews as that day allows it, whether the day was saved or not. A read: the desk lays it over its
 * draft, and nothing is written until «حفظ».
 */
export interface AtmCrewStandingDto {
  date: string;
  /** The crew asked for (§26). */
  ordinal: AtmStandingOrdinal;
  /** Null: no row of that crew holds a van of the branch. */
  projection: AtmCrewProjectionDto | null;
  /**
   * The rows of the branch's OTHER standing crew as that day allows them (§26): a van of the draft
   * that holds exactly these is that crew's, put there by nobody's hand, and gives way.
   */
  other: AtmCrewProjectedRowDto[];
  /** The vans `projection.rows` and `other` hold, as the board answers them (no saved row on them). */
  vans: AtmCrewVanDto[];
  /** Everybody the rows of the crew asked for seat, with that day's availability. */
  people: AtmCrewPersonDto[];
}

/** One person of «القادة والأخصائيون». */
export interface AtmCrewRolePersonDto {
  employeeId: string;
  code: string;
  fullNameAr: string;
  /** «اسم الشهرة» (§27), or null while none is recorded. */
  nickname: string | null;
  jobTitle: { id: string; name: LocalizedString } | null;
  /** «ليس ضمن التشغيلة» is one of the four (§26); with none recorded, D7's specialist. */
  role: AtmCrewRoleChoice;
  roleRecorded: boolean;
}

/** `GET /atm/crew-roles` — every ATM person of the branch (§9.1). */
export interface AtmCrewRolesDto {
  branch: { id: string; name: LocalizedString };
  canPlan: boolean;
  peopleSource: AtmCrewPeopleSource;
  people: AtmCrewRolePersonDto[];
}
