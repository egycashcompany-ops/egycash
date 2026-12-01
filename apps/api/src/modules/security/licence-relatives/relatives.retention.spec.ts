// When somebody's family data is deleted (SEC-2b, design §4.1 point 4; owner's §9 Q7; D7).
//
// The rule gets a spec of its own because of what it decides. «Six months after the employee
// leaves» is the moment the company stops holding the national IDs of a man's brothers and his
// sisters' husbands — people who never worked here, never agreed to anything, and cannot ask what
// is still held about them. Both directions are failures, and neither is cosmetic: deleting early
// loses a licence packet mid-extraction, deleting late is a breach of the purpose the data was
// collected under.
import { describe, expect, it } from 'vitest';
import {
  RELATIVES_RETENTION_DAYS_AFTER_EXIT,
  relativesFormIsPastRetention,
} from './relatives.retention';

const at = (iso: string): Date => new Date(iso);
const DAY = 24 * 60 * 60 * 1000;

describe('relativesFormIsPastRetention', () => {
  it('keeps the form of somebody still employed, however old it is', () => {
    // The licence it was filed for is the licence they hold. Age is not the rule; the END of the
    // employment is, and this is the branch that stops a sweep deleting live packets.
    expect(relativesFormIsPastRetention(null, at('2030-01-01T00:00:00.000Z'))).toBe(false);
  });

  it('keeps it the day before the six months are up', () => {
    const exit = at('2026-06-01T00:00:00.000Z');
    const dayBefore = new Date(exit.getTime() + (RELATIVES_RETENTION_DAYS_AFTER_EXIT - 1) * DAY);
    expect(relativesFormIsPastRetention(exit, dayBefore)).toBe(false);
  });

  it('deletes it the day the six months are up — the boundary is inclusive', () => {
    const exit = at('2026-06-01T00:00:00.000Z');
    const due = new Date(exit.getTime() + RELATIVES_RETENTION_DAYS_AFTER_EXIT * DAY);
    expect(relativesFormIsPastRetention(exit, due)).toBe(true);
  });

  it('deletes it long after', () => {
    expect(
      relativesFormIsPastRetention(at('2024-01-01T00:00:00.000Z'), at('2026-12-01T00:00:00.000Z')),
    ).toBe(true);
  });

  it('counts six months as 183 days — the owner said months, and this is what it means here', () => {
    // Pinned so the number cannot drift to 180 or to 6 × 30 without somebody deciding to.
    expect(RELATIVES_RETENTION_DAYS_AFTER_EXIT).toBe(183);
  });

  it('does not delete on a FUTURE exit date — a dated rehire is not a deletion', () => {
    expect(
      relativesFormIsPastRetention(at('2027-06-01T00:00:00.000Z'), at('2026-12-01T00:00:00.000Z')),
    ).toBe(false);
  });
});
