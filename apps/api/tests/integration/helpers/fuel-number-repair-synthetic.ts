// A SYNTHETIC «تصحيح أرقام الكروت» (6d) — the shape of the real repair (three cycles and a pair whose
// two numbers end in the same four digits), on invented cars, cards and names. The real definition
// holds no card number and no name (`number-repair-definition.ts`); the specs plan and execute this
// one, with its `reference` — the reviewed go-live facts a unit that never ran is planned on.
//
// Card numbers are the reserved test shape only: a 9-digit issuer prefix + `000000` + one index
// digit. The real issuer's public prefix gives ten; the cards that must share their last four with
// another (the pair, a Chill Out card, a card of another cycle) take the same index under the next
// two prefixes. No PIN appears here — the world gives each card a fake one (`P-…x`).
//
// Types only from the definition module (`import type`, erased — `verbatimModuleSyntax` keeps an
// `import { type … }` as a module load): the integration specs replace that module's
// `REPAIR_DEFINITION` with this one (`vi.mock`), and a load of it from here would wait on itself.
import type {
  RepairCycleRecord,
  RepairDefinition,
  RepairPairRecord,
} from '../../../src/modules/fleet/fuel-cards/number-repair/number-repair-definition';

/** The test card numbers, by name. */
export const N = {
  a1: '5485640000000001',
  a2: '5485640000000002',
  a3: '5485640000000003',
  a4: '5485640000000004',
  a5: '5485640000000005',
  a6: '5485640000000006',
  a7: '5485640000000007',
  b1: '5485640010000001',
  b2: '5485640010000002',
  b3: '5485640010000003',
  b4: '5485640010000004',
  c1: '5485640020000001',
  c2: '5485640020000002',
  c4: '5485640020000004',
  c5: '5485640020000005',
  c6: '5485640020000006',
  c7: '5485640020000007',
  c9: '5485640020000009',
} as const;

/** An invented card name in the real shape («EGYCASH-» + four digits + a chassis tail). */
const nameOf = (car: string): string => `EGYCASH-0${car}-000${car}`;
/** The same name with an «S» before the chassis — another card's name (a travel card's). */
export const sNameOf = (car: string): string => `EGYCASH-0${car}-S000${car}`;

interface Card {
  number: string;
  expiresAt: string;
  hasPin: boolean;
  photoBytes: number;
}
/** Each number's physical card: expiry, PIN yes/no, the byte size of its go-live photo. */
export const CARD_FACTS: Readonly<Record<string, Card>> = Object.fromEntries(
  (
    [
      [N.a1, '2027-03-31', true, 61_001],
      [N.a2, '2027-03-31', true, 61_002],
      [N.a3, '2028-11-30', true, 61_003],
      [N.a4, '2026-12-31', true, 61_004],
      [N.a5, '2028-06-30', false, 61_005],
      [N.a6, '2029-01-31', false, 61_006],
      [N.a7, '2026-12-31', true, 61_007],
      [N.b1, '2026-11-30', true, 61_011],
      [N.b2, '2027-07-31', false, 61_012],
      [N.b3, '2027-11-30', true, 61_013],
      [N.b4, '2029-01-31', true, 61_014],
      [N.c4, '2029-01-31', true, 61_024],
    ] as const
  ).map(([number, expiresAt, hasPin, photoBytes]) => [
    number,
    { number, expiresAt, hasPin, photoBytes },
  ]),
);

const validThru = (day: string): string => `${day.slice(5, 7)}/${day.slice(2, 4)}`;

/** The three cycles: each car's record holds the NEXT car's card number at go-live. */
const CYCLES = [
  { unit: 'C4', n: 1, cars: ['901', '902', '903'], numbers: [N.a1, N.a2, N.a3] },
  { unit: 'C5', n: 2, cars: ['911', '912', '913', '914'], numbers: [N.a4, N.a5, N.a6, N.a7] },
  { unit: 'C6', n: 3, cars: ['921', '922', '923'], numbers: [N.b1, N.b2, N.b3] },
] as const;
const BALANCES: Readonly<Record<string, number>> = {
  '901': 3049.73,
  '902': 9594.55,
  '903': 7620,
  '911': 1200,
  '912': 845.5,
  '913': 5745,
  '914': 285.07,
  '921': 6280,
  '922': 8780,
  '923': 1469.52,
};
/** The two records whose name's chassis is the statement's spelling. */
const CHASSIS_TYPO = new Set(['901', '913']);

const facts = (number: string) => {
  const card = CARD_FACTS[number] as Card;
  return {
    last4: number.slice(-4),
    expiresAt: card.expiresAt,
    hasPin: card.hasPin,
    photoBytes: card.photoBytes,
  };
};

const records: RepairCycleRecord[] = CYCLES.flatMap((cycle) =>
  cycle.cars.map((car, i): RepairCycleRecord => {
    const before = cycle.numbers[i] as string;
    const after = cycle.numbers[(i - 1 + cycle.numbers.length) % cycle.numbers.length] as string;
    return {
      unit: cycle.unit,
      order: i + 1,
      car,
      before: facts(before),
      after: facts(after),
      goLiveBalance: BALANCES[car] as number,
      chassisTypo: CHASSIS_TYPO.has(car),
      validThruBefore: validThru(facts(before).expiresAt),
      validThruAfter: validThru(facts(after).expiresAt),
    };
  }),
);

/** The pair: each card carries the other car's name and opening; both numbers end in 0004. */
const pair: [RepairPairRecord, RepairPairRecord] = [
  {
    car: '931',
    last4: N.b4.slice(-4),
    expiresAt: '2029-01-31',
    hasPin: true,
    photoBytes: 61_014,
    openingBefore: 5000.5,
    openingAfter: 1250,
    delta: -3750.5,
    statementOpening: 1250,
    validThru: '01/29',
  },
  {
    car: '932',
    last4: N.c4.slice(-4),
    expiresAt: '2029-01-31',
    hasPin: true,
    photoBytes: 61_024,
    openingBefore: 1250,
    openingAfter: 5000.5,
    delta: 3750.5,
    statementOpening: 4800.25,
    validThru: '01/29',
  },
];

/** The synthetic repair, with its reference — what the specs plan, execute and read. */
export const SYNTHETIC_REPAIR: RepairDefinition = {
  key: '6d:2026-10-04',
  company: 'wataniya',
  goLiveDay: '2026-10-04',
  statement: { day: '2026-10-04', id: 'd000000e' },
  numberPrefix: '548',
  cycles: CYCLES.map(({ unit, n, cars }) => ({ unit, n, cars })),
  records,
  pair,
  reference: {
    cycle: Object.fromEntries(
      CYCLES.flatMap((cycle) =>
        cycle.cars.map((car, i) => [
          car,
          { number: cycle.numbers[i] as string, name: nameOf(car) },
        ]),
      ),
    ),
    // At go-live each pair card carries the OTHER car's name.
    pair: {
      '931': { number: N.b4, name: nameOf('932') },
      '932': { number: N.c4, name: nameOf('931') },
    },
  },
};

/** The synthetic repair with no reference — the shape production has, its lines the only source. */
export const withoutReference = (definition: RepairDefinition): RepairDefinition => ({
  ...definition,
  reference: null,
});

/** A record by car. */
export const syntheticRecord = (car: string): RepairCycleRecord =>
  records.find((record) => record.car === car) as RepairCycleRecord;
/** The reviewed full number a cycle record holds at go-live, and its name. */
export const goLiveOf = (car: string): { number: string; name: string } =>
  (SYNTHETIC_REPAIR.reference?.cycle[car] ?? SYNTHETIC_REPAIR.reference?.pair[car]) as {
    number: string;
    name: string;
  };
/** The full number a cycle record receives — the record before it in the chain holds it. */
export const afterNumberOf = (car: string): string => {
  const record = syntheticRecord(car);
  const chain = records.filter((r) => r.unit === record.unit);
  const previous = chain[(record.order - 2 + chain.length) % chain.length] as RepairCycleRecord;
  return goLiveOf(previous.car).number;
};
/** The name a pair record receives — the other pair card's go-live name. */
export const pairNameAfter = (car: string): string =>
  goLiveOf(pair.find((p) => p.car !== car)?.car as string).name;
/** Every car of the synthetic repair. */
export const SYNTHETIC_CARS: readonly string[] = [
  ...records.map((record) => record.car),
  ...pair.map((record) => record.car),
];
