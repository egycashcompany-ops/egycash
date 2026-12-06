// «عايزك تعتمدهم وتسجلهم على الأشخاص» (2026-11-30): the lines in stock that the network registers to
// an employee the review matched by name only were handed over to that employee by the deploy —
// once: the run row is done in production. The file it read is not in the repository any more and
// neither process starts the step. The list is held here to its rule on SYNTHETIC rows (numbers in
// the reserved `0100000…` range, codes outside the company's range), with the note the hand-over
// takes off; the writing itself is proved against a real mongo in
// `tests/integration/it-go-live-mobile-lines-confirmed.spec.ts`.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parseMobileLines, type MobileLineRow } from './mobile-lines-import';
import {
  IT_MOBILE_LINES_CONFIRMED_MARK,
  confirmedLineRows,
  notesWithoutRegistration,
} from './mobile-lines-confirmed';

const HERE = dirname(fileURLToPath(import.meta.url));
const API_ROOT = join(HERE, '..', '..', '..', '..');

/** Source with comments removed: a call commented out must not keep the guard green. */
const code = (path: string): string =>
  readFileSync(join(API_ROOT, path), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');

/** A reserved-range mobile: `0100000` + four digits. */
const phone = (index: number): string => `0100000${String(index).padStart(4, '0')}`;

describe('the confirmed lines were handed over by the deploy — once, and are not any more', () => {
  it.each(['src/server.ts', 'src/worker.ts'])('%s does not start it', (file) => {
    // Not even imported: the step is dormant, callable only by a test.
    expect(code(file)).not.toContain('startItMobileLinesConfirmedGoLive');
  });

  it('runs once per version of the list', () => {
    expect(IT_MOBILE_LINES_CONFIRMED_MARK).toMatch(/:v\d+$/u);
  });
});

describe('the list is the review’s name-only matches, and nothing else — SYNTHETIC rows', () => {
  const line = (index: number, over: Partial<MobileLineRow>): MobileLineRow => ({
    key: `Orange صف ${String(index)}`,
    network: 'orange',
    accountNumber: null,
    phoneNumber: phone(index),
    simKind: 'physical',
    simSerial: null,
    ratePlan: null,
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
  const rows = parseMobileLines({
    source: 'test',
    lines: [
      // The two the review matched by name only, left in stock.
      line(1, { registeredToCode: '9900006', registeredToLikely: true }),
      line(2, { branch: 'أسيوط', registeredToCode: '9900007', registeredToLikely: true }),
      // A sure registration — a leaver's.
      line(3, { registeredToCode: '9900008' }),
      // A suspended line registered, by name only, to somebody.
      line(4, { status: 'suspended', registeredToCode: '9900009', registeredToLikely: true }),
      // A line already handed over, and one nobody is registered to.
      line(5, { status: 'assigned', holderCode: '9900010' }),
      line(6, {}),
    ],
  }).lines;
  const list = confirmedLineRows(rows);

  it('takes every line the review left in stock registered to an employee it was unsure of', () => {
    expect(list).toEqual([
      { key: 'Orange صف 1', phoneNumber: phone(1), employeeCode: '9900006' },
      { key: 'Orange صف 2', phoneNumber: phone(2), employeeCode: '9900007' },
    ]);
  });

  it('leaves out a sure registration, a suspended line and every line already handed over', () => {
    const listed = new Set(list.map((entry) => entry.phoneNumber));
    for (const index of [3, 4, 5, 6]) expect(listed.has(phone(index))).toBe(false);
  });

  it('names each line once', () => {
    expect(new Set(list.map((entry) => entry.phoneNumber)).size).toBe(list.length);
  });
});

describe('the note the hand-over takes off', () => {
  const REGISTERED =
    'مسجّل في الشبكة باسم: وليد صفوت جلال صفوت (9900006) — مطابقة بالاسم فقط وغير مؤكدة';

  it('takes off the import’s sentence for this employee, and leaves nothing behind', () => {
    expect(notesWithoutRegistration(REGISTERED, '9900006')).toBeNull();
  });

  it('keeps every other note, in its order, joined once as the import joined them', () => {
    expect(notesWithoutRegistration(`خط احتياطي، ${REGISTERED}، شريحة بيانات`, '9900006')).toBe(
      'خط احتياطي، شريحة بيانات',
    );
    expect(notesWithoutRegistration(`خط احتياطي، ${REGISTERED}`, '9900006')).toBe('خط احتياطي');
  });

  it('keeps what the IT team wrote after the sentence, however they joined it', () => {
    expect(notesWithoutRegistration(`${REGISTERED}\nالشريحة مع أمن الفرع`, '9900006')).toBe(
      'الشريحة مع أمن الفرع',
    );
    expect(notesWithoutRegistration(`${REGISTERED} - في درج المكتب`, '9900006')).toBe(
      'في درج المكتب',
    );
  });

  it('never takes off a registration to somebody else, a sure one, or another kind of note', () => {
    expect(notesWithoutRegistration(REGISTERED, '9900007')).toBe(REGISTERED);
    const sure = 'مسجّل في الشبكة باسم: وليد صفوت جلال صفوت (9900006)';
    expect(notesWithoutRegistration(sure, '9900006')).toBe(sure);
    const leaver =
      'مسجّل باسم موظف ترك العمل: شريف ممدوح فاروق (9900006) — مطابقة بالاسم فقط وغير مؤكدة';
    expect(notesWithoutRegistration(leaver, '9900006')).toBe(leaver);
  });

  it('leaves a line with no notes with none', () => {
    expect(notesWithoutRegistration(null, '9900006')).toBeNull();
  });
});
