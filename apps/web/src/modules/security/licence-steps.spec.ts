// What the step dialog offers, and when it asks why (SEC-2).
//
// The dialog is built from these three functions, and they are derived from the contract's
// transition map rather than restating it. That is the point of the file: a screen that offered a
// step the server refuses would be offering a 422, and a step added to the chain has to appear by
// itself rather than when somebody remembers this list.
import { describe, expect, it } from 'vitest';
import { PROFESSIONAL_LICENCE_STATUSES, mayMoveLicenceTo } from '@ecms/contracts';
import { nextStepOf, stepNeedsReason, stepsFrom } from './lib/licence-steps';

describe('stepsFrom', () => {
  it('offers exactly what the contract allows, from every stage', () => {
    for (const from of PROFESSIONAL_LICENCE_STATUSES) {
      for (const to of PROFESSIONAL_LICENCE_STATUSES) {
        expect(stepsFrom(from).includes(to), `${from}→${to}`).toBe(mayMoveLicenceTo(from, to));
      }
    }
  });

  it('offers them in the vocabulary’s order, so the list reads as the chain', () => {
    expect([...stepsFrom('filedWithStation')]).toEqual([
      'documentsGenerated',
      'underCriminalCheck',
      'rejected',
    ]);
  });

  it('never offers nothing — no stage is a dead end in the dialog', () => {
    for (const from of PROFESSIONAL_LICENCE_STATUSES) {
      expect(stepsFrom(from).length, from).toBeGreaterThan(0);
    }
  });
});

describe('stepNeedsReason', () => {
  it('asks why for the station’s refusal', () => {
    expect(stepNeedsReason('filedWithStation', 'rejected')).toBe(true);
    expect(stepNeedsReason('underCriminalCheck', 'rejected')).toBe(true);
  });

  it('asks why for a correction that walks the chain back', () => {
    expect(stepNeedsReason('filedWithStation', 'documentsGenerated')).toBe(true);
    expect(stepNeedsReason('underCriminalCheck', 'filedWithStation')).toBe(true);
    expect(stepNeedsReason('issued', 'underCriminalCheck')).toBe(true);
  });

  it('does not ask for a forward step — the usual thing needs no explanation', () => {
    expect(stepNeedsReason('notStarted', 'documentsGenerated')).toBe(false);
    expect(stepNeedsReason('documentsGenerated', 'filedWithStation')).toBe(false);
    expect(stepNeedsReason('underCriminalCheck', 'issued')).toBe(false);
  });

  it('does not ask when UNDOING a refusal — «مرفوضة» is not a step on the chain', () => {
    // It sits last in the vocabulary and is not "after" «صادرة»; the server reads it the same way.
    expect(stepNeedsReason('rejected', 'filedWithStation')).toBe(false);
    expect(stepNeedsReason('rejected', 'underCriminalCheck')).toBe(false);
  });
});

describe('nextStepOf', () => {
  it('is the forward step the chain would take, which the dialog opens on', () => {
    expect(nextStepOf('notStarted')).toBe('documentsGenerated');
    expect(nextStepOf('documentsGenerated')).toBe('filedWithStation');
    expect(nextStepOf('filedWithStation')).toBe('underCriminalCheck');
    expect(nextStepOf('underCriminalCheck')).toBe('issued');
  });

  it('is nothing at the end of a cycle — «صادرة» and «مرفوضة» only offer the undo', () => {
    expect(nextStepOf('issued')).toBeNull();
    expect(nextStepOf('rejected')).toBeNull();
  });
});
