// «تصحيح أرقام الكروت» (6d) — WHAT the repair changes, as a constant. No card number, no card
// name, no PIN, no I/O.
//
// Read from the analyst's correction table (the go-live fuel-card file, the card photos, the company
// statement of the go-live day and the car registry). The repair RAN in production — every unit is
// done and its `dataFix` lines are written — so this file now holds only what identifies nobody:
//   · each card is KEYED by its issuer (Wataniya), the car it sits on and the LAST FOUR digits of
//     its number — never by its full number or its name;
//   · the facts of the physical card that travel with its number: its expiry, whether a PIN is
//     stored (a yes/no — never the PIN), the byte size of its go-live photo, the «VALID THRU»
//     printed on it; and the go-live balances and openings.
// The full numbers and the names (a name is «EGYCASH-» + a plate's digits + a chassis) live in the
// database only, and are read there at run time (`number-repair-plan.ts`, `resolveRecords`): from
// the repair's own `dataFix` lines — a cycle line names the number it took away and the one it gave,
// a pair line the name it took away and the one it gave — and from the cards those lines are on.
// A unit that never ran needs the REVIEWED go-live facts (full numbers and names) to be planned; the
// repair has run, so production holds none and needs none (`reference: null`). The specs give a
// synthetic one (`tests/integration/helpers/fuel-number-repair-synthetic.ts`).
//
// THE PHYSICAL CARD IS THE NUMBER (owner, «3 ايوه»): the PIN, the photo and the expiry belong with
// the number. A cycle record keeps its name, car, balance and log, and receives the number of the
// card embossed with its name — `after` — with that card's PIN, photo and expiry. Five numbers have
// no PIN stored: the records that receive them end with no PIN, and the owner types those from the
// card.
//
// THE PAIR: number, car, photo, expiry and PIN are right; the NAME and the go-live OPENING balance
// are swapped. The repair swaps the names and moves each balance by the opening's difference. Both
// numbers end in the same four digits: each record is «the live Wataniya card on car X», never a
// last four alone.
import { type FleetFuelNumberRepairCycleUnit } from '@ecms/contracts';

/** What the analyst read on a card's photo — shown beside its thumbnail. */
export interface RepairPhotoEvidence {
  /** The name embossed on the card — the name of the record the card belongs to (read live). */
  embossedName: string;
  /** The car code on the card's sticker — the car of the record the card belongs to. */
  stickerCar: string;
  /** «VALID THRU», `MM/YY`. */
  validThru: string;
}

/** A physical card, by key: the last four of its number, its expiry, PIN (yes/no), photo size. */
export interface RepairCardFacts {
  last4: string;
  /** `YYYY-MM-DD`. */
  expiresAt: string;
  /** A PIN is stored with this number — a yes/no; never the PIN. */
  hasPin: boolean;
  /** The byte size of its go-live photo (`<number>.jpg`) — how that photo is recognised. */
  photoBytes: number;
}

/** One record of a cycle. */
export interface RepairCycleRecord {
  unit: FleetFuelNumberRepairCycleUnit;
  /** 1-based, in chain order. */
  order: number;
  car: string;
  /** The card whose number the record holds at go-live. */
  before: RepairCardFacts;
  /** The card embossed with the record's name — what it holds after (the record before it's `before`). */
  after: RepairCardFacts;
  /** Unchanged by the repair. */
  goLiveBalance: number;
  /** The name's chassis differs from the registry's: the statement's spelling, kept. */
  chassisTypo: boolean;
  /** «VALID THRU» on the photo of the card it holds (`before`) and of its own card (`after`). */
  validThruBefore: string;
  validThruAfter: string;
}

/** One record of the pair. */
export interface RepairPairRecord {
  car: string;
  last4: string;
  expiresAt: string;
  hasPin: boolean;
  photoBytes: number;
  openingBefore: number;
  openingAfter: number;
  /** `openingAfter − openingBefore`. */
  delta: number;
  /** The car's balance on the go-live day's statement, by its own name row. */
  statementOpening: number;
  /** «VALID THRU» on its photo. */
  validThru: string;
}

export interface RepairCycle {
  unit: FleetFuelNumberRepairCycleUnit;
  n: 1 | 2 | 3;
  /** Chain order: each car's record holds the NEXT car's card number. */
  cars: readonly string[];
}

/**
 * The reviewed go-live facts that identify the cards — full numbers and names, by car. NEVER
 * committed with real values: `null` in production (the repair ran; its lines identify every
 * record), synthetic in the specs.
 */
export interface RepairReference {
  /** Per cycle record: the full number it holds at go-live («before») and its name. */
  cycle: Readonly<Record<string, { number: string; name: string }>>;
  /** Per pair record: its full number and the name it holds at go-live (before the swap). */
  pair: Readonly<Record<string, { number: string; name: string }>>;
}

export interface RepairDefinition {
  /** The repair's key — on every `dataFix` line it writes. */
  key: string;
  company: 'wataniya';
  /** The go-live day the definition was read from. */
  goLiveDay: string;
  /** The company statement of the go-live day, whose figures the pair note cites. */
  statement: { day: string; id: string };
  /** The first digits of the issuer's public prefix — shown before a masked number. */
  numberPrefix: string;
  cycles: readonly RepairCycle[];
  /** The cycle records, in cycle and chain order. */
  records: readonly RepairCycleRecord[];
  /** The pair — the first car, then the second. */
  pair: readonly [RepairPairRecord, RepairPairRecord];
  reference: RepairReference | null;
}

/** The repair's key — on every `dataFix` line it writes. */
export const FUEL_NUMBER_REPAIR_KEY = '6d:2026-10-04';
export const FUEL_NUMBER_REPAIR_COMPANY = 'wataniya' as const;

export const REPAIR_CYCLES: readonly RepairCycle[] = [
  { unit: 'C4', n: 1, cars: ['239', '241', '243', '209'] },
  { unit: 'C5', n: 2, cars: ['233', '525', '284', '269', '230'] },
  { unit: 'C6', n: 3, cars: ['232', '800', '256', '267', '251', '246'] },
];

/** The 15 cycle records, in cycle and chain order. */
export const REPAIR_RECORDS: readonly RepairCycleRecord[] = [
  {
    unit: 'C4',
    order: 1,
    car: '239',
    before: { last4: '2813', expiresAt: '2027-03-31', hasPin: true, photoBytes: 65_863 },
    after: { last4: '0935', expiresAt: '2027-03-31', hasPin: true, photoBytes: 75_576 },
    goLiveBalance: 3049.73,
    chassisTypo: true,
    validThruBefore: '03/27',
    validThruAfter: '03/27',
  },
  {
    unit: 'C4',
    order: 2,
    car: '241',
    before: { last4: '3375', expiresAt: '2027-03-31', hasPin: true, photoBytes: 71_026 },
    after: { last4: '2813', expiresAt: '2027-03-31', hasPin: true, photoBytes: 65_863 },
    goLiveBalance: 9594.55,
    chassisTypo: false,
    validThruBefore: '03/27',
    validThruAfter: '03/27',
  },
  {
    unit: 'C4',
    order: 3,
    car: '243',
    before: { last4: '4116', expiresAt: '2028-11-30', hasPin: true, photoBytes: 58_325 },
    after: { last4: '3375', expiresAt: '2027-03-31', hasPin: true, photoBytes: 71_026 },
    goLiveBalance: 7620,
    chassisTypo: false,
    validThruBefore: '11/28',
    validThruAfter: '03/27',
  },
  {
    unit: 'C4',
    order: 4,
    car: '209',
    before: { last4: '0935', expiresAt: '2027-03-31', hasPin: true, photoBytes: 75_576 },
    after: { last4: '4116', expiresAt: '2028-11-30', hasPin: true, photoBytes: 58_325 },
    goLiveBalance: 7950,
    chassisTypo: false,
    validThruBefore: '03/27',
    validThruAfter: '11/28',
  },
  {
    unit: 'C5',
    order: 1,
    car: '233',
    before: { last4: '2653', expiresAt: '2028-06-30', hasPin: true, photoBytes: 57_592 },
    after: { last4: '2179', expiresAt: '2026-11-30', hasPin: true, photoBytes: 54_178 },
    goLiveBalance: 12_800,
    chassisTypo: false,
    validThruBefore: '06/28',
    validThruAfter: '11/26',
  },
  {
    unit: 'C5',
    order: 2,
    car: '525',
    before: { last4: '9096', expiresAt: '2029-01-31', hasPin: false, photoBytes: 48_607 },
    after: { last4: '2653', expiresAt: '2028-06-30', hasPin: true, photoBytes: 57_592 },
    goLiveBalance: 13_650,
    chassisTypo: false,
    validThruBefore: '01/29',
    validThruAfter: '06/28',
  },
  {
    unit: 'C5',
    order: 3,
    car: '284',
    before: { last4: '8713', expiresAt: '2027-11-30', hasPin: false, photoBytes: 70_015 },
    after: { last4: '9096', expiresAt: '2029-01-31', hasPin: false, photoBytes: 48_607 },
    goLiveBalance: 6837.9,
    chassisTypo: false,
    validThruBefore: '11/27',
    validThruAfter: '01/29',
  },
  {
    unit: 'C5',
    order: 4,
    car: '269',
    before: { last4: '7800', expiresAt: '2026-11-30', hasPin: false, photoBytes: 50_932 },
    after: { last4: '8713', expiresAt: '2027-11-30', hasPin: false, photoBytes: 70_015 },
    goLiveBalance: 6008.81,
    chassisTypo: false,
    validThruBefore: '11/26',
    validThruAfter: '11/27',
  },
  {
    unit: 'C5',
    order: 5,
    car: '230',
    before: { last4: '2179', expiresAt: '2026-11-30', hasPin: true, photoBytes: 54_178 },
    after: { last4: '7800', expiresAt: '2026-11-30', hasPin: false, photoBytes: 50_932 },
    goLiveBalance: 7351.33,
    chassisTypo: true,
    validThruBefore: '11/26',
    validThruAfter: '11/26',
  },
  {
    unit: 'C6',
    order: 1,
    car: '232',
    before: { last4: '2516', expiresAt: '2027-07-31', hasPin: true, photoBytes: 61_614 },
    after: { last4: '4142', expiresAt: '2026-11-30', hasPin: true, photoBytes: 61_924 },
    goLiveBalance: 6280,
    chassisTypo: false,
    validThruBefore: '07/27',
    validThruAfter: '11/26',
  },
  {
    unit: 'C6',
    order: 2,
    car: '800',
    before: { last4: '9641', expiresAt: '2027-07-31', hasPin: false, photoBytes: 76_449 },
    after: { last4: '2516', expiresAt: '2027-07-31', hasPin: true, photoBytes: 61_614 },
    goLiveBalance: 8780,
    chassisTypo: false,
    validThruBefore: '07/27',
    validThruAfter: '07/27',
  },
  {
    unit: 'C6',
    order: 3,
    car: '256',
    before: { last4: '4503', expiresAt: '2027-11-30', hasPin: true, photoBytes: 76_694 },
    after: { last4: '9641', expiresAt: '2027-07-31', hasPin: false, photoBytes: 76_449 },
    goLiveBalance: 1469.52,
    chassisTypo: false,
    validThruBefore: '11/27',
    validThruAfter: '07/27',
  },
  {
    unit: 'C6',
    order: 4,
    car: '267',
    before: { last4: '6548', expiresAt: '2027-03-31', hasPin: false, photoBytes: 53_811 },
    after: { last4: '4503', expiresAt: '2027-11-30', hasPin: true, photoBytes: 76_694 },
    goLiveBalance: 5745,
    chassisTypo: false,
    validThruBefore: '03/27',
    validThruAfter: '11/27',
  },
  {
    unit: 'C6',
    order: 5,
    car: '251',
    before: { last4: '4146', expiresAt: '2027-03-31', hasPin: true, photoBytes: 83_056 },
    after: { last4: '6548', expiresAt: '2027-03-31', hasPin: false, photoBytes: 53_811 },
    goLiveBalance: 8239.21,
    chassisTypo: false,
    validThruBefore: '03/27',
    validThruAfter: '03/27',
  },
  {
    unit: 'C6',
    order: 6,
    car: '246',
    before: { last4: '4142', expiresAt: '2026-11-30', hasPin: true, photoBytes: 61_924 },
    after: { last4: '4146', expiresAt: '2027-03-31', hasPin: true, photoBytes: 83_056 },
    goLiveBalance: 285.07,
    chassisTypo: false,
    validThruBefore: '11/26',
    validThruAfter: '03/27',
  },
];

/** The pair — the first car, then the second. */
export const REPAIR_PAIR: readonly [RepairPairRecord, RepairPairRecord] = [
  {
    car: '530',
    last4: '0849',
    expiresAt: '2029-01-31',
    hasPin: true,
    photoBytes: 13_886,
    openingBefore: 13_130.62,
    openingAfter: 1258,
    delta: -11_872.62,
    statementOpening: 1258,
    validThru: '01/29',
  },
  {
    car: '283',
    last4: '0849',
    expiresAt: '2029-01-31',
    hasPin: true,
    photoBytes: 43_834,
    openingBefore: 1258,
    openingAfter: 13_130.62,
    delta: 11_872.62,
    statementOpening: 11_430.62,
    validThru: '01/29',
  },
];

/** The repair as it ran in production — keys and card facts only; no reference (see the header). */
export const REPAIR_DEFINITION: RepairDefinition = {
  key: FUEL_NUMBER_REPAIR_KEY,
  company: FUEL_NUMBER_REPAIR_COMPANY,
  goLiveDay: '2026-10-04',
  statement: { day: '2026-10-04', id: 'd81237e3' },
  numberPrefix: '548',
  cycles: REPAIR_CYCLES,
  records: REPAIR_RECORDS,
  pair: REPAIR_PAIR,
  reference: null,
};

/** Every car the repair looks at — the cycles' and the pair's. */
export const repairCarsOf = (definition: RepairDefinition): string[] => [
  ...definition.records.map((record) => record.car),
  ...definition.pair.map((record) => record.car),
];

/** The records of one cycle, in chain order. */
export const recordsOf = (
  definition: RepairDefinition,
  unit: FleetFuelNumberRepairCycleUnit,
): RepairCycleRecord[] =>
  definition.records.filter((record) => record.unit === unit).sort((a, b) => a.order - b.order);
