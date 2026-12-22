// «تصحيح أرقام الكروت» (6d) against a real mongo — a SYNTHETIC repair of the real shape (three
// cycles of crossed Wataniya numbers and a pair whose two numbers end alike; invented cars, reserved
// test card numbers, invented names — `helpers/fuel-number-repair-synthetic.ts`):
//
//   1. the dry run: three ready cycles and a ready pair, masked numbers only, no Chill Out card;
//   2. execute: every number with its PIN, photo and expiry; names, cars and balances kept; the
//      pair's names and openings swapped; one `dataFix` line and one audit row a record. The PIN is
//      sealed for the card it is on (DB-6): it reveals the same on the card that receives the
//      number, sealed again there, whether it was sealed, still in the clear, or a kept one;
//   3. no PIN in any answer, line, audit row, log call or stored card;
//   4–7. the physical card's own data (expiry, PIN, photo) never holds a unit — it travels with the
//      number; a record changed by hand (car, number, name) holds its unit only, re-checked at
//      execution; a re-run is a no-op; a cycle fixed by hand reads done;
//   8–9. an error, or a PIN that will not open, rolls back its unit only; two executes at once apply
//      each unit once;
//   10–11. Chill Out cards, other Wataniya cards and the «S» names are never touched;
//   12. the grants; 13. the pair's lock of «مطابقة أرصدة الكروت» lifts with the repair;
//   14. the route is not read as a card id; 15. a `dataFix` line is never changed or removed;
//   16. a repaired unit stays done — and the pair's lock lifted — when its cards are moved or deleted;
//   17. production's shape: with no reference, the repaired world reads the same from its lines.
//
// The real definition holds no number and no name, so this file replaces its `REPAIR_DEFINITION`
// with the synthetic one — every reader (repository, service, reconciliation) sees that one.
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import {
  ErrorCodes,
  type FleetFuelCardDto,
  type FleetFuelCardMovementDto,
  type FleetFuelNumberRepairDto,
  type FleetFuelNumberRepairResultDto,
  type FleetFuelReconcileDto,
} from '@ecms/contracts';
import type * as RepairDefinitionModule from '../../src/modules/fleet/fuel-cards/number-repair/number-repair-definition';
import { AuditLogModel } from '../../src/platform/audit/audit.model';
import { logger } from '../../src/infrastructure/logging/logger';
import {
  FleetFuelCardModel,
  FleetFuelCardMovementModel,
  type FleetFuelCardDoc,
  type FleetFuelCardMovementDoc,
} from '../../src/modules/fleet/fuel-cards/fuel-card.model';
import { openPins, sealPins } from '../../src/modules/fleet/fuel-cards/fuel-card-pin';
import { fleetFuelCardService } from '../../src/modules/fleet/fuel-cards/fuel-card.service';
import { fleetFuelCardMovementRepository } from '../../src/modules/fleet/fuel-cards/fuel-card.repository';
import { fleetFuelNumberRepairService } from '../../src/modules/fleet/fuel-cards/number-repair/number-repair.service';
import { buildFuelSheet, type FuelSheetCell } from './helpers/fuel-sheet-workbook';
import {
  N,
  SYNTHETIC_REPAIR,
  afterNumberOf,
  goLiveOf,
  pairNameAfter,
  sNameOf,
  syntheticRecord,
} from './helpers/fuel-number-repair-synthetic';
import {
  ALL_PINS,
  CARDS,
  EXTRA_CAR,
  KEPT_PINS,
  KEPT_PIN_NUMBER,
  LEGACY_PIN_NUMBER,
  NEIGHBOURS,
  REPAIR,
  auth,
  cardByNumber,
  cardOnCar,
  data,
  failure,
  photoIdOf,
  pinOf,
  useNumberRepairWorld,
  world,
} from './helpers/fuel-number-repair-world';

vi.mock(
  '../../src/modules/fleet/fuel-cards/number-repair/number-repair-definition',
  async (importOriginal) => {
    const actual = await importOriginal<typeof RepairDefinitionModule>();
    const synthetic = await import('./helpers/fuel-number-repair-synthetic');
    return { ...actual, REPAIR_DEFINITION: synthetic.SYNTHETIC_REPAIR };
  },
);

useNumberRepairWorld('number-repair');
const { tokens } = world;
const DEF = SYNTHETIC_REPAIR;

const dryRun = async (token = tokens.viewer): Promise<FleetFuelNumberRepairDto> => {
  const res = await request(world.app)
    .get(REPAIR)
    .set(...auth(token));
  expect(res.status, res.text).toBe(200);
  return data<FleetFuelNumberRepairDto>(res);
};
const execute = (units: string[], token = tokens.executor, body: Record<string, unknown> = {}) =>
  request(world.app)
    .post(`${REPAIR}/execute`)
    .set(...auth(token))
    .send({ reviewed: true, units, ...body });
const executeOk = async (units: string[]): Promise<FleetFuelNumberRepairResultDto> => {
  const res = await execute(units);
  expect(res.status, res.text).toBe(200);
  return data<FleetFuelNumberRepairResultDto>(res);
};
const ALL = ['C4', 'C5', 'C6', 'pair'];
const RECORDS = DEF.records.length + DEF.pair.length;
const dataFixLines = () =>
  FleetFuelCardMovementModel.find({ kind: 'dataFix' }).lean<FleetFuelCardMovementDoc[]>().exec();
const allCards = () =>
  FleetFuelCardModel.find({}).sort({ number: 1 }).lean<FleetFuelCardDoc[]>().exec();
/** A card as stored, but for the time it was last touched. */
const strip = (doc: FleetFuelCardDoc): unknown =>
  JSON.parse(JSON.stringify({ ...doc, updatedAt: null })) as unknown;
/** The PIN a holder of the reveal grant is shown for a card — opened, whatever form it is in. */
const pinOn = (card: FleetFuelCardDoc): Promise<string | null> =>
  fleetFuelCardService.reveal(String(card._id));
/** The stored form every write of this release leaves: sealed or none, never in the clear. */
const expectSealed = (card: FleetFuelCardDoc, hasPin: boolean, label: string): void => {
  expect(card.password, label).toBeNull();
  if (hasPin) expect(card.passwordRef, label).toMatchObject({ provider: 'platformCrypto' });
  else expect(card.passwordRef, label).toBeNull();
};
const unitCars = (unit: string) => DEF.records.filter((r) => r.unit === unit).map((r) => r.car);
const patchCard = async (car: string, body: Record<string, unknown>) => {
  const card = await cardOnCar(car);
  const res = await request(world.app)
    .patch(`${CARDS}/${String(card._id)}`)
    .set(...auth(tokens.boss))
    .send({ ...body, version: card.__v });
  expect(res.status, res.text).toBe(200);
};
const leaks = (text: string): string[] => ALL_PINS.filter((pin) => text.includes(pin));
/** Every full card number of the world — the dry run shows last fours only. */
const FULL_NUMBERS: string[] = Object.values(N);

describe('1 · the dry run', () => {
  it('three ready cycles and a ready pair — masked numbers only, no Chill Out card', async () => {
    const dto = await dryRun();
    expect([dto.state, dto.company, dto.key]).toEqual(['pending', 'wataniya', DEF.key]);
    expect(dto.counts).toEqual({
      records: 12,
      crossed: 10,
      pair: 2,
      ready: 12,
      held: 0,
      done: 0,
    });
    expect(dto.readyUnits).toEqual(ALL);
    expect(dto.cycles.map((c) => [c.unit, c.n, c.state, c.cars])).toEqual([
      ['C4', 1, 'ready', ['901', '902', '903']],
      ['C5', 2, 'ready', ['911', '912', '913', '914']],
      ['C6', 3, 'ready', ['921', '922', '923']],
    ]);
    expect(dto.pair.state).toBe('ready');
    expect(dto.noPinAfterCars).toEqual(['913', '914', '923']);
    const c4 = dto.cycles[0];
    expect(c4?.heldLast4).toEqual(['0001', '0002', '0003']);
    expect(c4?.rows[0]).toMatchObject({
      car: '901',
      name: goLiveOf('901').name,
      state: 'ok',
      numberPrefix: '548',
      numberBeforeLast4: '0001',
      numberAfterLast4: '0003',
      afterIsNowOnCar: '903',
      beforeGoesToCar: '902',
      chassisTypo: true,
      balance: 3049.73,
      topUpsMore: 0,
      changes: [],
      log: null,
    });
    expect(c4?.rows[0]?.topUps.map((t) => t.amount)).toEqual([500, 750]);
    // The photo of the right number is on the record of car 903 today. Its thumbnail is a Files
    // entity only — this world's go-live photos have none yet.
    const car903 = await cardOnCar('903');
    expect(c4?.rows[0]?.photoAfter).toMatchObject({
      cardId: String(car903._id),
      thumb: false,
      embossedName: goLiveOf('901').name,
      stickerCar: '901',
      last4: '0003',
    });
    // The card it holds today is the next record's: that name, that car on the sticker.
    expect(c4?.rows[0]?.photoBefore).toMatchObject({
      embossedName: goLiveOf('902').name,
      stickerCar: '902',
      last4: '0001',
    });
    expect(dto.pair.rows.map((r) => [r.car, r.nameAfter, r.delta, r.balanceAfter])).toEqual([
      ['931', pairNameAfter('931'), -3750.5, 1250],
      ['932', pairNameAfter('932'), 3750.5, 5000.5],
    ]);
    expect(dto.pair.rows[1]).toMatchObject({ statementOpening: 4800.25, numberLast4: '0004' });
    expect(dto.pair.rows.map((r) => r.photo.embossedName)).toEqual([
      pairNameAfter('931'),
      pairNameAfter('932'),
    ]);
    expect(dto.pair.sheetAdjustments).toEqual([]);

    const json = JSON.stringify(dto);
    expect(FULL_NUMBERS.filter((number) => json.includes(number))).toEqual([]);
    expect(json).not.toMatch(/EGYCASHTCS|S000913|S000922/u);
    expect(leaks(json)).toEqual([]);
  });
});

describe('2–3 · execute, and no PIN anywhere', () => {
  it('moves number, PIN, photo and expiry together; keeps name, car, balance; swaps the pair', async () => {
    const before = new Map((await allCards()).map((c) => [c.number, c]));
    const pinBefore = new Map<string, string | null>();
    for (const card of before.values()) pinBefore.set(card.number, await pinOn(card));
    // One of the numbers that move has its PIN still in the clear; another keeps two earlier ones.
    expect(before.get(LEGACY_PIN_NUMBER)).toMatchObject({
      password: pinOf(LEGACY_PIN_NUMBER),
      passwordRef: null,
    });
    expect(before.get(KEPT_PIN_NUMBER)?.passwordKeptRefs).toHaveLength(KEPT_PINS.length);
    const spies = (['trace', 'debug', 'info', 'warn', 'error', 'fatal'] as const).map((level) =>
      vi.spyOn(logger, level),
    );
    const result = await executeOk(ALL);
    const logged = spies.flatMap((spy) => spy.mock.calls);
    spies.forEach((spy) => spy.mockRestore());
    expect([result.executed, result.alreadyDone, result.held, result.notRequested]).toEqual([
      ALL,
      [],
      [],
      [],
    ]);
    expect(result.repair.state).toBe('done');
    expect(result.repair.counts.done).toBe(RECORDS);

    for (const record of DEF.records) {
      const card = await cardOnCar(record.car);
      const after = afterNumberOf(record.car);
      const held = before.get(after) as FleetFuelCardDoc;
      const was = before.get(goLiveOf(record.car).number) as FleetFuelCardDoc;
      expect(card.number, record.car).toBe(after);
      // The PIN that was stored with that number — or none (the three) — sealed for this card: the
      // ref of the card it came from would not open here.
      const pin = await pinOn(card);
      expect(pin, record.car).toBe(pinBefore.get(after));
      expect(pin, record.car).toBe(record.after.hasPin ? pinOf(after) : null);
      expectSealed(card, record.after.hasPin, record.car);
      if (record.after.hasPin) expect(card.passwordRef).not.toEqual(held.passwordRef);
      // The kept PINs are the number's too: they go where it goes, in order, and are left nowhere
      // else.
      expect((await openPins(card)).kept, record.car).toEqual(
        after === KEPT_PIN_NUMBER ? KEPT_PINS : [],
      );
      expect(String(card.image?.fileId), record.car).toBe(String(photoIdOf.get(after)));
      expect(card.image?.fileName).toBe(`${after}.jpg`);
      expect(card.expiresAt?.toISOString().slice(0, 10)).toBe(record.after.expiresAt);
      // Kept: the record's own name, car, balance, id.
      expect([card.name, String(card.vehicleId), card.balance, String(card._id)]).toEqual([
        goLiveOf(record.car).name,
        String(was.vehicleId),
        was.balance,
        String(was._id),
      ]);
    }
    for (const pair of DEF.pair) {
      const card = await cardOnCar(pair.car);
      const was = before.get(goLiveOf(pair.car).number) as FleetFuelCardDoc;
      expect([card.number, card.name, await pinOn(card), card.balance]).toEqual([
        goLiveOf(pair.car).number,
        pairNameAfter(pair.car),
        pinBefore.get(goLiveOf(pair.car).number),
        Math.round((was.balance + pair.delta) * 100) / 100,
      ]);
      expect(await pinOn(card)).toBe(pinOf(goLiveOf(pair.car).number));
      // Its number stays, so its sealed PIN is not even written again.
      expect(card.passwordRef).toEqual(was.passwordRef);
    }
    expect(await FleetFuelCardModel.countDocuments({ number: /^6d-tmp-/u })).toBe(0);

    const lines = await dataFixLines();
    expect(lines).toHaveLength(RECORDS);
    const line901 = lines.find((l) => l.repair?.numberAfter === afterNumberOf('901'));
    expect(line901?.repair).toMatchObject({
      key: DEF.key,
      unit: 'C4',
      kind: 'number',
      numberBefore: goLiveOf('901').number,
      pinMoved: true,
      photoMoved: true,
    });
    expect(line901?.amount).toBe(0);
    const line913 = lines.find((l) => l.repair?.numberAfter === afterNumberOf('913'));
    expect(line913?.repair?.pinMoved).toBe(false);
    const pairLines = lines.filter((l) => l.repair?.unit === 'pair');
    expect(pairLines.map((l) => [l.amount, l.repair?.kind])).toEqual(
      expect.arrayContaining([
        [-3750.5, 'nameSwap'],
        [3750.5, 'nameSwap'],
      ]),
    );

    // The card log shows it — last fours only.
    const car901 = await cardOnCar('901');
    const log = await request(world.app)
      .get(`${CARDS}/movements`)
      .query({ cardId: String(car901._id) })
      .set(...auth(tokens.viewer));
    const repairLine = data<FleetFuelCardMovementDto[]>(log).find((l) => l.kind === 'dataFix');
    expect(repairLine?.repair).toEqual({
      key: DEF.key,
      unit: 'C4',
      kind: 'number',
      numberBeforeLast4: '0001',
      numberAfterLast4: '0003',
      pinMoved: true,
      photoMoved: true,
      expiryBefore: syntheticRecord('901').before.expiresAt,
      expiryAfter: syntheticRecord('901').after.expiresAt,
      nameBefore: null,
      nameAfter: null,
      openingBefore: null,
      openingAfter: null,
    });

    const audits = await AuditLogModel.find({
      'entityRef.entityType': 'fuelCard',
      'changes.field': 'dataFix',
    })
      .lean()
      .exec();
    expect(audits).toHaveLength(RECORDS);
    expect(new Set(audits.map((a) => a.action))).toEqual(new Set(['correct']));

    // 3 — no PIN in any answer, line, audit row, card DTO, log call or stored card.
    const stored = await allCards();
    expect(leaks(JSON.stringify(stored))).toEqual([]);
    const texts: string[] = [JSON.stringify(result), JSON.stringify(lines), JSON.stringify(audits)];
    for (const card of stored) {
      const dto = await request(world.app)
        .get(`${CARDS}/${String(card._id)}`)
        .set(...auth(tokens.viewer));
      texts.push(JSON.stringify(data<FleetFuelCardDto>(dto)));
      const movements = await request(world.app)
        .get(`${CARDS}/movements`)
        .query({ cardId: String(card._id) })
        .set(...auth(tokens.viewer));
      texts.push(movements.text);
    }
    texts.push(JSON.stringify(logged));
    expect(texts.flatMap(leaks)).toEqual([]);
    // Nor a sealed one, anywhere but on the card.
    expect(texts.join('\n')).not.toMatch(/passwordRef|passwordKeptRefs|ciphertext|wrappedKey/u);
  });
});

describe('4–7 · a changed record, re-checked; idempotent; fixed by hand', () => {
  it('4a · a renewed expiry and a PIN typed on a card do not hold its cycle — they travel with the number', async () => {
    // 914 receives a number with no PIN stored; the card holding that number today is 913's
    // record (the one before it in the chain). The clerk types the PIN from the card screen and the
    // renewed expiry on it — before «تنفيذ التصحيح».
    expect(syntheticRecord('914').after.hasPin).toBe(false);
    const holder = await cardOnCar('913');
    expect(holder.number).toBe(afterNumberOf('914'));
    const typed = 'P-typed-913x';
    await patchCard('913', { expiresAt: '2030-06-30', password: typed });
    const dto = await dryRun();
    expect(dto.readyUnits).toEqual(ALL);
    const row914 = dto.cycles[1]?.rows.find((r) => r.car === '914');
    expect([row914?.state, row914?.changes, row914?.pinAfter, row914?.expiryAfter]).toEqual([
      'ok',
      [],
      true,
      '2030-06-30',
    ]);
    expect(dto.noPinAfterCars).toEqual(['913', '923']);

    const result = await executeOk(ALL);
    expect([result.executed, result.held]).toEqual([ALL, []]);
    const card914 = await cardOnCar('914');
    expect([
      card914.number,
      await pinOn(card914),
      card914.expiresAt?.toISOString().slice(0, 10),
      card914.name,
    ]).toEqual([afterNumberOf('914'), typed, '2030-06-30', goLiveOf('914').name]);
    expectSealed(card914, true, '914');
    expect(JSON.stringify(await allCards())).not.toContain(typed);
    const line = (await dataFixLines()).find((l) => String(l.cardId) === String(card914._id));
    expect([
      line?.repair?.pinMoved,
      line?.repair?.expiryBefore?.toISOString().slice(0, 10),
      line?.repair?.expiryAfter?.toISOString().slice(0, 10),
    ]).toEqual([true, syntheticRecord('914').before.expiresAt, '2030-06-30']);
    expect(JSON.stringify(result)).not.toContain(typed);
  });

  it('4b · a name edited on 914 holds C5 only; restored, C5 runs alone', async () => {
    await patchCard('914', { name: 'EGYCASH-CHANGED-BY-HAND' });
    const dto = await dryRun();
    const c5 = dto.cycles[1];
    expect(dto.cycles.map((c) => c.state)).toEqual(['ready', 'held', 'ready']);
    expect(dto.readyUnits).toEqual(['C4', 'C6', 'pair']);
    expect(dto.counts).toMatchObject({ ready: 8, held: 4, done: 0 });
    expect(c5?.rows.map((r) => r.state)).toEqual(['held', 'held', 'held', 'changed']);
    expect(c5?.rows[3]?.changes).toEqual([
      {
        field: 'name',
        expected: goLiveOf('914').name,
        now: 'EGYCASH-CHANGED-BY-HAND',
        at: expect.any(String),
        byName: 'منى حسن',
      },
    ]);
    expect(dto.noPinAfterCars).toEqual(['923']);

    const c5Before = await Promise.all(unitCars('C5').map((car) => cardOnCar(car)));
    const result = await executeOk(ALL);
    expect([result.executed, result.held]).toEqual([['C4', 'C6', 'pair'], ['C5']]);
    const c5After = await Promise.all(unitCars('C5').map((car) => cardOnCar(car)));
    expect(c5After.map(strip)).toEqual(c5Before.map(strip));
    expect(result.repair.state).toBe('partial');

    await patchCard('914', { name: goLiveOf('914').name });
    expect((await dryRun()).readyUnits).toEqual(['C5']);
    const rest = await executeOk(['C5']);
    expect([rest.executed, rest.repair.state]).toEqual([['C5'], 'done']);
    expect((await cardOnCar('914')).number).toBe(afterNumberOf('914'));
  });

  it('5 · a record changed after the review is held at execution', async () => {
    expect((await dryRun()).readyUnits).toEqual(ALL);
    await patchCard('922', { name: 'EGYCASH-CHANGED-BY-HAND' });
    const result = await executeOk(ALL);
    expect([result.executed, result.held]).toEqual([['C4', 'C5', 'pair'], ['C6']]);
    expect((await cardOnCar('921')).number).toBe(goLiveOf('921').number);
  });

  it('6 · a second execute writes nothing', async () => {
    await executeOk(ALL);
    const cards = (await allCards()).map(strip);
    const lines = await FleetFuelCardMovementModel.countDocuments({});
    const audits = await AuditLogModel.countDocuments({});
    const again = await executeOk(ALL);
    expect([again.executed, again.alreadyDone]).toEqual([[], ALL]);
    expect((await allCards()).map(strip)).toEqual(cards);
    expect(await FleetFuelCardMovementModel.countDocuments({})).toBe(lines);
    expect(await AuditLogModel.countDocuments({})).toBe(audits);
  });

  it('7 · a cycle fixed by hand reads done; execute writes nothing for it', async () => {
    // C4 swapped to the «after» state directly, number, PIN, photo and expiry together.
    const c4 = DEF.records.filter((r) => r.unit === 'C4');
    const docs = new Map(
      await Promise.all(c4.map(async (r) => [r.car, await cardOnCar(r.car)] as const)),
    );
    for (const r of c4) {
      await FleetFuelCardModel.updateOne(
        { _id: docs.get(r.car)?._id as FleetFuelCardDoc['_id'] },
        { $set: { number: `tmp-${r.car}` } },
      ).exec();
    }
    for (const r of c4) {
      const donor = [...docs.values()].find(
        (d) => d.number === afterNumberOf(r.car),
      ) as FleetFuelCardDoc;
      await FleetFuelCardModel.updateOne(
        { _id: docs.get(r.car)?._id as FleetFuelCardDoc['_id'] },
        {
          $set: {
            number: afterNumberOf(r.car),
            ...(await sealPins(String(docs.get(r.car)?._id), await openPins(donor))),
            image: donor.image,
            expiresAt: donor.expiresAt,
          },
        },
      ).exec();
    }
    const dto = await dryRun();
    expect(dto.cycles[0]?.state).toBe('done');
    expect(dto.readyUnits).toEqual(['C5', 'C6', 'pair']);
    const result = await executeOk(ALL);
    expect([result.executed, result.alreadyDone]).toEqual([['C5', 'C6', 'pair'], ['C4']]);
    const lines = await dataFixLines();
    expect(lines.filter((l) => l.repair?.unit === 'C4')).toEqual([]);
    expect(lines).toHaveLength(RECORDS - c4.length);
  });
});

describe('8–9 · rollback, and two executes at once', () => {
  it('8 · an error inside C5 rolls back C5 only; C4 stays; a re-run completes', async () => {
    const before = new Map((await allCards()).map((c) => [String(c._id), strip(c)]));
    const create = fleetFuelCardMovementRepository.create.bind(fleetFuelCardMovementRepository);
    let calls = 0;
    const spy = vi
      .spyOn(fleetFuelCardMovementRepository, 'create')
      .mockImplementation(async (...args) => {
        calls += 1;
        // C4 writes three lines; the third line of C5 fails.
        if (calls === 3 + 3) throw new Error('disk on fire');
        return create(...args);
      });
    const failed = await execute(ALL);
    spy.mockRestore();
    expect([failed.status, failure(failed).code]).toEqual([500, ErrorCodes.INTERNAL]);
    expect(failed.text).not.toContain('disk on fire');
    for (const car of unitCars('C4')) {
      expect((await cardOnCar(car)).number).toBe(afterNumberOf(car));
    }
    for (const car of [...unitCars('C5'), ...unitCars('C6'), '931', '932']) {
      const card = await cardOnCar(car);
      expect(strip(card), car).toEqual(before.get(String(card._id)));
    }
    expect((await dataFixLines()).map((l) => l.repair?.unit)).toEqual(['C4', 'C4', 'C4']);
    const rerun = await executeOk(ALL);
    expect([rerun.executed, rerun.alreadyDone, rerun.repair.state]).toEqual([
      ['C5', 'C6', 'pair'],
      ['C4'],
      'done',
    ]);
  });

  it('8b · a PIN that will not open rolls back its unit; typed again on the card, a re-run completes', async () => {
    // 911's record holds the number another record of its cycle is to receive. Its ref is replaced
    // by another card's, which does not open there.
    const holder = await cardOnCar('911');
    const receiver = DEF.records.find((r) => afterNumberOf(r.car) === holder.number);
    expect(receiver?.unit).toBe('C5');
    const foreign = (await cardOnCar('914')).passwordRef;
    await FleetFuelCardModel.updateOne(
      { _id: holder._id },
      { $set: { passwordRef: foreign } },
    ).exec();
    const c5Before = (await Promise.all(unitCars('C5').map((car) => cardOnCar(car)))).map(strip);
    const errors = vi.spyOn(logger, 'error');
    const failed = await execute(ALL);
    const logged = JSON.stringify(errors.mock.calls.map(([fields]) => fields as object));
    errors.mockRestore();
    expect([failed.status, failure(failed).code]).toEqual([500, ErrorCodes.INTERNAL]);
    // Which card, on which key, and nothing of the PIN or of the ref.
    expect(logged).toContain(String(holder._id));
    for (const text of [failed.text, logged]) {
      expect(leaks(text)).toEqual([]);
      expect(text).not.toMatch(/ciphertext|wrappedKey/u);
    }
    for (const car of unitCars('C4')) {
      expect((await cardOnCar(car)).number).toBe(afterNumberOf(car));
    }
    const c5After = await Promise.all(unitCars('C5').map((car) => cardOnCar(car)));
    expect(c5After.map(strip)).toEqual(c5Before);

    const typed = 'P-typed-911x';
    await patchCard('911', { password: typed });
    const rerun = await executeOk(ALL);
    expect([rerun.executed, rerun.alreadyDone]).toEqual([['C5', 'C6', 'pair'], ['C4']]);
    expect(await pinOn(await cardOnCar(receiver?.car ?? ''))).toBe(typed);
  });

  it('9 · two executes at once apply each unit once', async () => {
    const [a, b] = await Promise.all([execute(ALL), execute(ALL)]);
    expect([a.status, b.status], `${a.text} ${b.text}`).toEqual([200, 200]);
    const ra = data<FleetFuelNumberRepairResultDto>(a);
    const rb = data<FleetFuelNumberRepairResultDto>(b);
    expect([...ra.executed, ...rb.executed].sort()).toEqual([...ALL].sort());
    expect([...ra.alreadyDone, ...rb.alreadyDone].sort()).toEqual([...ALL].sort());
    expect(await dataFixLines()).toHaveLength(RECORDS);
    for (const r of DEF.records) {
      expect((await cardOnCar(r.car)).number).toBe(afterNumberOf(r.car));
    }
    expect((await cardOnCar('931')).balance).toBe(1250);
  });
});

describe('10–11 · company scoping, exact names', () => {
  it('10 · Chill Out cards and every other Wataniya card are untouched', async () => {
    const strangers = async () =>
      Promise.all(
        Object.values(NEIGHBOURS).map(async (number) => strip(await cardByNumber(number))),
      );
    const before = await strangers();
    await executeOk(ALL);
    expect(await strangers()).toEqual(before);
    expect((await cardOnCar('921', 'chillout')).number).toBe(NEIGHBOURS.chill921);
    // The Chill Out card whose number ends like 912's is not 912's record.
    expect(NEIGHBOURS.chill941.slice(-4)).toBe(syntheticRecord('912').before.last4);
  });

  it('11 · a name with an «S» is another name — the cycle is held; the travel cards untouched', async () => {
    await patchCard('913', { name: sNameOf('913') });
    const dto = await dryRun();
    expect(dto.cycles[1]?.state).toBe('held');
    expect(dto.cycles[1]?.rows[2]?.changes.map((c) => [c.field, c.now])).toEqual([
      ['name', sNameOf('913')],
    ]);
    const travel = strip(await cardByNumber(NEIGHBOURS.travelS913));
    const result = await executeOk(ALL);
    expect(result.held).toEqual(['C5']);
    expect(strip(await cardByNumber(NEIGHBOURS.travelS913))).toEqual(travel);
  });
});

describe('12 · the grants', () => {
  it('reads with the cards’ view grant; executes with edit AND approve only', async () => {
    const get = await request(world.app)
      .get(REPAIR)
      .set(...auth(tokens.stranger));
    expect(get.status).toBe(403);
    for (const token of [tokens.viewer, tokens.editor, tokens.approver]) {
      expect((await execute(ALL, token)).status).toBe(403);
    }
    expect(await dataFixLines()).toEqual([]);
    for (const body of [
      { reviewed: false, units: ALL },
      { units: ALL },
      { reviewed: true, units: ['C4', 'C4'] },
      { reviewed: true, units: [] },
    ]) {
      const res = await request(world.app)
        .post(`${REPAIR}/execute`)
        .set(...auth(tokens.executor))
        .send(body);
      expect(res.status, JSON.stringify(body)).toBe(400);
    }
    const one = await executeOk(['C6']);
    expect([one.executed, one.notRequested]).toEqual([['C6'], ['C4', 'C5', 'pair']]);
    expect((await cardOnCar('901')).number).toBe(goLiveOf('901').number);
  });
});

describe('13 · the pair’s lock of «مطابقة أرصدة الكروت» lifts with the repair', () => {
  const HEADER: FuelSheetCell[] = ['Card Number', 'Card Name', 'Card Balance', 'كود'];
  const MASKED = `548**********${DEF.pair[0].last4}`;
  const readSheet = async (rows: FuelSheetCell[][]): Promise<FleetFuelReconcileDto> => {
    const file = await buildFuelSheet({ rows: [HEADER, ...rows] });
    const res = await request(world.app)
      .post(`${CARDS}/reconcile`)
      .set(...auth(tokens.boss))
      .field('company', 'wataniya')
      .attach('file', file, 'وطنية.xlsx');
    expect(res.status, res.text).toBe(200);
    return data<FleetFuelReconcileDto>(res);
  };
  const decide = (id: string, decision: 'apply' | 'reject', cardIds: string[]) =>
    request(world.app)
      .post(`${CARDS}/reconcile/${id}/decisions`)
      .set(...auth(tokens.boss))
      .send({ decision, cardIds });
  const lineOf = (dto: FleetFuelReconcileDto, cardId: string) =>
    [...dto.differs, ...dto.equal].find((line) => line.card.id === cardId);

  it('before: links and ✓ held; after: a new sheet decides them; the old one stays held', async () => {
    const c931 = await cardOnCar('931');
    const c932 = await cardOnCar('932');
    // The statement by the names embossed on the cards — each name sits on the other record now.
    const rows: FuelSheetCell[][] = [
      [MASKED, pairNameAfter('931'), 1400, '931'],
      [MASKED, pairNameAfter('932'), 4800.25, '932'],
    ];
    const old = await readSheet(rows);
    expect(lineOf(old, String(c932._id))?.inRepair).toBe(true);
    expect(lineOf(old, String(c931._id))?.inRepair).toBe(true);
    expect(old.links.map((l) => l.inRepair)).toEqual([true, true]);
    const movements = await FleetFuelCardMovementModel.countDocuments({});
    const held = await decide(old.id, 'apply', [String(c932._id)]);
    expect([held.status, failure(held).code, failure(held).details]).toEqual([
      409,
      ErrorCodes.FLEET_FUEL_RECONCILE_IN_REPAIR,
      [{ field: 'cardIds', code: 'IN_REPAIR', message: String(c932._id) }],
    ]);
    expect(await FleetFuelCardMovementModel.countDocuments({})).toBe(movements);
    expect((await decide(old.id, 'reject', [String(c931._id)])).status).toBe(200);

    expect((await executeOk(['pair'])).executed).toEqual(['pair']);

    const fresh = await readSheet([
      [MASKED, pairNameAfter('931'), 1400, '931'],
      [MASKED, pairNameAfter('932'), 4800.25, 'R6D-NOWHERE'],
    ]);
    expect(lineOf(fresh, String(c931._id))?.inRepair).toBe(false);
    expect(lineOf(fresh, String(c932._id))?.inRepair).toBe(false);
    const applied = await decide(fresh.id, 'apply', [String(c931._id), String(c932._id)]);
    expect(applied.status, applied.text).toBe(200);
    expect([(await cardOnCar('931')).balance, (await cardOnCar('932')).balance]).toEqual([
      1400, 4800.25,
    ]);
    // The old session's ✓ stays refused — its name match was the other card's.
    const stale = await decide(old.id, 'apply', [String(c932._id)]);
    expect([stale.status, failure(stale).code]).toEqual([
      409,
      ErrorCodes.FLEET_FUEL_RECONCILE_IN_REPAIR,
    ]);
  });

  it('16 · repaired, then cards moved and deleted: every unit stays done, the lock stays lifted', async () => {
    expect((await executeOk(ALL)).repair.state).toBe('done');
    const c931 = await cardOnCar('931');
    const c932 = await cardOnCar('932');
    // Car 932's card moves to car 941 (an ordinary edit); car 902's card is deleted (the car
    // left the fleet); car 903's card goes to no car, under a label.
    await patchCard('932', { vehicleId: String(world.vehicles.get(EXTRA_CAR)) });
    const c902 = await cardOnCar('902');
    await FleetFuelCardModel.updateOne({ _id: c902._id }, { $set: { isDeleted: true } }).exec();
    await patchCard('903', { vehicleId: null, label: 'سفر 9' });

    expect(await fleetFuelNumberRepairService.pairNumbersInRepair()).toEqual([]);
    const dto = await dryRun();
    expect([dto.state, dto.readyUnits, dto.cycles.map((c) => c.state), dto.pair.state]).toEqual([
      'done',
      [],
      ['done', 'done', 'done'],
      'done',
    ]);
    const rows = [...dto.cycles.flatMap((c) => c.rows), ...dto.pair.rows];
    expect(rows.every((r) => r.state === 'done' && r.changes.length === 0 && r.log !== null)).toBe(
      true,
    );
    // The pair row of car 932 still shows its own card — the one now on car 941.
    expect(dto.pair.rows[1]?.cardId).toBe(String(c932._id));

    const fresh = await readSheet([
      [MASKED, pairNameAfter('931'), 1400, '931'],
      [MASKED, pairNameAfter('932'), 4800.25, EXTRA_CAR],
    ]);
    expect(lineOf(fresh, String(c931._id))?.inRepair).toBe(false);
    expect(lineOf(fresh, String(c932._id))?.inRepair).toBe(false);
    const applied = await decide(fresh.id, 'apply', [String(c931._id)]);
    expect(applied.status, applied.text).toBe(200);
  });
});

describe('14–15 · the route, and the line', () => {
  it('14 · GET /fleet/fuel-cards/number-repair is the dry run, not a card id', async () => {
    const res = await request(world.app)
      .get(REPAIR)
      .set(...auth(tokens.viewer));
    expect([res.status, res.headers['cache-control']]).toEqual([200, 'private, no-store']);
  });

  it('15 · a dataFix line is never changed or removed', async () => {
    await executeOk(['C4']);
    const [line] = await dataFixLines();
    const id = String(line?._id);
    const patch = await request(world.app)
      .patch(`${CARDS}/movements/${id}`)
      .set(...auth(tokens.boss))
      .send({ amount: 10 });
    const remove = await request(world.app)
      .delete(`${CARDS}/movements/${id}`)
      .set(...auth(tokens.boss));
    expect([patch.status, remove.status]).toEqual([400, 400]);
    const after = await FleetFuelCardMovementModel.findById(id).lean<FleetFuelCardMovementDoc>();
    expect([after?.amount, after?.isDeleted]).toEqual([0, false]);
  });
});

describe('17 · production’s shape — no reference: what each record is comes from its lines', () => {
  it('the repaired world reads the same with no reference; a unit that never ran is held', async () => {
    // Production holds no card number and no name: the repair ran, its lines are the record.
    expect((await executeOk(['C4', 'C5', 'pair'])).executed).toEqual(['C4', 'C5', 'pair']);
    const withReference = await dryRun();
    const reference = DEF.reference;
    DEF.reference = null;
    try {
      const fromLines = await dryRun();
      const stable = (dto: FleetFuelNumberRepairDto) => ({ ...dto, readAt: null });
      // C4, C5 and the pair: every name, last four, photo, balance and log line as before.
      expect(stable(fromLines).cycles.slice(0, 2)).toEqual(
        stable(withReference).cycles.slice(0, 2),
      );
      expect(fromLines.pair).toEqual(withReference.pair);
      expect([fromLines.cycles.map((c) => c.state), fromLines.pair.state]).toEqual([
        ['done', 'done', 'held'],
        'done',
      ]);
      // C6 never ran: with no reference nothing says what its cards are — held, never written.
      expect(fromLines.readyUnits).toEqual([]);
      const before = await Promise.all(unitCars('C6').map((car) => cardOnCar(car)));
      const result = await executeOk(['C6']);
      expect([result.executed, result.held]).toEqual([[], ['C6']]);
      const after = await Promise.all(unitCars('C6').map((car) => cardOnCar(car)));
      expect(after.map(strip)).toEqual(before.map(strip));
      expect(await fleetFuelNumberRepairService.pairNumbersInRepair()).toEqual([]);
    } finally {
      DEF.reference = reference;
    }
  });
});
