// The planner's rules, without Mongo: what each record reads, what each unit may do, and what a
// ready unit writes. The world is a SYNTHETIC repair (invented cars, reserved test card numbers,
// invented names — `fuel-number-repair-synthetic.ts`) as the go-live left it; the real definition
// holds no number and no name, so what identifies a record is resolved — from the reference here,
// from the repair's own lines in production (the last block).
import { describe, expect, it } from 'vitest';
import {
  CARD_FACTS,
  N,
  SYNTHETIC_REPAIR,
  afterNumberOf,
  goLiveOf,
  pairNameAfter,
  sNameOf,
  syntheticRecord,
  withoutReference,
} from '../../../../../tests/integration/helpers/fuel-number-repair-synthetic';
import { type RepairDefinition } from './number-repair-definition';
import {
  goLivePhotoNumber,
  planCycle,
  planPair,
  planRepair,
  recordNumbers,
  resolveRecords,
  type RepairLine,
  type RepairLiveCard,
  type RepairWorld,
} from './number-repair-plan';

const DEF = SYNTHETIC_REPAIR;
const idOf = (car: string): string => `card-${car}`;

const cardFrom = (car: string, name: string, number: string): RepairLiveCard => {
  const facts = CARD_FACTS[number] as (typeof CARD_FACTS)[string];
  return {
    id: idOf(car),
    company: 'wataniya',
    vehicleCode: car,
    label: null,
    name,
    number,
    expiresAt: facts.expiresAt,
    hasPin: facts.hasPin,
    image: { fileName: `${number}.jpg`, size: facts.photoBytes },
    balance: 100,
    version: 3,
  };
};

const beforeCard = (car: string): RepairLiveCard =>
  cardFrom(car, goLiveOf(car).name, goLiveOf(car).number);
const afterCard = (car: string): RepairLiveCard =>
  cardFrom(car, goLiveOf(car).name, afterNumberOf(car));
const pairCards = (swapped = false): RepairLiveCard[] =>
  DEF.pair.map((p) =>
    cardFrom(p.car, swapped ? pairNameAfter(p.car) : goLiveOf(p.car).name, goLiveOf(p.car).number),
  );
const cyclesCars = DEF.records.map((r) => r.car);

type World = RepairWorld & {
  byCar: Map<string, RepairLiveCard>;
  byNumber: Map<string, RepairLiveCard>;
};
const worldOf = (
  cards: RepairLiveCard[],
  lines: RepairLine[] = [],
  definition: RepairDefinition = DEF,
): World => ({
  ...resolveRecords(definition, lines, new Map(cards.map((card) => [card.id, card]))),
  byCar: new Map(cards.map((card) => [card.vehicleCode as string, card])),
  byNumber: new Map(cards.map((card) => [card.number, card])),
  lines,
});

const clean = (): World => worldOf([...cyclesCars.map(beforeCard), ...pairCards()]);
const edit = (world: World, car: string, over: Partial<RepairLiveCard>): World => {
  world.byCar.set(car, { ...(world.byCar.get(car) as RepairLiveCard), ...over });
  return world;
};
/** The `dataFix` line the repair writes on car `car`'s record — it names what it took and gave. */
const lineFor = (car: string, unit: RepairLine['unit']): RepairLine => {
  const pairRecord = DEF.pair.find((p) => p.car === car);
  return {
    movementId: `line-${car}`,
    cardId: idOf(car),
    unit,
    numberBefore: unit === 'pair' ? null : goLiveOf(car).number,
    numberAfter: unit === 'pair' ? null : afterNumberOf(car),
    nameBefore: unit === 'pair' ? goLiveOf(car).name : null,
    nameAfter: unit === 'pair' ? pairNameAfter(car) : null,
    openingAfter: pairRecord?.openingAfter ?? null,
    at: new Date('2026-11-20T10:00:00Z'),
    by: null,
  };
};
const allLines = (): RepairLine[] => [
  ...DEF.records.map((r) => lineFor(r.car, r.unit)),
  ...DEF.pair.map((p) => lineFor(p.car, 'pair')),
];
/** The cards once the whole repair ran: every record «after», the pair swapped. */
const repairedCards = (): RepairLiveCard[] => [...cyclesCars.map(afterCard), ...pairCards(true)];
const repaired = (definition: RepairDefinition = DEF): World =>
  worldOf(repairedCards(), allLines(), definition);

describe('the clean go-live world', () => {
  it('three ready cycles and a ready pair; every row `ok`, no change', () => {
    const plan = planRepair(clean());
    expect(plan.cycles.map((c) => [c.unit, c.state])).toEqual([
      ['C4', 'ready'],
      ['C5', 'ready'],
      ['C6', 'ready'],
    ]);
    expect(plan.pair.state).toBe('ready');
    const rows = [...plan.cycles.flatMap((c) => c.rows), ...plan.pair.rows];
    expect(rows).toHaveLength(DEF.records.length + 2);
    expect(new Set(rows.map((r) => r.state))).toEqual(new Set(['ok']));
    expect(rows.every((r) => r.changes.length === 0)).toBe(true);
  });

  it('a ready cycle writes the right number and takes PIN, photo, expiry from the record before it', () => {
    const c4 = planCycle('C4', clean());
    expect(c4.writes.map((w) => [w.car, w.takeFrom, w.numberAfter])).toEqual([
      ['901', idOf('903'), N.a3],
      ['902', idOf('901'), N.a1],
      ['903', idOf('902'), N.a2],
    ]);
    const c5 = planCycle('C5', clean());
    for (const [i, write] of c5.writes.entries()) {
      const donor = c5.writes[(i - 1 + c5.writes.length) % c5.writes.length];
      expect(write.takeFrom).toBe(donor?.cardId);
      expect(write.numberAfter).toBe(donor?.numberBefore);
      expect(write.version).toBe(3);
    }
  });

  it('the ready pair swaps the names and carries each opening difference', () => {
    const pair = planPair(clean());
    expect(pair.writes.map((w) => [w.car, w.nameBefore, w.nameAfter, w.delta])).toEqual([
      ['931', goLiveOf('931').name, goLiveOf('932').name, -3750.5],
      ['932', goLiveOf('932').name, goLiveOf('931').name, 3750.5],
    ]);
  });

  it('the pair’s two numbers end in the same four digits — each is the card on its own car', () => {
    const [a, b] = DEF.pair;
    expect(a.last4).toBe(b.last4);
    // …and a C5 card ends in them too: a last four never names a card.
    expect(syntheticRecord('911').before.last4).toBe(a.last4);
    const pair = planPair(clean());
    expect(pair.rows.map((r) => r.card?.id)).toEqual([idOf('931'), idOf('932')]);
  });
});

describe('a record changed by hand holds its whole unit — and only it', () => {
  it('a name edited on 914 → C5 held (914 changed «name», the other three held); the rest ready', () => {
    const world = edit(clean(), '914', { name: 'EGYCASH-CHANGED' });
    const plan = planRepair(world);
    expect(plan.cycles.map((c) => c.state)).toEqual(['ready', 'held', 'ready']);
    expect(plan.pair.state).toBe('ready');
    const c5 = plan.cycles[1];
    expect(c5?.rows.map((r) => [r.car, r.state])).toEqual([
      ['911', 'held'],
      ['912', 'held'],
      ['913', 'held'],
      ['914', 'changed'],
    ]);
    expect(c5?.rows[3]?.changes).toEqual([
      { field: 'name', expected: goLiveOf('914').name, now: 'EGYCASH-CHANGED' },
    ]);
    expect(c5?.writes).toEqual([]);
  });

  it('a name with an «S» is another name — compared exactly', () => {
    const world = edit(clean(), '913', { name: sNameOf('913') });
    const c5 = planCycle('C5', world);
    expect(c5.state).toBe('held');
    expect(c5.rows.find((r) => r.car === '913')?.changes).toEqual([
      { field: 'name', expected: goLiveOf('913').name, now: sNameOf('913') },
    ]);
  });

  it('a number edited, a card moved away or gone', () => {
    const number = planCycle('C4', edit(clean(), '903', { number: N.c9 }));
    expect(number.state).toBe('held');
    expect(number.rows.find((r) => r.car === '903')?.changes).toEqual([
      { field: 'number', expected: '0003', now: '0009' },
    ]);

    const movedWorld = clean();
    const moved = movedWorld.byCar.get('923') as RepairLiveCard;
    movedWorld.byCar.delete('923');
    movedWorld.byNumber.set(moved.number, { ...moved, vehicleCode: '999' });
    expect(planCycle('C6', movedWorld).rows.find((r) => r.car === '923')?.changes).toEqual([
      { field: 'vehicle', expected: '923', now: '999' },
    ]);

    const goneWorld = clean();
    goneWorld.byNumber.delete((goneWorld.byCar.get('923') as RepairLiveCard).number);
    goneWorld.byCar.delete('923');
    const gone = planCycle('C6', goneWorld);
    expect([gone.state, gone.rows.find((r) => r.car === '923')?.changes]).toEqual([
      'held',
      [{ field: 'missing', expected: '923', now: null }],
    ]);
  });

  it('another company’s card on the car is not the record', () => {
    const world = edit(clean(), '921', { company: 'chillout' });
    expect(planCycle('C6', world).state).toBe('held');
  });

  it('half the cycle in the «after» state, half «before» → held', () => {
    const world = clean();
    for (const car of ['911', '912']) world.byCar.set(car, afterCard(car));
    const c5 = planCycle('C5', world);
    expect(c5.state).toBe('held');
    expect(c5.rows.map((r) => r.state)).toEqual(['changed', 'changed', 'held', 'held']);
  });
});

describe('the physical card’s own data — expiry, photo, PIN — never holds a unit', () => {
  // The owner's rule: the PIN, the photo and the expiry belong with the NUMBER. A renewed expiry,
  // a clearer photo, a PIN typed from the card screen — before «تنفيذ التصحيح» — travel with it.
  it('a renewed expiry, a new photo and a PIN typed → C5 still ready; each moves with its number', () => {
    const world = clean();
    edit(world, '913', { expiresAt: '2030-11-30' });
    edit(world, '911', { image: { fileName: 'IMG_2201.jpg', size: 4000 }, hasPin: true });
    edit(world, '914', { image: null });
    const c5 = planCycle('C5', world);
    expect(c5.state).toBe('ready');
    expect(c5.rows.every((r) => r.state === 'ok' && r.changes.length === 0)).toBe(true);
    // 913's number goes to 914 (the record after it) with 913's live expiry.
    const to914 = c5.writes.find((w) => w.car === '914');
    expect([to914?.takeFrom, to914?.numberAfter, to914?.expiryAfter]).toEqual([
      idOf('913'),
      goLiveOf('913').number,
      '2030-11-30',
    ]);
    // 913 itself keeps its own record and receives its right number with that card's expiry.
    const to913 = c5.writes.find((w) => w.car === '913');
    expect([to913?.expiryBefore, to913?.expiryAfter]).toEqual([
      '2030-11-30',
      syntheticRecord('912').before.expiresAt,
    ]);
  });

  it('a whole cycle at its «after» numbers and names reads done by hand whatever its PINs and photos', () => {
    const world = clean();
    for (const r of DEF.records.filter((x) => x.unit === 'C4')) {
      world.byCar.set(r.car, { ...afterCard(r.car), hasPin: !r.after.hasPin, image: null });
    }
    expect(planCycle('C4', world).state).toBe('done');
  });
});

describe('done', () => {
  it('a whole cycle in the «after» state without lines was fixed by hand → done, nothing to write', () => {
    const world = clean();
    for (const r of DEF.records.filter((x) => x.unit === 'C4')) {
      world.byCar.set(r.car, afterCard(r.car));
    }
    const c4 = planCycle('C4', world);
    expect([c4.state, c4.writes, new Set(c4.rows.map((r) => r.state))]).toEqual([
      'done',
      [],
      new Set(['done']),
    ]);
  });

  it('the repair’s lines keep a unit done whatever is edited after — a PIN typed on a receiver', () => {
    const world = clean();
    const c5 = DEF.records.filter((x) => x.unit === 'C5');
    for (const r of c5) world.byCar.set(r.car, afterCard(r.car));
    const lines = c5.map((r) => lineFor(r.car, 'C5'));
    edit(world, '913', { hasPin: true, image: { fileName: 'new.jpg', size: 10 } });
    const done = planCycle('C5', { ...world, lines });
    expect([done.state, done.rows.map((r) => r.line?.movementId)]).toEqual([
      'done',
      c5.map((r) => `line-${r.car}`),
    ]);
  });

  it('a repaired unit stays done when its cards are later moved, replaced or deleted', () => {
    // Moved: car 932's card to car 941; deleted: car 931's; a new card on car 901; 902's moved off.
    const world = repaired();
    const c932 = world.byCar.get('932') as RepairLiveCard;
    world.byCar.delete('932');
    world.byNumber.set(c932.number, { ...c932, vehicleCode: '941' });
    const c931 = world.byCar.get('931') as RepairLiveCard;
    world.byCar.delete('931');
    world.byNumber.delete(c931.number);
    world.byCar.set('901', {
      ...(world.byCar.get('901') as RepairLiveCard),
      id: 'card-new-901',
      number: N.c9,
    });
    world.byCar.delete('902');
    const plan = planRepair(world);
    expect([plan.cycles.map((c) => c.state), plan.pair.state]).toEqual([
      ['done', 'done', 'done'],
      'done',
    ]);
    const rows = [...plan.cycles.flatMap((c) => c.rows), ...plan.pair.rows];
    expect(rows.every((r) => r.state === 'done' && r.changes.length === 0)).toBe(true);
    expect(rows.every((r) => r.line !== null)).toBe(true);
    // A done row shows the card its line is on — car 932's moved card, not nothing.
    expect(plan.pair.rows[1]?.card?.id).toBe(idOf('932'));
    expect(plan.cycles[0]?.rows[0]?.card?.id).toBe(idOf('901'));
  });

  it('a cycle with a line but not all of them is never ready — it is never applied twice', () => {
    const c4 = planCycle('C4', { ...clean(), lines: [lineFor('901', 'C4')] });
    expect([c4.state, c4.writes]).toEqual(['held', []]);
  });

  it('the pair is done only by its two lines; swapped by hand without them → held «repairLine»', () => {
    const world = worldOf([...cyclesCars.map(beforeCard), ...pairCards(true)]);
    const byHand = planPair(world);
    expect(byHand.state).toBe('held');
    expect(byHand.rows.map((r) => [r.state, r.changes.map((c) => c.field)])).toEqual([
      ['changed', ['name', 'repairLine']],
      ['changed', ['name', 'repairLine']],
    ]);
    const swapped = planPair({
      ...world,
      lines: [lineFor('931', 'pair'), lineFor('932', 'pair')],
    });
    expect([swapped.state, swapped.writes]).toEqual(['done', []]);
    // A line without the swap (the names put back by hand): never applied twice.
    const back = planPair({ ...clean(), lines: [lineFor('931', 'pair')] });
    expect(back.state).toBe('held');
    expect(back.rows[0]?.changes).toEqual([{ field: 'repairLine', expected: 'no', now: 'yes' }]);
  });
});

describe('production: no reference — what a record is comes from its own line', () => {
  const bare = withoutReference(DEF);

  it('the repaired world reads exactly as with the reference: every unit done, every name and number', () => {
    const withRef = repaired();
    const fromLines = repaired(bare);
    expect(fromLines.records).toEqual(withRef.records);
    expect(fromLines.pair).toEqual(withRef.pair);
    expect(planRepair(fromLines)).toEqual(planRepair(withRef));
    expect(planRepair(fromLines).cycles.map((c) => c.state)).toEqual(['done', 'done', 'done']);
    expect(planPair(fromLines).state).toBe('done');
  });

  it('a cycle line is found by its unit and its last fours, a pair line by its opening', () => {
    // C5's 911 and both pair cards end in the same four digits.
    const lines = allLines();
    const { records, pair } = resolveRecords(bare, lines, new Map());
    const r911 = records.find((r) => r.car === '911');
    expect([r911?.numberBefore, r911?.numberAfter]).toEqual([
      goLiveOf('911').number,
      afterNumberOf('911'),
    ]);
    expect(pair.map((p) => [p.car, p.nameBefore, p.nameAfter])).toEqual([
      ['931', goLiveOf('931').name, goLiveOf('932').name],
      ['932', goLiveOf('932').name, goLiveOf('931').name],
    ]);
    // With no card to read, a cycle record's name and a pair record's number are not known.
    expect([r911?.name, pair[0].number]).toEqual(['', '']);
    // The cards the lines are on name them — deleted ones too.
    const cards = new Map(repairedCards().map((card) => [card.id, card]));
    const named = resolveRecords(bare, lines, cards);
    expect(named.records.find((r) => r.car === '911')?.name).toBe(goLiveOf('911').name);
    expect(named.pair[0].number).toBe(goLiveOf('931').number);
  });

  it('a record no line identifies is not known: its unit is held, nothing is written', () => {
    const world = worldOf([...cyclesCars.map(beforeCard), ...pairCards()], [], bare);
    expect(recordNumbers(world)).toEqual([]);
    const plan = planRepair(world);
    expect([plan.cycles.map((c) => c.state), plan.pair.state]).toEqual([
      ['held', 'held', 'held'],
      'held',
    ]);
    expect([...plan.cycles.flatMap((c) => c.writes), ...plan.pair.writes]).toEqual([]);
  });
});

describe('helpers', () => {
  it('a go-live photo is recognised by its name AND its byte size', () => {
    const world = clean();
    const r = syntheticRecord('901');
    const number = goLiveOf('901').number;
    expect(goLivePhotoNumber({ fileName: `${number}.jpg`, size: r.before.photoBytes }, world)).toBe(
      number,
    );
    expect(goLivePhotoNumber({ fileName: `${number}.jpg`, size: 1 }, world)).toBeNull();
    expect(
      goLivePhotoNumber({ fileName: 'scan.jpg', size: r.before.photoBytes }, world),
    ).toBeNull();
    expect(goLivePhotoNumber(null, world)).toBeNull();
  });

  it('is deterministic — the same world plans the same', () => {
    expect(planRepair(clean())).toEqual(planRepair(clean()));
  });
});
