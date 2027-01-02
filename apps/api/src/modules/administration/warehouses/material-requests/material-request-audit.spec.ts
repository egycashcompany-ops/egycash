// A material request's trail (P6 plan §10.1, §10.2): the literal ref the realtime registry scans for; a `create`
// row of its facts, its lines summarized; an `update` row of what an edit changed, and nothing at all (no
// row, no signal) for a save that changed none; an `update` row of a file linked or taken off; a `cancel`
// row with its reason where there is one; and after each row one `update` signal carrying the request's
// branch, which the rooms of its department and its store hear and the audit row alone never reaches. The
// platform's audit and realtime mocked.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Types } from 'mongoose';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AdministrationMaterialRequestDoc } from './material-request.model';

const mocks = vi.hoisted(() => ({ record: vi.fn(), publish: vi.fn() }));
vi.mock('../../../../platform/audit', () => ({ auditService: { record: mocks.record } }));
vi.mock('../../../../platform/realtime', () => ({ publishAuditedChange: mocks.publish }));

const {
  auditMaterialRequestAttachmentAdded,
  auditMaterialRequestAttachmentRemoved,
  auditMaterialRequestCancelled,
  auditMaterialRequestCreated,
  auditMaterialRequestEdited,
  materialRequestEntityRef,
  materialRequestSnapshot,
} = await import('./material-request-audit');

const REQUEST = '64a0000000000000000000d9';
const BRANCH = '64a0000000000000000000b1';
const COPY = '64a0000000000000000000d1';
const PIECE = '64a0000000000000000000e1';
const ASKER = '64a0000000000000000000a1';
const EMPLOYEE = '64a0000000000000000000a2';

const line = (over: object = {}) => ({
  _id: new Types.ObjectId(),
  itemId: new Types.ObjectId(),
  itemCode: 'ITM-00001',
  itemName: { ar: 'ورق تصوير', en: 'Copy paper' },
  unitId: new Types.ObjectId(PIECE),
  unitName: null,
  qty: 3,
  issuedQty: 0,
  cancelledQty: 0,
  notes: null,
  ...over,
});
const LINE_FACTS = { itemCode: 'ITM-00001', unitId: PIECE, qty: 3, notes: null };
/** The fields a request's trail reads; the model's other fields never reach it. */
const request = (over: object = {}): AdministrationMaterialRequestDoc =>
  ({
    _id: new Types.ObjectId(REQUEST),
    number: null,
    status: 'draft',
    issueStatus: 'notIssued',
    branchId: new Types.ObjectId(BRANCH),
    departmentId: new Types.ObjectId(COPY),
    requesterUserId: new Types.ObjectId(ASKER),
    requesterEmployeeId: new Types.ObjectId(EMPLOYEE),
    requesterName: 'صاحب الطلب',
    warehouse: { code: 'WH-01', name: { ar: 'الرئيسي', en: 'Main' } },
    notes: null,
    lines: [line()],
    cancelReason: null,
    ...over,
  }) as unknown as AdministrationMaterialRequestDoc;

const recorded = () => mocks.record.mock.calls.map(([entry]) => entry as Record<string, unknown>);
const SIGNAL = {
  entityRef: { moduleId: 'administration', entityType: 'materialRequest', entityId: REQUEST },
  action: 'update',
  branchId: BRANCH,
};
/** Exactly one row, and its one signal, on the request's branch. */
const oneRow = (action: string, changes: unknown[]) => {
  expect(recorded()).toEqual([{ entityRef: SIGNAL.entityRef, action, changes }]);
  expect(mocks.publish.mock.calls).toEqual([
    [{ ...SIGNAL, at: expect.stringMatching(/^\d{4}-\d\d-\d\dT/) as string }],
  ]);
};

beforeEach(() => {
  vi.resetAllMocks();
});

it('is the literal pair the realtime registry’s scan reads', () => {
  expect(materialRequestEntityRef(REQUEST)).toEqual(SIGNAL.entityRef);
  const source = readFileSync(
    join(dirname(fileURLToPath(import.meta.url)), 'material-request-audit.ts'),
    'utf8',
  );
  expect(source).toContain("entityType: 'materialRequest',");
});

it('compares the request’s facts, its lines summarized and no name among them', () => {
  expect(materialRequestSnapshot(request())).toEqual({
    number: null,
    status: 'draft',
    issueStatus: 'notIssued',
    branchId: BRANCH,
    departmentId: COPY,
    requesterUserId: ASKER,
    requesterEmployeeId: EMPLOYEE,
    warehouse: 'WH-01',
    notes: null,
    lines: [LINE_FACTS],
  });
});

describe('the rows', () => {
  it('a create says what it holds', async () => {
    await auditMaterialRequestCreated(request({ notes: 'للوردية' }));
    const [row] = recorded();
    expect(row?.action).toBe('create');
    const said = Object.fromEntries(
      (row?.changes as { field: string; new: unknown }[]).map(({ field, new: now }) => [
        field,
        now,
      ]),
    );
    expect(said).toMatchObject({
      ...{ status: 'draft', warehouse: 'WH-01', notes: 'للوردية' },
      ...{ requesterUserId: ASKER, requesterEmployeeId: EMPLOYEE },
    });
    expect(said.lines).toEqual([LINE_FACTS]);
    expect(mocks.publish).toHaveBeenCalledTimes(1);
  });

  it('an edit says what it changed, and a save that only took new names says nothing', async () => {
    const before = request();
    const refreshed = request({
      requesterName: 'الاسم بعد تعديله',
      warehouse: { code: 'WH-01', name: { ar: 'المركزي', en: 'Central' } },
      lines: [line({ itemName: { ar: 'ورق', en: 'Paper' } })],
    });
    await auditMaterialRequestEdited(before, refreshed);
    expect(mocks.record).not.toHaveBeenCalled();
    expect(mocks.publish).not.toHaveBeenCalled();

    await auditMaterialRequestEdited(before, request({ lines: [line({ qty: 4 })] }));
    oneRow('update', [{ field: 'lines', old: [LINE_FACTS], new: [{ ...LINE_FACTS, qty: 4 }] }]);
    vi.clearAllMocks();
    // Another store of the branch.
    await auditMaterialRequestEdited(
      before,
      request({ warehouse: { code: 'WH-02', name: { ar: 'الفرعي', en: 'Sub' } } }),
    );
    oneRow('update', [{ field: 'warehouse', old: 'WH-01', new: 'WH-02' }]);
    vi.clearAllMocks();
    // Three of another unit are not the three that were asked for.
    const box = '64a0000000000000000000e2';
    await auditMaterialRequestEdited(
      before,
      request({ lines: [line({ unitId: new Types.ObjectId(box) })] }),
    );
    oneRow('update', [
      { field: 'lines', old: [LINE_FACTS], new: [{ ...LINE_FACTS, unitId: box }] },
    ]);
  });

  it('a cancel says the status it left and why; a draft nobody had seen says no reason', async () => {
    const why = 'طُلب مرتين';
    await auditMaterialRequestCancelled(
      request({ number: 'MR-2027-000001' }),
      request({ number: 'MR-2027-000001', status: 'cancelled', cancelReason: why }),
    );
    oneRow('cancel', [
      { field: 'status', old: 'draft', new: 'cancelled' },
      { field: 'reason', old: null, new: why },
    ]);
    vi.clearAllMocks();
    await auditMaterialRequestCancelled(request(), request({ status: 'cancelled' }));
    oneRow('cancel', [{ field: 'status', old: 'draft', new: 'cancelled' }]);
  });

  it('a file linked, or taken off, says its category and its label', async () => {
    const entry = { categoryKey: 'administration-request-attachments', label: 'مذكرة' };
    const value = 'administration-request-attachments:مذكرة';
    await auditMaterialRequestAttachmentAdded(request(), entry);
    oneRow('update', [{ field: 'attachment', old: null, new: value }]);
    vi.clearAllMocks();
    await auditMaterialRequestAttachmentRemoved(request(), entry);
    oneRow('update', [{ field: 'attachment', old: value, new: null }]);
  });
});
