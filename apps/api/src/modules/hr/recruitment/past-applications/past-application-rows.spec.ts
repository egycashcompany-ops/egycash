// What a line of the old sheet says, and when two names are one person's. Invented names.
import { describe, expect, it } from 'vitest';
import { matchNames, nameKey, nameLookupKey } from './name-key';
import {
  buildRecords,
  phaseResult,
  roleOfHeader,
  type PastSheetLine,
} from './past-application-rows';

const line = (row: number, values: PastSheetLine['values']): PastSheetLine => ({ row, values });
const only = (values: PastSheetLine['values']) => {
  const record = buildRecords([line(2, { fullName: 'سامي فؤاد نبيل رشدي', ...values })]).records[0];
  if (record === undefined) throw new Error('no record');
  return record;
};

describe('two names, one person', () => {
  it('folds the spellings that split one name two ways', () => {
    expect(nameKey('أحمد عبد الله  مصطفى حُسنى')).toBe(nameKey('احمد عبدالله مصطفي حسني'));
    expect(nameKey('علاء نور الدين')).toBe(nameKey('علا نورالدين'));
    expect(nameKey('هبة أبو زيد')).toBe(nameKey('هبه ابوزيد'));
  });

  it('matches whole names, and a longer one that starts with four of the same', () => {
    expect(matchNames('سامي فؤاد نبيل رشدي', 'سامى فؤاد نبيل رشدى')).toBe('fullName');
    expect(matchNames('سامي فؤاد نبيل رشدي', 'سامي فؤاد نبيل رشدي عطية')).toBe('firstNames');
    expect(matchNames('سامي فؤاد', 'سامي فؤاد')).toBe('fullName');
  });

  it('does not call three names in common, or one name alone, a person', () => {
    expect(matchNames('سامي فؤاد نبيل', 'سامي فؤاد نبيل رشدي')).toBeNull();
    expect(matchNames('سامي فؤاد نبيل رشدي', 'سامي فؤاد نبيل عطية')).toBeNull();
    expect(matchNames('سامي', 'سامي')).toBeNull();
  });

  it('gives two matching names one lookup key, so the database finds what the rule accepts', () => {
    const [a, b] = ['سامي فؤاد نبيل رشدي', 'سامى فؤاد نبيل رشدى عطية'];
    expect(matchNames(a, b)).not.toBeNull();
    expect(nameLookupKey(a)).toBe(nameLookupKey(b));
  });
});

describe('the words of the sheet', () => {
  it.each([
    ['لائق', 'passed'],
    ['لأئق', 'passed'],
    ['لا ئق', 'passed'],
    ['لا مانع', 'passed'],
    ['لامانع', 'passed'],
    ['ناجح', 'passed'],
    ['مرفوض', 'rejected'],
    ['راسب', 'rejected'],
    ['غير لائق', 'rejected'],
    ['يعاد الكشف', 'other'],
  ])('reads «%s» as %s', (text, result) => {
    expect(phaseResult(text)).toBe(result);
  });

  it('knows each column by its header, whatever the spelling of ى and ي', () => {
    expect(roleOfHeader('الإسم')).toBe('fullName');
    expect(roleOfHeader('الاسم')).toBe('fullName');
    expect(roleOfHeader('موقف الأمنى')).toBe('securityCheck');
    expect(roleOfHeader('موقف الامني')).toBe('securityCheck');
    expect(roleOfHeader('رقم الملف')).toBeNull();
  });
});

describe('how an old application ended', () => {
  it('is rejected, at the first phase that said no', () => {
    const record = only({ firstInterview: 'لائق', securityCheck: 'مرفوض', medicalCheck: 'مرفوض' });
    expect(record).toMatchObject({ outcome: 'rejected', rejectedAt: 'securityCheck' });
  });

  it('is hired when the sheet says so, and still says where a phase had refused them', () => {
    const record = only({ medicalCheck: 'مرفوض', hiring: 'تم التعين' });
    expect(record).toMatchObject({ outcome: 'hired', rejectedAt: 'medicalCheck' });
  });

  it('is not guessed: no refusal and no hiring is «not hired», an unknown word stays as typed', () => {
    expect(only({ firstInterview: 'لائق' })).toMatchObject({
      outcome: 'notHired',
      rejectedAt: null,
    });
    expect(only({ hiring: 'جاهز للتعيين' }).outcome).toBe('readyToHire');
    const unknown = only({ medicalCheck: 'يعاد الكشف' });
    expect(unknown.outcome).toBe('notHired');
    expect(unknown.phases).toEqual([
      { phase: 'medicalCheck', result: 'other', text: 'يعاد الكشف' },
    ]);
  });
});

describe('the lines of one sheet', () => {
  const sheet = [
    line(2, { fullName: 'سامي فؤاد نبيل رشدي', jobTitle: 'سائق', site: 'طنطا' }),
    line(3, { fullName: 'سامي فؤاد نبيل رشدي', jobTitle: 'سائق', site: 'طنطا' }),
    line(4, { fullName: 'سامي فؤاد نبيل رشدي', jobTitle: 'حارس', site: 'طنطا' }),
    line(5, { jobTitle: 'سائق' }),
  ];

  it('keeps a line written twice once, two applications apart, and leaves the nameless out', () => {
    const { records, repeatedLines, namelessLines } = buildRecords(sheet);
    expect(records.map((r) => r.row)).toEqual([2, 4]);
    expect({ repeatedLines, namelessLines }).toEqual({ repeatedLines: 1, namelessLines: 1 });
  });

  it('names each line the same way on every upload, so a corrected one updates and never doubles', () => {
    const [before] = buildRecords(sheet).records;
    const [again] = buildRecords(sheet).records;
    expect(again).toEqual(before);
    const [corrected] = buildRecords([
      line(9, { fullName: 'سامى فؤاد نبيل رشدى', jobTitle: 'سائق', site: 'طنطا', notes: 'تصحيح' }),
    ]).records;
    expect(corrected?.id).toBe(before?.id);
    expect(corrected?.contentHash).not.toBe(before?.contentHash);
  });
});
