// Fuel cards: the registry of cards, the charging the clerk approves, and the transfers between
// two cards. Every balance change is written with its movement in ONE transaction.
import { Types, type ClientSession, type QueryFilter } from 'mongoose';
import {
  FLEET_DASHBOARD_FUEL_CARD_STATES,
  addDaysYmd,
  calendarDayBounds,
  compareFleetVehicleCodes,
  ymdOf,
  type ApproveFleetFuelCharge,
  type FleetDashboardFuelCardState,
  type FleetDashboardNowFuelCardRowDto,
  type LocalizedString,
  type CreateFleetFuelCard,
  type FleetFuelCardDto,
  type FleetFuelCardMovementDto,
  type FleetFuelCardSummaryQuery,
  type FleetFuelCardTotalsDto,
  type FleetFuelLinkPlaceDto,
  type FleetFuelMovementRepairDto,
  type FleetFuelTransferResultDto,
  type ListFleetFuelCardMovementsQuery,
  type ListFleetFuelCardsQuery,
  type Paginated,
  type RequestFleetFuelCharge,
  type TransferFleetFuelBalance,
  type TransferFleetFuelBatch,
  type FleetFuelTransferBatchResultDto,
  type UpdateFleetFuelCard,
  parseFleetSort,
} from '@ecms/contracts';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from '../../../shared/errors';
import { fileService, type FileDoc, type UploadedBinary } from '../../../platform/files';
import { type AuthContext, hasPermission } from '../../../shared/types';
import { auditService } from '../../../platform/audit';
import { unitOfWork } from '../../../platform/kernel/unit-of-work';
import { diffChanges } from '../../../shared/utils/diff';
import { fleetVehicleRepository, intersectVehicleIds } from '../vehicles/vehicle.repository';
import { resolveVehicleFilterIds } from '../vehicles/vehicle-set';
import { isVehicleWritable } from '../vehicles/vehicle-status';
import { fleetVehicleTypeRepository } from '../vehicle-types/vehicle-type.repository';
import { fleetReceiptRepository } from '../receipts/receipt.repository';
import { actorNamesOf } from '../fleet-actor-name';
import { fleetFuelCardMovementRepository, fleetFuelCardRepository } from './fuel-card.repository';
import {
  FleetFuelCardMovementModel,
  type FleetFuelCardDoc,
  type FleetFuelCardMovementDoc,
  type FleetFuelMovementPlace,
  type FleetFuelMovementRepair,
} from './fuel-card.model';
import { resolveFuelCardDocsCategoryId } from './fuel-card-files';
import { hasPin, openPin, sealPin, typedPin } from './fuel-card-pin';
import { hasThumb, validateThumb } from './fuel-card-thumbs';

/** A card's audit ref — the realtime entity `fleet.fuelCard` the cards and charging screens follow. */
export const fuelCardEntityRef = (id: string) => ({
  moduleId: 'fleet',
  entityType: 'fuelCard',
  entityId: id,
});
const entityRef = fuelCardEntityRef;
const snapshot = (doc: FleetFuelCardDoc) => fuelCardSnapshot(doc);
/** How an audit line names a PIN: that there was one, and nothing of it. */
const REDACTED = '[redacted]';
const piastres = (egp: number): number => Math.round(egp * 100);
const round = (value: number): number => Math.round(value * 100) / 100;

export interface FuelCardWithCode {
  doc: FleetFuelCardDoc;
  vehicleCode: string | null;
}

export const toFuelCardDto = ({ doc, vehicleCode }: FuelCardWithCode): FleetFuelCardDto => ({
  id: String(doc._id),
  vehicleId: doc.vehicleId == null ? null : String(doc.vehicleId),
  vehicleCode: doc.vehicleId == null ? null : vehicleCode,
  label: doc.vehicleId == null ? (doc.label ?? null) : null,
  company: doc.company,
  name: doc.name,
  number: doc.number,
  expiresAt: doc.expiresAt?.toISOString() ?? null,
  hasPassword: hasPin(doc),
  balance: doc.balance,
  requestedAmount: doc.requestedAmount ?? null,
  requestedAt: doc.requestedAt?.toISOString() ?? null,
  lastChargedAt: doc.lastChargedAt?.toISOString() ?? null,
  image:
    doc.image == null
      ? null
      : {
          fileId: String(doc.image.fileId),
          fileName: doc.image.fileName,
          mime: doc.image.mime,
          size: doc.image.size,
          uploadedAt: doc.image.uploadedAt.toISOString(),
        },
  imageThumb: hasThumb(doc.image),
  version: doc.__v,
  createdAt: doc.createdAt.toISOString(),
  updatedAt: doc.updatedAt.toISOString(),
});

/** The car a receipt line paid for — the receipt's own car, which need not be the card's. */
export interface ReceiptCar {
  vehicleId: string;
  vehicleCode: string | null;
}

/** A `sheetLink` line's place, as answered. */
const placeDto = (place: FleetFuelMovementPlace): FleetFuelLinkPlaceDto => ({
  vehicleId: place.vehicleId == null ? null : String(place.vehicleId),
  vehicleCode: place.vehicleCode ?? null,
  label: place.label ?? null,
});

export const toFuelMovementDto = (
  doc: FleetFuelCardMovementDoc,
  counterpartNumber: string | null,
  receiptCar: ReceiptCar | null = null,
  byName: string | null = null,
  /** Who decided the sheet that cancelled this charge, by name; `null` when unknown. */
  cancelledByName: string | null = null,
): FleetFuelCardMovementDto => ({
  id: String(doc._id),
  cardId: String(doc.cardId),
  kind: doc.kind,
  amount: doc.amount,
  balanceAfter: doc.balanceAfter,
  counterpartCardId: doc.counterpartCardId == null ? null : String(doc.counterpartCardId),
  counterpartNumber,
  receiptVehicleId: doc.kind === 'receipt' ? (receiptCar?.vehicleId ?? null) : null,
  receiptVehicleCode: doc.kind === 'receipt' ? (receiptCar?.vehicleCode ?? null) : null,
  at: doc.at.toISOString(),
  createdAt: doc.createdAt.toISOString(),
  byName,
  // Absent on every line but the two sheet kinds — read as none.
  sheet:
    doc.reconciliation == null
      ? null
      : {
          reconciliationId: String(doc.reconciliation.reconciliationId),
          fileName: doc.reconciliation.fileName,
          sheetBalance: doc.reconciliation.sheetBalance,
          systemBalance: doc.reconciliation.systemBalance,
          // Absent on a line that cancelled nothing, and on every line before 6a.
          cancelledCharges: (doc.reconciliation.cancelled ?? []).map((charge) => ({
            id: String(charge.movementId),
            amount: charge.amount,
          })),
        },
  cancelledBySheet:
    doc.cancelledBySheet == null
      ? null
      : {
          reconciliationId: String(doc.cancelledBySheet.reconciliationId),
          fileName: doc.cancelledBySheet.fileName,
          at: doc.cancelledBySheet.at.toISOString(),
          byName: cancelledByName,
        },
  link:
    doc.link == null
      ? null
      : {
          from: placeDto(doc.link.from),
          to: placeDto(doc.link.to),
          sheetCode: doc.link.sheetCode ?? null,
          reconciliationId: String(doc.link.reconciliationId),
          fileName: doc.link.fileName,
        },
  // Only on a `dataFix` line («تصحيح أرقام الكروت») — numbers by their last four only.
  repair: doc.repair == null ? null : repairDto(doc.repair),
});

const lastFour = (number: string | null | undefined): string | null =>
  number == null || number === '' ? null : number.replace(/\D/gu, '').slice(-4);
const dayOf = (date: Date | null | undefined): string | null =>
  date == null ? null : date.toISOString().slice(0, 10);

/** A `dataFix` line's correction, as the log shows it. */
export const repairDto = (repair: FleetFuelMovementRepair): FleetFuelMovementRepairDto => ({
  key: repair.key,
  unit: repair.unit,
  kind: repair.kind,
  numberBeforeLast4: lastFour(repair.numberBefore),
  numberAfterLast4: lastFour(repair.numberAfter),
  pinMoved: repair.pinMoved ?? null,
  photoMoved: repair.photoMoved ?? null,
  expiryBefore: dayOf(repair.expiryBefore),
  expiryAfter: dayOf(repair.expiryAfter),
  nameBefore: repair.nameBefore ?? null,
  nameAfter: repair.nameAfter ?? null,
  openingBefore: repair.openingBefore ?? null,
  openingAfter: repair.openingAfter ?? null,
});

/** The password never enters the audit trail. */
export const fuelCardSnapshot = (doc: FleetFuelCardDoc) => ({
  vehicleId: doc.vehicleId == null ? null : String(doc.vehicleId),
  label: doc.label ?? null,
  company: doc.company,
  name: doc.name,
  number: doc.number,
  expiresAt: doc.expiresAt?.toISOString() ?? null,
  hasPassword: hasPin(doc),
});

class FleetFuelCardService {
  private async codesFor(docs: readonly FleetFuelCardDoc[]): Promise<Map<string, string>> {
    return fleetVehicleRepository.codesByIds([
      ...new Set(docs.flatMap((doc) => (doc.vehicleId == null ? [] : [String(doc.vehicleId)]))),
    ]);
  }

  async withCode(doc: FleetFuelCardDoc): Promise<FuelCardWithCode> {
    const codes = await this.codesFor([doc]);
    return { doc, vehicleCode: codes.get(String(doc.vehicleId)) ?? null };
  }

  /**
   * The cards a query names. «الفرع» is the branch of the card's CURRENT car, resolved the way every
   * screen resolves a vehicle set (`resolveVehicleFilterIds`: deleted cars included, by their last
   * branch) and intersected with the typed codes; a card on no car has no car in any branch, so it
   * drops out under a branch — the `vehicleId $in` clause never matches null. `[]` narrows to
   * nothing.
   */
  private async filterFor(
    query: FleetFuelCardSummaryQuery,
  ): Promise<QueryFilter<FleetFuelCardDoc>> {
    return (await this.filtersFor(query)).cards;
  }

  /**
   * `filterFor`'s filter (`cards`) and beside it its CARD-IDENTITY part (`identity`): which cards —
   * their car (codes, branch), company and number — never their state (an expiry window, a request
   * waiting, a balance below a line). The car set is resolved once for both.
   */
  private async filtersFor(query: FleetFuelCardSummaryQuery): Promise<{
    cards: QueryFilter<FleetFuelCardDoc>;
    identity: QueryFilter<FleetFuelCardDoc>;
  }> {
    const [byCode, byBranch] = await Promise.all([
      query.vehicleCodes === undefined
        ? undefined
        : fleetVehicleRepository.idsByCodes(query.vehicleCodes),
      query.branchIds === undefined
        ? undefined
        : resolveVehicleFilterIds({ branchIds: query.branchIds }),
    ]);
    const identity = {
      vehicleIds: intersectVehicleIds(byCode, byBranch),
      company: query.company,
      number: query.number,
    };
    return {
      cards: fleetFuelCardRepository.cardFilter({
        ...identity,
        expiresBefore: query.expiresBefore,
        expiresFrom: query.expiresFrom,
        requested: query.requested,
        balanceBelow: query.balanceBelow,
      }),
      identity: fleetFuelCardRepository.cardFilter(identity),
    };
  }

  async list(
    query: ListFleetFuelCardsQuery,
  ): Promise<Paginated<FleetFuelCardDoc> & { codes: Map<string, string> }> {
    const page = await fleetFuelCardRepository.listCards({
      filter: await this.filterFor(query),
      page: query.page,
      pageSize: query.pageSize,
      sortBy: query.sortBy ?? 'vehicleCode',
      sortDir: query.sortDir ?? 'asc',
      sorts: parseFleetSort(query.sort),
    });
    return { ...page, codes: await this.codesFor(page.items) };
  }

  /**
   * The cards' totals. `now` is the clock «شُحن اليوم» (its Cairo day) is measured from — the
   * request's own instant by default, as it always was; the fleet dashboard passes the one clock its
   * whole read runs on, so every figure on it is counted at the same instant.
   */
  async summary(
    query: FleetFuelCardSummaryQuery,
    now: Date = new Date(),
    /** `charged: false` — the caller reads the counts only; «شُحن اليوم» is not asked (0). */
    opts: { charged?: boolean } = {},
  ): Promise<FleetFuelCardTotalsDto> {
    const { cards, identity } = await this.filtersFor(query);
    // «شُحن اليوم» follows WHICH cards are shown (company, cars, branch, number) — never the state
    // filter: a request is cleared once its charge is approved, and a charged card is back above
    // the yellow line, so «طلبات بانتظار الاعتماد» / «رصيد منخفض» would leave today's charges out.
    return fleetFuelCardRepository.totals(cards, now, { ...opts, chargedOver: identity });
  }

  /**
   * The cards a query names by WHO they are (its card-identity part), by id — deleted cards too: a
   * stored sheet's lines and today's charges stay history when their card goes (e.g. one replaced
   * by a number repair), and the company view counts them, so a branch counts them by the card's
   * car as well.
   */
  async cardIdsOf(query: FleetFuelCardSummaryQuery): Promise<string[]> {
    const { identity } = await this.filtersFor(query);
    return (await fleetFuelCardRepository.idsOfAny(identity)).map(String);
  }

  /**
   * «أقربها» — the earliest expiry day among the cards the query names (its `expiresFrom` …
   * `expiresBefore` is the window, as the expiring cards' own link sends it), 'YYYY-MM-DD'; `null`
   * when none expires in it.
   */
  async nearestExpiry(query: FleetFuelCardSummaryQuery): Promise<string | null> {
    const at = await fleetFuelCardRepository.nearestExpiry(await this.filterFor(query));
    return at === null ? null : ymdOf(at);
  }

  /**
   * «كروت تحتاج متابعة» — every card the query names that needs follow-up, with its states, the
   * most urgent first: expired (on or before `today`) → «يوشك على النفاد» (below the red line) → a
   * «طلب رصيد» waiting → a low balance (below the yellow line, not already red) → expiring after
   * today within `warnDays` — the same bounds the cards' and the charging screens' own links send.
   * Within a state, the car's code («150» before «151»), the cards on no car last by their label.
   * At most `limit` rows; `total` = every flagged card. Each row's car is named as it is now — a
   * deleted car too (the card still sits on it): no record link then.
   */
  async attentionList(
    query: FleetFuelCardSummaryQuery,
    rules: { today: string; warnDays: number; yellowAt: number; redAt: number; limit: number },
  ): Promise<{ rows: FleetDashboardNowFuelCardRowDto[]; total: number }> {
    const bounds = {
      expiredBefore: calendarDayBounds(rules.today, rules.today).before,
      expiringFrom: calendarDayBounds(addDaysYmd(rules.today, 1), addDaysYmd(rules.today, 1)).from,
      expiringBefore: calendarDayBounds(
        addDaysYmd(rules.today, rules.warnDays),
        addDaysYmd(rules.today, rules.warnDays),
      ).before,
    };
    const docs = await fleetFuelCardRepository.flagged(await this.filterFor(query), {
      ...bounds,
      yellowAt: rules.yellowAt,
      redAt: rules.redAt,
    });
    const statesOf = (doc: FleetFuelCardDoc): FleetDashboardFuelCardState[] => {
      const at = doc.expiresAt?.getTime() ?? null;
      const red = doc.balance < rules.redAt;
      const on: Record<FleetDashboardFuelCardState, boolean> = {
        expired: at !== null && at <= bounds.expiredBefore.getTime(),
        critical: red,
        requested: doc.requestedAmount != null,
        low: doc.balance < rules.yellowAt && !red,
        expiring:
          at !== null &&
          at >= bounds.expiringFrom.getTime() &&
          at <= bounds.expiringBefore.getTime(),
      };
      return FLEET_DASHBOARD_FUEL_CARD_STATES.filter((state) => on[state]);
    };
    const cars = new Map(
      (
        await fleetVehicleRepository.findByIdsSystem([
          ...new Set(docs.flatMap((doc) => (doc.vehicleId == null ? [] : [String(doc.vehicleId)]))),
        ])
      ).map((car) => [String(car._id), car]),
    );
    const flagged = docs
      .map((doc) => {
        const car = doc.vehicleId == null ? undefined : cars.get(String(doc.vehicleId));
        return { doc, car, states: statesOf(doc) };
      })
      .filter((card) => card.states.length > 0);
    const rank = (states: readonly FleetDashboardFuelCardState[]): number =>
      FLEET_DASHBOARD_FUEL_CARD_STATES.indexOf(states[0] as FleetDashboardFuelCardState);
    flagged.sort((a, b) => {
      const byState = rank(a.states) - rank(b.states);
      if (byState !== 0) return byState;
      const aCode = a.car?.code ?? null;
      const bCode = b.car?.code ?? null;
      if ((aCode === null) !== (bCode === null)) return aCode === null ? 1 : -1;
      const byCode =
        aCode !== null && bCode !== null
          ? compareFleetVehicleCodes(aCode, bCode)
          : (a.doc.label ?? '').localeCompare(b.doc.label ?? '', 'ar');
      return byCode !== 0 ? byCode : String(a.doc._id).localeCompare(String(b.doc._id));
    });
    const shown = flagged.slice(0, rules.limit);
    const typeIds = [
      ...new Set(shown.flatMap(({ car }) => (car?.typeId == null ? [] : [String(car.typeId)]))),
    ];
    const types =
      typeIds.length === 0 ? [] : await fleetVehicleTypeRepository.findByIdsSystem(typeIds);
    const makes = new Map(types.map((type) => [String(type._id), type.name as LocalizedString]));
    const rows = shown.map(({ doc, car, states }): FleetDashboardNowFuelCardRowDto => {
      const vehicleId = doc.vehicleId == null ? null : String(doc.vehicleId);
      return {
        cardId: String(doc._id),
        company: doc.company,
        number: doc.number,
        vehicleId,
        code: car?.code ?? null,
        typeName: car?.typeId == null ? null : (makes.get(String(car.typeId)) ?? null),
        vehicleDeleted: vehicleId !== null && (car === undefined || car.isDeleted === true),
        label: vehicleId === null ? (doc.label ?? null) : null,
        balance: round(doc.balance),
        requestedAmount: doc.requestedAmount == null ? null : round(doc.requestedAmount),
        expiresAt: doc.expiresAt == null ? null : ymdOf(doc.expiresAt),
        states,
      };
    });
    return { rows, total: flagged.length };
  }

  async get(id: string): Promise<FuelCardWithCode> {
    return this.withCode(await fleetFuelCardRepository.getById(id));
  }

  /**
   * The password, for a reader holding the grant — nothing else is returned with it. `null` is a
   * card with none; a sealed one that will not open is a server error, never `null`.
   */
  async reveal(id: string): Promise<string | null> {
    return openPin(await fleetFuelCardRepository.getById(id));
  }

  private async assertVehicle(vehicleId: string): Promise<void> {
    const vehicle = await fleetVehicleRepository.getById(vehicleId);
    if (!isVehicleWritable(vehicle.status)) {
      throw new ConflictError('a disposed vehicle cannot hold a fuel card');
    }
  }

  async create(input: CreateFleetFuelCard, by: string): Promise<FuelCardWithCode> {
    if (input.vehicleId !== null) await this.assertVehicle(input.vehicleId);
    // Minted first: the PIN is sealed under a context that names the card (DB-6).
    const _id = new Types.ObjectId();
    const doc = await fleetFuelCardRepository.create(
      {
        _id,
        vehicleId: input.vehicleId === null ? null : new Types.ObjectId(input.vehicleId),
        // A card on a car is named by the car; the label is only for a card on none.
        label: input.vehicleId === null ? (input.label ?? null) : null,
        company: input.company,
        name: input.name,
        number: input.number,
        expiresAt: input.expiresAt,
        password: null,
        passwordRef: await sealPin(String(_id), input.password),
        balance: 0,
        requestedAmount: null,
        requestedAt: null,
        lastChargedAt: null,
      },
      { by },
    );
    await auditService.record({
      entityRef: entityRef(String(doc._id)),
      action: 'create',
      changes: diffChanges({}, snapshot(doc)),
    });
    return this.withCode(doc);
  }

  async update(id: string, input: UpdateFleetFuelCard, by: string): Promise<FuelCardWithCode> {
    const before = await fleetFuelCardRepository.getById(id);
    if (input.vehicleId !== undefined && input.vehicleId !== null) {
      await this.assertVehicle(input.vehicleId);
    }
    const set: Partial<FleetFuelCardDoc> = {};
    if (input.vehicleId !== undefined) {
      set.vehicleId = input.vehicleId === null ? null : new Types.ObjectId(input.vehicleId);
    }
    // A card on no car is known by its label; a card on a car is named by the car and keeps none.
    const onNoCar =
      input.vehicleId === undefined ? before.vehicleId == null : input.vehicleId === null;
    if (onNoCar) {
      const label = input.label === undefined ? (before.label ?? null) : (input.label ?? null);
      if (label === null || label === '') throw new ConflictError('a card on no car needs a label');
      set.label = label;
    } else {
      set.label = null;
    }
    if (input.company !== undefined) set.company = input.company;
    if (input.name !== undefined) set.name = input.name;
    if (input.number !== undefined) set.number = input.number;
    if (input.expiresAt !== undefined) set.expiresAt = input.expiresAt;
    // Compared in memory with the PIN on the card: the dialog sends a revealed one back unchanged.
    const pin = input.password === undefined ? null : await typedPin(before, input.password);
    if (pin !== null) Object.assign(set, pin.set);
    const updated = await fleetFuelCardRepository.updateById(id, set, {
      by,
      version: input.version,
    });
    await auditService.record({
      entityRef: entityRef(id),
      action: 'update',
      changes: [
        ...diffChanges(snapshot(before), snapshot(updated)),
        // One PIN replaced by another leaves `hasPassword` as it was; the values are never written.
        ...(pin?.changed === true
          ? [{ field: 'password', old: hasPin(before) ? REDACTED : null, new: REDACTED }]
          : []),
      ],
    });
    return this.withCode(updated);
  }

  async remove(id: string, by: string): Promise<void> {
    const before = await fleetFuelCardRepository.getById(id);
    if (before.balance > 0) {
      throw new ConflictError(
        'a card that still holds a balance cannot be deleted — transfer it first',
      );
    }
    await fleetFuelCardRepository.softDeleteById(id, { by });
    await auditService.record({ entityRef: entityRef(id), action: 'delete' });
  }

  // ── Charging ─────────────────────────────────────────────────────────────

  /** «طلب رصيد» — written on the row; `null` takes it back. */
  async request(id: string, input: RequestFleetFuelCharge, by: string): Promise<FuelCardWithCode> {
    const before = await fleetFuelCardRepository.getById(id);
    const updated = await fleetFuelCardRepository.updateById(
      id,
      {
        requestedAmount: input.amount,
        requestedAt: input.amount === null ? null : new Date(),
      },
      { by, version: input.version },
    );
    await auditService.record({
      entityRef: entityRef(id),
      action: 'update',
      changes: [
        {
          field: 'requestedAmount',
          old: before.requestedAmount == null ? null : String(before.requestedAmount),
          new: input.amount === null ? null : String(input.amount),
        },
      ],
    });
    return this.withCode(updated);
  }

  /** The ✓ — the request becomes balance, with its movement, in one transaction. */
  async approve(id: string, input: ApproveFleetFuelCharge, by: string): Promise<FuelCardWithCode> {
    const { updated, amount } = await unitOfWork(async (session) => {
      const card = await fleetFuelCardRepository.findLive(id, session);
      if (card === null) throw new NotFoundError();
      if (card.requestedAmount == null) throw new ConflictError('this card has no charge request');
      const amount = card.requestedAmount;
      const balanceAfter = (piastres(card.balance) + piastres(amount)) / 100;
      const now = new Date();
      const updated = await fleetFuelCardRepository.updateById(
        id,
        { balance: balanceAfter, requestedAmount: null, requestedAt: null, lastChargedAt: now },
        { by, version: input.version, session },
      );
      await this.movement(card, 'charge', amount, balanceAfter, null, null, now, by, session);
      return { updated, amount };
    });
    await auditService.record({
      entityRef: entityRef(id),
      action: 'update',
      changes: [
        { field: 'balance', old: String(updated.balance - amount), new: String(updated.balance) },
      ],
    });
    return this.withCode(updated);
  }

  private async movement(
    card: FleetFuelCardDoc,
    kind: FleetFuelCardMovementDoc['kind'],
    amount: number,
    balanceAfter: number,
    counterpartCardId: Types.ObjectId | null,
    receiptId: Types.ObjectId | null,
    at: Date,
    by: string,
    session: ClientSession,
  ): Promise<void> {
    await fleetFuelCardMovementRepository.create(
      { cardId: card._id, kind, amount, balanceAfter, counterpartCardId, receiptId, at },
      { by, session },
    );
  }

  /** «تحويل رصيد بين كارتين» — out of one, into the other, both inside one transaction. */
  async transfer(input: TransferFleetFuelBalance, by: string): Promise<FleetFuelTransferResultDto> {
    const { from, to } = await unitOfWork(async (session) => {
      // One after the other: the MongoDB driver 7 starts a transaction on its first REPLY, so two
      // first reads sent together both try to start it and the server refuses the second.
      const from = await fleetFuelCardRepository.findLive(input.fromCardId, session);
      const to = await fleetFuelCardRepository.findLive(input.toCardId, session);
      if (from === null || to === null) throw new NotFoundError('card not found');
      // «لازم تكون نفس الشركه … وطنيه ل وطنيه ومينفعش وطنيه ل شيل اوت والعكس صحيح»: a balance is
      // the company's money on its own card network, and does not cross to the other one.
      if (from.company !== to.company) {
        throw new ValidationError([
          {
            field: 'body.toCardId',
            code: 'INVALID',
            message: 'a balance moves only between two cards of the same company',
          },
        ]);
      }
      if (piastres(from.balance) < piastres(input.amount)) {
        throw new ValidationError([
          {
            field: 'body.amount',
            code: 'INVALID',
            message: `the card holds only ${from.balance} — it cannot give ${input.amount}`,
          },
        ]);
      }
      const now = new Date();
      const fromAfter = (piastres(from.balance) - piastres(input.amount)) / 100;
      const toAfter = (piastres(to.balance) + piastres(input.amount)) / 100;
      const fromUpdated = await fleetFuelCardRepository.updateById(
        String(from._id),
        { balance: fromAfter },
        { by, version: from.__v, session },
      );
      const toUpdated = await fleetFuelCardRepository.updateById(
        String(to._id),
        { balance: toAfter },
        { by, version: to.__v, session },
      );
      await this.movement(
        from,
        'transferOut',
        -input.amount,
        fromAfter,
        to._id,
        null,
        now,
        by,
        session,
      );
      await this.movement(
        to,
        'transferIn',
        input.amount,
        toAfter,
        from._id,
        null,
        now,
        by,
        session,
      );
      return { from: fromUpdated, to: toUpdated };
    });
    await auditService.record({
      entityRef: entityRef(String(from._id)),
      action: 'transfer',
      changes: [
        {
          field: 'balance',
          old: String(round(from.balance + input.amount)),
          new: String(from.balance),
        },
      ],
    });
    await auditService.record({
      entityRef: entityRef(String(to._id)),
      action: 'transfer',
      changes: [
        {
          field: 'balance',
          old: String(round(to.balance - input.amount)),
          new: String(to.balance),
        },
      ],
    });
    const codes = await this.codesFor([from, to]);
    return {
      from: toFuelCardDto({ doc: from, vehicleCode: codes.get(String(from.vehicleId)) ?? null }),
      to: toFuelCardDto({ doc: to, vehicleCode: codes.get(String(to.vehicleId)) ?? null }),
      amount: input.amount,
    };
  }

  /**
   * Several transfers in one press — each ONE card giving to one card or more — written together
   * or not at all. Every step reads the balances the step before left, so a card that gives twice
   * is held to what it has left; each card's log gets its own line per move, and the audit one
   * entry per card, from what it held before the press to what it holds after.
   */
  async transferBatch(
    input: TransferFleetFuelBatch,
    by: string,
  ): Promise<FleetFuelTransferBatchResultDto> {
    let before = new Map<string, number>();
    let after = new Map<string, FleetFuelCardDoc>();
    let moves = 0;
    let total = 0;
    await unitOfWork(async (session) => {
      // A retried transaction starts over from nothing.
      before = new Map();
      after = new Map();
      moves = 0;
      total = 0;
      const now = new Date();
      for (const [t, transfer] of input.transfers.entries()) {
        for (const [g, target] of transfer.targets.entries()) {
          const at = `body.transfers.${t}.targets.${g}`;
          // One after the other, as in `transfer`: two reads sent together cannot both start the
          // transaction under the MongoDB driver 7.
          const from = await fleetFuelCardRepository.findLive(transfer.fromCardId, session);
          const to = await fleetFuelCardRepository.findLive(target.toCardId, session);
          if (from === null || to === null) throw new NotFoundError('card not found');
          if (from.company !== to.company) {
            throw new ValidationError([
              {
                field: `${at}.toCardId`,
                code: 'INVALID',
                message: 'a balance moves only between two cards of the same company',
              },
            ]);
          }
          if (piastres(from.balance) < piastres(target.amount)) {
            throw new ValidationError([
              {
                field: `${at}.amount`,
                code: 'INVALID',
                message: `the card holds only ${from.balance} — it cannot give ${target.amount}`,
              },
            ]);
          }
          for (const card of [from, to]) {
            if (!before.has(String(card._id))) before.set(String(card._id), card.balance);
          }
          const fromAfter = (piastres(from.balance) - piastres(target.amount)) / 100;
          const toAfter = (piastres(to.balance) + piastres(target.amount)) / 100;
          const fromUpdated = await fleetFuelCardRepository.updateById(
            String(from._id),
            { balance: fromAfter },
            { by, version: from.__v, session },
          );
          const toUpdated = await fleetFuelCardRepository.updateById(
            String(to._id),
            { balance: toAfter },
            { by, version: to.__v, session },
          );
          await this.movement(
            from,
            'transferOut',
            -target.amount,
            fromAfter,
            to._id,
            null,
            now,
            by,
            session,
          );
          await this.movement(
            to,
            'transferIn',
            target.amount,
            toAfter,
            from._id,
            null,
            now,
            by,
            session,
          );
          after.set(String(fromUpdated._id), fromUpdated);
          after.set(String(toUpdated._id), toUpdated);
          moves += 1;
          total = (piastres(total) + piastres(target.amount)) / 100;
        }
      }
    });
    for (const [id, card] of after) {
      await auditService.record({
        entityRef: entityRef(id),
        action: 'transfer',
        changes: [
          {
            field: 'balance',
            old: String(before.get(id) ?? card.balance),
            new: String(card.balance),
          },
        ],
      });
    }
    const cards = [...after.values()];
    const codes = await this.codesFor(cards);
    return {
      cards: cards.map((doc) =>
        toFuelCardDto({ doc, vehicleCode: codes.get(String(doc.vehicleId)) ?? null }),
      ),
      moves,
      total,
    };
  }

  /**
   * Take a fuel receipt's amount off the card — the receipts screen's door. Inside the caller's
   * transaction, so the receipt and the balance are one write. Refuses more than the card holds.
   */
  async debit(
    cardId: string,
    amount: number,
    receiptId: Types.ObjectId,
    at: Date,
    by: string,
    session: ClientSession,
  ): Promise<FleetFuelCardDoc> {
    const card = await fleetFuelCardRepository.findLive(cardId, session);
    if (card === null) throw new NotFoundError('card not found');
    if (piastres(card.balance) < piastres(amount)) {
      throw new ValidationError([
        {
          field: 'body.amount',
          code: 'INVALID',
          message: `the card holds only ${card.balance} — the receipt cannot take ${amount}`,
        },
      ]);
    }
    const after = (piastres(card.balance) - piastres(amount)) / 100;
    const updated = await fleetFuelCardRepository.updateById(
      cardId,
      { balance: after },
      { by, version: card.__v, session },
    );
    await this.movement(card, 'receipt', -amount, after, null, receiptId, at, by, session);
    return updated;
  }

  /** Give a receipt's amount back — when the receipt is deleted or re-pointed. */
  async credit(
    cardId: string,
    amount: number,
    receiptId: Types.ObjectId,
    at: Date,
    by: string,
    session: ClientSession,
  ): Promise<void> {
    const card = await fleetFuelCardRepository.findLive(cardId, session);
    if (card === null) return;
    const after = (piastres(card.balance) + piastres(amount)) / 100;
    await fleetFuelCardRepository.updateById(
      cardId,
      { balance: after },
      { by, version: card.__v, session },
    );
    await this.movement(card, 'receipt', amount, after, null, receiptId, at, by, session);
  }

  /**
   * The cards a fuel line touches, for the branch rule (A1): its own and, for a transfer, the other
   * half's. 404 for a missing or removed line.
   */
  async movementCardsOf(id: string): Promise<string[]> {
    const line = await FleetFuelCardMovementModel.findOne({
      _id: new Types.ObjectId(id),
      isDeleted: false,
    })
      .select({ cardId: 1, counterpartCardId: 1 })
      .lean<Pick<FleetFuelCardMovementDoc, 'cardId' | 'counterpartCardId'>>()
      .exec();
    if (line === null) throw new NotFoundError();
    return [
      String(line.cardId),
      ...(line.counterpartCardId == null ? [] : [String(line.counterpartCardId)]),
    ];
  }

  /**
   * «لو اديت ل كارت او اخدت من كارت او زود كارت ك رصيد اقدر اعدل او امسح»: a charge or a transfer
   * on a card's log takes a new amount (`newAmount`), or is removed (`null`). Everything moves in
   * ONE transaction — the card's balance, the line, the balance printed after every later line,
   * and for a transfer the other card and its half of the transfer too. A removed line is kept on
   * file, out of every list. A receipt line is the receipts screen's, never changed here; and no
   * change may leave a card below zero.
   */
  async changeMovement(
    ctx: AuthContext,
    id: string,
    newAmount: number | null,
  ): Promise<FleetFuelCardMovementDoc | null> {
    const by = ctx.userId;
    const result = await unitOfWork(async (session) => {
      const line = await FleetFuelCardMovementModel.findOne({
        _id: new Types.ObjectId(id),
        isDeleted: false,
      })
        .session(session)
        .lean<FleetFuelCardMovementDoc>()
        .exec();
      if (line === null) throw new NotFoundError();
      // A company sheet's ✓ / ✗ / link is the record of what was decided against that sheet — it
      // is never changed or removed (and must not fall into the transfer grant below).
      if (line.kind === 'sheetAdjust' || line.kind === 'sheetReject' || line.kind === 'sheetLink') {
        throw new ValidationError([
          { field: 'params.id', code: 'INVALID', message: 'a sheet line is not changed here' },
        ]);
      }
      // «تصحيح أرقام الكروت»: the record of a data repair (and, on the repair pair, of the opening's
      // difference) — never changed or removed, like the sheet's lines.
      if (line.kind === 'dataFix') {
        throw new ValidationError([
          {
            field: 'params.id',
            code: 'INVALID',
            message: 'a data-repair line is not changed here',
          },
        ]);
      }
      // «أُلغي بشيت الشركة»: the sheet already took this charge's money back — changing it here
      // would take it a second time.
      if (line.cancelledBySheet != null) {
        throw new ValidationError([
          {
            field: 'params.id',
            code: 'INVALID',
            message: 'a charge cancelled by a company sheet is not changed here',
          },
        ]);
      }
      if (line.kind === 'receipt') {
        throw new ValidationError([
          {
            field: 'params.id',
            code: 'INVALID',
            message: 'a receipt line is changed from the receipts screen',
          },
        ]);
      }
      // The grant that made the line is the grant that changes it.
      const grant = line.kind === 'charge' ? 'fleetFuelCharge.approve' : 'fleetFuelCharge.transfer';
      if (!hasPermission(ctx, grant)) throw new ForbiddenError();

      // A transfer is two lines written at the same instant — this card's and the other's.
      const pair =
        line.kind === 'charge' || line.counterpartCardId == null
          ? null
          : await FleetFuelCardMovementModel.findOne({
              cardId: line.counterpartCardId,
              counterpartCardId: line.cardId,
              kind: line.kind === 'transferOut' ? 'transferIn' : 'transferOut',
              at: line.at,
              amount: -line.amount,
              isDeleted: false,
            })
              .session(session)
              .lean<FleetFuelCardMovementDoc>()
              .exec();

      const nextSigned = newAmount === null ? 0 : Math.sign(line.amount) * newAmount;
      const delta = piastres(nextSigned) - piastres(line.amount);
      if (newAmount !== null && delta === 0) return { line, changes: [] };

      const halves: { doc: FleetFuelCardMovementDoc; delta: number }[] = [{ doc: line, delta }];
      if (pair !== null) halves.push({ doc: pair, delta: -delta });

      const changes: { cardId: string; old: number; new: number }[] = [];
      let changed: FleetFuelCardMovementDoc | null = null;
      for (const half of halves) {
        const card = await fleetFuelCardRepository.findLive(half.doc.cardId, session);
        if (card === null) throw new NotFoundError('card not found');
        const after = piastres(card.balance) + half.delta;
        if (after < 0) {
          throw new ValidationError([
            {
              field: 'body.amount',
              code: 'INVALID',
              message: `card ${card.number} holds only ${card.balance} — this change would leave it below zero`,
            },
          ]);
        }
        const set: Partial<FleetFuelCardDoc> = { balance: after / 100 };
        if (half.doc.kind === 'charge' && newAmount === null) {
          // The green «charged today» follows the charges that are left — a charge a sheet
          // cancelled is not one of them.
          const latest = await FleetFuelCardMovementModel.findOne({
            cardId: card._id,
            kind: 'charge',
            isDeleted: false,
            cancelledBySheet: null,
            _id: { $ne: half.doc._id },
          })
            .sort({ at: -1 })
            .session(session)
            .lean<FleetFuelCardMovementDoc>()
            .exec();
          set.lastChargedAt = latest?.at ?? null;
        }
        await fleetFuelCardRepository.updateById(String(card._id), set, {
          by,
          version: card.__v,
          session,
        });
        changes.push({ cardId: String(card._id), old: card.balance, new: after / 100 });

        if (newAmount === null) {
          await fleetFuelCardMovementRepository.softDeleteById(String(half.doc._id), {
            by,
            session,
          });
        } else {
          const updated = await fleetFuelCardMovementRepository.updateById(
            String(half.doc._id),
            {
              amount: (piastres(half.doc.amount) + half.delta) / 100,
              balanceAfter: (piastres(half.doc.balanceAfter) + half.delta) / 100,
            },
            { by, version: half.doc.__v, session },
          );
          if (half.doc === line) changed = updated;
        }
        // Every later line of the card printed a balance that included the old amount.
        await FleetFuelCardMovementModel.updateMany(
          { cardId: card._id, isDeleted: false, at: { $gt: half.doc.at } },
          [
            {
              $set: {
                balanceAfter: { $round: [{ $add: ['$balanceAfter', half.delta / 100] }, 2] },
              },
            },
          ],
          // An update pipeline; mongoose 9 refuses one unless asked for it by name.
          { session, updatePipeline: true },
        ).exec();
      }
      return { line: changed, changes };
    });
    for (const change of result.changes) {
      await auditService.record({
        entityRef: entityRef(change.cardId),
        action: 'update',
        changes: [
          { field: 'balance', old: String(change.old), new: String(change.new) },
          { field: 'movement', old: id, new: newAmount === null ? 'removed' : String(newAmount) },
        ],
      });
    }
    return result.line;
  }

  /**
   * One card's log, with the other card of every transfer and the car of every receipt line —
   * «كارت اخر»: a card may pay for another car's fuel, and its log names that car. A receipt
   * deleted since still names its car: its two lines stay on the log. «بواسطة»: who made each
   * line, by name as the account reads today (resolved here; no line is changed).
   */
  async movements(query: ListFleetFuelCardMovementsQuery): Promise<
    Paginated<FleetFuelCardMovementDoc> & {
      numbers: Map<string, string>;
      receiptCars: Map<string, ReceiptCar>;
      names: Map<string, string>;
    }
  > {
    const page = await fleetFuelCardMovementRepository.list({
      filter: { cardId: new Types.ObjectId(query.cardId) },
      page: query.page,
      pageSize: query.pageSize,
      sortBy: 'at',
      sortDir: 'desc',
      sortableFields: ['at', 'createdAt'],
    });
    const counterparts = [
      ...new Set(
        page.items.flatMap((doc) =>
          doc.counterpartCardId == null ? [] : [String(doc.counterpartCardId)],
        ),
      ),
    ];
    const receiptIds = [
      ...new Set(
        page.items.flatMap((doc) =>
          doc.kind === 'receipt' && doc.receiptId != null ? [String(doc.receiptId)] : [],
        ),
      ),
    ];
    const [cards, receipts, names] = await Promise.all([
      fleetFuelCardRepository.findByIdsSystem(counterparts),
      fleetReceiptRepository.findByIdsSystem(receiptIds),
      actorNamesOf([
        ...page.items.map((doc) => (doc.createdBy == null ? null : String(doc.createdBy))),
        // Who decided the sheet that cancelled a charge — «أُلغي بشيت الشركة · … · by».
        ...page.items.map((doc) =>
          doc.cancelledBySheet?.by == null ? null : String(doc.cancelledBySheet.by),
        ),
      ]),
    ]);
    const codes = await fleetVehicleRepository.codesByIds([
      ...new Set(receipts.map((receipt) => String(receipt.vehicleId))),
    ]);
    return {
      ...page,
      names,
      numbers: new Map(cards.map((card) => [String(card._id), card.number])),
      receiptCars: new Map(
        receipts.map((receipt) => [
          String(receipt._id),
          {
            vehicleId: String(receipt.vehicleId),
            vehicleCode: codes.get(String(receipt.vehicleId)) ?? null,
          },
        ]),
      ),
    };
  }

  // ── The photo (Files owns the bytes, the card owns the link) ──────────────
  //
  // 6d: the photo shows the PIN on its sticker. The full photo is read under `fleetFuelCard.reveal`
  // (the route, and the Files authorizer of `fuelCard` for the platform's own endpoints); every
  // other reader of the cards gets the thumbnail — the one the browser sent beside the photo
  // (`fuelCardThumb`, its own Files entity; the go-live photos' were moved into Files once).

  /** A thumbnail the browser sent, checked from its header and stored as its own file. */
  private async uploadThumb(
    ctx: AuthContext,
    id: string,
    thumb: UploadedBinary,
  ): Promise<{ file: FileDoc; mime: string }> {
    const { mime } = validateThumb(thumb.buffer);
    const file = await fileService.upload(
      ctx,
      {
        moduleId: 'fleet',
        entityType: 'fuelCardThumb',
        entityId: id,
        categoryId: await resolveFuelCardDocsCategoryId(),
        displayName: `fuel card thumbnail ${id}`,
        visibility: 'private',
        tags: [],
      },
      {
        originalName: `thumb.${mime.slice('image/'.length)}`,
        mime,
        size: thumb.buffer.byteLength,
        buffer: thumb.buffer,
      },
    );
    return { file, mime };
  }

  /**
   * «صوره كل فيزا» — the first upload creates the file, a later one adds a version of it. With its
   * thumbnail when the browser made one (checked FIRST: a bad one writes nothing); a photo sent
   * without one has none until an editor who may see it opens it.
   */
  async setImage(
    ctx: AuthContext,
    id: string,
    binary: UploadedBinary,
    thumb: UploadedBinary | null = null,
  ): Promise<FuelCardWithCode> {
    if (thumb !== null) validateThumb(thumb.buffer);
    const before = await fleetFuelCardRepository.getById(id);
    const current = before.image ?? null;
    const isFirst = current === null;
    let file: FileDoc;
    if (current === null) {
      file = await fileService.upload(
        ctx,
        {
          moduleId: 'fleet',
          entityType: 'fuelCard',
          entityId: id,
          categoryId: await resolveFuelCardDocsCategoryId(),
          displayName: `fuel card ${before.number}`,
          visibility: 'private',
          tags: [],
        },
        binary,
      );
    } else {
      file = await fileService.replace(ctx, String(current.fileId), binary);
    }
    let thumbFile: FileDoc | null = null;
    let updated: FleetFuelCardDoc;
    try {
      if (thumb !== null) thumbFile = (await this.uploadThumb(ctx, id, thumb)).file;
      updated = await fleetFuelCardRepository.updateById(
        id,
        {
          image: {
            fileId: file._id,
            fileName: file.originalName,
            mime: file.mime,
            size: file.size,
            uploadedAt: new Date(),
            // A new photo never keeps the old photo's thumbnail.
            ...(thumbFile === null
              ? {}
              : { thumb: { fileId: thumbFile._id, mime: thumbFile.mime, size: thumbFile.size } }),
          },
        },
        { by: ctx.userId, version: before.__v },
      );
    } catch (error) {
      // A first upload the card never came to point at is an orphan — withdrawn. A replace added
      // a version to the group the card already points at, which is history, not an orphan. A
      // thumbnail the card never came to point at is an orphan too.
      if (isFirst) await fileService.softDelete(ctx, String(file._id)).catch(() => undefined);
      if (thumbFile !== null) {
        await fileService.softDelete(ctx, String(thumbFile._id)).catch(() => undefined);
      }
      throw error;
    }
    // After the card write: the old photo's thumbnail is no longer pointed at.
    const oldThumb = current?.thumb ?? null;
    if (oldThumb !== null) {
      await fileService.softDelete(ctx, String(oldThumb.fileId)).catch(() => undefined);
    }
    await auditService.record({
      entityRef: entityRef(id),
      action: 'update',
      changes: [
        {
          field: 'image',
          old: current === null ? null : String(current.fileId),
          new: String(file._id),
        },
        ...(oldThumb === null && thumbFile === null
          ? []
          : [
              {
                field: 'imageThumb',
                old: oldThumb === null ? null : String(oldThumb.fileId),
                new: thumbFile === null ? null : String(thumbFile._id),
              },
            ]),
      ],
    });
    return this.withCode(updated);
  }

  /**
   * A thumbnail for the photo the card already has — the back-fill of a photo uploaded before 6d,
   * sent by the screen of an editor who may see the full photo. Replaces any thumbnail it had; a
   * write landing between this read and the card's update is caught by the card's version.
   */
  async setThumb(ctx: AuthContext, id: string, thumb: UploadedBinary): Promise<FuelCardWithCode> {
    validateThumb(thumb.buffer);
    const before = await fleetFuelCardRepository.getById(id);
    const image = before.image ?? null;
    if (image === null) throw new ConflictError('this card has no photo to make a thumbnail of');
    const { file } = await this.uploadThumb(ctx, id, thumb);
    let updated: FleetFuelCardDoc;
    try {
      updated = await fleetFuelCardRepository.updateById(
        id,
        { 'image.thumb': { fileId: file._id, mime: file.mime, size: file.size } },
        { by: ctx.userId, version: before.__v },
      );
    } catch (error) {
      await fileService.softDelete(ctx, String(file._id)).catch(() => undefined);
      throw error;
    }
    const oldThumb = image.thumb ?? null;
    if (oldThumb !== null) {
      await fileService.softDelete(ctx, String(oldThumb.fileId)).catch(() => undefined);
    }
    await auditService.record({
      entityRef: entityRef(id),
      action: 'update',
      changes: [
        {
          field: 'imageThumb',
          old: oldThumb === null ? null : String(oldThumb.fileId),
          new: String(file._id),
        },
      ],
    });
    return this.withCode(updated);
  }

  /** The FULL photo — the route asks `fleetFuelCard.reveal`, and so does the Files authorizer. */
  async readImage(
    ctx: AuthContext,
    id: string,
  ): Promise<{ buffer: Buffer; mime: string; fileName: string }> {
    const card = await fleetFuelCardRepository.getById(id);
    if (card.image == null) throw new NotFoundError('this card has no photo');
    const { doc, buffer } = await fileService.readEntityOwnedBuffer(ctx, String(card.image.fileId));
    return { buffer, mime: doc.mime, fileName: doc.originalName };
  }

  /**
   * The photo's thumbnail — under the cards' view grant: its own Files entity (`fuelCardThumb`),
   * the only place a thumbnail is ever read from; none yet → 404.
   */
  async readThumb(ctx: AuthContext, id: string): Promise<{ buffer: Buffer; mime: string }> {
    const card = await fleetFuelCardRepository.getById(id);
    const image = card.image ?? null;
    if (image === null) throw new NotFoundError('this card has no photo');
    if (image.thumb == null) throw new NotFoundError('this card has no thumbnail');
    const { doc, buffer } = await fileService.readEntityOwnedBuffer(
      ctx,
      String(image.thumb.fileId),
    );
    return { buffer, mime: doc.mime };
  }

  async deleteImage(ctx: AuthContext, id: string): Promise<FuelCardWithCode> {
    const before = await fleetFuelCardRepository.getById(id);
    if (before.image == null) throw new ConflictError('this card has no photo to delete');
    const fileId = String(before.image.fileId);
    const thumbId = before.image.thumb == null ? null : String(before.image.thumb.fileId);
    const updated = await fleetFuelCardRepository.updateById(
      id,
      { image: null },
      { by: ctx.userId, version: before.__v },
    );
    // After the card write, so a failed detach never leaves the card pointing at a deleted file.
    await fileService.softDelete(ctx, fileId).catch(() => undefined);
    if (thumbId !== null) await fileService.softDelete(ctx, thumbId).catch(() => undefined);
    await auditService.record({
      entityRef: entityRef(id),
      action: 'update',
      changes: [
        { field: 'image', old: fileId, new: null },
        ...(thumbId === null ? [] : [{ field: 'imageThumb', old: thumbId, new: null }]),
      ],
    });
    return this.withCode(updated);
  }
}

export const fleetFuelCardService = new FleetFuelCardService();
