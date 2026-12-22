// «تصحيح أرقام الكروت» (6d) — the reads. Every card is found as «the live Wataniya card on car X»
// (`ux_fuel_card_vehicle_company` makes it one) — never by name, never by last four — and turned into
// the planner's PIN-free shape at once. The raw documents (their sealed PIN included, or one still
// in the clear that the boot has not sealed) leave this file only for execute, which opens the
// donors' PINs in memory, inside its transaction. Nothing here opens one.
//
// What identifies each record (full numbers, names) is read here first: the repair's own `dataFix`
// lines and the cards they are on, then `resolveRecords` (the definition's reference, else those
// lines). The cards holding the records' numbers are read by those numbers.
import { type Types, type ClientSession } from 'mongoose';
import { FleetVehicleModel } from '../../vehicles/vehicle.model';
import { fleetVehicleRepository } from '../../vehicles/vehicle.repository';
import {
  FleetFuelCardModel,
  FleetFuelCardMovementModel,
  type FleetFuelCardDoc,
  type FleetFuelCardMovementDoc,
} from '../fuel-card.model';
import { hasPin } from '../fuel-card-pin';
import { REPAIR_DEFINITION, repairCarsOf, type RepairDefinition } from './number-repair-definition';
import {
  recordNumbers,
  resolveRecords,
  type RepairLine,
  type RepairLiveCard,
  type RepairWorld,
} from './number-repair-plan';

export interface RepairRead {
  world: RepairWorld;
  /** The raw card documents by id — for the donors (execute) and the photos' thumbnails (dry run). */
  docs: ReadonlyMap<string, FleetFuelCardDoc>;
  /** The repair's `dataFix` lines. */
  lineDocs: FleetFuelCardMovementDoc[];
}

const dayOf = (date: Date | null | undefined): string | null =>
  date == null ? null : date.toISOString().slice(0, 10);

/** A card as the planner sees it — whether a PIN is stored, never the PIN. */
export const liveCardOf = (doc: FleetFuelCardDoc, vehicleCode: string | null): RepairLiveCard => ({
  id: String(doc._id),
  company: doc.company,
  vehicleCode,
  label: doc.label ?? null,
  name: doc.name,
  number: doc.number,
  expiresAt: dayOf(doc.expiresAt),
  hasPin: hasPin(doc),
  image: doc.image == null ? null : { fileName: doc.image.fileName, size: doc.image.size },
  balance: doc.balance,
  version: doc.__v,
});

/**
 * The world of the repair — the cars `cars` (all of the definition's by default), its `dataFix`
 * lines, the records they identify, and the live Wataniya cards on those cars or holding one of the
 * records' numbers — read inside `session` when given.
 */
export const readRepairWorld = async (
  session: ClientSession | null = null,
  definition: RepairDefinition = REPAIR_DEFINITION,
  cars: readonly string[] = repairCarsOf(definition),
): Promise<RepairRead> => {
  const lineDocs = await FleetFuelCardMovementModel.find({
    kind: 'dataFix',
    'repair.key': definition.key,
    isDeleted: false,
  })
    .sort({ at: 1, _id: 1 })
    .session(session)
    .lean<FleetFuelCardMovementDoc[]>()
    .exec();
  const lines: RepairLine[] = lineDocs.flatMap((doc) =>
    doc.repair == null
      ? []
      : [
          {
            movementId: String(doc._id),
            cardId: String(doc.cardId),
            unit: doc.repair.unit,
            numberBefore: doc.repair.numberBefore ?? null,
            numberAfter: doc.repair.numberAfter ?? null,
            nameBefore: doc.repair.nameBefore ?? null,
            nameAfter: doc.repair.nameAfter ?? null,
            openingAfter: doc.repair.openingAfter ?? null,
            at: doc.at,
            by: doc.createdBy == null ? null : String(doc.createdBy),
          },
        ],
  );
  // The cards the lines are on — deleted ones too: what they identify is still what they were.
  const lineCardDocs =
    lines.length === 0
      ? []
      : await FleetFuelCardModel.find({ _id: { $in: [...new Set(lines.map((l) => l.cardId))] } })
          .select({ name: 1, number: 1 })
          .session(session)
          .lean<{ _id: Types.ObjectId; name: string; number: string }[]>()
          .exec();
  const { records, pair } = resolveRecords(
    definition,
    lines,
    new Map(lineCardDocs.map((doc) => [String(doc._id), { name: doc.name, number: doc.number }])),
  );
  const numbers = recordNumbers({ records, pair });

  const vehicles = await FleetVehicleModel.find({ code: { $in: [...cars] }, isDeleted: false })
    .select({ code: 1 })
    .session(session)
    .lean<{ _id: Types.ObjectId; code: string }[]>()
    .exec();
  const codeOf = new Map(vehicles.map((vehicle) => [String(vehicle._id), vehicle.code]));
  const cards = await FleetFuelCardModel.find({
    company: definition.company,
    isDeleted: false,
    $or: [
      { vehicleId: { $in: vehicles.map((vehicle) => vehicle._id) } },
      { number: { $in: numbers } },
    ],
  })
    .session(session)
    .lean<FleetFuelCardDoc[]>()
    .exec();
  // The cars a moved card sits on now, by code — for «on another car».
  const elsewhere = cards.flatMap((card) =>
    card.vehicleId != null && !codeOf.has(String(card.vehicleId)) ? [String(card.vehicleId)] : [],
  );
  const otherCodes = await fleetVehicleRepository.codesByIds([...new Set(elsewhere)]);
  const vehicleCodeOf = (card: FleetFuelCardDoc): string | null =>
    card.vehicleId == null
      ? null
      : (codeOf.get(String(card.vehicleId)) ?? otherCodes.get(String(card.vehicleId)) ?? null);

  const byCar = new Map<string, RepairLiveCard>();
  const byNumber = new Map<string, RepairLiveCard>();
  for (const doc of cards) {
    const live = liveCardOf(doc, vehicleCodeOf(doc));
    const onRepairCar = doc.vehicleId != null && codeOf.has(String(doc.vehicleId));
    if (onRepairCar && live.vehicleCode !== null) byCar.set(live.vehicleCode, live);
    if (numbers.includes(doc.number)) byNumber.set(doc.number, live);
  }
  return {
    world: { records, pair, byCar, byNumber, lines },
    docs: new Map(cards.map((card) => [String(card._id), card])),
    lineDocs,
  };
};
