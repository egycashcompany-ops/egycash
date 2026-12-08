// The mobile lines reached the company by DEPLOYING — once: the run row is done in production. Their
// file held the company's numbers, SIM serials and network accounts, so it is not in the repository
// any more and neither process starts the step (a build carries no data, and an empty database gets
// none). What stays is held here: the file's shape and the rules a row keeps, on SYNTHETIC lines —
// numbers in the reserved `0100000…` range, SIM serials in the reserved `8920 0…` shape, codes
// outside the company's range. The writing itself is proved against a real mongo in
// `tests/integration/it-go-live-mobile-lines.spec.ts`.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  MobileLinesFileSchema,
  parseMobileLines,
  rowNamesCar,
  type MobileLineRow,
} from './mobile-lines-import';
import { IT_MOBILE_LINES_MARK, resolveMobileLinesFile } from './mobile-lines';

const HERE = dirname(fileURLToPath(import.meta.url));
const API_ROOT = join(HERE, '..', '..', '..', '..');

/** Source with comments removed: a call commented out must not keep the guard green. */
const code = (path: string): string =>
  readFileSync(join(API_ROOT, path), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');

/** A reserved-shape SIM serial: `8920`, a block of zeros, the index — 19 digits. */
const sim = (index: number): string => `8920${String(index).padStart(15, '0')}`;
/** A reserved-range mobile: `0100000` + four digits. */
const phone = (index: number): string => `0100000${String(index).padStart(4, '0')}`;

describe('the mobile lines were imported by the deploy — once, and are not any more', () => {
  it.each(['src/server.ts', 'src/worker.ts'])('%s does not start it', (file) => {
    // Not even imported: the step is dormant, callable only by a test that hands it lines.
    expect(code(file)).not.toContain('startItMobileLinesGoLive');
  });

  it('finds no file in this tree — the data is not in the build', () => {
    expect(resolveMobileLinesFile()).toBeNull();
  });

  it('runs once per version of the file', () => {
    expect(IT_MOBILE_LINES_MARK).toMatch(/:v\d+$/u);
  });
});

describe('a file in the reviewed shape — SYNTHETIC', () => {
  const line = (index: number, over: Partial<MobileLineRow>): MobileLineRow => ({
    key: `Etisalat صف ${String(index)}`,
    network: 'etisalat',
    accountNumber: 'TEST-ACC-1',
    phoneNumber: phone(index),
    simKind: 'physical',
    simSerial: sim(index),
    ratePlan: 'Business 100',
    branch: 'المهندسين',
    status: 'inStock',
    holderCode: null,
    registeredToCode: null,
    registeredToLikely: false,
    vehicleCode: null,
    vehiclePlate: null,
    note: null,
    ...over,
  });
  const lines = [
    // Handed over to an employee — by code alone.
    line(1, { status: 'assigned', holderCode: '9900001' }),
    // A tracker SIM handed over to its car, as the sheet writes it.
    line(2, {
      network: 'vodafone',
      status: 'assigned',
      vehicleCode: '64',
      vehiclePlate: 'ا ب 0001',
      note: 'شريحة جهاز تتبع — GPS 1',
    }),
    // In stock, registered by the network to a leaver HR knows — by code.
    line(3, { branch: 'طنطا', registeredToCode: '9900002' }),
    // In stock, matched to an employee by name only — and saying so.
    line(4, { network: 'orange', registeredToCode: '9900003', registeredToLikely: true }),
    // Suspended, holder unknown to HR: described, never named.
    line(5, {
      status: 'suspended',
      note: 'مسجّل في الشبكة باسم شخص غير موجود في الموارد البشرية',
    }),
    // The eSIM: no card, so no serial.
    line(6, { simKind: 'esim', simSerial: null }),
  ];
  const { lines: read } = parseMobileLines({ source: 'test', lines });

  it('is read line for line, each on its network and in its branch', () => {
    expect(read.map((row) => [row.network, row.branch, row.status])).toEqual([
      ['etisalat', 'المهندسين', 'assigned'],
      ['vodafone', 'المهندسين', 'assigned'],
      ['etisalat', 'طنطا', 'inStock'],
      ['orange', 'المهندسين', 'inStock'],
      ['etisalat', 'المهندسين', 'suspended'],
      ['etisalat', 'المهندسين', 'inStock'],
    ]);
  });

  it('hands a line to an employee by code, or to a car — never to both', () => {
    const handed = read.filter((row) => row.status === 'assigned');
    expect(handed.map((row) => [row.holderCode, rowNamesCar(row)])).toEqual([
      ['9900001', false],
      [null, true],
    ]);
  });

  it('keeps the unheld lines holder-less, the registration a code, the doubt said', () => {
    const unheld = read.filter((row) => row.status !== 'assigned');
    expect(unheld.every((row) => row.holderCode === null && !rowNamesCar(row))).toBe(true);
    expect(unheld.map((row) => [row.registeredToCode, row.registeredToLikely])).toEqual([
      ['9900002', false],
      ['9900003', true],
      [null, false],
      [null, false],
    ]);
  });

  it('reads the eSIM without a card serial', () => {
    expect(read.filter((row) => row.simKind === 'esim').map((row) => row.simSerial)).toEqual([
      null,
    ]);
  });

  // A person is a code: the name is HR's, read when the line is written.
  it('takes no field the register does not have — no name, no national ID', () => {
    const named = { ...line(7, {}), holderName: 'سامح ابوالفتوح' } as MobileLineRow;
    expect(MobileLinesFileSchema.safeParse({ source: 'test', lines: [named] }).success).toBe(false);
    const byId = line(7, { registeredToCode: '29001010100001' });
    expect(MobileLinesFileSchema.safeParse({ source: 'test', lines: [byId] }).success).toBe(false);
  });
});

describe('a row keeps the register’s rules', () => {
  const row = (over: Partial<MobileLineRow>): MobileLineRow => ({
    key: 'Vodafone صف 1',
    network: 'vodafone',
    accountNumber: 'TEST-ACC-1',
    phoneNumber: phone(1),
    simKind: 'physical',
    simSerial: sim(1),
    ratePlan: '2025 Business Flex 80',
    branch: 'المهندسين',
    status: 'inStock',
    holderCode: null,
    registeredToCode: null,
    registeredToLikely: false,
    vehicleCode: null,
    vehiclePlate: null,
    note: null,
    ...over,
  });
  const accepts = (lines: MobileLineRow[]) =>
    MobileLinesFileSchema.safeParse({ source: 'test', lines }).success;

  it('takes a line to an employee, a line to a car and a line in stock', () => {
    expect(
      accepts([
        row({ status: 'assigned', holderCode: '9900001' }),
        row({
          key: 'b',
          phoneNumber: phone(2),
          simSerial: sim(2),
          status: 'assigned',
          vehicleCode: '64',
          vehiclePlate: 'ا ب 0001',
        }),
        row({ key: 'c', phoneNumber: phone(3), simSerial: null }),
      ]),
    ).toBe(true);
  });

  it('refuses a repeated key, number or card', () => {
    expect(accepts([row({}), row({ phoneNumber: phone(2), simSerial: null })])).toBe(false);
    expect(accepts([row({}), row({ key: 'b', simSerial: null })])).toBe(false);
    expect(accepts([row({}), row({ key: 'b', phoneNumber: phone(2) })])).toBe(false);
  });

  it('refuses a number not in the register’s form, and an eSIM with a serial', () => {
    expect(accepts([row({ phoneNumber: phone(1).slice(1) })])).toBe(false);
    expect(accepts([row({ phoneNumber: `+2${phone(1)}` })])).toBe(false);
    expect(accepts([row({ simKind: 'esim' })])).toBe(false);
  });

  it('hands a line to exactly one holder, and a line in stock or suspended to none', () => {
    expect(accepts([row({ status: 'assigned' })])).toBe(false);
    expect(accepts([row({ status: 'assigned', holderCode: '9900001', vehicleCode: '64' })])).toBe(
      false,
    );
    expect(accepts([row({ holderCode: '9900001' })])).toBe(false);
    expect(accepts([row({ status: 'suspended', vehiclePlate: 'ا ب 0001' })])).toBe(false);
  });

  it('says whom a line nobody holds is registered to — never a line somebody holds', () => {
    expect(accepts([row({ registeredToCode: '9900001' })])).toBe(true);
    expect(accepts([row({ status: 'suspended', registeredToCode: '9900001' })])).toBe(true);
    expect(
      accepts([row({ status: 'assigned', holderCode: '9900002', registeredToCode: '9900001' })]),
    ).toBe(false);
    expect(accepts([row({ registeredToCode: '990001' })])).toBe(false);
    expect(accepts([row({ registeredToCode: '9900001', registeredToLikely: true })])).toBe(true);
    expect(accepts([row({ registeredToLikely: true })])).toBe(false);
  });
});
