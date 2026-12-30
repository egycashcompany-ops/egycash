import { describe, expect, it } from 'vitest';
import { type EmployeeIdCardDataDto } from '@ecms/contracts';
import { cardJobTitle } from './card-job-title';
import { faceOf } from './IdCardPreview';

describe('the job title on the company ID card', () => {
  it.each([
    ['اخصائى صراف الى ( موتوسيكل )', 'اخصائى صراف الى'],
    ['سائق (فترة مسائية) أول', 'سائق أول'],
    ['محاسب [الفروع]', 'محاسب'],
    ['مدير (المقر (الرئيسي))', 'مدير'],
    ['فرد أمن - (بوابة)', 'فرد أمن'],
    ['فرد أمن ( بوابة', 'فرد أمن'],
    ['Driver (night shift)', 'Driver'],
  ])('leaves out what is between brackets: %s', (title, printed) => {
    expect(cardJobTitle(title)).toBe(printed);
  });

  it.each([
    'قائد طاقم صراف الى',
    'قائد طاقم صراف آلي',
    'قائد طاقم ( موتوسيكل )',
    'قائد  طاقم نقل أموال',
    'قائد طاقم',
  ])('says «قائد طاقم» alone for a crew leader: %s', (title) => {
    expect(cardJobTitle(title)).toBe('قائد طاقم');
  });

  it.each(['اخصائى صراف الى', 'أمين خزينة أول', 'نائب قائد طاقم صراف', 'قائد طاقمين', ''])(
    'leaves every other title as it is: %s',
    (title) => {
      expect(cardJobTitle(title)).toBe(title);
    },
  );

  it('keeps a title that is nothing but brackets, rather than printing no job', () => {
    expect(cardJobTitle('(موتوسيكل)')).toBe('(موتوسيكل)');
  });

  it('is what the card draws, and the job itself is untouched', () => {
    const jobTitle = { ar: 'اخصائى صراف الى ( موتوسيكل )', en: 'ATM specialist (motorcycle)' };
    const data = { jobTitle } as EmployeeIdCardDataDto;
    expect(faceOf(data, 'ar').job).toBe('اخصائى صراف الى');
    expect(
      faceOf({ jobTitle: { ar: '', en: jobTitle.en } } as EmployeeIdCardDataDto, 'en').job,
    ).toBe('ATM specialist');
    expect(jobTitle.ar).toBe('اخصائى صراف الى ( موتوسيكل )');
  });
});
