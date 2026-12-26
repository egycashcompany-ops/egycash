// «الطاقم الثابت للصراف الآلي» — the ATM standing crew's wire (module `atm`;
// docs/12-planning/atm-crew-board.md §22, §22.7.2).
//
// «/atm/crew-board عاوز اعمل منها الطاقم الثابت برضو» (ST-req) and «لا عاوزها زى الحركه كدا»
// (ST-shape): a page of its own, like Fleet's «الطقم الثابت», drawn with the ATM board's pieces —
// one branch, no date; the board shows it by itself on every day not yet saved (ST-alone). The
// owner's answers, each a rule below:
//   · ST-shifts «صباحي ومسائي» — each van has a standing main row («صباحي» or «صباحي ومسائي») and,
//     when it has one, its standing «مسائي» row: a row is (van, van slot) and nothing else (SC-2);
//   · ST-fields «كل حاجة في الصف» and ST-colour «يحفظ اللون كمان» — every field of the board's row
//     is kept, the row's colour included (SC-3); no notes (A2), and no pair token: every standing
//     row has its van, and the board's plan schema refuses a token on a row with one (SC-2).
// And since 2026-12-24 «يبقى فى اتنين طقم ثابت مش واحد» (§26): a branch has two, each a page of its own
// under its own version, told apart by `ordinal`.
//
// Derived from the board's row (`SaveAtmCrewRowSchema`), so a field the board's row gains reaches the
// standing row too; the plan rules are the board's own refinement (SC-21).
import { z } from 'zod';
import { integer, utf16Max, zod3Number } from '../common/zod-compat.js';
import { objectId, type LocalizedString } from '../common/index.js';
import { type OperationsUncodedVehicleDto } from './operations-vehicle-codes.js';
import { type AtmCrewSectorDto, type AtmCrewTypeDto } from './atm-crew-lists.js';
import { ATM_BRANCH_LINKS_MAX } from './atm-settings.js';
import type { AtmCrewPeopleSource } from './atm-departments.js';
import {
  ATM_STANDING_ORDINALS,
  SaveAtmCrewRowSchema,
  atmCrewPlanIssuesToZod,
  type AtmCrewPersonDto,
  type AtmCrewRowDto,
  type AtmStandingOrdinal,
} from './atm-crew.js';

/**
 * Which of the branch's two standing crews (§26). Absent is the first: a tab opened before there were
 * two read the first, and saves it.
 */
const ordinal = () => z.enum(ATM_STANDING_ORDINALS).default('first');

/** `GET /atm/standing-crew` — `branchId` required, as on the board; no date (SC-1). */
export const AtmStandingCrewQuerySchema = z
  .object({ branchId: objectId(), ordinal: ordinal() })
  .strict();
export type AtmStandingCrewQuery = z.infer<typeof AtmStandingCrewQuerySchema>;

/**
 * One standing row: the board's row with a van required and no pair token (SC-2), its colour kept
 * (SC-3). Strict: a `pairToken` (even null), notes or a date is refused.
 */
export const SaveAtmStandingRowSchema = SaveAtmCrewRowSchema.omit({ pairToken: true })
  .extend({ vehicleId: objectId() })
  .strict();
export type SaveAtmStandingRow = z.infer<typeof SaveAtmStandingRowSchema>;

/**
 * `POST /atm/standing-crew` — the whole page of one standing crew of one branch under its version
 * (SC-6, §22.7.3, §26): a live row of that crew on the page's vans no `id` names is deleted; the other
 * crew's are not read. `version` is the crew's head as read;
 * `filedAs` the page's, sent back: its own branch alone (`SaveAtmCrewPlanSchema`).
 * `vehicleIds` the vans the page drew (its answer's `vans`): Fleet never moves the head, so a van
 * holding standing rows that joined the branch since the read is told by it from one whose rows the
 * desk emptied — 409 stale (SC-4; code review of §22, 2026-12-09). `rowsStamp` the answer's, sent
 * back as it came: the head moves only on this page's saves, so a drawn van's rows another page
 * wrote while Fleet had the van there (moved away and back since the read) are told by it — 409
 * stale, never those rows overwritten or deleted unseen (SC-4; second code review of §22,
 * 2026-12-13). The board's own refinement: a standing row is a board row with no token, so
 * `PAIR_TAKEN` cannot arise.
 */
export const SaveAtmStandingCrewSchema = z
  .object({
    branchId: objectId(),
    ordinal: ordinal(),
    version: zod3Number().check(integer()).min(0),
    filedAs: z
      .array(objectId())
      .min(1)
      .max(ATM_BRANCH_LINKS_MAX + 1),
    vehicleIds: z.array(objectId()).max(500),
    rowsStamp: z.string().min(1).check(utf16Max(128)),
    rows: z.array(SaveAtmStandingRowSchema).max(500),
  })
  .strict()
  .superRefine(atmCrewPlanIssuesToZod);
export type SaveAtmStandingCrew = z.infer<typeof SaveAtmStandingCrewSchema>;

/** One saved standing row: the board's row, always with its van, never a pair token. */
export type AtmStandingRowDto = Omit<AtmCrewRowDto, 'vehicleId' | 'pairToken'> & {
  vehicleId: string;
};

/** One van of the standing page: every active ATM van of the branch is one (SC-4). */
export interface AtmStandingVanDto {
  vehicleId: string;
  vehicleCode: string;
  /** Named by its plate when its code names nothing (Round 32's rule). */
  uncoded: OperationsUncodedVehicleDto | null;
  /** Its standing «صباحي» or «صباحي ومسائي» row. */
  main: AtmStandingRowDto | null;
  /** Its standing «مسائي» row. */
  evening: AtmStandingRowDto | null;
}

/** `GET /atm/standing-crew` — one standing crew of one branch, no date (§22.7.5). */
export interface AtmStandingCrewDto {
  branch: { id: string; name: LocalizedString };
  /** The crew this page is (§26). */
  ordinal: AtmStandingOrdinal;
  canPlan: boolean;
  /** This crew's head on the page's branch; 0 before its first save. */
  version: number;
  /** The page's branch alone — sent back by the save. */
  filedAs: string[];
  /** Every active ATM van of the branch, in Fleet's vehicle-code order (SC-4, SC-28). */
  vans: AtmStandingVanDto[];
  /** Today's workshop, as context only — never enforced (SC-20). */
  workshopVehicleIds: string[];
  /** Vans whose code and plate both name nothing and no standing row holds — left out, counted (SC-28). */
  unidentifiedVehicles: number;
  /**
   * The live standing rows of `vans` as read — each one's id and write count, digested; sent back by
   * the save, which answers 409 stale when they differ (second code review of §22). Opaque.
   */
  rowsStamp: string;
  /** The branch's ATM crew and the seated outsiders, each with `availability: null` (SC-27). */
  people: AtmCrewPersonDto[];
  peopleSource: AtmCrewPeopleSource;
  /** As the board's: those recorded «ليس ضمن التشغيلة» (§26). */
  notInCrew: number;
  /** As the board's (`AtmCrewBoardDto`). */
  sectors: AtmCrewSectorDto[];
  directions: string[];
  shiftTypes: AtmCrewTypeDto[];
}

/** `POST /atm/standing-crew`'s answer: the page as saved, and how many rows the save wrote. */
export type AtmStandingCrewResultDto = AtmStandingCrewDto & { changedCount: number };
