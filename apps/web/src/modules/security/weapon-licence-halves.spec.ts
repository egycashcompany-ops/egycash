// The halves rule as the FORM applies it (SEC-3w).
//
// The server already refuses a field of the wrong half with a 400, and
// `apps/api/.../weapon-license.service.spec.ts` pins that. This is the other side of it: a clerk
// switching a mis-filed licence from company-held to personal should see «مؤمنة» and the renewal
// date go, rather than send them and be told off.
//
// The assertions that earn this file are the expiry and the ISSUE DATE surviving the switch. The
// owner's «رخص السلاح» prints both under «عهدة الشركة» only, so every instinct — and the first
// draft of the contract — says to clear them with the rest of the company half. The live data says
// otherwise, twice: 123 of the 192 personal licences carry an expiry (ADR-042), and 33 of the 251
// rows on his own weapon sheets carry «إعفاء ق . م» together with «تاريخ الاصدار» (owner,
// 2026-12-28: «انا عاوزها زي مهي كدا دي مش اخطاء»). Clearing either here would lose a date the
// clerk had just typed, silently, on a form that looked like it was only correcting a mistake.
import { describe, expect, it } from 'vitest';
import { withOwnership, type FormState } from './components/WeaponLicenseDialog';

const filled: FormState = {
  employeeId: '65b000000000000000000001',
  // The licence's own number belongs to NEITHER half, so switching ownership must not touch it.
  licenseNumber: '493/2',
  ownership: 'company',
  weaponRef: 'W-991',
  notes: 'سلاح عهدة',
  expiresAt: '2027-06-30',
  kind: 'secured',
  issuedAt: '2024-01-01',
  renewedAt: '2026-01-01',
  militaryExemption: true,
  renewed: true,
};

describe('withOwnership', () => {
  it('clears «إعفاء ق م» and «تم التجديد» when a licence becomes company-held', () => {
    const next = withOwnership({ ...filled, ownership: 'personal' }, 'company');

    expect(next.ownership).toBe('company');
    expect(next.militaryExemption).toBe(false);
    expect(next.renewed).toBe(false);
    // The company half it is moving INTO is left exactly as the clerk typed it.
    expect(next.kind).toBe('secured');
    expect(next.issuedAt).toBe('2024-01-01');
    expect(next.renewedAt).toBe('2026-01-01');
  });

  it('clears the kind and the renewal date when a licence becomes personal', () => {
    const next = withOwnership(filled, 'personal');

    expect(next.ownership).toBe('personal');
    expect(next.kind).toBe('');
    expect(next.renewedAt).toBe('');
    // The licence's own number is on the licence, not on either half of it.
    expect(next.licenseNumber).toBe('493/2');
    expect(next.militaryExemption).toBe(true);
    expect(next.renewed).toBe(true);
  });

  it('KEEPS the expiry across the switch, in both directions', () => {
    // The regression this file exists for — see the header.
    expect(withOwnership(filled, 'personal').expiresAt).toBe('2027-06-30');
    expect(withOwnership({ ...filled, ownership: 'personal' }, 'company').expiresAt).toBe(
      '2027-06-30',
    );
  });

  it('KEEPS the issue date across the switch, in both directions', () => {
    // The owner's 33 rows: «إعفاء ق . م» and «تاريخ الاصدار» on one licence. A clerk ticking the
    // exemption on a row that already carries its issue date must not watch the date vanish.
    expect(withOwnership(filled, 'personal').issuedAt).toBe('2024-01-01');
    expect(withOwnership({ ...filled, ownership: 'personal' }, 'company').issuedAt).toBe(
      '2024-01-01',
    );
  });

  it('keeps the holder, the weapon and the notes, which belong to neither half', () => {
    const next = withOwnership(filled, 'personal');

    expect(next.employeeId).toBe('65b000000000000000000001');
    expect(next.weaponRef).toBe('W-991');
    expect(next.notes).toBe('سلاح عهدة');
  });
});
