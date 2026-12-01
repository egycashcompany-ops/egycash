// What the generate request refuses before anything is read (SEC-2a).
//
// Two rules live in the schema rather than the service, because both are about the SHAPE of the
// request and neither needs a database to decide: a letter that signs for one man cannot name
// two, and the same man twice is two rows asking the station about one person.
import { describe, expect, it } from 'vitest';
import {
  GenerateSecurityLicenceLetterSchema,
  SECURITY_LICENCE_LETTER_KINDS,
  SECURITY_LICENCE_LETTER_MAX_ROWS,
  SINGLE_PERSON_LETTER_KINDS,
  isSinglePersonLetter,
} from './security-licence-letters.js';

const ID = (n: number): string => `65b0000000000000000000${String(n).padStart(2, '0')}`;

const parse = (kind: string, employeeIds: string[]) =>
  GenerateSecurityLicenceLetterSchema.safeParse({ kind, employeeIds });

describe('which letters name one person', () => {
  it('is the three that carry a signature under the row', () => {
    expect([...SINGLE_PERSON_LETTER_KINDS].sort()).toEqual([
      'companyRequestSigned',
      'criminalRecordCheck',
      'stationReferral',
    ]);
    // And the batch sheet is the one that does not.
    expect(isSinglePersonLetter('companyRequest')).toBe(false);
  });

  it('accounts for every kind — a fifth letter must decide which it is', () => {
    for (const kind of SECURITY_LICENCE_LETTER_KINDS) {
      expect(typeof isSinglePersonLetter(kind), kind).toBe('boolean');
    }
  });
});

describe('GenerateSecurityLicenceLetterSchema', () => {
  it('takes one person for a single-person letter', () => {
    for (const kind of SINGLE_PERSON_LETTER_KINDS) {
      expect(parse(kind, [ID(1)]).success, kind).toBe(true);
    }
  });

  it('refuses two people on a letter signed for one', () => {
    for (const kind of SINGLE_PERSON_LETTER_KINDS) {
      const result = parse(kind, [ID(1), ID(2)]);
      expect(result.success, kind).toBe(false);
      if (!result.success) {
        expect(JSON.stringify(result.error.issues), kind).toContain('exactly one person');
      }
    }
  });

  it('takes many on the batch sheet, up to the cap', () => {
    const many = Array.from({ length: SECURITY_LICENCE_LETTER_MAX_ROWS }, (_, i) => ID(i + 1));
    expect(parse('companyRequest', many).success).toBe(true);
    expect(parse('companyRequest', [...many, ID(99)]).success).toBe(false);
  });

  it('refuses the same person twice on one letter', () => {
    const result = parse('companyRequest', [ID(1), ID(2), ID(1)]);
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(JSON.stringify(result.error.issues)).toContain('twice');
    }
  });

  it('refuses a letter for nobody, and an unknown kind', () => {
    expect(parse('companyRequest', []).success).toBe(false);
    expect(parse('somethingElse', [ID(1)]).success).toBe(false);
  });

  it('refuses an id that is not an id, and anything it was not asked for', () => {
    expect(parse('companyRequest', ['not-an-id']).success).toBe(false);
    expect(
      GenerateSecurityLicenceLetterSchema.safeParse({
        kind: 'companyRequest',
        employeeIds: [ID(1)],
        // `.strict()` — a field nobody declared is a client sending something we do not honour.
        notes: 'please hurry',
      }).success,
    ).toBe(false);
  });
});
