// «Am I inside?», asked of the server while the person walks in — when to ask, and how long an answer
// may be shown.
//
// The server measures the position with the test a punch meets (`placeAgainstAreas`), so what the card
// says and what a press would be told are one thing; the areas themselves never reach the phone. The
// position moves all the time and the network is a phone's, so an answer is asked for when the
// position has really changed, and shown only while it can still be true.
//
// Pure: the card holds the state and the clock (`MobilePunchCard`).
import { MOBILE_PUNCH_EDGE_TOLERANCE_M, type MobilePunchPlaceDto } from '@ecms/contracts';
import { haversineMeters } from './area-geometry';
import { type Fix } from './geolocation';

/** The shortest gap between two asks: a few steps' walk. The server's limit is twenty a minute. */
export const PLACE_ASK_GAP_MS = 4_000;
/** From an ask that got no answer to the next one: the card goes on without it. */
export const PLACE_RETRY_MS = 15_000;
/** Less than this is the position trembling, not the person moving. */
const MOVED_METERS = 5;
/** An ask with no answer by now is given up, or one lost at the gate would be the last. */
export const PLACE_ANSWER_WITHIN_MS = 10_000;
/** An answer is asked for again after this long standing still: HR may have redrawn the area. */
const ANSWER_MAX_AGE_MS = 60_000;
/** How long an answer for an earlier spot stays on the card while a newer one is on its way. */
const SHOWN_AFTER_MOVING_MS = 15_000;

/** The server answers in whole metres: what a comparison with them has to allow. */
const ROUNDED_METERS = 1;

/** What the server said, and for which position. */
export interface PlaceAnswer {
  fix: Fix;
  place: MobilePunchPlaceDto;
  /** When it was ASKED: an answer that took half a minute is about where the phone was then. */
  at: number;
}

/** What the server forgives past an edge for this position: a finer one is forgiven less. */
const forgiven = (fix: Fix): number => Math.min(MOBILE_PUNCH_EDGE_TOLERANCE_M, fix.accuracyMeters);

/**
 * Whether the answer is still this position's: not moved, about as rough, and the same verdict by
 * what the server forgives now. The last is for the edge: ten metres past it, a position good to
 * twelve is accepted and the same one settled to eight is refused.
 */
const sameSpot = ({ fix: asked, place }: PlaceAnswer, fix: Fix): boolean => {
  const moved = haversineMeters(asked, fix);
  if (moved > MOVED_METERS || Math.abs(forgiven(asked) - forgiven(fix)) > MOVED_METERS)
    return false;
  if (place.area === null) return true;
  const { distanceMeters } = place.area;
  return place.inside
    ? distanceMeters + moved - ROUNDED_METERS <= forgiven(fix)
    : distanceMeters - moved + ROUNDED_METERS > forgiven(fix);
};

/** Whether the card has its answer: for this spot, and recent. */
export const answersFor = (answer: PlaceAnswer, fix: Fix, now: number): boolean =>
  now - answer.at <= ANSWER_MAX_AGE_MS && sameSpot(answer, fix);

/**
 * What the card may say about this position. An answer is kept a little longer than it is good for,
 * while the next is on its way, or the line would blink at every step and every minute; without a
 * next one it is taken down, because «outside» must not stay in front of somebody who has walked in
 * with no network.
 */
export const placeShown = (
  answer: PlaceAnswer | null,
  fix: Fix,
  now: number,
): MobilePunchPlaceDto | null =>
  answer !== null &&
  now - answer.at <= SHOWN_AFTER_MOVING_MS + (sameSpot(answer, fix) ? ANSWER_MAX_AGE_MS : 0)
    ? answer.place
    : null;

/** Whether to ask now: there is a position to ask about, and nothing says to wait. */
export const shouldAskPlace = (input: {
  /** The card has a usable position and a punch to offer, in front of the person, with a network. */
  ready: boolean;
  /** An ask is already on its way. */
  asking: boolean;
  fix: Fix | null;
  answer: PlaceAnswer | null;
  /** When the last ask went out, and when the last one that failed did (0 for never). */
  askedAt: number;
  failedAt: number;
  now: number;
}): boolean =>
  input.ready &&
  !input.asking &&
  input.fix !== null &&
  (input.answer === null || !answersFor(input.answer, input.fix, input.now)) &&
  input.now - input.askedAt >= PLACE_ASK_GAP_MS &&
  input.now - input.failedAt >= PLACE_RETRY_MS;
