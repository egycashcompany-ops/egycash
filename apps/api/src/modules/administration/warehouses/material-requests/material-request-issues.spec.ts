import { Types } from 'mongoose';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MR_ISSUABLE, type AdministrationMaterialRequestStatus } from '@ecms/contracts';
import {
  draftIssuesOf,
  registerMaterialRequestIssueReader,
  type MaterialRequestIssueReader,
} from './material-request-issues';
import { type AdministrationMaterialRequestDoc } from './material-request.model';
import { administrationMaterialRequestService as service } from './material-request.service';

const DRAFT = { writtenBy: 'أمين المخزن', day: '2027-01-02' };
const reader = vi.fn<MaterialRequestIssueReader>();

const requestIn = (status: AdministrationMaterialRequestStatus): AdministrationMaterialRequestDoc =>
  ({ _id: new Types.ObjectId(), status }) as AdministrationMaterialRequestDoc;

describe('the draft issues of a request (P6 plan §7.5)', () => {
  beforeEach(() => reader.mockReset());

  it('are none while no feature has registered, and a failed read fails whoever asked', async () => {
    await expect(draftIssuesOf('a')).resolves.toEqual([]);
    registerMaterialRequestIssueReader(reader);
    reader.mockRejectedValueOnce(new Error('unread'));
    await expect(draftIssuesOf('a')).rejects.toThrow('unread');
  });

  it('are asked of a request that is to be issued, and of no other', async () => {
    registerMaterialRequestIssueReader(reader);
    reader.mockResolvedValue([DRAFT]);
    const statuses = Object.keys(MR_ISSUABLE) as AdministrationMaterialRequestStatus[];
    for (const status of statuses) {
      reader.mockClear();
      const request = requestIn(status);
      expect(await service.draftIssue(request), status).toBe(status === 'approved');
      const asked = status === 'approved' ? [[String(request._id), undefined]] : [];
      expect(reader.mock.calls, status).toEqual(asked);
    }
    reader.mockResolvedValue([]);
    expect(await service.draftIssue(requestIn('approved'))).toBe(false);
  });
});
