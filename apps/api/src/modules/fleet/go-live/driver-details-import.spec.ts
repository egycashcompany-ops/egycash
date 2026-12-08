// The drivers' facts, read off the two old books — every rule of the join and the words, without a
// database, and the two files' own shapes read from a temp folder.
//
// Every person here is INVENTED: the names keep only what a rule needs (word counts, «عبد»
// compounds, a hamza, a name that starts another), the employee codes are outside the company's
// range (99000xx) and the mobiles are «0100000» and four digits. The real books are in the
// database and never in the repository.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import {
  DRIVER_DETAILS_FILE,
  LEGACY_DRIVERS_FILE,
  licenseTypeWord,
  matchLegacyRow,
  parseDriverDetails,
  parseLegacyDrivers,
  phoneKey,
  planDriverDetails,
  specializationWord,
  wordOf,
  type DetailsRow,
  type LegacyDriverRow,
} from './driver-details-import';

const reg = (o: Partial<DetailsRow> = {}): DetailsRow => ({
  code: '9900001',
  name: 'ياسر شوقى عبد الحميد سالم',
  title: 'سائق',
  licenseType: null,
  licenseDate: null,
  specialization: null,
  area: null,
  phones: [],
  deleted: false,
  ...o,
});
const book = (o: Partial<LegacyDriverRow> = {}): LegacyDriverRow => ({
  name: 'ياسر شوقى عبد الحميد',
  licenseType: null,
  licenseDate: null,
  area: null,
  phone: null,
  label: 'ياسر شوقى عبد الحميد',
  deleted: false,
  ...o,
});

describe('reading a book’s words', () => {
  it('reads the three ways the old books write «nothing» as nothing', () => {
    expect(wordOf(undefined)).toBeNull();
    expect(wordOf('')).toBeNull();
    expect(wordOf('   ')).toBeNull();
    expect(wordOf(0)).toBeNull();
    expect(wordOf('0')).toBeNull();
    expect(wordOf('  ثانية ')).toBe('ثانية');
    expect(wordOf('سائق  صراف   الى')).toBe('سائق صراف الى');
    // Any other number is what the book wrote, kept as its digits.
    expect(wordOf(44475)).toBe('44475');
  });

  it('reads one phone three ways by its last ten digits', () => {
    expect(phoneKey('01000001234')).toBe('1000001234');
    expect(phoneKey(1000001234)).toBe('1000001234');
    expect(phoneKey({ $numberLong: '201000004321' })).toBe('1000004321');
    expect(phoneKey('0100')).toBeNull();
    expect(phoneKey(null)).toBeNull();
  });
});

describe('the catalog words', () => {
  it('reads the six spellings of the two licence classes as the catalog’s two words', () => {
    for (const word of ['أولى', 'اولى']) expect(licenseTypeWord(word)).toBe('اولى');
    for (const word of ['ثانية', 'ثانيه', 'تانية', 'تانيه', 'اتانية']) {
      expect(licenseTypeWord(word)).toBe('تانيه');
    }
  });

  it('reads «سوزوكى» as the catalog’s «سزوكى» — and keeps «Operation» as written', () => {
    expect(specializationWord('سوزوكى')).toBe('سزوكى');
    // «أضيف «Operation» (مقترح)» — added to the list under its own word, not folded into another.
    expect(specializationWord('Operation')).toBe('Operation');
    expect(specializationWord('ATM')).toBe('ATM');
  });

  it('keeps the bare «سائق» as its own «الوظيفة» — «أضيف «سائق» للقائمة», not grade A', () => {
    const plan = planDriverDetails([reg({ title: 'سائق' })], [], []);
    expect(plan.drivers[0]?.job).toBe('سائق');
  });
});

describe('matching a drivers-book row to a person', () => {
  const people = [
    { code: 'A', name: 'سامر نبيل عبد الودود فهمى', phones: ['1000000011'] },
    { code: 'B', name: 'رامز كمال أمين عوض', phones: [] },
    { code: 'C', name: 'أيمن فتحى عبد ربه عبد الوهاب', phones: [] },
    { code: 'D', name: 'أيمن فتحى عبد ربه حسن', phones: [] },
    { code: 'E', name: 'سعد سعدين فوزى', phones: [] },
  ];

  it('by the phone first', () => {
    expect(matchLegacyRow(book({ name: 'اسم آخر تماما', phone: '1000000011' }), people)).toEqual({
      kind: 'matched',
      code: 'A',
      how: 'phone',
    });
  });

  it('then by the whole name, spaces and hamzas aside', () => {
    expect(matchLegacyRow(book({ name: 'رامزكمال امين عوض' }), people)).toEqual({
      kind: 'matched',
      code: 'B',
      how: 'name',
    });
  });

  it('then as the start of a longer name, at a word boundary', () => {
    expect(matchLegacyRow(book({ name: 'سامر نبيل عبدالودود' }), people)).toEqual({
      kind: 'matched',
      code: 'A',
      how: 'prefix',
    });
  });

  it('never guesses between two people — ambiguous is reported, not picked', () => {
    expect(matchLegacyRow(book({ name: 'ايمن فتحى عبد ربه' }), people)).toEqual({
      kind: 'ambiguous',
      codes: ['C', 'D'],
    });
  });

  it('does not read a two-word name, or half a word, as the start of somebody', () => {
    expect(matchLegacyRow(book({ name: 'سامر نبيل' }), people)).toEqual({ kind: 'unmatched' });
    // «سعد سعد» is a character prefix of «سعد سعدين» — but not at a word boundary.
    expect(matchLegacyRow(book({ name: 'سعد سعد فوزى' }), people)).toEqual({ kind: 'unmatched' });
  });
});

describe('joining the two books', () => {
  const late = new Date('2028-02-25T00:00:00.000Z');
  const early = new Date('2025-04-02T00:00:00.000Z');

  it('takes a fact from the newer register, and from the drivers book only where the register is empty', () => {
    const plan = planDriverDetails(
      [reg({ licenseType: 'ثانية', licenseDate: late, area: null })],
      [book({ licenseType: 'أولى', licenseDate: early, area: 'اوسيم' })],
      [],
    );
    expect(plan.drivers).toEqual([
      {
        code: '9900001',
        name: 'ياسر شوقى عبد الحميد سالم',
        job: 'سائق',
        specialization: null,
        licenseType: 'تانيه',
        licenseExpiresAt: late,
        area: 'اوسيم',
      },
    ]);
  });

  it('gives a driver the register does not list their drivers-book facts, when HR knows them', () => {
    const plan = planDriverDetails(
      [],
      [book({ name: 'شادى نور الدين فهمى', phone: '1000000055', licenseType: 'أولى' })],
      [{ code: '9900055', fullNameAr: 'شادى نور الدين فهمى زكى', phone: '01000000055' }],
    );
    expect(plan.drivers).toMatchObject([{ code: '9900055', licenseType: 'اولى', job: null }]);
  });

  it('reads nothing off a row either book had deleted, and lists it', () => {
    const plan = planDriverDetails(
      [reg({ deleted: true, licenseType: 'أولى' })],
      [book({ deleted: true, label: 'محذوف — •••• 0000' })],
      [],
    );
    expect(plan.drivers).toEqual([]);
    expect(plan.deletedRows).toEqual(['9900001 — ياسر شوقى عبد الحميد سالم', 'محذوف — •••• 0000']);
  });

  it('lists a drivers-book row it cannot place, by its label', () => {
    const plan = planDriverDetails([], [book({ label: 'مجهول — •••• 0001' })], []);
    expect(plan.unmatchedLegacy).toEqual(['مجهول — •••• 0001']);
  });
});

describe('the two books, as the step reads them', () => {
  // The files' own shapes — `$oid` ids, `$date` days, the register's «0» for nothing, the drivers
  // book's phone as a NUMBER that lost its zero and once as a `$numberLong` — and no real row.
  const dir = mkdtempSync(join(tmpdir(), 'fleet-driver-details-'));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));
  const oid = (n: number): { $oid: string } => ({ $oid: `0000000000000000000000${String(n)}0` });
  writeFileSync(
    join(dir, DRIVER_DETAILS_FILE),
    JSON.stringify([
      {
        _id: oid(1),
        employee_id: '9900001',
        employee_name: 'ياسر شوقى عبد الحميد سالم',
        employee_title: 'سائق',
        license: 'ثانية',
        license_date: { $date: '2028-02-25T00:00:00.000Z' },
        specialization: 'سوزوكى',
        area: 'اوسيم',
        phone: '01000000011',
        phone2: '',
        work_status: 1,
        deleted: 0,
      },
      {
        _id: oid(2),
        employee_id: '9900002',
        employee_name: 'رامز كمال أمين عوض',
        employee_title: 'سائق ب',
        license: 0,
        specialization: 'Operation',
        area: '',
        phone: '01000000012',
        phone2: 0,
        work_status: 1,
        deleted: 0,
      },
      {
        _id: oid(3),
        employee_id: '9900003',
        employee_name: 'عادل سمير توفيق',
        employee_title: 'سائق',
        license: 'أولى',
        phone: '01000000013',
        deleted: 1,
      },
    ]),
  );
  writeFileSync(
    join(dir, LEGACY_DRIVERS_FILE),
    JSON.stringify([
      {
        _id: oid(4),
        Column1: 'اسم مختلف تماما',
        Column3: 'أولى',
        Column4: { $date: '2025-04-02T00:00:00.000Z' },
        Column6: 'المعادى',
        Column10: 1000000012,
        Column13: 0,
      },
      {
        _id: oid(5),
        Column1: 'مجهول تجريبى',
        Column10: { $numberLong: '1000000099' },
        Column13: 0,
      },
      { _id: oid(6), Column1: 'محذوف تجريبى', Column10: '01000000098', Column13: 1 },
    ]),
  );
  const details = parseDriverDetails(
    JSON.parse(readFileSync(join(dir, DRIVER_DETAILS_FILE), 'utf8')),
  );
  const legacy = parseLegacyDrivers(
    JSON.parse(readFileSync(join(dir, LEGACY_DRIVERS_FILE), 'utf8')),
  );
  const plan = planDriverDetails(details.rows, legacy.rows, []);

  it('reads every row of both, none refused', () => {
    expect(details.rows).toHaveLength(3);
    expect(legacy.rows).toHaveLength(3);
    expect(details.rejected).toEqual([]);
    expect(legacy.rejected).toEqual([]);
    expect(details.rows[0]?.phones).toEqual(['1000000011']);
    expect(legacy.rows[0]?.phone).toBe('1000000012');
  });

  it('plans each live driver’s facts — the register first, the drivers book where it is empty', () => {
    expect(plan.drivers).toEqual([
      {
        code: '9900001',
        name: 'ياسر شوقى عبد الحميد سالم',
        job: 'سائق',
        specialization: 'سزوكى',
        licenseType: 'تانيه',
        licenseExpiresAt: new Date('2028-02-25T00:00:00.000Z'),
        area: 'اوسيم',
      },
      {
        // Matched by the PHONE: the drivers book wrote another name for the same person.
        code: '9900002',
        name: 'رامز كمال أمين عوض',
        job: 'سائق ب',
        specialization: 'Operation',
        licenseType: 'اولى',
        licenseExpiresAt: new Date('2025-04-02T00:00:00.000Z'),
        area: 'المعادى',
      },
    ]);
  });

  it('names a drivers-book row by its name and the LAST FOUR of its phone — never the phone', () => {
    expect(legacy.rows.map((row) => row.label)).toEqual([
      'اسم مختلف تماما — •••• 0012',
      'مجهول تجريبى — •••• 0099',
      'محذوف تجريبى — •••• 0098',
    ]);
    expect(plan.unmatchedLegacy).toEqual(['مجهول تجريبى — •••• 0099']);
    expect(plan.deletedRows).toEqual(['9900003 — عادل سمير توفيق', 'محذوف تجريبى — •••• 0098']);
    // What the run writes on its row and to the log carries no phone.
    const written = JSON.stringify([plan.unmatchedLegacy, plan.ambiguousLegacy, plan.deletedRows]);
    expect(written).not.toMatch(/0?10000000\d\d/u);
  });

  it('names a row it cannot read by its id or its place in the file — never the row itself', () => {
    const refusedRegister = parseDriverDetails([
      { _id: oid(7), employee_id: '9900007', employee_name: '', phone: '01000000077' },
      { employee_id: '', employee_name: 'بلا كود', phone: '01000000078' },
    ]);
    expect(refusedRegister.rejected).toEqual(['0000000000000000000000' + '70', '#2']);
    const refusedBook = parseLegacyDrivers([{ Column1: '', Column10: 1000000079 }]);
    expect(refusedBook.rejected).toEqual(['#1']);
    expect(JSON.stringify([refusedRegister, refusedBook])).not.toMatch(/100000007\d/u);
  });
});

describe('a drivers-book row that fits two people', () => {
  // «نادر عبد الباسط نادر» fits a driver and somebody in another seat; the book is a book of drivers.
  const two = [
    { code: '9900028', fullNameAr: 'نادر عبد الباسط نادر عبد المنعم', phone: null },
    { code: '9900061', fullNameAr: 'نادر عبد الباسط نادر سليمان', phone: null },
  ];
  const row = book({
    name: 'نادر عبد الباسط نادر',
    licenseType: 'أولى',
    label: 'نادر عبد الباسط نادر',
  });

  it('stays ambiguous when nothing tells them apart', () => {
    expect(planDriverDetails([], [row], two).ambiguousLegacy).toHaveLength(1);
  });

  it('goes to the one in a driving seat, when exactly one is', () => {
    const plan = planDriverDetails([], [row], two, new Set(['9900028']));
    expect(plan.ambiguousLegacy).toEqual([]);
    expect(plan.drivers).toMatchObject([{ code: '9900028', licenseType: 'اولى' }]);
  });
});
