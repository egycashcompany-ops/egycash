// «لوحة تشغيلة الصراف الآلي» — the ATM board's rows as the page edits them, as pure state transitions
// (docs/12-planning/atm-crew-board.md §10.7, D12 option (b)). The page draws them with the CIT board's
// pieces; the rules that differ from the CIT board live here, and only here.
//
// THE OWNER, and what each rule below answers:
//   · B1 «القادة واحد بس و أخصائي 1 يبقى 1 بس و أخصائي 2 يبقى 1 بس» — one person a slot: a drop on a
//     filled slot is refused, never displaces (DA-5);
//   · B2 «وممكن احط اخصائى مكان القائد لكن العكس لا» — the leader's slot takes a leader or a specialist,
//     a specialist's slot a specialist only (`atmCrewSlotFits`); a specialist in the leader's slot is
//     not marked, a leader in a specialist's slot (seated before his role changed) is;
//   · A3 / Q-shifts «العربية اللى هتظهر الافتراضى انها شفت صباحى ولما ادوس على + … يبقى يعتبر فيها صفين
//     الاول الصباحى والتانى المسائى» and «ممكن حد يتكرر الصبح وبليل عادى» — a van nobody planned opens
//     as its morning row; «+» adds its evening row under it; a row may instead be «صباحي ومسائي»;
//     morning and evening may repeat a person, two rows of one shift may not (D6, DA-4, DA-7);
//   · 2026-12-23 «لما اجدد العربيه بيجيب توقيتتين بس ف انا عاوز اجيب ال3 توقيتات عادى» — every row takes
//     any of the three shifts, a van's as one without a van: a van may hold its evening row alone;
//   · A1 «القطاع» before «الاتجاه»; A2 «الملاحظات هنشيلها» — `notes` is always null here.
//
// THE ROW IS CIT'S `PlanRow`, PLUS THREE FIELDS. `slots.captain` is «القائد» (≤ 1), `slots.specialist1`
// and `slots.specialist2` the specialists (≤ 1 each); `shift`, `sectorId`, and `isAtmVan` (DA-14: a van
// saved on the day that is no longer an ATM van of the branch is shown, marked, kept, never offered).
// So every rule-neutral piece of the CIT board — the filters, the van's card, the undo history, the
// swap window — reads these rows as its own.
//
// KEYS (DA-3): `van:<id>` a van's main row (its saved morning or «صباحي ومسائي» row; a blank «صباحي»
// one for a van with no row saved), `van:<id>:evening` its saved evening row, `loose:<id>` a saved row
// without a van, `new:<n>` a row added on screen — the row «+» adds included — and `own:<key>` a row
// of this screen's whose key another desk's row took (`rebaseAtmDraft`). A key says where the row
// came from, never its shift: that is `shift`. The drawn order puts every van's evening row directly
// under its main row (`orderAtmRows`).
//
// PAIRS (rev 5, the owner 2026-12-08: «لما بتكون صف من غير عربيه مبيكونش فيه + لا خليه عادى يبقى فيه
// ولما احط العربيه تتحطلهم فيهم الاتنين»): «+» on a «صباحي» row without a van adds its «مسائي» row,
// and the two share a pair token (`pairToken`, saved) as a van's two rows share the van. A pair is
// drawn, held and binned as a van's two rows are, and a van given to either row goes to both
// (`atmPartnerOf`).
import {
  ErrorCodes,
  atmCrewSlotFits,
  atmShiftsClash,
  atmVanSlotOf,
  canonicalCrewRowColour,
  vehicleCodeNamesNothing,
  type ApiErrorDetail,
  type AtmCrewBoardDto,
  type AtmCrewFreeVanDto,
  type AtmCrewPersonDto,
  type AtmCrewProjectedRowDto,
  type AtmCrewRole,
  type AtmCrewShift,
  type AtmCrewSlot,
  type AtmCrewSlotField,
  type OperationsCrewFreeVehicleGroup,
  type OperationsCrewMemberDto,
  type SaveAtmCrewPlan,
  type SaveAtmCrewRow,
} from '@ecms/contracts';
import {
  CREW_SLOTS,
  isBlankRow,
  listPool,
  rowPeople,
  sameRow,
  type CrewRole,
  type CrewSlot,
  type PlanPool,
  type PlanPoolQuery,
  type PlanRow,
  type WrongSlot,
} from '../../operations/lib/crew-plan';
import { byVehicleCode, type VehicleChoice } from '../../operations/lib/crew-vehicles';
import { type SwapModel } from '../../operations/lib/crew-swap';

/** One row of the ATM board's plan, as the page edits it. */
export interface AtmPlanRow extends PlanRow {
  /** «صباحي», «مسائي», «صباحي ومسائي» (A3, D10). */
  shift: AtmCrewShift;
  /** «القطاع» — a sector of «القطاعات», by id, or none (A1). */
  sectorId: string | null;
  /** False: a van saved on the day that is no longer an ATM van of the branch (DA-14). */
  isAtmVan: boolean;
  /**
   * Rev 5 — a row without a van: the token it shares with its other shift's row, or null. A row with
   * a van has none (its van ties its rows). A token no other row answers is tied to nothing.
   */
  pairToken: string | null;
}

/** B1 — one person a slot. */
export const ATM_SLOT_CAPACITY = 1;

/** The board's slot names (CIT's) as the ATM contract names them: «القائد» is the captain's slot. */
export const ATM_SLOT_OF: Readonly<Record<CrewSlot, AtmCrewSlot>> = {
  captain: 'leader',
  specialist1: 'specialist1',
  specialist2: 'specialist2',
};

/** A van's main row's key, and its evening row's (DA-3). */
export const atmMainKey = (vehicleId: string): string => `van:${vehicleId}`;
export const atmEveningKey = (vehicleId: string): string => `van:${vehicleId}:evening`;

/** A van's main row: its morning or «صباحي ومسائي» row. */
export const isMainRow = (row: Pick<AtmPlanRow, 'vehicleId' | 'shift'>): boolean =>
  row.vehicleId !== null && row.shift !== 'evening';

/** What ties a row to its other shift's row: its van, or — a row without a van — its pair token. */
const linkOf = (row: Pick<AtmPlanRow, 'vehicleId' | 'pairToken'>): string | null =>
  row.vehicleId !== null
    ? `van:${row.vehicleId}`
    : row.pairToken !== null
      ? `pair:${row.pairToken}`
      : null;

/**
 * A row's partner on its other shift (rev 5): a main row's — the first evening row tied to it —
 * and an evening row's — the main row tied to it; tied by the van, or (no van) by the pair token.
 * A pair is a «صباحي» row and a «مسائي» row: a «صباحي ومسائي» row is tied by no token, as the save's
 * `PAIR_TAKEN` would refuse it — so a token stored that way is sent back as none. Null: none.
 */
export const atmPartnerOf = <R extends AtmPlanRow>(rows: readonly R[], row: R): R | null => {
  const link = linkOf(row);
  if (link === null) return null;
  const byToken = row.vehicleId === null;
  if (byToken && row.shift === 'both') return null;
  const evening = row.shift === 'evening';
  return (
    rows.find(
      (other) =>
        other.key !== row.key &&
        linkOf(other) === link &&
        (other.shift === 'evening') !== evening &&
        !(byToken && other.shift === 'both'),
    ) ?? null
  );
};

/**
 * An evening row tied to a main row — the van's, or (rev 5) the pair's: its chip says its shift and
 * does not change it, and it goes under its main row. An evening row alone on its van is tied to
 * nothing, and takes any shift (2026-12-23).
 */
export const isTiedEvening = (rows: readonly AtmPlanRow[], row: AtmPlanRow): boolean =>
  row.shift === 'evening' && atmPartnerOf(rows, row) !== null;

/**
 * Rev 5 — a fresh pair token (`ATM_CREW_PAIR_TOKEN`): 32 hex digits from the browser's own random
 * source, so two desks never mint one token.
 */
export const newAtmPairToken = (): string =>
  [...globalThis.crypto.getRandomValues(new Uint8Array(16))]
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');

const EMPTY_SLOTS = (): Record<CrewSlot, string[]> => ({
  captain: [],
  specialist1: [],
  specialist2: [],
});

/**
 * A row's crew and own fields, as the page edits them, from a saved row — or (§22 S14.5) a projected
 * one, which carries the same fields but no pair token (SC-2) — or none.
 */
const rowContent = (
  saved: (Omit<AtmCrewProjectedRowDto, 'vehicleId'> & { pairToken?: string | null }) | null,
  shift: AtmCrewShift,
): Pick<
  AtmPlanRow,
  | 'slots'
  | 'direction'
  | 'plannedTime'
  | 'shiftTypeId'
  | 'rowColour'
  | 'notes'
  | 'shift'
  | 'sectorId'
  | 'pairToken'
> => ({
  slots: {
    captain: saved?.leaderEmployeeId == null ? [] : [saved.leaderEmployeeId],
    specialist1: saved?.specialist1EmployeeId == null ? [] : [saved.specialist1EmployeeId],
    specialist2: saved?.specialist2EmployeeId == null ? [] : [saved.specialist2EmployeeId],
  },
  direction: saved?.direction ?? null,
  plannedTime: saved?.plannedTime ?? null,
  shiftTypeId: saved?.shiftTypeId ?? null,
  rowColour: canonicalCrewRowColour(saved?.rowColour ?? null),
  // A2 «الملاحظات هنشيلها»: the ATM board has none.
  notes: null,
  shift: saved?.shift ?? shift,
  sectorId: saved?.sectorId ?? null,
  pairToken: saved?.pairToken ?? null,
});

/**
 * The board as the server answered → the rows the page edits (DA-3): each van's saved main row, then
 * its saved evening row — a van with neither, a blank «صباحي» row; one whose evening row alone is
 * saved draws that row alone (2026-12-23), its morning a press of «+» away — then the rows without a
 * van, in creation order. No answer yet → no rows.
 *
 * §22 S14.5 (§22.9.1, «يظهر لوحده زي الحركة»): on a day the branch never saved, the answer carries
 * the standing crew projected onto it (`projection`), and a van's main and evening rows take the
 * projected rows' content under the same keys — no saved id, the colour as stored (SC-3), no pair
 * token (SC-2). The projected off-roster vans arrive in `vans` as any off-roster van does. So the
 * server's rows ARE the projection: untouched, it counts no change, and it rebases as any answer.
 */
export const toAtmRows = (
  board: Pick<AtmCrewBoardDto, 'vans' | 'vehiclelessRows' | 'projection'> | undefined,
): AtmPlanRow[] => {
  if (board === undefined) return [];
  const projection = board.projection;
  /** A van's projected row in a van slot, on a day that shows the standing crew. */
  const projectedOf = (vehicleId: string, slot: 'main' | 'evening') =>
    projection?.rows.find(
      (row) => row.vehicleId === vehicleId && atmVanSlotOf(row.shift) === slot,
    ) ?? null;
  const rows: AtmPlanRow[] = [];
  for (const van of board.vans) {
    const facts = {
      vehicleId: van.vehicleId,
      vehicleCode: van.vehicleCode,
      onRoster: van.onRoster,
      drivers: van.drivers.map((driver) => ({ ...driver })),
      uncoded: van.uncoded,
      isAtmVan: van.isAtmVan,
      shipments: 0,
    };
    const main = projection === null ? van.main : projectedOf(van.vehicleId, 'main');
    const evening = projection === null ? van.evening : projectedOf(van.vehicleId, 'evening');
    if (main !== null || evening === null) {
      rows.push({
        key: atmMainKey(van.vehicleId),
        ...facts,
        // A projected row has no saved id: the day was never saved.
        crewId: projection === null ? (van.main?.id ?? null) : null,
        ...rowContent(main, 'morning'),
      });
    }
    if (evening !== null) {
      rows.push({
        key: atmEveningKey(van.vehicleId),
        ...facts,
        crewId: projection === null ? (van.evening?.id ?? null) : null,
        ...rowContent(evening, 'evening'),
      });
    }
  }
  for (const saved of board.vehiclelessRows) {
    rows.push({
      key: `loose:${saved.id}`,
      vehicleId: null,
      vehicleCode: null,
      onRoster: false,
      crewId: saved.id,
      drivers: [],
      uncoded: null,
      isAtmVan: false,
      shipments: 0,
      ...rowContent(saved, 'morning'),
    });
  }
  return rows;
};

/**
 * The drawn order (DA-3): the draft's order, every van's evening row moved directly under its main
 * row — and every pair's «مسائي» row under its «صباحي» row (rev 5). An evening row with no main row
 * tied to it on screen stays where it is.
 */
export const orderAtmRows = <R extends AtmPlanRow>(rows: readonly R[]): R[] => {
  const mains = new Set<string>();
  const evenings = new Map<string, R>();
  for (const row of rows) {
    const link = linkOf(row);
    if (link === null) continue;
    if (row.shift !== 'evening') mains.add(link);
    else if (!evenings.has(link)) evenings.set(link, row);
  }
  const out: R[] = [];
  const placed = new Set<R>();
  for (const row of rows) {
    const link = linkOf(row);
    if (link !== null && mains.has(link) && evenings.get(link) === row) continue;
    out.push(row);
    placed.add(row);
    if (link !== null && row.shift !== 'evening') {
      const evening = evenings.get(link);
      if (evening !== undefined && !placed.has(evening)) {
        out.push(evening);
        placed.add(evening);
      }
    }
  }
  return out;
};

/**
 * The van's card (rev 5, the owner 2026-12-08: «لو فيه حاجه صباحى فى صف ونفس العربيه مسائى فى صف
 * العربيه تكون اكنها كارد على بعضه»): in the rows as drawn, each main row directly above the evening
 * row tied to it is the card's top, that evening row its bottom — a van's two rows, and a pair's. A
 * filter that hides either half leaves the other a row of its own.
 */
export const atmCardHalves = (
  rows: readonly AtmPlanRow[],
  drawn: readonly AtmPlanRow[],
): ReadonlyMap<string, 'top' | 'bottom'> => {
  const halves = new Map<string, 'top' | 'bottom'>();
  drawn.forEach((row, at) => {
    const next = drawn[at + 1];
    if (next === undefined || row.shift === 'evening' || next.shift !== 'evening') return;
    if (atmPartnerOf(rows, row)?.key !== next.key) return;
    halves.set(row.key, 'top');
    halves.set(next.key, 'bottom');
  });
  return halves;
};

/** Nothing on it: no one, no field, and «صباحي» — a van's row nobody planned yet. */
export const atmIsBlank = (row: AtmPlanRow): boolean =>
  isBlankRow(row) && row.sectorId === null && row.shift === 'morning';

/** Every seat of a person: up to two, a morning one and an evening one (Q-shifts). */
export const atmSeatsOf = (
  rows: readonly AtmPlanRow[],
  employeeId: string,
): { key: string; slot: CrewSlot; shift: AtmCrewShift }[] =>
  rows.flatMap((row) =>
    CREW_SLOTS.filter((slot) => row.slots[slot].includes(employeeId)).map((slot) => ({
      key: row.key,
      slot,
      shift: row.shift,
    })),
  );

const withSlots = (row: AtmPlanRow, slots: Record<CrewSlot, string[]>): AtmPlanRow =>
  CREW_SLOTS.every(
    (slot) =>
      slots[slot].length === row.slots[slot].length &&
      slots[slot].every((id, at) => id === row.slots[slot][at]),
  )
    ? row
    : { ...row, slots };

/**
 * Put somebody in a slot — the drop, a pick from the slot's list, «ضع هنا» (DA-4). A filled slot
 * refuses (B1, DA-5): the rows come back as they were, the same array. Placed, he leaves:
 *   · `from` — the seat a chip was dragged (or picked up) from: a drag MOVES;
 *   · any seat on another row whose shift clashes with the target row's: a person is on one row a
 *     shift (D6) — so a morning person dropped on another morning row moves there, and stays on his
 *     evening row;
 *   · another slot of the target row.
 */
export const placeAtm = (
  rows: readonly AtmPlanRow[],
  key: string,
  slot: CrewSlot,
  employeeId: string,
  from: { key: string; slot: CrewSlot } | null = null,
): readonly AtmPlanRow[] => {
  const target = rows.find((row) => row.key === key);
  if (target === undefined) return rows;
  if (target.slots[slot].includes(employeeId)) return rows;
  if (target.slots[slot].length >= ATM_SLOT_CAPACITY) return rows;
  return rows.map((row) => {
    const leaves = (at: CrewSlot): boolean =>
      row.slots[at].includes(employeeId) &&
      ((from !== null && from.key === row.key && from.slot === at) ||
        row.key === key ||
        atmShiftsClash(row.shift, target.shift));
    const slots = EMPTY_SLOTS();
    for (const at of CREW_SLOTS) {
      slots[at] = leaves(at) ? row.slots[at].filter((id) => id !== employeeId) : [...row.slots[at]];
    }
    if (row.key === key) slots[slot] = [...slots[slot], employeeId];
    return withSlots(row, slots);
  });
};

/**
 * Take somebody off — the chip's ✕, a seat dropped on a pool: that row's seat only (`key`), or every
 * seat he holds with no row named.
 */
export const freeAtm = (
  rows: readonly AtmPlanRow[],
  employeeId: string,
  key?: string,
): AtmPlanRow[] =>
  rows.map((row) => {
    if (key !== undefined && row.key !== key) return row;
    const slots = EMPTY_SLOTS();
    for (const at of CREW_SLOTS) slots[at] = row.slots[at].filter((id) => id !== employeeId);
    return withSlots(row, slots);
  });

/** The row's own fields — everything but the crew, the van and the shift. */
export type AtmRowPatch = Partial<
  Pick<AtmPlanRow, 'direction' | 'plannedTime' | 'shiftTypeId' | 'rowColour' | 'sectorId'>
>;

/**
 * Change a row's own fields. A blank text is stored as null. A colour is the row's own whatever its
 * shift — an evening row's too (the owner, 2026-12-08, lifting DA-10).
 */
export const patchAtmRow = (
  rows: readonly AtmPlanRow[],
  key: string,
  patch: AtmRowPatch,
): AtmPlanRow[] =>
  rows.map((row) => {
    if (row.key !== key) return row;
    const next = { ...row, ...patch };
    for (const field of ['direction', 'plannedTime'] as const) {
      const value = next[field];
      if (typeof value === 'string' && value.trim() === '') next[field] = null;
    }
    return next;
  });

/** «إضافة صف بدون سيارة» — a «صباحي» row with nothing on it. */
export const vehiclelessAtmRow = (sequence: number): AtmPlanRow => ({
  key: `new:${sequence}`,
  vehicleId: null,
  vehicleCode: null,
  onRoster: false,
  crewId: null,
  drivers: [],
  slots: EMPTY_SLOTS(),
  direction: null,
  plannedTime: null,
  shiftTypeId: null,
  rowColour: null,
  notes: null,
  uncoded: null,
  shipments: 0,
  shift: 'morning',
  sectorId: null,
  isAtmVan: false,
  pairToken: null,
});

/** The shift «+» adds. */
export type AtmAddedShift = Exclude<AtmCrewShift, 'both'>;

/**
 * DA-9 — the shift «+» adds to a row, or null where it is not offered: on a «صباحي» row with no
 * evening row tied to it yet, «مسائي» — a van's, and (rev 5) a row without a van's; on a van's
 * «مسائي» row alone on its van, «صباحي» (2026-12-23). DA-14 — on a van only when the save takes it
 * for a new seat (§8.7 step 4): an ATM van of the branch, and off the roster not in the workshop
 * (`workshop`, the board's `workshopVehicleIds`).
 */
export const addableShift = (
  rows: readonly AtmPlanRow[],
  row: AtmPlanRow,
  workshop: ReadonlySet<string> = new Set(),
): AtmAddedShift | null => {
  if (row.shift === 'both') return null;
  if (row.vehicleId === null) {
    return row.shift === 'morning' && atmPartnerOf(rows, row) === null ? 'evening' : null;
  }
  if (!row.isAtmVan || (!row.onRoster && workshop.has(row.vehicleId))) return null;
  const other: AtmAddedShift = row.shift === 'morning' ? 'evening' : 'morning';
  const taken = rows.some(
    (candidate) =>
      candidate.vehicleId === row.vehicleId &&
      candidate.key !== row.key &&
      atmShiftsClash(candidate.shift, other),
  );
  return taken ? null : other;
};

/**
 * «+» (A3): the row's other shift (`addableShift`), blank — a «مسائي» row right after it, a «صباحي»
 * row right before it — a van's, its facts copied; or (rev 5) a row without a van's, the two tied by
 * `token` (a fresh one, `newAtmPairToken`). A row that took its van on this screen where it stands
 * holds `token` with its new row too — never sent (a row with a van sends none), only so «إزالة
 * السيارة» knows the two (`atmReleaseVan`). Not offered → the rows as they were.
 */
export const addOtherShift = (
  rows: readonly AtmPlanRow[],
  key: string,
  sequence: number,
  token: string,
): readonly AtmPlanRow[] => {
  const at = rows.findIndex((row) => row.key === key);
  const row = rows[at];
  const shift = row === undefined ? null : addableShift(rows, row);
  if (row === undefined || shift === null) return rows;
  // The van's own rows are its by the van; any other row is tied by the token as well.
  const own =
    row.vehicleId !== null &&
    (row.key === atmMainKey(row.vehicleId) || row.key === atmEveningKey(row.vehicleId));
  const pairToken = own ? null : token;
  const asked = own ? row : { ...row, pairToken };
  const added: AtmPlanRow = {
    ...vehiclelessAtmRow(sequence),
    vehicleId: row.vehicleId,
    vehicleCode: row.vehicleCode,
    onRoster: row.onRoster,
    drivers: row.drivers,
    uncoded: row.uncoded ?? null,
    isAtmVan: row.isAtmVan,
    shift,
    pairToken,
  };
  return [
    ...rows.slice(0, at),
    ...(shift === 'morning' ? [added, asked] : [asked, added]),
    ...rows.slice(at + 1),
  ];
};

/** Why a shift switch is refused (DA-7). */
export type AtmShiftRefusal =
  | { refused: 'eveningExists' }
  | { refused: 'vanShiftTaken' }
  | { refused: 'personClash'; employeeId: string };

/**
 * DA-7 — any row takes any of the three shifts (2026-12-23: «عاوز اجيب ال3 توقيتات عادى»), its van's
 * other row allowing: one whose van has an evening row in that shift is refused (`eveningExists`) —
 * so a main row stays «صباحي» while its evening row is there — and so is one that would meet a second
 * main row, which two desks may leave a van (`vanShiftTaken`). A pair's «صباحي» row (rev 5) as a van's; an
 * evening row tied to its main row has no switch. A switch that would seat somebody on two rows of
 * one shift is refused, naming him. Nothing to do → the same array.
 */
export const setShift = (
  rows: readonly AtmPlanRow[],
  key: string,
  shift: AtmCrewShift,
): readonly AtmPlanRow[] | AtmShiftRefusal => {
  const row = rows.find((candidate) => candidate.key === key);
  if (row === undefined || row.shift === shift || isTiedEvening(rows, row)) return rows;
  const inTheWay =
    row.vehicleId === null
      ? [atmPartnerOf(rows, row)].filter((other) => other !== null && shift !== 'morning')
      : rows.filter(
          (other) =>
            other.key !== key &&
            other.vehicleId === row.vehicleId &&
            atmShiftsClash(other.shift, shift),
        );
  if (inTheWay.length > 0) {
    return {
      refused: inTheWay.some((other) => other?.shift === 'evening')
        ? 'eveningExists'
        : 'vanShiftTaken',
    };
  }
  for (const employeeId of rowPeople(row)) {
    const clash = rows.some(
      (other) =>
        other.key !== key &&
        rowPeople(other).includes(employeeId) &&
        atmShiftsClash(other.shift, shift),
    );
    if (clash) return { refused: 'personClash', employeeId };
  }
  // The row keeps its colour: a shift is not a colour (the owner, 2026-12-08 — «لما بختار عربيه
  // مسائى بيشيل اللون اللى احدد وانا مش عاوز كدا»).
  return rows.map((candidate) => (candidate.key === key ? { ...candidate, shift } : candidate));
};

/** A refused switch, told apart from the rows. */
export const isShiftRefusal = (
  result: readonly AtmPlanRow[] | AtmShiftRefusal,
): result is AtmShiftRefusal => !Array.isArray(result);

/** A row with nothing left on it but its van: a blank «صباحي» row, its saved id kept. */
export const emptied = (row: AtmPlanRow): AtmPlanRow => ({
  ...row,
  slots: EMPTY_SLOTS(),
  direction: null,
  plannedTime: null,
  shiftTypeId: null,
  rowColour: null,
  sectorId: null,
  shift: 'morning',
});

/**
 * May the bin DELETE the row (DA-8)? A row without a van, an off-roster van's, and one of a roster
 * van's two rows. A roster van's only row is emptied: the roster is Fleet's, and lists every van.
 */
export const isRemovableAtmRow = (rows: readonly AtmPlanRow[], row: AtmPlanRow): boolean =>
  row.vehicleId === null ||
  !row.onRoster ||
  rows.some((other) => other.key !== row.key && other.vehicleId === row.vehicleId);

/**
 * The bin (DA-8): a roster van's only row is emptied — back to a blank «صباحي» row, whatever its
 * shift; with its other shift's row there, it goes and the van keeps the other (2026-12-23). An
 * off-roster van's main row goes with its evening row, in one step; an evening row and a row without
 * a van go. A pair (rev 5) as an off-roster van: its «صباحي» row goes with its «مسائي» row; its
 * «مسائي» row goes alone, and the «صباحي» row is tied to nothing again.
 */
export const discardAtmRow = (rows: readonly AtmPlanRow[], key: string): readonly AtmPlanRow[] => {
  const row = rows.find((candidate) => candidate.key === key);
  if (row === undefined) return rows;
  if (row.vehicleId === null) {
    const partner = atmPartnerOf(rows, row);
    if (partner === null) return rows.filter((candidate) => candidate.key !== key);
    if (row.shift !== 'evening') {
      return rows.filter((candidate) => candidate.key !== key && candidate.key !== partner.key);
    }
    return rows.flatMap((candidate) =>
      candidate.key === key
        ? []
        : candidate.key === partner.key
          ? [{ ...candidate, pairToken: null }]
          : [candidate],
    );
  }
  if (!isRemovableAtmRow(rows, row)) {
    return rows.map((candidate) => (candidate.key === key ? emptied(candidate) : candidate));
  }
  const withEvening = !row.onRoster && row.shift !== 'evening';
  return rows.filter(
    (candidate) =>
      candidate.key !== key &&
      !(withEvening && candidate.vehicleId === row.vehicleId && candidate.shift === 'evening'),
  );
};

// ── «بدون سيارة» — the vans a row without one may take (§10.11) ──────────────────────────────────

/**
 * What the «بدون سيارة» cell of row `forKey` offers, for the row's shift S (§10.11): (1) the Fleet
 * roster's ATM vans whose slot for S is free in the draft — the row merges into the van's blank main
 * row (`vanKey`), whatever S is; a van with no blank row, planned for the other shift only, takes it
 * as its other row (`vanKey` null); (2) the branch's other ATM vans whose slot for S is free in the
 * draft — the server's free vans, an off-roster van held for the other shift only, and one whose rows
 * were deleted here — unpickable in the workshop; those with no code last («بلا كود»). A van that is
 * no longer an ATM van of the branch is never offered (DA-14). A row of a pair (rev 5) asks for both
 * its rows: a van with no evening row and its main row free (none, or blank — merged into by the
 * «صباحي» row).
 */
export const atmVanChoices = (
  rows: readonly AtmPlanRow[],
  original: readonly AtmPlanRow[],
  free: readonly AtmCrewFreeVanDto[],
  forKey: string,
  workshop: ReadonlySet<string> = new Set(),
): VehicleChoice[] => {
  const asking = rows.find((row) => row.key === forKey);
  if (asking === undefined || asking.vehicleId !== null) return [];
  const shift = asking.shift;
  const paired = atmPartnerOf(rows, asking) !== null;
  const slot = paired ? 'main' : atmVanSlotOf(shift);
  const mainOf = (vehicleId: string): AtmPlanRow | undefined =>
    rows.find((row) => row.vehicleId === vehicleId && row.shift !== 'evening');
  const eveningOf = (vehicleId: string): AtmPlanRow | undefined =>
    rows.find((row) => row.vehicleId === vehicleId && row.shift === 'evening');
  const slotFree = (vehicleId: string): boolean => {
    const main = mainOf(vehicleId);
    const evening = eveningOf(vehicleId);
    if (paired) return evening === undefined && (main === undefined || atmIsBlank(main));
    if (slot === 'main') {
      if (shift === 'both' && evening !== undefined) return false;
      return main === undefined || atmIsBlank(main);
    }
    return evening === undefined && (main === undefined || main.shift !== 'both');
  };
  const vanKeyOf = (vehicleId: string): string | null => {
    const main = mainOf(vehicleId);
    return main !== undefined && atmIsBlank(main) ? main.key : null;
  };
  const freeById = new Map(free.map((van) => [van.vehicleId, van]));
  const inWorkshop = (vehicleId: string): boolean =>
    freeById.get(vehicleId)?.inWorkshop ?? workshop.has(vehicleId);

  const seen = new Set<string>();
  const roster: VehicleChoice[] = [];
  for (const row of rows) {
    const id = row.vehicleId;
    if (id === null || !row.onRoster || !row.isAtmVan || seen.has(id)) continue;
    seen.add(id);
    if (!slotFree(id)) continue;
    roster.push({
      vehicleId: id,
      vehicleCode: row.vehicleCode ?? '…',
      group: 'roster',
      onRoster: true,
      inWorkshop: inWorkshop(id),
      drivers: row.drivers,
      vanKey: vanKeyOf(id),
      pickable: true,
      uncoded: row.uncoded ?? null,
    });
  }
  const groupOf = (uncoded: unknown): OperationsCrewFreeVehicleGroup =>
    uncoded == null ? 'other' : 'uncoded';
  const others: VehicleChoice[] = [];
  const offer = (van: {
    vehicleId: string;
    vehicleCode: string;
    uncoded: VehicleChoice['uncoded'];
  }): void => {
    if (seen.has(van.vehicleId)) return;
    seen.add(van.vehicleId);
    if (!slotFree(van.vehicleId)) return;
    const shop = inWorkshop(van.vehicleId);
    others.push({
      vehicleId: van.vehicleId,
      vehicleCode: van.vehicleCode,
      group: groupOf(van.uncoded),
      onRoster: false,
      inWorkshop: shop,
      drivers: [],
      vanKey: vanKeyOf(van.vehicleId),
      pickable: !shop,
      uncoded: van.uncoded,
    });
  };
  for (const van of free) offer(van);
  // An off-roster ATM van the board holds — on the draft for the other shift, or freed here.
  for (const row of [...rows, ...original]) {
    if (row.vehicleId === null || row.onRoster || !row.isAtmVan) continue;
    offer({
      vehicleId: row.vehicleId,
      vehicleCode: row.vehicleCode ?? '…',
      uncoded: row.uncoded ?? null,
    });
  }
  const rank = (group: OperationsCrewFreeVehicleGroup): number => (group === 'uncoded' ? 1 : 0);
  return [
    ...roster.sort(byVehicleCode),
    ...others.sort((a, b) => rank(a.group) - rank(b.group) || byVehicleCode(a, b)),
  ];
};

/**
 * The pick (§10.7): the row merges into the van's blank main row (`vanKey` — the saved row's id
 * rides along, as CIT's `attachVan`) with its own shift; on a van with no blank row it takes the van
 * where it stands (CIT's `takeVehicle`) — a main shift beside the van's evening row, directly above
 * it. A row of a pair (rev 5) gives the van to both its rows — «ولما احط العربيه تتحطلهم فيهم
 * الاتنين»: the «صباحي» row as a main shift, the «مسائي» row as the van's evening row where it
 * stands; the van ties them now. A row that takes the van where it stands keeps its token on screen —
 * never sent (`toAtmPlan`), only so «إزالة السيارة» knows the rows that were a pair (`atmReleaseVan`).
 * A van the list would not offer now — not pickable, or its slot taken meanwhile — leaves the rows as
 * they were, the same array.
 */
export const giveAtmVan = (
  rows: readonly AtmPlanRow[],
  key: string,
  choice: VehicleChoice,
): readonly AtmPlanRow[] => {
  if (!choice.pickable) return rows;
  const row = rows.find((candidate) => candidate.key === key);
  if (row === undefined || row.vehicleId !== null) return rows;
  const id = choice.vehicleId;
  const vanRows = rows.filter((candidate) => candidate.vehicleId === id);
  const main = vanRows.find(isMainRow);
  const facts = {
    vehicleId: id,
    vehicleCode: choice.vehicleCode,
    onRoster: choice.onRoster,
    drivers: choice.drivers,
    uncoded: choice.uncoded,
    isAtmVan: true,
    pairToken: null,
  };
  const partner = atmPartnerOf(rows, row);
  if (partner !== null) {
    const morning = row.shift === 'evening' ? partner : row;
    const evening = row.shift === 'evening' ? row : partner;
    // Both its slots free: no evening row, and its main row none or blank — the one `vanKey` names.
    if (vanRows.some((other) => other.shift === 'evening')) return rows;
    if (choice.vanKey === null ? main !== undefined : main?.key !== choice.vanKey) return rows;
    if (main !== undefined && !atmIsBlank(main)) return rows;
    const placed = (candidate: AtmPlanRow): AtmPlanRow => ({
      ...candidate,
      ...facts,
      pairToken: candidate.pairToken,
    });
    return rows.flatMap((candidate) => {
      if (candidate.key === evening.key) return [placed(candidate)];
      if (main === undefined) {
        return [candidate.key === morning.key ? placed(candidate) : candidate];
      }
      if (candidate.key === morning.key) return [];
      if (candidate.key !== main.key) return [candidate];
      return [
        {
          ...main,
          crewId: morning.crewId ?? main.crewId,
          slots: morning.slots,
          direction: morning.direction,
          plannedTime: morning.plannedTime,
          shiftTypeId: morning.shiftTypeId,
          rowColour: morning.rowColour,
          shift: morning.shift,
          sectorId: morning.sectorId,
        },
      ];
    });
  }
  // Its slot for the row's shift taken meanwhile, by any row of the van but the blank one it merges into.
  const others = vanRows.filter((other) => other.key !== choice.vanKey);
  if (others.some((other) => atmShiftsClash(other.shift, row.shift))) return rows;
  if (choice.vanKey !== null) {
    const blank = vanRows.find((other) => other.key === choice.vanKey);
    if (blank === undefined || !atmIsBlank(blank)) return rows;
    return rows.flatMap((candidate) => {
      if (candidate.key === key) return [];
      if (candidate.key !== blank.key) return [candidate];
      return [
        {
          ...blank,
          crewId: row.crewId ?? blank.crewId,
          slots: row.slots,
          direction: row.direction,
          plannedTime: row.plannedTime,
          shiftTypeId: row.shiftTypeId,
          rowColour: row.rowColour,
          shift: row.shift,
          sectorId: row.sectorId,
          pairToken: null,
        },
      ];
    });
  }
  const given: AtmPlanRow = { ...row, ...facts };
  const evening =
    row.shift === 'evening' ? undefined : others.find((other) => other.shift === 'evening');
  if (evening === undefined) {
    return rows.map((candidate) => (candidate.key === key ? given : candidate));
  }
  return rows.flatMap((candidate) =>
    candidate.key === key ? [] : candidate.key === evening.key ? [given, candidate] : [candidate],
  );
};

/**
 * A van GIVEN on this screen taken off its row again — the van a save refused (§10.12, CIT's
 * «إزالة السيارة»): a row that took the van where it stands goes back to «بدون سيارة». A van's own row (merged into, or saved with it)
 * → the rows as they were, the same array: «تراجع» takes that back. Its other shift's row that took
 * the van where it stands on this screen too, the two holding one token — a pair given a van (rev 5),
 * or a row and the row «+» added for it — goes back with it, the two a pair again by that token. A
 * listed van left with no row by it has its blank row again: the roster lists every van. Two rows that each took the van on their own hold none: the other keeps its van.
 */
export const atmReleaseVan = (
  rows: readonly AtmPlanRow[],
  original: readonly AtmPlanRow[],
  key: string,
): readonly AtmPlanRow[] => {
  const row = rows.find((candidate) => candidate.key === key);
  if (row === undefined || row.vehicleId === null) return rows;
  const id = row.vehicleId;
  const givenHere = (candidate: AtmPlanRow): boolean =>
    candidate.key !== atmMainKey(id) &&
    candidate.key !== atmEveningKey(id) &&
    !original.some((was) => was.key === candidate.key && was.vehicleId === id);
  if (!givenHere(row)) return rows;
  const partner = atmPartnerOf(rows, row);
  const together =
    partner !== null &&
    givenHere(partner) &&
    row.pairToken !== null &&
    partner.pairToken === row.pairToken;
  const tie = together ? row.pairToken : null;
  const released = rows.map((candidate) =>
    candidate.key === key || (together && candidate.key === partner.key)
      ? {
          ...candidate,
          vehicleId: null,
          vehicleCode: null,
          onRoster: false,
          drivers: [],
          uncoded: null,
          isAtmVan: false,
          pairToken: tie,
        }
      : candidate,
  );
  const listed = original.find((was) => was.vehicleId === id && was.onRoster);
  if (listed === undefined || released.some((other) => other.vehicleId === id)) return released;
  const held = released.some((other) => other.crewId === listed.crewId);
  const blank = { ...emptied(listed), crewId: held ? null : listed.crewId };
  return released.flatMap((candidate) =>
    candidate.key === key ? [blank, candidate] : [candidate],
  );
};

// ── The save ───────────────────────────────────────────────────────────────────────────────────

/** CIT's `sameRow`, and the shift, the sector and the pair token. */
export const atmSameRow = (a: AtmPlanRow, b: AtmPlanRow): boolean =>
  sameRow(a, b) && a.shift === b.shift && a.sectorId === b.sectorId && a.pairToken === b.pairToken;

/**
 * Is the row something to save (§10.7)? A person, any field, an evening row, a shift other than
 * «صباحي», or an off-roster van with no evening row (the van is its content). Not: a blank «صباحي»
 * row of a roster van, or of a van whose evening row holds it; a NEW row without a van that
 * holds no person and no field, whatever its shift — the server creates none (`isNothing`, §8.7). A
 * saved row without a van keeps its shift as content: the server updates it. Either row of a pair
 * (rev 5) is content: the two hold the pair, blank or not.
 */
export const isAtmContent = (rows: readonly AtmPlanRow[], row: AtmPlanRow): boolean => {
  if (row.vehicleId === null && atmPartnerOf(rows, row) !== null) return true;
  if (row.vehicleId === null && row.crewId === null) {
    return !(isBlankRow(row) && row.sectorId === null);
  }
  if (!atmIsBlank(row)) return true;
  if (row.vehicleId === null) return false;
  if (row.onRoster) return false;
  return !rows.some((other) => other.vehicleId === row.vehicleId && other.shift === 'evening');
};

/**
 * «حفظ (n)»: the rows that differ from the server's — a row added here counted only when it is
 * content — and the saved rows no row on screen is any more. §22 S14.5 (§22.9.1): removing a
 * PROJECTED row is a change too — a row of the server's that is content, has no saved id, and whose
 * key the draft no longer holds (a projected off-roster van, an evening row). On a saved day no such
 * row exists (a row there without a saved id is a blank listed main row, which is not content), so
 * its counts are as before.
 */
export const atmChangeCount = (
  rows: readonly AtmPlanRow[],
  original: readonly AtmPlanRow[],
): number => {
  const before = new Map(original.map((row) => [row.key, row]));
  // A row added here that is not content is not sent: the saved row it took the id of goes.
  const held = new Set(
    rows
      .filter((row) => before.has(row.key) || isAtmContent(rows, row))
      .map((row) => row.crewId)
      .filter((id) => id !== null),
  );
  const keys = new Set(rows.map((row) => row.key));
  const changed = rows.filter((row) => {
    const was = before.get(row.key);
    return was === undefined ? isAtmContent(rows, row) : !atmSameRow(row, was);
  }).length;
  const gone = original.filter((row) => row.crewId !== null && !held.has(row.crewId)).length;
  const projectedGone = original.filter(
    (row) => row.crewId === null && !keys.has(row.key) && isAtmContent(original, row),
  ).length;
  return changed + gone + projectedGone;
};

/**
 * A row the planner changed, under a new answer: the server's facts about it refreshed (the van's
 * code, drivers, roster, ATM mark, saved id) — but only facts about what the row still IS — and its
 * pair token (rev 5) when the planner left it as it was: another desk's «+» on it, or its bin of the
 * row's «مسائي» row, holds.
 */
const refreshFacts = (
  local: AtmPlanRow,
  was: AtmPlanRow | undefined,
  answer: AtmPlanRow,
): AtmPlanRow => {
  const sameVan = local.vehicleId === answer.vehicleId;
  const ownCrew = was === undefined || local.crewId === was.crewId;
  return {
    ...local,
    ...(sameVan
      ? {
          vehicleCode: answer.vehicleCode,
          drivers: answer.drivers,
          onRoster: answer.onRoster,
          uncoded: answer.uncoded ?? null,
          isAtmVan: answer.isAtmVan,
        }
      : {}),
    crewId: ownCrew ? answer.crewId : local.crewId,
    pairToken:
      was !== undefined && local.pairToken === was.pairToken ? answer.pairToken : local.pairToken,
  };
};

/**
 * A van's saved row whose shift ANOTHER desk switched between the van's two slots answers under the
 * van's other key: the draft and its base follow it there, by its saved id, so that it is compared
 * with itself and no row of the van takes another's id. So does a row of the standing crew an unsaved
 * day showed (it has no id): the answer's row that differs from it by its shift alone. A row already
 * under that key — one the other desk deleted, or one of this screen's — steps aside under a key of
 * its own (`fresh`); one that already stands where the answer has it stays: the draft after this
 * desk's own save is the answer, over a base from before it.
 */
const followMoved = (
  draft: readonly AtmPlanRow[],
  base: readonly AtmPlanRow[],
  next: readonly AtmPlanRow[],
  fresh: (key: string) => string,
): { draft: readonly AtmPlanRow[]; base: readonly AtmPlanRow[] } => {
  const now = new Map(next.map((row) => [row.crewId, row]));
  const answered = new Set(next.map((row) => row.key));
  const switched = (was: AtmPlanRow): AtmPlanRow | undefined =>
    answered.has(was.key) || atmIsBlank(was)
      ? undefined
      : next.find((row) => atmSameRow({ ...was, crewId: row.crewId, shift: row.shift }, row));
  const moved = new Map<string, { id: string | null; key: string }>();
  for (const was of base) {
    if (was.vehicleId === null) continue;
    const answer = was.crewId === null ? switched(was) : now.get(was.crewId);
    if (answer?.vehicleId === was.vehicleId && answer.key !== was.key) {
      moved.set(was.key, { id: was.crewId, key: answer.key });
    }
  }
  if (moved.size === 0) return { draft, base };
  const aside = new Map([...moved.values()].map(({ key }): [string, string] => [key, fresh(key)]));
  const follow = (row: AtmPlanRow): AtmPlanRow => {
    if (row.crewId !== null && now.get(row.crewId)?.key === row.key) return row;
    const to = moved.get(row.key);
    const key = to !== undefined && to.id === row.crewId ? to.key : aside.get(row.key);
    return key === undefined ? row : { ...row, key };
  };
  return { draft: draft.map(follow), base: base.map(follow) };
};

/**
 * A NEW answer under an unsaved draft (another desk's save, a reconnect, a refusal's re-read) — CIT's
 * `rebaseDraft` rule with `atmSameRow`: an untouched row takes the answer, a touched one keeps the
 * planner's version with its facts refreshed, a row new on the server is added, the planner's own rows
 * the server does not have stay — a van's beside its other row, the rest at the end. Untouched
 * everywhere → the answer itself.
 *
 * A van's row may take either of the van's slots (2026-12-23), so a key alone does not say that two
 * rows are one: a row ANOTHER desk made (`theirs`) where this screen's base had a blank row or
 * another is never written over by a row of this screen's in the van's other slot, nor left out —
 * the save sends the whole day, and would delete it unseen. Both are drawn, and two rows of one
 * shift are said before the save (`VAN_SHIFT_TAKEN`). And a listed van always keeps a row.
 */
export const rebaseAtmDraft = (
  draft: readonly AtmPlanRow[],
  base: readonly AtmPlanRow[],
  next: readonly AtmPlanRow[],
): readonly AtmPlanRow[] => {
  const touchedIn =
    (before: ReadonlyMap<string, AtmPlanRow>) =>
    (row: AtmPlanRow): boolean => {
      const was = before.get(row.key);
      return was === undefined || !atmSameRow(row, was);
    };
  const drafted = new Set(draft.map((row) => row.key));
  if (
    !draft.some(touchedIn(new Map(base.map((row) => [row.key, row])))) &&
    base.every((row) => drafted.has(row.key))
  ) {
    return next;
  }
  const keys = new Set([...draft, ...base, ...next].map((row) => row.key));
  const fresh = (key: string): string => {
    let own = `own:${key}`;
    while (keys.has(own)) own = `own:${own}`;
    keys.add(own);
    return own;
  };
  const followed = followMoved(draft, base, next, fresh);
  const before = new Map(followed.base.map((row) => [row.key, row]));
  const mine = new Map(followed.draft.map((row) => [row.key, row]));
  const touched = touchedIn(before);

  const out: AtmPlanRow[] = [];
  const own: AtmPlanRow[] = [];
  /** A listed van's row this screen took off: it stands for the van if nothing else does. */
  const standIns = new Set<AtmPlanRow>();
  for (const row of next) {
    const local = mine.get(row.key);
    const was = before.get(row.key);
    const theirs =
      row.crewId !== null &&
      row.crewId !== local?.crewId &&
      (was === undefined || (was.crewId === null ? atmIsBlank(was) : was.crewId !== row.crewId));
    if (local === undefined) {
      if (was === undefined || theirs) out.push(row);
      else if (row.vehicleId !== null && row.onRoster) {
        const standIn = emptied(row);
        standIns.add(standIn);
        out.push(standIn);
      }
    } else if (!touched(local)) {
      out.push(row);
    } else if (theirs && atmVanSlotOf(local.shift) !== atmVanSlotOf(row.shift)) {
      out.push(row);
      own.push({ ...local, key: fresh(local.key) });
    } else {
      out.push(refreshFacts(local, was, row));
    }
  }
  const answered = new Set(next.map((row) => row.key));
  own.push(...followed.draft.filter((row) => !answered.has(row.key) && touched(row)));
  const live = new Set(next.map((row) => row.crewId));
  const listed = new Set(next.map((row) => row.vehicleId));
  for (const row of own) {
    // Its saved row gone while its van is still on the board — another desk took it off, or it is
    // drawn above: a new row now. A van gone from the board keeps the id (`toAtmStandingPlan`).
    const gone =
      row.vehicleId !== null &&
      row.crewId !== null &&
      listed.has(row.vehicleId) &&
      !(live.has(row.crewId) && !out.some((other) => other.crewId === row.crewId));
    const kept = gone ? { ...row, crewId: null } : row;
    const van = out.filter(
      (other) => kept.vehicleId !== null && other.vehicleId === kept.vehicleId,
    );
    // Both desks did the same — loaded the standing crew, switched a shift: one row says it.
    const already = van.some((other) =>
      atmSameRow({ ...kept, crewId: other.crewId, pairToken: other.pairToken }, other),
    );
    if (kept.crewId === null && already) continue;
    // Beside its van's other row, where the van stands: a main row above the evening row.
    const above = isMainRow(kept) ? van.find((other) => other.shift === 'evening') : undefined;
    const last = van.at(-1);
    const at =
      above !== undefined
        ? out.indexOf(above)
        : last !== undefined
          ? out.indexOf(last) + 1
          : out.length;
    out.splice(at, 0, kept);
  }
  // A blank row says only that its van has none: one drawn beside the van's own main row goes.
  return out.filter((row, at) => {
    if (row.vehicleId === null || !row.onRoster || !atmIsBlank(row)) return true;
    const others = out.filter((other) => other !== row && other.vehicleId === row.vehicleId);
    if (standIns.has(row)) {
      return others.every((other) => standIns.has(other) && out.indexOf(other) > at);
    }
    return !others.some((other) => isMainRow(other) && !atmIsBlank(other));
  });
};

/** The rows «حفظ» sends, and the row each came from (`keys[i]` is `rows[i]`'s), for a refusal. */
export interface AtmSentRows {
  rows: SaveAtmCrewRow[];
  keys: string[];
}

/**
 * The rows «حفظ» sends (§22 S14.4, `SaveAtmCrewRow`): every row that is content, in the drawn order.
 * A row sends its pair token only while its pair is whole (rev 5): a token no other row answers goes
 * back as none. `toAtmPlan` sends them; the body checks them before the save (`atmCrewPlanIssues`)
 * and words a refusal over them (`atmPlanRefusal`).
 */
export const atmSentRows = (rows: readonly AtmPlanRow[]): AtmSentRows => {
  const sent = orderAtmRows(rows).filter((row) => isAtmContent(rows, row));
  return {
    rows: sent.map((row): SaveAtmCrewRow => ({
      ...(row.crewId === null ? {} : { id: row.crewId }),
      vehicleId: row.vehicleId,
      shift: row.shift,
      sectorId: row.sectorId,
      direction: row.direction,
      plannedTime: row.plannedTime,
      shiftTypeId: row.shiftTypeId,
      rowColour: row.rowColour,
      leaderEmployeeId: row.slots.captain[0] ?? null,
      specialist1EmployeeId: row.slots.specialist1[0] ?? null,
      specialist2EmployeeId: row.slots.specialist2[0] ?? null,
      pairToken: row.vehicleId === null && atmPartnerOf(rows, row) !== null ? row.pairToken : null,
    })),
    keys: sent.map((row) => row.key),
  };
};

/**
 * What «حفظ» sends (`SaveAtmCrewPlanSchema`): the whole day of the board — its rows as `atmSentRows`
 * answers them — with the board's `version` and its `filedAs` sent back exactly as the board
 * answered them (§8.7 step 1). `keys[i]` is the row `rows[i]` came from, for a refusal.
 */
export const toAtmPlan = (
  day: string,
  branchId: string,
  version: number,
  filedAs: readonly string[],
  rows: readonly AtmPlanRow[],
): { body: SaveAtmCrewPlan; keys: string[] } => {
  const sent = atmSentRows(rows);
  return {
    body: { branchId, date: day, version, filedAs: [...filedAs], rows: sent.rows },
    keys: sent.keys,
  };
};

// ── A refused save, on its row ───────────────────────────────────────────────────────────────────

/** The box of a row a refusal is about. */
export type AtmRefusalBox =
  'row' | 'vehicle' | 'shift' | 'sector' | 'direction' | 'type' | 'colour' | CrewSlot;

const BOX_OF: Readonly<Record<string, AtmRefusalBox>> = {
  id: 'row',
  vehicleId: 'vehicle',
  shift: 'shift',
  sectorId: 'sector',
  direction: 'direction',
  shiftTypeId: 'type',
  rowColour: 'colour',
  leaderEmployeeId: 'captain',
  specialist1EmployeeId: 'specialist1',
  specialist2EmployeeId: 'specialist2',
  pairToken: 'row',
};

const SLOT_OF_FIELD: Readonly<Record<string, AtmCrewSlotField>> = {
  leaderEmployeeId: 'leaderEmployeeId',
  specialist1EmployeeId: 'specialist1EmployeeId',
  specialist2EmployeeId: 'specialist2EmployeeId',
};

/** The plan codes of §8.1 (a CUSTOM detail's message) and the row-level ones of §8.7 steps 3 and 7. */
const PLAN_CODES = new Set([
  'DUPLICATE_ROW_ID',
  'SAME_PERSON_IN_ROW',
  'VAN_SHIFT_TAKEN',
  'PAIR_TAKEN',
  'PERSON_SHIFT_TAKEN',
  'UNKNOWN_ROW',
  'TOO_SMALL',
  'TOO_BIG',
]);
/** The plan codes that name the person in the slot (the one the browser sent there). */
const NAMES_PERSON = new Set(['SAME_PERSON_IN_ROW', 'PERSON_SHIFT_TAKEN']);

/** A refused save: the row and box it names (or none — said only), who, and in which words. */
export interface AtmPlanRefusal {
  /** The row's key on screen, or null — a refusal of the whole save (stale, a past day, reach). */
  key: string | null;
  box: AtmRefusalBox | null;
  /** The person the refusal names, ringed on that row. */
  employeeId?: string;
  /** The i18n key of its words, and what they name. */
  message: { key: string; vars: Record<string, string> };
}

const said = (key: string): AtmPlanRefusal => ({
  key: null,
  box: null,
  message: { key, vars: {} },
});

/**
 * A refused save → its row, box and words (App. A.3) — the board's, and (§22.7.4) the standing
 * page's, whose rows carry the board's field names. The server names a row by its place in the
 * save's `rows` (`body.rows.<i>.<field>`), the order `atmSentRows` sent them in (`sent.keys`). Its
 * codes arrive two ways (ATM's convention, `lib/map-errors.ts`): the service's own in the detail's
 * `code`, the plan schema's refinements as `CUSTOM` with the code in `message`. The person a plan code
 * names is the one the browser sent in that row's slot. `people` names a person, `vans` a van by its id
 * (when Fleet knows no car by it, the server names it by the id; when its Fleet code names nothing,
 * by that code). Null: nothing this board words.
 */
export const atmPlanRefusal = (
  failure:
    | { code?: string | undefined; details?: readonly ApiErrorDetail[] | undefined }
    | null
    | undefined,
  sent: AtmSentRows,
  people: (employeeId: string) => string,
  vans: (vehicleId: string) => string | null,
): AtmPlanRefusal | null => {
  const code = failure?.code;
  if (code === undefined) return null;
  if (code === ErrorCodes.ATM_CREW_PLAN_STALE) return said('atm.crew.error.ATM_CREW_PLAN_STALE');
  // §22 S14.6 (§22.7.4) — the standing page's save, in its own words, as the board's stale is.
  if (code === ErrorCodes.ATM_STANDING_CREW_STALE) {
    return said('atm.crew.error.ATM_STANDING_CREW_STALE');
  }
  if (code === ErrorCodes.ATM_CREW_DAY_IN_PAST) return said('atm.crew.error.ATM_CREW_DAY_IN_PAST');
  for (const detail of failure?.details ?? []) {
    if (detail.code === 'OUT_OF_REACH') return said('atm.crew.refusal.OUT_OF_REACH');
    const at = /^body\.rows\.(\d+)\.(\w+)$/.exec(detail.field ?? '');
    if (at === null) continue;
    const index = Number(at[1]);
    const field = at[2] as string;
    const key = sent.keys[index];
    const row = sent.rows[index];
    const box = BOX_OF[field];
    if (key === undefined || row === undefined || box === undefined) continue;
    const slotField = SLOT_OF_FIELD[field];
    const inSlot = slotField === undefined ? null : row[slotField];
    const named = (
      words: string,
      vars: Record<string, string> = {},
      employeeId?: string,
    ): AtmPlanRefusal => ({
      key,
      box,
      ...(employeeId === undefined ? {} : { employeeId }),
      message: { key: words, vars },
    });
    if (code === ErrorCodes.VALIDATION_FAILED) {
      const plan = detail.code === 'CUSTOM' ? detail.message : detail.code;
      if (!PLAN_CODES.has(plan)) continue;
      if (NAMES_PERSON.has(plan) && inSlot !== null) {
        return named(`atm.crew.refusal.plan.${plan}`, { name: people(inSlot) }, inSlot);
      }
      return named(`atm.crew.refusal.plan.${plan}`);
    }
    // A refused or taken van, named as the page names it (`vanName`) when the server's word would
    // not name it: the id of a car Fleet does not know, or a Fleet code that names nothing («0000»,
    // blank) — the page says such a van by its plate (Round 32; the second code review of §22 for
    // REFUSED, the third for TAKEN).
    const van = (): string =>
      row.vehicleId !== null &&
      (detail.message === row.vehicleId || vehicleCodeNamesNothing(detail.message))
        ? (vans(row.vehicleId) ?? detail.message)
        : detail.message;
    if (code === ErrorCodes.ATM_CREW_VEHICLE_REFUSED) {
      return named(`atm.crew.refusal.vehicle.${detail.code}`, { code: van() });
    }
    if (code === ErrorCodes.ATM_CREW_PERSON_REFUSED) {
      return named(
        `atm.crew.refusal.person.${detail.code}`,
        { name: people(detail.message) },
        detail.message,
      );
    }
    if (code === ErrorCodes.ATM_CREW_VEHICLE_TAKEN) {
      return named('atm.crew.error.ATM_CREW_VEHICLE_TAKEN', { code: van() });
    }
    if (code === ErrorCodes.ATM_CREW_PERSON_TAKEN) {
      return named(
        'atm.crew.error.ATM_CREW_PERSON_TAKEN',
        { name: people(detail.message) },
        detail.message,
      );
    }
    if (
      code === ErrorCodes.ATM_CREW_UNKNOWN_SECTOR ||
      code === ErrorCodes.ATM_CREW_UNKNOWN_SHIFT_TYPE
    ) {
      return named(`atm.crew.error.${code}`);
    }
    // docs/12-planning/atm-crew-lists.md §5.4 — `NOT_A_LINE`, or `NOT_ACTIVE`: a line stopped since.
    if (code === ErrorCodes.ATM_CREW_DIRECTION_NOT_A_LINE) {
      return named(`atm.crew.refusal.direction.${detail.code}`);
    }
  }
  return null;
};

// ── The people ───────────────────────────────────────────────────────────────────────────────────

/**
 * The one adapter from an ATM person to what the CIT board's pieces read (§10.7): a leader is
 * «قائد» (`isCaptain`), anybody else a specialist (D7), and no other requirement is held — ATM's crew
 * has no «متطلبات الطاقم» record (A5) — so every chip, pool and card reads a green leader or a red
 * specialist (`CrewPlanChip`), with no flag. §20 (the owner, 2026-12-06: «هيعلم على الناس بس اللى
 * عنده ان يكون قائد او اخصائى»): «أخصائي» (`isSpecialist`) only when it is RECORDED on «القادة
 * والأخصائيون» — somebody with no role recorded holds neither mark, so he is in neither pool and no
 * slot's list offers him; where he already sits he still reads red (D7). §21 (RT-7, RT-16): a
 * reserve («احتياطي», «خانة القائد بس») is `isCaptain` and not `isSpecialist` — CIT's pieces read him
 * a captain-only: in «القادة», marked, fitting «القائد» only; P9 gives him his tone and word. §27:
 * «اسم الشهرة» goes with him, for the pieces' searches to find.
 */
export const atmCrewMember = (
  person: AtmCrewPersonDto,
): OperationsCrewMemberDto & { nickname: string | null } => ({
  employeeId: person.employeeId,
  code: person.code,
  fullNameAr: person.fullNameAr,
  nickname: person.nickname,
  status: person.status,
  jobTitle: person.jobTitle,
  phone: person.phone,
  branchId: person.branchId,
  requirements: {
    id: `atm-role:${person.employeeId}`,
    employeeId: person.employeeId,
    isCaptain: person.role === 'leader' || person.role === 'reserve',
    isSpecialist: person.role === 'specialist' && person.roleRecorded,
    hasWeapon: false,
    hasSignature: false,
    hasLicense: false,
    hasTemporaryLicense: false,
    isOpsAdmin: false,
    isNewJoiner: false,
    isAssignedSpecialTask: false,
    isPriority: false,
    notes: null,
    version: 0,
    createdAt: '',
    updatedAt: '',
  },
  hasWeapon: false,
  hasLicense: false,
  hasTemporaryLicense: false,
  assignedVehicleId: null,
  availability: person.availability,
});

/**
 * CIT's role words (the shared pieces') for an ATM role: a leader is CIT's `captain`, and so (§21) is
 * a reserve — he fits «القائد» only, as a captain-only does; a specialist is CIT's `specialist`.
 */
export const citRoleOf = (role: AtmCrewRole): CrewRole =>
  role === 'specialist' ? 'specialist' : 'captain';

/**
 * A seat a role does not fit (B2), in the shared pieces' words — a leader or (§21) a reserve in a
 * specialist's slot (`notSpecialist`): a specialist in the leader's slot is not marked.
 */
export const atmWrongSlotOf = (role: AtmCrewRole, slot: CrewSlot): WrongSlot | null =>
  atmCrewSlotFits(role, ATM_SLOT_OF[slot]) ? null : 'notSpecialist';

/** One pool as the ATM board lists it (§21, RT-10): its own part, then the reserves' tail. */
export interface AtmPoolListing {
  /** The pool's own people as `listPool` lists them — for «القادة», the leaders only. */
  listed: OperationsCrewMemberDto[];
  /** «القادة»'s tail: every reserve, listed after every leader; empty for «الأخصائيون». */
  reserves: { listed: OperationsCrewMemberDto[]; total: number };
  /** Both parts, counted before the search, as `listPool`'s are. */
  total: number;
  /** «متاح N» — both parts: on no row and not away. */
  free: number;
}

/**
 * The leaders' pool with the reserves at the very end — the owner, 2026-12-08: «الاحتياطى يظهر مكان
 * القائد بس فى الاخر خالص» — after every leader, the placed and the away ones included; inside each
 * part the pool's own order (free, placed, away; CIT's `listPool`, not edited). `total` and `free`
 * add both parts before the search; `reserves.total` is every reserve of the pool before the search;
 * the search narrows both. «الأخصائيون» is `listPool` as before, with an empty tail. `isReserve`:
 * the page's own reading of the ATM role (`roleOf(id) === 'reserve'`).
 */
export const atmPoolListing = (
  crew: readonly OperationsCrewMemberDto[],
  pool: PlanPool,
  rows: readonly PlanRow[],
  query: PlanPoolQuery,
  isReserve: (employeeId: string) => boolean,
): AtmPoolListing => {
  if (pool !== 'captains') {
    return { ...listPool(crew, pool, rows, query), reserves: { listed: [], total: 0 } };
  }
  const leaders = listPool(
    crew.filter((member) => !isReserve(member.employeeId)),
    pool,
    rows,
    query,
  );
  const reserves = listPool(
    crew.filter((member) => isReserve(member.employeeId)),
    pool,
    rows,
    query,
  );
  return {
    listed: leaders.listed,
    reserves: { listed: reserves.listed, total: reserves.total },
    total: leaders.total + reserves.total,
    free: leaders.free + reserves.free,
  };
};

// ── Marks and names ──────────────────────────────────────────────────────────────────────────────

/**
 * DA-16 — what a row holding anybody is short of: its leader, and how many specialists (0–2). Null
 * for a row nobody is on yet, and for a full one; the save never refuses a short crew.
 */
export const atmRowShortfall = (
  row: AtmPlanRow,
): { leader: boolean; specialists: number } | null => {
  if (rowPeople(row).length === 0) return null;
  const leader = row.slots.captain.length === 0;
  const specialists = Math.max(0, 2 - row.slots.specialist1.length - row.slots.specialist2.length);
  return !leader && specialists === 0 ? null : { leader, specialists };
};

/**
 * The ⚠'s words (App. A.3): «لا يوجد قائد بعد» and CIT's «ينقصها أخصائي» / «ينقصها أخصائيان», joined
 * by « · » as CIT's `shortText` does. Null when the row is not short.
 */
export const atmShortWords = (
  short: { leader: boolean; specialists: number } | null,
  t: (key: string) => string,
): string | null => {
  if (short === null) return null;
  return [
    short.leader ? t('atm.crew.short.leader') : null,
    short.specialists === 2
      ? t('operations.crewPlan.short.specialists2')
      : short.specialists === 1
        ? t('operations.crewPlan.short.specialists1')
        : null,
  ]
    .filter((part): part is string => part !== null)
    .join(' · ');
};

/**
 * DA-24 — «بدون سيارة (n)»: a row without a van's place among the board's own rows without one, from
 * 1 — the saved ones in creation order, then the rows added here. A pair's «مسائي» row (rev 5) is
 * not counted: it is named by its «صباحي» row's number, as a van's evening row by its van. Null for a
 * row with a van.
 */
export const atmLooseNumber = (rows: readonly AtmPlanRow[], key: string): number | null => {
  const mains = new Set<string>();
  for (const row of rows) {
    if (row.vehicleId === null && row.pairToken !== null && row.shift !== 'evening') {
      mains.add(row.pairToken);
    }
  }
  const tied = (row: AtmPlanRow): boolean =>
    row.shift === 'evening' && row.pairToken !== null && mains.has(row.pairToken);
  const self = rows.find((row) => row.key === key);
  if (self === undefined || self.vehicleId !== null) return null;
  const named = tied(self) ? (atmPartnerOf(rows, self) ?? self) : self;
  const at = rows
    .filter((row) => row.vehicleId === null && !tied(row))
    .findIndex((row) => row.key === named.key);
  return at === -1 ? null : at + 1;
};

// ── «تبديل بين سيارتين» (P6) ────────────────────────────────────────────────────────────────────

/** B2 in the swap's terms: CIT's role names, as `atmCrewMember` gives them (a leader is `captain`). */
export const atmFitsForSwap = (role: CrewRole, slot: CrewSlot): boolean =>
  atmCrewSlotFits(role === 'captain' ? 'leader' : 'specialist', ATM_SLOT_OF[slot]);

/** One person a slot, B2, and the ATM row's fields in the cards' order — «القطاع» first, no notes. */
export const ATM_SWAP_MODEL: SwapModel<AtmPlanRow> = {
  capacity: ATM_SLOT_CAPACITY,
  fits: atmFitsForSwap,
  fields: ['sectorId', 'direction', 'plannedTime', 'shiftTypeId', 'rowColour'],
};
