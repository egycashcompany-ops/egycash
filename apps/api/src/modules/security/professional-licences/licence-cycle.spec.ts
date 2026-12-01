// The two rules the licence register rests on, as functions (SEC-2).
//
// The chain itself is pinned in the contract's spec; these are the two decisions the SERVICE makes
// that the contract cannot, because both need to look at a stored row:
//
//   · `cycleIsOver` — may a fresh cycle be opened for this person? Get it wrong one way and a
//     guard collects two live extractions, so «فين رخصة فلان؟» has two answers; wrong the other
//     way and a licence that lapsed last year can never be extracted again.
//   · `movesBackwards` — must this move say why? A refusal and a correction are the two things
//     somebody asks about later.
import { describe, expect, it } from 'vitest';
import { PROFESSIONAL_LICENCE_STATUSES, type ProfessionalLicenceStatus } from '@ecms/contracts';
import { cycleIsOver, movesBackwards } from './licence.service';

const TODAY = '2026-12-01';

const row = (status: ProfessionalLicenceStatus, expiresAt: Date | null = null) => ({
  status,
  expiresAt,
});

describe('cycleIsOver', () => {
  it('is over when the station refused it — the next attempt is a new cycle', () => {
    expect(cycleIsOver(row('rejected'), TODAY)).toBe(true);
  });

  it('is over when the licence was issued and has lapsed', () => {
    expect(cycleIsOver(row('issued', new Date('2026-11-30T00:00:00.000Z')), TODAY)).toBe(true);
  });

  it('is NOT over on the expiry day itself — a licence expiring today has not expired', () => {
    expect(cycleIsOver(row('issued', new Date('2026-12-01T00:00:00.000Z')), TODAY)).toBe(false);
  });

  it('is NOT over for an issued licence with no expiry on file', () => {
    // The register cannot say it has ended, and opening a second cycle against it would put two
    // live extractions on one guard — the same reading the weapon register gives a dateless one.
    expect(cycleIsOver(row('issued', null), TODAY)).toBe(false);
  });

  it('is NOT over at any step still being worked', () => {
    for (const status of PROFESSIONAL_LICENCE_STATUSES) {
      if (status === 'rejected' || status === 'issued') continue;
      // Even with a date on the row: an expiry typed while the packet is still at the station
      // belongs to the licence being extracted, not to one that has run out.
      expect(cycleIsOver(row(status, new Date('2020-01-01T00:00:00.000Z')), TODAY), status).toBe(
        false,
      );
    }
  });
});

describe('movesBackwards', () => {
  it('is true for every one-step correction along the chain', () => {
    expect(movesBackwards('documentsGenerated', 'notStarted')).toBe(true);
    expect(movesBackwards('filedWithStation', 'documentsGenerated')).toBe(true);
    expect(movesBackwards('underCriminalCheck', 'filedWithStation')).toBe(true);
    expect(movesBackwards('issued', 'underCriminalCheck')).toBe(true);
  });

  it('is false for every forward step', () => {
    expect(movesBackwards('notStarted', 'documentsGenerated')).toBe(false);
    expect(movesBackwards('documentsGenerated', 'filedWithStation')).toBe(false);
    expect(movesBackwards('filedWithStation', 'underCriminalCheck')).toBe(false);
    expect(movesBackwards('underCriminalCheck', 'issued')).toBe(false);
  });

  it('is false for the refusal in either direction — it is not a step on the chain', () => {
    // «مرفوضة» sits last in the vocabulary and is not "after" «صادرة». The service demands a
    // reason for it in its own right, which is why this does not have to call it backwards.
    expect(movesBackwards('filedWithStation', 'rejected')).toBe(false);
    expect(movesBackwards('underCriminalCheck', 'rejected')).toBe(false);
    expect(movesBackwards('rejected', 'filedWithStation')).toBe(false);
  });
});
