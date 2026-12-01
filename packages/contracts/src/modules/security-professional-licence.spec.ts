// The licence chain — what may follow what (SEC-2, design §5.2, §9 Q3).
//
// The transition map is the only rule in this contract that could be read several ways, and it is
// the one a register's reader relies on: «فين رخصة فلان؟» is answered by the state, and a state
// anybody could set to anything is not an answer. So the map is pinned here, in both directions —
// what it allows, and what it must never allow.
import { describe, expect, it } from 'vitest';
import {
  MoveSecurityProfessionalLicenceSchema,
  PROFESSIONAL_LICENCE_STATUSES,
  PROFESSIONAL_LICENCE_TRANSITIONS,
  UpdateSecurityProfessionalLicenceSchema,
  mayMoveLicenceTo,
  type ProfessionalLicenceStatus,
} from './security-professional-licence.js';

describe('the five steps and the refusal', () => {
  it('runs in the order the owner gave them', () => {
    expect([...PROFESSIONAL_LICENCE_STATUSES]).toEqual([
      'notStarted',
      'documentsGenerated',
      'filedWithStation',
      'underCriminalCheck',
      'issued',
      'rejected',
    ]);
  });

  it('carries no «منتهية» and no «مُجدَّدة» — both are derived, never stored', () => {
    // §9 Q3. An expired licence is `expiresAt` against today; a renewed one is still `issued`.
    expect(PROFESSIONAL_LICENCE_STATUSES).not.toContain('expired');
    expect(PROFESSIONAL_LICENCE_STATUSES).not.toContain('renewed');
  });

  it('gives every step somewhere to go, so no licence is ever stuck', () => {
    for (const status of PROFESSIONAL_LICENCE_STATUSES) {
      expect(PROFESSIONAL_LICENCE_TRANSITIONS[status].length, status).toBeGreaterThan(0);
    }
  });
});

describe('mayMoveLicenceTo — forward', () => {
  it('walks the chain one step at a time', () => {
    expect(mayMoveLicenceTo('notStarted', 'documentsGenerated')).toBe(true);
    expect(mayMoveLicenceTo('documentsGenerated', 'filedWithStation')).toBe(true);
    expect(mayMoveLicenceTo('filedWithStation', 'underCriminalCheck')).toBe(true);
    expect(mayMoveLicenceTo('underCriminalCheck', 'issued')).toBe(true);
  });

  it('never SKIPS a step — a licence cannot be issued before it was filed', () => {
    expect(mayMoveLicenceTo('notStarted', 'filedWithStation')).toBe(false);
    expect(mayMoveLicenceTo('notStarted', 'issued')).toBe(false);
    expect(mayMoveLicenceTo('documentsGenerated', 'underCriminalCheck')).toBe(false);
    expect(mayMoveLicenceTo('documentsGenerated', 'issued')).toBe(false);
    expect(mayMoveLicenceTo('filedWithStation', 'issued')).toBe(false);
  });
});

describe('mayMoveLicenceTo — the refusal', () => {
  it('comes only from the two steps the STATION holds', () => {
    // It is the station that refuses, so a licence cannot be refused before it was filed.
    expect(mayMoveLicenceTo('filedWithStation', 'rejected')).toBe(true);
    expect(mayMoveLicenceTo('underCriminalCheck', 'rejected')).toBe(true);
    expect(mayMoveLicenceTo('notStarted', 'rejected')).toBe(false);
    expect(mayMoveLicenceTo('documentsGenerated', 'rejected')).toBe(false);
    expect(mayMoveLicenceTo('issued', 'rejected')).toBe(false);
  });

  it('ENDS the cycle — a fresh packet is a new row, not this one going round again', () => {
    // Design §3.1: one row per employee per licence cycle. A refusal that could walk back to
    // «المستندات جاهزة» would erase the fact that there had been a refusal at all.
    expect(mayMoveLicenceTo('rejected', 'documentsGenerated')).toBe(false);
    expect(mayMoveLicenceTo('rejected', 'notStarted')).toBe(false);
    // Only the undo remains, to either station step — which it came from is history.
    expect(mayMoveLicenceTo('rejected', 'filedWithStation')).toBe(true);
    expect(mayMoveLicenceTo('rejected', 'underCriminalCheck')).toBe(true);
  });
});

describe('mayMoveLicenceTo — the correction back', () => {
  it('allows exactly ONE step back from each, and no further', () => {
    // A clerk who ticked «مقدَّمة للقسم» by mistake has to be able to take it back; jumping back
    // three would be rewriting history rather than correcting a slip.
    const back: [ProfessionalLicenceStatus, ProfessionalLicenceStatus][] = [
      ['documentsGenerated', 'notStarted'],
      ['filedWithStation', 'documentsGenerated'],
      ['underCriminalCheck', 'filedWithStation'],
      ['issued', 'underCriminalCheck'],
    ];
    for (const [from, to] of back) expect(mayMoveLicenceTo(from, to), `${from}→${to}`).toBe(true);

    const tooFar: [ProfessionalLicenceStatus, ProfessionalLicenceStatus][] = [
      ['filedWithStation', 'notStarted'],
      ['underCriminalCheck', 'notStarted'],
      ['underCriminalCheck', 'documentsGenerated'],
      ['issued', 'filedWithStation'],
      ['issued', 'notStarted'],
    ];
    for (const [from, to] of tooFar)
      expect(mayMoveLicenceTo(from, to), `${from}→${to}`).toBe(false);
  });

  it('never lets a licence move to where it already is', () => {
    for (const status of PROFESSIONAL_LICENCE_STATUSES) {
      expect(mayMoveLicenceTo(status, status), status).toBe(false);
    }
  });

  it('ends the cycle at «صادرة» too — a renewal moves the dates, it does not re-file', () => {
    expect(mayMoveLicenceTo('issued', 'documentsGenerated')).toBe(false);
    expect(mayMoveLicenceTo('issued', 'notStarted')).toBe(false);
    // The undo stands: a licence ticked as issued by mistake goes back under the criminal check.
    expect(mayMoveLicenceTo('issued', 'underCriminalCheck')).toBe(true);
  });
});

describe('the requests', () => {
  it('moves a licence with its version, and refuses a status that is not one', () => {
    expect(
      MoveSecurityProfessionalLicenceSchema.safeParse({ status: 'issued', version: 3 }).success,
    ).toBe(true);
    expect(
      MoveSecurityProfessionalLicenceSchema.safeParse({ status: 'expired', version: 3 }).success,
    ).toBe(false);
    // The version is what optimistic concurrency reads; without it a move is a blind write.
    expect(MoveSecurityProfessionalLicenceSchema.safeParse({ status: 'issued' }).success).toBe(
      false,
    );
  });

  it('does NOT let the row edit carry the status — moving is its own request', () => {
    expect(
      UpdateSecurityProfessionalLicenceSchema.safeParse({
        status: 'issued',
        version: 1,
      }).success,
    ).toBe(false);
  });

  it('takes a date as a Cairo day, and refuses an instant', () => {
    expect(
      UpdateSecurityProfessionalLicenceSchema.safeParse({ expiresAt: '2027-06-30', version: 1 })
        .success,
    ).toBe(true);
    expect(
      UpdateSecurityProfessionalLicenceSchema.safeParse({
        expiresAt: '2027-06-30T00:00:00.000Z',
        version: 1,
      }).success,
    ).toBe(false);
    // Nulling a date is how a clerk removes one they typed by mistake.
    expect(
      UpdateSecurityProfessionalLicenceSchema.safeParse({ expiresAt: null, version: 1 }).success,
    ).toBe(true);
  });
});
