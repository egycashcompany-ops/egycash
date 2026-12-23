// The ATM crew save's checks, PURE — steps 3–6 and 9 of `plan()` (docs/12-planning/atm-crew-board.md
// §8.7) over facts the service reads and passes in. Each answers the details of one refusal; the
// service throws them, so every refusal writes nothing.
//
// "NEWLY PLACED" is the rule's whole reach, as on the CIT board (Round 24's "a van already held
// stays"): a van a new row brings, or a van a saved row did not hold; a person in a slot the saved
// row did not hold him in, or any person of a new row. What a saved row already holds where it is
// stays — a leader (or, §21, a reserve) kept in a specialist slot after his role changed (§10.10), a
// person kept who is away today (DA-17), a van no longer an ATM van of the branch (DA-14), an
// archived sector or type.
//
// Ids arrive lowercased (the service's job): a saved row's ids are `String(ObjectId)`.
//
// The seam (§22.6.1, S14.3): each check has a structured CORE (`vanRefusals`, `personRefusals`,
// `catalogRefusals`, `takenElsewhere`) answering `AtmCheckRefusal`s, and the `…Details` function the
// save calls is that core formatted by `asDetail` — unchanged on the wire. The standing crew's
// projection onto an unsaved day (standing-crew/standing-projection.ts) reads the cores, so it asks
// the save's own questions and never parses a path.
import {
  ATM_CREW_SLOT_FIELDS,
  atmCrewSlotFits,
  atmShiftsClash,
  atmVanSlotOf,
  type ApiErrorDetail,
  type AtmCrewRole,
  type AtmCrewShift,
  type AtmCrewSlot,
  type AtmCrewSlotField,
  type OperationsCrewAvailability,
  type SaveAtmCrewRow,
} from '@ecms/contracts';

/** A saved row of the date, as the checks read it. */
export interface AtmSavedRow {
  id: string;
  vehicleId: string | null;
  shift: AtmCrewShift;
  sectorId: string | null;
  shiftTypeId: string | null;
  leaderEmployeeId: string | null;
  specialist1EmployeeId: string | null;
  specialist2EmployeeId: string | null;
}

/** One refusal of a check, before it is worded for the wire. */
export interface AtmCheckRefusal {
  /** The row's place in the `rows` the check was given. */
  index: number;
  field: 'vehicleId' | AtmCrewSlotField | 'sectorId' | 'shiftTypeId';
  /** The detail code. */
  code: string;
  /** A van's code (or its id when Fleet does not know it), an employee id, a catalog id. */
  message: string;
}

/** A refusal as the save sends it: `body.rows.<i>.<field>`. */
export const asDetail = (refusal: AtmCheckRefusal): ApiErrorDetail => ({
  field: `body.rows.${refusal.index}.${refusal.field}`,
  code: refusal.code,
  message: refusal.message,
});

const SLOT_OF: Readonly<Record<AtmCrewSlotField, AtmCrewSlot>> = {
  leaderEmployeeId: 'leader',
  specialist1EmployeeId: 'specialist1',
  specialist2EmployeeId: 'specialist2',
};

/** Everybody a row seats. */
const seatsOf = (row: Pick<SaveAtmCrewRow, AtmCrewSlotField>): string[] =>
  ATM_CREW_SLOT_FIELDS.map((field) => row[field]).filter((id): id is string => id !== null);

const savedOf = (
  row: SaveAtmCrewRow,
  saved: ReadonlyMap<string, AtmSavedRow>,
): AtmSavedRow | undefined => (row.id === undefined ? undefined : saved.get(row.id));

/** Step 3 — every `id` names a live row of the board (400 `UNKNOWN_ROW`). */
export const unknownRowDetails = (
  rows: readonly SaveAtmCrewRow[],
  saved: ReadonlyMap<string, AtmSavedRow>,
): ApiErrorDetail[] =>
  rows.flatMap((row, i) =>
    row.id === undefined || saved.has(row.id)
      ? []
      : [{ field: `body.rows.${i}.id`, code: 'UNKNOWN_ROW', message: row.id }],
  );

export interface PlacedVan {
  index: number;
  vehicleId: string;
}

/** The vans a save newly places: a new row's van, or a van other than its saved row's. */
export const newlyPlacedVans = (
  rows: readonly SaveAtmCrewRow[],
  saved: ReadonlyMap<string, AtmSavedRow>,
): PlacedVan[] =>
  rows.flatMap((row, index) =>
    row.vehicleId === null || savedOf(row, saved)?.vehicleId === row.vehicleId
      ? []
      : [{ index, vehicleId: row.vehicleId }],
  );

export interface PlacedPerson {
  index: number;
  field: AtmCrewSlotField;
  slot: AtmCrewSlot;
  employeeId: string;
}

/** The people a save newly places: each one in a slot his saved row did not hold him in. */
export const newlyPlacedPeople = (
  rows: readonly SaveAtmCrewRow[],
  saved: ReadonlyMap<string, AtmSavedRow>,
): PlacedPerson[] =>
  rows.flatMap((row, index) => {
    const before = savedOf(row, saved);
    return ATM_CREW_SLOT_FIELDS.flatMap((field) => {
      const employeeId = row[field];
      if (employeeId === null || before?.[field] === employeeId) return [];
      return [{ index, field, slot: SLOT_OF[field], employeeId }];
    });
  });

/** A van as step 4 asks it. */
export interface AtmVanCheckFacts {
  code: string;
  active: boolean;
  operationId: string | null;
  branchId: string | null;
}

/** The facts step 4 reads — `vanRefusalDetails`' second argument. */
export interface VanFacts {
  vans: ReadonlyMap<string, AtmVanCheckFacts>;
  atmOperationIds: ReadonlySet<string>;
  /** The board's branch. */
  branchId: string;
  onRoster: ReadonlySet<string>;
  inWorkshop: ReadonlySet<string>;
}

/**
 * Step 4 — a van newly placed must be an active car Fleet knows (`NOT_ACTIVE`; an id Fleet does not
 * know is named by the id, as on the CIT board), running an ATM «التشغيل» (`NOT_ATM`), of the board's
 * branch (`OTHER_BRANCH`), and — off the day's roster — not in the workshop that day
 * (`IN_WORKSHOP`, the CIT rule). One refusal per row, named by the van's code.
 */
export const vanRefusals = (placed: readonly PlacedVan[], facts: VanFacts): AtmCheckRefusal[] =>
  placed.flatMap(({ index, vehicleId }) => {
    const van = facts.vans.get(vehicleId);
    if (van === undefined) {
      return [{ index, field: 'vehicleId' as const, code: 'NOT_ACTIVE', message: vehicleId }];
    }
    const code = !van.active
      ? 'NOT_ACTIVE'
      : van.operationId === null || !facts.atmOperationIds.has(van.operationId)
        ? 'NOT_ATM'
        : van.branchId !== facts.branchId
          ? 'OTHER_BRANCH'
          : !facts.onRoster.has(vehicleId) && facts.inWorkshop.has(vehicleId)
            ? 'IN_WORKSHOP'
            : null;
    return code === null ? [] : [{ index, field: 'vehicleId' as const, code, message: van.code }];
  });

/** Step 4 as the save sends it. */
export const vanRefusalDetails = (
  placed: readonly PlacedVan[],
  facts: VanFacts,
): ApiErrorDetail[] => vanRefusals(placed, facts).map(asDetail);

/** A person as step 5 asks him. */
export interface AtmPersonCheckFacts {
  status: string;
  inCrew: boolean;
  role: AtmCrewRole;
  /** A role is set for him on «القادة والأخصائيون» (§20). */
  roleRecorded: boolean;
}

/**
 * Step 5 — a person newly placed must be of the board's ATM crew (`NOT_CREW` — HR knows nobody by
 * that id, or he is not of the branch's crew), not have left (`EXITED`), not be away that day
 * (`ABSENT`, `ON_LEAVE`), have a role recorded on «القادة والأخصائيون» (`NO_ROLE`, §20 — the owner,
 * 2026-12-06: «هيعلم على الناس بس اللى عنده ان يكون قائد او اخصائى»; D7's specialist is only for a
 * seat he already holds) and fit the slot (`WRONG_SLOT`, B2) — a reserve («احتياطي», §21: «خانة
 * القائد بس») refused in a specialist's slot in words that name him one (`RESERVE_SLOT`). Named by
 * the person's id.
 */
export const personRefusals = (
  placed: readonly PlacedPerson[],
  people: ReadonlyMap<string, AtmPersonCheckFacts>,
  away: ReadonlyMap<string, OperationsCrewAvailability>,
): AtmCheckRefusal[] =>
  placed.flatMap(({ index, field, slot, employeeId }) => {
    const person = people.get(employeeId);
    const availability = away.get(employeeId);
    const code =
      person === undefined
        ? 'NOT_CREW'
        : person.status === 'exited'
          ? 'EXITED'
          : !person.inCrew
            ? 'NOT_CREW'
            : availability === 'absent'
              ? 'ABSENT'
              : availability === 'onLeave'
                ? 'ON_LEAVE'
                : !person.roleRecorded
                  ? 'NO_ROLE'
                  : !atmCrewSlotFits(person.role, slot)
                    ? person.role === 'reserve'
                      ? 'RESERVE_SLOT'
                      : 'WRONG_SLOT'
                    : null;
    return code === null ? [] : [{ index, field, code, message: employeeId }];
  });

/** Step 5 as the save sends it. */
export const personRefusalDetails = (
  placed: readonly PlacedPerson[],
  people: ReadonlyMap<string, AtmPersonCheckFacts>,
  away: ReadonlyMap<string, OperationsCrewAvailability>,
): ApiErrorDetail[] => personRefusals(placed, people, away).map(asDetail);

/** The sectors (or types) a save newly chooses: on a new row, or other than its saved row's. */
export const newlyChosen = (
  rows: readonly SaveAtmCrewRow[],
  saved: ReadonlyMap<string, AtmSavedRow>,
  field: 'sectorId' | 'shiftTypeId',
): { index: number; id: string }[] =>
  rows.flatMap((row, index) => {
    const id = row[field];
    return id === null || savedOf(row, saved)?.[field] === id ? [] : [{ index, id }];
  });

/**
 * Step 6 — each newly chosen sector (or type) must be live and active (`active`: id → isActive for
 * the live ones). A kept archived one is never asked.
 */
export const catalogRefusals = (
  chosen: readonly { index: number; id: string }[],
  active: ReadonlyMap<string, boolean>,
  field: 'sectorId' | 'shiftTypeId',
): AtmCheckRefusal[] =>
  chosen.flatMap(({ index, id }) =>
    active.get(id) === true ? [] : [{ index, field, code: 'NOT_ACTIVE', message: id }],
  );

/** Step 6 as the save sends it. */
export const catalogRefusalDetails = (
  chosen: readonly { index: number; id: string }[],
  active: ReadonlyMap<string, boolean>,
  field: 'sectorId' | 'shiftTypeId',
): ApiErrorDetail[] => catalogRefusals(chosen, active, field).map(asDetail);

/**
 * Step 9 — another branch's live rows of the date (DA-18): a van that one of them holds in the same
 * van slot (`ux_date_vehicle_slot`'s own key — this only words the refusal the index makes), and a
 * person one of them seats in a clashing shift (best-effort, G-20). Every row of the plan is asked:
 * the rule is the day's end state, as the CIT board's Q11 is.
 */
export const takenElsewhere = (
  rows: readonly SaveAtmCrewRow[],
  others: readonly AtmSavedRow[],
  vanCode: (vehicleId: string) => string,
): { vans: AtmCheckRefusal[]; people: AtmCheckRefusal[] } => ({
  vans: rows.flatMap((row, index) =>
    row.vehicleId !== null &&
    others.some(
      (other) =>
        other.vehicleId === row.vehicleId && atmVanSlotOf(other.shift) === atmVanSlotOf(row.shift),
    )
      ? [{ index, field: 'vehicleId' as const, code: 'TAKEN', message: vanCode(row.vehicleId) }]
      : [],
  ),
  people: rows.flatMap((row, index) => {
    const clashing = others.filter((other) => atmShiftsClash(other.shift, row.shift));
    return ATM_CREW_SLOT_FIELDS.flatMap((field) => {
      const employeeId = row[field];
      return employeeId !== null && clashing.some((other) => seatsOf(other).includes(employeeId))
        ? [{ index, field, code: 'TAKEN', message: employeeId }]
        : [];
    });
  }),
});

/** Step 9 as the save sends it — the van and the person halves kept apart. */
export const takenElsewhereDetails = (
  rows: readonly SaveAtmCrewRow[],
  others: readonly AtmSavedRow[],
  vanCode: (vehicleId: string) => string,
): { vans: ApiErrorDetail[]; people: ApiErrorDetail[] } => {
  const taken = takenElsewhere(rows, others, vanCode);
  return { vans: taken.vans.map(asDetail), people: taken.people.map(asDetail) };
};

// ── The writes ─────────────────────────────────────────────────────────────────────────────────

type VanShift = Pick<AtmSavedRow, 'vehicleId' | 'shift'>;

/**
 * Who holds each van slot while a save writes its rows one by one (2026-12-23). A van's row may
 * change its shift, so a saved row may take a slot that ANOTHER saved row of the same save leaves —
 * or the two exchange theirs — and the unique index refuses whichever is written first.
 * `take` answers the row standing in the way: the service moves it aside, and writes it in its turn.
 */
export class AtmVanSlots {
  private readonly holders = new Map<string, string>();

  /** The saved rows the save keeps (its deletes have run). */
  constructor(saved: Iterable<Pick<AtmSavedRow, 'id'> & VanShift>) {
    for (const row of saved) {
      const slot = AtmVanSlots.slotOf(row);
      if (slot !== null) this.holders.set(slot, row.id);
    }
  }

  private static slotOf(row: VanShift): string | null {
    return row.vehicleId === null ? null : `${row.vehicleId}:${atmVanSlotOf(row.shift)}`;
  }

  /** Row `id` is about to be written as `next`: the other row still in that slot, or null. */
  take(id: string, next: VanShift): string | null {
    const slot = AtmVanSlots.slotOf(next);
    const holder = slot === null ? undefined : this.holders.get(slot);
    for (const [held, by] of this.holders) if (by === id) this.holders.delete(held);
    if (slot !== null) this.holders.set(slot, id);
    return holder === undefined || holder === id ? null : holder;
  }
}
