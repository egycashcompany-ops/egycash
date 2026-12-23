// Accidents (fleet design §4.6, FR-10). Single-document writes: repository write → audit →
// event, the FL-2 commit-point pattern. Status flips both ways — the legacy toggled freely and
// the design keeps that — but a no-op flip is refused, so every published event is a real change.
// Recording is allowed against ANY registered vehicle including a disposed one: an accident is
// historical paperwork about the day it happened, not a new operational fact about the car.
import {
  ErrorCodes,
  FleetEvents,
  calendarDayBounds,
  parseFleetSort,
  ymdOf,
  type CreateFleetAccident,
  type FleetAccidentCarBalanceDto,
  type FleetAccidentCarTransfersDto,
  type FleetAccidentStatus,
  type FleetDashboardRecentAccidentDto,
  compareFleetVehicleCodes,
  fleetAccidentRemaining,
  normalizeVehicleCode,
  type FleetAccidentSummaryQuery,
  type FleetAccidentTotalsDto,
  type FleetAccidentTransferEntryDto,
  type FleetAccidentTransferInput,
  type ListFleetAccidentsQuery,
  type Paginated,
  type SetFleetAccidentStatus,
  type UpdateFleetAccident,
} from '@ecms/contracts';
import { Types, type ClientSession, type QueryFilter } from 'mongoose';
import { AppError, BusinessRuleError, ConflictError, NotFoundError } from '../../../shared/errors';
import { auditService } from '../../../platform/audit';
import { emit } from '../../../platform/kernel/event-bus';
import { unitOfWork } from '../../../platform/kernel/unit-of-work';
import { userService } from '../../../platform/users';
import { diffChanges } from '../../../shared/utils/diff';
import {
  fleetVehicleRepository,
  intersectVehicleIds,
  vehicleSetPart,
  type VehicleFilterQuery,
} from '../vehicles/vehicle.repository';
import { resolveVehicleFilterIds } from '../vehicles/vehicle-set';
import { fleetAccidentRepository } from './accident.repository';
import { culpritIdsOf, vehicleIdOf } from '../fleet.mappers';
import { type FleetAccidentDoc, type FleetAccidentTransfer } from './accident.model';
import {
  addMoney,
  allocateTransfer,
  carRemaining,
  liveTransfers,
  receivingCap,
  sumLive,
  toPiastres,
  toPounds,
  type ReceivingFigures,
} from './accident-transfer';

const entityRef = (id: string) => ({ moduleId: 'fleet', entityType: 'accident', entityId: id });

const snapshot = (doc: FleetAccidentDoc) => ({
  vehicleId: vehicleIdOf(doc),
  occurredAt: doc.occurredAt,
  culprit: doc.culprit,
  culpritEmployeeId: doc.culpritEmployeeId === null ? null : String(doc.culpritEmployeeId),
  culpritEmployeeIds: culpritIdsOf(doc),
  statement: doc.statement,
  companyCost: doc.companyCost,
  amountCollected: doc.amountCollected,
  paidAmount: doc.paidAmount,
  // What transfers moved in and out — so the trail explains a remaining that changed while none
  // of the three facts did.
  transferredIn: doc.transferredIn ?? 0,
  transferredOut: doc.transferredOut ?? 0,
  status: doc.status,
  notes: doc.notes,
});

/**
 * The drivers at fault, as a write sets them — «اكتر من سواق فى المره الواحده».
 *
 * `culpritEmployeeIds` sent is the WHOLE list, and the single id becomes its first so everything
 * that reads one driver still reads the right one. Only the single id sent (an older client) is a
 * list of one. Neither sent leaves both untouched on an edit.
 */
const culpritFields = (input: {
  culpritEmployeeId?: string | null | undefined;
  culpritEmployeeIds?: string[] | undefined;
}): Pick<Partial<FleetAccidentDoc>, 'culpritEmployeeId' | 'culpritEmployeeIds'> => {
  if (input.culpritEmployeeIds !== undefined) {
    const ids = [...new Set(input.culpritEmployeeIds)].map((id) => new Types.ObjectId(id));
    return { culpritEmployeeId: ids[0] ?? null, culpritEmployeeIds: ids };
  }
  if (input.culpritEmployeeId !== undefined) {
    const id =
      input.culpritEmployeeId === null ? null : new Types.ObjectId(input.culpritEmployeeId);
    return { culpritEmployeeId: id, culpritEmployeeIds: id === null ? [] : [id] };
  }
  return {};
};

/** An audit to record once the transaction has committed — `auditService` cannot join one. */
interface PendingAudit {
  id: string;
  action: 'create' | 'update' | 'delete';
  before: FleetAccidentDoc | null;
  after: FleetAccidentDoc | null;
}

/** A source file's cached `transferredOut`, moved by a line: `after` is what gets written. */
type OutDeltas = Map<string, number>;

const addDelta = (deltas: OutDeltas, accidentId: Types.ObjectId, amount: number): void => {
  const key = String(accidentId);
  deltas.set(key, addMoney(deltas.get(key) ?? 0, amount));
};

/**
 * One key per car code as the server's match reads it (`anyVehicleCode`, `sameVehicleCode`):
 * whitespace as one space, Latin case ignored — «MG 2», «mg 2» and «MG  2 » are one key.
 */
const codeKey = (code: string): string => normalizeVehicleCode(code).toLowerCase();

/** The whole of a transfer, stopped: it stays on the file and no figure counts it any more. */
const voided = (
  transfer: FleetAccidentTransfer,
  by: string,
  reason: 'removed' | 'fileDeleted',
): FleetAccidentTransfer => ({
  ...transfer,
  voidedAt: new Date(),
  voidedBy: new Types.ObjectId(by),
  voidReason: reason,
});

/** «بواسطة» — the recorder's name as it reads today, kept on the transfer. */
const nameOf = async (by: string): Promise<string | null> => {
  const user = await userService.findByIdSystem(by);
  if (user === null) return null;
  const name = [user.profile.firstName.ar, user.profile.lastName.ar]
    .map((part) => part.trim())
    .filter((part) => part !== '')
    .join(' ');
  return name === '' ? null : name;
};

/** A figure in a refusal's details: pounds, as a plain decimal string — `'1200.50'`. */
const figure = (piastres: number): string => toPounds(piastres).toFixed(2);

/**
 * 422 — the amount is more than the receiving file's negative (`FLEET_ACCIDENT_TRANSFER_OVER_DEFICIT`):
 * a take brings a file up to zero and never past it. Both figures in piastres.
 */
const overDeficit = (deficit: number, amount: number): AppError =>
  new AppError(
    ErrorCodes.FLEET_ACCIDENT_TRANSFER_OVER_DEFICIT,
    422,
    `this accident is ${figure(deficit)} below zero — ${figure(amount)} is more than that`,
    {
      details: [
        { field: 'deficit', code: 'DEFICIT', message: figure(deficit) },
        { field: 'amount', code: 'AMOUNT', message: figure(amount) },
      ],
    },
  );

/**
 * 422 — the cars sent have less left, together, than the amount (`FLEET_ACCIDENT_TRANSFER_SHORT`).
 * Both figures in piastres.
 */
const transferShort = (available: number, amount: number): AppError =>
  new AppError(
    ErrorCodes.FLEET_ACCIDENT_TRANSFER_SHORT,
    422,
    `the chosen cars have ${figure(available)} remaining together — ${figure(amount)} is more than that`,
    {
      details: [
        { field: 'available', code: 'AVAILABLE', message: figure(available) },
        { field: 'amount', code: 'AMOUNT', message: figure(amount) },
      ],
    },
  );

const eventPayload = (doc: FleetAccidentDoc, code: string) => ({
  accidentId: String(doc._id),
  vehicleId: vehicleIdOf(doc),
  code,
  companyCost: doc.companyCost,
  amountCollected: doc.amountCollected,
  paidAmount: doc.paidAmount,
});

class FleetAccidentService {
  /**
   * Plan a take from ONE OR SEVERAL cars onto a file of `receivingVehicleId`.
   *
   * «يقدر يختار اكتر من عربيه بس لازم يوصل ل 0 فى العربيه اللى بينقص منها عشان يبدا ينقاص من
   * العربيه التانيه» — the cars are drawn IN THE ORDER SENT (the screen's plan: his picks first,
   * then the ones it completed with): the first gives everything it has left before the second
   * gives anything. Within each car the files give oldest first.
   * One transfer per car that gave something, so each car's log names exactly what left it.
   *
   * Two caps, nothing written when either refuses (422):
   * - the RECEIVING file's negative, from `receiving` — a take brings the file up to zero and never
   *   past it (`FLEET_ACCIDENT_TRANSFER_OVER_DEFICIT`, owner-approved 2026-11-09);
   * - what the source cars have together: every one is locked and read INSIDE the transaction, so
   *   more than they have — what another clerk's take left a moment ago — is refused, naming that
   *   total (`FLEET_ACCIDENT_TRANSFER_SHORT`).
   */
  private async planTransfers(
    input: FleetAccidentTransferInput,
    receivingVehicleId: string | null,
    /** The file taking the amount — never one of its own sources, whatever car it sat on. */
    receivingAccidentId: string | null,
    /** Its figures as this save leaves them, before the take: what its negative is read from. */
    receiving: ReceivingFigures,
    by: string,
    byName: string | null,
    session: ClientSession,
  ): Promise<{ transfers: FleetAccidentTransfer[]; out: OutDeltas }> {
    if (receivingVehicleId === null) {
      throw new BusinessRuleError('a file with no registry car cannot receive a transfer');
    }
    if (input.fromVehicleIds.includes(receivingVehicleId)) {
      throw new BusinessRuleError('a car cannot take from its own remaining');
    }
    const cap = receivingCap(receiving, input.amount);
    if (!cap.ok) throw overDeficit(toPiastres(cap.deficit), toPiastres(input.amount));
    const wanted = toPiastres(input.amount);
    let left = wanted;
    let total = 0;
    const out: OutDeltas = new Map();
    const transfers: FleetAccidentTransfer[] = [];
    for (const fromVehicleId of input.fromVehicleIds) {
      const source = await fleetVehicleRepository.getById(fromVehicleId);
      // The lock FIRST, then the read it protects — see `lockForAccidentTransfer`.
      await fleetVehicleRepository.lockForAccidentTransfer(String(source._id), session);
      // The receiving file is left out: an edit that moves it OFF a source car in the same save
      // is leaving that car, so its remaining is not the car's to give — and a file drawing on
      // itself would count the same amount in and out while the log said the car gave it.
      const files = (
        await fleetAccidentRepository.liveOfCar(String(source._id), source.code, session)
      ).filter((file) => String(file._id) !== receivingAccidentId);
      const available = Math.max(0, toPiastres(carRemaining(files)));
      total += available;
      const take = Math.min(left, available);
      if (take <= 0) continue;
      const allocation = allocateTransfer(files, toPounds(take));
      if (!allocation.ok) continue;
      for (const line of allocation.lines) addDelta(out, line.accidentId, line.amount);
      transfers.push({
        _id: new Types.ObjectId(),
        fromVehicleId: source._id,
        fromVehicleCode: source.code,
        amount: toPounds(take),
        lines: allocation.lines,
        at: new Date(),
        by: new Types.ObjectId(by),
        byName,
        voidedAt: null,
        voidedBy: null,
        voidReason: null,
      });
      left -= take;
    }
    if (left > 0) throw transferShort(total, wanted);
    return { transfers, out };
  }

  /**
   * Move the source files' `transferredOut` by `deltas`, reading each inside the transaction.
   * Returns the audits: each file's figure before and after.
   */
  private async applyOut(
    deltas: OutDeltas,
    by: string,
    session: ClientSession,
  ): Promise<PendingAudit[]> {
    const files = await fleetAccidentRepository.findLiveByIds([...deltas.keys()], session);
    const audits: PendingAudit[] = [];
    for (const file of files) {
      const delta = deltas.get(String(file._id)) ?? 0;
      if (delta === 0) continue;
      // Floored at zero: the figure is a sum of live lines, so it can only go below by residue.
      const next = Math.max(0, addMoney(file.transferredOut ?? 0, delta));
      await fleetAccidentRepository.setTransferState(
        file._id,
        { transferredOut: next },
        { by, session, bumpVersion: false },
      );
      audits.push({
        id: String(file._id),
        action: 'update',
        before: file,
        after: { ...file, transferredOut: next },
      });
    }
    return audits;
  }

  private async recordAudits(audits: readonly PendingAudit[]): Promise<void> {
    for (const audit of audits) {
      await auditService.record({
        entityRef: entityRef(audit.id),
        action: audit.action,
        ...(audit.action === 'delete'
          ? {}
          : {
              changes: diffChanges(
                audit.before === null ? {} : snapshot(audit.before),
                audit.after === null ? {} : snapshot(audit.after),
              ),
            }),
      });
    }
  }

  async create(input: CreateFleetAccident, by: string): Promise<FleetAccidentDoc> {
    const vehicle = await fleetVehicleRepository.getById(input.vehicleId);
    if (input.transfer !== undefined)
      return this.createWithTransfer(input, input.transfer, by, vehicle.code);
    const doc = await fleetAccidentRepository.create(
      {
        vehicleId: new Types.ObjectId(input.vehicleId),
        occurredAt: input.occurredAt,
        culprit: input.culprit,
        ...culpritFields(input),
        statement: input.statement,
        companyCost: input.companyCost,
        amountCollected: input.amountCollected,
        paidAmount: input.paidAmount,
        status: 'open',
        notes: input.notes ?? null,
      },
      { by },
    );
    await auditService.record({
      entityRef: entityRef(String(doc._id)),
      action: 'create',
      changes: diffChanges({}, snapshot(doc)),
    });
    await emit(FleetEvents.AccidentRecorded, eventPayload(doc, vehicle.code));
    return doc;
  }

  /** A new file that takes from another car as it is recorded — one transaction for both. */
  private async createWithTransfer(
    input: CreateFleetAccident,
    transferInput: FleetAccidentTransferInput,
    by: string,
    code: string,
  ): Promise<FleetAccidentDoc> {
    const byName = await nameOf(by);
    const { doc, audits } = await unitOfWork(async (session) => {
      const { transfers, out } = await this.planTransfers(
        transferInput,
        input.vehicleId,
        null,
        // A new file: its negative is the figures sent — nothing has moved in or out of it yet.
        {
          amountCollected: input.amountCollected,
          companyCost: input.companyCost,
          paidAmount: input.paidAmount,
          transferredIn: 0,
          transferredOut: 0,
        },
        by,
        byName,
        session,
      );
      const created = await fleetAccidentRepository.create(
        {
          vehicleId: new Types.ObjectId(input.vehicleId),
          occurredAt: input.occurredAt,
          culprit: input.culprit,
          ...culpritFields(input),
          statement: input.statement,
          companyCost: input.companyCost,
          amountCollected: input.amountCollected,
          paidAmount: input.paidAmount,
          transfersIn: transfers,
          transferredIn: sumLive(transfers),
          transferredOut: 0,
          status: 'open',
          notes: input.notes ?? null,
        },
        { by, session },
      );
      const sources = await this.applyOut(out, by, session);
      return {
        doc: created,
        audits: [
          {
            id: String(created._id),
            action: 'create',
            before: null,
            after: created,
          } as PendingAudit,
          ...sources,
        ],
      };
    });
    await this.recordAudits(audits);
    await emit(FleetEvents.AccidentRecorded, eventPayload(doc, code));
    return doc;
  }

  /**
   * The mongo filter for one set of accident filters — built ONCE, for both the page and its
   * totals, so the sums under the table can only ever describe the rows the table is drawn from.
   */
  private async filterFor(
    query: FleetAccidentSummaryQuery,
  ): Promise<QueryFilter<FleetAccidentDoc>> {
    return fleetAccidentRepository.accidentFilter({
      vehicleId: query.vehicleId,
      ...(await this.vehicleClause(query)),
      culprit: query.culprit,
      culpritEmployeeId: query.culpritEmployeeId,
      notes: query.notes,
      status: query.status,
      from: query.from,
      to: query.to,
    });
  }

  /**
   * The vehicle codes the reader named, resolved to vehicle ids.
   *
   * An accident stores its vehicle by id and never carries the code, so "show me 213" is a
   * question about the registry that has to be answered before this collection can be filtered at
   * all — the same two-step `maintenance.service` takes for its code filter.
   *
   * `undefined` means the reader did not ask, and nothing is narrowed. An EMPTY ARRAY means they
   * asked about codes no vehicle has, which narrows to nothing — the filter is never dropped for
   * matching nothing, or the screen would answer an impossible search with the whole fleet.
   *
   * TWO SHAPES, one answer. `vehicleCodes` is the filter bar's picker: exact, several, ORed.
   * `code` is the single substring box it replaced, kept working for saved links. Asked together
   * they UNION — both name cars the reader wants, so refusing their sum would answer a wider
   * question with a narrower page. `vehicleId` stays its own clause in the repository, where it
   * intersects, because a dropdown pick is a different kind of statement.
   */
  /**
   * The vehicle half of the filter: the codes the reader named (`vehicleScope`) intersected with
   * the vehicle set — «النوع / التشغيل / الفرع» (plan D10), resolved by `resolveVehicleFilterIds`,
   * deleted cars included, as the other registers resolve them.
   *
   * A type, an operation or a branch is a question about REGISTRY cars, so once one is asked the
   * old book's codes stop reaching rows on their own: a file kept on a car the registry never had
   * has no type to be of. Without one, the codes keep finding those files exactly as before.
   */
  private async vehicleClause(
    query: VehicleFilterQuery & { code?: string | undefined },
  ): Promise<{ vehicleIds?: string[] | undefined; vehicleCodes?: readonly string[] | undefined }> {
    const [byCode, bySet] = await Promise.all([
      this.vehicleScope(query),
      resolveVehicleFilterIds(vehicleSetPart(query)),
    ]);
    return {
      vehicleIds: intersectVehicleIds(byCode, bySet),
      vehicleCodes: bySet === undefined ? query.vehicleCodes : undefined,
    };
  }

  private async vehicleScope(query: {
    vehicleCodes?: readonly string[] | undefined;
    code?: string | undefined;
  }): Promise<string[] | undefined> {
    if (query.vehicleCodes === undefined && query.code === undefined) return undefined;
    const ids = new Set<string>();
    if (query.vehicleCodes !== undefined) {
      for (const id of await fleetVehicleRepository.idsByCodes(query.vehicleCodes)) ids.add(id);
    }
    if (query.code !== undefined) {
      for (const id of await fleetVehicleRepository.idsByCodeSearch(query.code)) ids.add(id);
    }
    return [...ids];
  }

  async list(query: ListFleetAccidentsQuery): Promise<Paginated<FleetAccidentDoc>> {
    return fleetAccidentRepository.listAccidents({
      filter: await this.filterFor(query),
      page: query.page,
      pageSize: query.pageSize,
      sortBy: query.sortBy,
      sortDir: query.sortDir,
      // …and the rest of the reader's order behind it. `sortBy` stays the first column
      // so nothing that only speaks the pagination contract is left sorting by nothing.
      sorts: parseFleetSort(query.sort),
    });
  }

  /**
   * The figures under the table: how many files the filters match and what they add up to.
   *
   * Separate from `list` because it answers a different question — the WHOLE filtered set, not
   * the page — and the query it takes has no `page` or `pageSize` to give it. Summing the rows
   * the client happens to be holding would produce a number that changes when the reader turns
   * the page, which is worse than showing none.
   */
  async summary(query: FleetAccidentSummaryQuery): Promise<FleetAccidentTotalsDto> {
    return this.summaryOver(query);
  }

  /**
   * The figures under the table, for ANY caller holding the screen's own query — `/summary`
   * answers through it, and so does the fleet dashboard (T5.10, T6.5/T6.6, T10.2), which is what
   * makes its number the number the linked screen prints. One filter (`filterFor`), one total.
   */
  async summaryOver(query: FleetAccidentSummaryQuery): Promise<FleetAccidentTotalsDto> {
    return fleetAccidentRepository.totals(await this.filterFor(query));
  }

  /**
   * R-23 — the live files with NO accident date (go-live kept them from the old book): never in a
   * period, so the period card names them «حوادث بلا تاريخ: N». Over the same vehicle filter.
   */
  async undatedCount(filter: VehicleFilterQuery): Promise<number> {
    const vehicle = fleetAccidentRepository.accidentFilter(await this.vehicleClause(filter));
    return fleetAccidentRepository.count({
      $and: [vehicle, { occurredAt: null }],
    } as QueryFilter<FleetAccidentDoc>);
  }

  /**
   * R-12 / T4.9 — the most recently WRITTEN files (`createdAt` desc, `_id` desc) whose accident
   * date is on or after `sinceYmd` (the first of the last 30 Cairo days). An undated file is in no
   * window and never «recent»: a go-live import is stamped with a recent `createdAt`, and the date
   * window is what keeps it from reading as news. Each row carries its DATE only — never a time.
   */
  async recentWritten(input: {
    sinceYmd: string;
    limit: number;
    filter: VehicleFilterQuery;
  }): Promise<FleetDashboardRecentAccidentDto[]> {
    const vehicle = fleetAccidentRepository.accidentFilter(await this.vehicleClause(input.filter));
    const since = calendarDayBounds(input.sinceYmd, input.sinceYmd).from;
    const docs = await fleetAccidentRepository.recentWritten(
      {
        $and: [vehicle, { occurredAt: { $ne: null, $gte: since } }],
      } as QueryFilter<FleetAccidentDoc>,
      input.limit,
    );
    const codes = await fleetVehicleRepository.codesByIds([
      ...new Set(docs.flatMap((doc) => (doc.vehicleId == null ? [] : [String(doc.vehicleId)]))),
    ]);
    return docs.map((doc) => {
      const vehicleId = vehicleIdOf(doc);
      return {
        accidentId: String(doc._id),
        vehicleId,
        code: (vehicleId === null ? null : codes.get(vehicleId)) ?? doc.vehicleCode ?? '—',
        date: ymdOf(doc.occurredAt as Date),
        culprit: doc.culprit ?? null,
        culpritEmployeeIds: culpritIdsOf({
          culpritEmployeeId: doc.culpritEmployeeId ?? null,
          ...(doc.culpritEmployeeIds === undefined
            ? {}
            : { culpritEmployeeIds: doc.culpritEmployeeIds }),
        }),
        status: doc.status as FleetAccidentStatus,
      };
    });
  }

  /**
   * The facts an edit sets, as the body names them. `null` on `culpritEmployeeId` (or an empty
   * `culpritEmployeeIds`) CLEARS the reference — «it turned out to be a third party» is an edit somebody has to be able to make, so
   * undefined (untouched) and null (cleared) are kept apart.
   */
  private factSet(input: UpdateFleetAccident): Partial<FleetAccidentDoc> {
    const set: Partial<FleetAccidentDoc> = {};
    if (input.vehicleId !== undefined) set.vehicleId = new Types.ObjectId(input.vehicleId);
    if (input.occurredAt !== undefined) set.occurredAt = input.occurredAt;
    if (input.culprit !== undefined) set.culprit = input.culprit;
    Object.assign(set, culpritFields(input));
    if (input.statement !== undefined) set.statement = input.statement;
    if (input.companyCost !== undefined) set.companyCost = input.companyCost;
    if (input.amountCollected !== undefined) set.amountCollected = input.amountCollected;
    if (input.paidAmount !== undefined) set.paidAmount = input.paidAmount;
    if (input.notes !== undefined) set.notes = input.notes ?? null;
    return set;
  }

  /**
   * May this file move to `input.vehicleId`? Checked on the file as read INSIDE the transaction
   * that moves it, so a transfer drawing on it at the same moment conflicts with the move rather
   * than slipping in between the check and the write.
   */
  private assertMayMove(
    file: FleetAccidentDoc,
    input: UpdateFleetAccident,
    targetCode: string | null,
  ): void {
    if (input.vehicleId === undefined || input.vehicleId === vehicleIdOf(file)) return;
    // A file kept from the old book, given the registry car that carries its own book code, is
    // not moving: it is the same car, now named by id — and the form cannot save such a file
    // without picking that car.
    if (
      vehicleIdOf(file) === null &&
      file.vehicleCode !== null &&
      file.vehicleCode === targetCode
    ) {
      return;
    }
    // A file that has GIVEN to other cars keeps its car: what it gave is logged against that car,
    // and moving the file would move the gift with it while the log still named the old car.
    if ((file.transferredOut ?? 0) > 0) {
      throw new BusinessRuleError(
        'other files took from this accident — remove those transfers before moving it to another car',
      );
    }
    // …and a file cannot end up on a car it took from: that car would be paying itself.
    if (
      liveTransfers(file).some((transfer) => String(transfer.fromVehicleId) === input.vehicleId)
    ) {
      throw new BusinessRuleError('this accident took from that car — it cannot be moved onto it');
    }
  }

  /** Facts edit — audited, version-aware, publishes nothing (§8 lists no accident.updated). */
  async update(id: string, input: UpdateFleetAccident, by: string): Promise<FleetAccidentDoc> {
    const before = await fleetAccidentRepository.getById(id);
    const movesCar = input.vehicleId !== undefined && input.vehicleId !== vehicleIdOf(before);
    // Moving the car or taking from another car touches transfers — one transaction for it all.
    if (movesCar || input.transfer !== undefined) return this.updateInTransaction(id, input, by);
    const updated = await fleetAccidentRepository.updateById(id, this.factSet(input), {
      by,
      version: input.version,
    });
    await auditService.record({
      entityRef: entityRef(id),
      action: 'update',
      changes: diffChanges(snapshot(before), snapshot(updated)),
    });
    return updated;
  }

  /**
   * An edit that moves the file to another car and/or adds one more transfer onto it.
   *
   * The file is read inside the transaction and written by it, so the move rules are checked on
   * the state the write lands on, and a transfer drawing on this file at the same moment makes one
   * of the two re-run. The version check is the edit's own: a clerk working from a stale copy is
   * refused here, transfer and all.
   */
  private async updateInTransaction(
    id: string,
    input: UpdateFleetAccident,
    by: string,
  ): Promise<FleetAccidentDoc> {
    const target =
      input.vehicleId === undefined ? null : await fleetVehicleRepository.getById(input.vehicleId);
    const byName = input.transfer === undefined ? null : await nameOf(by);
    const { doc, audits } = await unitOfWork(async (session) => {
      const before = await fleetAccidentRepository.findLive(id, session);
      if (before === null) throw new NotFoundError();
      this.assertMayMove(before, input, target?.code ?? null);
      const set = this.factSet(input);
      let out: OutDeltas = new Map();
      if (input.transfer !== undefined) {
        const planned = await this.planTransfers(
          input.transfer,
          input.vehicleId ?? vehicleIdOf(before),
          id,
          // The edit's figures over the file as read in THIS transaction — what it already took and
          // gave included — so two clerks adding to one file cannot both fill the same negative.
          {
            amountCollected: input.amountCollected ?? before.amountCollected,
            companyCost: input.companyCost ?? before.companyCost,
            paidAmount: input.paidAmount ?? before.paidAmount,
            transferredIn: before.transferredIn ?? 0,
            transferredOut: before.transferredOut ?? 0,
          },
          by,
          byName,
          session,
        );
        out = planned.out;
        const transfersIn = [...(before.transfersIn ?? []), ...planned.transfers];
        set.transfersIn = transfersIn;
        set.transferredIn = sumLive(liveTransfers({ transfersIn }));
      }
      const updated = await fleetAccidentRepository.updateById(id, set, {
        by,
        version: input.version,
        session,
      });
      const sources = await this.applyOut(out, by, session);
      return {
        doc: updated,
        audits: [{ id, action: 'update', before, after: updated } as PendingAudit, ...sources],
      };
    });
    await this.recordAudits(audits);
    return doc;
  }

  /**
   * «يجب كود السيارة المأخوذ منها السيارات اللى المبلغ المتبقى بالموجب بس» — every registry car
   * whose files still owe something in total, with that total. A file kept from the old book
   * counts for the registry car carrying its code, exactly as a transfer from that car draws on it.
   *
   * LIVE cars only, and dropped BEFORE the code map is built: a soft-deleted car is refused by the
   * save (`getById` → 404), so offering it would plan a take the server turns down — and a deleted
   * car still carrying an old-book code would otherwise compete with the live car that carries it
   * now for that code's files.
   */
  async carBalances(): Promise<FleetAccidentCarBalanceDto[]> {
    const rows = await fleetAccidentRepository.sumsPerCar();
    const bookCodes = rows
      .filter((row) => row.vehicleId === null && row.vehicleCode !== null)
      .map((row) => row.vehicleCode as string);
    const ids = new Set(
      rows.filter((row) => row.vehicleId !== null).map((row) => String(row.vehicleId)),
    );
    for (const id of await fleetVehicleRepository.liveIdsByCodes(bookCodes)) ids.add(id);
    // Only the live cars among them: a deleted car's own files then match no entry below.
    const codeOf = await fleetVehicleRepository.liveCodesByIds([...ids]);
    // An old-book file is matched to the live cars by the SAME rule the save's cap reads it with
    // (`liveOfCar` → `anyVehicleCode`; `sameVehicleCode` here): whitespace read as one space, Latin
    // case ignored. The go-live registry stores «فورتشنر 2 » and the book wrote «فورتشنر 2»; an
    // exact key dropped that file from the car's figure while the save still counted it, so the
    // list offered a figure the save then refused (or left out a car the save would allow).
    const idsOfCode = new Map<string, string[]>();
    for (const [id, code] of codeOf) {
      const key = codeKey(code);
      idsOfCode.set(key, [...(idsOfCode.get(key) ?? []), id]);
    }
    const totals = new Map<
      string,
      {
        amountCollected: number;
        companyCost: number;
        paidAmount: number;
        transferredIn: number;
        transferredOut: number;
      }
    >();
    for (const row of rows) {
      // Every live car the save would count this row for: its own car, or — for an old-book file —
      // each live car whose code is the book's code (the save's `liveOfCar` counts it for each).
      const owners =
        row.vehicleId !== null
          ? [String(row.vehicleId)]
          : row.vehicleCode === null
            ? []
            : (idsOfCode.get(codeKey(row.vehicleCode)) ?? []);
      for (const id of owners) {
        if (!codeOf.has(id)) continue;
        const sum = totals.get(id) ?? {
          amountCollected: 0,
          companyCost: 0,
          paidAmount: 0,
          transferredIn: 0,
          transferredOut: 0,
        };
        sum.amountCollected += row.amountCollected;
        sum.companyCost += row.companyCost;
        sum.paidAmount += row.paidAmount;
        sum.transferredIn += row.transferredIn;
        sum.transferredOut += row.transferredOut;
        totals.set(id, sum);
      }
    }
    return [...totals.entries()]
      .map(([vehicleId, sums]) => ({
        vehicleId,
        vehicleCode: codeOf.get(vehicleId) ?? '',
        remaining: fleetAccidentRemaining(sums),
      }))
      .filter((car) => car.remaining > 0)
      .sort((a, b) => compareFleetVehicleCodes(a.vehicleCode, b.vehicleCode));
  }

  /**
   * «خدت من مين او ادت ل مين» — one car's transfers, both directions, and what it has left.
   *
   * `remaining` is computed by the same code that caps a new transfer, over the same files, so the
   * figure the clerk is shown is the figure the save will be checked against.
   */
  async carTransfers(vehicleId: string): Promise<FleetAccidentCarTransfersDto> {
    const vehicle = await fleetVehicleRepository.getById(vehicleId);
    const files = await fleetAccidentRepository.liveOfCar(String(vehicle._id), vehicle.code);
    const entries: FleetAccidentTransferEntryDto[] = [];
    for (const file of files) {
      for (const transfer of liveTransfers(file)) {
        entries.push({
          transferId: String(transfer._id),
          accidentId: String(file._id),
          direction: 'in',
          otherVehicleId: String(transfer.fromVehicleId),
          otherVehicleCode: transfer.fromVehicleCode,
          amount: transfer.amount,
          at: transfer.at.toISOString(),
          byName: transfer.byName ?? null,
        });
      }
    }
    const takers = await fleetAccidentRepository.takersFrom(String(vehicle._id));
    const codes = await fleetVehicleRepository.codesByIds(
      takers.map((taker) => vehicleIdOf(taker)).filter((id): id is string => id !== null),
    );
    for (const taker of takers) {
      const takerVehicle = vehicleIdOf(taker);
      for (const transfer of liveTransfers(taker)) {
        if (String(transfer.fromVehicleId) !== String(vehicle._id)) continue;
        entries.push({
          transferId: String(transfer._id),
          accidentId: String(taker._id),
          direction: 'out',
          otherVehicleId: takerVehicle,
          otherVehicleCode:
            (takerVehicle === null ? null : codes.get(takerVehicle)) ?? taker.vehicleCode ?? null,
          amount: transfer.amount,
          at: transfer.at.toISOString(),
          byName: transfer.byName ?? null,
        });
      }
    }
    entries.sort((a, b) => b.at.localeCompare(a.at) || a.transferId.localeCompare(b.transferId));
    return {
      vehicleId: String(vehicle._id),
      vehicleCode: vehicle.code,
      remaining: carRemaining(files),
      entries,
    };
  }

  /**
   * Remove one transfer from the log: the amount goes back to the files it was drawn from, and the
   * file that received it stops counting it. The transfer itself stays on the file, voided.
   */
  async voidTransfer(accidentId: string, transferId: string, by: string): Promise<void> {
    const audits = await unitOfWork(async (session) => {
      const file = await fleetAccidentRepository.findLive(accidentId, session);
      if (file === null) throw new NotFoundError();
      const target = liveTransfers(file).find((transfer) => String(transfer._id) === transferId);
      if (target === undefined) throw new NotFoundError('no such transfer on this accident');
      const out: OutDeltas = new Map();
      for (const line of target.lines) addDelta(out, line.accidentId, -line.amount);
      const transfersIn = (file.transfersIn ?? []).map((transfer) =>
        String(transfer._id) === transferId ? voided(transfer, by, 'removed') : transfer,
      );
      const transferredIn = sumLive(liveTransfers({ transfersIn }));
      await fleetAccidentRepository.setTransferState(
        file._id,
        { transfersIn, transferredIn },
        { by, session, bumpVersion: true },
      );
      const sources = await this.applyOut(out, by, session);
      return [
        {
          id: accidentId,
          action: 'update',
          before: file,
          after: { ...file, transfersIn, transferredIn },
        } as PendingAudit,
        ...sources,
      ];
    });
    await this.recordAudits(audits);
  }

  /** FR-10 — open↔closed, both directions, each audited and published; a no-op is refused. */
  async setStatus(
    id: string,
    input: SetFleetAccidentStatus,
    by: string,
  ): Promise<FleetAccidentDoc> {
    const before = await fleetAccidentRepository.getById(id);
    if (before.status === input.status) {
      throw new ConflictError(`the accident is already ${input.status} (FR-10 refuses no-ops)`);
    }
    const updated = await fleetAccidentRepository.updateById(
      id,
      { status: input.status },
      { by, version: input.version },
    );
    await auditService.record({
      entityRef: entityRef(id),
      action: 'statusChange',
      changes: [{ field: 'status', old: before.status, new: updated.status }],
    });
    // A file kept from the old book for a car the registry never had names its car itself.
    const code =
      updated.vehicleId == null
        ? (updated.vehicleCode ?? '')
        : (await fleetVehicleRepository.getById(String(updated.vehicleId))).code;
    await emit(
      input.status === 'closed' ? FleetEvents.AccidentClosed : FleetEvents.AccidentReopened,
      eventPayload(updated, code),
    );
    return updated;
  }

  /**
   * Delete a file — and with it every transfer it is part of.
   *
   * A file that RECEIVED transfers gives their amounts back to the cars they came from. A file
   * that GAVE to others takes back what they drew from it: those transfers are voided whole, so
   * each of their other source files is restored too and no figure is left counting half of one.
   * Every voided transfer stays on its file, as the deleted file itself stays in the database.
   */
  /** The car a file is on — what the branch rule asks before a write (`null`: an old-book file). */
  async vehicleIdOf(id: string): Promise<string | null> {
    return vehicleIdOf(await fleetAccidentRepository.getById(id));
  }

  async softDelete(id: string, by: string): Promise<void> {
    // Read and deleted in ONE transaction, always: whether the file is part of a transfer is
    // decided on the state the delete lands on, so a transfer committing onto it — or drawing on
    // it — at the same moment conflicts with the delete instead of being left counting a deleted
    // file.
    const audits = await unitOfWork(async (session) => {
      const file = await fleetAccidentRepository.findLive(id, session);
      if (file === null) throw new NotFoundError();
      const out: OutDeltas = new Map();
      const pending: PendingAudit[] = [];
      // What this file took, handed back.
      for (const transfer of liveTransfers(file)) {
        for (const line of transfer.lines) addDelta(out, line.accidentId, -line.amount);
      }
      if (liveTransfers(file).length > 0) {
        await fleetAccidentRepository.setTransferState(
          file._id,
          {
            transfersIn: (file.transfersIn ?? []).map((transfer) =>
              transfer.voidedAt == null ? voided(transfer, by, 'fileDeleted') : transfer,
            ),
            transferredIn: 0,
          },
          { by, session, bumpVersion: true },
        );
      }
      // What others took from this file, taken back — whole transfers, not just this file's line.
      for (const taker of await fleetAccidentRepository.takersOf(id, session)) {
        if (String(taker._id) === id) continue;
        const transfersIn = (taker.transfersIn ?? []).map((transfer) => {
          const drawsHere =
            transfer.voidedAt == null &&
            transfer.lines.some((line) => String(line.accidentId) === id);
          if (!drawsHere) return transfer;
          for (const line of transfer.lines) addDelta(out, line.accidentId, -line.amount);
          return voided(transfer, by, 'fileDeleted');
        });
        const transferredIn = sumLive(liveTransfers({ transfersIn }));
        await fleetAccidentRepository.setTransferState(
          taker._id,
          { transfersIn, transferredIn },
          { by, session, bumpVersion: true },
        );
        pending.push({
          id: String(taker._id),
          action: 'update',
          before: taker,
          after: { ...taker, transfersIn, transferredIn },
        });
      }
      // The file being deleted is not restored — it is leaving every figure anyway.
      out.delete(id);
      pending.push(...(await this.applyOut(out, by, session)));
      await fleetAccidentRepository.softDeleteById(id, { by, session });
      pending.push({ id, action: 'delete', before: null, after: null });
      return pending;
    });
    await this.recordAudits(audits);
  }
}

export const fleetAccidentService = new FleetAccidentService();
