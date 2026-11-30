// «عايزك تعتمدهم وتسجلهم على الأشخاص» (2026-11-30): the lines in stock that the network registers to
// an employee the review matched by name only are handed over to that employee by the deploy. The
// list is held to the committed file here, with the deploy's callers and the note the hand-over
// takes off; the writing itself is proved against a real mongo in
// `tests/integration/it-go-live-mobile-lines-confirmed.spec.ts`.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parseMobileLines } from './mobile-lines-import';
import { resolveMobileLinesFile } from './mobile-lines';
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

const committedRows = () => {
  const file = resolveMobileLinesFile();
  if (file === null)
    throw new Error('the committed mobile lines file is not where the go-live looks');
  return parseMobileLines(JSON.parse(readFileSync(file, 'utf8'))).lines;
};

describe('the confirmed lines are handed over by the deploy', () => {
  it.each(['src/server.ts', 'src/worker.ts'])('%s starts it, after the import', (file) => {
    const source = code(file);
    expect(source).toContain('startItMobileLinesConfirmedGoLive();');
    expect(source.indexOf('startItMobileLinesGoLive();')).toBeLessThan(
      source.indexOf('startItMobileLinesConfirmedGoLive();'),
    );
  });

  it('runs once per version of the list', () => {
    expect(IT_MOBILE_LINES_CONFIRMED_MARK).toMatch(/:v\d+$/u);
  });
});

describe('the list is the review’s name-only matches, and nothing else', () => {
  const rows = committedRows();
  const list = confirmedLineRows(rows);

  it('takes every line the review left in stock registered to an employee it was unsure of', () => {
    expect(list).toHaveLength(7);
    const byNumber = new Map(rows.map((row) => [row.phoneNumber, row]));
    for (const entry of list) {
      expect(byNumber.get(entry.phoneNumber)).toMatchObject({
        status: 'inStock',
        holderCode: null,
        registeredToCode: entry.employeeCode,
        registeredToLikely: true,
      });
      expect(entry.employeeCode).toMatch(/^\d{7}$/u);
    }
  });

  it('leaves out a sure registration, a suspended line and every line already handed over', () => {
    const listed = new Set(list.map((entry) => entry.phoneNumber));
    const others = rows.filter((row) => !listed.has(row.phoneNumber));
    expect(others.some((row) => row.registeredToLikely && row.status === 'inStock')).toBe(false);
    // Registered to somebody, but not a name-only match the review left open.
    expect(others.filter((row) => row.registeredToCode !== null).length).toBeGreaterThan(0);
  });

  it('names each line once', () => {
    expect(new Set(list.map((entry) => entry.phoneNumber)).size).toBe(list.length);
  });
});

describe('the note the hand-over takes off', () => {
  const REGISTERED =
    'مسجّل في الشبكة باسم: وليد صفوت جلال صفوت (0100006) — مطابقة بالاسم فقط وغير مؤكدة';

  it('takes off the import’s sentence for this employee, and leaves nothing behind', () => {
    expect(notesWithoutRegistration(REGISTERED, '0100006')).toBeNull();
  });

  it('keeps every other note, in its order, joined once as the import joined them', () => {
    expect(notesWithoutRegistration(`خط احتياطي، ${REGISTERED}، شريحة بيانات`, '0100006')).toBe(
      'خط احتياطي، شريحة بيانات',
    );
    expect(notesWithoutRegistration(`خط احتياطي، ${REGISTERED}`, '0100006')).toBe('خط احتياطي');
  });

  it('keeps what the IT team wrote after the sentence, however they joined it', () => {
    expect(notesWithoutRegistration(`${REGISTERED}\nالشريحة مع أمن الفرع`, '0100006')).toBe(
      'الشريحة مع أمن الفرع',
    );
    expect(notesWithoutRegistration(`${REGISTERED} - في درج المكتب`, '0100006')).toBe(
      'في درج المكتب',
    );
  });

  it('never takes off a registration to somebody else, a sure one, or another kind of note', () => {
    expect(notesWithoutRegistration(REGISTERED, '0100007')).toBe(REGISTERED);
    const sure = 'مسجّل في الشبكة باسم: وليد صفوت جلال صفوت (0100006)';
    expect(notesWithoutRegistration(sure, '0100006')).toBe(sure);
    const leaver =
      'مسجّل باسم موظف ترك العمل: شريف ممدوح فاروق (0100006) — مطابقة بالاسم فقط وغير مؤكدة';
    expect(notesWithoutRegistration(leaver, '0100006')).toBe(leaver);
  });

  it('leaves a line with no notes with none', () => {
    expect(notesWithoutRegistration(null, '0100006')).toBeNull();
  });
});
