// The 1 October accidents book — «وضيف الداتا دى بتاعت الحوادث» — read with the first import's
// rules, written after the screen was emptied, and matched only against what came after that.
//
// The book here is SYNTHETIC, written to a temp folder in the export's own shape — invented
// culprits, a deleted file, a file with no date and one dated in year 26. The real book is in the
// database and never in the repository.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import { parseAccidents, planAccidentsImport } from './accidents-import';
import { ACCIDENTS_RELOAD_FILE } from './accidents-reload';

const HERE = dirname(fileURLToPath(import.meta.url));
const code = (name: string): string => readFileSync(join(HERE, name), 'utf8');

const row = (n: number, over: Record<string, unknown> = {}) => ({
  _id: { $oid: n.toString(16).padStart(24, '0') },
  date_accident: { $date: '2025-02-01T00:00:00.000Z' },
  car_code: '193',
  culprit: 'منصور حلمى',
  statement: 'فنوس امامى',
  company_account: '',
  amount_collected: '1400',
  notes: '',
  paid: '1400',
  finsh_status_color: '1',
  deleted: 0,
  __v: 0,
  ...over,
});

describe('the 1 October book, as the step reads it', () => {
  const dir = mkdtempSync(join(tmpdir(), 'fleet-accidents-reload-'));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(
    join(dir, ACCIDENTS_RELOAD_FILE),
    JSON.stringify([
      row(1),
      row(2, {
        car_code: '194',
        culprit: 'فتحى عزمى',
        date_accident: { $date: '2025-03-04T00:00:00.000Z' },
      }),
      row(3, { deleted: 1, deleted_date: { $date: '2025-12-31T13:24:01.727Z' } }),
      row(4, { date_accident: null, culprit: 'فتحى عزمى' }),
      // Typed «26» for 2026: a year no accident happened in is no date at all.
      row(5, { date_accident: { $date: '0026-10-01T00:00:00.000Z' } }),
    ]),
  );
  const parsed = parseAccidents(JSON.parse(readFileSync(join(dir, ACCIDENTS_RELOAD_FILE), 'utf8')));
  const plan = planAccidentsImport(parsed.accidents, new Map(), new Map());
  const files = plan.vehicles.flatMap((vehicle) => vehicle.rows);

  it('lands every row — the one the old system deleted landing deleted', () => {
    expect(parsed.accidents).toHaveLength(5);
    expect(parsed.rejected).toEqual([]);
    expect(parsed.keptDeleted).toBe(1);
    expect(files).toHaveLength(5);
    expect(files.filter((file) => file.doc.isDeleted === true)).toHaveLength(1);
  });

  it('keeps the files with no readable date with none — one with none, one dated in year 26', () => {
    expect(plan.noDate).toEqual(['193: فتحى عزمى', '193: منصور حلمى']);
  });
});

describe('the step', () => {
  const step = code('accidents-reload.ts');

  it('waits for the screen to be emptied, and refuses before the claim', () => {
    const wait = step.indexOf('waitForGoLiveRuns([ACCIDENTS_CLEAR_GO_LIVE_MARK])');
    const claim = step.indexOf('claimGoLiveRun(ACCIDENTS_RELOAD_GO_LIVE_MARK');
    expect(wait).toBeGreaterThan(-1);
    expect(claim).toBeGreaterThan(wait);
  });

  it('counts as «already there» only what was written after the clearing', () => {
    expect(step).toContain('applyAccidentsImport(plan, String(admin._id), since)');
    expect(code('accidents-import.ts')).toContain(
      'fleetAccidentRepository.existingByKey(vehicle.ref, accidentKey, since)',
    );
    expect(code('../accidents/accident.repository.ts')).toContain(
      '...(since === undefined ? {} : { createdAt: { $gte: since } }),',
    );
  });
});
