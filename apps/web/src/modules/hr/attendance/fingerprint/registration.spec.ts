import { describe, expect, it } from 'vitest';
import { type HrFpMachineDto } from '@ecms/contracts';
import { byBranch, idOk, nameFits, requestOpen, transferOpen } from './lib/registration';

const machine = (over: Partial<HrFpMachineDto>): HrFpMachineDto => ({
  key: 'a:1',
  name: 'Door',
  branch: { id: 'b1', name: { ar: 'الشمال', en: 'North' } },
  serverName: 'North PC',
  role: 'attendance',
  state: 'ready',
  busy: false,
  people: 0,
  ...over,
});

describe('fingerprint registration rules', () => {
  it('takes the machine’s own IDs and names', () => {
    expect(['1', '4821', '123456789'].every(idOk)).toBe(true);
    expect(['', '0', '012', '9999999999', '12a'].some(idOk)).toBe(false);
    // The machine counts bytes: 24 English letters, 12 Arabic ones.
    expect(nameFits('a'.repeat(24))).toBe(true);
    expect(nameFits('a'.repeat(25))).toBe(false);
    expect(nameFits('م'.repeat(13))).toBe(false);
  });

  it('groups by branch, and an unfiled server under its own name', () => {
    const groups = byBranch(
      [
        machine({}),
        machine({ key: 'c:1', branch: { id: null, name: null }, serverName: 'Airport PC' }),
        machine({ key: 'a:2', name: 'Back' }),
      ],
      'en',
    );
    expect(groups.map((g) => [g.label, g.machines.map((m) => m.key)])).toEqual([
      ['Airport PC', ['c:1']],
      ['North', ['a:2', 'a:1']],
    ]);
  });

  it('follows a request until the machine has answered', () => {
    expect(requestOpen({ status: 'running' })).toBe(true);
    expect(requestOpen({ status: 'succeeded' })).toBe(false);
    expect(requestOpen({ status: 'expired' })).toBe(false);
  });

  it('follows a transfer until the other machine has it, or it failed', () => {
    expect(transferOpen({ status: 'exporting' })).toBe(true);
    expect(transferOpen({ status: 'importing' })).toBe(true);
    expect(transferOpen({ status: 'done' })).toBe(false);
    expect(transferOpen({ status: 'failed' })).toBe(false);
  });
});
