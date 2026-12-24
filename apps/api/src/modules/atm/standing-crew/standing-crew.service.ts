// «الطاقم الثابت للصراف الآلي» — the standing page's read and its save (docs/12-planning/atm-crew-board.md
// §22.7.3, §22.7.5, SC-1…SC-7, SC-17, SC-18, SC-20, SC-27, SC-28).
//
// «/atm/crew-board عاوز اعمل منها الطاقم الثابت برضو» (ST-req), «لا عاوزها زى الحركه كدا» (ST-shape):
// one branch, no date; every active ATM van of the branch is a row (SC-4), its standing main row and
// its standing «مسائي» row (ST-shifts), every field of the board's row kept, the colour included
// (ST-fields, ST-colour). The board shows it by itself on every day not yet saved (ST-alone,
// crew/crew.service.ts `read()`); this page only keeps it. A branch has two (§26, «يبقى فى اتنين طقم ثابت
// مش واحد»): each is read and saved here alone, under its own version, and never touches the other. The
// board shows the first by itself; either is loaded onto a day by its button.
//
// «لا تعتمد على إدخال branchId من الـfrontend كحقيقة أمنية»: the board's reach and write rule exactly
// (crew/crew-branch.ts, SC-5). The save is the board's whole-day save without the day (SC-6, SC-7):
// the whole page under a version, the board's newly-placed checks over the same pure functions
// (crew/crew-plan-checks.ts) with no workshop and no absence — "a car in the workshop today still has
// a standing crew" (Fleet, fixed-roster.service.ts). Every refusal writes nothing.
import {
  ErrorCodes,
  atmVanSlotOf,
  cairoYmd,
  isUnidentified,
  uncodedOf,
  ymdToUtcDate,
  type AtmCrewVanSlot,
  type AtmStandingCrewDto,
  type AtmStandingCrewQuery,
  type AtmStandingCrewResultDto,
  type AtmStandingOrdinal,
  type AtmStandingVanDto,
  type SaveAtmStandingCrew,
  type SaveAtmStandingRow,
} from '@ecms/contracts';
import { Types } from 'mongoose';
import { AppError, ValidationError } from '../../../shared/errors';
import { isDuplicateKeyError } from '../../../shared/base/index-sync';
import { diffChanges } from '../../../shared/utils/diff';
import { type AuthContext } from '../../../shared/types';
import { auditService } from '../../../platform/audit';
import { unitOfWork } from '../../../platform/kernel/unit-of-work';
import {
  atmOperationIds,
  atmVans,
  vanFacts,
  vansInWorkshop,
  vehicleTypeNames,
  type FleetKindVehicle,
} from '../fleet-boundary';
import { activeAreaNames } from '../operations-boundary';
import {
  activeTypes,
  boardSectors,
  boardTypes,
  offeredSectors,
  readAtmCrewLists,
} from '../crew-lists/crew-lists.reads';
import { directionsToStore } from '../crew-lists/directions-to-store';
import {
  atmCrewPlans,
  requireAtmCrewPlannable,
  requireAtmCrewReadable,
  type AtmCrewBranch,
} from '../crew/crew-branch';
import { atmCrewPeople } from '../crew/crew-people';
import {
  AtmVanSlots,
  catalogRefusalDetails,
  newlyChosen,
  newlyPlacedPeople,
  newlyPlacedVans,
  personRefusalDetails,
  unknownRowDetails,
  vanRefusalDetails,
  type AtmSavedRow,
} from '../crew/crew-plan-checks';
import { signalCrewBoard } from '../crew/crew-signals';
import { storedOrdinal, type AtmStandingCrewDoc } from './standing-crew.model';
import { atmStandingCrewRepository } from './standing-crew.repository';
import {
  atmStandingRowFacts,
  atmStandingRowsStamp,
  atmStandingSnapshot,
  toAtmStandingRowDto,
  type AtmStandingRowFacts,
} from './standing-crew-snapshot';

/** SC-18 — a literal pair, so the realtime registry's source scan finds the topic. */
const entityRef = (id: string) => ({
  moduleId: 'atm',
  entityType: 'standingCrew',
  entityId: id,
});

/**
 * 409 — another desk saved the page, or Fleet moved a van a named row holds, or one holding standing
 * rows onto the page, or the rows of a van the page drew changed elsewhere, since the read.
 */
const stale = (): AppError =>
  new AppError(
    ErrorCodes.ATM_STANDING_CREW_STALE,
    409,
    'the standing crew of this branch changed since it was read — reload it and save again',
  );

const lower = (id: string | null): string | null => (id === null ? null : id.toLowerCase());

/** A row of the body with every id as the server spells ids — lowercased. */
const normalized = (row: SaveAtmStandingRow): SaveAtmStandingRow => ({
  ...row,
  ...(row.id === undefined ? {} : { id: row.id.toLowerCase() }),
  vehicleId: row.vehicleId.toLowerCase(),
  sectorId: lower(row.sectorId),
  shiftTypeId: lower(row.shiftTypeId),
  leaderEmployeeId: lower(row.leaderEmployeeId),
  specialist1EmployeeId: lower(row.specialist1EmployeeId),
  specialist2EmployeeId: lower(row.specialist2EmployeeId),
});

/** A saved standing row as the board's checks read a saved row. */
const toSavedRow = (doc: AtmStandingCrewDoc): AtmSavedRow => {
  const facts = atmStandingRowFacts(doc);
  return {
    id: String(doc._id),
    vehicleId: facts.vehicleId,
    shift: facts.shift,
    sectorId: facts.sectorId,
    shiftTypeId: facts.shiftTypeId,
    leaderEmployeeId: facts.leaderEmployeeId,
    specialist1EmployeeId: facts.specialist1EmployeeId,
    specialist2EmployeeId: facts.specialist2EmployeeId,
  };
};

/** Everybody a standing row seats, in slot order. */
const seatsOf = (doc: AtmStandingCrewDoc): string[] =>
  [doc.leaderEmployeeId, doc.specialist1EmployeeId, doc.specialist2EmployeeId]
    .filter((id) => id != null)
    .map(String);

const oidOrNull = (id: string | null): Types.ObjectId | null =>
  id === null ? null : new Types.ObjectId(id);

/** A row's next state as the collection stores it — its crew's (§26), `vanSlot` derived (SC-2). */
const toStored = (
  next: AtmStandingRowFacts,
  ordinal: AtmStandingOrdinal,
): Partial<AtmStandingCrewDoc> => ({
  vehicleId: new Types.ObjectId(next.vehicleId),
  ordinal: storedOrdinal(ordinal),
  shift: next.shift,
  vanSlot: atmVanSlotOf(next.shift),
  sectorId: oidOrNull(next.sectorId),
  direction: next.direction,
  plannedTime: next.plannedTime,
  shiftTypeId: oidOrNull(next.shiftTypeId),
  rowColour: next.rowColour,
  leaderEmployeeId: oidOrNull(next.leaderEmployeeId),
  specialist1EmployeeId: oidOrNull(next.specialist1EmployeeId),
  specialist2EmployeeId: oidOrNull(next.specialist2EmployeeId),
});

/**
 * §22.7.3 — a main row with nothing but its van is nothing to keep: a new one is not created, and a
 * saved one sent so is deleted. The web's rule (`atmIsBlank`: no person, no field, no colour, shift
 * «صباحي» — a listed van's blank main row is never sent), so a row that holds nothing never brings an
 * off-roster van onto every day (SC-11). A blank evening row, and a «صباحي ومسائي» row, are content.
 */
const isNothing = (next: AtmStandingRowFacts): boolean =>
  next.shift === 'morning' &&
  next.sectorId === null &&
  next.direction === null &&
  next.plannedTime === null &&
  next.shiftTypeId === null &&
  next.rowColour === null &&
  next.leaderEmployeeId === null &&
  next.specialist1EmployeeId === null &&
  next.specialist2EmployeeId === null;

interface PendingAudit {
  entityId: string;
  action: 'create' | 'update' | 'delete';
  changes: ReturnType<typeof diffChanges>;
}

const vanName = (car: FleetKindVehicle) => ({
  vehicleCode: car.code,
  plateNumber: car.plateNumber,
  typeId: car.typeId,
});

class AtmStandingCrewService {
  /** `GET /atm/standing-crew?branchId=&ordinal=` (§22.7.5) — the branch checked against the reach first. */
  async page(
    query: AtmStandingCrewQuery,
    ctx: AuthContext,
    now: Date = new Date(),
  ): Promise<AtmStandingCrewDto> {
    const branch = await requireAtmCrewReadable(ctx, query.branchId, 'query.branchId');
    return this.read(branch, query.ordinal, ctx, now);
  }

  /** The page of a branch already resolved and checked (§22.7.5 steps 2–6). */
  private async read(
    branch: AtmCrewBranch,
    ordinal: AtmStandingOrdinal,
    ctx: AuthContext,
    now: Date,
  ): Promise<AtmStandingCrewDto> {
    // Step 2 — the head FIRST, on its own (the board's order, §8.6 step 2): a save committing
    // between the two reads gives newer rows under the older version, so the next save is a 409,
    // never the reverse. Then the catalogs, the vans and their live rows.
    const version = await atmStandingCrewRepository.headVersion(branch.branchId, ordinal);
    const [operationIds, lists, directions, typeNames] = await Promise.all([
      atmOperationIds(),
      readAtmCrewLists(),
      activeAreaNames(),
      vehicleTypeNames(),
    ]);
    const vans = await atmVans([branch.branchId], operationIds);
    const rows = await atmStandingCrewRepository.liveForVehicles(
      vans.map((car) => car.vehicleId),
      ordinal,
    );

    // Step 3 — every van with its two standing rows, in Fleet's code order; a van whose code and
    // plate both name nothing is left out and counted unless a standing row holds it (SC-28).
    const held = new Set(rows.map((row) => String(row.vehicleId)));
    const unidentified = vans.filter(
      (car) => !held.has(car.vehicleId) && isUnidentified(vanName(car)),
    );
    const shown = vans.filter((car) => !unidentified.includes(car));
    const rowOf = (vehicleId: string, slot: AtmCrewVanSlot) => {
      const found = rows.find(
        (row) => String(row.vehicleId) === vehicleId && atmVanSlotOf(row.shift) === slot,
      );
      return found === undefined ? null : toAtmStandingRowDto(found);
    };
    const standingVans: AtmStandingVanDto[] = shown.map((car) => ({
      vehicleId: car.vehicleId,
      vehicleCode: car.code,
      uncoded: uncodedOf(vanName(car), typeNames),
      main: rowOf(car.vehicleId, 'main'),
      evening: rowOf(car.vehicleId, 'evening'),
    }));

    // Step 4 — today's workshop, context only (SC-20).
    const shownIds = shown.map((car) => car.vehicleId);
    const inWorkshop =
      shownIds.length === 0
        ? new Set<string>()
        : await vansInWorkshop(shownIds, ymdToUtcDate(cairoYmd(now)));

    // Step 5 — the people: the branch's ATM crew and everybody the rows seat, nobody away (SC-27).
    const seated = [...new Set(rows.flatMap(seatsOf))];
    const { people, source, notInCrew } = await atmCrewPeople(branch.branchId, seated);

    return {
      branch: { id: branch.branchId, name: branch.name },
      ordinal,
      // Step 6 — DA-23 without the past-day term: the standing crew is no day's.
      canPlan: atmCrewPlans(ctx, branch.branchId),
      version,
      filedAs: [branch.branchId],
      vans: standingVans,
      workshopVehicleIds: shownIds.filter((id) => inWorkshop.has(id)),
      unidentifiedVehicles: unidentified.length,
      rowsStamp: atmStandingRowsStamp(rows),
      people: people.map((person) => ({ ...person, availability: null })),
      peopleSource: source,
      notInCrew,
      sectors: boardSectors(
        lists,
        branch.branchId,
        new Set(rows.flatMap((row) => (row.sectorId == null ? [] : [String(row.sectorId)]))),
      ),
      directions,
      shiftTypes: boardTypes(lists),
    };
  }

  /**
   * `POST /atm/standing-crew` (§22.7.3) — the whole page of one branch. Every refusal writes
   * nothing. Fleet's and HR's facts are read before the transaction: hints for the wording.
   */
  async save(
    input: SaveAtmStandingCrew,
    ctx: AuthContext,
    now: Date = new Date(),
  ): Promise<AtmStandingCrewResultDto> {
    // Step 1 — the write rule (400 / 403), then the `filedAs` the page answered: its own branch.
    const branch = await requireAtmCrewPlannable(ctx, input.branchId);
    if (input.filedAs.some((id) => id.toLowerCase() !== branch.branchId)) throw stale();
    const { ordinal } = input;
    const rows = input.rows.map(normalized);

    // Step 2 — the page's vans read again and this crew's live rows on them (§26: the other crew's are
    // not this page's to see or delete); every id names a live standing row (400 `UNKNOWN_ROW`), of
    // this crew and one of the page's vans (else Fleet moved it since the read: 409 stale),
    // every van holding one is a van the page drew (else it joined since the read: 409 stale), and
    // the rows are the ones the page drew (else another page wrote them since the read: 409 stale).
    const operations = await atmOperationIds();
    const vans = await atmVans([branch.branchId], operations);
    const pageVans = new Set(vans.map((car) => car.vehicleId));
    const savedDocs = await atmStandingCrewRepository.liveForVehicles([...pageVans], ordinal);
    const savedById = new Map(savedDocs.map((doc) => [String(doc._id), doc]));
    const ids = rows.flatMap((row) => (row.id === undefined ? [] : [row.id]));
    const namedDocs = ids.length === 0 ? [] : await atmStandingCrewRepository.liveByIds(ids);
    const unknown = unknownRowDetails(
      rows,
      new Map(namedDocs.map((doc) => [String(doc._id), toSavedRow(doc)])),
    );
    if (unknown.length > 0) throw new ValidationError(unknown);
    if (ids.some((id) => !savedById.has(id))) throw stale();
    // A van of the page holding a live standing row that the page did not draw (`vehicleIds`):
    // Fleet moved it in, or made it an active ATM van again, since the read — and Fleet never moves
    // the head. Its rows arrive with it (SC-4), so they are never deleted unseen: 409 stale (code
    // review of §22, 2026-12-09).
    const drawn = new Set(input.vehicleIds.map((id) => id.toLowerCase()));
    if (savedDocs.some((doc) => !drawn.has(String(doc.vehicleId)))) throw stale();
    // A van the page drew whose rows another page wrote meanwhile: Fleet moved it to another branch
    // since the read, that branch's page changed, added or deleted its rows (moving that branch's
    // head alone), and Fleet moved it back. The head and the vans all still match, so
    // step 8 would write the page's old rows over them and delete the new ones, unseen. The rows
    // themselves tell it: their stamp is not the one the page read — 409 stale (SC-4; second code
    // review of §22, 2026-12-13).
    if (atmStandingRowsStamp(savedDocs) !== input.rowsStamp) throw stale();
    const saved = new Map(savedDocs.map((doc) => [String(doc._id), toSavedRow(doc)]));

    // Step 3 — the vans newly placed: among the page's vans, every one treated as on the roster —
    // no workshop refusal (SC-7).
    const placedVans = newlyPlacedVans(rows, saved);
    if (placedVans.length > 0) {
      const placedIds = [...new Set(placedVans.map((van) => van.vehicleId))];
      const facts = await vanFacts(placedIds);
      const details = vanRefusalDetails(placedVans, {
        vans: new Map(
          [...facts.values()].map((car) => [
            car.vehicleId,
            {
              code: car.code,
              active: car.active,
              operationId: car.operationId,
              branchId: car.branchId,
            },
          ]),
        ),
        atmOperationIds: new Set(operations),
        branchId: branch.branchId,
        onRoster: new Set(placedIds),
        inWorkshop: new Set(),
      });
      if (details.length > 0) {
        throw new AppError(
          ErrorCodes.ATM_CREW_VEHICLE_REFUSED,
          422,
          'a van newly placed is not an active ATM van of this branch',
          { details },
        );
      }
    }

    // Step 4 — the people newly placed: no absence — the standing crew asks no date (SC-27).
    const placedPeople = newlyPlacedPeople(rows, saved);
    if (placedPeople.length > 0) {
      const placedIds = [...new Set(placedPeople.map((person) => person.employeeId))];
      const { people } = await atmCrewPeople(branch.branchId, placedIds);
      const details = personRefusalDetails(
        placedPeople,
        new Map(people.map((person) => [person.employeeId, person])),
        new Map(),
      );
      if (details.length > 0) {
        throw new AppError(
          ErrorCodes.ATM_CREW_PERSON_REFUSED,
          422,
          'a person newly placed may not take that slot on this standing crew',
          { details },
        );
      }
    }

    // Step 5 — a sector newly chosen must be offered on this page's branch, a type active; a kept one
    // stays.
    const lists = await readAtmCrewLists();
    const sectorRefusals = catalogRefusalDetails(
      newlyChosen(rows, saved, 'sectorId'),
      offeredSectors(lists, branch.branchId),
      'sectorId',
    );
    if (sectorRefusals.length > 0) {
      throw new AppError(
        ErrorCodes.ATM_CREW_UNKNOWN_SECTOR,
        422,
        'a sector newly chosen is not an active sector of this branch',
        { details: sectorRefusals },
      );
    }
    const typeRefusals = catalogRefusalDetails(
      newlyChosen(rows, saved, 'shiftTypeId'),
      activeTypes(lists),
      'shiftTypeId',
    );
    if (typeRefusals.length > 0) {
      throw new AppError(
        ErrorCodes.ATM_CREW_UNKNOWN_SHIFT_TYPE,
        422,
        'a type newly chosen is not an active type of the list',
        { details: typeRefusals },
      );
    }

    // Step 6 — «الاتجاه» by the day rows' rule, the saved row's text kept as written.
    const directions = await directionsToStore(
      rows,
      (row) => {
        const before = row.id === undefined ? undefined : savedById.get(row.id);
        return before === undefined ? null : atmStandingRowFacts(before);
      },
      lists.linesOf,
    );
    const next: AtmStandingRowFacts[] = [];
    for (const [index, row] of rows.entries()) {
      next.push({
        vehicleId: row.vehicleId,
        shift: row.shift,
        sectorId: row.sectorId,
        direction: directions[index] ?? null,
        plannedTime: row.plannedTime,
        shiftTypeId: row.shiftTypeId,
        rowColour: row.rowColour,
        leaderEmployeeId: row.leaderEmployeeId,
        specialist1EmployeeId: row.specialist1EmployeeId,
        specialist2EmployeeId: row.specialist2EmployeeId,
      });
    }
    // A saved row the body does not name — or names with nothing but its van — is deleted.
    const keptIds = new Set(
      rows.flatMap((row, index) => {
        const facts = next[index];
        return row.id === undefined || facts === undefined || isNothing(facts) ? [] : [row.id];
      }),
    );
    const removed = savedDocs.filter((doc) => !keptIds.has(String(doc._id)));

    const by = ctx.userId;
    // Steps 7–8 — one transaction.
    const audits = await unitOfWork(async (session) => {
      // Step 7 — the compare-and-set on the page branch's head.
      const head = await atmStandingCrewRepository.moveHead(
        branch.branchId,
        ordinal,
        input.version,
        by,
        session,
      );
      if (head === null) throw stale();

      // Step 8 — deletes first, then updates, then creates: a van slot whose row is removed and
      // another created for it never meets its old row in the unique index, and a van's kept row
      // still in the slot its other row takes is moved aside first (`AtmVanSlots`). An E11000 left
      // after that is another page that saved the van slot first (Fleet moved the van between their
      // branches).
      const writeOrStale = async <T>(write: () => Promise<T>): Promise<T> => {
        try {
          return await write();
        } catch (error) {
          if (isDuplicateKeyError(error)) throw stale();
          throw error;
        }
      };
      const pending: PendingAudit[] = [];
      for (const doc of removed) {
        await atmStandingCrewRepository.softDeleteRow(doc._id, by, session);
        pending.push({
          entityId: String(doc._id),
          action: 'delete',
          changes: diffChanges(atmStandingSnapshot(doc), {}),
        });
      }
      const slots = new AtmVanSlots([...saved.values()].filter((one) => keptIds.has(one.id)));
      for (const [index, row] of rows.entries()) {
        const facts = next[index];
        if (row.id === undefined || facts === undefined || !keptIds.has(row.id)) continue;
        const before = savedById.get(row.id);
        if (before === undefined) continue;
        if (JSON.stringify(atmStandingRowFacts(before)) === JSON.stringify(facts)) continue;
        const inTheWay = slots.take(row.id, facts);
        if (inTheWay !== null) await atmStandingCrewRepository.leaveVanSlot(inTheWay, session);
        const after = await writeOrStale(() =>
          atmStandingCrewRepository.writeRow(before._id, toStored(facts, ordinal), by, session),
        );
        pending.push({
          entityId: String(after._id),
          action: 'update',
          changes: diffChanges(atmStandingSnapshot(before), atmStandingSnapshot(after)),
        });
      }
      for (const [index, row] of rows.entries()) {
        const facts = next[index];
        if (row.id !== undefined || facts === undefined || isNothing(facts)) continue;
        const created = await writeOrStale(() =>
          atmStandingCrewRepository.insertRow(toStored(facts, ordinal), by, session),
        );
        pending.push({
          entityId: String(created._id),
          action: 'create',
          changes: diffChanges({}, atmStandingSnapshot(created)),
        });
      }
      return pending;
    });

    // After the commit: one audit row per created, updated or deleted standing row (SC-18), then
    // the branch's signal with no date — every unsaved day of the branch shows it (SC-16, SC-17).
    if (audits.length > 0) {
      await auditService.recordMany(
        audits.map((audit) => ({
          entityRef: entityRef(audit.entityId),
          action: audit.action,
          changes: audit.changes,
        })),
      );
    }
    await signalCrewBoard(branch.branchId, null);
    return { ...(await this.read(branch, ordinal, ctx, now)), changedCount: audits.length };
  }
}

export const atmStandingCrewService = new AtmStandingCrewService();
