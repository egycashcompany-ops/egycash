// The secured (محصنة) workflow — the four legacy screens, ported.
//
//   /mohsana            → backlog()          the open secured backlog, NO date filter (:657)
//                         board()            …the same set as BOARD ROWS — the secured screen (Round 8)
//   the pickup ✓        → confirmPickup()    the desk's «تم الاستلام من العمليات» on a draft (Round 10);
//                                            the captain's own ✓ is written by execution.service
//                         undoPickup()       …taken back — the captain's or the desk's — until the
//                                            vault receives (Round 10)
//   «استلام الخزينة»     → vaultQueue()       what the vault receives: every draft collected by today,
//                                            the yellow, and today's green (Rounds 8, 13)
//   /receive_mohsana    → receiveIntoVault() draft → inVault, custody taken (:1220) — whether or not
//                                            somebody recorded the pickup (Round 13 lifted Round 10's rule)
//                         checkSeals()       …which of its seals the vault still holds (Round 21b)
//   cancel the receipt  → cancelReceipt()    inVault → draft, custody voided — the special grant (Round 10)
//   «صرف الخزينة»        → dispatchBoard()    every shipment in the vault, optional delivery day (Round 10)
//   /tash4ela_mohasana  → assignDeliveryLeg() writes leader2 + car_num2 ONLY, no status change (:4491)
//   /deliver_mohsana    → dispatch()         inVault → dispatched, custody released (:1737) — on a
//                                            van of TODAY only (Round 17)
//   /main_ops receive   → completion lives on the shipment service (:564), unchanged by this slice
//
// Round 10's lock («الشاشه بتاعت استلام الخزينة لما تعمل صح ميقدر حد … يعدل عليها») is enforced where
// each write lives (secured-lock.ts): the shipment service's edit, delete and receipt photo, the
// pickup crew, and the pickup ✓ and its undo here. The flow acts in this file — assign the delivery
// leg, dispatch — move a received shipment along and stay open.
//
// The status ladder's MEANING is preserved exactly (legacy 0→2→3→1, non-ordinal, 1 terminal); only
// the encoding is normalized, and the legacy codes stay pinned in the contracts mapping.
//
// Custody never happens here: this service drives the Treasury PORT (../treasury-boundary.ts).
// Operations decides WHEN a shipment may move; the treasury decides what custody means.
import {
  ErrorCodes,
  OPERATIONS_SHIPMENT_HISTORY_MAX_ROWS,
  OperationsEvents,
  addDaysYmd,
  cairoCalendarDate,
  cairoDayStart,
  cairoYmd,
  ymdOf,
  type AssignSecuredDeliveryLeg,
  type CancelVaultReceipt,
  type CheckVaultSeals,
  type DispatchSecuredShipments,
  type ListSecuredBacklogQuery,
  type Paginated,
  type ReceiveIntoVault,
  vaultSealKey,
} from '@ecms/contracts';
import { Types } from 'mongoose';
import {
  AppError,
  BusinessRuleError,
  ConflictError,
  NotFoundError,
  StaleDocumentError,
} from '../../../shared/errors';
import { auditService } from '../../../platform/audit';
import { emit } from '../../../platform/kernel/event-bus';
import { unitOfWork } from '../../../platform/kernel/unit-of-work';
import { diffChanges } from '../../../shared/utils/diff';
import { vaultCustody, type VaultCustodyView, type VaultHeldSeal } from '../treasury-boundary';
import { userDisplayNames } from '../user-names';
import { operationsVaultCustodyService } from '../vault/vault-custody.service';
import { nextSequence } from '../assignments/leg-sequence';
import { operationsBankRepository } from '../banks/bank.repository';
import { operationsBankBranchRepository } from '../bank-branches/bank-branch.repository';
import { operationsCrewAssignmentRepository } from '../crew/crew-assignment.repository';
import { vehicleIdOf, type OperationsCrewAssignmentDoc } from '../crew/crew-assignment.model';
import { isCaptainOf } from '../crew/crew-slots';
import { assertLegCrewInReach, type CrewPickReach } from '../assignments/crew-pick-reach';
import { operationsDayRepository } from '../days/day.repository';
import { operationsDayService, utcDay } from '../days/day.service';
import { canTransitionShipment } from '../shipments/shipment-status';
import { operationsShipmentRepository } from '../shipments/shipment.repository';
import { operationsShipmentAssignmentRepository } from '../shipments/shipment-assignment.repository';
import { operationsShiftTypeRepository } from '../shift-types/shift-type.repository';
import { type OperationsShipmentAssignmentDoc } from '../shipments/shipment-assignment.model';
import { type OperationsShipmentDoc } from '../shipments/shipment.model';
import { securedPickupOf, type SecuredPickup } from '../shipments/secured-stage';
import { assertSecuredUnlocked } from '../shipments/secured-lock';
import {
  historyTooLarge,
  operationsShipmentService,
  type DayBoardView,
} from '../shipments/shipment.service';
import { dayInPast, isSecuredRow, rowNotSecured } from './distribution.service';

const shipmentRef = (id: string) => ({
  moduleId: 'operations',
  entityType: 'shipment',
  entityId: id,
});

const assignmentRef = (id: string) => ({
  moduleId: 'operations',
  entityType: 'shipmentAssignment',
  entityId: id,
});

const assignmentSnapshot = (doc: OperationsShipmentAssignmentDoc) => ({
  leg: doc.leg,
  captainEmployeeId: String(doc.captainEmployeeId),
  // Null on a row without a van (Round 24) — never the string "null" in «السجل».
  vehicleId: vehicleIdOf(doc),
  crewAssignmentId: String(doc.crewAssignmentId),
});

/**
 * The vault's receive queue before mapping: board rows, and — for the ones the vault already took
 * in today — when it did. `day` is the Cairo day "today" was read for (UTC midnight): what
 * "received today" and "collected by today" were both judged by.
 */
export interface VaultQueueView extends DayBoardView {
  day: Date;
  receivedAt: Map<string, Date>;
}

/**
 * «صرف الخزينة» before mapping: board rows ordered by delivery date, when the vault took each one in,
 * the version of each one's delivery leg, and the Cairo day "overdue" was judged by (UTC midnight).
 */
export interface DispatchBoardView extends DayBoardView {
  today: Date;
  receivedAt: Map<string, Date>;
  deliveryLegVersion: Map<string, number>;
}

const shipmentEventPayload = (doc: OperationsShipmentDoc) => ({
  shipmentId: String(doc._id),
  shipmentType: doc.shipmentType,
  status: doc.status,
});

const assertSecured = (shipment: OperationsShipmentDoc): void => {
  if (shipment.shipmentType !== 'secured') {
    throw new BusinessRuleError(
      'this workflow applies to secured shipments only',
      'OPERATIONS_NOT_A_SECURED_SHIPMENT',
    );
  }
};

/**
 * 422 `OPERATIONS_DISPATCH_NOT_TODAY` unless the van — the crew row — is on TODAY's operating day,
 * Cairo calendar. «تسليم» hands a van over on its own day: «تسليم المحصنات» offers it on today's vans
 * only, and this is the same rule where the release is written, because a screen cannot hold it
 * alone — a page left open from yesterday, or a call made by hand, would otherwise send tomorrow's
 * van out today, or reopen a past day's van that has already left. A crew row whose day cannot be
 * found is refused the same way: nobody can say it is today's. A crew row WITHOUT A VAN (Round 24)
 * is handed over by the same rule.
 */
const assertTodaysVan = async (crew: OperationsCrewAssignmentDoc, now: Date): Promise<void> => {
  const today = cairoYmd(now);
  const day = await operationsDayRepository.findById(String(crew.operationsDayId));
  const vanDay = day === null ? null : ymdOf(day.date);
  if (vanDay === today) return;
  throw new AppError(
    ErrorCodes.OPERATIONS_DISPATCH_NOT_TODAY,
    422,
    `the van's day (${vanDay ?? 'unknown'}) is not today (${today}) — a van is handed over on its own day`,
    { details: [{ field: 'crewAssignmentId', code: 'TODAY_ONLY', message: today }] },
  );
};

/**
 * The pickup this secured shipment has — its record (secured-stage.ts `securedPickupOf`). The
 * pickup LEG is read only for a row whose record was never written (a pre-Round-10 row), so the
 * usual answer costs no second read.
 */
const securedPickup = async (shipment: OperationsShipmentDoc): Promise<SecuredPickup | null> =>
  securedPickupOf(
    shipment.pickup,
    shipment.pickup === undefined
      ? await operationsShipmentAssignmentRepository.findByShipmentAndLeg(
          String(shipment._id),
          'pickup',
        )
      : null,
  );

/** The audit's two changes for a pickup record moving from `from` to `to` — WHO and WHEN. */
const pickupChanges = (from: SecuredPickup | null, to: SecuredPickup | null) => [
  { field: 'pickedUpBy', old: from?.by ?? null, new: to?.by ?? null },
  { field: 'pickedUpAt', old: from?.at?.toISOString() ?? null, new: to?.at?.toISOString() ?? null },
];

/**
 * Round 21b — the held محصنة a seal is on, as a treasurer tells it apart: the vault's receipt number
 * and when it was taken in, the main bank and the two branches. What `POST /seal-check` answers and
 * what the 409 of a receipt names.
 */
export interface VaultSealHolderView {
  shipmentId: string;
  receiptNumber: string | null;
  mainBankName: string;
  originBranchName: string;
  destinationBranchName: string;
  receivedAt: Date;
}

/**
 * The holders of a set of held shipments, in four reads whatever their number: the custody (the
 * receipt number and day, through the port), the shipments, their banks, their branches. Every id
 * asked for is answered — a name that cannot be found reads '' rather than dropping the holder, so a
 * held seal is never left unsaid because its محصنة's bank was renamed or archived.
 */
const sealHolders = async (
  shipmentIds: readonly string[],
): Promise<Map<string, VaultSealHolderView>> => {
  const ids = [...new Set(shipmentIds)];
  if (ids.length === 0) return new Map();
  const [custody, shipments] = await Promise.all([
    vaultCustody().findMany(ids),
    operationsShipmentRepository.findByIdsSystem(ids),
  ]);
  const [banks, branches] = await Promise.all([
    operationsBankRepository.findByIdsSystem(shipments.map((doc) => String(doc.mainBankId))),
    operationsBankBranchRepository.findByIdsSystem(
      shipments.flatMap((doc) => [String(doc.originBranchId), String(doc.destinationBranchId)]),
    ),
  ]);
  const bankName = new Map(banks.map((bank) => [String(bank._id), bank.opsName] as const));
  const branchName = new Map(branches.map((branch) => [String(branch._id), branch.name] as const));
  const shipmentOf = new Map(shipments.map((doc) => [String(doc._id), doc] as const));
  return new Map(
    ids.map((id) => {
      const doc = shipmentOf.get(id);
      const held = custody.get(id);
      return [
        id,
        {
          shipmentId: id,
          receiptNumber: held?.receiptNumber ?? doc?.receiptNumber ?? null,
          mainBankName: doc === undefined ? '' : (bankName.get(String(doc.mainBankId)) ?? ''),
          originBranchName:
            doc === undefined ? '' : (branchName.get(String(doc.originBranchId)) ?? ''),
          destinationBranchName:
            doc === undefined ? '' : (branchName.get(String(doc.destinationBranchId)) ?? ''),
          receivedAt: held?.receivedAt ?? new Date(0),
        },
      ] as const;
    }),
  );
};

/**
 * 409 `OPERATIONS_SEAL_HELD_IN_VAULT` for the receipt's seals the vault still holds on another
 * محصنة — one detail per seal (its place in THIS receipt as stored, and the held shipment's id), and
 * a message that names each محصنة the way the vault screens do, for whoever reads a log line.
 * `held` indexes the receipt's bags then its boxes, as one list (`bagCount` long for the bags).
 */
const sealsHeldError = async (
  held: readonly VaultHeldSeal[],
  bagCount: number,
): Promise<AppError> => {
  const holders = await sealHolders(held.map((h) => h.shipmentId));
  const placeOf = (index: number): string =>
    index < bagCount ? `bagSeals.${String(index)}` : `boxSeals.${String(index - bagCount)}`;
  const said = held.map((h) => {
    const holder = holders.get(h.shipmentId);
    const named = [
      holder?.mainBankName,
      holder?.receiptNumber == null ? null : `receipt ${holder.receiptNumber}`,
    ]
      .filter((part) => part != null && part !== '')
      .join(', ');
    return `seal ${JSON.stringify(h.seal)} (${placeOf(h.index)}) is in the vault on shipment ${h.shipmentId}${named === '' ? '' : ` (${named})`}`;
  });
  return new AppError(
    ErrorCodes.OPERATIONS_SEAL_HELD_IN_VAULT,
    409,
    `${said.join('; ')} — a seal still held in the vault cannot be received on another shipment`,
    {
      details: held.map((h) => ({
        field: placeOf(h.index),
        code: 'HELD_IN_VAULT',
        message: h.shipmentId,
      })),
    },
  );
};

class OperationsSecuredService {
  /**
   * The `/mohsana` board: every secured shipment not yet completed, with NO date filter — legacy
   * `{type:"محصنة", status:{$ne:1}, deleted:0}` (contad_app.js:657). PRESERVED: the backlog is
   * "everything still open", which is why a shipment received weeks ago still shows here.
   */
  async backlog(query: ListSecuredBacklogQuery): Promise<Paginated<OperationsShipmentDoc>> {
    return operationsShipmentRepository.listShipments({
      filter: {
        shipmentType: 'secured',
        status: query.status === undefined ? { $ne: 'completed' } : { $in: query.status },
      },
      page: query.page,
      pageSize: query.pageSize,
      sortBy: query.sortBy,
      sortDir: query.sortDir,
    });
  }

  /**
   * THE SECURED SCREEN — «شاشة الشحنات المحصنة عاوز شكلها يكون زى شاشة اليوم التشغيلى»: the same
   * set as `backlog` (every secured shipment not completed, no date filter, newest first), as BOARD
   * ROWS — enriched exactly as the day board's (`boardView`), each carrying its `securedStage`.
   *
   * Whole, not paged, because the screen totals and filters it like the day board does; so it is
   * COUNTED BEFORE IT IS READ and refused past the history's cap, never cut short — the same
   * guard, code and details as the history.
   */
  async board(): Promise<DayBoardView> {
    const count = await operationsShipmentRepository.countOpenSecured();
    if (count > OPERATIONS_SHIPMENT_HISTORY_MAX_ROWS) {
      throw historyTooLarge(
        count,
        `${String(count)} secured shipments are open — at most ${String(OPERATIONS_SHIPMENT_HISTORY_MAX_ROWS)} can be shown`,
      );
    }
    return operationsShipmentService.boardView(await operationsShipmentRepository.openSecured());
  }

  /**
   * THE VAULT'S RECEIVE QUEUE — «هيظهر للخزنة فى شاشة استلام الخزينه نفس المحصنة … وهتكون باللون
   * الاصفر عشان تعرف ان المحصنة مع القائد ولما الخزنة تدوس صح ساعتها هتبقى اخضر عند الخزنة وعند العمليات».
   *
   * Round 13 — «واستلام الخزينه ممكن تستلم يكون القائد معلمش التسليم، او ان العمليات معملتش التسليم
   * والخزنه تستلم عادي»: the vault may receive a محصنة whether or not anybody recorded collecting it,
   * so by default the queue is what the vault can receive NOW:
   *
   *   · every secured `draft` whose COLLECTION day has come — today or earlier on the Cairo
   *     calendar — white (`awaitingPickup`: nobody recorded the pickup) or yellow;
   *   · every YELLOW `draft` whatever its collection day — the captain (`withCaptain`) or the desk
   *     (`withOperations`) says it is in hand, so it is on its way to the vault now. A ✓ pressed
   *     ahead of the booked day is rare, but hiding a shipment somebody holds behind «الكل» would
   *     undo Round 8's one promise — the yellow rows are the vault's work;
   *   · the ones the vault RECEIVED TODAY on the Cairo calendar (the custody's `receivedAt`; green),
   *     whatever has happened to them since — today's receipts stay on today's screen.
   *
   * With `all`, every other `draft` besides: the white ones booked for a LATER collection day.
   *
   * The day's cut is the database's (`securedDrafts(today)`), so a desk that books a month ahead
   * does not load that month to show today. Only a pre-Round-10 row (no pickup record at all) is
   * read whatever its day and decided here, by its pickup leg — the very rule its stage follows.
   *
   * Counted before the shipments are read — the drafts the read will load plus today's receipts —
   * against the history's cap. Newest created first.
   */
  async vaultQueue(all: boolean, now: Date = new Date()): Promise<VaultQueueView> {
    const today = cairoYmd(now);
    const day = cairoCalendarDate(now);
    const collectedBy = all ? undefined : day;
    const received = await vaultCustody().receivedBetween(
      cairoDayStart(today),
      cairoDayStart(addDaysYmd(today, 1)),
    );
    const count =
      (await operationsShipmentRepository.countSecuredDrafts(collectedBy)) + received.length;
    if (count > OPERATIONS_SHIPMENT_HISTORY_MAX_ROWS) {
      throw historyTooLarge(
        count,
        `${String(count)} secured shipments wait for the vault or were received today — at most ${String(OPERATIONS_SHIPMENT_HISTORY_MAX_ROWS)} can be shown`,
      );
    }

    const drafts = await operationsShipmentRepository.securedDrafts(collectedBy);
    let waiting = drafts;
    if (collectedBy !== undefined) {
      // The database kept every draft collected by today, every one with a pickup recorded, and —
      // whatever its day — every row with NO record at all (pre-Round-10). Of those last, a row
      // booked for a later day stays only when its pickup leg says the captain has it (yellow).
      const ahead = (d: OperationsShipmentDoc): boolean =>
        d.pickup === undefined && d.collectionDate.getTime() > collectedBy.getTime();
      const unrecorded = drafts.filter(ahead).map((d) => String(d._id));
      const pickupLegs = new Map(
        (await operationsShipmentAssignmentRepository.findByShipments(unrecorded))
          .filter((leg) => leg.leg === 'pickup')
          .map((leg) => [String(leg.shipmentId), leg] as const),
      );
      waiting = drafts.filter(
        (d) => !ahead(d) || securedPickupOf(d.pickup, pickupLegs.get(String(d._id))) !== null,
      );
    }
    // A receipt's shipment that was deleted since is not offered: `findByIds` reads live rows only.
    const receivedDocs = await operationsShipmentRepository.findByIds(
      received.map((r) => r.shipmentId),
    );
    const byId = new Map(
      [...waiting, ...receivedDocs].map((doc) => [String(doc._id), doc] as const),
    );
    const docs = [...byId.values()].sort(
      (a, b) =>
        b.createdAt.getTime() - a.createdAt.getTime() || String(b._id).localeCompare(String(a._id)),
    );
    return {
      ...(await operationsShipmentService.boardView(docs)),
      day,
      receivedAt: new Map(received.map((r) => [r.shipmentId, r.receivedAt])),
    };
  }

  /**
   * The `/tash4ela_mohasana` + `/deliver_mohsana` list: held shipments whose delivery date is the
   * given day — legacy `{type:"محصنة", status:{$nin:[0,1,3]}, deleted:0, del_date ∈ [day, day+1)}`
   * (contad_app.js:4447/1687). The `$nin` form is NORMALIZED to an explicit `status: 'inVault'`
   * (Q9): `$nin` also matched documents MISSING the field, which was never the intent.
   */
  async dueForDelivery(date: Date): Promise<OperationsShipmentDoc[]> {
    const day = utcDay(date);
    const found = await operationsShipmentRepository.listShipments({
      filter: { shipmentType: 'secured', status: 'inVault', deliveryDate: day },
      page: 1,
      pageSize: 500,
      sortBy: 'createdAt',
      sortDir: 'asc',
    });
    return found.items;
  }

  /**
   * «صرف الخزينة» — Round 10: «كله يبقى موجود فى تاريخ يتفلتر». EVERY secured shipment in the vault,
   * whatever its delivery date, as board rows (their crew is the DELIVERY leg's: `crewLegOf` reads
   * `inVault` that way), with ONE delivery day as an optional filter.
   *
   * Ordered by delivery date, OLDEST FIRST — a shipment that should have left already is the one the
   * vault must see first — then oldest created, and a shipment with no delivery date last (Mongo's
   * ascending sort would put it first, so the order is applied here, over a set the cap bounds).
   *
   * Counted before it is read, refused past the history's cap like the other boards. Each row also
   * carries when the vault took it in and the version of its delivery leg — the assign dialog
   * re-assigns with that version, and reads the crew board of the row's OWN delivery day, so a
   * shipment due on another day than the filter's is assigned exactly as one due on it.
   */
  async dispatchBoard(date?: Date, now: Date = new Date()): Promise<DispatchBoardView> {
    const day = date === undefined ? undefined : utcDay(date);
    const count = await operationsShipmentRepository.countSecuredInVault(day);
    if (count > OPERATIONS_SHIPMENT_HISTORY_MAX_ROWS) {
      throw historyTooLarge(
        count,
        `${String(count)} secured shipments are in the vault${day === undefined ? '' : ' for that day'} — at most ${String(OPERATIONS_SHIPMENT_HISTORY_MAX_ROWS)} can be shown; pick a delivery day`,
      );
    }
    const docs = (await operationsShipmentRepository.securedInVault(day)).sort((a, b) => {
      if (a.deliveryDate === null || b.deliveryDate === null) {
        if (a.deliveryDate !== b.deliveryDate) return a.deliveryDate === null ? 1 : -1;
      } else if (a.deliveryDate.getTime() !== b.deliveryDate.getTime()) {
        return a.deliveryDate.getTime() - b.deliveryDate.getTime();
      }
      return (
        a.createdAt.getTime() - b.createdAt.getTime() || String(a._id).localeCompare(String(b._id))
      );
    });
    const ids = docs.map((d) => String(d._id));
    const [custody, legs] = await Promise.all([
      vaultCustody().findMany(ids),
      operationsShipmentAssignmentRepository.findByShipments(ids),
    ]);
    return {
      ...(await operationsShipmentService.boardView(docs)),
      today: cairoCalendarDate(now),
      receivedAt: new Map([...custody].map(([id, view]) => [id, view.receivedAt] as const)),
      deliveryLegVersion: new Map(
        legs
          .filter((leg) => leg.leg === 'delivery')
          .map((leg) => [String(leg.shipmentId), leg.__v] as const),
      ),
    };
  }

  /**
   * THE DESK'S PICKUP ✓ — «لو العمليات تم الاستلام من العمليات» (Round 10). The Operations desk
   * confirms it has collected a secured shipment: the shipment's pickup record is written as the
   * desk's, the row turns yellow (`withOperations`) and the vault's screen says who brought it in
   * (since Round 13 the vault may receive a shipment without it). Never on a leg —
   * the captain's execution record is his own.
   *
   * Only while the vault has not received it (`assertSecuredUnlocked`), and only when no pickup is
   * recorded at all: the desk never stamps over the captain's ✓ (it may take it back first, then
   * confirm as Operations). The version guards both races — with the vault's ✓ and with the
   * captain's ✓ in the app, each of which moves the version.
   */
  async confirmPickup(
    shipmentId: string,
    version: number,
    by: string,
  ): Promise<OperationsShipmentDoc> {
    const before = await operationsShipmentRepository.getById(shipmentId);
    assertSecured(before);
    assertSecuredUnlocked(before, 'the pickup ✓');
    const current = await securedPickup(before);
    if (current !== null) {
      throw new ConflictError(
        current.by === 'captain'
          ? 'the captain already confirmed collecting this shipment in the app'
          : 'the Operations desk already confirmed collecting this shipment',
        ErrorCodes.OPERATIONS_SECURED_ALREADY_PICKED_UP,
      );
    }
    const record = { by: 'operations' as const, at: new Date(), userId: new Types.ObjectId(by) };
    const updated = await operationsShipmentRepository.updateById(
      shipmentId,
      { pickup: record },
      { by, version },
    );
    await auditService.record({
      entityRef: shipmentRef(shipmentId),
      action: 'update',
      changes: pickupChanges(null, record),
    });
    await emit(OperationsEvents.ShipmentPickupConfirmed, {
      ...shipmentEventPayload(updated),
      by: record.by,
    });
    return updated;
  }

  /**
   * The desk takes the pickup ✓ back — «الصح ممكن يتلغى لحد ما الخزنة تستلم» (the owner's answer 1),
   * WHOEVER pressed it: «لو القائد عمل صح ممكن العمليات تشيلها». Until the vault receives. The record
   * is cleared to an explicit null — never removed — so the row turns white even though the
   * captain's leg still says picked up (his leg is his execution record and is not rewritten), and
   * the desk may then ✓ it again as Operations.
   *
   * `OPERATIONS_SECURED_NOT_PICKED_UP` is this method's alone since Round 13 — an undo with nothing
   * to undo. The vault's ✓ no longer asks for a pickup.
   */
  async undoPickup(
    shipmentId: string,
    version: number,
    by: string,
  ): Promise<OperationsShipmentDoc> {
    const before = await operationsShipmentRepository.getById(shipmentId);
    assertSecured(before);
    assertSecuredUnlocked(before, 'taking the pickup ✓ back');
    const current = await securedPickup(before);
    if (current === null) {
      throw new ConflictError(
        'nobody has confirmed collecting this shipment — there is no pickup ✓ to take back',
        ErrorCodes.OPERATIONS_SECURED_NOT_PICKED_UP,
      );
    }
    const updated = await operationsShipmentRepository.updateById(
      shipmentId,
      { pickup: null },
      { by, version },
    );
    await auditService.record({
      entityRef: shipmentRef(shipmentId),
      action: 'update',
      changes: pickupChanges(current, null),
    });
    await emit(OperationsEvents.ShipmentPickupUndone, {
      ...shipmentEventPayload(updated),
      by: current.by,
    });
    return updated;
  }

  /**
   * The `/receive_mohsana` save: custody taken, shipment draft → inVault (legacy status 2).
   *
   * From ANY draft since Round 13 — «واستلام الخزينه ممكن تستلم يكون القائد معلمش التسليم، او ان
   * العمليات معملتش التسليم والخزنه تستلم عادي». Round 10 refused a shipment nobody had picked up
   * («مش هيقدر يعمل صح الا لما القائد او العمليات تبقى عامله صح»); the owner lifted that.
   *
   * The vault's ✓ does NOT write the pickup record. The vault's screen now tells two facts in two
   * columns — who collected it from the bank, and whether the vault has it — and a receipt nobody
   * handed over must keep saying «لم يتم الاستلام» in the first one for good. Stamping the vault as
   * the collector would make the two columns say one thing twice, and lose the only trace that the
   * captain and the desk never pressed ✓.
   *
   * ROUND 18 — the legacy «إستلام محصنة» form («عاوز اخلى الفورم دا لما اجى استلم محصنة»):
   *   · every field optional, NO NAMES («انا مش عاوز اى اسماء ومش عاوز اى خانة من الخانات دى اجبارى
   *     كله اختيارى») — the receiver is `by`, the signed-in user the route read from the token;
   *   · the vault may CORRECT THE SHIPMENT'S DATA in the same form («تعدّلها عادي»): `input.shipment`
   *     goes through the edit form's own rules (`operationsShipmentService.prepareEdit`) BEFORE the
   *     transaction, and is written INSIDE it, first, under the version the screen read — then the
   *     custody, then the move to `inVault` under the version the edit left. One transaction: an
   *     edit the rules refuse writes nothing at all, and a receive that fails after the edit takes
   *     the edit back with it — the vault never corrects a shipment it then did not receive.
   *     Audited as an EDIT (`edited` in «السجل», what the vault changed, old → new) before the
   *     receipt's own entry. The receive's grant (`operationsVault.receive`) covers it: the edits
   *     are part of the vault's act, made on a draft (the only state a receive starts from) that the
   *     very same act locks. `operationsShipment.edit` is not asked.
   *   · «سيريال» — «بتتعرف عند الاستلام اذا كان سيريال او لا»: `serialTracked` is the receipt's own
   *     field, written with the move to `inVault` and recorded on that row (so «السجل» shows it on
   *     the `vaultReceived` entry, for every reader), not as an edit.
   */
  async receiveIntoVault(
    shipmentId: string,
    input: ReceiveIntoVault,
    by: string,
  ): Promise<{
    shipment: OperationsShipmentDoc;
    receipt: VaultCustodyView;
    /** The receiver's name, for the «إيصال» print — `by`, named the way «السجل» names an actor. */
    receivedByName: string | null;
  }> {
    const before = await operationsShipmentRepository.getById(shipmentId);
    assertSecured(before);
    if (!canTransitionShipment(before.shipmentType, before.status, 'inVault')) {
      throw new BusinessRuleError(
        `a secured shipment cannot enter the vault from '${before.status}'`,
        'OPERATIONS_INVALID_SHIPMENT_TRANSITION',
      );
    }
    // A row from before Round 10 has no pickup record at all, and its stage reads its pickup LEG
    // (`securedPickupOf`). Received while nobody had collected it, its "nobody" is written down as
    // an explicit null in the same write — otherwise the captain finishing that leg later (still
    // his to finish) would turn a direct receipt into «تم الاستلام من القائد» after the fact. A row
    // whose leg already says he has it is left as it reads; every newer row already holds its record.
    const freezeNobody =
      before.pickup === undefined && (await securedPickup(before)) === null
        ? { pickup: null }
        : {};

    // The version is checked up front for the plain answer, and again by the shipment write.
    if (before.__v !== input.version) throw new StaleDocumentError();

    // Round 18 — the corrections, checked by EVERY rule of the edit form before anything is written.
    // An empty `shipment` corrects nothing, so it is no edit at all: «Send only what changed», and a
    // write of nothing would only move the version twice and re-check references the vault never
    // touched (a bank deactivated since booking would refuse a receipt that changed none of it).
    const edit =
      input.shipment === undefined || Object.keys(input.shipment).length === 0
        ? null
        : await operationsShipmentService.prepareEdit(before, input.shipment);

    // ONE transaction (Round 10). The treasury takes custody — if it refuses (already held), no
    // shipment status moves; its uniqueness index is the real double-receive guard — and the
    // shipment moves to `inVault` under the version the screen read. Before Round 10 the two writes
    // stood apart, so a receive refused at the second one (stale, because something changed the
    // shipment a moment earlier) left a HELD custody on a shipment still in draft — never
    // receivable again. The pickup ✓ and its undo made that moment likelier (each moves the
    // version), so the writes now commit or roll back together — since Round 18 with the vault's
    // corrections of the shipment first among them.
    const { custody, edited, updated } = await unitOfWork(async (session) => {
      // ROUND 21b — «لو موجوده عندنا لا ك محصنة يبقى مينفعش ولو دخلت وخرجت واتكرر يبقى عادى»: a seal
      // the vault STILL HOLDS on another محصنة refuses the receipt; one that came in and went out
      // again (released to its van) or whose receipt was cancelled may come again. Asked first, in
      // this transaction's snapshot, so a refusal writes nothing — not even the vault's corrections
      // of the shipment, which come next. One read of the held seals (the port's `heldSeals`).
      //
      // THE RACE, and why it is left open: two treasurers pressing «استلام» on two محصنات carrying
      // the same seal in the same instant each read the vault before the other commits, so both can
      // be taken. Closing it would mean a lock document every receipt writes (the fleet fund's
      // `lockFund`) — a new collection serialising every receipt for an event that needs two clerks
      // to type the same wrong number within one transaction of each other. A seal is a physical
      // object on one package: the clash this rule catches is a mistyped or misread number, which
      // the form flags while it is typed (`/seal-check`) as soon as the first receipt is in. And if
      // the instant does come, nothing is lost: both receipts are kept, and every later check and
      // receipt names the محصنة that took the seal first.
      const held = await vaultCustody().heldSeals([...input.bagSeals, ...input.boxSeals], {
        excludeShipmentId: shipmentId,
        session,
      });
      if (held.length > 0) throw await sealsHeldError(held, input.bagSeals.length);
      const corrected =
        edit === null
          ? null
          : await operationsShipmentService.applyEdit(edit, {
              by,
              version: input.version,
              session,
            });
      const taken = await vaultCustody().receive(
        {
          shipmentId,
          receiptNumber: input.receiptNumber,
          bagCount: input.bagCount,
          cartonCount: input.cartonCount,
          boxCount: input.boxCount,
          bagSealsPerBag: input.bagSealsPerBag,
          bagSeals: input.bagSeals,
          boxSeals: input.boxSeals,
          denominations: input.denominations,
        },
        by,
        session,
      );
      const moved = await operationsShipmentRepository.updateById(
        shipmentId,
        {
          status: 'inVault',
          receiptNumber: input.receiptNumber,
          ...freezeNobody,
          ...(input.serialTracked === undefined ? {} : { serialTracked: input.serialTracked }),
        },
        { by, version: corrected?.__v ?? input.version, session },
      );
      return { custody: taken, edited: corrected, updated: moved };
    });

    // Audit + events only after commit: the vault's corrections first (so «السجل» reads them before
    // the receipt), then the custody's, then the shipment's move — as before.
    if (edit !== null && edited !== null) await operationsShipmentService.announceEdit(edit, edited);
    const statusBefore = edited ?? before;
    await operationsVaultCustodyService.announceReceived(custody);
    await auditService.record({
      entityRef: shipmentRef(shipmentId),
      action: 'update',
      changes: diffChanges(
        { status: statusBefore.status, serialTracked: statusBefore.serialTracked },
        { status: updated.status, serialTracked: updated.serialTracked },
      ),
    });
    await emit(OperationsEvents.ShipmentUpdated, {
      shipmentId,
      shipmentType: updated.shipmentType,
      status: updated.status,
    });
    const names = await userDisplayNames([by]);
    return { shipment: updated, receipt: custody, receivedByName: names.get(by) ?? null };
  }

  /**
   * Round 21b — `POST /operations/secured/seal-check`: which of these seals the vault still holds on
   * another محصنة, and on which — the receive form asks as seals are typed («لو موجوده عندنا لا ك
   * محصنة يبقى مينفعش ولو دخلت وخرجت واتكرر يبقى عادى»). The receipt's own read (`heldSeals`), outside
   * any transaction: advice for the form, never the decision — the receipt asks again when it is
   * taken. Each held seal once (by `vaultSealKey`), at its first spelling, in the order sent.
   */
  async checkSeals(
    input: CheckVaultSeals,
  ): Promise<{ seal: string; holder: VaultSealHolderView }[]> {
    const found = await vaultCustody().heldSeals(
      input.seals,
      input.excludeShipmentId === undefined ? {} : { excludeShipmentId: input.excludeShipmentId },
    );
    const said = new Set<string>();
    const once = found.filter((h) => {
      const key = vaultSealKey(h.seal) ?? h.seal;
      if (said.has(key)) return false;
      said.add(key);
      return true;
    });
    const holders = await sealHolders(once.map((h) => h.shipmentId));
    return once.flatMap((h) => {
      const holder = holders.get(h.shipmentId);
      return holder === undefined ? [] : [{ seal: h.seal, holder }];
    });
  }

  /**
   * The `/vault1` inventory — what the treasury holds now, through the port — with who received each
   * one, by name (Round 18: the signed-in user; a receipt taken before names its two treasurers by
   * id, as it always did). One directory read for the page.
   */
  async vaultInventory(
    page: number,
    pageSize: number,
  ): Promise<{
    items: VaultCustodyView[];
    total: number;
    receiverNames: Map<string, string | null>;
  }> {
    const { items, total } = await vaultCustody().listHeld(page, pageSize);
    const receiverNames = await userDisplayNames(
      items.flatMap((item) => (item.receivedById === null ? [] : [item.receivedById])),
    );
    return { items, total, receiverNames };
  }

  /**
   * CANCEL THE VAULT'S RECEIPT — Round 10, the owner's answer 3: after the vault receives nobody
   * edits, «بس صلاحية خاصة تقدر تلغى استلام الخزينة» (the route's `operationsVault.cancelReceipt`).
   *
   * Only from `inVault`: a shipment that has left the vault is past cancelling. In ONE transaction
   * (the dispatch precedent): the treasury VOIDS the custody (kept, stamped with why — never
   * erased) and the shipment returns to `draft` with its receipt number cleared and its pickup left
   * exactly as it was — so the row is yellow again when somebody had collected it, WHITE again when
   * the vault had received it directly (Round 13: nobody recorded a pickup, and the cancel does not
   * invent one), editable again either way, and the vault can receive it afresh. This is the one
   * move back down the secured ladder; it is not in shipment-status.ts, because no ordinary act may
   * take it.
   *
   * A delivery crew assigned while it sat in the vault is LEFT as it is: the leg is the plan for
   * its delivery day, still true once the vault takes it in again, and `dispatch` refuses anything
   * not back in the vault — so the plan cannot send it out early.
   *
   * The reason is recorded on BOTH audit rows of the request — the custody's, and the shipment's own,
   * so every reader of the shipment's log sees why, vault grant or not.
   */
  async cancelReceipt(
    shipmentId: string,
    input: CancelVaultReceipt,
    by: string,
  ): Promise<OperationsShipmentDoc> {
    const before = await operationsShipmentRepository.getById(shipmentId);
    assertSecured(before);
    if (before.status !== 'inVault') {
      throw new ConflictError(
        before.status === 'draft'
          ? 'the vault has not received this shipment — there is no receipt to cancel'
          : `this shipment has left the vault ('${before.status}') — its receipt can no longer be cancelled`,
        ErrorCodes.OPERATIONS_SECURED_NOT_IN_VAULT,
      );
    }
    if (before.__v !== input.version) throw new StaleDocumentError();

    const { voided, updated } = await unitOfWork(async (session) => {
      const custody = await vaultCustody().cancelReceipt(shipmentId, input.reason, by, session);
      const shipment = await operationsShipmentRepository.updateById(
        shipmentId,
        { status: 'draft', receiptNumber: null },
        { by, version: input.version, session },
      );
      return { voided: custody, updated: shipment };
    });

    // Audit + events only after commit.
    await operationsVaultCustodyService.announceReceiptCancelled(voided, input.reason);
    await auditService.record({
      entityRef: shipmentRef(shipmentId),
      action: 'update',
      changes: [
        ...diffChanges(
          { status: before.status, receiptNumber: before.receiptNumber },
          { status: updated.status, receiptNumber: updated.receiptNumber },
        ),
        { field: 'receiptCancelReason', old: null, new: input.reason },
      ],
    });
    await emit(OperationsEvents.ShipmentUpdated, shipmentEventPayload(updated));
    return updated;
  }

  /**
   * The `/tash4ela_mohasana` save: writes the DELIVERY leg — legacy set exactly `leader2` and
   * `car_num2` and touched no status (contad_app.js:4491). PRESERVED: assignment is not dispatch.
   *
   * The captain and vehicle are not free-typed: they must match a crew assignment on the
   * shipment's delivery day, which is what makes `day + vehicle + leg → crew` resolvable without
   * duplicating the specialists onto the shipment.
   *
   * Round 30 critic — and that day must not have PASSED (Cairo's calendar): a past day is its
   * record on «توزيع المحصنات», read only, and this writes the very leg the record shows (422
   * `OPERATIONS_DISTRIBUTION_DAY_IN_PAST`, the distribution save's own refusal). An overdue one
   * reaches today's vans through the distribution save, which moves its date with it.
   */
  async assignDeliveryLeg(
    shipmentId: string,
    input: AssignSecuredDeliveryLeg,
    by: string,
    /** The caller's crew reach (§17, `crewPickReach`); null — no crew grant — is not asked (G-25). */
    reach: CrewPickReach | null,
    now: Date = new Date(),
  ): Promise<OperationsShipmentAssignmentDoc> {
    const shipment = await operationsShipmentRepository.getById(shipmentId);
    assertSecured(shipment);
    if (shipment.status !== 'inVault') {
      throw new BusinessRuleError(
        `only a shipment in the vault can be assigned a delivery leg (this one is '${shipment.status}')`,
        'OPERATIONS_INVALID_SHIPMENT_TRANSITION',
      );
    }
    if (shipment.deliveryDate === null) {
      throw new BusinessRuleError(
        'this secured shipment has no delivery date',
        'OPERATIONS_INVALID_SHIPMENT_TRANSITION',
      );
    }

    // Any live crew row of the «محصنة» type — a van's or (Round 24) one without a van: the same
    // delivery leg «توزيع المحصنات» writes, so both doors take the same rows (Round 25, below).
    const crew = await operationsCrewAssignmentRepository.findById(input.crewAssignmentId);
    if (crew === null) throw new NotFoundError('crew assignment not found');

    // The crew row must belong to the shipment's DELIVERY day — the legacy screen only ever
    // listed that day's tashghela rows beside that day's due shipments.
    const day = await operationsDayService.findByDate(shipment.deliveryDate);
    if (day === null || String(crew.operationsDayId) !== String(day._id)) {
      throw new BusinessRuleError(
        "the crew assignment is not on the shipment's delivery day",
        'OPERATIONS_CREW_DAY_MISMATCH',
      );
    }
    // Round 30 critic — «ميقدرش يعدل عليه او يعمل حاجه»: a past day's van is its record's.
    const today = cairoYmd(now);
    if (ymdOf(day.date) < today) throw dayInPast(ymdOf(day.date), today);
    const existing = await operationsShipmentAssignmentRepository.findByShipmentAndLeg(
      shipmentId,
      'delivery',
    );
    // Round 25 — «انا عاوز اللى يظهر اللى نوعها محصنة بس»: the distribution save's own rule, checked
    // where it checks it (after the day, before the captain): only a row of the «محصنة» type takes a
    // محصنة; one whose delivery leg is ALREADY on that row keeps it (its captain switched there).
    const securedType = await operationsShiftTypeRepository.findSecuredType();
    if (
      !isSecuredRow(crew, securedType === null ? null : String(securedType._id)) &&
      (existing === null || String(existing.crewAssignmentId) !== input.crewAssignmentId)
    ) {
      throw rowNotSecured(shipmentId, input.crewAssignmentId);
    }
    // The captain must be ONE OF that row's captains: legacy picked the leader from the row it
    // displayed, and a row may now display two.
    if (!isCaptainOf(crew, input.captainEmployeeId)) {
      throw new BusinessRuleError(
        'the captain is not a captain of that crew assignment',
        'OPERATIONS_CREW_CAPTAIN_MISMATCH',
      );
    }
    // §17 — «يتقسموا بالفرع»: the row this assignment newly takes, or newly takes a captain on, must
    // be within the caller's crew reach — its stored branch (the captain is one of its, above); the
    // dialog offers one branch's crews, and an id it sends is not trusted.
    assertLegCrewInReach(reach, shipmentId, crew, input.captainEmployeeId, existing);

    const set = {
      captainEmployeeId: new Types.ObjectId(input.captainEmployeeId),
      vehicleId: crew.vehicleId ?? null,
      crewAssignmentId: crew._id,
    };

    let doc: OperationsShipmentAssignmentDoc;
    if (existing === null) {
      // OP-5: a new stop lands at the END of that captain's delivery list for the day.
      doc = await operationsShipmentAssignmentRepository.create(
        {
          shipmentId: new Types.ObjectId(shipmentId),
          leg: 'delivery',
          operationsDayId: day._id,
          sequence: await nextSequence(day._id, input.captainEmployeeId, 'delivery'),
          ...set,
        },
        { by },
      );
      await auditService.record({
        entityRef: assignmentRef(String(doc._id)),
        action: 'create',
        changes: diffChanges({}, assignmentSnapshot(doc)),
      });
    } else {
      // Re-assignment overwrites in place, exactly as the legacy bulkWrite did — EXCEPT for the
      // position, which cannot survive a change of captain.
      //
      // `sequence` is a position within ONE captain's list for one day, and
      // `ux_day_captain_leg_sequence` makes that pair unique. Carrying the old number across to a
      // different captain therefore either collides outright — a 409 on an ordinary hand-over — or
      // drops the stop at an arbitrary point in the new captain's order. `assignPickupLeg` has
      // always re-seated it; this leg never did, and the two-captain crew is what turned that from
      // a corner case into the everyday act of handing a load to the co-captain on the same van.
      const movingCaptain = String(existing.captainEmployeeId) !== input.captainEmployeeId;
      doc = await operationsShipmentAssignmentRepository.updateById(
        String(existing._id),
        movingCaptain
          ? { ...set, sequence: await nextSequence(day._id, input.captainEmployeeId, 'delivery') }
          : set,
        { by, version: input.version },
      );
      await auditService.record({
        entityRef: assignmentRef(String(doc._id)),
        action: 'update',
        changes: diffChanges(assignmentSnapshot(existing), assignmentSnapshot(doc)),
      });
    }

    await emit(OperationsEvents.SecuredLegAssigned, {
      assignmentId: String(doc._id),
      shipmentId,
      leg: doc.leg,
      captainEmployeeId: String(doc.captainEmployeeId),
      vehicleId: vehicleIdOf(doc),
    });
    return doc;
  }

  /**
   * The `/deliver_mohsana/data` call: the treasury releases custody and the shipments go out —
   * legacy set `status: 3` per shipment and `car_status: 1` on the tashghela row
   * (contad_app.js:1735-1740), with NO transaction and NO checks. Ported with both.
   *
   * NORMALIZE (Q30-adjacent, documented): a shipment may only be dispatched on the crew assignment
   * it was ASSIGNED to. Legacy checked nothing here, which is what let a mohsana reach the
   * terminal state with an empty `leader2` and land in the captain report under a blank captain.
   *
   * And only on the van's own day (Round 17, `assertTodaysVan`): checked first, before any
   * shipment is read, so a van of another day is refused as a whole and nothing is written.
   */
  async dispatch(
    input: DispatchSecuredShipments,
    by: string,
    now: Date = new Date(),
  ): Promise<{ dispatched: number }> {
    // Any live crew row — since Round 24 a row WITHOUT A VAN carries محصنات too, and its load is
    // handed over exactly like a van's. A missing or removed row answers 404.
    const crew = await operationsCrewAssignmentRepository.findById(input.crewAssignmentId);
    if (crew === null) throw new NotFoundError('crew assignment not found');
    await assertTodaysVan(crew, now);

    const prepared: {
      shipment: OperationsShipmentDoc;
      assignment: OperationsShipmentAssignmentDoc;
    }[] = [];
    for (const shipmentId of input.shipmentIds) {
      const shipment = await operationsShipmentRepository.getById(shipmentId);
      assertSecured(shipment);
      if (!canTransitionShipment(shipment.shipmentType, shipment.status, 'dispatched')) {
        throw new BusinessRuleError(
          `shipment ${shipmentId} cannot be dispatched from '${shipment.status}'`,
          'OPERATIONS_INVALID_SHIPMENT_TRANSITION',
        );
      }
      const assignment = await operationsShipmentAssignmentRepository.findByShipmentAndLeg(
        shipmentId,
        'delivery',
      );
      if (assignment === null) {
        throw new BusinessRuleError(
          `shipment ${shipmentId} has no delivery leg assigned`,
          'OPERATIONS_DELIVERY_LEG_REQUIRED',
        );
      }
      if (String(assignment.crewAssignmentId) !== input.crewAssignmentId) {
        throw new ConflictError(
          `shipment ${shipmentId} is assigned to a different crew assignment`,
        );
      }
      prepared.push({ shipment, assignment });
    }

    const beforeDocs = await Promise.all(
      prepared.map(async (p) => operationsVaultCustodyService.docFor(String(p.shipment._id))),
    );

    // One transaction for the whole dispatch — the legacy Promise.all left partial state behind.
    const released = await unitOfWork(async (session) => {
      const views = [];
      for (const { shipment } of prepared) {
        views.push(await vaultCustody().release(String(shipment._id), by, session));
        await operationsShipmentRepository.updateById(
          String(shipment._id),
          { status: 'dispatched' },
          { by, version: shipment.__v, session },
        );
      }
      return views;
    });

    // Audit + events only after commit.
    for (let i = 0; i < prepared.length; i += 1) {
      const entry = prepared[i];
      const view = released[i];
      const before = beforeDocs[i];
      if (entry === undefined || view === undefined || before === undefined) continue;
      await operationsVaultCustodyService.announceRelease(view, before);
      await auditService.record({
        entityRef: shipmentRef(String(entry.shipment._id)),
        action: 'update',
        changes: diffChanges({ status: 'inVault' }, { status: 'dispatched' }),
      });
      await emit(OperationsEvents.SecuredDispatched, {
        shipmentId: String(entry.shipment._id),
        shipmentType: 'secured',
        status: 'dispatched',
      });
    }
    return { dispatched: prepared.length };
  }
}

export const operationsSecuredService = new OperationsSecuredService();
