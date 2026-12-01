// When a visitor's name is deleted (SEC-5, design §3.3; owner's §9 Q7; D7).
//
// The visitor log is the only collection in this module that grows without bound and carries the
// name of somebody who does not work here. The cutoff gets a spec of its own because both
// directions are real failures: deleting early loses an incident investigation's evidence,
// deleting late keeps the names of people who came to a cash company's gate once, for no reason
// anybody could give.
import { describe, expect, it } from 'vitest';
import { VISITOR_LOG_RETENTION_DAYS } from '@ecms/contracts';
import { VISITOR_SWEEP_BATCH, visitorLogCutoff } from './gate-log.retention';
import { serialKey } from '../shared/serial';

const DAY = 24 * 60 * 60 * 1000;

describe('visitorLogCutoff', () => {
  it('is a year back, and a year means 365 days here', () => {
    expect(VISITOR_LOG_RETENTION_DAYS).toBe(365);
    const now = new Date('2026-12-01T00:00:00.000Z');
    expect(visitorLogCutoff(now).toISOString()).toBe('2025-12-01T00:00:00.000Z');
  });

  it('keeps a visit from yesterday, and one from 364 days ago', () => {
    const now = new Date('2026-12-01T00:00:00.000Z');
    const cutoff = visitorLogCutoff(now);
    expect(new Date(now.getTime() - DAY) >= cutoff).toBe(true);
    expect(new Date(now.getTime() - 364 * DAY) >= cutoff).toBe(true);
  });

  it('lets go of one from 366 days ago', () => {
    const now = new Date('2026-12-01T00:00:00.000Z');
    expect(new Date(now.getTime() - 366 * DAY) < visitorLogCutoff(now)).toBe(true);
  });

  it('sweeps in bounded batches — the first run may face a legacy import whole', () => {
    expect(VISITOR_SWEEP_BATCH).toBeGreaterThan(0);
    expect(VISITOR_SWEEP_BATCH).toBeLessThanOrEqual(10_000);
  });
});

describe('serialKey — «م» per branch, per year', () => {
  it('gives each branch its own book, and each year its own start', () => {
    expect(serialKey('visitor', 'b1', 2026)).toBe('visitor:b1:2026');
    expect(serialKey('visitor', 'b1', 2027)).not.toBe(serialKey('visitor', 'b1', 2026));
    expect(serialKey('visitor', 'b2', 2026)).not.toBe(serialKey('visitor', 'b1', 2026));
  });

  it('keeps the two sheets apart — a visit and a machine do not share a number', () => {
    expect(serialKey('equipment', 'b1', 2026)).not.toBe(serialKey('visitor', 'b1', 2026));
  });

  it('gives a branchless row a book of its own rather than one branch’s', () => {
    // A visit recorded by somebody whose grant reaches the whole company and who named no branch
    // is rare and real. Sharing a series with one branch would put a stranger's number in the
    // middle of that branch's book.
    expect(serialKey('visitor', null, 2026)).toBe('visitor:none:2026');
    expect(serialKey('visitor', null, 2026)).not.toBe(serialKey('visitor', 'b1', 2026));
  });
});
