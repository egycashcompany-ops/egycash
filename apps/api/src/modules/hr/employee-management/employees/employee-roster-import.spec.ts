// The roster upload tells the rest of the system once that it wrote, and never of a preview: who may
// settle whose days is worked out again from it (`hr.module.ts`, `attendance.statusOfficerGrantOnRoster`).
import { type Request, type Response } from 'express';
import { HrEmployeeEvents } from '@ecms/contracts';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { type ImportAction, type ImportReport } from '../../../../workforce-import/run';

const seams = vi.hoisted(() => ({ emit: vi.fn(), runImport: vi.fn() }));
vi.mock('../../../../platform/kernel/event-bus', () => ({ emit: seams.emit }));
vi.mock('../../../../platform/auth', () => ({ authContext: () => ({ userId: 'uploader' }) }));
vi.mock('../../../../workforce-import/run', () => ({
  ALL_IMPORT_ACTIONS: ['added', 'updated'],
  UPDATE_SAMPLE: 50,
  runImport: seams.runImport,
}));
vi.mock('../../../../workforce-import/present', () => ({
  loadOrgNames: () => Promise.resolve({}),
  presentChange: vi.fn(),
  presentValue: vi.fn(),
}));

import { importEmployeeRoster } from './employee-roster-import';

const report = (applied: ImportAction[]): ImportReport =>
  ({
    applied,
    counts: {},
    rejected: [],
    orgProblems: [],
    disagreeing: [],
    updates: [],
    additions: [],
    exits: [],
    refused: [],
  }) as unknown as ImportReport;
const upload = async (): Promise<void> => {
  const res = { status: () => res, json: () => res } as unknown as Response;
  const req = { file: { buffer: Buffer.from('') }, body: { apply: 'updated' } };
  await importEmployeeRoster(req as unknown as Request, res);
};

describe('an uploaded roster', () => {
  beforeEach(() => vi.clearAllMocks());

  it('is announced once when it wrote', async () => {
    seams.runImport.mockResolvedValue(report(['updated']));
    await upload();
    expect(seams.emit.mock.calls).toEqual([
      [HrEmployeeEvents.EmployeeRosterApplied, { actorId: 'uploader' }],
    ]);
  });

  it('is not when it was a preview, or the file was refused', async () => {
    seams.runImport.mockResolvedValue(report([]));
    await upload();
    seams.runImport.mockRejectedValue(new Error('no such sheet'));
    await expect(upload()).rejects.toThrow('no such sheet');
    expect(seams.emit).not.toHaveBeenCalled();
  });
});
