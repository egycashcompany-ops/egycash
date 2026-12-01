import { describe, expect, it } from 'vitest';
import {
  CreateItFpCommandSchema,
  CreateItFpTransferSchema,
  ItFpAgentReportSchema,
} from '@ecms/contracts';
import { isExportPayload, mostCommonBranch, visibleBranches } from './fleet.service';

const base = { userId: 'u1', branchId: 'b1', departmentId: null, sectionId: null };

describe('fingerprint machines — who sees which branch', () => {
  it('organization sees every branch; own sees none; a branch grant sees its branches', () => {
    expect(visibleBranches({ ...base, scope: 'organization' })).toBeNull();
    expect(visibleBranches({ ...base, scope: 'own' })).toEqual([]);
    expect(visibleBranches({ ...base, scope: 'branch' })).toEqual(['b1']);
    expect(visibleBranches({ ...base, scope: 'branch', branchIds: ['b2', 'b3', 'b2'] })).toEqual(['b2', 'b3']);
    expect(visibleBranches({ ...base, scope: 'department', departmentBranchIds: ['b4'] })).toEqual(['b4']);
  });

  it('a grant over a whole branch and a department in another sees both branches', () => {
    expect(
      visibleBranches({ ...base, scope: 'department', branchIds: ['b2'], departmentIds: ['d9'], departmentBranchIds: ['b5', 'b2'] }),
    ).toEqual(['b2', 'b5']);
  });
});

describe('fingerprint machines — a server nobody filed takes the branch of its machines', () => {
  it('picks the branch most of its registered machines are under, else none', () => {
    expect(mostCommonBranch(['b1', 'b2', 'b1'])).toBe('b1');
    expect(mostCommonBranch([null, 'b2'])).toBe('b2');
    expect(mostCommonBranch(['b3', 'b4'])).toBe('b3');
    expect(mostCommonBranch([null])).toBeNull();
    expect(mostCommonBranch([])).toBeNull();
  });
});

describe('fingerprint machines — the person moving between branches', () => {
  const payload = { fpVersion: 10, person: { userId: '102815', name: 'Amr' }, fingers: [{ fid: 6, valid: 1, template: 'AAAA' }] };

  it('accepts what a branch server exports and nothing else', () => {
    expect(isExportPayload(payload)).toBe(true);
    expect(isExportPayload({ ...payload, person: { userId: '0102815', name: 'x' } })).toBe(false);
    expect(isExportPayload({ ...payload, fingers: [{ fid: 12, template: 'A' }] })).toBe(false);
    expect(isExportPayload({ ...payload, fingers: Array.from({ length: 11 }, (_, fid) => ({ fid: fid % 10, template: 'A' })) })).toBe(false);
    expect(isExportPayload(null)).toBe(false);
  });

  it('takes a name that is text, or none, and nothing else', () => {
    expect(isExportPayload({ ...payload, person: { userId: '102815' } })).toBe(true);
    expect(isExportPayload({ ...payload, person: { userId: '102815', name: null } })).toBe(true);
    expect(isExportPayload({ ...payload, person: { userId: '102815', name: 102815 } })).toBe(false);
    expect(isExportPayload({ ...payload, person: { userId: '102815', name: 'x'.repeat(81) } })).toBe(false);
  });
});

describe('fingerprint machines — requests', () => {
  it('a person action needs a machine person ID; sync does not', () => {
    expect(CreateItFpCommandSchema.safeParse({ kind: 'sync', machineKey: 'srv:1' }).success).toBe(true);
    expect(CreateItFpCommandSchema.safeParse({ kind: 'remove_admin', machineKey: 'srv:1' }).success).toBe(false);
    expect(CreateItFpCommandSchema.safeParse({ kind: 'remove_admin', machineKey: 'srv:1', userId: '1' }).success).toBe(true);
    // export/import are made by a transfer, never asked for directly
    expect(CreateItFpCommandSchema.safeParse({ kind: 'import_person', machineKey: 'srv:1', userId: '1' }).success).toBe(false);
  });

  it('a transfer goes between two different machines', () => {
    expect(CreateItFpTransferSchema.safeParse({ fromMachineKey: 'a:1', toMachineKey: 'a:1', userId: '5' }).success).toBe(false);
    expect(CreateItFpTransferSchema.safeParse({ fromMachineKey: 'a:1', toMachineKey: 'b:2', userId: '5' }).success).toBe(true);
  });

  it('takes the report a branch server sends', () => {
    const report = {
      serverId: '8c7f2b0e-5f6a-4c3d-9e1b-2a4d6f8b0c1e',
      serverName: 'Alexandria',
      version: '1.1.0',
      connectorOnline: true,
      reportedAt: '2026-11-29T10:00:00.000Z',
      machines: [
        {
          key: '8c7f2b0e-5f6a-4c3d-9e1b-2a4d6f8b0c1e:1',
          configId: 1,
          name: 'K40 Pro - Alexandria',
          ip: '10.0.0.50',
          port: 4370,
          role: 'attendance',
          enabled: true,
          serial: 'SER1',
          deviceCode: 'SER1',
          model: 'K40 Pro',
          firmware: 'Ver 8.0.4.3',
          fpVersion: 10,
          lastSeenAt: '2026-11-29 09:59:00',
          lastSync: { status: 'succeeded', at: '2026-11-29 09:30:00', message: null },
          lastScanAt: '2026-11-29 09:58:12',
          live: { state: 'listening', message: null, at: '2026-11-29 09:00:00' },
          capacity: { users: 120, usersCap: 3000, fingers: 230, fingersCap: 3000, records: 9000, recordsCap: 100000, at: '2026-11-29 09:30:00' },
          people: 120,
          admins: [{ id: '1', name: 'Boss', admin: true }],
          peopleHash: 'abc',
        },
      ],
      results: [{ commandId: '6650f1f1f1f1f1f1f1f1f1f1', status: 'succeeded', message: null, result: { read: 3 } }],
    };
    expect(ItFpAgentReportSchema.safeParse(report).success).toBe(true);
    // a comm key, or any field the protocol does not have, is refused
    expect(ItFpAgentReportSchema.safeParse({ ...report, machines: [{ ...report.machines[0], commKey: '123' }] }).success).toBe(false);
  });
});
