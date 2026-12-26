// A bank's mark must never sit beside another owner's gold, so the names that look alike are the
// ones checked here, and every mark the list names has its file.
import { existsSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { BANK_LOGO_KEYS, bankLogoUrl, bankOf } from './bank-logos';

const FOLDER = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../public/bank-logos');

describe('a bank is recognised by its name', () => {
  it.each([
    ['البنك الأهلي المصري', 'nbe'],
    ['البنك الاهلى المصرى', 'nbe'],
    ['بنك الأهلي المصري - فرع القاهرة', 'nbe'],
    ['البنك الأهلي', 'nbe'],
    ['البنك الأهلي الكويتي - مصر', 'abk'],
    ['بنك قطر الوطني الأهلي', 'qnb'],
    ['QNB الأهلي', 'qnb'],
    ['بنك مصر', 'bm'],
    ['Banque Misr', 'bm'],
    ['البنك التجاري الدولي (CIB)', 'cib'],
    ['cib', 'cib'],
    ['البنك العربي الأفريقي الدولي', 'aaib'],
    ['المصرف العربي الدولي', 'aib'],
    ['البنك العربي', 'arab'],
    ['بنك الشركة المصرفية العربية الدولية', 'saib'],
    ['مصرف أبو ظبي الإسلامي', 'adib'],
    ['بنك أبوظبي الأول', 'fab'],
    ['بنك أبوظبي التجاري', 'adcb'],
    ['Crédit Agricole Egypt', 'ca'],
    ['بنك التعمير و الاسكان', 'hdb'],
  ])('%s', (name, bank) => {
    expect(bankOf(name)).toBe(bank);
  });

  it.each([
    'بنك مصر إيران للتنمية',
    'البنك الأهلي السعودي',
    'البنك العربي الوطني',
    'صندوق استثمار في الذهب - أمين الحفظ بنك مصر',
    'شركة الأهلي للذهب',
    'CIB للسبائك',
    'شركة مصر للذهب',
    'بنك',
    '',
  ])('leaves «%s» without a mark', (name) => {
    expect(bankOf(name)).toBeNull();
    expect(bankLogoUrl(name)).toBeNull();
  });
});

describe('the marks ship with the client', () => {
  it.each(BANK_LOGO_KEYS)('%s has its file', (key) => {
    expect(existsSync(resolve(FOLDER, `${key}.webp`))).toBe(true);
  });

  it('ships no file that no bank uses', () => {
    expect(readdirSync(FOLDER).sort()).toEqual(BANK_LOGO_KEYS.map((key) => `${key}.webp`).sort());
  });
});
