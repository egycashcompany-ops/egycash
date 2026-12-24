// SAMPLE DATA ONLY: every id and name here is invented.
import { describe, expect, it } from 'vitest';
import type { ItFpLeaverRowDto, ItFpRemovalDto } from '@ecms/contracts';
import { mergeLive } from '../api/fingerprint-leavers-api';
import { currentRemovals, failedOf, isAbout, originalText, removalsById, removedSince, restorable, rowsNow, selectable } from './fp-leaver-state';

const CHECKED = '2026-12-24T09:00:00.000Z';
const at = (time: string): string => `2026-12-24T${time}:00.000Z`;
const removal = (over: Partial<ItFpRemovalDto>): ItFpRemovalDto =>
  ({
    id: 'r1',
    machineKey: 'm1',
    userId: '900',
    status: 'done',
    reason: null,
    detail: null,
    message: null,
    restoring: false,
    earlierRestores: [],
    restoredAt: null,
    restoredBy: null,
    autoSkipClearedAt: null,
    backupAt: at('08:01'),
    createdAt: at('08:00'),
    finishedAt: at('08:02'),
    ...over,
  }) as ItFpRemovalDto;
const row = (over: Partial<ItFpLeaverRowDto> = {}): ItFpLeaverRowDto =>
  ({ rowKey: 'm1|900', machineKey: 'm1', personId: '900', blockers: [], removal: null, autoHold: null, ...over }) as ItFpLeaverRowDto;
const now = (r: ItFpLeaverRowDto, ...since: ItFpRemovalDto[]): ItFpLeaverRowDto | undefined =>
  rowsNow([r], removalsById(r.removal === null ? [] : [r.removal], since), CHECKED)[0];

describe('the removal that counts for a person', () => {
  it('is the one on its way, before a newer one that is over; then the newest', () => {
    const open = removal({ id: 'open', status: 'waiting', createdAt: at('08:00') });
    const later = removal({ id: 'later', status: 'cancelled', createdAt: at('08:30') });
    const old = removal({ id: 'old', createdAt: at('07:00') });
    expect(currentRemovals([later, open, old]).get('m1|900')?.id).toBe('open');
    expect(currentRemovals([old, later]).get('m1|900')?.id).toBe('later');
  });

  it('is read from the freshest source that has it', () => {
    const stale = removal({ status: 'waiting' });
    const fresh = removal({ status: 'done' });
    expect(removalsById([stale], [fresh]).get('r1')?.status).toBe('done');
  });
});

describe('a row, as things move after the check', () => {
  const back = { restoredAt: at('09:20'), restoredBy: { id: 'u', name: 'Sample Admin' } };

  it('is held from the automatic mode the moment its person is put back, and freed when that is cleared', () => {
    const removed = removal({ createdAt: at('09:05'), finishedAt: at('09:06') });
    expect(now(row(), removed)?.autoHold).toBeNull();
    expect(now(row(), { ...removed, ...back })?.autoHold).toEqual({ removalId: 'r1', at: at('09:20'), by: 'Sample Admin' });
    expect(now(row(), { ...removed, ...back, autoSkipClearedAt: at('09:30') })?.autoHold).toBeNull();
  });

  it('keeps the hold the check found under a later removal that came to nothing', () => {
    const held = row({ autoHold: { removalId: 'r1', at: at('08:30'), by: 'Sample Admin' } });
    expect(now(held, removal({ id: 'r2', status: 'failed', createdAt: at('09:10') }))).toMatchObject({
      removal: { id: 'r2' },
      autoHold: { removalId: 'r1' },
    });
    // Removed again by hand: the hold is over with it.
    expect(now(held, removal({ id: 'r3', createdAt: at('09:10'), finishedAt: at('09:11') }))?.autoHold).toBeNull();
    // An older one says nothing about it.
    expect(now(held, removal({ id: 'r0', createdAt: at('07:00'), finishedAt: at('07:02') }))?.autoHold).not.toBeNull();
  });

  it('names the removal they were last put back from, so that «clear the skip» clears that one', () => {
    // On its way when the check was read, removed them after it, and they were put back from it.
    const held = row({ autoHold: { removalId: 'r1', at: at('08:30'), by: 'Sample Admin' } });
    const first = removal({ restoredAt: at('08:30') });
    const second = removal({ id: 'r2', createdAt: at('08:50'), finishedAt: at('09:05'), restoredAt: at('09:20') });
    expect(now(held, first, second)?.autoHold?.removalId).toBe('r2');
    expect(now(held, first, { ...second, autoSkipClearedAt: at('09:30') })?.autoHold).toBeNull();
    // Put back from the first one once more, the later fingerprints being deleted.
    expect(now(row(), { ...first, restoredAt: at('09:40') }, { ...second, restoredAt: null })?.autoHold?.removalId).toBe('r1');
  });
});

describe('a removal that found its person off the machine already', () => {
  it('gives way to the one that took them off, and to its being put back', () => {
    const first = removal({ id: 'first', createdAt: at('09:01'), finishedAt: at('09:05'), restoredAt: at('09:20') });
    const nobody = removal({ id: 'nobody', reason: 'alreadyOff', backupAt: null, createdAt: at('09:04'), finishedAt: at('09:05') });
    for (const order of [[first, nobody], [nobody, first]]) {
      expect(currentRemovals(order).get('m1|900')?.id).toBe('first');
      expect(now(row(), ...order)?.autoHold?.removalId).toBe('first');
    }
    // With nothing before it, it is all there is to say.
    expect(currentRemovals([nobody]).get('m1|900')?.id).toBe('nobody');
  });

  it('does not give way to one from long before: they were on the machine again since', () => {
    const old = removal({ id: 'old', createdAt: at('07:00'), finishedAt: at('07:05') });
    const nobody = removal({ id: 'nobody', reason: 'alreadyOff', backupAt: null, createdAt: at('09:04'), finishedAt: at('09:05') });
    const seen = now(row(), old, nobody);
    expect(seen?.removal?.id).toBe('nobody');
    expect(seen !== undefined && selectable(seen, CHECKED)).toBe(false);
  });
});

describe('off the machine since the check', () => {
  it('is said of a removal that finished after it, and never of somebody put back since', () => {
    const gone = removal({ finishedAt: at('09:06') });
    expect(removedSince(row({ removal: gone }), CHECKED)).toBe(true);
    expect(removedSince(row({ removal: removal({}) }), CHECKED)).toBe(false);
    const earlierRestores = [{ at: at('09:20'), by: { id: 'u', name: 'Sample Admin' } }];
    // Put back, then asked for once more: that one failing does not take them off again.
    expect(removedSince(row({ removal: { ...gone, earlierRestores } }), CHECKED)).toBe(false);
  });
});

describe('what the buttons reach', () => {
  it('Retry all failed takes the rows whose last removal failed', () => {
    expect(
      failedOf([
        row({ removal: removal({ id: 'f1', status: 'failed' }) }),
        row({ removal: removal({ id: 'c1', status: 'cancelled' }) }),
        row(),
        row({ removal: removal({ id: 'f2', status: 'failed' }) }),
      ]),
    ).toEqual(['f1', 'f2']);
  });

  it('Put back takes the last removal that kept fingerprints, past one that found nobody there', () => {
    const kept = removal({ id: 'kept', createdAt: at('07:00') });
    const older = removal({ id: 'older', createdAt: at('06:00') });
    const nobody = removal({ id: 'nobody', createdAt: at('08:00'), backupAt: null });
    expect([...restorable([older, kept, nobody])]).toEqual(['kept']);
  });
});

describe('looking for one person', () => {
  it('goes by the id, the name or the code, like the server’s search', () => {
    const r = removal({ userId: '9001', personName: 'Sample Person', employeeCode: 'E-77' });
    expect(['', ' 900', 'sample', 'e-77'].every((text) => isAbout(r, text))).toBe(true);
    expect(isAbout(r, 'someone')).toBe(false);
  });
});

describe('following the queue', () => {
  it('adds what changed to what was known, and asks from there next time', () => {
    const one = mergeLive(undefined, { machines: [], changed: [removal({ id: 'a', status: 'waiting' }), removal({ id: 'b' })], at: at('09:01') });
    const two = mergeLive(one, { machines: [], changed: [removal({ id: 'a', status: 'done' })], at: at('09:02') });
    expect(Object.keys(two.changed)).toEqual(['a', 'b']);
    expect(two.changed['a']?.status).toBe('done');
    expect(two.at).toBe(at('09:02'));
  });
});

describe('«details»', () => {
  it('holds the branch server’s words, or a sentence that names more than the page does', () => {
    expect(originalText(removal({ detail: 'timed out', reason: 'notInTime', message: 'x' }))).toBe('timed out');
    expect(originalText(removal({ reason: 'admin', message: 'Sample is an admin on K40.' }))).toBe('Sample is an admin on K40.');
    expect(originalText(removal({ reason: 'stopped', message: 'Stopped by hand before its turn.' }))).toBeNull();
    // Nobody has named it, so the row shows the sentence itself.
    expect(originalText(removal({ reason: null, message: 'Something new' }))).toBeNull();
  });
});
