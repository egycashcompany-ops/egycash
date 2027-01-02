// What a material request emits (P6 plan §10.3, §12.1): each helper's payload parses against its
// `…PayloadV1`, which holds the status its act leaves, carries exactly the catalogue's keys, and says no name and no word of anyone's. When
// each is emitted is the service's, and `administration-material-request-decisions.spec.ts`'s to prove.
// The bus is mocked; the catalogue is the contracts' own.
import {
  AdministrationEvents,
  AdministrationMaterialRequestApprovedPayloadV1,
  AdministrationMaterialRequestCancelledPayloadV1,
  AdministrationMaterialRequestClosedPayloadV1,
  AdministrationMaterialRequestRejectedPayloadV1,
  AdministrationMaterialRequestSubmittedPayloadV1,
  eventCatalogEntry,
} from '@ecms/contracts';
import { Types } from 'mongoose';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AdministrationMaterialRequestDoc } from './material-request.model';

const mocks = vi.hoisted(() => ({ emit: vi.fn() }));
vi.mock('../../../../platform/kernel/event-bus', () => ({ emit: mocks.emit }));

const {
  announceMaterialRequestApproved,
  announceMaterialRequestCancelled,
  announceMaterialRequestClosed,
  announceMaterialRequestRejected,
  announceMaterialRequestSubmitted,
} = await import('./material-request-events');

const [REQUEST, BRANCH, DEPARTMENT, LOGIN, EMPLOYEE, STORE] = [
  new Types.ObjectId(),
  new Types.ObjectId(),
  new Types.ObjectId(),
  new Types.ObjectId(),
  new Types.ObjectId(),
  new Types.ObjectId(),
];
const doc = {
  _id: REQUEST,
  number: 'MR-2027-000001',
  issueStatus: 'notIssued',
  branchId: BRANCH,
  departmentId: DEPARTMENT,
  requesterUserId: LOGIN,
  requesterEmployeeId: EMPLOYEE,
  requesterName: 'منى سالم',
  warehouseId: STORE,
  warehouse: { code: 'WH-01', name: { ar: 'المخزن الرئيسي', en: 'Main store' } },
  notes: 'احتياج الشهر',
  cancelReason: 'لم نعد نحتاجه',
  lines: [
    { itemCode: 'ITM-00001', qty: 5, notes: 'للمكتب الأمامي' },
    { itemCode: 'ITM-00002', qty: 1, notes: null },
  ],
} as unknown as AdministrationMaterialRequestDoc;

beforeEach(() => {
  vi.resetAllMocks();
  mocks.emit.mockResolvedValue(undefined);
});

describe('what a material request emits', () => {
  it.each([
    [
      AdministrationEvents.MaterialRequestSubmitted,
      announceMaterialRequestSubmitted,
      AdministrationMaterialRequestSubmittedPayloadV1,
      'pendingApproval',
    ],
    [
      AdministrationEvents.MaterialRequestApproved,
      announceMaterialRequestApproved,
      AdministrationMaterialRequestApprovedPayloadV1,
      'approved',
    ],
    [
      AdministrationEvents.MaterialRequestRejected,
      announceMaterialRequestRejected,
      AdministrationMaterialRequestRejectedPayloadV1,
      'rejected',
    ],
    [
      AdministrationEvents.MaterialRequestCancelled,
      announceMaterialRequestCancelled,
      AdministrationMaterialRequestCancelledPayloadV1,
      'cancelled',
    ],
    [
      AdministrationEvents.MaterialRequestClosed,
      announceMaterialRequestClosed,
      AdministrationMaterialRequestClosedPayloadV1,
      'closed',
    ],
  ] as const)(
    '%s: its ids, its number, its state and how many lines, and nothing else',
    async (name, announce, schema, status) => {
      await announce({ ...doc, status });
      expect(mocks.emit.mock.calls).toEqual([
        [
          name,
          {
            materialRequestId: String(REQUEST),
            number: 'MR-2027-000001',
            branchId: String(BRANCH),
            lineCount: 2,
            departmentId: String(DEPARTMENT),
            requesterUserId: String(LOGIN),
            requesterEmployeeId: String(EMPLOYEE),
            warehouseId: String(STORE),
            issueStatus: 'notIssued',
            status,
          },
        ],
      ]);
      const payload = mocks.emit.mock.calls[0]?.[1] as Record<string, unknown>;
      expect(schema.parse(payload)).toEqual(payload);
      expect(Object.keys(payload).sort()).toEqual(
        (eventCatalogEntry(name)?.fields ?? []).map((field) => field.path).sort(),
      );
    },
  );
});
