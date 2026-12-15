// Taking the admin role off a leaver from the row itself: which command speaks for the row, what the
// row says while it runs, and when the row opens for removal.
import { describe, expect, it } from 'vitest';
import type { ItFpCommandDto, ItFpLeaverRowDto } from '@ecms/contracts';
import { adminStep, latestAdminChanges, withoutAdmin } from './fp-leaver-admin';

const CHECKED = '2026-12-14T10:00:00.000Z';
const command = (over: Partial<ItFpCommandDto> = {}): ItFpCommandDto => ({
  id: 'c1',
  kind: 'remove_admin',
  machineKey: 'm1',
  machineName: 'Front door',
  branch: { id: 'b1', name: null },
  userId: '7',
  personName: null,
  status: 'queued',
  step: null,
  message: null,
  result: null,
  transferId: null,
  requestedBy: { id: 'u1', name: null },
  createdAt: '2026-12-14T10:01:00.000Z',
  finishedAt: null,
  ...over,
});
const row = (over: Partial<ItFpLeaverRowDto> = {}): ItFpLeaverRowDto =>
  ({
    rowKey: 'm1|7',
    machineKey: 'm1',
    personId: '7',
    admin: true,
    blockers: ['admin', 'recentScan'],
    ...over,
  }) as ItFpLeaverRowDto;

describe('the newest change of admin role per person', () => {
  it('is keyed like a row, and the later one wins whatever the order', () => {
    const older = command({ id: 'old', createdAt: '2026-12-14T09:00:00.000Z' });
    const newer = command({ id: 'new', kind: 'make_admin' });
    for (const list of [
      [older, newer],
      [newer, older],
    ]) {
      expect(latestAdminChanges(list).get('m1|7')?.id).toBe('new');
    }
  });

  it('leaves out every other command, and one that names nobody', () => {
    expect(latestAdminChanges([command({ kind: 'sync' }), command({ userId: null })]).size).toBe(0);
  });
});

describe('where it stands for a row', () => {
  it('says nothing when nothing was asked, the row is no admin, or the role was given', () => {
    expect(adminStep(row(), undefined, CHECKED)).toBeNull();
    expect(adminStep(row({ admin: false }), command(), CHECKED)).toBeNull();
    expect(adminStep(row(), command({ kind: 'make_admin' }), CHECKED)).toBeNull();
  });

  it('is open until the machine answers, then done or failed with its words', () => {
    const finishedAt = '2026-12-14T10:02:00.000Z';
    expect(adminStep(row(), command(), CHECKED)).toEqual({ at: 'open' });
    expect(adminStep(row(), command({ status: 'succeeded', finishedAt }), CHECKED)).toEqual({
      at: 'done',
    });
    expect(
      adminStep(row(), command({ status: 'failed', finishedAt, message: 'no answer' }), CHECKED),
    ).toEqual({
      at: 'failed',
      message: 'no answer',
    });
  });

  // The check has read the machine since, and still found an admin there: it knows better.
  it('is silent about a command that finished before the check', () => {
    const before = command({
      status: 'succeeded',
      createdAt: '2026-12-14T08:00:00.000Z',
      finishedAt: '2026-12-14T08:01:00.000Z',
    });
    expect(adminStep(row(), before, CHECKED)).toBeNull();
  });
});

describe('the row with the role gone', () => {
  it('loses that blocker and keeps the others', () => {
    const read = row();
    expect(withoutAdmin(read)).toMatchObject({ admin: false, blockers: ['recentScan'] });
    expect(read.blockers).toEqual(['admin', 'recentScan']);
  });
});
