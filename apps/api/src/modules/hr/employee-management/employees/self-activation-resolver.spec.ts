// Reading an employee's own digits. «تفعيل الحساب» compares three numbers a person typed on
// their phone to three the company stored, and the comparison must survive the alphabet and the
// habits of the person typing: Arabic-Indic numerals, spaces, dashes and a country code.
//
// Refusing «٠١٠١٢٣٤٥٦٧٨» for not looking like «01012345678» would be refusing an employee their
// own account over a keyboard layout. The behaviour of the WHOLE route is proved against a real
// database in `tests/integration/auth-self-activation.spec.ts`; these are the two pure functions
// the match rests on.
import { describe, expect, it } from 'vitest';
import { digitsOf, phoneTail } from './self-activation-resolver';

describe('digitsOf', () => {
  it('keeps digits and drops everything else', () => {
    expect(digitsOf(' 2900-1011 201234 ')).toBe('29001011201234');
    expect(digitsOf('+20 (101) 234-5678')).toBe('201012345678');
  });

  it('reads Arabic-Indic and Eastern Arabic-Indic numerals as the same digits', () => {
    expect(digitsOf('٢٩٠٠١٠١١٢٠١٢٣٤')).toBe('29001011201234');
    expect(digitsOf('۰۱۰۱۲۳۴۵۶۷۸')).toBe('01012345678');
    // Mixed, which is what a phone keyboard actually produces.
    expect(digitsOf('٠١٠1234٥٦٧٨')).toBe('01012345678');
  });

  it('is empty for a string with no digits at all', () => {
    expect(digitsOf('لا يوجد')).toBe('');
    expect(digitsOf('')).toBe('');
  });
});

describe('phoneTail', () => {
  it('makes every way of writing one Egyptian mobile the same number', () => {
    const tails = [
      '01012345678',
      '+201012345678',
      '00201012345678',
      '201012345678',
      '0101 234 5678',
      '٠١٠١٢٣٤٥٦٧٨',
    ].map(phoneTail);
    expect(new Set(tails).size).toBe(1);
    expect(tails[0]).toBe('012345678');
  });

  it('keeps a short number whole rather than inventing a tail', () => {
    expect(phoneTail('12345')).toBe('12345');
  });

  it('still tells two different mobiles apart', () => {
    expect(phoneTail('01012345678')).not.toBe(phoneTail('01112345678'));
    expect(phoneTail('01012345678')).not.toBe(phoneTail('01012345679'));
  });
});
