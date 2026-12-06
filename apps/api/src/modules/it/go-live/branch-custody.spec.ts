// The branches' custody reached the company by DEPLOYING — once: the run row is done in production.
// Its file held the company's serials and tags, so it is not in the repository any more and
// neither process starts the step (a build carries no data, and an empty database gets none). What
// stays is held here: the steps it waits for, how it writes, and the file's shape after the owner's
// review (five sheets, «كل فرع فى فرعه»; «انقلهم لفرع الملف»; «لو مفيش تاجات فخلاص متضيفهمش»;
// «طابعتين مختلفتين»; «أكمّل الناقص بس») on a SYNTHETIC file of `TEST-` labels. The planner is
// `branch-custody-import.spec.ts`; the writing itself is proved against a real mongo in
// `tests/integration/it-go-live-branch-custody.spec.ts`.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { IT_AIO_OCTOBER_MARK } from './aio-october';
import { IT_ASSET_SPECS_MARK } from './asset-specs';
import {
  BranchCustodyFileSchema,
  parseBranchCustody,
  type CustodyRow,
} from './branch-custody-import';
import {
  BRANCH_CUSTODY_AFTER,
  IT_BRANCH_CUSTODY_MARK,
  resolveBranchCustodyFile,
} from './branch-custody';
import { IT_INVENTORY_MARK } from './inventory';

const HERE = dirname(fileURLToPath(import.meta.url));
const API_ROOT = join(HERE, '..', '..', '..', '..');

/** Source with comments removed: a call commented out must not keep the guard green. */
const code = (path: string): string =>
  readFileSync(join(API_ROOT, path), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');

describe('the branches’ custody was added by the deploy — once, and is not any more', () => {
  it.each(['src/server.ts', 'src/worker.ts'])('%s does not start it', (file) => {
    // Not even imported: the step is dormant, callable only by a test that hands it lines.
    expect(code(file)).not.toContain('startItBranchCustodyGoLive');
  });

  it('finds no file in this tree — the data is not in the build', () => {
    expect(resolveBranchCustodyFile()).toBeNull();
  });

  it('runs once per version of the file', () => {
    expect(IT_BRANCH_CUSTODY_MARK).toBe('go-live:it-branch-custody-2026-11:v1');
    expect(IT_BRANCH_CUSTODY_MARK).toMatch(/:v\d+$/u);
  });

  it('waits for the inventory, the October all-in-ones and the specifications', () => {
    expect([...BRANCH_CUSTODY_AFTER]).toEqual([
      IT_INVENTORY_MARK,
      IT_AIO_OCTOBER_MARK,
      IT_ASSET_SPECS_MARK,
    ]);
    const source = code('src/modules/it/go-live/branch-custody.ts');
    expect(source).toContain('for (const mark of BRANCH_CUSTODY_AFTER)');
    expect(source).toContain('isItGoLiveRunDone(mark)');
  });

  it('writes each device only as it was read — and moves one only while it is in stock', () => {
    const source = code('src/modules/it/go-live/branch-custody.ts');
    expect(source).toContain('...versionOf(row)');
    expect(source).toContain('$inc: { __v: 1 }');
    expect(source).toContain("{ status: 'inStock', currentAssignmentId: null }");
    expect(source).toContain('result.matchedCount !== 1');
  });

  // A location names a place inside the branch the device has left: the move's own write clears it.
  it('clears a moved device’s place in the branch it left, in the write that moves it', () => {
    const source = code('src/modules/it/go-live/branch-custody.ts');
    expect(source).toContain('{ branchId: new Types.ObjectId(move.toBranchId), location: null }');
    expect(source).toContain('location: 1,');
    expect(source).toContain('transferredHistoryNote(decision.row, decision.move.location)');
    expect(source).toContain("{ field: 'location', old: decision.move.location, new: null }");
  });
});

describe('a file in the reviewed shape — SYNTHETIC', () => {
  // Invented lines with `TEST-` labels: one of each decision the review made, on five sheets.
  const at = (branch: CustodyRow['branch'], row: number) => ({
    sheet: `عهدة فرع ${branch}`,
    row,
    branch,
    kind: 'شاشة',
  });
  const found = { specs: { memory: '8 GB' }, accessories: ['كابل باور'] };
  const devices: CustodyRow[] = [
    // A Dell found under its service tag, the register's serial for it.
    {
      ...at('بورسعيد', 2),
      serial: 'TEST-SN-01',
      tag: 'TEST-TAG-01',
      action: 'fill',
      registerSerial: 'TEST-TAG-01',
      ...found,
    },
    // «انقلهم لفرع الملف» — in stock in another branch: moved to the sheet's.
    {
      ...at('طنطا', 3),
      serial: 'TEST-SN-02',
      tag: null,
      action: 'move',
      registerSerial: 'TEST-SN-02',
      fromBranch: 'أكتوبر',
      ...found,
    },
    // «طابعتين مختلفتين» — a near-twin of a register serial is a device of its own.
    {
      ...at('الشروق', 4),
      kind: 'طابعة',
      serial: 'TEST-SN-03X',
      tag: null,
      action: 'new',
      category: 'printer',
      name: 'HP LaserJet Pro M404dn',
      manufacturer: 'HP',
      model: 'LaserJet Pro M404dn',
      note: null,
      specs: {},
      accessories: [],
    },
    // «لو مفيش تاجات فخلاص متضيفهمش», a repeat, a disputed serial, a misread label, a product
    // number: each left out, for its reason.
    { ...at('أكتوبر', 5), serial: null, tag: null, action: 'skip', reason: 'noSerialOrTag' },
    {
      ...at('أكتوبر', 6),
      serial: 'TEST-SN-01',
      tag: null,
      action: 'skip',
      reason: 'repeatedSerial',
    },
    {
      ...at('أكتوبر', 7),
      serial: 'TEST-SN-07',
      tag: null,
      action: 'skip',
      reason: 'serialDisputed',
    },
    { ...at('أسيوط', 8), serial: null, tag: 'TEST-TAG-O8', action: 'skip', reason: 'nearSerial' },
    { ...at('أسيوط', 9), serial: null, tag: 'TEST1AV', action: 'skip', reason: 'notASerial' },
  ];
  const read = parseBranchCustody({ source: 'test', devices }).devices;

  it('is read line for line, each decided as the review wrote it', () => {
    expect(read.map((row) => [row.branch, row.row, row.action])).toEqual([
      ['بورسعيد', 2, 'fill'],
      ['طنطا', 3, 'move'],
      ['الشروق', 4, 'new'],
      ['أكتوبر', 5, 'skip'],
      ['أكتوبر', 6, 'skip'],
      ['أكتوبر', 7, 'skip'],
      ['أسيوط', 8, 'skip'],
      ['أسيوط', 9, 'skip'],
    ]);
    expect(read.flatMap((row) => (row.action === 'skip' ? [row.reason] : []))).toEqual([
      'noSerialOrTag',
      'repeatedSerial',
      'serialDisputed',
      'nearSerial',
      'notASerial',
    ]);
  });

  it('matches the register as it keeps a Dell: the service tag is the serial', () => {
    for (const row of read) {
      if (row.action === 'fill' || row.action === 'move') {
        expect(row.registerSerial).toBe(row.tag ?? row.serial);
      }
    }
  });

  // The sheets say whose desk a device is on; none of it travels.
  it('carries the device and nothing else — no holder, employee or national ID', () => {
    for (const row of devices) {
      // The schema is handed what a file would hold: a row with one field the review never writes.
      const named: unknown = { ...row, holder: 'سامح ابوالفتوح' };
      expect(
        BranchCustodyFileSchema.safeParse({ source: 'test', devices: [named] }).success,
        `${row.sheet} ${String(row.row)}`,
      ).toBe(false);
    }
  });
});
