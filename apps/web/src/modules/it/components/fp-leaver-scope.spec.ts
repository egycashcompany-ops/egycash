// «i need to see total and if i want to select specific machine it will display the only data on it»:
// the numbers above the leavers list are the whole check until a branch or a machine is chosen, and
// then only that branch's or that machine's.
import { describe, expect, it } from 'vitest';
import type { ItFpCheckDto, ItFpCheckMachineDto, ItFpLeaverRowDto } from '@ecms/contracts';
import { EMPTY_FILTERS, leaverScope } from './fp-leavers';

const branch = (id: string) => ({ id, name: { ar: id, en: id } });
const machine = (
  key: string,
  on: string,
  counts: Partial<ItFpCheckMachineDto>,
): ItFpCheckMachineDto => ({
  machineKey: key,
  machineName: `machine ${key}`,
  branch: branch(on),
  serverOnline: true,
  people: 0,
  leavers: 0,
  recentExits: 0,
  unknown: 0,
  peopleAt: null,
  lastSyncAt: null,
  stale: false,
  ...counts,
});
const row = (key: string, on: string, over: Partial<ItFpLeaverRowDto>): ItFpLeaverRowDto =>
  ({
    rowKey: `${key}|1`,
    machineKey: key,
    serverName: 's',
    branch: branch(on),
    group: 'unknown',
    blockers: [],
    tags: [],
    removal: null,
    ...over,
  }) as ItFpLeaverRowDto;

const rows = [
  row('a1', 'A', { group: 'leaver' }),
  row('a2', 'A', { group: 'leaver', blockers: ['admin'] }),
  row('a2', 'A', { tags: ['scanningNow'] }),
  row('b1', 'B', { tags: ['scanningNow'] }),
];
const check = {
  rows,
  checkedAt: '2026-12-24T09:00:00.000Z',
  machines: [
    machine('a1', 'A', { people: 100, leavers: 1, unknown: 10 }),
    machine('a2', 'A', { people: 50, leavers: 1, recentExits: 2, unknown: 5 }),
    machine('b1', 'B', { people: 7, unknown: 3, serverOnline: false }),
  ],
} as ItFpCheckDto;
const of = (f: Partial<typeof EMPTY_FILTERS>, list = rows) =>
  leaverScope(check, list, { ...EMPTY_FILTERS, ...f }, 'en');

describe('the numbers above the leavers list', () => {
  it('are the total while nothing is chosen', () => {
    expect(of({})).toMatchObject({
      kind: 'all',
      name: null,
      machines: 3,
      people: 157,
      leavers: 2,
      recentExits: 2,
      unknown: 18,
      unknownScanning: 2,
      ready: 1,
    });
  });

  it('are the chosen branch’s', () => {
    expect(of({ branch: 'A' })).toMatchObject({
      kind: 'branch',
      name: 'A',
      machines: 2,
      people: 150,
      leavers: 2,
      recentExits: 2,
      unknown: 15,
      unknownScanning: 1,
      ready: 1,
    });
  });

  it('are the chosen machine’s, from step 1 or from the list in the filter bar alone', () => {
    const only = {
      kind: 'machine',
      name: 'machine b1',
      machines: 1,
      online: false,
      people: 7,
      leavers: 0,
      unknown: 3,
      unknownScanning: 1,
      ready: 0,
    };
    expect(of({ branch: 'B', machine: 'b1' })).toMatchObject(only);
    expect(of({ machine: 'b1' })).toMatchObject(only);
  });

  it('do not move while somebody searches or picks a year', () => {
    expect(of({ search: 'nobody', year: '1999' })).toEqual(of({}));
  });

  it('count a leaver as ready once the row on screen is open', () => {
    const opened = rows.map((r) => ({ ...r, blockers: [] }));
    expect(of({ machine: 'a2' }).ready).toBe(0);
    expect(of({ machine: 'a2' }, opened).ready).toBe(1);
  });
});
