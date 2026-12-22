// The boot step of ATM's own lists (docs/12-planning/atm-crew-lists.md §4.1) — on every boot, each
// part repeatable, the logs carrying counts only:
//
//   1. while ATM has no type at all — the release's first boot — the day rows of a LINKED branch's
//      vans move to that branch's board (CL-10: «أكتوبر لوحده»; its days were planned on
//      Mohandessin's) and a day saved there is a saved day here; then the cash-transfer types are copied whole, in one transaction, under their
//      own `_id`s. The copy is last and all or nothing: a crash before it runs both again.
//   2. every document of `operations_sectors` ATM's list lacks is inserted, with no branch. Nothing of
//      this release writes that collection, so only a rolled-back one can have added to it.
//   3. a cash-transfer type some crew row names and ATM's list lacks is inserted — a row an older
//      release saved. No other: a type added there later is not ATM's (L-7).
import mongoose, { type Types } from 'mongoose';
import { type OperationsShiftTypeDto, cairoYmd } from '@ecms/contracts';
import { logger } from '../../../infrastructure/logging/logger';
import { unitOfWork } from '../../../platform/kernel/unit-of-work';
import { AtmCrewAssignmentModel } from '../crew/crew-assignment.model';
import { AtmCrewDayModel } from '../crew/crew-day.model';
import { vanFacts } from '../fleet-boundary';
import { shiftTypesInOrder } from '../operations-boundary';
import { loadAtmBranchLinks } from '../shared/atm-context';
import { AtmStandingCrewModel } from '../standing-crew/standing-crew.model';
import { atmCrewSectorRepository, atmCrewTypeRepository } from './crew-lists.repository';
import { AtmCrewSectorModel } from './crew-sector.model';
import { AtmCrewTypeModel } from './crew-type.model';

const isDuplicateKeyError = (error: unknown): boolean =>
  typeof error === 'object' && error !== null && (error as { code?: unknown }).code === 11000;

/** CL-10 — live rows from today on, filed under a link's target, whose van is its source's in Fleet. */
const moveLinkedBranchDays = async (now: Date): Promise<number> => {
  const links = await loadAtmBranchLinks();
  if (links.size === 0) return 0;
  const rows = await AtmCrewAssignmentModel.find({
    branchId: { $in: [...new Set(links.values())] },
    date: { $gte: cairoYmd(now) },
    vehicleId: { $ne: null },
    isDeleted: false,
  })
    .select({ branchId: 1, vehicleId: 1 })
    .lean<{ _id: Types.ObjectId; branchId: Types.ObjectId; vehicleId: Types.ObjectId }[]>()
    .exec();
  if (rows.length === 0) return 0;
  const vans = await vanFacts([...new Set(rows.map((row) => String(row.vehicleId)))]);
  const moves = rows.flatMap((row) => {
    const own = vans.get(String(row.vehicleId))?.branchId ?? null;
    return own !== null && links.get(own) === String(row.branchId) ? [{ id: row._id, own }] : [];
  });
  if (moves.length === 0) return 0;
  await AtmCrewAssignmentModel.bulkWrite(
    moves.map(({ id, own }) => ({
      updateOne: { filter: { _id: id }, update: { $set: { branchId: own } } },
    })),
  );
  return moves.length;
};

/**
 * A day from today on that the shared board saved was saved for the linked branch's vans too — those
 * left without a crew included. Its own board says so with a head of its own; without one the day would
 * open as unsaved and show the standing crew on it (§5.1).
 */
const headLinkedBranchDays = async (now: Date): Promise<number> => {
  const links = await loadAtmBranchLinks();
  if (links.size === 0) return 0;
  const heads = await AtmCrewDayModel.find({
    branchId: { $in: [...new Set(links.values())] },
    date: { $gte: cairoYmd(now) },
    isDeleted: false,
  })
    .select({ branchId: 1, date: 1 })
    .lean<{ branchId: Types.ObjectId; date: string }[]>()
    .exec();
  let made = 0;
  for (const [own, target] of links) {
    for (const { date } of heads.filter((head) => String(head.branchId) === target)) {
      if ((await AtmCrewDayModel.exists({ branchId: own, date }).exec()) !== null) continue;
      try {
        await AtmCrewDayModel.create({ branchId: own, date, version: 1 });
        made += 1;
      } catch (error) {
        // The app and the Worker start together: the other one made it.
        if (!isDuplicateKeyError(error)) throw error;
      }
    }
  }
  return made;
};

const typeOf = (type: OperationsShiftTypeDto, sortOrder: number) => ({
  _id: type.id,
  name: type.name,
  nameEn: type.nameEn,
  colour: type.colour,
  sortOrder,
  isActive: type.isActive,
  createdAt: new Date(type.createdAt),
});

/** Insert what is missing one by one: a name already taken is skipped, and said. */
const insertEach = async (
  what: 'sector' | 'type',
  inserts: readonly (() => Promise<unknown>)[],
): Promise<number> => {
  let inserted = 0;
  for (const insert of inserts) {
    try {
      await insert();
      inserted += 1;
    } catch (error) {
      if (!isDuplicateKeyError(error)) throw error;
      logger.warn({ what }, 'atm: a crew list item was not copied (its name or id is taken)');
    }
  }
  return inserted;
};

interface SourceSector {
  _id: Types.ObjectId;
  name: string;
  nameEn?: string | null;
  sortOrder?: number | null;
  isActive?: boolean;
  createdAt?: Date;
}

const copyMissingSectors = async (): Promise<number> => {
  const source = (
    await mongoose.connection
      .collection<SourceSector>('operations_sectors')
      .find({ isDeleted: { $ne: true } })
      .toArray()
  ).sort(
    (a, b) =>
      (a.sortOrder ?? Number.MAX_SAFE_INTEGER) - (b.sortOrder ?? Number.MAX_SAFE_INTEGER) ||
      a.name.localeCompare(b.name, 'ar'),
  );
  if (source.length === 0) return 0;
  const held = new Set((await AtmCrewSectorModel.distinct('_id').exec()).map(String));
  const missing = source.filter((sector) => !held.has(String(sector._id)));
  if (missing.length === 0) return 0;
  const from = await atmCrewSectorRepository.nextPlace();
  return insertEach(
    'sector',
    missing.map(
      (sector, at) => () =>
        AtmCrewSectorModel.create({
          _id: sector._id,
          branchId: null,
          name: sector.name,
          nameEn: sector.nameEn ?? null,
          sortOrder: from + at,
          isActive: sector.isActive !== false,
          ...(sector.createdAt === undefined ? {} : { createdAt: sector.createdAt }),
        }),
    ),
  );
};

const copyMissingTypes = async (): Promise<number> => {
  const [held, ...used] = await Promise.all([
    AtmCrewTypeModel.distinct('_id').exec(),
    AtmCrewAssignmentModel.distinct('shiftTypeId', { isDeleted: false }).exec(),
    AtmStandingCrewModel.distinct('shiftTypeId', { isDeleted: false }).exec(),
  ]);
  const known = new Set(held.map(String));
  const lacking = new Set(
    used
      .flat()
      .filter((id) => id != null)
      .map(String)
      .filter((id) => !known.has(id)),
  );
  if (lacking.size === 0) return 0;
  const source = (await shiftTypesInOrder()).filter((type) => lacking.has(type.id));
  const from = await atmCrewTypeRepository.nextPlace();
  return insertEach(
    'type',
    source.map((type, at) => () => AtmCrewTypeModel.create(typeOf(type, from + at))),
  );
};

/** Copy the whole list at once; false when another process copied it first. */
const copyAllTypes = async (types: readonly OperationsShiftTypeDto[]): Promise<boolean> => {
  try {
    await unitOfWork((session) =>
      AtmCrewTypeModel.insertMany(
        types.map((type, at) => typeOf(type, at)),
        { session },
      ),
    );
    return true;
  } catch (error) {
    if (isDuplicateKeyError(error)) return false;
    throw error;
  }
};

export const migrateAtmCrewLists = async (now: Date = new Date()): Promise<void> => {
  const done = { movedRows: 0, savedDays: 0, types: 0, sectors: 0 };
  if ((await AtmCrewTypeModel.exists({}).exec()) === null) {
    done.movedRows = await moveLinkedBranchDays(now);
    done.savedDays = await headLinkedBranchDays(now);
    const types = await shiftTypesInOrder();
    if (types.length > 0 && (await copyAllTypes(types))) done.types = types.length;
  } else {
    done.types = await copyMissingTypes();
  }
  done.sectors = await copyMissingSectors();
  if (Object.values(done).some((count) => count > 0)) {
    logger.info(done, 'atm: crew lists copied from the shared ones');
  }
};
