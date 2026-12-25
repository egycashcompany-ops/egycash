import { describe, expect, it } from 'vitest';
import { itFpRemovalsAtOnce } from './it-fingerprint-fleet.js';
import {
  itFpNobodyThere,
  itFpNoConnection,
  itFpNotInTime,
  itFpRemovalReason,
  itFpUnreachable,
} from './it-fingerprint-removal-reason.js';

const DROPPED =
  'The connector did not pick this up. Check that it is running (and updated to version 0.4 or later).';

describe('the reason a removal’s sentence gives', () => {
  it.each([
    // The day it failed (2026-12-24), as those rows are stored.
    [
      `Reading the fingerprints off the machine failed, so nothing was deleted: ${DROPPED}`,
      'notInTime',
    ],
    ['The branch server did not get to this in time. Nothing was deleted. Try again.', 'notInTime'],
    [
      'Reading the fingerprints off the machine failed, so nothing was deleted: Could not reach 192.168.50.20:4370.',
      'machineUnreachable',
    ],
    [
      'Reading the fingerprints off the machine failed, so nothing was deleted: The machine refused.',
      'readFailed',
    ],
    [
      'The branch server could not delete this person from the machine: no such person.',
      'deleteFailed',
    ],
    ['Reading the fingerprints off the machine before deleting.', 'reading'],
    ['3 fingerprint(s) saved. Deleting the person from the machine.', 'deleting'],
    [
      'The branch server did not get to this in time. It is still waiting, and will be tried again.',
      'waitingAgain',
    ],
    [
      'The machine did not answer. It is still waiting, and goes on when the machine is back.',
      'waitingMachine',
    ],
    ['Sample Person is an admin on K40 - sample. Remove the admin role first.', 'admin'],
    ['1009001 works here now (active) — the exit was undone or corrected.', 'employedNow'],
    [
      'This person scanned on 2026-12-20 — inside the last 14 days, so they are still coming in.',
      'recentScan',
    ],
    [
      'ID 4831 was nobody’s when this was asked for, and now belongs to 1009037, so it was stopped. Run the check again.',
      'idMoved',
    ],
    ['Put back on the machine from the saved fingerprints.', 'putBack'],
    [
      'This person is not on the check any more — the list has changed since it was read, or they are not on that machine.',
      'notListed',
    ],
    [
      'The branch server is offline. Turn on «wait for the branch» to queue this instead.',
      'offlineNow',
    ],
    ['This removal could not be queued. Try again.', 'notQueued'],
    [
      'Removed from the machine. The fingerprints are kept, so this person can be put back.',
      'removed',
    ],
  ])('«%s» is %s', (message, reason) => {
    expect(itFpRemovalReason(message)).toBe(reason);
  });

  it('is null for words nobody has named, which are then shown as they are', () => {
    expect(itFpRemovalReason('Something the branch program will say next year')).toBeNull();
    expect(itFpRemovalReason(null)).toBeNull();
  });

  it('tells a request dropped unread from a machine that does not answer', () => {
    expect(itFpNotInTime(DROPPED)).toBe(true);
    expect(itFpUnreachable(DROPPED)).toBe(false);
    for (const said of [
      'Could not reach 10.0.0.21:4370',
      "can't connect to the machine",
      'timed out',
      'Connection refused',
    ]) {
      expect(itFpUnreachable(said)).toBe(true);
    }
    expect(itFpUnreachable('The machine refused to give this person')).toBe(false);
    // A line that failed is about the machine; a silence can be about the person asked for.
    expect(itFpNoConnection('Could not reach 10.0.0.21:4370')).toBe(true);
    expect(itFpNoConnection('timed out')).toBe(false);
  });
});

describe('what the machine says of somebody it does not hold', () => {
  it('is told from a machine that was not found', () => {
    for (const said of [
      'Nobody with that ID on the machine',
      'no such person.',
      'User 4831 not found',
      'This person is not on the machine',
    ]) {
      expect(itFpNobodyThere(said)).toBe(true);
    }
    for (const said of [
      'timed out',
      'The machine refused',
      'Machine not found',
      'person 4831 failed: machine not found',
      'Invalid handle: device not found',
      '',
      null,
    ]) {
      expect(itFpNobodyThere(said)).toBe(false);
    }
  });
});

describe('how many people a machine is given at once', () => {
  it.each([
    ['1.1.0', 3],
    ['1.1.3', 3],
    [null, 3],
    ['a build', 3],
    ['1.1.4', 10],
    ['v1.1.10', 10],
    ['1.2', 10],
    ['2.0.0', 10],
    ['0.9.9', 3],
  ])('version %s: %i', (version, atOnce) => {
    expect(itFpRemovalsAtOnce(version)).toBe(atOnce);
  });
});
