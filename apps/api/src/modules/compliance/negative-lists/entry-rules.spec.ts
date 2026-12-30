import { describe, expect, it } from 'vitest';
import { Types } from 'mongoose';
import { ListComplianceEntriesQuerySchema, type ListComplianceEntriesQuery } from '@ecms/contracts';
import { entryFacts, entryFilter, maskedIdPattern, rowsOf } from './entry-rules';

const FOLDER = '64b7f0f0f0f0f0f0f0f0f0f0';

const query = (input: Record<string, unknown>): ListComplianceEntriesQuery =>
  ListComplianceEntriesQuerySchema.parse({ list: 'persons', ...input });

describe('what a row stores beside its cells', () => {
  it('reads every day out of the text, the first of them for the order', () => {
    const facts = entryFacts('persons', {
      name: 'اسم تجريبي',
      publishedOn: '26/4/2018\nمد القرار\n16-04-2023',
    });
    expect(facts.days).toEqual(['2018-04-26', '2023-04-16']);
    expect(facts.firstDay).toBe('2018-04-26');
  });

  it('folds what is searched and what is filtered, and keeps the cell as it was written', () => {
    const facts = entryFacts('persons', {
      name: 'عبد الرحمن أحمد',
      nationality: 'مصرى',
      caseNo: '١٠ لسنة ٢٠٢٠',
    });
    expect(facts.values.name).toBe('عبد الرحمن أحمد');
    expect(facts.searchText.split('|')[0]).toBe('عبدالرحمناحمد');
    expect(facts.choices.nationality).toBe(
      entryFacts('persons', { name: 'x', nationality: 'مصري' }).choices.nationality,
    );
    expect(facts.choices.caseNo).toBe(
      entryFacts('persons', { name: 'x', caseNo: '10 لسنة 2020' }).choices.caseNo,
    );
    expect(facts.choices.country).toBeNull();
  });

  it('stores the list’s own columns and no other list’s', () => {
    const facts = entryFacts('companies', { name: 'شركة', country: 'مصر' });
    expect(Object.keys(facts.values)).not.toContain('country');
    expect(facts.values.address).toBeNull();
  });
});

describe('a national number the list hides', () => {
  it('is found by a whole number, by the four digits it shows', () => {
    const pattern = new RegExp(maskedIdPattern('29001010100001') ?? '');
    expect(pattern.test('**********0001')).toBe(true);
    expect(pattern.test('*******0001')).toBe(true);
    expect(pattern.test('2900**********')).toBe(true);
    expect(pattern.test('**********0002')).toBe(false);
    // A number written whole is found by the text itself, and never by its last digits alone.
    expect(pattern.test('29512310000001')).toBe(false);
    // The cell keeps its digits as they were typed, on whichever keyboard.
    expect(pattern.test('**********٠٠٠١')).toBe(true);
    expect(pattern.test('٢٩٠٠**********')).toBe(true);
    expect(pattern.test('**********۰۰۰۱')).toBe(true);
    expect(pattern.test('**********٠٠٠٢')).toBe(false);
  });

  it('is not guessed from anything shorter than a whole number', () => {
    expect(maskedIdPattern('0001')).toBeNull();
    expect(maskedIdPattern('2900101010000')).toBeNull();
  });
});

describe('what the filters ask', () => {
  it('is of one list of one folder, whoever entered its rows', () => {
    const rows = { folderId: new Types.ObjectId(FOLDER), list: 'persons' };
    expect(rowsOf(FOLDER, 'persons')).toEqual(rows);
    expect(entryFilter(FOLDER, query({}))).toEqual(rows);
  });

  it('looks for every word of a search, in any order, folded', () => {
    expect(entryFilter(FOLDER, query({ search: 'أحمد  عبد*' }))).toMatchObject({
      $and: [{ searchText: { $regex: 'احمد' } }, { searchText: { $regex: 'عبد' } }],
    });
  });

  it('finds nothing for a search with no letter or digit in it, and everything for none', () => {
    expect(entryFilter(FOLDER, query({ search: '***' }))).toMatchObject({
      $and: [{ _id: { $in: [] } }],
    });
    expect(entryFilter(FOLDER, query({ search: '  ' }))).not.toHaveProperty('$and');
    expect(entryFilter(FOLDER, query({}))).not.toHaveProperty('$and');
  });

  it('asks for one day inside the range, not one after its start and another before its end', () => {
    const filter = entryFilter(FOLDER, query({ from: '2020-01-01', to: '2020-12-31' })) as {
      $and: unknown[];
    };
    expect(filter.$and).toEqual([
      { days: { $elemMatch: { $gte: '2020-01-01', $lte: '2020-12-31' } } },
    ]);
  });

  it('matches a choice by its folded value', () => {
    expect(entryFilter(FOLDER, query({ nationality: 'مصري' }))).toMatchObject({
      $and: [{ 'choices.nationality': 'مصري' }],
    });
  });
});
