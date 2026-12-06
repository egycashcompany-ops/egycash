// The repair's definition as it ran in production: keys and card facts only — no card number, no
// card name, no PIN — and the cycle algebra those keys still have to satisfy.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  REPAIR_CYCLES,
  REPAIR_DEFINITION,
  REPAIR_PAIR,
  REPAIR_RECORDS,
  recordsOf,
  repairCarsOf,
} from './number-repair-definition';

const here = dirname(fileURLToPath(import.meta.url));
const source = readFileSync(join(here, 'number-repair-definition.ts'), 'utf8');
const cents = (egp: number): number => Math.round(egp * 100);

describe('the repair definition', () => {
  it('names no card: no full number, no name, no reference — keys are a car and a last four', () => {
    expect(REPAIR_DEFINITION.reference).toBeNull();
    // No run of 12 or more digits anywhere — spaced or dashed either.
    expect(source.replace(/(?<=\d)[ -](?=\d)/gu, '')).not.toMatch(/\d{12}/u);
    // A card's name is «EGYCASH-» + a plate's digits + a chassis: none is written here.
    expect(source).not.toMatch(/EGYCASH-\S*\d/u);
    for (const r of REPAIR_RECORDS) {
      expect(Object.keys(r.before).sort(), r.car).toEqual(
        ['expiresAt', 'hasPin', 'last4', 'photoBytes'].sort(),
      );
      expect(r.before.last4, r.car).toMatch(/^\d{4}$/u);
      expect(r.after.last4, r.car).toMatch(/^\d{4}$/u);
    }
    for (const p of REPAIR_PAIR) expect(p.last4, p.car).toMatch(/^\d{4}$/u);
    expect(REPAIR_DEFINITION.numberPrefix).toMatch(/^\d{3}$/u);
    expect([REPAIR_DEFINITION.company, REPAIR_DEFINITION.key]).toEqual([
      'wataniya',
      expect.stringMatching(/^6d:\d{4}-\d{2}-\d{2}$/u),
    ]);
  });

  it('every cycle closes: each record receives what the record before it holds', () => {
    for (const cycle of REPAIR_CYCLES) {
      const rows = recordsOf(REPAIR_DEFINITION, cycle.unit);
      expect(rows.map((r) => r.car)).toEqual(cycle.cars);
      expect(rows.map((r) => r.order)).toEqual(rows.map((_, i) => i + 1));
      rows.forEach((row, i) => {
        const previous = rows[(i - 1 + rows.length) % rows.length];
        expect(row.after, row.car).toEqual(previous?.before);
        expect(row.validThruAfter, row.car).toBe(previous?.validThruBefore);
      });
      // Within a cycle a last four is held by exactly one record and received by exactly one —
      // what its lines are told apart by.
      expect(new Set(rows.map((r) => r.before.last4)).size).toBe(rows.length);
      expect(new Set(rows.map((r) => r.after.last4))).toEqual(
        new Set(rows.map((r) => r.before.last4)),
      );
    }
    expect(REPAIR_RECORDS).toHaveLength(15);
    expect(new Set(repairCarsOf(REPAIR_DEFINITION)).size).toBe(17);
    // Every go-live photo is told apart by its byte size.
    const sizes = [
      ...REPAIR_RECORDS.map((r) => r.before.photoBytes),
      ...REPAIR_PAIR.map((p) => p.photoBytes),
    ];
    expect(new Set(sizes).size).toBe(17);
  });

  it('the five records left with no PIN are cars 284, 269, 230, 256 and 251', () => {
    expect(REPAIR_RECORDS.filter((r) => !r.after.hasPin).map((r) => r.car)).toEqual([
      '284',
      '269',
      '230',
      '256',
      '251',
    ]);
    expect(REPAIR_RECORDS.filter((r) => !r.before.hasPin).map((r) => r.car)).toEqual([
      '525',
      '284',
      '269',
      '800',
      '267',
    ]);
  });

  it('the pair swaps its openings; both its numbers end in the same four digits', () => {
    const [first, second] = REPAIR_PAIR;
    expect([first.car, second.car]).toEqual(['530', '283']);
    expect([first.openingBefore, first.openingAfter]).toEqual([
      second.openingAfter,
      second.openingBefore,
    ]);
    // Its lines are told apart by the opening each moved its balance to.
    expect(first.openingAfter).not.toBe(second.openingAfter);
    for (const p of REPAIR_PAIR) {
      expect(cents(p.openingAfter) - cents(p.openingBefore)).toBe(cents(p.delta));
    }
    expect(first.last4).toBe(second.last4);
    expect(cents(first.delta)).toBe(-1_187_262);
    expect(second.statementOpening).toBe(11_430.62);
  });

  it('holds no PIN: every PIN fact is a yes/no, and the file names none', () => {
    for (const r of REPAIR_RECORDS) {
      expect(typeof r.before.hasPin).toBe('boolean');
      expect(typeof r.after.hasPin).toBe('boolean');
    }
    expect(source).not.toMatch(/password/iu);
  });
});
