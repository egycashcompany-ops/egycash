// When the card asks the server where the phone is, and how long it may repeat the answer.
//
// The two failures it stands between: asking at every tremble of the GPS, on a phone network at the
// hour everybody arrives; and going on saying «outside» to somebody who has walked in.
import { describe, expect, it } from 'vitest';
import { type MobilePunchPlaceDto } from '@ecms/contracts';
import { type Fix } from './geolocation';
import {
  answersFor,
  PLACE_ANSWER_WITHIN_MS,
  PLACE_ASK_GAP_MS,
  PLACE_RETRY_MS,
  placeShown,
  shouldAskPlace,
  type PlaceAnswer,
} from './punch-place';

const NOW = Date.parse('2026-12-28T05:05:00Z');
const outside: MobilePunchPlaceDto = {
  inside: false,
  area: { name: 'فرع المعادي', distanceMeters: 120 },
};

/** A position `meters` north of the first one. */
const fixAt = (meters: number, accuracyMeters = 12): Fix => ({
  lat: 30.0444 + meters / 111_195,
  lng: 31.2357,
  accuracyMeters,
  fixedAt: new Date(NOW),
});
const answer = (over: Partial<PlaceAnswer> = {}): PlaceAnswer => ({
  fix: fixAt(0),
  place: outside,
  at: NOW,
  ...over,
});

describe('an answer is for the spot it was asked about', () => {
  it('holds while the position trembles, and not once the person has moved', () => {
    expect(answersFor(answer(), fixAt(4), NOW)).toBe(true);
    expect(answersFor(answer(), fixAt(6), NOW)).toBe(false);
  });

  it('does not hold when the position became much finer: less is forgiven past the edge', () => {
    // 80 m and 40 m are both forgiven 25; 8 m is forgiven 8.
    expect(answersFor(answer({ fix: fixAt(0, 80) }), fixAt(0, 40), NOW)).toBe(true);
    expect(answersFor(answer({ fix: fixAt(0, 80) }), fixAt(0, 8), NOW)).toBe(false);
  });

  it('does not hold at the edge when a finer position turns the verdict over', () => {
    const at = (inside: boolean, distanceMeters: number, asked: Fix): PlaceAnswer =>
      answer({ fix: asked, place: { inside, area: { name: 'المقر', distanceMeters } } });
    // Ten metres past the edge: accepted at ±12, refused at ±8.
    expect(answersFor(at(true, 10, fixAt(0, 12)), fixAt(0, 12), NOW)).toBe(true);
    expect(answersFor(at(true, 10, fixAt(0, 12)), fixAt(0, 8), NOW)).toBe(false);
    expect(answersFor(at(true, 22, fixAt(0, 25)), fixAt(0, 20), NOW)).toBe(false);
    // Three steps back are three metres farther.
    expect(answersFor(at(true, 10, fixAt(0, 12)), fixAt(4, 12), NOW)).toBe(false);
    // And the other way: refused at ±8, accepted at ±12.
    expect(answersFor(at(false, 10, fixAt(0, 8)), fixAt(0, 8), NOW)).toBe(true);
    expect(answersFor(at(false, 10, fixAt(0, 8)), fixAt(0, 12), NOW)).toBe(false);
  });

  it('always holds for the very position it was asked about, or the card would ask for ever', () => {
    // The server's verdict on the true distance, and the whole metres it answers with.
    for (let distance = 0; distance <= 60; distance += 0.1) {
      for (const accuracy of [1, 5.4, 12, 24.9, 25, 60, 100]) {
        const fix = fixAt(0, accuracy);
        const inside = distance <= Math.min(25, accuracy);
        const place = { inside, area: { name: 'المقر', distanceMeters: Math.round(distance) } };
        expect(answersFor(answer({ fix, place }), fix, NOW)).toBe(true);
      }
    }
  });

  it('holds when no area is active: there is no edge to cross', () => {
    const none = answer({ place: { inside: false, area: null } });
    expect(answersFor(none, fixAt(3, 8), NOW)).toBe(true);
  });

  it('is asked for again after a minute standing still: HR may have redrawn the area', () => {
    expect(answersFor(answer(), fixAt(0), NOW + 60_000)).toBe(true);
    expect(answersFor(answer(), fixAt(0), NOW + 60_001)).toBe(false);
  });
});

describe('what stays on the card', () => {
  it('says nothing before an answer', () => {
    expect(placeShown(null, fixAt(0), NOW)).toBeNull();
  });

  it('keeps the last answer while the next is on its way, so the line does not blink', () => {
    expect(placeShown(answer(), fixAt(40), NOW + 5_000)).toBe(outside);
  });

  it('takes it down when no next one comes: «outside» is not said to somebody who walked in', () => {
    expect(placeShown(answer(), fixAt(40), NOW + 15_001)).toBeNull();
    // Standing where it was asked, it is still true.
    expect(placeShown(answer(), fixAt(2), NOW + 40_000)).toBe(outside);
  });

  it('does not blink at the minute it is renewed, and does not outlive a network that is gone', () => {
    expect(answersFor(answer(), fixAt(0), NOW + 62_000)).toBe(false);
    expect(placeShown(answer(), fixAt(0), NOW + 62_000)).toBe(outside);
    expect(placeShown(answer(), fixAt(0), NOW + 75_001)).toBeNull();
  });

  it('dates an answer by when it was asked: one that took forty seconds is not shown', () => {
    const late = answer({ at: NOW - 40_000 });
    expect(placeShown(late, fixAt(300), NOW)).toBeNull();
  });
});

describe('when to ask', () => {
  const ask = (over: Partial<Parameters<typeof shouldAskPlace>[0]> = {}): boolean =>
    shouldAskPlace({
      ready: true,
      asking: false,
      fix: fixAt(0),
      answer: null,
      askedAt: 0,
      failedAt: 0,
      now: NOW,
      ...over,
    });

  it('asks once there is a position, and only when a punch is on offer', () => {
    expect(ask()).toBe(true);
    expect(ask({ fix: null })).toBe(false);
    expect(ask({ ready: false })).toBe(false);
  });

  it('asks one at a time, and not again for a spot already answered', () => {
    expect(ask({ asking: true })).toBe(false);
    expect(ask({ answer: answer() })).toBe(false);
    expect(ask({ answer: answer(), fix: fixAt(30) })).toBe(true);
  });

  it('gives an ask up before the next one is due, so one lost at the gate is not the last', () => {
    expect(PLACE_ANSWER_WITHIN_MS).toBeLessThan(PLACE_RETRY_MS);
  });

  it('leaves a gap between two asks, and a longer one after an ask that failed', () => {
    const moved = { answer: answer(), fix: fixAt(30) };
    expect(ask({ ...moved, askedAt: NOW - PLACE_ASK_GAP_MS + 1 })).toBe(false);
    expect(ask({ ...moved, askedAt: NOW - PLACE_ASK_GAP_MS })).toBe(true);
    expect(ask({ askedAt: NOW - 10_000, failedAt: NOW - PLACE_RETRY_MS + 1 })).toBe(false);
    expect(ask({ askedAt: NOW - 20_000, failedAt: NOW - PLACE_RETRY_MS })).toBe(true);
  });

  it('never passes the server’s limit of twenty a minute, however fast the person walks', () => {
    let askedAt = 0;
    let asked = 0;
    for (let ms = 0; ms < 60_000; ms += 250) {
      if (ask({ answer: answer(), fix: fixAt(ms), askedAt, now: NOW + ms })) {
        askedAt = NOW + ms;
        asked += 1;
      }
    }
    expect(asked).toBeLessThanOrEqual(15);
  });
});
