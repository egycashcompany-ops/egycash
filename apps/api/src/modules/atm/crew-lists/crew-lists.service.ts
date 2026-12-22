// «القطاعات والخطوط» — the page's read and every write of ATM's own lists (docs/12-planning/
// atm-crew-lists.md §5.2).
//
// «لا تعتمد على إدخال branchId من الـfrontend كحقيقة أمنية»: which sectors a caller reads is decided from
// his grants, and every write asks the branch of the sector as STORED, not as sent. A branch-scoped
// manager changes his branch's sectors and lines; the types, and a sector no branch owns yet, are the
// whole company's and need the key at organization scope (CL-8).
import {
  ErrorCodes,
  atmLineKey,
  cairoYmd,
  type AddAtmCrewLines,
  type AddAtmCrewLinesResultDto,
  type AtmCrewListsDto,
  type AtmCrewListsLineDto,
  type AtmCrewListsSectorDto,
  type AtmCrewTypeDto,
  type CreateAtmCrewSector,
  type CreateAtmCrewType,
  type OrderAtmCrewLines,
  type OrderAtmCrewSectors,
  type OrderAtmCrewTypes,
  type UpdateAtmCrewLine,
  type UpdateAtmCrewSector,
  type UpdateAtmCrewType,
} from '@ecms/contracts';
import { Types, type ClientSession } from 'mongoose';
import {
  AppError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from '../../../shared/errors';
import { type BaseDocFields } from '../../../shared/base/base.model';
import { diffChanges } from '../../../shared/utils/diff';
import { keyReachesBranch, type AuthContext } from '../../../shared/types';
import { auditService } from '../../../platform/audit';
import { unitOfWork } from '../../../platform/kernel/unit-of-work';
import { AtmCrewAssignmentModel } from '../crew/crew-assignment.model';
import { atmCrewActiveBranches, atmCrewReadableBranches } from '../crew/crew-branch';
import { vanFacts } from '../fleet-boundary';
import { AtmStandingCrewModel } from '../standing-crew/standing-crew.model';
import { AtmCrewLineModel, type AtmCrewLineDoc } from './crew-line.model';
import { toAtmCrewTypeDto } from './crew-lists.reads';
import {
  atmCrewLineRepository,
  atmCrewSectorRepository,
  atmCrewTypeRepository,
} from './crew-lists.repository';
import { signalCrewLists } from './crew-lists.signals';
import { type AtmCrewSectorDoc } from './crew-sector.model';
import { type AtmCrewTypeDoc } from './crew-type.model';

const VIEW_KEY = 'atmCrewLists.view';
const MANAGE_KEY = 'atmCrewLists.manage';

// Literal pairs: the realtime registry's spec reads the audited entities off the source.
const sectorRef = (id: string) => ({ moduleId: 'atm', entityType: 'crewSector', entityId: id });
const lineRef = (id: string) => ({ moduleId: 'atm', entityType: 'crewLine', entityId: id });
const typeRef = (id: string) => ({ moduleId: 'atm', entityType: 'crewType', entityId: id });

const idOrNull = (id: Types.ObjectId | null | undefined): string | null =>
  id == null ? null : String(id);

const sectorSnapshot = (doc: AtmCrewSectorDoc) => ({
  branchId: idOrNull(doc.branchId),
  name: doc.name,
  nameEn: doc.nameEn ?? null,
  isActive: doc.isActive,
});
const lineSnapshot = (doc: AtmCrewLineDoc) => ({
  sectorId: String(doc.sectorId),
  name: doc.name,
  isActive: doc.isActive,
});
const typeSnapshot = (doc: AtmCrewTypeDoc) => ({
  name: doc.name,
  nameEn: doc.nameEn ?? null,
  colour: doc.colour ?? null,
  isActive: doc.isActive,
});

const toLineDto = (doc: AtmCrewLineDoc): AtmCrewListsLineDto => ({
  id: String(doc._id),
  name: doc.name,
  isActive: doc.isActive,
  version: doc.__v,
});
const toSectorDto = (
  doc: AtmCrewSectorDoc,
  lines: readonly AtmCrewLineDoc[],
): AtmCrewListsSectorDto => ({
  id: String(doc._id),
  branchId: idOrNull(doc.branchId),
  name: doc.name,
  nameEn: doc.nameEn ?? null,
  isActive: doc.isActive,
  version: doc.__v,
  lines: lines.map(toLineDto),
});

/** A name the list's unique index refuses, said as every catalog says it: 409 `DUPLICATE`. */
const orTaken = async <T>(write: Promise<T>): Promise<T> => {
  try {
    return await write;
  } catch (error) {
    if ((error as { code?: unknown }).code === 11000) throw new ConflictError();
    throw error;
  }
};

/** May he change what is the whole company's? */
const managesCompany = (ctx: AuthContext): boolean =>
  ctx.permissions[MANAGE_KEY] === 'organization';

/** The write rule for a sector of `branchId`; one no branch owns is the company's (CL-8). */
const requireManages = (ctx: AuthContext, branchId: string | null): void => {
  const may = branchId === null ? managesCompany(ctx) : keyReachesBranch(ctx, MANAGE_KEY, branchId);
  if (!may) throw new ForbiddenError('these ATM crew lists are not yours to change');
};
const requireManagesCompany = (ctx: AuthContext): void => {
  requireManages(ctx, null);
};

/** A branch the BODY names: one he reads (400 `OUT_OF_REACH`), then one he manages (403). */
const requireBranchNamed = async (ctx: AuthContext, branchId: string): Promise<string> => {
  const id = branchId.toLowerCase();
  if (!(await atmCrewReadableBranches(ctx, VIEW_KEY)).includes(id)) {
    throw new ValidationError([
      { field: 'body.branchId', code: 'OUT_OF_REACH', message: 'the branch is outside your reach' },
    ]);
  }
  requireManages(ctx, id);
  return id;
};

/** A stored sector he may read — else it is not there — and change. */
const requireSector = async (ctx: AuthContext, id: string): Promise<AtmCrewSectorDoc> => {
  const sector = await atmCrewSectorRepository.getById(id);
  const branchId = idOrNull(sector.branchId);
  if (
    branchId !== null &&
    !(await atmCrewReadableBranches(ctx, VIEW_KEY)).includes(branchId) &&
    !keyReachesBranch(ctx, MANAGE_KEY, branchId)
  ) {
    throw new NotFoundError();
  }
  requireManages(ctx, branchId);
  return sector;
};

/** The branches whose desks draw a sector: its own, or every active one when it has none. */
const desksOf = async (branchIds: readonly (string | null)[]): Promise<string[]> =>
  branchIds.includes(null)
    ? (await atmCrewActiveBranches()).map((branch) => branch.id)
    : branchIds.filter((id): id is string => id !== null);

const linesNeedBranch = (): AppError =>
  new AppError(
    ErrorCodes.ATM_CREW_SECTOR_NEEDS_BRANCH,
    422,
    'every branch is offered this sector — give it a branch before adding lines to it',
  );

/** Add these names to a sector, skipping one it already holds or that the list repeats. */
const addNames = async (
  sectorId: Types.ObjectId,
  names: readonly string[],
  by: string,
  session: ClientSession,
): Promise<{ added: AtmCrewLineDoc[]; skipped: string[] }> => {
  const held = await atmCrewLineRepository.ofSectors([String(sectorId)], session);
  const keys = new Set(held.map((line) => line.nameKey));
  const fresh: { name: string; nameKey: string }[] = [];
  const skipped: string[] = [];
  for (const name of names) {
    const nameKey = atmLineKey(name);
    if (keys.has(nameKey)) skipped.push(name);
    else {
      keys.add(nameKey);
      fresh.push({ name, nameKey });
    }
  }
  if (fresh.length === 0) return { added: [], skipped };
  const from = await atmCrewLineRepository.nextPlace({ sectorId }, session);
  const actor = new Types.ObjectId(by);
  const added = await AtmCrewLineModel.insertMany(
    fresh.map((line, at) => ({
      ...line,
      sectorId,
      formerKeys: [],
      sortOrder: from + at,
      isActive: true,
      createdBy: actor,
      updatedBy: actor,
    })),
    { session },
  );
  await atmCrewLineRepository.forgetKeys(
    sectorId,
    fresh.map((line) => line.nameKey),
    session,
  );
  return { added: added.map((line) => line.toObject() as AtmCrewLineDoc), skipped };
};

/** One new sector with its first lines, last in the list. */
const insertSector = async (
  input: CreateAtmCrewSector,
  by: string,
  session: ClientSession,
): Promise<{ sector: AtmCrewSectorDoc; lines: AtmCrewLineDoc[]; skipped: string[] }> => {
  const sector = await atmCrewSectorRepository.create(
    {
      branchId: new Types.ObjectId(input.branchId),
      name: input.name,
      nameEn: input.nameEn,
      sortOrder: await atmCrewSectorRepository.nextPlace({}, session),
      isActive: true,
    },
    { by, session },
  );
  if (input.lines === undefined) return { sector, lines: [], skipped: [] };
  const { added, skipped } = await addNames(sector._id, input.lines, by, session);
  return { sector, lines: added, skipped };
};

/**
 * The rows of the sector's branch that name a line, given its new name: the standing rows, and the day
 * rows from today on — a past day keeps the name it was planned under (CL-5). `keys`: the name it had
 * and those before it, so a row an older rename missed is caught too. Their versions and day heads do
 * not move: a page open on them sends the old name, which the save still knows (`formerKeys`). A row of
 * another branch — saved while every branch was offered the sector, or before it moved — is that
 * branch's: no manager of this one reaches it.
 */
const renameOnRows = async (
  sector: AtmCrewSectorDoc,
  keys: readonly string[],
  name: string,
  today: string,
  session: ClientSession,
): Promise<void> => {
  type Row = { _id: Types.ObjectId; direction: string; vehicleId: Types.ObjectId | null };
  const live = { sectorId: sector._id, direction: { $ne: null }, isDeleted: false };
  const naming = (rows: readonly Row[]): Row[] =>
    rows.filter((row) => row.direction !== name && keys.includes(atmLineKey(row.direction)));
  const select = { direction: 1, vehicleId: 1 } as const;
  const standing = naming(
    await AtmStandingCrewModel.find(live).select(select).session(session).lean<Row[]>().exec(),
  );
  const vans = await vanFacts(standing.map((row) => String(row.vehicleId)));
  const ownStanding = standing.filter(
    (row) => vans.get(String(row.vehicleId))?.branchId === idOrNull(sector.branchId),
  );
  const days = naming(
    await AtmCrewAssignmentModel.find({ ...live, branchId: sector.branchId, date: { $gte: today } })
      .select(select)
      .session(session)
      .lean<Row[]>()
      .exec(),
  );
  const ids = (rows: readonly Row[]) => ({ _id: { $in: rows.map((row) => row._id) } });
  const set = { $set: { direction: name } };
  const quiet = { session, timestamps: false } as const;
  await AtmStandingCrewModel.updateMany(ids(ownStanding), set, quiet).exec();
  await AtmCrewAssignmentModel.updateMany(ids(days), set, quiet).exec();
};

/** The documents of a list in the order asked for, sharing out the places they hold already. */
const sharedPlaces = <T extends BaseDocFields & { sortOrder: number }>(
  docs: readonly T[],
  ids: readonly string[],
): { id: Types.ObjectId; at: number }[] => {
  const places = docs.map((doc) => doc.sortOrder).sort((a, b) => a - b);
  // Two that hold one place (written by hand, or by two adds at once) are told apart again here.
  for (let i = 1; i < places.length; i += 1) {
    places[i] = Math.max(places[i] ?? 0, (places[i - 1] ?? 0) + 1);
  }
  return ids.map((id, at) => ({ id: new Types.ObjectId(id), at: places[at] ?? at }));
};
const recordOrder = async (
  ref: ReturnType<typeof sectorRef>,
  before: readonly string[],
  after: readonly string[],
): Promise<void> => {
  await auditService.record({
    entityRef: ref,
    action: 'update',
    changes: [{ field: 'order', old: [...before], new: [...after] }],
  });
};
const lowered = (ids: readonly string[]): string[] => ids.map((id) => id.toLowerCase());
const inAsked = <T extends BaseDocFields>(docs: readonly T[], ids: readonly string[]): T[] => {
  const byId = new Map(docs.map((doc) => [String(doc._id), doc]));
  return ids.flatMap((id) => byId.get(id) ?? []);
};

class AtmCrewListsService {
  /** `GET /atm/crew-lists` — the whole page: his branches' sectors, those no branch owns, the types. */
  async lists(ctx: AuthContext): Promise<AtmCrewListsDto> {
    const [readable, active, types] = await Promise.all([
      atmCrewReadableBranches(ctx, VIEW_KEY),
      atmCrewActiveBranches(),
      atmCrewTypeRepository.inOrder(),
    ]);
    const sectors = await atmCrewSectorRepository.ofBranches(readable);
    const lines = await atmCrewLineRepository.ofSectors(sectors.map((s) => String(s._id)));
    const linesOf = (sector: AtmCrewSectorDoc) =>
      lines.filter((line) => String(line.sectorId) === String(sector._id));
    return {
      branches: active
        .filter((branch) => readable.includes(branch.id))
        .map((branch) => ({ ...branch, canManage: keyReachesBranch(ctx, MANAGE_KEY, branch.id) })),
      sectors: sectors.map((sector) => toSectorDto(sector, linesOf(sector))),
      types: types.map(toAtmCrewTypeDto),
      canManageCompany: managesCompany(ctx),
    };
  }

  async createSector(input: CreateAtmCrewSector, ctx: AuthContext): Promise<AtmCrewListsSectorDto> {
    const branchId = await requireBranchNamed(ctx, input.branchId);
    const { sector, lines } = await orTaken(
      unitOfWork((session) => insertSector({ ...input, branchId }, ctx.userId, session)),
    );
    await auditService.record({
      entityRef: sectorRef(String(sector._id)),
      action: 'create',
      changes: diffChanges({}, sectorSnapshot(sector)),
    });
    await this.recordAdded(lines);
    await signalCrewLists([branchId]);
    return toSectorDto(sector, lines);
  }

  /**
   * The boot's load of a whole list (`crew-lists.import.ts`), all or none. `held`: the places in it of
   * the sectors a branch has already, by name — then nothing is written.
   */
  async importSectors(
    inputs: readonly CreateAtmCrewSector[],
    by: string,
  ): Promise<{ held: number[] } | { sectors: number; lines: number; skipped: number }> {
    const outcome = await unitOfWork(async (session) => {
      const live = await atmCrewSectorRepository.inOrder({}, session);
      const held = inputs.flatMap(({ branchId, name }, at) =>
        live.some((one) => idOrNull(one.branchId) === branchId && one.name === name) ? [at] : [],
      );
      if (held.length > 0) return { held };
      const made: Awaited<ReturnType<typeof insertSector>>[] = [];
      for (const input of inputs) made.push(await insertSector(input, by, session));
      return { made };
    });
    if ('held' in outcome) return { held: outcome.held };
    const { made } = outcome;
    const lines = made.flatMap((one) => one.lines);
    const actor = { userId: by, ip: null, userAgent: null };
    await auditService.recordMany([
      ...made.map(({ sector }) => ({
        entityRef: sectorRef(String(sector._id)),
        action: 'create' as const,
        changes: diffChanges({}, sectorSnapshot(sector)),
        actor,
      })),
      ...lines.map((line) => ({
        entityRef: lineRef(String(line._id)),
        action: 'create' as const,
        changes: diffChanges({}, lineSnapshot(line)),
        actor,
      })),
    ]);
    await signalCrewLists([...new Set(inputs.map((input) => input.branchId))]);
    return {
      sectors: made.length,
      lines: lines.length,
      skipped: made.reduce((count, one) => count + one.skipped.length, 0),
    };
  }

  async updateSector(
    id: string,
    input: UpdateAtmCrewSector,
    ctx: AuthContext,
  ): Promise<AtmCrewListsSectorDto> {
    const before = await requireSector(ctx, id);
    const { version, branchId, ...fields } = input;
    const to = branchId === undefined ? undefined : await requireBranchNamed(ctx, branchId);
    const after = await orTaken(
      atmCrewSectorRepository.updateById(
        id,
        { ...fields, ...(to === undefined ? {} : { branchId: new Types.ObjectId(to) }) },
        { by: ctx.userId, version },
      ),
    );
    await auditService.record({
      entityRef: sectorRef(id),
      action: 'update',
      changes: diffChanges(sectorSnapshot(before), sectorSnapshot(after)),
    });
    await signalCrewLists(await desksOf([idOrNull(before.branchId), idOrNull(after.branchId)]));
    return toSectorDto(after, await atmCrewLineRepository.ofSectors([id]));
  }

  /** The sectors named share out the places they hold; no other is written. */
  async orderSectors(input: OrderAtmCrewSectors, ctx: AuthContext): Promise<void> {
    const ids = lowered(input.ids);
    const before = await atmCrewSectorRepository.liveByIds(ids);
    if (before.length !== ids.length) throw new ConflictError('a sector named is not in the list');
    for (const sector of before) requireManages(ctx, idOrNull(sector.branchId));
    const after = inAsked(before, ids);
    await atmCrewSectorRepository.place(sharedPlaces(before, ids), ctx.userId);
    await recordOrder(
      sectorRef(ids[0] ?? ''),
      before.map((sector) => sector.name),
      after.map((sector) => sector.name),
    );
    await signalCrewLists(await desksOf(before.map((sector) => idOrNull(sector.branchId))));
  }

  async addLines(
    sectorId: string,
    input: AddAtmCrewLines,
    ctx: AuthContext,
  ): Promise<AddAtmCrewLinesResultDto> {
    const sector = await requireSector(ctx, sectorId);
    if (sector.branchId == null) throw linesNeedBranch();
    const { added, skipped } = await orTaken(
      unitOfWork((session) => addNames(sector._id, input.names, ctx.userId, session)),
    );
    await this.recordAdded(added);
    if (added.length > 0) await signalCrewLists([String(sector.branchId)]);
    return { added: added.map((line) => line.name), skipped };
  }

  private async recordAdded(lines: readonly AtmCrewLineDoc[]): Promise<void> {
    if (lines.length === 0) return;
    await auditService.recordMany(
      lines.map((line) => ({
        entityRef: lineRef(String(line._id)),
        action: 'create' as const,
        changes: diffChanges({}, lineSnapshot(line)),
      })),
    );
  }

  /** A rename goes with its rows, in one transaction (`renameOnRows`). */
  async updateLine(
    id: string,
    input: UpdateAtmCrewLine,
    ctx: AuthContext,
    now: Date = new Date(),
  ): Promise<AtmCrewListsLineDto> {
    const before = await atmCrewLineRepository.getById(id);
    const sector = await requireSector(ctx, String(before.sectorId));
    const { version, name, ...fields } = input;
    const after = await orTaken(
      unitOfWork(async (session) => {
        if (name === undefined || name === before.name) {
          return atmCrewLineRepository.updateById(id, fields, { by: ctx.userId, version, session });
        }
        const nameKey = atmLineKey(name);
        const updated = await atmCrewLineRepository.updateById(
          id,
          {
            ...fields,
            name,
            nameKey,
            formerKeys: [...new Set([...before.formerKeys, before.nameKey])].filter(
              (key) => key !== nameKey,
            ),
          },
          { by: ctx.userId, version, session },
        );
        await atmCrewLineRepository.forgetKeys(sector._id, [nameKey], session);
        await renameOnRows(
          sector,
          [before.nameKey, ...before.formerKeys],
          name,
          cairoYmd(now),
          session,
        );
        return updated;
      }),
    );
    await auditService.record({
      entityRef: lineRef(id),
      action: 'update',
      changes: diffChanges(lineSnapshot(before), lineSnapshot(after)),
    });
    await signalCrewLists(await desksOf([idOrNull(sector.branchId)]));
    return toLineDto(after);
  }

  /** The lines named share out the places they hold: one added since the page was read stays put. */
  async orderLines(sectorId: string, input: OrderAtmCrewLines, ctx: AuthContext): Promise<void> {
    const sector = await requireSector(ctx, sectorId);
    const ids = lowered(input.ids);
    const lines = await atmCrewLineRepository.ofSectors([sectorId]);
    const before = lines.filter((line) => ids.includes(String(line._id)));
    if (before.length !== ids.length) throw new ConflictError('a line named is not the sector’s');
    const after = inAsked(before, ids);
    await atmCrewLineRepository.place(sharedPlaces(before, ids), ctx.userId);
    await recordOrder(
      lineRef(ids[0] ?? ''),
      before.map((line) => line.name),
      after.map((line) => line.name),
    );
    await signalCrewLists(await desksOf([idOrNull(sector.branchId)]));
  }

  async createType(input: CreateAtmCrewType, ctx: AuthContext): Promise<AtmCrewTypeDto> {
    requireManagesCompany(ctx);
    const doc = await atmCrewTypeRepository.create(
      { ...input, isActive: true, sortOrder: await atmCrewTypeRepository.nextPlace() },
      { by: ctx.userId },
    );
    await auditService.record({
      entityRef: typeRef(String(doc._id)),
      action: 'create',
      changes: diffChanges({}, typeSnapshot(doc)),
    });
    await signalCrewLists(await desksOf([null]));
    return toAtmCrewTypeDto(doc);
  }

  async updateType(
    id: string,
    input: UpdateAtmCrewType,
    ctx: AuthContext,
  ): Promise<AtmCrewTypeDto> {
    requireManagesCompany(ctx);
    const before = await atmCrewTypeRepository.getById(id);
    const { version, ...fields } = input;
    const after = await orTaken(
      atmCrewTypeRepository.updateById(id, fields, { by: ctx.userId, version }),
    );
    await auditService.record({
      entityRef: typeRef(id),
      action: 'update',
      changes: diffChanges(typeSnapshot(before), typeSnapshot(after)),
    });
    await signalCrewLists(await desksOf([null]));
    return toAtmCrewTypeDto(after);
  }

  async orderTypes(input: OrderAtmCrewTypes, ctx: AuthContext): Promise<void> {
    requireManagesCompany(ctx);
    const ids = lowered(input.ids);
    const before = await atmCrewTypeRepository.liveByIds(ids);
    if (before.length !== ids.length) throw new ConflictError('a type named is not in the list');
    const after = inAsked(before, ids);
    await atmCrewTypeRepository.place(sharedPlaces(before, ids), ctx.userId);
    await recordOrder(
      typeRef(ids[0] ?? ''),
      before.map((type) => type.name),
      after.map((type) => type.name),
    );
    await signalCrewLists(await desksOf([null]));
  }
}

export const atmCrewListsService = new AtmCrewListsService();
