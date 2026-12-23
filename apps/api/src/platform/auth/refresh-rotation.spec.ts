// The rule a presented refresh token is judged by (ADR-006, amended 2026-12-23), over a browser that
// loses answers and over a copy of its cookie. The renewal itself, with its session row, is
// tests/integration/platform.spec.ts.
import { describe, expect, it } from 'vitest';
import { exchanged, keepsItsToken, MIN_TOKEN_AGE_MS, standingOf } from './refresh-rotation';

const T0 = new Date('2026-12-23T10:00:00Z');
const after = (ms: number): Date => new Date(T0.getTime() + ms);
const fresh = { currentTokenHash: 'c0', usedTokenHashes: [] as string[], rotatedAt: T0 };

describe('what a presented token is', () => {
  const session = exchanged(exchanged(fresh, 'c0', 'c1', T0), 'c1', 'c2', T0);

  it('the newest is current, the one it was issued for is still good, older ones are not', () => {
    expect(session).toEqual({
      currentTokenHash: 'c2',
      usedTokenHashes: ['c0', 'c1'],
      rotatedAt: T0,
    });
    expect(['c2', 'c1', 'c0'].map((hash) => standingOf(session, hash))).toEqual([
      'current',
      'previous',
      'reused',
    ]);
  });

  it('a session that has never exchanged its token has no previous one', () => {
    expect(standingOf(fresh, 'c1')).toBe('reused');
  });
});

describe('a browser that lost the answer', () => {
  it('comes back with the previous token, as often as it keeps losing the new one', () => {
    let session = exchanged(fresh, 'c0', 'lost-1', T0);
    for (const issued of ['lost-2', 'lost-3', 'kept']) {
      expect(standingOf(session, 'c0')).toBe('previous');
      session = exchanged(session, 'c0', issued, T0);
    }
    expect(session.usedTokenHashes).toEqual(['lost-1', 'lost-2', 'lost-3', 'c0']);
    expect(standingOf(session, 'kept')).toBe('current');
  });

  it('does not fall out of the bounded list, however often it comes back', () => {
    let session = exchanged(fresh, 'c0', 'lost', T0);
    for (let i = 0; i < 50; i += 1) session = exchanged(session, 'c0', `lost-${i}`, T0);
    expect(session.usedTokenHashes).toHaveLength(20);
    expect(standingOf(session, 'c0')).toBe('previous');
  });
});

describe('a copy and its owner cannot both go on, whoever renews first', () => {
  it('when the copy is of the current token', () => {
    // The copy renews, then its owner, who still holds the same token: the copy cannot go on.
    const byCopy = exchanged(fresh, 'c0', 'copy-1', T0);
    const byOwner = exchanged(byCopy, 'c0', 'owner-1', T0);
    expect(standingOf(byOwner, 'copy-1')).toBe('reused');
    // Or the copy gets a second renewal in first: then it is the owner's token that is refused.
    expect(standingOf(exchanged(byCopy, 'copy-1', 'copy-2', T0), 'c0')).toBe('reused');
  });

  it('when the copy is of the previous token', () => {
    const owner = exchanged(fresh, 'c0', 'owner-1', T0);
    const copy = exchanged(owner, 'c0', 'copy-1', T0);
    expect(standingOf(copy, 'owner-1')).toBe('reused');
  });
});

describe('a young token is renewed as it is', () => {
  it('for longer than a browser takes to write a cookie down', () => {
    // Chromium: killed 25 seconds after a renewal it came back with the old one, after 45 the new.
    expect(MIN_TOKEN_AGE_MS).toBeGreaterThanOrEqual(45_000);
  });

  it('for a minute, and only while it is the current one', () => {
    const session = exchanged(fresh, 'c0', 'c1', T0);
    const keeps = (standing: 'current' | 'previous', age: number) =>
      keepsItsToken(session, standing, { now: after(age), lostRace: false });
    expect(keeps('current', MIN_TOKEN_AGE_MS - 1)).toBe(true);
    expect(keeps('current', MIN_TOKEN_AGE_MS)).toBe(false);
    expect(keeps('previous', 1)).toBe(false);
  });

  it('so is one that another renewal exchanged at the same moment, unless it is an old one', () => {
    const session = exchanged(fresh, 'c0', 'c1', T0);
    expect(keepsItsToken(session, 'previous', { now: T0, lostRace: true })).toBe(true);
    expect(keepsItsToken(session, 'reused', { now: T0, lostRace: true })).toBe(false);
  });

  it('never on a session from before the date was kept: its first renewal exchanges it', () => {
    const older = { currentTokenHash: 'c0', usedTokenHashes: [] };
    expect(keepsItsToken(older, 'current', { now: T0, lostRace: false })).toBe(false);
  });
});
