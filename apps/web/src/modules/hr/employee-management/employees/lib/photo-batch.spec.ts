// «متسمى كل صورة بالكود + أسم الموظف (الكود صحيح أكيد لكن الأسماء ممكن يبقي فيها حروف متلغبطه أو
// مسافات)» — the code decides; the name only warns.
import { describe, expect, it } from 'vitest';
import { type EmployeeCodeMatchDto } from '@ecms/contracts';
import {
  asciiDigits,
  codesToLookUp,
  countByStatus,
  LONGEST_CODE,
  markDuplicates,
  nameLikeness,
  NAME_LIKENESS_FLOOR,
  parsePhotoName,
  pickOnePerEmployee,
  planPhotoBatch,
  type PhotoFileInput,
} from './photo-batch';

const employee = (
  code: string,
  fullNameAr: string,
  photoFileId: string | null = null,
  photoUploadedAt: string | null = null,
): EmployeeCodeMatchDto => ({
  id: `id-${code}`,
  code,
  fullNameAr,
  fullNameEn: null,
  status: 'active',
  photoFileId,
  photoUploadedAt,
});
const file = (name: string, type = 'image/jpeg'): PhotoFileInput => ({ key: name, name, type });

describe('reading a code out of a file name', () => {
  it.each([
    ['0911469 محمد مصطفى رسلان احمد.jpg', '0911469', 'محمد مصطفى رسلان احمد'],
    ['0911469محمد مصطفى.jpeg', '0911469', 'محمد مصطفى'],
    ['محمد   مصطفى 0911469.png', '0911469', 'محمد مصطفى'],
    ['0911469_محمد_مصطفى.JPG', '0911469', 'محمد مصطفى'],
    ['0911469 - محمد مصطفى (2).webp', '0911469', 'محمد مصطفى'],
    ['٠٩١١٤٦٩ محمد.jpg', '0911469', 'محمد'],
  ])('%s → %s', (name, code, nameInFile) => {
    const parsed = parsePhotoName(name);
    expect(parsed.candidates[0]).toBe(code);
    expect(parsed.nameInFile).toBe(nameInFile);
  });

  it('tries the zeros a spreadsheet drops, since no code is that short', () => {
    const parsed = parsePhotoName('911469 محمد.jpg');
    expect(parsed.candidates).toEqual(['911469', '0911469']);
    expect(parsed.padded).toEqual(['0911469']);
    expect(parsePhotoName('09469 محمد.jpg').padded).toEqual(['0009469']);
  });

  it("pads no short number that cannot be a code, such as a copy's «(2)»", () => {
    expect(parsePhotoName('0911469 محمد (2).jpg').candidates).toEqual(['0911469', '2']);
    expect(parsePhotoName('1469 محمد.jpg').padded).toEqual([]);
  });

  it('tries every run of digits, longest first, and an external code word', () => {
    expect(parsePhotoName('2023 0911469 محمد.jpg').candidates.slice(0, 2)).toEqual([
      '0911469',
      '2023',
    ]);
    expect(parsePhotoName('EXT-12 Ahmed.jpg').candidates).toContain('EXT-12');
  });

  it('tries an external code before the digits inside it, and keeps it out of the name', () => {
    const parsed = parsePhotoName('EX-2900 احمد محمد.jpg');
    expect(parsed.candidates.slice(0, 2)).toEqual(['EX-2900', '2900']);
    expect(parsed.nameInFile).toBe('احمد محمد');
  });

  it.each(['EX-2900_Ahmed.jpg', 'EX-2900-Ahmed.jpg', 'EX-2900.Ahmed.jpg', 'EX-2900احمد.jpg'])(
    'finds the external code in %s, however it is joined to the name',
    (name) => {
      expect(parsePhotoName(name).candidates).toContain('EX-2900');
    },
  );

  it('never lets a stray word of letters and digits beat the long number', () => {
    expect(parsePhotoName('0911469 Ahmed C2.jpg').candidates[0]).toBe('0911469');
    expect(parsePhotoName('IMG-1 0911469 Ahmed.jpg').candidates[0]).toBe('0911469');
  });

  it('asks about no run of digits longer than any code can be', () => {
    const stamp = '2023110514302212345678901234567';
    expect(stamp.length).toBeGreaterThan(LONGEST_CODE);
    expect(parsePhotoName(`0911469 أحمد ${stamp}.jpg`).candidates).toEqual(['0911469']);
  });

  it('finds no code in a name without digits', () => {
    expect(parsePhotoName('محمد مصطفى.jpg').candidates).toEqual([]);
  });

  it('reads Arabic-Indic digits', () => {
    expect(asciiDigits('٠١٢۳۴')).toBe('01234');
  });
});

describe('the name, as a check only', () => {
  it('forgives mixed-up letters and spaces', () => {
    expect(nameLikeness('محمد مصطفى رسلان احمد', 'محمد مصطفى رسلان أحمد')).toBe(1);
    expect(nameLikeness('محمدمصطفى', 'محمد مصطفى رسلان أحمد')).toBe(1);
    expect(nameLikeness('محمد مصطفى', 'محمد مصطفى رسلان أحمد')).toBe(1);
    expect(
      nameLikeness('محمد مصطفى رسلان احمد عبدالهادي', 'محمد مصطفى رسلان أحمد'),
    ).toBeGreaterThan(NAME_LIKENESS_FLOOR);
  });

  it('notices a name that belongs to somebody else', () => {
    expect(nameLikeness('سارة علي حسن', 'محمد مصطفى رسلان أحمد')).toBeLessThan(NAME_LIKENESS_FLOOR);
  });

  it('raises nothing when the file carries no name', () => {
    expect(nameLikeness('', 'محمد مصطفى')).toBe(1);
  });
});

describe('the batch plan', () => {
  const matches = new Map([
    ['0911469', employee('0911469', 'محمد مصطفى رسلان أحمد', 'old-photo')],
    ['0912000', employee('0912000', 'أحمد علي حسن')],
  ]);

  it('matches by code only, and flags a name that does not look like the employee', () => {
    const rows = planPhotoBatch(
      [file('0911469 محمد مصطفي.jpg'), file('0912000 سارة إبراهيم.jpg')],
      matches,
      new Set(),
    );
    expect(rows.map((r) => [r.status, r.employee?.code, r.nameDiffers])).toEqual([
      ['ready', '0911469', false],
      ['ready', '0912000', true],
    ]);
  });

  it('says what is wrong with each file it will not send', () => {
    const rows = planPhotoBatch(
      [file('0989999 محمد.jpg'), file('محمد.jpg'), file('0912000 أحمد.gif', 'image/gif')],
      matches,
      new Set(),
    );
    expect(rows.map((r) => r.status)).toEqual(['unknownCode', 'noCode', 'unsupported']);
  });

  it('marks two files for one employee, until all but one are left out', () => {
    const files = [file('0911469 محمد.jpg'), file('0911469 محمد (2).jpg')];
    expect(planPhotoBatch(files, matches, new Set()).map((r) => r.status)).toEqual([
      'duplicate',
      'duplicate',
    ]);
    const kept = planPhotoBatch(files, matches, new Set(['0911469 محمد (2).jpg']));
    expect(kept.map((r) => r.status)).toEqual(['ready', 'excluded']);
  });

  it('lets a corrected photo follow one already uploaded, without a duplicate', () => {
    const files = [file('0911469 محمد.jpg'), file('0911469 محمد مصطفى.jpg')];
    const rows = planPhotoBatch(files, matches, new Set(), new Set(['0911469 محمد.jpg']));
    expect(rows.map((r) => r.status)).toEqual(['ready', 'ready']);
  });

  it('hands back the rows it does not mark as they were', () => {
    const rows = planPhotoBatch([file('0912000 أحمد.jpg')], matches, new Set());
    expect(markDuplicates(rows)[0]).toBe(rows[0]);
  });

  it('keeps a Latin name joined to the matched code by dashes', () => {
    const rows = planPhotoBatch(
      [file('0911469-Ahmed-Ali.jpg'), file('Mohamed-Hassan-0912000.jpg')],
      matches,
      new Set(),
    );
    expect(rows.map((r) => [r.code, r.nameInFile])).toEqual([
      ['0911469', 'Ahmed Ali'],
      ['0912000', 'Mohamed Hassan'],
    ]);
  });

  it('reads the name beside the code that matched, an external one included', () => {
    const outside = new Map([['EX-2900', employee('EX-2900', 'احمد محمد علي')]]);
    const [row] = planPhotoBatch([file('EX-2900-Ahmed احمد.jpg')], outside, new Set());
    expect(row?.code).toBe('EX-2900');
    expect(row?.nameInFile).toBe('Ahmed احمد');
  });

  it('holds a name whose codes belong to different people, never guessing between them', () => {
    const people = new Map([
      ['C2', employee('C2', 'احمد محمد سيد')],
      ['0911845', employee('0911845', 'احمد محمد عبد الحفيظ')],
    ]);
    const [row] = planPhotoBatch([file('C2 احمد محمد 0911845.jpg')], people, new Set());
    expect(row?.status).toBe('ambiguous');
    expect(row?.employee).toBeNull();
    expect([...(row?.rivalCodes ?? [])].sort()).toEqual(['0911845', 'C2']);
  });

  it('takes one person reached by two codes in the name as that person', () => {
    const one = employee('0911469', 'محمد مصطفى');
    const both = new Map([
      ['0911469', one],
      ['EX-0911469', one],
    ]);
    expect(planPhotoBatch([file('EX-0911469 محمد.jpg')], both, new Set())[0]?.status).toBe('ready');
  });

  it('pads nothing in a name that already holds a full-length number, such as a camera date', () => {
    expect(parsePhotoName('20231105_911845.jpg').padded).toEqual([]);
    const camera = new Map([['0911845', employee('0911845', 'احمد محمد')]]);
    expect(planPhotoBatch([file('20231105_911845.jpg')], camera, new Set())[0]?.status).toBe(
      'unknownCode',
    );
  });

  it('sends a padded match only when the name in the file backs it', () => {
    const rows = planPhotoBatch(
      [file('911469.jpg'), file('911469 سارة علي.jpg'), file('911469 محمد مصطفي.jpg')],
      matches,
      new Set(),
    );
    expect(rows.map((r) => r.status)).toEqual(['unconfirmed', 'unconfirmed', 'ready']);
  });

  it('matches a code whose leading zero was dropped, and says so', () => {
    const [row] = planPhotoBatch([file('911469 محمد.jpg')], matches, new Set());
    expect(row?.status).toBe('ready');
    expect(row?.code).toBe('0911469');
    expect(row?.padded).toBe(true);
  });

  it('asks the server about every code any file could carry, each once', () => {
    expect(codesToLookUp([file('911469 a.jpg'), file('0911469 b.jpg')])).toEqual([
      '911469',
      '0911469',
    ]);
  });

  it('counts the rows by state for the summary', () => {
    const rows = planPhotoBatch([file('0911469 م.jpg'), file('0989999 م.jpg')], matches, new Set());
    expect(countByStatus(rows)).toMatchObject({
      ready: 1,
      unknownCode: 1,
      duplicate: 0,
      ambiguous: 0,
    });
  });
});

describe('«مش عايز أرفع اللى اترفعوا» — skipping the photos already up', () => {
  const today = Date.parse('2026-11-22T00:00:00Z');
  const people = new Map([
    ['0961712', employee('0961712', 'عبدالشكور محمد فاروق', 'f1', '2026-11-22T07:55:00Z')],
    ['0961757', employee('0961757', 'خطاب احمد محمد فكري', 'f2', '2026-10-01T09:00:00Z')],
    ['0961760', employee('0961760', 'احمد احمد ايهم لطفي')],
  ]);
  const files = [
    file('0961712 عبدالشكور محمد فاروق.jpg'),
    file('0961757 خطاب احمد محمد فكري.jpg'),
    file('0961760 احمد احمد ايهم لطفي.png', 'image/png'),
  ];

  it('holds back the people whose photo went up since the cut-off, and only them', () => {
    const rows = planPhotoBatch(files, people, new Set(), new Set(), { skipSince: today });
    expect(rows.map((r) => r.status)).toEqual(['recent', 'ready', 'ready']);
  });

  it('sends everyone again when nothing is skipped', () => {
    const rows = planPhotoBatch(files, people, new Set(), new Set(), { skipSince: null });
    expect(rows.map((r) => r.status)).toEqual(['ready', 'ready', 'ready']);
  });

  it("never counts a recent photo's second file as a duplicate", () => {
    const twice = [file('0961712 عبدالشكور.jpg'), file('0961712 عبدالشكور محمد (2).jpg')];
    const rows = planPhotoBatch(twice, people, new Set(), new Set(), { skipSince: today });
    expect(rows.map((r) => r.status)).toEqual(['recent', 'recent']);
  });
});

describe('«المكرر تختار منه أنت تلقائي واحده» — one photo per employee', () => {
  const people = new Map([
    ['0961746', employee('0961746', 'محمد البحيري مكرم محمد قنديل')],
    ['0961747', employee('0961747', 'احمد عبدالشكور محمد جودة')],
  ]);
  const facts = new Map([
    ['0961746 محمد البحيري مكرم محمد قنديل.jpg', { size: 300, lastModified: 1 }],
    ['0961746 محمد البحيري مكرم محمد قنديل (2).jpg', { size: 200, lastModified: 5 }],
    ['0961747 احمد عبدالشكور.jpg', { size: 100, lastModified: 1 }],
    ['0961747 سيد علي.jpg', { size: 900, lastModified: 9 }],
  ]);
  const rows = planPhotoBatch(
    [...facts.keys()].map((name) => file(name)),
    people,
    new Set(),
  );

  it('keeps exactly one of each and leaves the rest out', () => {
    expect(rows.every((r) => r.status === 'duplicate')).toBe(true);
    const { keep, leave } = pickOnePerEmployee(rows, (key) => facts.get(key));
    expect(keep.size).toBe(2);
    expect(leave.size).toBe(2);
    const after = planPhotoBatch(
      [...facts.keys()].map((name) => file(name)),
      people,
      leave,
    );
    expect(
      after
        .filter((r) => r.status === 'ready')
        .map((r) => r.employee?.code)
        .sort(),
    ).toEqual(['0961746', '0961747']);
  });

  it('prefers the name that fits, then the newer file', () => {
    const { keep } = pickOnePerEmployee(rows, (key) => facts.get(key));
    // Same name twice: the newer copy wins over the larger one.
    expect(keep.has('0961746 محمد البحيري مكرم محمد قنديل (2).jpg')).toBe(true);
    // A name that is someone else's loses, however new or large the file.
    expect(keep.has('0961747 احمد عبدالشكور.jpg')).toBe(true);
  });

  it('chooses the same way whatever order the files came in', () => {
    const reversed = [...rows].reverse();
    expect([...pickOnePerEmployee(reversed, (key) => facts.get(key)).keep].sort()).toEqual(
      [...pickOnePerEmployee(rows, (key) => facts.get(key)).keep].sort(),
    );
  });

  it('passes over a file that already failed, so picking again tries the other', () => {
    const failedOne = '0961746 محمد البحيري مكرم محمد قنديل (2).jpg';
    const { keep } = pickOnePerEmployee(
      rows,
      (key) => facts.get(key),
      (key) => key === failedOne,
    );
    expect(keep.has('0961746 محمد البحيري مكرم محمد قنديل.jpg')).toBe(true);
    expect(keep.has(failedOne)).toBe(false);
  });

  it('touches no row that is not one of several', () => {
    const single = planPhotoBatch([file('0961746 محمد.jpg')], people, new Set());
    expect(pickOnePerEmployee(single, () => undefined).leave.size).toBe(0);
  });
});
