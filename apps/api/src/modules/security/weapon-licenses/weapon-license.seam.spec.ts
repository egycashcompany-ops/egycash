// `liveWeaponLicence` — which of somebody's licences the seam answers with.
//
// Worth its own spec because the answer is PRINTED ON A SIGNED CONTRACT (`employee.weaponLicenseExpiry`,
// ADR-042). A rule that picks the wrong row puts a wrong date on a document somebody signs, and
// nothing downstream can tell that it did.
import { describe, expect, it } from 'vitest';
import { Types } from 'mongoose';
import { liveWeaponLicence } from './weapon-license.seam';
import { type SecurityWeaponLicenseDoc } from './weapon-license.model';

const licence = (overrides: Partial<SecurityWeaponLicenseDoc> = {}): SecurityWeaponLicenseDoc =>
  ({
    _id: new Types.ObjectId(),
    employeeId: new Types.ObjectId(),
    employeeCode: '9910026',
    branchId: null,
    ownership: 'company',
    weaponRef: null,
    notes: null,
    kind: 'secured',
    issuedAt: null,
    renewedAt: null,
    expiresAt: null,
    militaryExemption: null,
    renewed: null,
    isDeleted: false,
    __v: 0,
    createdAt: new Date('2024-01-01T00:00:00.000Z'),
    updatedAt: new Date('2024-01-01T00:00:00.000Z'),
    ...overrides,
  }) as unknown as SecurityWeaponLicenseDoc;

describe('liveWeaponLicence', () => {
  it('is null for somebody holding none', () => {
    expect(liveWeaponLicence([])).toBeNull();
  });

  it('answers with the licence whose expiry is furthest out', () => {
    const facts = liveWeaponLicence([
      licence({ expiresAt: new Date('2025-06-30T00:00:00.000Z'), kind: 'temporary' }),
      licence({ expiresAt: new Date('2027-06-30T00:00:00.000Z'), kind: 'secured' }),
      licence({ expiresAt: new Date('2026-06-30T00:00:00.000Z'), kind: 'temporary' }),
    ]);
    // The one still valid today, not the first row and not the newest one filed.
    expect(facts).toEqual({ ownership: 'company', kind: 'secured', expiresAt: '2027-06-30' });
  });

  it('prefers a dated licence over an undated one, whatever order they arrive in', () => {
    const dated = licence({ expiresAt: new Date('2027-06-30T00:00:00.000Z') });
    const personal = licence({ ownership: 'personal', kind: null, militaryExemption: true });
    expect(liveWeaponLicence([personal, dated])?.expiresAt).toBe('2027-06-30');
    expect(liveWeaponLicence([dated, personal])?.expiresAt).toBe('2027-06-30');
  });

  it('still answers for a personal licence, which carries no expiry at all', () => {
    // «this person holds a personal licence, no date on file» is a truer answer than «no licence»:
    // the contract prints an empty date either way, but a report asking who is armed is not lied to.
    expect(liveWeaponLicence([licence({ ownership: 'personal', kind: null })])).toEqual({
      ownership: 'personal',
      kind: null,
      expiresAt: null,
    });
  });

  it('answers a date, never an instant', () => {
    // The consumer formats it as a day. An ISO instant would print a timezone's worth of wrong.
    expect(
      liveWeaponLicence([licence({ expiresAt: new Date('2027-06-30T00:00:00.000Z') })])?.expiresAt,
    ).toBe('2027-06-30');
  });
});
