// Administrative Affairs' purchase requests over real HTTP, real RBAC and a real database (P2 plan
// §12.2), one file grown by each slice of P2 (RK-01). P2.2: drafts — the register, the record, the
// create and a draft's edit, the item reads opened to the picker, and the item's unit lock. P2.3:
// the submission to the approval chain — OD-19 A's three refusals at the request's own Unit, on
// chains written at `/system/approvals`' route; the yearly number, gap-free under ten submissions at
// once; the pin; and the live rung's approvers told, less the requester.
//
// What a mocked spec cannot see: the requester read from HR through the directory's self lookup and
// held to OD-16 A's placement rules; the request filed on that employee's department copy, under
// the top bar's choice; a draft that only its requester edits, in draft, at its version, in P2 plan
// §4.2's order; scope by real grants — a department copy, a branch, `own`, a `section` grant that
// must fail closed, an approve key alone — and the register's filters and sorts on stored rows,
// Cairo days included; the item picker opened to a requester with no item key; and an item edit
// refused once a request's line names the item. P2.6: a request's files, filed through the
// platform's real Files under the request, held to its requester and its draft on the module's
// routes and on the platform's own file paths alike, and behind the platform's scan gate. P2.5:
// the cancel and the requester's withdrawal over each row of P2 plan §7.4, under the seeded
// procurement manager's bundle, each refusal in §4.2's order, the approvers left waiting told, the
// event on rows 7 and 8 only, and each row's write held by its own filter. P2.W1: the register's
// sidebar row, the whole sidebar of a role holding only the seeded department requester bundle.
// P3.1 (P3 plan §12.2): the awaiting-sourcing queue on requests approved through the chain and
// planted as orders will leave them, and the sourceable-lines read the RFQ feature will call. P4.3
// (P4 plan §12.2): what an order claims of a request and gives back, in transactions like the
// order's own, two of them at once included; the cancel of what is left; and the register by how far
// each request is ordered.
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { Types } from 'mongoose';
import {
  AdministrationEvents,
  AdministrationTemplates,
  cairoYmd,
  formatAdministrationNumber,
  type AdministrationCatalogItemDto,
  type AdministrationItemCategoryDto,
  type AdministrationItemDto,
  type AdministrationPurchaseRequestAwaitingSourcingDto,
  type AdministrationPurchaseRequestDetailDto,
  type AdministrationPurchaseRequestDto,
  type AdministrationPurchaseRequestSummaryDto,
  type ApprovalWorkflowDto,
  type CreateRoleAssignment,
  type DataScope,
  type EventEnvelope,
  type MyApplicationCategoryDto,
} from '@ecms/contracts';
import { AuditLogModel } from '../../src/platform/audit/audit.model';
import { hasFileEntityAuthorizer } from '../../src/platform/files';
import { FileCategoryModel } from '../../src/platform/files/file-category.model';
import { FileModel } from '../../src/platform/files/file.model';
import { subscribe } from '../../src/platform/kernel/event-bus';
import { unitOfWork } from '../../src/platform/kernel/unit-of-work';
import { NotificationModel } from '../../src/platform/notifications/notification.model';
import { NotificationTemplateModel } from '../../src/platform/notifications/notification-template.model';
import { DepartmentModel } from '../../src/platform/organization';
import { BranchModel } from '../../src/platform/organization/branches/branch.model';
import {
  PurchaseRequestClaimMissed,
  claimPurchaseRequestLines,
  giveBackPurchaseRequestLines,
  registerPurchaseOrderClaimReader,
  sourceableLines,
  type PurchaseRequestQuantity,
} from '../../src/modules/administration/procurement/purchase-requests';
import { administrationPurchaseRequestRepository } from '../../src/modules/administration/procurement/purchase-requests/purchase-request.repository';
import { rbacService } from '../../src/platform/rbac';
import { RoleModel } from '../../src/platform/rbac/role.model';
import { EmployeeModel } from '../../src/modules/hr/employee-management/employees/employee.model';
import { AdministrationItemModel } from '../../src/modules/administration/catalog/items/item.model';
import { AdministrationPurchaseRequestModel } from '../../src/modules/administration/procurement/purchase-requests/purchase-request.model';
import { AdministrationCounterModel } from '../../src/modules/administration/shared/counter.model';
import { documentNumberAt } from '../../src/modules/administration/shared/document-number';
import { setAdministrationHookForTests } from '../../src/modules/administration/shared/test-hooks';
import { syncNavigationCatalog } from '../../src/seed-navigation';
import { type AuthContext } from '../../src/shared/types';
import {
  administrationApi,
  bootAdministration,
  data,
  plantEmployee,
  refusal,
  stopAdministration,
  type AdministrationWorld,
  type Placement,
} from './helpers/administration-fixtures';

const VIEW = 'administrationPurchaseRequest.view';
const CREATE = 'administrationPurchaseRequest.create';
const EDIT = 'administrationPurchaseRequest.edit';
const APPROVE = 'administrationPurchaseRequest.approve';
const CANCEL = 'administrationPurchaseRequest.cancel';
const RFQ_CREATE = 'administrationRfq.create';
/** The department requester bundle's keys (P2 plan §9.3). */
const REQUESTER_KEYS = [VIEW, CREATE, EDIT];

let world: AdministrationWorld;
/** The company department A1's copy and B's are linked to; A2's copy is linked to none. */
let catalog: string;
/** Branch A's two department copies — one linked to a company department, one not — and B's. */
let deptA1: string;
let deptA2: string;
let deptB: string;
/** An item at work, a second one, one retired, and one a request names before its unit changes. */
let paper: AdministrationItemDto;
let pens: AdministrationItemDto;
let retired: AdministrationItemDto;
let unitA: AdministrationCatalogItemDto;
let unitB: AdministrationCatalogItemDto;
let category: AdministrationItemCategoryDto;

interface Requester {
  id: string;
  email: string;
  token: string;
  employeeId: string;
}
/** A1's focal point and a colleague of the same copy; A2's focal point; B's. */
let focal: Requester;
let colleague: Requester;
let focalA2: Requester;
let focalB: Requester;

const as = (token: string, activeBranchId?: string) =>
  administrationApi(world.app, token, activeBranchId);

let serial = 0;
/**
 * Someone signed in with `keys` at `scope`, placed at `placement`, and — unless `employee` is
 * null — an employee HR places at `employee`'s branch and copy, linked to that login.
 */
const requester = async (
  who: string,
  scope: 'department' | 'branch' | 'organization' | 'own' | 'section',
  placement: Placement,
  employee: { branchId: string; departmentId: string; status?: 'active' | 'exited' } | null = {
    branchId: placement.branchId ?? '',
    departmentId: placement.departmentId ?? '',
  },
  keys: string[] = REQUESTER_KEYS,
): Promise<Requester> => {
  const signed = await world.person(`pr-${who}`, keys, scope, placement);
  serial += 1;
  const employeeId =
    employee === null
      ? ''
      : await plantEmployee(
          `PRQ-${String(serial).padStart(3, '0')}`,
          `موظف ${who}`,
          employee.branchId,
          employee.departmentId,
          employee.status ?? 'active',
          signed.id,
        );
  return { ...signed, employeeId };
};

const line = (item: AdministrationItemDto, qty = 2, notes?: string) => ({
  itemId: item.id,
  qty,
  ...(notes === undefined ? {} : { notes }),
});

const draft = async (
  who: Requester,
  body: Record<string, unknown> = { lines: [line(paper)] },
): Promise<AdministrationPurchaseRequestDetailDto> => {
  const res = await as(who.token).post('/purchase-requests', body);
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return data<AdministrationPurchaseRequestDetailDto>(res);
};

/** An item of its own for a case that changes or removes it, so no other case sees it move. */
const freshItem = async (ar: string, en: string): Promise<AdministrationItemDto> => {
  const res = await as(world.adminToken).post('/items', {
    name: { ar, en },
    categoryId: category.id,
    unitId: unitA.id,
  });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return data<AdministrationItemDto>(res);
};

/** Puts a request where a later slice's act would, written straight to the collection. */
const plant = async (id: string, set: Record<string, unknown>): Promise<void> => {
  await AdministrationPurchaseRequestModel.collection.updateOne(
    { _id: new Types.ObjectId(id) },
    { $set: set },
  );
};

/** The ids a register read returns — every page a case needs is one page here. */
const listed = async (token: string, query = '', activeBranchId?: string): Promise<string[]> => {
  const res = await as(token, activeBranchId).get(`/purchase-requests?pageSize=100${query}`);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return data<AdministrationPurchaseRequestDto[]>(res).map((row) => row.id);
};

const trail = (entityId: string) =>
  AuditLogModel.find({
    'entityRef.moduleId': 'administration',
    'entityRef.entityType': 'purchaseRequest',
    'entityRef.entityId': entityId,
  })
    .sort({ _id: 1 })
    .lean()
    .exec();

const refused = (
  res: Awaited<ReturnType<ReturnType<typeof as>['get']>>,
  status: number,
  code: string,
  details?: string[],
) => {
  expect(res.status, JSON.stringify(res.body)).toBe(status);
  expect(refusal(res).code).toBe(code);
  if (details !== undefined) {
    expect(refusal(res).details?.map((detail) => `${detail.field ?? ''}:${detail.code}`)).toEqual(
      details,
    );
  }
};

/** The chain the screen lists for the type at a place, named as a save names the row it replaces. */
const basisAt = async (
  departmentCatalogId: string | null,
  branchId: string | null,
): Promise<{ id: string; version: number } | null> => {
  const res = await request(world.app)
    .get('/api/v1/platform/approvals')
    .set('Authorization', `Bearer ${world.adminToken}`);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  const row = data<ApprovalWorkflowDto[]>(res).find(
    (w) =>
      w.requestType === 'administration.purchaseRequest' &&
      (w.department?.id ?? null) === departmentCatalogId &&
      (w.branch?.id ?? null) === branchId,
  );
  return row === undefined ? null : { id: row.id, version: row.version };
};

/** A chain written as the chain screen writes it, at `/system/approvals`' route (PX-1.6). */
const writeChain = async (
  departmentCatalogId: string | null,
  branchId: string | null,
  steps: object[],
): Promise<ApprovalWorkflowDto> => {
  const res = await request(world.app)
    .put('/api/v1/platform/approvals')
    .set('Authorization', `Bearer ${world.adminToken}`)
    .send({
      requestType: 'administration.purchaseRequest',
      departmentCatalogId,
      branchId,
      steps,
      isActive: true,
      basedOn: await basisAt(departmentCatalogId, branchId),
    });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return data<ApprovalWorkflowDto>(res);
};

beforeAll(async () => {
  world = await bootAdministration('purchase-requests');
  const admin = (path: string, body: Record<string, unknown>) =>
    administrationApi(world.app, world.adminToken).post(path, body);
  // The platform's organization routes, as the super-admin writes them.
  const org = async (path: string, body: Record<string, unknown>): Promise<string> => {
    const res = await request(world.app)
      .post(`/api/v1/platform${path}`)
      .set('Authorization', `Bearer ${world.adminToken}`)
      .send(body);
    expect(res.status, `${path}: ${JSON.stringify(res.body)}`).toBe(201);
    return data<{ id: string }>(res).id;
  };
  const catalogId = await org('/department-catalog', {
    code: 'ADM-PRQ',
    name: { ar: 'الشئون الإدارية', en: 'Administrative Affairs' },
  });
  catalog = catalogId;
  deptA1 = await org('/departments', { code: 'PRQ-A1', branchId: world.branchAId, catalogId });
  deptA2 = await org('/departments', {
    code: 'PRQ-A2',
    branchId: world.branchAId,
    name: { ar: 'الصيانة', en: 'Maintenance' },
  });
  deptB = await org('/departments', { code: 'PRQ-B', branchId: world.branchBId, catalogId });

  const units = async (ar: string, en: string) => {
    const res = await admin('/catalog-items', { kind: 'unit', name: { ar, en } });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    return data<AdministrationCatalogItemDto>(res);
  };
  unitA = await units('رزمة', 'Ream');
  unitB = await units('علبة', 'Box');
  const cat = await admin('/item-categories', { name: { ar: 'قرطاسية', en: 'Stationery' } });
  expect(cat.status, JSON.stringify(cat.body)).toBe(201);
  category = data<AdministrationItemCategoryDto>(cat);
  const item = async (ar: string, en: string) => {
    const res = await admin('/items', {
      name: { ar, en },
      categoryId: category.id,
      unitId: unitA.id,
    });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    return data<AdministrationItemDto>(res);
  };
  paper = await item('ورق تصوير', 'Copy paper');
  pens = await item('أقلام جاف', 'Ballpoint pens');
  retired = await item('ورق كربون', 'Carbon paper');
  const retiring = await as(world.adminToken).patch(`/items/${retired.id}`, {
    isActive: false,
    version: retired.version,
  });
  expect(retiring.status, JSON.stringify(retiring.body)).toBe(200);

  focal = await requester('focal', 'department', {
    branchId: world.branchAId,
    departmentId: deptA1,
  });
  colleague = await requester('colleague', 'department', {
    branchId: world.branchAId,
    departmentId: deptA1,
  });
  focalA2 = await requester('focal-a2', 'department', {
    branchId: world.branchAId,
    departmentId: deptA2,
  });
  focalB = await requester('focal-b', 'department', {
    branchId: world.branchBId,
    departmentId: deptB,
  });
}, 240_000);

afterAll(async () => {
  await stopAdministration();
});

describe('the seed (P2 plan §6.3)', () => {
  it('ensures this Cairo year’s purchase-request series at boot, at its floor', async () => {
    const { series } = documentNumberAt('purchaseRequest', new Date());
    const counter = await AdministrationCounterModel.findOne({ key: series.key }).lean().exec();
    expect(counter, series.key).not.toBeNull();
  });
});

describe('a focal point’s draft (OD-16 A; P2 plan §4.2)', () => {
  it('creates a draft on their department copy, its snapshots written by the server', async () => {
    const created = await draft(focal, {
      neededBy: '2026-12-15',
      justification: 'مستلزمات الربع الأول',
      lines: [line(paper, 5, 'للطابعة الرئيسية'), line(pens, 12)],
    });
    expect(created).toMatchObject({
      number: null,
      status: 'draft',
      orderStatus: 'notOrdered',
      branchId: world.branchAId,
      branchName: { ar: 'فرع أ', en: 'Branch A' },
      departmentId: deptA1,
      departmentName: { ar: 'الشئون الإدارية', en: 'Administrative Affairs' },
      requesterUserId: focal.id,
      requesterName: 'موظف focal',
      neededBy: '2026-12-15',
      justification: 'مستلزمات الربع الأول',
      notes: null,
      lineCount: 2,
      submittedAt: null,
      businessDate: null,
      approvalRounds: [],
      version: 0,
      requester: {
        // A planted employee's job title names no row, so the snapshot has none (P2 plan §12.2).
        jobTitle: null,
        departmentId: deptA1,
        departmentName: { ar: 'الشئون الإدارية', en: 'Administrative Affairs' },
      },
    });
    expect(created.requester.employeeCode).toMatch(/^PRQ-/);
    // Design §2.1's PersonSnap and nothing of HR's beyond it: no employee id (P2 plan §6.5).
    expect(Object.keys(created.requester).sort()).toEqual([
      'departmentId',
      'departmentName',
      'employeeCode',
      'jobTitle',
    ]);
    // The unit is the item's, never the client's (OD-07), and each line copies its item.
    expect(created.lines).toEqual([
      expect.objectContaining({
        itemId: paper.id,
        itemCode: paper.code,
        itemName: paper.name,
        unitId: unitA.id,
        unitName: unitA.name,
        qty: 5,
        orderedQty: 0,
        cancelledQty: 0,
        notes: 'للطابعة الرئيسية',
      }),
      expect.objectContaining({ itemId: pens.id, qty: 12, notes: null }),
    ]);
    expect(created.availableActions).toEqual([
      { key: 'edit', permission: EDIT, enabled: true, reason: null },
      { key: 'submit', permission: CREATE, enabled: true, reason: null },
      { key: 'withdraw', permission: VIEW, enabled: true, reason: null },
    ]);

    const read = data<AdministrationPurchaseRequestDetailDto>(
      await as(focal.token).get(`/purchase-requests/${created.id}`),
    );
    expect(read).toEqual(created);

    const [row] = await trail(created.id);
    expect(row?.action).toBe('create');
    expect(row?.changes).toContainEqual({
      field: 'lines',
      old: null,
      new: [
        { itemCode: paper.code, qty: 5, notes: 'للطابعة الرئيسية' },
        { itemCode: pens.code, qty: 12, notes: null },
      ],
    });
    // The trail copies no person's name: HR's permanent delete never rewrites it.
    expect(JSON.stringify(row)).not.toContain('موظف focal');
  });

  it('edits its draft: a kept line keeps its id, a new line is added, a left-out one goes', async () => {
    const created = await draft(focal, { lines: [line(paper, 3), line(pens, 1)] });
    const [kept, dropped] = created.lines;
    const res = await as(focal.token).patch(`/purchase-requests/${created.id}`, {
      notes: 'تسليم المخزن الرئيسي',
      lines: [{ lineId: kept?.lineId, itemId: paper.id, qty: 4 }, line(pens, 6)],
      version: 0,
    });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const edited = data<AdministrationPurchaseRequestDetailDto>(res);
    expect(edited.version).toBe(1);
    expect(edited.notes).toBe('تسليم المخزن الرئيسي');
    expect(edited.lines.map((l) => [l.itemId, l.qty])).toEqual([
      [paper.id, 4],
      [pens.id, 6],
    ]);
    expect(edited.lines[0]?.lineId).toBe(kept?.lineId);
    expect(edited.lines.map((l) => l.lineId)).not.toContain(dropped?.lineId);
    const rows = await trail(created.id);
    expect(rows.map((row) => row.action)).toEqual(['create', 'update']);

    // A save that changes nothing the trail compares writes no row.
    const again = await as(focal.token).patch(`/purchase-requests/${created.id}`, { version: 1 });
    expect(again.status, JSON.stringify(again.body)).toBe(200);
    expect((await trail(created.id)).map((row) => row.action)).toEqual(['create', 'update']);
  });

  it('a null clears a text, and lines left out are kept', async () => {
    const created = await draft(focal, {
      neededBy: '2027-01-10',
      justification: 'سبب',
      lines: [line(paper)],
    });
    const res = await as(focal.token).patch(`/purchase-requests/${created.id}`, {
      neededBy: null,
      justification: null,
      version: 0,
    });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const edited = data<AdministrationPurchaseRequestDetailDto>(res);
    expect(edited).toMatchObject({ neededBy: null, justification: null, lineCount: 1 });
    expect(edited.lines[0]?.lineId).toBe(created.lines[0]?.lineId);
  });

  describe('a draft’s save rewrites its snapshots (P2 plan §6.1)', () => {
    it('from live data: the item’s new name and the requester’s, and no trail row for either', async () => {
      const renamed = await requester('renamed', 'department', {
        branchId: world.branchAId,
        departmentId: deptA1,
      });
      const toner = await freshItem('حبر طابعة', 'Printer toner');
      const created = await draft(renamed, { lines: [line(toner, 2)] });
      expect(created.requesterName).toBe('موظف renamed');
      const itemRenamed = await as(world.adminToken).patch(`/items/${toner.id}`, {
        name: { ar: 'حبر طابعة ليزر', en: 'Laser printer toner' },
        version: toner.version,
      });
      expect(itemRenamed.status, JSON.stringify(itemRenamed.body)).toBe(200);
      await EmployeeModel.collection.updateOne(
        { _id: new Types.ObjectId(renamed.employeeId) },
        { $set: { 'personal.fullNameAr': 'اسم جديد للموظف' } },
      );

      const res = await as(renamed.token).patch(`/purchase-requests/${created.id}`, {
        version: 0,
      });
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      const saved = data<AdministrationPurchaseRequestDetailDto>(res);
      expect(saved.requesterName).toBe('اسم جديد للموظف');
      expect(saved.lines[0]?.itemName).toEqual({ ar: 'حبر طابعة ليزر', en: 'Laser printer toner' });
      // The trail compares ids, never names (design §10.1).
      expect((await trail(created.id)).map((row) => row.action)).toEqual(['create']);
    });

    it('a requester whose HR record lost its department still saves; the copy stays the filing one', async () => {
      const unplacedLater = await requester('unplaced-later', 'department', {
        branchId: world.branchAId,
        departmentId: deptA1,
      });
      const created = await draft(unplacedLater);
      // HR's directory then spells the missing department 'null'; the login keeps its placement.
      await EmployeeModel.collection.updateOne(
        { _id: new Types.ObjectId(unplacedLater.employeeId) },
        { $set: { departmentId: null, 'employment.departmentId': null } },
      );
      const res = await as(unplacedLater.token).patch(`/purchase-requests/${created.id}`, {
        notes: 'بعد النقل',
        version: 0,
      });
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      expect(data<AdministrationPurchaseRequestDetailDto>(res)).toMatchObject({
        notes: 'بعد النقل',
        departmentId: deptA1,
        departmentName: { ar: 'الشئون الإدارية', en: 'Administrative Affairs' },
        requester: {
          departmentId: deptA1,
          departmentName: { ar: 'الشئون الإدارية', en: 'Administrative Affairs' },
        },
      });
    });

    it('a requester HR moved to another copy, who still edits through a branch grant: the department named stays the filing copy’s', async () => {
      const mover = await requester('mover', 'branch', {
        branchId: world.branchAId,
        departmentId: deptA1,
      });
      const created = await draft(mover);
      await EmployeeModel.collection.updateOne(
        { _id: new Types.ObjectId(mover.employeeId) },
        {
          $set: {
            departmentId: new Types.ObjectId(deptA2),
            'employment.departmentId': new Types.ObjectId(deptA2),
          },
        },
      );
      const res = await as(mover.token).patch(`/purchase-requests/${created.id}`, {
        notes: 'بعد النقل',
        version: 0,
      });
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      const saved = data<AdministrationPurchaseRequestDetailDto>(res);
      expect(saved).toMatchObject({
        branchId: world.branchAId,
        departmentId: deptA1,
        departmentName: { ar: 'الشئون الإدارية', en: 'Administrative Affairs' },
        requester: {
          departmentId: deptA1,
          departmentName: { ar: 'الشئون الإدارية', en: 'Administrative Affairs' },
        },
      });
      const [row] = data<AdministrationPurchaseRequestDto[]>(
        await as(mover.token).get(`/purchase-requests?requesterUserId=${mover.id}`),
      );
      expect(row).toMatchObject({
        departmentId: deptA1,
        departmentName: { ar: 'الشئون الإدارية', en: 'Administrative Affairs' },
      });
    });
  });

  describe('who may raise one (P2 plan §4.4)', () => {
    it('a login that names no employee: 422 TRANSITION_BLOCKED, requester · noEmployee', async () => {
      const nobody = await requester(
        'no-employee',
        'department',
        { branchId: world.branchAId, departmentId: deptA1 },
        null,
      );
      refused(
        await as(nobody.token).post('/purchase-requests', { lines: [] }),
        422,
        'ADMINISTRATION_TRANSITION_BLOCKED',
        ['requester:noEmployee'],
      );
    });

    it('an employee with no department: 422 TRANSITION_BLOCKED, requester · unplaced', async () => {
      const unplaced = await requester('unplaced', 'department', {
        branchId: world.branchAId,
        departmentId: deptA1,
      });
      await EmployeeModel.collection.updateOne(
        { _id: new Types.ObjectId(unplaced.employeeId) },
        { $set: { departmentId: null, 'employment.departmentId': null } },
      );
      refused(
        await as(unplaced.token).post('/purchase-requests', { lines: [] }),
        422,
        'ADMINISTRATION_TRANSITION_BLOCKED',
        ['requester:unplaced'],
      );
    });

    it('an employee who has left: 422 ADMINISTRATION_EMPLOYEE_EXITED, requester · exited', async () => {
      const leaver = await requester(
        'leaver',
        'department',
        { branchId: world.branchAId, departmentId: deptA1 },
        { branchId: world.branchAId, departmentId: deptA1, status: 'exited' },
      );
      refused(
        await as(leaver.token).post('/purchase-requests', { lines: [] }),
        422,
        'ADMINISTRATION_EMPLOYEE_EXITED',
        ['requester:exited'],
      );
    });

    it('an employee whose branch is not their copy’s: 422, requester · placementMismatch', async () => {
      const astray = await requester(
        'astray',
        'department',
        { branchId: world.branchAId, departmentId: deptA1 },
        { branchId: world.branchBId, departmentId: deptA1 },
      );
      refused(
        await as(astray.token).post('/purchase-requests', { lines: [] }),
        422,
        'ADMINISTRATION_TRANSITION_BLOCKED',
        ['requester:placementMismatch'],
      );
    });

    it('a narrowed organization holder whose top bar excludes their branch: 400 OUT_OF_REACH', async () => {
      const wide = await requester('org-wide', 'organization', {
        branchId: world.branchAId,
        departmentId: deptA1,
      });
      refused(
        await as(wide.token, world.branchBId).post('/purchase-requests', { lines: [] }),
        400,
        'VALIDATION_FAILED',
        ['branchId:OUT_OF_REACH'],
      );
      // The whole company, or the request's own branch, files it on the requester's copy.
      const filed = data<AdministrationPurchaseRequestDetailDto>(
        await as(wide.token, world.branchAId).post('/purchase-requests', { lines: [] }),
      );
      expect(filed).toMatchObject({ branchId: world.branchAId, departmentId: deptA1 });
    });

    it('a create key over another copy only: 403', async () => {
      const elsewhere = await requester(
        'elsewhere',
        'department',
        { branchId: world.branchAId, departmentId: deptA2 },
        { branchId: world.branchAId, departmentId: deptA1 },
      );
      refused(
        await as(elsewhere.token).post('/purchase-requests', { lines: [] }),
        403,
        'FORBIDDEN',
      );
    });
  });

  describe('its lines', () => {
    it('two lines may name one item, told apart by their notes: 201, each line with an id of its own (the owner’s answer of 2026-11-29)', async () => {
      const created = await draft(focal, {
        lines: [line(paper, 2, 'لقاعة الاجتماعات'), line(paper, 1, 'لمكتب الاستقبال')],
      });
      expect(created.lines.map((l) => [l.itemId, l.qty, l.notes])).toEqual([
        [paper.id, 2, 'لقاعة الاجتماعات'],
        [paper.id, 1, 'لمكتب الاستقبال'],
      ]);
      expect(new Set(created.lines.map((l) => l.lineId)).size).toBe(2);
    });

    it('a retired item is refused on a new line, and kept on a kept line (OD-70 A)', async () => {
      refused(
        await as(focal.token).post('/purchase-requests', { lines: [line(paper), line(retired)] }),
        422,
        'ADMINISTRATION_REFERENCE_INACTIVE',
        ['lines.1.itemId:inactive'],
      );
      // A line written while its item was active keeps it after the item retires.
      const created = await draft(focal, { lines: [line(pens, 1)] });
      const keptLine = created.lines[0];
      const itemRow = data<AdministrationItemDto>(
        await as(world.adminToken).get(`/items/${pens.id}`),
      );
      const retiring = await as(world.adminToken).patch(`/items/${pens.id}`, {
        isActive: false,
        version: itemRow.version,
      });
      expect(retiring.status, JSON.stringify(retiring.body)).toBe(200);
      try {
        const kept = await as(focal.token).patch(`/purchase-requests/${created.id}`, {
          lines: [{ lineId: keptLine?.lineId, itemId: pens.id, qty: 2 }],
          version: 0,
        });
        expect(kept.status, JSON.stringify(kept.body)).toBe(200);
        // The same item on a new line is a new reference.
        refused(
          await as(focal.token).patch(`/purchase-requests/${created.id}`, {
            lines: [line(pens, 1)],
            version: 1,
          }),
          422,
          'ADMINISTRATION_REFERENCE_INACTIVE',
          ['lines.0.itemId:inactive'],
        );
      } finally {
        const now = data<AdministrationItemDto>(
          await as(world.adminToken).get(`/items/${pens.id}`),
        );
        await as(world.adminToken).patch(`/items/${pens.id}`, {
          isActive: true,
          version: now.version,
        });
      }
    });

    it('a kept line switched to a retired item is a new reference: 422 REFERENCE_INACTIVE', async () => {
      const created = await draft(focal, { lines: [line(paper, 1)] });
      refused(
        await as(focal.token).patch(`/purchase-requests/${created.id}`, {
          lines: [{ lineId: created.lines[0]?.lineId, itemId: retired.id, qty: 1 }],
          version: 0,
        }),
        422,
        'ADMINISTRATION_REFERENCE_INACTIVE',
        ['lines.0.itemId:inactive'],
      );
    });

    it('a kept line whose item no longer resolves keeps its copy, and still takes the edit', async () => {
      const gone = await freshItem('ورق مقوى', 'Cardboard');
      const created = await draft(focal, { lines: [line(gone, 1, 'قبل')] });
      // A line saved before lines copied their item's kind (G1), so it has none to keep.
      await AdministrationPurchaseRequestModel.collection.updateOne(
        { _id: new Types.ObjectId(created.id) },
        { $unset: { 'lines.0.stockTracked': '' } },
      );
      // No route removes an item; an operator's hand fix is what leaves a line naming nothing.
      await AdministrationItemModel.collection.deleteOne({ _id: new Types.ObjectId(gone.id) });
      const res = await as(focal.token).patch(`/purchase-requests/${created.id}`, {
        lines: [{ lineId: created.lines[0]?.lineId, itemId: gone.id, qty: 9, notes: 'بعد' }],
        version: 0,
      });
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      expect(data<AdministrationPurchaseRequestDetailDto>(res).lines).toEqual([
        expect.objectContaining({
          lineId: created.lines[0]?.lineId,
          itemId: gone.id,
          itemName: { ar: 'ورق مقوى', en: 'Cardboard' },
          qty: 9,
          notes: 'بعد',
          // Still unknown: the save stamps no kind it never copied (G1; the owner's answer).
          stockTracked: null,
        }),
      ]);
      // A new line naming it is a 404.
      const res404 = await as(focal.token).patch(`/purchase-requests/${created.id}`, {
        lines: [line(gone, 1)],
        version: 1,
      });
      expect(res404.status, JSON.stringify(res404.body)).toBe(404);
    });

    it('a line id the request does not have: 422 TRANSITION_BLOCKED, unknownLine', async () => {
      const created = await draft(focal);
      const other = await draft(focal);
      refused(
        await as(focal.token).patch(`/purchase-requests/${created.id}`, {
          lines: [line(paper), { lineId: other.lines[0]?.lineId, itemId: paper.id, qty: 1 }],
          version: 0,
        }),
        422,
        'ADMINISTRATION_TRANSITION_BLOCKED',
        ['lines.1.lineId:unknownLine'],
      );
    });

    it('an item that does not exist: 404', async () => {
      const res = await as(focal.token).post('/purchase-requests', {
        lines: [line(paper), { itemId: String(new Types.ObjectId()), qty: 1 }],
      });
      expect(res.status, JSON.stringify(res.body)).toBe(404);
      expect(refusal(res).code).toBe('NOT_FOUND');
    });
  });

  describe('the order of an edit’s checks (P2 plan §4.2)', () => {
    it('a stale edit is 409 STALE_DOCUMENT', async () => {
      const created = await draft(focal);
      refused(
        await as(focal.token).patch(`/purchase-requests/${created.id}`, { notes: 'x', version: 3 }),
        409,
        'STALE_DOCUMENT',
      );
    });

    it('an edit of a submitted request is 422 INVALID_TRANSITION — also when its version is stale', async () => {
      const created = await draft(focal);
      await plant(created.id, { status: 'pendingApproval', number: 'PR-2025-009001', __v: 1 });
      for (const version of [1, 0]) {
        refused(
          await as(focal.token).patch(`/purchase-requests/${created.id}`, { notes: 'x', version }),
          422,
          'ADMINISTRATION_INVALID_TRANSITION',
          ['status:pendingApproval'],
        );
      }
    });

    it('a colleague’s edit of another’s draft is 403, though the colleague reads it', async () => {
      const created = await draft(focal);
      refused(
        await as(colleague.token).patch(`/purchase-requests/${created.id}`, {
          notes: 'x',
          version: 0,
        }),
        403,
        'FORBIDDEN',
      );
      const read = data<AdministrationPurchaseRequestDetailDto>(
        await as(colleague.token).get(`/purchase-requests/${created.id}`),
      );
      expect(read.availableActions).toEqual([
        { key: 'edit', permission: EDIT, enabled: false, reason: 'notRequester' },
        { key: 'submit', permission: CREATE, enabled: false, reason: 'notRequester' },
      ]);
      // Nothing was written.
      expect(read.version).toBe(0);
    });

    it('an organization-wide edit key the top bar narrows to another branch: listed outOfReach, and the edit is 404', async () => {
      const wide = await requester(
        'org-editor',
        'branch',
        { branchId: world.branchAId, departmentId: deptA1 },
        undefined,
        [VIEW],
      );
      const role = await rbacService.createRole(
        {
          name: { en: 'PR organization editor', ar: 'محرر طلبات الشراء على مستوى الشركة' },
          permissionKeys: [CREATE, EDIT],
        },
        world.adminId,
      );
      await rbacService.ensureAssignment(wide.id, String(role._id), 'organization');
      const token = await world.login(wide.email);
      const created = await draft({ ...wide, token });
      // The whole company: the record offers the edit, and the edit saves.
      const whole = data<AdministrationPurchaseRequestDetailDto>(
        await as(token).get(`/purchase-requests/${created.id}`),
      );
      expect(whole.availableActions.find((act) => act.key === 'edit')).toMatchObject({
        enabled: true,
      });
      // Branch B in the top bar: `.view`, a home-branch grant, still reads the record; `.edit`
      // and `.create`, organization-wide, now read branch B only (ADR-028).
      const narrowed = data<AdministrationPurchaseRequestDetailDto>(
        await as(token, world.branchBId).get(`/purchase-requests/${created.id}`),
      );
      expect(narrowed.availableActions).toEqual([
        { key: 'edit', permission: EDIT, enabled: false, reason: 'outOfReach' },
        { key: 'submit', permission: CREATE, enabled: false, reason: 'outOfReach' },
        { key: 'withdraw', permission: VIEW, enabled: true, reason: null },
      ]);
      refused(
        await as(token, world.branchBId).patch(`/purchase-requests/${created.id}`, {
          notes: 'x',
          version: 0,
        }),
        404,
        'NOT_FOUND',
      );
      const saved = await as(token).patch(`/purchase-requests/${created.id}`, {
        notes: 'x',
        version: 0,
      });
      expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    });

    it('another copy’s request is a 404 to the edit, before anything else is said of it', async () => {
      const inB = await draft(focalB);
      refused(
        await as(focal.token).patch(`/purchase-requests/${inB.id}`, { notes: 'x', version: 9 }),
        404,
        'NOT_FOUND',
      );
    });
  });
});

describe('scope (design §7.1, §7.3; RK-15)', () => {
  let inA1: AdministrationPurchaseRequestDetailDto;
  let inA2: AdministrationPurchaseRequestDetailDto;
  let inB: AdministrationPurchaseRequestDetailDto;

  beforeAll(async () => {
    inA1 = await draft(focal);
    inA2 = await draft(focalA2);
    inB = await draft(focalB);
  });

  it('a department reader reads its copy only — not the other copy of its branch', async () => {
    const ids = await listed(focal.token);
    expect(ids).toContain(inA1.id);
    expect(ids).not.toContain(inA2.id);
    expect(ids).not.toContain(inB.id);
    refused(await as(focal.token).get(`/purchase-requests/${inA2.id}`), 404, 'NOT_FOUND');
  });

  it('a branch reader reads its branch, both copies; another branch’s request is 404', async () => {
    const reader = await world.person('pr-branch-reader', [VIEW], 'branch', {
      branchId: world.branchAId,
    });
    const ids = await listed(reader.token);
    expect(ids).toEqual(expect.arrayContaining([inA1.id, inA2.id]));
    expect(ids).not.toContain(inB.id);
    refused(await as(reader.token).get(`/purchase-requests/${inB.id}`), 404, 'NOT_FOUND');
  });

  it('`own` reads what the holder raised, and nothing else', async () => {
    const own = await requester(
      'own',
      'own',
      { branchId: world.branchAId, departmentId: deptA1 },
      undefined,
      [VIEW],
    );
    const role = await rbacService.createRole(
      { name: { en: 'PR own creator', ar: 'منشئ طلبات الشراء' }, permissionKeys: [CREATE] },
      world.adminId,
    );
    await rbacService.ensureAssignment(own.id, String(role._id), 'department');
    const token = await world.login(own.email);
    const mine = await draft({ ...own, token });
    expect(await listed(token)).toEqual([mine.id]);
    refused(await as(token).get(`/purchase-requests/${inA1.id}`), 404, 'NOT_FOUND');
  });

  it('a `section` grant reads as `own` — a request carries no section, so it fails closed', async () => {
    const section = await world.person('pr-section', [VIEW], 'section', {
      branchId: world.branchAId,
      departmentId: deptA1,
    });
    expect(await listed(section.token)).toEqual([]);
    refused(await as(section.token).get(`/purchase-requests/${inA1.id}`), 404, 'NOT_FOUND');
  });

  it('a holder of `.approve` alone reads a request’s record in their reach, and no register', async () => {
    const approver = await world.person('pr-approver', [APPROVE], 'department', {
      branchId: world.branchAId,
      departmentId: deptA1,
    });
    const read = await as(approver.token).get(`/purchase-requests/${inA1.id}`);
    expect(read.status, JSON.stringify(read.body)).toBe(200);
    // Nothing to decide on a draft: no act is listed for them.
    expect(data<AdministrationPurchaseRequestDetailDto>(read).availableActions).toEqual([]);
    refused(await as(approver.token).get(`/purchase-requests/${inA2.id}`), 404, 'NOT_FOUND');
    refused(await as(approver.token).get('/purchase-requests'), 403, 'FORBIDDEN');
  });

  it('a key of another module reads nothing and writes nothing: 403', async () => {
    const outsider = as(world.outsiderToken);
    for (const res of [
      await outsider.get('/purchase-requests'),
      await outsider.get(`/purchase-requests/${inA1.id}`),
      await outsider.post('/purchase-requests', { lines: [] }),
      await outsider.patch(`/purchase-requests/${inA1.id}`, { notes: 'x', version: 0 }),
      await outsider.post(`/purchase-requests/${inA1.id}/decide`, {
        decision: 'approved',
        version: 0,
      }),
      await outsider.post(`/purchase-requests/${inA1.id}/return`, { version: 0, reason: 'x' }),
    ]) {
      refused(res, 403, 'FORBIDDEN');
    }
  });
});

describe('the register’s filters and sorts (P2 plan §4.1)', () => {
  let sorter: Requester;
  /** Three requests of one requester, planted where later acts would leave them. */
  let first: string;
  let second: string;
  let third: string;
  let reader: string;

  beforeAll(async () => {
    sorter = await requester('sorter', 'department', {
      branchId: world.branchAId,
      departmentId: deptA2,
    });
    first = (await draft(sorter)).id;
    second = (await draft(sorter)).id;
    third = (await draft(sorter)).id;
    await plant(first, {
      status: 'pendingApproval',
      number: 'PR-2025-000103',
      createdAt: new Date('2026-03-10T21:30:00.000Z'), // 23:30 on 10 March, Cairo time
      submittedAt: new Date('2026-03-12T08:00:00.000Z'),
      neededBy: new Date('2026-04-01T00:00:00.000Z'),
    });
    await plant(second, {
      status: 'approved',
      number: 'PR-2025-000101',
      createdAt: new Date('2026-03-11T08:00:00.000Z'),
      submittedAt: new Date('2026-03-11T09:00:00.000Z'),
      neededBy: new Date('2026-05-01T00:00:00.000Z'),
    });
    await plant(third, {
      createdAt: new Date('2026-03-09T08:00:00.000Z'),
      neededBy: new Date('2026-03-20T00:00:00.000Z'),
    });
    reader = (
      await world.person('pr-filter-reader', [VIEW], 'branch', { branchId: world.branchAId })
    ).token;
  });

  const mine = () => `&requesterUserId=${sorter.id}`;

  it('narrows to the requester asked for', async () => {
    expect((await listed(reader, mine())).sort()).toEqual([first, second, third].sort());
  });

  it('takes two statuses at once', async () => {
    expect((await listed(reader, `${mine()}&status=pendingApproval,approved`)).sort()).toEqual(
      [first, second].sort(),
    );
    expect(await listed(reader, `${mine()}&status=draft`)).toEqual([third]);
  });

  it('narrows to the copies asked for; a copy outside the reach adds no row', async () => {
    const inB = await draft(focalB);
    const ids = await listed(reader, `&departmentIds=${deptA2},${deptB}`);
    expect(ids).toEqual(expect.arrayContaining([first, second, third]));
    expect(ids).not.toContain(inB.id);
    expect(await listed(reader, `&departmentIds=${deptB}`)).toEqual([]);
  });

  it('bounds created by Cairo days: 23:30 in Cairo counts on its own day', async () => {
    expect(await listed(reader, `${mine()}&from=2026-03-10&to=2026-03-10`)).toEqual([first]);
    expect(await listed(reader, `${mine()}&to=2026-03-09`)).toEqual([third]);
    expect(await listed(reader, `${mine()}&from=2026-03-11`)).toEqual([second]);
  });

  it('searches a number from its first character, without regard to case', async () => {
    expect((await listed(reader, `${mine()}&search=pr-2025-0001`)).sort()).toEqual(
      [first, second].sort(),
    );
    expect(await listed(reader, `${mine()}&search=PR-2025-000103`)).toEqual([first]);
    expect(await listed(reader, `${mine()}&search=2025-0001`)).toEqual([]);
  });

  it.each([
    ['createdAt', 'asc', () => [third, first, second]],
    ['createdAt', 'desc', () => [second, first, third]],
    ['neededBy', 'asc', () => [third, first, second]],
    ['neededBy', 'desc', () => [second, first, third]],
    // A draft has no number and no submission; Mongo orders a null first ascending.
    ['number', 'asc', () => [third, second, first]],
    ['number', 'desc', () => [first, second, third]],
    ['submittedAt', 'asc', () => [third, second, first]],
    ['submittedAt', 'desc', () => [first, second, third]],
  ])('sorts by %s %s', async (sortBy, sortDir, expected) => {
    expect(await listed(reader, `${mine()}&sortBy=${sortBy}&sortDir=${sortDir}`)).toEqual(
      expected(),
    );
  });

  it('by default, newest created first', async () => {
    expect(await listed(reader, mine())).toEqual([second, first, third]);
  });
});

// P2.7 — the register's summary (P2 plan §4.1, §6.5): the register's own set, counted. Its requests
// are filed on three copies of its own — two in branch A, one in B — so no other case's requests
// are in its counts, and each is planted at the status and the Cairo month a case reads.
describe('the register’s summary (P2.7; P2 plan §4.1, §6.5)', () => {
  let storesCopy: string;
  let accountsCopy: string;
  let elsewhereCopy: string;
  let storesFocal: Requester;
  let copies: string;

  const summary = async (
    token: string,
    query = '',
    activeBranchId?: string,
  ): Promise<AdministrationPurchaseRequestSummaryDto> => {
    const res = await as(token, activeBranchId).get(`/purchase-requests/summary?${query}`);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    return data<AdministrationPurchaseRequestSummaryDto>(res);
  };
  /** The register's `totalItems` for the same reader and filters. */
  const registerTotal = async (token: string, query = '', activeBranchId?: string) => {
    const res = await as(token, activeBranchId).get(`/purchase-requests?pageSize=1&${query}`);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    return (res.body as { meta: { totalItems: number } }).meta.totalItems;
  };

  beforeAll(async () => {
    const copy = async (code: string, branchId: string, ar: string, en: string) => {
      const res = await request(world.app)
        .post('/api/v1/platform/departments')
        .set('Authorization', `Bearer ${world.adminToken}`)
        .send({ code, branchId, name: { ar, en } });
      expect(res.status, JSON.stringify(res.body)).toBe(201);
      return data<{ id: string }>(res).id;
    };
    storesCopy = await copy('PRS-A1', world.branchAId, 'المخازن', 'Stores');
    accountsCopy = await copy('PRS-A2', world.branchAId, 'الحسابات', 'Accounts');
    elsewhereCopy = await copy('PRS-B', world.branchBId, 'الأمن', 'Security');
    copies = `departmentIds=${storesCopy},${accountsCopy},${elsewhereCopy}`;
    const focalOn = (who: string, branchId: string, departmentId: string) =>
      requester(who, 'department', { branchId, departmentId });
    storesFocal = await focalOn('summary-stores', world.branchAId, storesCopy);
    const accountsFocal = await focalOn('summary-accounts', world.branchAId, accountsCopy);
    const elsewhereFocal = await focalOn('summary-elsewhere', world.branchBId, elsewhereCopy);
    const planted = async (who: Requester, set: Record<string, unknown>) => {
      await plant((await draft(who)).id, set);
    };
    // Cairo is UTC+2 in winter: 21:30 UTC on 31 January is 23:30 that day in Cairo, and 22:30 UTC
    // is 00:30 on 1 February.
    await planted(storesFocal, { createdAt: new Date('2026-01-31T21:30:00.000Z') });
    await planted(storesFocal, {
      status: 'pendingApproval',
      number: 'PR-2025-000301',
      createdAt: new Date('2026-01-31T22:30:00.000Z'),
    });
    await planted(storesFocal, {
      status: 'approved',
      number: 'PR-2025-000302',
      createdAt: new Date('2026-02-15T08:00:00.000Z'),
    });
    await planted(accountsFocal, {
      status: 'rejected',
      number: 'PR-2025-000303',
      createdAt: new Date('2026-02-20T08:00:00.000Z'),
    });
    await planted(accountsFocal, { createdAt: new Date('2026-03-02T08:00:00.000Z') });
    await planted(elsewhereFocal, { createdAt: new Date('2026-02-10T08:00:00.000Z') });
  });

  it('counts the filtered set by status, by copy and by Cairo month — the register’s total under the same filters', async () => {
    const reader = (
      await world.person('pr-summary-branch', [VIEW], 'branch', { branchId: world.branchAId })
    ).token;
    // A copy is named as the organization names it now, not as its requests' snapshots did.
    await DepartmentModel.updateOne(
      { _id: new Types.ObjectId(storesCopy) },
      { $set: { name: { ar: 'المخازن الرئيسية', en: 'Main stores' } } },
    ).exec();
    // Branch B's copy is asked for and adds nothing: it is outside the reader's reach.
    expect(await summary(reader, copies)).toEqual({
      total: 5,
      byStatus: [
        { status: 'draft', count: 2 },
        { status: 'pendingApproval', count: 1 },
        { status: 'approved', count: 1 },
        { status: 'rejected', count: 1 },
      ],
      byDepartment: [
        {
          departmentId: storesCopy,
          name: { ar: 'المخازن الرئيسية', en: 'Main stores' },
          count: 3,
        },
        { departmentId: accountsCopy, name: { ar: 'الحسابات', en: 'Accounts' }, count: 2 },
      ],
      // 23:30 on 31 January in Cairo is January's; 00:30 on 1 February is February's.
      byMonth: [
        { month: '2026-01', count: 1 },
        { month: '2026-02', count: 3 },
        { month: '2026-03', count: 1 },
      ],
    });
    expect(await registerTotal(reader, copies)).toBe(5);
    for (const query of [
      `${copies}&status=draft`,
      `${copies}&status=pendingApproval,approved`,
      `${copies}&from=2026-02-01&to=2026-02-28`,
      `${copies}&requesterUserId=${storesFocal.id}`,
      `${copies}&search=pr-2025-0003`,
    ]) {
      const counted = await summary(reader, query);
      expect(counted.total, query).toBe(await registerTotal(reader, query));
      expect(
        counted.byStatus.reduce((sum, row) => sum + row.count, 0),
        query,
      ).toBe(counted.total);
    }
    expect((await summary(reader, `${copies}&from=2026-02-01&to=2026-02-28`)).byMonth).toEqual([
      { month: '2026-02', count: 3 },
    ]);

    // P2.5's withdrawal leaves the request in the register's set: counted under `cancelled`, last
    // of the statuses it holds, and the total stays the register's.
    const january = await AdministrationPurchaseRequestModel.findOne({
      departmentId: new Types.ObjectId(storesCopy),
      status: 'draft',
    })
      .lean()
      .exec();
    const withdrawn = await as(storesFocal.token).post(
      `/purchase-requests/${String(january?._id)}/cancel`,
      { version: january?.__v },
    );
    expect(withdrawn.status, JSON.stringify(withdrawn.body)).toBe(200);
    const after = await summary(reader, copies);
    expect(after.total).toBe(5);
    expect(after.byStatus).toEqual([
      { status: 'draft', count: 1 },
      { status: 'pendingApproval', count: 1 },
      { status: 'approved', count: 1 },
      { status: 'rejected', count: 1 },
      { status: 'cancelled', count: 1 },
    ]);
    expect(after.total).toBe(await registerTotal(reader, copies));
    const cancelledOnly = await summary(reader, `${copies}&status=cancelled`);
    expect(cancelledOnly.total).toBe(1);
    expect(cancelledOnly.total).toBe(await registerTotal(reader, `${copies}&status=cancelled`));
  });

  it('is scoped as the register is: a department reader counts its copy, the top bar narrows an organization reader, and `.approve` alone is refused', async () => {
    const stores = await summary(storesFocal.token, copies);
    expect(stores.total).toBe(3);
    expect(stores.byDepartment.map((row) => row.departmentId)).toEqual([storesCopy]);
    expect(stores.total).toBe(await registerTotal(storesFocal.token, copies));

    const company = (await world.person('pr-summary-org', [VIEW], 'organization')).token;
    expect((await summary(company, copies)).total).toBe(6);
    const narrowed = await summary(company, copies, world.branchBId);
    expect(narrowed.byDepartment.map((row) => row.departmentId)).toEqual([elsewhereCopy]);
    expect(narrowed.total).toBe(await registerTotal(company, copies, world.branchBId));

    const approver = await world.person('pr-summary-approver', [APPROVE], 'branch', {
      branchId: world.branchAId,
    });
    refused(await as(approver.token).get('/purchase-requests/summary'), 403, 'FORBIDDEN');
    refused(await as(world.outsiderToken).get('/purchase-requests/summary'), 403, 'FORBIDDEN');
  });

  it('takes the register’s filters and nothing that pages or orders it: 400', async () => {
    for (const query of ['page=2', 'sortBy=number', 'status=shipped']) {
      expect((await as(storesFocal.token).get(`/purchase-requests/summary?${query}`)).status).toBe(
        400,
      );
    }
  });

  // Last, as it raises a request on the stores copy. An aggregate is where a scope could widen
  // unseen: over this collection, which has no section field, a `section` selector spelled as the
  // base repository's aggregations spell it would count the whole organization (RK-15).
  it('is scoped as the register is for a `section` grant, read as `own`; an `own` grant; and a delegated `.view` over one copy', async () => {
    const section = await world.person('pr-summary-section', [VIEW], 'section', {
      branchId: world.branchAId,
      departmentId: storesCopy,
    });
    expect(await summary(section.token, copies)).toEqual({
      total: 0,
      byStatus: [],
      byDepartment: [],
      byMonth: [],
    });
    expect(await registerTotal(section.token, copies)).toBe(0);
    expect(
      (await summary(storesFocal.token, `${copies}&requesterUserId=${storesFocal.id}`)).total,
    ).toBe(3);

    // A delegated `.view` over the stores copy (ADR-032) counts that copy, and no other.
    const deputy = await world.person('pr-summary-deputy', [], 'own', {
      branchId: world.branchAId,
    });
    const delegation = await request(world.app)
      .put(`/api/v1/platform/delegations/users/${deputy.id}/grants`)
      .set('Authorization', `Bearer ${world.adminToken}`)
      .send({ branchId: world.branchAId, departmentId: storesCopy, permissionKeys: [VIEW] });
    expect(delegation.status, JSON.stringify(delegation.body)).toBe(200);
    const delegated = await world.login(deputy.email);
    const byDeputy = await summary(delegated, copies);
    expect(byDeputy.total).toBe(3);
    expect(byDeputy.byDepartment.map((row) => row.departmentId)).toEqual([storesCopy]);
    expect(byDeputy.total).toBe(await registerTotal(delegated, copies));

    // `own`: the requests its holder raised — one draft here, on the stores copy.
    const own = await requester(
      'summary-own',
      'own',
      { branchId: world.branchAId, departmentId: storesCopy },
      undefined,
      [VIEW],
    );
    const role = await rbacService.createRole(
      {
        name: { en: 'PR summary own creator', ar: 'منشئ طلبات الشراء لملخص السجل' },
        permissionKeys: [CREATE],
      },
      world.adminId,
    );
    await rbacService.ensureAssignment(own.id, String(role._id), 'department');
    const token = await world.login(own.email);
    await draft({ ...own, token });
    const mine = await summary(token, copies);
    expect(mine).toMatchObject({ total: 1, byStatus: [{ status: 'draft', count: 1 }] });
    expect(mine.byDepartment.map((row) => row.departmentId)).toEqual([storesCopy]);
    expect(mine.total).toBe(await registerTotal(token, copies));
  });
});

describe('the item picker and the unit lock (P2 plan §4.1, §6.2)', () => {
  it('a requester with no item key reads the items — the picker — and writes none', async () => {
    const list = await as(focal.token).get('/items?isActive=true&search=ورق');
    expect(list.status, JSON.stringify(list.body)).toBe(200);
    expect(data<AdministrationItemDto[]>(list).map((row) => row.id)).toContain(paper.id);
    const one = await as(focal.token).get(`/items/${retired.id}`);
    expect(one.status, 'a retired item still resolves by id').toBe(200);
    refused(
      await as(focal.token).post('/items', {
        name: { ar: 'صنف', en: 'Item' },
        categoryId: category.id,
        unitId: unitA.id,
      }),
      403,
      'FORBIDDEN',
    );
  });

  it('once a request’s line names an item, its unit change is refused — and only that', async () => {
    const res = await as(world.adminToken).post('/items', {
      name: { ar: 'دبابيس', en: 'Staples' },
      categoryId: category.id,
      unitId: unitA.id,
    });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    const staples = data<AdministrationItemDto>(res);
    // Unnamed, the unit changes freely, and back.
    const changed = await as(world.adminToken).patch(`/items/${staples.id}`, {
      unitId: unitB.id,
      version: staples.version,
    });
    expect(changed.status, JSON.stringify(changed.body)).toBe(200);
    const back = await as(world.adminToken).patch(`/items/${staples.id}`, {
      unitId: unitA.id,
      version: staples.version + 1,
    });
    expect(back.status, JSON.stringify(back.body)).toBe(200);

    await draft(focal, { lines: [line(data<AdministrationItemDto>(back))] });
    const version = staples.version + 2;
    refused(
      await as(world.adminToken).patch(`/items/${staples.id}`, { unitId: unitB.id, version }),
      422,
      'ADMINISTRATION_ITEM_UNIT_LOCKED',
      ['unitId:purchaseRequestLine'],
    );
    const other = await as(world.adminToken).patch(`/items/${staples.id}`, {
      notes: 'علب من ٥٠٠',
      version,
    });
    expect(other.status, JSON.stringify(other.body)).toBe(200);
  });

  it('a cancelled draft that never took a number locks nothing; a numbered cancelled one does', async () => {
    const abandoned = await freshItem('مشابك ورق', 'Paper clips');
    await plant((await draft(focal, { lines: [line(abandoned)] })).id, { status: 'cancelled' });
    const free = await as(world.adminToken).patch(`/items/${abandoned.id}`, {
      unitId: unitB.id,
      version: abandoned.version,
    });
    expect(free.status, JSON.stringify(free.body)).toBe(200);

    const decided = await freshItem('أظرف', 'Envelopes');
    await plant((await draft(focal, { lines: [line(decided)] })).id, {
      status: 'cancelled',
      number: 'PR-2025-009777',
    });
    refused(
      await as(world.adminToken).patch(`/items/${decided.id}`, {
        unitId: unitB.id,
        version: decided.version,
      }),
      422,
      'ADMINISTRATION_ITEM_UNIT_LOCKED',
      ['unitId:purchaseRequestLine'],
    );
  });
});

// ── P2.3: the submission (P2 plan §8.2; design §5.4 row 2) ──────────────────

describe('the submission to the approval chain (P2 plan §8.2)', () => {
  const TYPE = 'administration.purchaseRequest';
  const AWAITING = AdministrationTemplates.PurchaseRequestAwaitingDecision;
  const unitRung = { permissionKey: APPROVE, level: 'unit', label: null };
  const companyRung = { permissionKey: APPROVE, level: 'organization', label: null };

  /** The approver of B's copy, on its `unit` rung through the company department (ADR-041). */
  let approverB: Requester;
  /** A1's focal point, who also holds `.approve` on A1's `unit` rung, and alone at first. */
  let sole: Requester;
  /** A focal point whose request keys reach the whole organization, placed in A1. */
  let orgFocal: Requester;
  /** Every submission's event, as an automation would hear it. */
  const heard: EventEnvelope[] = [];

  /** Someone on a copy's `unit` rung: `.approve` over the company department in their branch. */
  const unitApprover = (who: string, branchId: string, departmentId: string) =>
    world.person(
      who,
      [APPROVE],
      'department',
      { branchId, departmentId },
      { departmentCatalogId: catalog, branchIds: [] },
    );

  const submit = (who: Requester, id: string, version: number) =>
    as(who.token).post(`/purchase-requests/${id}/submit`, { version });

  const submitted = async (
    who: Requester,
    pr: { id: string; version: number },
  ): Promise<AdministrationPurchaseRequestDetailDto> => {
    const res = await submit(who, pr.id, pr.version);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    return data<AdministrationPurchaseRequestDetailDto>(res);
  };

  /** This Cairo year's series: its key, and the number it hands out as `seq`. */
  const series = () => documentNumberAt('purchaseRequest', new Date()).series;
  const numbered = (seq: number) =>
    formatAdministrationNumber('purchaseRequest', series().year, seq);
  const counter = async (): Promise<number> =>
    (await AdministrationCounterModel.findOne({ key: series().key }).lean().exec())?.seq ?? -1;

  /** The awaiting-decision notices about one request, to one person or, with null, to anybody. */
  const told = (userId: string | null, requestId: string): Promise<number> =>
    NotificationModel.countDocuments({
      ...(userId === null ? {} : { recipientUserId: new Types.ObjectId(userId) }),
      templateKey: AWAITING,
      'entityRef.entityId': requestId,
    }).exec();

  beforeAll(async () => {
    subscribe(AdministrationEvents.PurchaseRequestSubmitted, 'p2.3-integration', (envelope) => {
      heard.push(envelope);
    });
    approverB = {
      ...(await unitApprover('pr-approver-b', world.branchBId, deptB)),
      employeeId: '',
    };

    // The focal point who holds A1's rung too: the draft keys at home, the approve key through the
    // company department — two grants, and a session opened once both are written.
    const signed = await unitApprover('pr-sole', world.branchAId, deptA1);
    const draftKeys = await rbacService.createRole(
      {
        name: { en: 'PR sole focal', ar: 'منسق طلبات الإدارة الوحيد' },
        permissionKeys: REQUESTER_KEYS,
      },
      world.adminId,
    );
    await rbacService.ensureAssignment(signed.id, String(draftKeys._id), 'department');
    serial += 1;
    sole = {
      ...signed,
      token: await world.login(signed.email),
      employeeId: await plantEmployee(
        `PRQ-${String(serial).padStart(3, '0')}`,
        'موظف sole',
        world.branchAId,
        deptA1,
        'active',
        signed.id,
      ),
    };
    orgFocal = await requester('org-focal', 'organization', {
      branchId: world.branchAId,
      departmentId: deptA1,
    });

    // B's copy and A1's copy each have a chain of the company department in their branch: one
    // `unit` rung. B's is staffed by its approver; A1's, so far, by `sole` alone.
    await writeChain(catalog, world.branchBId, [unitRung]);
    await writeChain(catalog, world.branchAId, [unitRung]);
  });

  describe('its number (OD-57 A, OD-58 A; P2 plan §6.3)', () => {
    let first: AdministrationPurchaseRequestDetailDto;

    it('the first takes PR-<year>-000001 and this Cairo date, pins the chain and stamps its submitter', async () => {
      const created = await draft(focalB);
      first = await submitted(focalB, created);
      const { businessDate } = documentNumberAt('purchaseRequest', new Date());
      expect(first).toMatchObject({
        status: 'pendingApproval',
        number: numbered(1),
        businessDate: businessDate.toISOString().slice(0, 10),
        submittedBy: focalB.id,
        version: 1,
      });
      expect(first.submittedAt).not.toBeNull();
      expect(await counter()).toBe(1);

      // The pin, whole: the chain row's id and its rungs, both from the one chain read (ADR-041
      // decision 4), and a new round.
      const row = await AdministrationPurchaseRequestModel.findById(created.id).lean().exec();
      expect(row).toMatchObject({
        approvalRequestType: TYPE,
        approvalSteps: [],
        approvalChainShape: [{ permissionKey: APPROVE, level: 'unit', label: null }],
      });
      expect(String(row?.approvalWorkflowId)).toBe((await basisAt(catalog, world.branchBId))?.id);

      // After the commit: one `statusChange` row with the number, then the approvers' notice.
      const rows = await trail(created.id);
      expect(rows.map((r) => r.action)).toEqual(['create', 'statusChange']);
      expect(rows[1]?.changes).toEqual([
        { field: 'status', old: 'draft', new: 'pendingApproval' },
        { field: 'number', old: null, new: numbered(1) },
      ]);
    });

    it('tells the live rung’s approvers, once each, of the request — and not the requester', async () => {
      expect(await told(approverB.id, first.id)).toBe(1);
      expect(await told(focalB.id, first.id)).toBe(0);
      expect(await told(null, first.id)).toBe(1);
      const notice = await NotificationModel.findOne({
        templateKey: AWAITING,
        'entityRef.entityId': first.id,
      })
        .lean()
        .exec();
      expect(notice?.entityRef).toMatchObject({
        moduleId: 'administration',
        entityType: 'purchaseRequest',
        entityId: first.id,
      });
      // Its one variable is the number, in both languages (P2 plan §11.1).
      expect(notice?.title).toEqual({
        ar: 'طلب شراء بانتظار قرارك',
        en: 'Purchase request awaiting your decision',
      });
      expect(notice?.body).toEqual({
        ar: `طلب الشراء ${numbered(1)} بانتظار قرارك.`,
        en: `Purchase request ${numbered(1)} is awaiting your decision.`,
      });
    });

    it('announces the submission with the request’s ids, number and count — nothing else', () => {
      const event = heard.find(
        (e) => (e.payload as { purchaseRequestId?: string }).purchaseRequestId === first.id,
      );
      expect(event?.name).toBe('administration.purchaseRequest.submitted');
      expect(event?.payload).toEqual({
        purchaseRequestId: first.id,
        number: numbered(1),
        branchId: world.branchBId,
        lineCount: 1,
        departmentId: deptB,
        requesterUserId: focalB.id,
        requesterEmployeeId: focalB.employeeId,
      });
    });

    it('ten drafts submitted at once take ten consecutive numbers; the refused among them take none', async () => {
      const drafts = await Promise.all(Array.from({ length: 10 }, () => draft(focalB)));
      const empty = await draft(focalB, { lines: [] });
      const before = await counter();
      const answers = await Promise.all([
        ...drafts.map((d) => submit(focalB, d.id, d.version)),
        // The same draft a second time: one of the two loses its race and gives its number back.
        submit(focalB, drafts[0]?.id ?? '', 0),
        // A draft its rules refuse, before any number is taken.
        submit(focalB, empty.id, empty.version),
      ]);
      const won = answers.filter((res) => res.status === 200);
      expect(won).toHaveLength(10);
      const lost = answers.filter((res) => res.status !== 200);
      expect(lost.map((res) => `${String(res.status)} ${refusal(res).code}`).sort()).toEqual([
        '422 ADMINISTRATION_INVALID_TRANSITION',
        '422 ADMINISTRATION_TRANSITION_BLOCKED',
      ]);
      const numbers = won.map((res) => data<AdministrationPurchaseRequestDetailDto>(res).number);
      expect(numbers.sort()).toEqual(
        Array.from({ length: 10 }, (_, i) => numbered(before + i + 1)),
      );
      expect(await counter()).toBe(before + 10);
    });

    it('a returned request keeps its number and date, and its next submission takes none', async () => {
      // Where a return (P2.4) leaves a request: back in draft, its number kept, its pin cleared.
      // Its date and its last stamp are planted where no fresh stamp could put them, and one entry
      // is left in its round, so each part of the write that a resubmission keeps, restamps or
      // empties shows (P2 plan §8.2 step 7).
      const kept = new Date(Date.UTC(series().year - 1, 11, 31));
      const stamped = new Date('2000-01-01T00:00:00.000Z');
      await plant(first.id, {
        status: 'draft',
        approvalWorkflowId: null,
        approvalChainShape: [],
        businessDate: kept,
        submittedAt: stamped,
        submittedBy: new Types.ObjectId(approverB.id),
        approvalSteps: [
          {
            stepIndex: 0,
            outcome: 'approved',
            deciderUserId: new Types.ObjectId(approverB.id),
            decidedAt: stamped,
            comment: null,
            overriddenWith: null,
            stepLabel: null,
            deciderName: null,
          },
        ],
        __v: 2,
      });
      const before = await counter();
      const sentFrom = Date.now();
      const again = await submitted(focalB, { id: first.id, version: 2 });
      expect(again).toMatchObject({
        status: 'pendingApproval',
        number: first.number,
        businessDate: kept.toISOString().slice(0, 10),
        submittedBy: focalB.id,
        version: 3,
      });
      expect(Date.parse(again.submittedAt ?? '')).toBeGreaterThanOrEqual(sentFrom);
      expect(await counter()).toBe(before);
      const rows = await trail(first.id);
      expect(rows.at(-1)?.changes).toEqual([
        { field: 'status', old: 'draft', new: 'pendingApproval' },
      ]);
      // Pinned again, on the chain that applies now, and a new round.
      const row = await AdministrationPurchaseRequestModel.findById(first.id).lean().exec();
      expect(row?.approvalChainShape).toHaveLength(1);
      expect(row?.approvalSteps).toEqual([]);
    });

    it('rewrites the snapshots once more as it leaves draft (design §2.1, Snapshots)', async () => {
      const renamed = await freshItem('شريط لاصق', 'Adhesive tape');
      const created = await draft(focalB, { lines: [line(renamed)] });
      const rename = await as(world.adminToken).patch(`/items/${renamed.id}`, {
        name: { ar: 'شريط لاصق عريض', en: 'Wide adhesive tape' },
        version: renamed.version,
      });
      expect(rename.status, JSON.stringify(rename.body)).toBe(200);
      const sent = await submitted(focalB, created);
      expect(sent.lines[0]?.itemName).toEqual({ ar: 'شريط لاصق عريض', en: 'Wide adhesive tape' });
    });

    it('a first submission floors its own series: a lost counter comes back above the numbers taken', async () => {
      // A counter row dropped or left out of a restore (P2 plan §6.3), while a number above its last
      // one is taken: the first submission raises the series to that number before its
      // transaction, so it neither waits for the next boot nor meets `ux_number`.
      const top = await counter();
      const taken = await draft(focalB);
      await plant(taken.id, { status: 'cancelled', number: numbered(top + 40) });
      await AdministrationCounterModel.deleteOne({ key: series().key }).exec();
      const sent = await submitted(focalB, await draft(focalB));
      expect(sent.number).toBe(numbered(top + 41));
      expect(await counter()).toBe(top + 41);
    });
  });

  describe('OD-19 A: nobody to decide it, refused (P2 plan §8.2 steps 3–4)', () => {
    const stillDraft = async (id: string) => {
      const row = await AdministrationPurchaseRequestModel.findById(id).lean().exec();
      expect(row).toMatchObject({ status: 'draft', number: null, approvalWorkflowId: null });
    };

    it('no chain applies to its department: 422 CHAIN_MISSING · noChain — another department’s does not apply', async () => {
      // A2's copy is linked to no company department, so the company department's chains in A
      // and B — written above — are not its; and no chain is written for branch A alone yet.
      const created = await draft(focalA2);
      const before = await counter();
      refused(
        await submit(focalA2, created.id, created.version),
        422,
        'ADMINISTRATION_APPROVAL_CHAIN_MISSING',
        ['approval:noChain'],
      );
      await stillDraft(created.id);
      expect(await counter()).toBe(before);
    });

    it('a chain nobody holds a rung of: 422 · unstaffed', async () => {
      // Branch A's own chain, which A2 falls under: a `branch` rung nobody in A holds.
      await writeChain(null, world.branchAId, [
        { permissionKey: APPROVE, level: 'branch', label: null },
      ]);
      const created = await draft(focalA2);
      refused(
        await submit(focalA2, created.id, created.version),
        422,
        'ADMINISTRATION_APPROVAL_CHAIN_MISSING',
        ['approval:unstaffed'],
      );
      await stillDraft(created.id);
    });

    it('a live rung held only by the requester: 422 · noEligibleApprover', async () => {
      const created = await draft(sole);
      refused(
        await submit(sole, created.id, created.version),
        422,
        'ADMINISTRATION_APPROVAL_CHAIN_MISSING',
        ['approval:noEligibleApprover'],
      );
      await stillDraft(created.id);
    });

    it('still refused with a staffed rung above it; once a second person holds that rung, it passes, and only they are told', async () => {
      // The company's rung above is staffed (an organization-wide holder), and could decide early:
      // the live rung is what is checked (P2 plan §8.2 step 4).
      await writeChain(catalog, world.branchAId, [unitRung, companyRung]);
      const created = await draft(sole);
      refused(
        await submit(sole, created.id, created.version),
        422,
        'ADMINISTRATION_APPROVAL_CHAIN_MISSING',
        ['approval:noEligibleApprover'],
      );

      const second = await unitApprover('pr-approver-a1', world.branchAId, deptA1);
      const sent = await submitted(sole, created);
      expect(sent).toMatchObject({ status: 'pendingApproval', number: expect.any(String) });
      const row = await AdministrationPurchaseRequestModel.findById(created.id).lean().exec();
      expect(row?.approvalChainShape.map((rung) => rung.level)).toEqual(['unit', 'organization']);
      // The live rung's holders less pair A1: the second person alone — never the requester, who
      // holds it too, nor the company rung's holder, who is not on the live rung.
      expect(await told(second.id, created.id)).toBe(1);
      expect(await told(sole.id, created.id)).toBe(0);
      expect(await told(world.adminId, created.id)).toBe(0);
      expect(await told(null, created.id)).toBe(1);
    });
  });

  describe('the order of its checks (P2 plan §4.2)', () => {
    it('a colleague’s submission of another’s draft is 403, though their key covers the copy', async () => {
      const created = await draft(focal);
      refused(await submit(colleague, created.id, created.version), 403, 'FORBIDDEN');
      const row = await AdministrationPurchaseRequestModel.findById(created.id).lean().exec();
      expect(row?.status).toBe('draft');
    });

    it('another copy’s request is a 404 to the submission, before anything else is said of it', async () => {
      const created = await draft(focalB);
      refused(await submit(focal, created.id, created.version), 404, 'NOT_FOUND');
    });

    it('a stale submission is 409; a submitted request’s is 422 INVALID_TRANSITION, also when stale', async () => {
      const created = await draft(focal);
      refused(await submit(focal, created.id, 5), 409, 'STALE_DOCUMENT');
      await plant(created.id, { status: 'pendingApproval', number: 'PR-2025-009002', __v: 1 });
      for (const version of [1, 0]) {
        refused(
          await submit(focal, created.id, version),
          422,
          'ADMINISTRATION_INVALID_TRANSITION',
          ['status:pendingApproval'],
        );
      }
    });

    it('its lines: none, or an item retired since the draft: 422 TRANSITION_BLOCKED, a detail per rule', async () => {
      const empty = await draft(focal, { lines: [] });
      refused(
        await submit(focal, empty.id, empty.version),
        422,
        'ADMINISTRATION_TRANSITION_BLOCKED',
        ['lines:noLines'],
      );
      const retiring = await freshItem('أحبار', 'Inks');
      const created = await draft(focal, { lines: [line(paper), line(retiring)] });
      const retire = await as(world.adminToken).patch(`/items/${retiring.id}`, {
        isActive: false,
        version: retiring.version,
      });
      expect(retire.status, JSON.stringify(retire.body)).toBe(200);
      refused(
        await submit(focal, created.id, created.version),
        422,
        'ADMINISTRATION_TRANSITION_BLOCKED',
        ['lines.1.itemId:itemInactive'],
      );
    });

    it('a copy that no longer lies in the request’s branch: 422 · copyMoved, and no chain is asked', async () => {
      const created = await draft(orgFocal);
      // Only an operator's fix or the org-catalog merge rewrites a request's copy (design §7.7).
      await plant(created.id, { departmentId: new Types.ObjectId(deptB) });
      refused(
        await submit(orgFocal, created.id, created.version),
        422,
        'ADMINISTRATION_TRANSITION_BLOCKED',
        ['departmentId:copyMoved'],
      );
    });
  });
});

// P2.6 — a request's files (P2 plan §4.3, §12.2). A status only P2.3's submission reaches is
// planted, with a past year's number, so this year's series the submission takes stays untouched.
describe('a request’s files (P2.6; P2 plan §4.3)', () => {
  const CATEGORY = 'administration-request-attachments';
  let submitted = 0;

  const pdf = (label = 'x') => ({
    buffer: Buffer.from(`%PDF-1.4 request file ${label}`),
    filename: `${label}.pdf`,
    contentType: 'application/pdf',
  });

  /** Link one file as `token`, against the version they hold. */
  const attach = (
    token: string,
    doc: { id: string; version: number },
    label = 'مواصفات الطابعة',
    file = pdf(),
  ) =>
    as(token).upload(
      `/purchase-requests/${doc.id}/attachments`,
      { label, version: String(doc.version) },
      file,
    );

  const linked = async (
    token: string,
    doc: { id: string; version: number },
    label?: string,
  ): Promise<AdministrationPurchaseRequestDetailDto> => {
    const res = await attach(token, doc, label, pdf(label));
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    return data<AdministrationPurchaseRequestDetailDto>(res);
  };

  /** A file's bytes, read whole: superagent keeps no body of its own for a PDF. */
  const readBytes = (token: string, path: string) =>
    as(token)
      .get(path)
      .buffer(true)
      .parse((res, done) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => {
          done(null, Buffer.concat(chunks));
        });
      });

  /** The files Files holds under one request: the live ones, or every one ever stored. */
  const filesUnder = (requestId: string, which: 'live' | 'stored' = 'live') =>
    FileModel.countDocuments({
      'entityRef.moduleId': 'administration',
      'entityRef.entityType': 'purchaseRequest',
      'entityRef.entityId': requestId,
      ...(which === 'live' ? { isDeleted: false } : {}),
    }).exec();

  /** The file a request's entry links, from the stored row: the DTO keeps it on the server. */
  const fileIdOf = async (requestId: string, attachmentId: string): Promise<string> => {
    const row = await AdministrationPurchaseRequestModel.findById(requestId).lean().exec();
    const entry = row?.attachments.find((file) => String(file.attachmentId) === attachmentId);
    expect(entry, 'the file is linked').toBeDefined();
    return String(entry?.fileId);
  };

  /** Where P2.3's submission would leave the request: out of draft, numbered, a version on. */
  const submit = async (doc: { id: string; version: number }): Promise<number> => {
    submitted += 1;
    await plant(doc.id, {
      status: 'pendingApproval',
      number: `PR-2024-${String(600 + submitted).padStart(6, '0')}`,
      __v: doc.version + 1,
    });
    return doc.version + 1;
  };

  /** Out of draft at the version the requester holds, so a write's draft set alone refuses it. */
  const outOfDraft = async (doc: { id: string }): Promise<void> => {
    submitted += 1;
    await plant(doc.id, {
      status: 'pendingApproval',
      number: `PR-2024-${String(600 + submitted).padStart(6, '0')}`,
    });
  };

  /** The request's links as stored, by attachment id. */
  const linksOf = async (requestId: string): Promise<string[]> => {
    const row = await AdministrationPurchaseRequestModel.findById(requestId).lean().exec();
    return (row?.attachments ?? []).map((file) => String(file.attachmentId));
  };

  const path = (doc: { id: string }, attachmentId: string) =>
    `/purchase-requests/${doc.id}/attachments/${attachmentId}`;

  it('the seed ensures the category — PDF and images, 10 MB, kept for ever — and the authorizer is registered', async () => {
    const row = await FileCategoryModel.findOne({ key: CATEGORY }).lean().exec();
    expect(row).toMatchObject({
      name: { ar: 'مرفقات الطلبات', en: 'Request attachments' },
      allowedMimeTypes: ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'],
      maxSizeMb: 10,
      retentionDays: null,
      status: 'active',
    });
    expect(hasFileEntityAuthorizer('administration', 'purchaseRequest')).toBe(true);
  });

  it('the requester links a file to the draft, filed under it, read back inline, private, no-store', async () => {
    const created = await draft(focal);
    const res = await attach(focal.token, created, 'مواصفات الطابعة', pdf('spec'));
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    const after = data<AdministrationPurchaseRequestDetailDto>(res);
    expect(after.version, 'a file’s link is an edit of the draft').toBe(created.version + 1);
    expect(after.attachments).toEqual([
      expect.objectContaining({
        categoryKey: CATEGORY,
        label: 'مواصفات الطابعة',
        fileName: 'spec.pdf',
        mime: 'application/pdf',
        addedByUserId: focal.id,
        scanStatus: 'unscanned',
      }),
    ]);
    expect(after.attachments[0]).not.toHaveProperty('fileId');

    const attachmentId = after.attachments[0]?.attachmentId ?? '';
    const file = await FileModel.findById(await fileIdOf(created.id, attachmentId))
      .lean()
      .exec();
    expect(file?.entityRef).toEqual({
      moduleId: 'administration',
      entityType: 'purchaseRequest',
      entityId: created.id,
    });
    const category = await FileCategoryModel.findOne({ key: CATEGORY }).lean().exec();
    expect(String(file?.categoryId)).toBe(String(category?._id));

    const bytes = await readBytes(focal.token, path(created, attachmentId));
    expect(bytes.status).toBe(200);
    expect(bytes.headers['cache-control']).toBe('private, no-store');
    expect(bytes.headers['content-type']).toContain('application/pdf');
    expect(bytes.headers['content-disposition']).toMatch(/^inline; filename\*=UTF-8''spec\.pdf$/);
    // The parser above hands the body over as the Buffer it gathered.
    expect((bytes.body as Buffer).toString()).toBe('%PDF-1.4 request file spec');

    expect((await trail(created.id)).at(-1)).toMatchObject({
      action: 'update',
      changes: [{ field: 'attachment', old: null, new: `${CATEGORY}:مواصفات الطابعة` }],
    });
    // The record read again names it, and an edit decided before the link is stale.
    const read = data<AdministrationPurchaseRequestDetailDto>(
      await as(focal.token).get(`/purchase-requests/${created.id}`),
    );
    expect(read.attachments.map((entry) => entry.attachmentId)).toEqual([attachmentId]);
    refused(
      await as(focal.token).patch(`/purchase-requests/${created.id}`, {
        notes: 'x',
        version: created.version,
      }),
      409,
      'STALE_DOCUMENT',
    );
  });

  it('a file links in draft and is refused once submitted — 422, also when stale — and nothing more is stored', async () => {
    const created = await draft(focal);
    const first = await linked(focal.token, created, 'قبل الإرسال');
    const attachmentId = first.attachments[0]?.attachmentId ?? '';
    const version = await submit(first);
    for (const held of [version, first.version]) {
      refused(
        await attach(focal.token, { id: created.id, version: held }, 'بعد الإرسال'),
        422,
        'ADMINISTRATION_INVALID_TRANSITION',
        ['status:pendingApproval'],
      );
      refused(
        await as(focal.token).delete(`${path(created, attachmentId)}?version=${String(held)}`),
        422,
        'ADMINISTRATION_INVALID_TRANSITION',
        ['status:pendingApproval'],
      );
    }
    expect(await filesUnder(created.id, 'stored'), 'no file was stored after submission').toBe(1);
    // What the approvers read stays readable.
    expect((await readBytes(focal.token, path(created, attachmentId))).status).toBe(200);
  });

  it('a link’s DELETE unlinks it under its version — 409 when stale — and the file stays in Files', async () => {
    const created = await draft(focal);
    const after = await linked(focal.token, created, 'قديمة');
    const attachmentId = after.attachments[0]?.attachmentId ?? '';
    const fileId = await fileIdOf(created.id, attachmentId);

    refused(
      await as(focal.token).delete(
        `${path(created, attachmentId)}?version=${String(created.version)}`,
      ),
      409,
      'STALE_DOCUMENT',
    );
    refused(await as(focal.token).delete(path(created, attachmentId)), 400, 'VALIDATION_FAILED');
    const removed = await as(focal.token).delete(
      `${path(created, attachmentId)}?version=${String(after.version)}`,
    );
    expect(removed.status, JSON.stringify(removed.body)).toBe(200);
    expect(data<AdministrationPurchaseRequestDetailDto>(removed)).toMatchObject({
      attachments: [],
      version: after.version + 1,
    });
    const file = await FileModel.findById(fileId).lean().exec();
    expect(file?.isDeleted, 'the link went, the file stayed').toBe(false);
    refused(await as(focal.token).get(path(created, attachmentId)), 404, 'NOT_FOUND');
    expect((await trail(created.id)).at(-1)).toMatchObject({
      action: 'update',
      changes: [{ field: 'attachment', old: `${CATEGORY}:قديمة`, new: null }],
    });
  });

  it('a colleague’s write on another’s draft is 403 and stores nothing; the colleague still reads it', async () => {
    const created = await draft(focal);
    refused(await attach(colleague.token, created), 403, 'FORBIDDEN');
    expect(await filesUnder(created.id, 'stored'), 'the refused upload stored nothing').toBe(0);
    const after = await linked(focal.token, created, 'للطالب');
    const attachmentId = after.attachments[0]?.attachmentId ?? '';
    refused(
      await as(colleague.token).delete(
        `${path(created, attachmentId)}?version=${String(after.version)}`,
      ),
      403,
      'FORBIDDEN',
    );
    expect((await readBytes(colleague.token, path(created, attachmentId))).status).toBe(200);
    // Another copy's focal point does not reach the request at all.
    refused(await attach(focalA2.token, after), 404, 'NOT_FOUND');
    refused(await as(focalA2.token).get(path(created, attachmentId)), 404, 'NOT_FOUND');
  });

  it('holds at most 20 files: the 21st is 422 before a byte is stored, and one past the read is refused by the write’s own bound', async () => {
    const created = await draft(focal);
    let doc: { id: string; version: number } = created;
    for (let i = 0; i < 20; i += 1) doc = await linked(focal.token, doc, `ملف ${String(i)}`);
    refused(await attach(focal.token, doc, 'زائد'), 422, 'ADMINISTRATION_ATTACHMENT_LIMIT', [
      'attachments:limit',
    ]);
    expect(await filesUnder(created.id, 'stored'), 'no 21st file was stored').toBe(20);

    // The bound rides in the link write's filter beside the version: a load made to miss one file
    // lets the request store its upload, and the write still refuses a 21st, withdrawing it.
    const row = await administrationPurchaseRequestRepository.getById(created.id);
    const spy = vi
      .spyOn(administrationPurchaseRequestRepository, 'findById')
      .mockResolvedValueOnce({ ...row, attachments: row.attachments.slice(0, 19) });
    const res = await attach(focal.token, doc, 'سابق');
    spy.mockRestore();
    refused(res, 422, 'ADMINISTRATION_ATTACHMENT_LIMIT', ['attachments:limit']);
    expect(await filesUnder(created.id, 'stored'), 'the 21st was stored').toBe(21);
    expect(await filesUnder(created.id), 'and withdrawn: no file is left unlinked').toBe(20);
  });

  it('the link write holds the draft set itself: a request out of draft since the load refuses the link, then its withdrawal, and the file stays unlinked', async () => {
    const created = await draft(focal);
    const row = await administrationPurchaseRequestRepository.getById(created.id);
    await outOfDraft(created);
    // The route's load and the upload's authorizer read the draft as it was; the write does not.
    const spy = vi
      .spyOn(administrationPurchaseRequestRepository, 'findById')
      .mockResolvedValueOnce(row)
      .mockResolvedValueOnce(row);
    const res = await attach(focal.token, created, 'بين التحميل والربط');
    spy.mockRestore();
    refused(res, 422, 'ADMINISTRATION_INVALID_TRANSITION', ['status:pendingApproval']);
    expect(await filesUnder(created.id, 'stored'), 'the upload was stored').toBe(1);
    // The withdrawal asks the write rule too, which the request out of draft refuses (P2 plan
    // §4.3): the file stays, and nothing lists it.
    expect(await filesUnder(created.id), 'the file stays, unlinked').toBe(1);
    expect(await linksOf(created.id)).toEqual([]);
  });

  it('the link write holds the version itself: a link landing after the load makes this one stale, and its upload is withdrawn', async () => {
    const created = await draft(focal);
    const row = await administrationPurchaseRequestRepository.getById(created.id);
    const first = await linked(focal.token, created, 'الأول');
    const spy = vi
      .spyOn(administrationPurchaseRequestRepository, 'findById')
      .mockResolvedValueOnce(row);
    const res = await attach(focal.token, created, 'الثاني');
    spy.mockRestore();
    refused(res, 409, 'STALE_DOCUMENT');
    expect(await filesUnder(created.id, 'stored'), 'the second upload was stored').toBe(2);
    expect(await filesUnder(created.id), 'and withdrawn').toBe(1);
    expect(await linksOf(created.id)).toEqual(first.attachments.map((file) => file.attachmentId));
  });

  it('the unlink write holds the version and the draft set itself: a removal decided on a load since overtaken is refused by the write', async () => {
    const created = await draft(focal);
    const first = await linked(focal.token, created, 'أ');
    const attachmentId = first.attachments[0]?.attachmentId ?? '';
    const before = await administrationPurchaseRequestRepository.getById(created.id);
    const second = await linked(focal.token, first, 'ب');
    const removal = (version: number) =>
      as(focal.token).delete(`${path(created, attachmentId)}?version=${String(version)}`);

    // A link landed after the load: the removal's version is stale at the write.
    let spy = vi
      .spyOn(administrationPurchaseRequestRepository, 'findById')
      .mockResolvedValueOnce(before);
    const stale = await removal(first.version);
    spy.mockRestore();
    refused(stale, 409, 'STALE_DOCUMENT');

    // The request left draft after the load, at the version held: the draft set refuses it.
    const held = await administrationPurchaseRequestRepository.getById(created.id);
    await outOfDraft(created);
    spy = vi.spyOn(administrationPurchaseRequestRepository, 'findById').mockResolvedValueOnce(held);
    const submittedNow = await removal(second.version);
    spy.mockRestore();
    refused(submittedNow, 422, 'ADMINISTRATION_INVALID_TRANSITION', ['status:pendingApproval']);
    expect(await linksOf(created.id), 'both links stand').toEqual(
      second.attachments.map((file) => file.attachmentId),
    );
  });

  it('takes PDF and images only (OD-76 formats (i)): an Office file is 422 FILE_TYPE_NOT_ALLOWED', async () => {
    const created = await draft(focal);
    refused(
      await attach(focal.token, created, 'عقد', {
        buffer: Buffer.from('docx-bytes'),
        filename: 'contract.docx',
        contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      }),
      422,
      'FILE_TYPE_NOT_ALLOWED',
    );
    const now = data<AdministrationPurchaseRequestDetailDto>(
      await as(focal.token).get(`/purchase-requests/${created.id}`),
    );
    expect(now).toMatchObject({ attachments: [], version: created.version });
  });

  it('a reader holding `.approve` alone reads the file and its scan state; nobody reads it through another request', async () => {
    const approver = await world.person('pr-files-approver', [APPROVE], 'department', {
      branchId: world.branchAId,
      departmentId: deptA1,
    });
    const created = await draft(focal);
    const after = await linked(focal.token, created, 'صورة العطل');
    const attachmentId = after.attachments[0]?.attachmentId ?? '';
    await submit(after);
    expect((await readBytes(approver.token, path(created, attachmentId))).status).toBe(200);
    const read = data<AdministrationPurchaseRequestDetailDto>(
      await as(approver.token).get(`/purchase-requests/${created.id}`),
    );
    expect(read.attachments.map((entry) => entry.scanStatus)).toEqual(['unscanned']);
    // An approver holds no write key: the route refuses before anything else is said.
    refused(await attach(approver.token, { id: created.id, version: 0 }), 403, 'FORBIDDEN');

    const other = await draft(focal);
    refused(await as(focal.token).get(path(other, attachmentId)), 404, 'NOT_FOUND');
    refused(
      await as(focal.token).delete(`${path(other, attachmentId)}?version=${String(other.version)}`),
      404,
      'NOT_FOUND',
    );
  });

  it('the platform’s scan gate: a file still scanned, or blocked, is refused; the record shows its state', async () => {
    const created = await draft(focal);
    const after = await linked(focal.token, created, 'مسح');
    const attachmentId = after.attachments[0]?.attachmentId ?? '';
    const fileId = await fileIdOf(created.id, attachmentId);
    const stateNow = async () =>
      data<AdministrationPurchaseRequestDetailDto>(
        await as(focal.token).get(`/purchase-requests/${created.id}`),
      ).attachments[0]?.scanStatus;
    const bytes = () => as(focal.token).get(path(created, attachmentId));

    await FileModel.updateOne({ _id: fileId }, { $set: { scanStatus: 'pending' } }).exec();
    expect(await stateNow()).toBe('pending');
    refused(await bytes(), 422, 'FILE_SCAN_PENDING');

    await FileModel.updateOne({ _id: fileId }, { $set: { scanStatus: 'blocked' } }).exec();
    expect(await stateNow()).toBe('blocked');
    refused(await bytes(), 422, 'FILE_BLOCKED');

    await FileModel.updateOne({ _id: fileId }, { $set: { scanStatus: 'clean' } }).exec();
    expect(await stateNow()).toBe('clean');
    expect((await bytes()).status).toBe(200);

    await FileModel.updateOne({ _id: fileId }, { $set: { status: 'archived' } }).exec();
    expect(await stateNow(), 'a file gone or archived reads unavailable').toBeNull();
    refused(await bytes(), 404, 'NOT_FOUND');
  });

  it('the platform’s own file paths ask the request’s rule: a draft’s file is replaced, a submitted request’s neither replaced nor deleted', async () => {
    const holder = await requester(
      'files-platform',
      'department',
      { branchId: world.branchAId, departmentId: deptA1 },
      undefined,
      [...REQUESTER_KEYS, 'file.view', 'file.edit', 'file.delete'],
    );
    const platform = (fileId: string) => ({
      replace: (label: string) =>
        request(world.app)
          .post(`/api/v1/platform/files/${fileId}/replace`)
          .set('Authorization', `Bearer ${holder.token}`)
          .attach('file', Buffer.from(`%PDF-1.4 ${label}`), {
            filename: `${label}.pdf`,
            contentType: 'application/pdf',
          }),
      delete: () =>
        request(world.app)
          .delete(`/api/v1/platform/files/${fileId}`)
          .set('Authorization', `Bearer ${holder.token}`),
    });
    const created = await draft(holder);
    const after = await linked(holder.token, created, 'نسخة');
    const fileId = await fileIdOf(created.id, after.attachments[0]?.attachmentId ?? '');

    // A draft's file: the requester's own, so the platform's write is theirs too.
    const replaced = await platform(fileId).replace('second');
    expect(replaced.status, JSON.stringify(replaced.body)).toBe(201);
    const latest = data<{ id: string }>(replaced).id;

    await submit(after);
    refused(await platform(latest).replace('third'), 403, 'FORBIDDEN');
    refused(await platform(latest).delete(), 403, 'FORBIDDEN');
    refused(await platform(fileId).delete(), 403, 'FORBIDDEN');
    const live = await FileModel.countDocuments({
      _id: { $in: [fileId, latest] },
      isDeleted: false,
    });
    expect(live, 'both versions still stand').toBe(2);
  });
});

// P2.4 — decisions and returns (P2 plan §8.3–§8.6, §12.2). Each case files its requests on a
// company department and copy of its own, with a chain of its own, so no case's rungs or grants
// staff another's. The super-admin holds every key at organization scope, so an `organization`
// rung is always staffed in this world: an empty rung is staged at `department` level, which
// nobody holds unless a case grants it, or at `branch` level in branch A, where no case does.
describe('decisions and returns (P2.4; P2 plan §8.3–§8.6)', () => {
  const OVERRIDE = 'approval.override';
  const unitRung = { permissionKey: APPROVE, level: 'unit', label: null };
  const departmentRung = { permissionKey: APPROVE, level: 'department', label: null };
  const branchRung = { permissionKey: APPROVE, level: 'branch', label: null };
  const companyRung = { permissionKey: APPROVE, level: 'organization', label: null };
  const heard: EventEnvelope[] = [];
  let made = 0;

  /** A company department of the case's own, and its copy in `branchId`, linked to it. */
  const place = async (branchId: string): Promise<{ catalogId: string; copyId: string }> => {
    made += 1;
    const code = `PRD-${String(made).padStart(2, '0')}`;
    const post = async (path: string, body: Record<string, unknown>): Promise<string> => {
      const res = await request(world.app)
        .post(`/api/v1/platform${path}`)
        .set('Authorization', `Bearer ${world.adminToken}`)
        .send(body);
      expect(res.status, `${path}: ${JSON.stringify(res.body)}`).toBe(201);
      return data<{ id: string }>(res).id;
    };
    const catalogId = await post('/department-catalog', {
      code,
      name: { ar: `إدارة ${code}`, en: `Department ${code}` },
    });
    return {
      catalogId,
      copyId: await post('/departments', { code: `${code}-C`, branchId, catalogId }),
    };
  };

  /** Someone on the copy's `unit` rung: `.approve` over its company department in its branch. */
  const onUnit = (who: string, branchId: string, at: { catalogId: string; copyId: string }) =>
    world.person(
      who,
      [APPROVE],
      'department',
      { branchId, departmentId: at.copyId },
      { departmentCatalogId: at.catalogId, branchIds: [] },
    );

  /** One more grant for someone signed in, and the fresh session that carries it. */
  const grant = async (
    who: { id: string; email: string },
    keys: string[],
    scope: DataScope,
    reach: Partial<CreateRoleAssignment> = {},
  ): Promise<string> => {
    made += 1;
    const role = await rbacService.createRole(
      {
        name: { en: `PR grant ${String(made)}`, ar: `صلاحية طلبات ${String(made)}` },
        permissionKeys: keys,
      },
      world.adminId,
    );
    await rbacService.assignRole(
      { userId: who.id, roleId: String(role._id), scope, ...reach },
      world.adminId,
    );
    return world.login(who.email);
  };

  /** A delegated grant over one copy (ADR-032), the unit shape, and the session that carries it. */
  const delegate = async (
    who: { id: string; email: string },
    branchId: string,
    copyId: string,
    permissionKeys = [APPROVE],
  ): Promise<string> => {
    const res = await request(world.app)
      .put(`/api/v1/platform/delegations/users/${who.id}/grants`)
      .set('Authorization', `Bearer ${world.adminToken}`)
      .send({ branchId, departmentId: copyId, permissionKeys });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    return world.login(who.email);
  };

  /** A draft of `who`'s, sent to its chain: two lines unless the case names others. */
  const pending = async (
    who: Requester,
    lines: Record<string, unknown>[] = [line(paper, 5), line(pens, 3)],
  ): Promise<AdministrationPurchaseRequestDetailDto> => {
    const created = await draft(who, { lines });
    const res = await as(who.token).post(`/purchase-requests/${created.id}/submit`, {
      version: created.version,
    });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    return data<AdministrationPurchaseRequestDetailDto>(res);
  };

  const decide = (
    token: string,
    pr: { id: string; version: number },
    body: Record<string, unknown> = { decision: 'approved' },
  ) => as(token).post(`/purchase-requests/${pr.id}/decide`, { version: pr.version, ...body });

  const decided = async (
    token: string,
    pr: { id: string; version: number },
    body?: Record<string, unknown>,
  ): Promise<AdministrationPurchaseRequestDetailDto> => {
    const res = await decide(token, pr, body);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    return data<AdministrationPurchaseRequestDetailDto>(res);
  };

  const returnOf = (token: string, pr: { id: string; version: number }, reason = 'أضف المواصفات') =>
    as(token).post(`/purchase-requests/${pr.id}/return`, { version: pr.version, reason });

  const detailOf = async (
    token: string,
    id: string,
  ): Promise<AdministrationPurchaseRequestDetailDto> => {
    const res = await as(token).get(`/purchase-requests/${id}`);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    return data<AdministrationPurchaseRequestDetailDto>(res);
  };

  const stored = (id: string) => AdministrationPurchaseRequestModel.findById(id).lean().exec();

  /** Who one template told about one request, each recipient once per notice. */
  const told = async (template: string, requestId: string): Promise<string[]> =>
    (
      await NotificationModel.find({ templateKey: template, 'entityRef.entityId': requestId })
        .lean()
        .exec()
    )
      .map((notice) => String(notice.recipientUserId))
      .sort();

  const decisionRows = async (id: string) =>
    (await trail(id)).filter((row) => row.action === 'approvalDecision');

  /** The engine's own rows for this type: none, ever, under `{ audit: 'host' }` (ADR-041 decision 7). */
  const engineRows = () =>
    AuditLogModel.countDocuments({
      'entityRef.moduleId': 'platform',
      'entityRef.entityType': 'approval',
      'entityRef.entityId': /^administration\.purchaseRequest:/,
    }).exec();

  const actsOf = (dto: AdministrationPurchaseRequestDetailDto) =>
    dto.availableActions.map(
      (act) => `${act.key}:${act.permission}:${act.enabled ? 'on' : (act.reason ?? '?')}`,
    );

  /** An organization-wide holder of `.approve`: on every `organization` rung. */
  let companyApprover: { id: string; email: string; token: string };
  /** `approval.override` with `.view`, organization-wide, and a second one. */
  let overrider: { id: string; email: string; token: string };
  let overrider2: { id: string; email: string; token: string };

  beforeAll(async () => {
    for (const name of [
      AdministrationEvents.PurchaseRequestApproved,
      AdministrationEvents.PurchaseRequestRejected,
    ]) {
      subscribe(name, `p2.4-integration-${name}`, (envelope) => {
        heard.push(envelope);
      });
    }
    companyApprover = await world.person('pr4-company', [APPROVE], 'organization');
    overrider = await world.person('pr4-override', [OVERRIDE, VIEW], 'organization');
    overrider2 = await world.person('pr4-override-2', [OVERRIDE, VIEW], 'organization');
  });

  afterEach(() => {
    setAdministrationHookForTests('purchaseRequest.decide.beforeWrite', null);
    setAdministrationHookForTests('purchaseRequest.return.beforeWrite', null);
  });

  describe('a two-rung chain written at /system/approvals (P2 plan §8.3; criterion 1)', () => {
    let at: { catalogId: string; copyId: string };
    let focalTwo: Requester;
    let rungZero: { id: string; email: string; token: string };
    /** Procurement, as PRQ-2 (a) names it since P3.8: the RFQ's create key at organization scope. */
    let procurement: { id: string; email: string; token: string };
    /** The same key at organization scope with none that opens a request: not told of one. */
    let blindBuyer: { id: string; email: string; token: string };
    /** The same key over branch A, over every branch or by delegation; and `.cancel`, the audience
     *  until P3.8: none is told. */
    let notTold: { id: string; email: string; token: string }[];

    beforeAll(async () => {
      at = await place(world.branchAId);
      await writeChain(at.catalogId, world.branchAId, [unitRung, companyRung]);
      procurement = await world.person('pr4-procurement', [VIEW, RFQ_CREATE], 'organization');
      // Held through a second role as well: still told once.
      await grant(procurement, [RFQ_CREATE], 'organization');
      // The last to decide buys as well, and opens a request under `.approve`, with no `.view`.
      companyApprover.token = await grant(companyApprover, [RFQ_CREATE], 'organization');
      blindBuyer = await world.person('pr4-blind-buyer', [RFQ_CREATE], 'organization');
      const inA = { branchId: world.branchAId };
      const [branchBuyer, everyBranch, deputy, canceller] = [
        await world.person('pr4-branch-buyer', [], 'own', inA),
        await world.person('pr4-every-branch', [], 'own', inA),
        await world.person('pr4-buying-deputy', [], 'own', inA),
        await world.person('pr4-cancel', [VIEW, CANCEL], 'organization'),
      ];
      await grant(branchBuyer, [VIEW, RFQ_CREATE], 'branch');
      await grant(everyBranch, [VIEW, RFQ_CREATE], 'branch', { allBranches: true });
      await delegate(deputy, world.branchAId, at.copyId, [VIEW, RFQ_CREATE]);
      notTold = [branchBuyer, everyBranch, deputy, canceller];
      focalTwo = await requester('two-focal', 'department', {
        branchId: world.branchAId,
        departmentId: at.copyId,
      });
      // The requester also stands on the company rung, so pair A1 has someone to keep off it.
      focalTwo.token = await grant(focalTwo, [APPROVE], 'organization');
      rungZero = await onUnit('pr4-two-unit', world.branchAId, at);
    });

    it('rung 0 approves with a cut; rung 1 approves; the request is approved, its cut kept, two host rows and no engine row', async () => {
      const sent = await pending(focalTwo);
      const [paperLine] = sent.lines;

      // On the live rung: its holder may decide, an override holder off the chain may step in.
      const forRung = await detailOf(rungZero.token, sent.id);
      expect(forRung.approvalTrail).toMatchObject({
        currentStep: 0,
        viewerMayDecide: true,
        viewerStep: 0,
        viewerMayOverride: false,
      });
      expect(actsOf(forRung)).toEqual([`decide:${APPROVE}:on`, `return:${APPROVE}:on`]);
      const forOverride = await detailOf(overrider.token, sent.id);
      expect(forOverride.approvalTrail).toMatchObject({
        viewerMayDecide: false,
        viewerMayOverride: true,
      });
      // The requester stands on rung 1, and pair A1 keeps them off both acts all the same.
      expect(actsOf(await detailOf(focalTwo.token, sent.id))).toEqual(
        expect.arrayContaining([`decide:${APPROVE}:separationOfDuties`]),
      );

      // A cut above the line's open quantity is refused, and nothing is written.
      refused(
        await decide(rungZero.token, sent, {
          decision: 'approved',
          cuts: [{ lineId: paperLine?.lineId, qty: 6 }],
        }),
        422,
        'ADMINISTRATION_TRANSITION_BLOCKED',
        ['cuts.0.qty:cutTooLarge'],
      );
      const first = await decided(rungZero.token, sent, {
        decision: 'approved',
        comment: 'تكفي ثلاث رزم',
        cuts: [{ lineId: paperLine?.lineId, qty: 2 }],
      });
      expect(first).toMatchObject({ status: 'pendingApproval', version: sent.version + 1 });
      expect(first.lines.map((l) => [l.qty, l.cancelledQty])).toEqual([
        [5, 2],
        [3, 0],
      ]);
      expect(first.approvalTrail?.currentStep).toBe(1);
      const row = await stored(sent.id);
      expect(row?.approvalSteps).toEqual([
        expect.objectContaining({
          stepIndex: 0,
          outcome: 'approved',
          deciderUserId: new Types.ObjectId(rungZero.id),
          comment: 'تكفي ثلاث رزم',
          overriddenWith: null,
          stepLabel: null,
          deciderName: expect.any(String),
        }),
      ]);

      // Rung 1's eligible approvers — its holders less the requester — told once each.
      const holders = (await rbacService.listUserIdsWithPermission(APPROVE, 'organization'))
        .filter((id) => id !== focalTwo.id)
        .sort();
      expect(holders).toEqual(expect.arrayContaining([companyApprover.id, world.adminId]));
      expect(await told(AdministrationTemplates.PurchaseRequestAwaitingDecision, sent.id)).toEqual(
        [...holders, rungZero.id].sort(),
      );

      const last = await decided(companyApprover.token, first);
      expect(last).toMatchObject({
        status: 'approved',
        approvedByUserId: companyApprover.id,
        orderStatus: 'notOrdered',
      });
      expect(last.approvedAt).not.toBeNull();
      // Rung 1 approved what rung 0 left: the first line's cut is kept, the second line uncut.
      expect(last.lines.map((l) => [l.qty, l.cancelledQty])).toEqual([
        [5, 2],
        [3, 0],
      ]);

      // Two host rows, each with the engine's changes, and none of the engine's own.
      const rows = await decisionRows(sent.id);
      expect(rows).toHaveLength(2);
      expect(rows[0]?.changes).toEqual([
        { field: 'decision', old: null, new: 'approved' },
        { field: 'step', old: null, new: '0' },
        { field: 'level', old: null, new: 'unit' },
        { field: 'permissionKey', old: null, new: APPROVE },
        { field: 'requestType', old: null, new: 'administration.purchaseRequest' },
        { field: 'comment', old: null, new: 'تكفي ثلاث رزم' },
        { field: 'cuts', old: null, new: [{ itemCode: paper.code, qty: 2 }] },
      ]);
      expect(rows[1]?.changes.slice(0, 3)).toEqual([
        { field: 'status', old: 'pendingApproval', new: 'approved' },
        { field: 'decision', old: null, new: 'approved' },
        { field: 'step', old: null, new: '1' },
      ]);
      expect(await engineRows()).toBe(0);

      // The requester is told, and procurement: every holder of the RFQ's create key at organization
      // scope who may open the request (PRQ-2 (a); P3 plan §11), which the super-admin holds too —
      // each once, whoever decided it among them.
      const buyers = await rbacService.listUserIdsWithPermission(RFQ_CREATE, 'organization');
      expect(buyers).toEqual(
        expect.arrayContaining([procurement.id, companyApprover.id, blindBuyer.id, world.adminId]),
      );
      const toldApproved = await told(AdministrationTemplates.PurchaseRequestApproved, sent.id);
      expect(toldApproved).toEqual(
        [...new Set([focalTwo.id, ...buyers])].filter((id) => id !== blindBuyer.id).sort(),
      );
      refused(await as(blindBuyer.token).get(`/purchase-requests/${sent.id}`), 403, 'FORBIDDEN');
      for (const other of [rungZero, ...notTold]) expect(toldApproved).not.toContain(other.id);
      const event = heard.find(
        (e) => (e.payload as { purchaseRequestId?: string }).purchaseRequestId === sent.id,
      );
      expect(event?.name).toBe('administration.purchaseRequest.approved');
      expect(event?.payload).toEqual({
        purchaseRequestId: sent.id,
        number: sent.number,
        branchId: world.branchAId,
        lineCount: 2,
        departmentId: at.copyId,
        requesterUserId: focalTwo.id,
        requesterEmployeeId: focalTwo.employeeId,
        status: 'approved',
      });

      // Settled, the trail offers nobody anything: a rung holder, or an override holder.
      for (const token of [rungZero.token, overrider.token]) {
        const read = await detailOf(token, sent.id);
        expect(read.approvalTrail).toMatchObject({
          currentStep: null,
          viewerMayDecide: false,
          viewerMayOverride: false,
        });
        expect(read.availableActions.map((act) => act.key)).not.toContain('decide');
      }
      refused(
        await decide(companyApprover.token, last),
        422,
        'ADMINISTRATION_APPROVAL_NOT_PENDING',
        ['status:approved'],
      );
    });

    it('an approval whose notice cannot be sent stands, and is still announced', async () => {
      const first = await decided(rungZero.token, await pending(focalTwo));
      const template = (status: 'active' | 'inactive') =>
        NotificationTemplateModel.updateOne(
          { key: AdministrationTemplates.PurchaseRequestApproved, isLatest: true },
          { status },
        ).exec();
      await template('inactive');
      try {
        expect(await decided(companyApprover.token, first)).toMatchObject({ status: 'approved' });
      } finally {
        await template('active');
      }
      expect(await told(AdministrationTemplates.PurchaseRequestApproved, first.id)).toEqual([]);
      expect(
        heard
          .filter(
            (e) => (e.payload as { purchaseRequestId?: string }).purchaseRequestId === first.id,
          )
          .map((e) => e.name),
      ).toEqual(['administration.purchaseRequest.approved']);
    });

    it('rung 0 rejects: the request is rejected, rung 1 unreached and never told, one host row, `.rejected` announced', async () => {
      const sent = await pending(focalTwo);
      const out = await decided(rungZero.token, sent, {
        decision: 'rejected',
        comment: 'خارج خطة المشتريات',
      });
      expect(out).toMatchObject({ status: 'rejected', rejectedByUserId: rungZero.id });
      expect(out.rejectedAt).not.toBeNull();
      expect(out.approvalTrail).toMatchObject({
        currentStep: null,
        viewerMayDecide: false,
        viewerMayOverride: false,
      });
      expect(out.approvalTrail?.steps.map((s) => s.outcome)).toEqual(['rejected', 'unreached']);
      // The submission told rung 0; the rejection settled the chain, so rung 1 hears nothing.
      expect(await told(AdministrationTemplates.PurchaseRequestAwaitingDecision, sent.id)).toEqual([
        rungZero.id,
      ]);
      expect(await told(AdministrationTemplates.PurchaseRequestRejected, sent.id)).toEqual([
        focalTwo.id,
      ]);
      const rows = await decisionRows(sent.id);
      expect(rows).toHaveLength(1);
      expect(rows[0]?.changes[0]).toEqual({
        field: 'status',
        old: 'pendingApproval',
        new: 'rejected',
      });
      expect(await engineRows()).toBe(0);
      expect(
        heard.filter(
          (e) =>
            e.name === 'administration.purchaseRequest.rejected' &&
            (e.payload as { purchaseRequestId?: string }).purchaseRequestId === sent.id,
        ),
      ).toHaveLength(1);
      refused(
        await decide(companyApprover.token, out),
        422,
        'ADMINISTRATION_APPROVAL_NOT_PENDING',
        ['status:rejected'],
      );
    });

    it('a stale decision is 409; a draft’s is 422 NOT_PENDING, also when stale; a cut on no line of it, or one that leaves nothing, is 422', async () => {
      const sent = await pending(focalTwo);
      refused(await decide(rungZero.token, { id: sent.id, version: 0 }), 409, 'STALE_DOCUMENT');
      refused(
        await decide(rungZero.token, sent, {
          decision: 'approved',
          cuts: [{ lineId: new Types.ObjectId().toHexString(), qty: 1 }],
        }),
        422,
        'ADMINISTRATION_TRANSITION_BLOCKED',
        ['cuts.0.lineId:unknownLine'],
      );
      refused(
        await decide(rungZero.token, sent, {
          decision: 'approved',
          cuts: sent.lines.map((l) => ({ lineId: l.lineId, qty: l.qty })),
        }),
        422,
        'ADMINISTRATION_TRANSITION_BLOCKED',
        ['cuts:nothingLeft'],
      );
      // Cuts on a rejection are the contract's refusal.
      expect(
        (
          await decide(rungZero.token, sent, {
            decision: 'rejected',
            comment: 'لا',
            cuts: [{ lineId: sent.lines[0]?.lineId, qty: 1 }],
          })
        ).status,
      ).toBe(400);
      expect((await stored(sent.id))?.approvalSteps).toEqual([]);

      const draftOnly = await draft(focalTwo);
      await plant(draftOnly.id, { approvalWorkflowId: new Types.ObjectId(), __v: 1 });
      for (const version of [1, 0]) {
        refused(
          await decide(companyApprover.token, { id: draftOnly.id, version }),
          422,
          'ADMINISTRATION_APPROVAL_NOT_PENDING',
          ['status:draft'],
        );
      }
    });
  });

  describe('a one-rung chain: rejection, the reach of a key, a moved copy', () => {
    let at: { catalogId: string; copyId: string };
    let focalOne: Requester;
    let rung: { id: string; email: string; token: string };

    beforeAll(async () => {
      at = await place(world.branchAId);
      await writeChain(at.catalogId, world.branchAId, [unitRung]);
      focalOne = await requester('one-focal', 'department', {
        branchId: world.branchAId,
        departmentId: at.copyId,
      });
      rung = await onUnit('pr4-one-unit', world.branchAId, at);
    });

    it('a rejection without a comment is 422 REASON_REQUIRED; with one, rejected, the requester told and `.rejected` announced', async () => {
      const sent = await pending(focalOne);
      refused(
        await decide(rung.token, sent, { decision: 'rejected' }),
        422,
        'ADMINISTRATION_REASON_REQUIRED',
        ['comment:required'],
      );
      refused(
        await decide(rung.token, sent, { decision: 'rejected', comment: '   ' }),
        422,
        'ADMINISTRATION_REASON_REQUIRED',
        ['comment:required'],
      );
      const rejected = await decided(rung.token, sent, {
        decision: 'rejected',
        comment: 'خارج خطة المشتريات',
      });
      expect(rejected).toMatchObject({ status: 'rejected', rejectedByUserId: rung.id });
      expect(rejected.rejectedAt).not.toBeNull();
      expect((await stored(sent.id))?.approvalSteps[0]?.comment).toBe('خارج خطة المشتريات');
      expect(await told(AdministrationTemplates.PurchaseRequestRejected, sent.id)).toEqual([
        focalOne.id,
      ]);
      const event = heard.find(
        (e) =>
          e.name === 'administration.purchaseRequest.rejected' &&
          (e.payload as { purchaseRequestId?: string }).purchaseRequestId === sent.id,
      );
      expect(event?.payload).toMatchObject({ status: 'rejected', number: sent.number });
      expect(await decisionRows(sent.id)).toHaveLength(1);
    });

    it('an approve holder on no rung of the chain is 422 NOT_YOUR_STEP, deciding or returning — and writes nothing', async () => {
      const sent = await pending(focalOne);
      // Organization-wide, the request is in reach; the chain has no organization rung.
      refused(
        await decide(companyApprover.token, sent),
        422,
        'ADMINISTRATION_APPROVAL_NOT_YOUR_STEP',
      );
      refused(
        await returnOf(companyApprover.token, sent),
        422,
        'ADMINISTRATION_APPROVAL_NOT_YOUR_STEP',
      );
      expect(await stored(sent.id)).toMatchObject({ status: 'pendingApproval', approvalSteps: [] });
      expect(await decisionRows(sent.id)).toHaveLength(0);
    });

    it('a request out of the caller’s reach is 404, whichever key they hold', async () => {
      const sent = await pending(focalOne);
      const elsewhere = await onUnit(
        'pr4-one-elsewhere',
        world.branchAId,
        await place(world.branchAId),
      );
      refused(await decide(elsewhere.token, sent), 404, 'NOT_FOUND');
      refused(await returnOf(elsewhere.token, sent), 404, 'NOT_FOUND');
    });

    it('a copy no longer in the request’s branch: the decision is 422 copyMoved, and the record shows no chain', async () => {
      const sent = await pending(focalOne);
      await plant(sent.id, { departmentId: new Types.ObjectId(deptB) });
      refused(await decide(world.adminToken, sent), 422, 'ADMINISTRATION_TRANSITION_BLOCKED', [
        'departmentId:copyMoved',
      ]);
      refused(await returnOf(world.adminToken, sent), 422, 'ADMINISTRATION_TRANSITION_BLOCKED', [
        'departmentId:copyMoved',
      ]);
      expect((await detailOf(world.adminToken, sent.id)).approvalTrail).toBeNull();
    });

    it('off the pending set the trail offers nobody anything, though the engine still reads the chain as waiting (P2 plan §8.6)', async () => {
      const sent = await pending(focalOne);
      // Where P2.5's cancel leaves a submitted request: its pin and its round kept, its status moved.
      await plant(sent.id, { status: 'cancelled' });
      for (const token of [rung.token, overrider.token]) {
        const read = await detailOf(token, sent.id);
        expect(read.approvalTrail).toMatchObject({
          currentStep: null,
          viewerMayDecide: false,
          viewerStep: null,
          viewerCovers: [],
          viewerMayOverride: false,
        });
        expect(read.availableActions.map((act) => act.key)).not.toContain('decide');
      }
    });

    it('an organization override the top bar narrows to another branch: both acts outOfReach on the record, and the decision 404 there (ADR-028)', async () => {
      const sent = await pending(focalOne);
      // `.view` over the home branch reads the record whatever the top bar says; the override,
      // organization-wide, reads the chosen branch only.
      const narrowed = await world.person('pr4-one-narrowed', [VIEW], 'branch', {
        branchId: world.branchAId,
      });
      narrowed.token = await grant(narrowed, [OVERRIDE], 'organization');
      const there = await as(narrowed.token, world.branchBId).get(`/purchase-requests/${sent.id}`);
      expect(there.status, JSON.stringify(there.body)).toBe(200);
      const read = data<AdministrationPurchaseRequestDetailDto>(there);
      expect(read.approvalTrail?.viewerMayOverride).toBe(true);
      expect(actsOf(read)).toEqual([
        `decide:${OVERRIDE}:outOfReach`,
        `return:${OVERRIDE}:outOfReach`,
      ]);
      refused(
        await as(narrowed.token, world.branchBId).post(`/purchase-requests/${sent.id}/decide`, {
          decision: 'approved',
          version: sent.version,
        }),
        404,
        'NOT_FOUND',
      );
      // The whole company in the top bar: the same override decides it.
      expect(actsOf(await detailOf(narrowed.token, sent.id))).toEqual([
        `decide:${OVERRIDE}:on`,
        `return:${OVERRIDE}:on`,
      ]);
      expect((await decided(narrowed.token, sent)).status).toBe('approved');
    });
  });

  describe('a closed copy or branch (the owner’s answer of 2026-11-29; P2 plan §4.2)', () => {
    let closingBranch: string;

    beforeAll(async () => {
      const res = await request(world.app)
        .post('/api/v1/platform/branches')
        .set('Authorization', `Bearer ${world.adminToken}`)
        .send({ code: '88', name: { ar: 'فرع يُغلق', en: 'Closing branch' } });
      expect(res.status, JSON.stringify(res.body)).toBe(201);
      closingBranch = data<{ id: string }>(res).id;
    });

    it.each(['copy', 'branch'] as const)(
      'a closed %s takes no new request, 422 · requester · unplaced; a draft made before still edits, submits and is decided',
      async (closed) => {
        // A copy of the case's own and, for a closed branch, a branch of its own (code 88), so no
        // other case meets a closed unit.
        const branchId = closed === 'copy' ? world.branchAId : closingBranch;
        const at = await place(branchId);
        await writeChain(at.catalogId, branchId, [unitRung]);
        const focalX = await requester(`closing-${closed}-focal`, 'department', {
          branchId,
          departmentId: at.copyId,
        });
        const rung = await onUnit(`pr-closing-${closed}-unit`, branchId, at);
        const kept = await draft(focalX, { lines: [line(paper, 2)] });

        // Closed by its status, as an administrator does; a closed branch keeps its copies active.
        if (closed === 'copy') {
          await DepartmentModel.updateOne(
            { _id: new Types.ObjectId(at.copyId) },
            { $set: { status: 'inactive' } },
          ).exec();
        } else {
          await BranchModel.updateOne(
            { _id: new Types.ObjectId(branchId) },
            { $set: { status: 'inactive' } },
          ).exec();
        }
        refused(
          await as(focalX.token).post('/purchase-requests', { lines: [line(paper)] }),
          422,
          'ADMINISTRATION_TRANSITION_BLOCKED',
          ['requester:unplaced'],
        );

        const edited = await as(focalX.token).patch(`/purchase-requests/${kept.id}`, {
          notes: 'قبل الإغلاق',
          version: kept.version,
        });
        expect(edited.status, JSON.stringify(edited.body)).toBe(200);
        const submitted = await as(focalX.token).post(`/purchase-requests/${kept.id}/submit`, {
          version: data<AdministrationPurchaseRequestDetailDto>(edited).version,
        });
        expect(submitted.status, JSON.stringify(submitted.body)).toBe(200);
        const approved = await decided(
          rung.token,
          data<AdministrationPurchaseRequestDetailDto>(submitted),
        );
        expect(approved).toMatchObject({
          status: 'approved',
          branchId,
          departmentId: at.copyId,
          notes: 'قبل الإغلاق',
        });
      },
    );
  });

  describe('a line’s kind (G1; the owner’s answer of 2026-11-29; P2 plan §6.1)', () => {
    it('each line copies its item’s kind: a draft save copies it again, a submission freezes it, and a line saved before the copy reads null', async () => {
      const at = await place(world.branchAId);
      await writeChain(at.catalogId, world.branchAId, [unitRung]);
      const focalK = await requester('kind-focal', 'department', {
        branchId: world.branchAId,
        departmentId: at.copyId,
      });
      await onUnit('pr-kind-unit', world.branchAId, at);
      const service = await freshItem('صيانة المكيفات', 'Air-conditioner servicing');
      const kind = async (stockTracked: boolean): Promise<void> => {
        const row = data<AdministrationItemDto>(
          await as(world.adminToken).get(`/items/${service.id}`),
        );
        const res = await as(world.adminToken).patch(`/items/${service.id}`, {
          stockTracked,
          version: row.version,
        });
        expect(res.status, JSON.stringify(res.body)).toBe(200);
      };
      const kinds = (dto: AdministrationPurchaseRequestDetailDto) =>
        dto.lines.map((l) => l.stockTracked);

      await kind(false);
      const created = await draft(focalK, { lines: [line(service, 1), line(paper, 2)] });
      expect(kinds(created)).toEqual([false, true]);

      // A draft's save copies every line's item again, its kind too.
      await kind(true);
      const saved = await as(focalK.token).patch(`/purchase-requests/${created.id}`, {
        notes: 'قبل الإرسال',
        version: created.version,
      });
      expect(saved.status, JSON.stringify(saved.body)).toBe(200);
      const edited = data<AdministrationPurchaseRequestDetailDto>(saved);
      expect(kinds(edited)).toEqual([true, true]);

      // The submission copies it once more, then the record keeps what its approvers saw.
      await kind(false);
      const sent = await as(focalK.token).post(`/purchase-requests/${created.id}/submit`, {
        version: edited.version,
      });
      expect(sent.status, JSON.stringify(sent.body)).toBe(200);
      expect(kinds(data<AdministrationPurchaseRequestDetailDto>(sent))).toEqual([false, true]);
      await kind(true);
      expect(kinds(await detailOf(focalK.token, created.id))).toEqual([false, true]);

      // A line saved before the copy was kept is unknown, never a stock line.
      await AdministrationPurchaseRequestModel.collection.updateOne(
        { _id: new Types.ObjectId(created.id) },
        { $unset: { 'lines.0.stockTracked': '' } },
      );
      expect(kinds(await detailOf(focalK.token, created.id))).toEqual([null, true]);
    });
  });

  describe('pair A1: the requester never decides or returns it (OD-21 B; criterion 3)', () => {
    let at: { catalogId: string; copyId: string };

    beforeAll(async () => {
      at = await place(world.branchAId);
      await writeChain(at.catalogId, world.branchAId, [unitRung]);
      // The rung's holder, so every request below has someone else to decide it.
      await onUnit('pr4-a1-unit', world.branchAId, at);
    });

    it.each([
      ['holding `.approve` on its rung', 'approve'],
      ['holding an override', 'override'],
      ['holding a delegated `.approve`', 'delegated'],
    ] as const)(
      'the requester %s is 403 SEPARATION_OF_DUTIES · A1, deciding and returning',
      async (_, how) => {
        const who = await requester(`a1-${how}`, 'department', {
          branchId: world.branchAId,
          departmentId: at.copyId,
        });
        const sent = await pending(who);
        if (how === 'approve') {
          who.token = await grant(who, [APPROVE], 'department', {
            departmentCatalogId: at.catalogId,
            branchIds: [],
          });
        } else if (how === 'override') {
          who.token = await grant(who, [OVERRIDE], 'organization');
        } else {
          who.token = await delegate(who, world.branchAId, at.copyId);
        }
        // The grant is real: the engine puts the requester on the rung, or lets them step in.
        const trailFor = (await detailOf(who.token, sent.id)).approvalTrail;
        expect(trailFor?.viewerMayDecide === true || trailFor?.viewerMayOverride === true).toBe(
          true,
        );
        refused(await decide(who.token, sent), 403, 'ADMINISTRATION_SEPARATION_OF_DUTIES', [
          'actor:A1',
        ]);
        refused(await returnOf(who.token, sent), 403, 'ADMINISTRATION_SEPARATION_OF_DUTIES', [
          'actor:A1',
        ]);
        expect(await stored(sent.id)).toMatchObject({
          status: 'pendingApproval',
          approvalSteps: [],
        });
      },
    );
  });

  describe('pair B1: one person, one rung per round (OD-21 B; criterion 3)', () => {
    let at: { catalogId: string; copyId: string };
    let focalB1: Requester;

    beforeAll(async () => {
      at = await place(world.branchAId);
      await writeChain(at.catalogId, world.branchAId, [unitRung, companyRung]);
      focalB1 = await requester('b1-focal', 'department', {
        branchId: world.branchAId,
        departmentId: at.copyId,
      });
    });

    it('rung 0’s decider who holds rung 1 is 403 · B1 on it; after a return, they decide the next round', async () => {
      const both = await onUnit('pr4-b1-both', world.branchAId, at);
      both.token = await grant(both, [APPROVE], 'organization');
      const sent = await pending(focalB1);
      const first = await decided(both.token, sent);
      expect((await stored(sent.id))?.approvalSteps.map((e) => e.stepIndex)).toEqual([0]);
      refused(await decide(both.token, first), 403, 'ADMINISTRATION_SEPARATION_OF_DUTIES', [
        'actor:B1',
      ]);
      // A return decides no rung, so B1 does not bind it: they send it back themselves.
      const back = await returnOf(both.token, first, 'راجع البنود');
      expect(back.status, JSON.stringify(back.body)).toBe(200);
      const returned = data<AdministrationPurchaseRequestDetailDto>(back);
      const resent = await as(focalB1.token).post(`/purchase-requests/${sent.id}/submit`, {
        version: returned.version,
      });
      expect(resent.status, JSON.stringify(resent.body)).toBe(200);
      // A new round: the archived one bars nobody.
      const next = await decided(both.token, data<AdministrationPurchaseRequestDetailDto>(resent));
      expect(next.status).toBe('pendingApproval');
      expect((await stored(sent.id))?.approvalRounds).toHaveLength(1);
    });

    it('rung 0’s decider who holds an override is 403 · B1 on the next rung', async () => {
      const stepper = await onUnit('pr4-b1-override', world.branchAId, at);
      stepper.token = await grant(stepper, [OVERRIDE], 'organization');
      const first = await decided(stepper.token, await pending(focalB1));
      expect((await detailOf(stepper.token, first.id)).approvalTrail?.viewerMayOverride).toBe(true);
      refused(await decide(stepper.token, first), 403, 'ADMINISTRATION_SEPARATION_OF_DUTIES', [
        'actor:B1',
      ]);
    });

    it('a delegated `.approve` stands on a unit rung; the delegate who decided rung 0 is 403 · B1 on rung 1', async () => {
      const deputy = await world.person('pr4-b1-deputy', [], 'own', { branchId: world.branchAId });
      deputy.token = await delegate(deputy, world.branchAId, at.copyId);
      const first = await decided(deputy.token, await pending(focalB1));
      expect((await stored(first.id))?.approvalSteps[0]).toMatchObject({
        stepIndex: 0,
        outcome: 'approved',
        deciderUserId: new Types.ObjectId(deputy.id),
        overriddenWith: null,
      });
      deputy.token = await grant(deputy, [APPROVE], 'organization');
      refused(await decide(deputy.token, first), 403, 'ADMINISTRATION_SEPARATION_OF_DUTIES', [
        'actor:B1',
      ]);
    });
  });

  describe('races through the hook (design §5.16 spec 15; criterion 4)', () => {
    let at: { catalogId: string; copyId: string };
    let focalRace: Requester;
    let first: { id: string; email: string; token: string };
    let second: { id: string; email: string; token: string };

    beforeAll(async () => {
      at = await place(world.branchAId);
      await writeChain(at.catalogId, world.branchAId, [unitRung, companyRung]);
      focalRace = await requester('race-focal', 'department', {
        branchId: world.branchAId,
        departmentId: at.copyId,
      });
      first = await onUnit('pr4-race-1', world.branchAId, at);
      second = await onUnit('pr4-race-2', world.branchAId, at);
    });

    it('two decisions on rung 0: one appends, the other is 409 — one entry and one row', async () => {
      const sent = await pending(focalRace);
      setAdministrationHookForTests('purchaseRequest.decide.beforeWrite', async () => {
        const res = await decide(second.token, sent);
        expect(res.status, JSON.stringify(res.body)).toBe(200);
      });
      refused(await decide(first.token, sent), 409, 'STALE_DOCUMENT');
      const row = await stored(sent.id);
      expect(row?.approvalSteps.map((e) => String(e.deciderUserId))).toEqual([second.id]);
      expect(await decisionRows(sent.id)).toHaveLength(1);
    });

    it('two decisions on the settling rung: the loser is 422 NOT_PENDING — the status moved', async () => {
      const after = await decided(first.token, await pending(focalRace));
      setAdministrationHookForTests('purchaseRequest.decide.beforeWrite', async () => {
        const res = await decide(world.adminToken, after);
        expect(res.status, JSON.stringify(res.body)).toBe(200);
      });
      refused(
        await decide(companyApprover.token, after),
        422,
        'ADMINISTRATION_APPROVAL_NOT_PENDING',
        ['status:approved'],
      );
      expect((await stored(after.id))?.approvalSteps).toHaveLength(2);
      expect(await decisionRows(after.id)).toHaveLength(2);
    });

    it('a return and a decision on rung 0, the decision first: the return is 409', async () => {
      const sent = await pending(focalRace);
      setAdministrationHookForTests('purchaseRequest.return.beforeWrite', async () => {
        const res = await decide(second.token, sent);
        expect(res.status, JSON.stringify(res.body)).toBe(200);
      });
      refused(await returnOf(first.token, sent), 409, 'STALE_DOCUMENT');
      expect(await stored(sent.id)).toMatchObject({
        status: 'pendingApproval',
        approvalRounds: [],
      });
    });

    it('a return and a decision on rung 0, the return first: the decision is 422 NOT_PENDING (P2 plan §8.3 step 6)', async () => {
      const sent = await pending(focalRace);
      setAdministrationHookForTests('purchaseRequest.decide.beforeWrite', async () => {
        const res = await returnOf(second.token, sent);
        expect(res.status, JSON.stringify(res.body)).toBe(200);
      });
      refused(await decide(first.token, sent), 422, 'ADMINISTRATION_APPROVAL_NOT_PENDING', [
        'status:draft',
      ]);
      expect(await stored(sent.id)).toMatchObject({ status: 'draft', approvalSteps: [] });
      expect(await decisionRows(sent.id)).toHaveLength(0);
    });
  });

  describe('a return for amendment (OD-72 B; PRQ-1; P2 plan §8.5)', () => {
    it('a return without a reason is the contract’s 400, and leaves the round as it was', async () => {
      const at = await place(world.branchAId);
      await writeChain(at.catalogId, world.branchAId, [unitRung]);
      const focalV = await requester('return-blank-focal', 'department', {
        branchId: world.branchAId,
        departmentId: at.copyId,
      });
      const rung = await onUnit('pr4-return-blank-unit', world.branchAId, at);
      const sent = await pending(focalV);
      for (const body of [{ version: sent.version }, { version: sent.version, reason: '   ' }]) {
        const res = await as(rung.token).post(`/purchase-requests/${sent.id}/return`, body);
        expect(res.status, JSON.stringify(res.body)).toBe(400);
      }
      expect(await stored(sent.id)).toMatchObject({
        status: 'pendingApproval',
        approvalRounds: [],
        approvalChainShape: [expect.objectContaining({ level: 'unit' })],
      });
    });

    it('archives the round, clears the pin, folds the cuts, drops a line cut to nothing, keeps the number; resubmission pins again', async () => {
      const at = await place(world.branchAId);
      await writeChain(at.catalogId, world.branchAId, [unitRung, companyRung]);
      const focalR = await requester('return-focal', 'department', {
        branchId: world.branchAId,
        departmentId: at.copyId,
      });
      const rung = await onUnit('pr4-return-unit', world.branchAId, at);
      const third = await freshItem('ملفات تعليق', 'Hanging folders');
      const sent = await pending(focalR, [line(paper, 5), line(pens, 3), line(third, 4)]);
      const [paperLine, pensLine] = sent.lines;
      const cut = await decided(rung.token, sent, {
        decision: 'approved',
        cuts: [
          { lineId: paperLine?.lineId, qty: 2 },
          { lineId: pensLine?.lineId, qty: 3 },
        ],
      });
      const res = await returnOf(companyApprover.token, cut, 'أضف المواصفات');
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      const back = data<AdministrationPurchaseRequestDetailDto>(res);
      expect(back).toMatchObject({
        status: 'draft',
        number: sent.number,
        businessDate: sent.businessDate,
        returnReason: 'أضف المواصفات',
        returnedByUserId: companyApprover.id,
        approvalTrail: null,
      });
      // PRQ-1, option 1: what the approvers left, the cut 0; the line cut to nothing removed.
      expect(back.lines.map((l) => [l.itemCode, l.qty, l.cancelledQty, l.lineId])).toEqual([
        [paper.code, 3, 0, paperLine?.lineId],
        [third.code, 4, 0, sent.lines[2]?.lineId],
      ]);
      expect(back.approvalRounds).toEqual([
        {
          round: 1,
          endedBy: 'returned',
          at: back.returnedAt,
          steps: [
            expect.objectContaining({ stepIndex: 0, outcome: 'approved', deciderUserId: rung.id }),
          ],
        },
      ]);
      const row = await stored(sent.id);
      expect(row).toMatchObject({
        approvalWorkflowId: null,
        approvalChainShape: [],
        approvalSteps: [],
      });
      // The owner of the draft edits it again; nobody decides it, so it offers no decision.
      expect(actsOf(await detailOf(focalR.token, sent.id))).toEqual(
        expect.arrayContaining([`edit:${EDIT}:on`, `submit:${CREATE}:on`]),
      );

      const rows = await trail(sent.id);
      expect(rows.at(-1)).toMatchObject({ action: 'statusChange' });
      expect(rows.at(-1)?.changes).toEqual([
        { field: 'status', old: 'pendingApproval', new: 'draft' },
        { field: 'reason', old: null, new: 'أضف المواصفات' },
        { field: 'round', old: null, new: 1 },
        {
          field: 'folded',
          old: null,
          new: [
            { itemCode: paper.code, from: 5, to: 3 },
            { itemCode: pens.code, from: 3, to: 0 },
          ],
        },
      ]);
      expect(await told(AdministrationTemplates.PurchaseRequestReturned, sent.id)).toEqual([
        focalR.id,
      ]);
      // A return emits nothing (design §8.2).
      expect(
        heard.filter(
          (e) => (e.payload as { purchaseRequestId?: string }).purchaseRequestId === sent.id,
        ),
      ).toEqual([]);

      const resent = await as(focalR.token).post(`/purchase-requests/${sent.id}/submit`, {
        version: back.version,
      });
      expect(resent.status, JSON.stringify(resent.body)).toBe(200);
      expect(data<AdministrationPurchaseRequestDetailDto>(resent)).toMatchObject({
        status: 'pendingApproval',
        number: sent.number,
        approvalTrail: { currentStep: 0 },
      });
      expect((await stored(sent.id))?.approvalChainShape).toHaveLength(2);
    });
  });

  describe('the cancel and the withdrawal (P2.5; P2 plan §7.4, §8.6)', () => {
    const CANCELLED = AdministrationTemplates.PurchaseRequestCancelled;
    let at: { catalogId: string; copyId: string };
    let focalC: Requester;
    let colleagueC: Requester;
    let rung: { id: string; email: string; token: string };
    /** The procurement manager: the seeded bundle, assigned at organization scope (design §6.5). */
    let manager: { id: string; email: string; token: string };
    /** `.cancel` over another copy of branch A only, and `.view` organization-wide. */
    let narrow: { id: string; email: string; token: string };

    const cancel = (token: string, pr: { id: string; version: number }, reason?: string) =>
      as(token).post(`/purchase-requests/${pr.id}/cancel`, {
        version: pr.version,
        ...(reason === undefined ? {} : { reason }),
      });

    const cancelled = async (
      token: string,
      pr: { id: string; version: number },
      reason?: string,
    ): Promise<AdministrationPurchaseRequestDetailDto> => {
      const res = await cancel(token, pr, reason);
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      return data<AdministrationPurchaseRequestDetailDto>(res);
    };

    /** The `.cancelled` events heard for one request. */
    const announced = (id: string) =>
      heard.filter(
        (e) =>
          e.name === AdministrationEvents.PurchaseRequestCancelled &&
          (e.payload as { purchaseRequestId?: string }).purchaseRequestId === id,
      );

    const cancelRows = async (id: string) =>
      (await trail(id)).filter((row) => row.action === 'cancel').map((row) => row.changes);

    beforeAll(async () => {
      subscribe(AdministrationEvents.PurchaseRequestCancelled, 'p2.5-integration', (envelope) => {
        heard.push(envelope);
      });
      at = await place(world.branchAId);
      await writeChain(at.catalogId, world.branchAId, [unitRung, companyRung]);
      const home = { branchId: world.branchAId, departmentId: at.copyId };
      focalC = await requester('cancel-focal', 'department', home);
      colleagueC = await requester('cancel-colleague', 'department', home);
      rung = await onUnit('pr5-unit', world.branchAId, at);
      manager = await world.person('pr5-procurement', [], 'own');
      const bundle = await RoleModel.findOne({ key: 'administration-procurement-manager' })
        .lean()
        .exec();
      expect(bundle?.permissionKeys).toContain(CANCEL);
      await rbacService.ensureAssignment(manager.id, String(bundle?._id), 'organization');
      manager.token = await world.login(manager.email);
      narrow = await world.person('pr5-narrow-cancel', [CANCEL], 'department', {
        branchId: world.branchAId,
        departmentId: deptA2,
      });
      narrow.token = await grant(narrow, [VIEW], 'organization');
    });

    afterEach(() => {
      vi.restoreAllMocks();
    });

    it('row 6, a draft that never took a number: its requester withdraws it and the procurement manager cancels another, neither with a reason — no event, nobody told', async () => {
      const mine = await draft(focalC);
      expect(actsOf(mine)).toEqual([
        `edit:${EDIT}:on`,
        `submit:${CREATE}:on`,
        `withdraw:${VIEW}:on`,
      ]);
      expect(actsOf(await detailOf(manager.token, mine.id))).toEqual([`cancel:${CANCEL}:on`]);
      const out = await cancelled(focalC.token, mine);
      expect(out).toMatchObject({
        status: 'cancelled',
        number: null,
        cancelledByUserId: focalC.id,
        cancelReason: null,
        version: mine.version + 1,
        approvalTrail: null,
        availableActions: [],
      });
      expect(out.cancelledAt).not.toBeNull();

      const theirs = await draft(focalC);
      expect(await cancelled(manager.token, theirs)).toMatchObject({
        status: 'cancelled',
        cancelledByUserId: manager.id,
        cancelReason: null,
      });
      for (const id of [mine.id, theirs.id]) {
        expect(await cancelRows(id)).toEqual([
          [{ field: 'status', old: 'draft', new: 'cancelled' }],
        ]);
        // Nothing that happens to a draft is an event (design §8.1), and nobody waited on it.
        expect(announced(id)).toEqual([]);
        expect(await told(CANCELLED, id)).toEqual([]);
      }
      // Ended for good: a second cancel defines no row, also when stale (status before version).
      refused(await cancel(manager.token, out), 422, 'ADMINISTRATION_INVALID_TRANSITION', [
        'status:cancelled',
      ]);
      refused(await cancel(focalC.token, mine), 422, 'ADMINISTRATION_INVALID_TRANSITION', [
        'status:cancelled',
      ]);
    });

    it('row 6, a draft that carries a number — a returned request: a reason from either, the version asked before it', async () => {
      const sent = await pending(focalC);
      const back = await returnOf(rung.token, sent);
      expect(back.status, JSON.stringify(back.body)).toBe(200);
      const returned = data<AdministrationPurchaseRequestDetailDto>(back);
      expect(returned).toMatchObject({ status: 'draft', number: sent.number });
      for (const token of [focalC.token, manager.token]) {
        refused(await cancel(token, returned), 422, 'ADMINISTRATION_REASON_REQUIRED', [
          'reason:required',
        ]);
      }
      refused(
        await cancel(focalC.token, { id: returned.id, version: returned.version - 1 }),
        409,
        'STALE_DOCUMENT',
      );
      const out = await cancelled(focalC.token, returned, 'لم يعد مطلوبًا');
      expect(out).toMatchObject({
        status: 'cancelled',
        number: sent.number,
        cancelReason: 'لم يعد مطلوبًا',
      });
      expect(await cancelRows(sent.id)).toEqual([
        [
          { field: 'status', old: 'draft', new: 'cancelled' },
          { field: 'reason', old: null, new: 'لم يعد مطلوبًا' },
        ],
      ]);
      // Numbered or not, a draft's cancel is no event, and nobody waits on a draft.
      expect(announced(sent.id)).toEqual([]);
      expect(await told(CANCELLED, sent.id)).toEqual([]);
    });

    it('row 7 before the round’s first entry: the requester withdraws it with a reason; the live rung’s approvers are told, the event announced, and no rung is marked waiting (§8.6)', async () => {
      const sent = await pending(focalC);
      expect(actsOf(sent)).toEqual([`withdraw:${VIEW}:on`]);
      refused(await cancel(focalC.token, sent), 422, 'ADMINISTRATION_REASON_REQUIRED', [
        'reason:required',
      ]);
      const out = await cancelled(focalC.token, sent, 'لم يعد مطلوبًا');
      expect(out).toMatchObject({
        status: 'cancelled',
        cancelledByUserId: focalC.id,
        cancelReason: 'لم يعد مطلوبًا',
        availableActions: [],
      });
      // The pin and the round are kept, and the trail offers nobody anything, to the rung's holder
      // as to the requester, though the engine still reads the chain as waiting.
      const row = await stored(sent.id);
      expect(row?.approvalWorkflowId).not.toBeNull();
      expect(row?.approvalChainShape).toHaveLength(2);
      for (const read of [out, await detailOf(rung.token, sent.id)]) {
        expect(read.approvalTrail).toMatchObject({
          currentStep: null,
          viewerMayDecide: false,
          viewerStep: null,
          viewerCovers: [],
          viewerMayOverride: false,
        });
        expect(read.approvalTrail?.steps).toHaveLength(2);
        expect(read.availableActions).toEqual([]);
      }
      refused(await decide(rung.token, out), 422, 'ADMINISTRATION_APPROVAL_NOT_PENDING', [
        'status:cancelled',
      ]);

      // Rung 0's one eligible approver hears it ended; the requester, who ended it, does not.
      expect(await told(CANCELLED, sent.id)).toEqual([rung.id]);
      expect(announced(sent.id).map((e) => e.payload)).toEqual([
        {
          purchaseRequestId: sent.id,
          number: sent.number,
          branchId: world.branchAId,
          lineCount: 2,
          departmentId: at.copyId,
          requesterUserId: focalC.id,
          requesterEmployeeId: focalC.employeeId,
          status: 'cancelled',
          orderStatus: 'notOrdered',
        },
      ]);
      expect(await cancelRows(sent.id)).toEqual([
        [
          { field: 'status', old: 'pendingApproval', new: 'cancelled' },
          { field: 'reason', old: null, new: 'لم يعد مطلوبًا' },
        ],
      ]);
    });

    it('row 7 after the round’s first entry: the requester is 422 approvalSteps · decided; the procurement manager cancels it, and the next rung’s approvers are told', async () => {
      const sent = await pending(focalC);
      const first = await decided(rung.token, sent);
      // The record says so before the route does.
      expect(actsOf(await detailOf(focalC.token, sent.id))).toEqual([`withdraw:${VIEW}:decided`]);
      for (const reason of ['لم يعد مطلوبًا', undefined]) {
        // The withdrawal's own rule is asked before its reason: a reason would not help.
        refused(
          await cancel(focalC.token, first, reason),
          422,
          'ADMINISTRATION_TRANSITION_BLOCKED',
          ['approvalSteps:decided'],
        );
      }
      refused(await cancel(manager.token, first), 422, 'ADMINISTRATION_REASON_REQUIRED', [
        'reason:required',
      ]);
      const out = await cancelled(manager.token, first, 'اشتُري خارجيًا');
      expect(out).toMatchObject({ status: 'cancelled', cancelledByUserId: manager.id });
      // The decided rung stays on the trail; no rung is marked waiting.
      expect(out.approvalTrail?.currentStep).toBeNull();
      expect(out.approvalTrail?.steps[0]?.outcome).toBe('approved');

      // Rung 1's eligible approvers: the organization's approve holders, less the requester and
      // rung 0's decider — not rung 0, which is settled.
      const waiting = (await rbacService.listUserIdsWithPermission(APPROVE, 'organization'))
        .filter((id) => id !== focalC.id && id !== rung.id)
        .sort();
      expect(waiting).toEqual(expect.arrayContaining([companyApprover.id, world.adminId]));
      expect(await told(CANCELLED, sent.id)).toEqual(waiting);
      expect(announced(sent.id)).toHaveLength(1);
    });

    it('row 7 after a return: the new round starts empty, so the requester withdraws it again, and rung 0’s approvers are told (§7.4)', async () => {
      const first = await decided(rung.token, await pending(focalC));
      // Rung 1's holder sends it back; the round with rung 0's entry is archived.
      const back = await returnOf(companyApprover.token, first);
      expect(back.status, JSON.stringify(back.body)).toBe(200);
      const returned = data<AdministrationPurchaseRequestDetailDto>(back);
      const resent = await as(focalC.token).post(`/purchase-requests/${first.id}/submit`, {
        version: returned.version,
      });
      expect(resent.status, JSON.stringify(resent.body)).toBe(200);
      const again = data<AdministrationPurchaseRequestDetailDto>(resent);
      const row = await stored(first.id);
      expect(row?.approvalRounds).toHaveLength(1);
      expect(row?.approvalSteps).toEqual([]);
      expect(actsOf(again)).toEqual([`withdraw:${VIEW}:on`]);

      const out = await cancelled(focalC.token, again, 'لم يعد مطلوبًا');
      expect(out).toMatchObject({ status: 'cancelled', cancelledByUserId: focalC.id });
      // The new round waits on rung 0 again, and its decider of the last round is no bar to it.
      expect(await told(CANCELLED, first.id)).toEqual([rung.id]);
      expect(announced(first.id)).toHaveLength(1);
    });

    it('row 7: the notice goes to the eligible approvers only — not the requester who holds the waiting rung (A1), nor rung 0’s decider who holds it too (B1)', async () => {
      const there = await place(world.branchAId);
      await writeChain(there.catalogId, world.branchAId, [unitRung, companyRung]);
      const self = await requester('cancel-self', 'department', {
        branchId: world.branchAId,
        departmentId: there.copyId,
      });
      self.token = await grant(self, [APPROVE], 'organization');
      const both = await onUnit('pr5-both', world.branchAId, there);
      both.token = await grant(both, [APPROVE], 'organization');
      const first = await decided(both.token, await pending(self));
      expect(first.approvalTrail?.currentStep).toBe(1);
      // Both hold rung 1's key where it is held: the filter, not the key, keeps them off the list.
      const holders = await rbacService.listUserIdsWithPermission(APPROVE, 'organization');
      expect(holders).toEqual(expect.arrayContaining([self.id, both.id, companyApprover.id]));

      await cancelled(manager.token, first, 'اشتُري خارجيًا');
      const notified = await told(CANCELLED, first.id);
      expect(notified).toEqual(holders.filter((id) => id !== self.id && id !== both.id).sort());
      expect(notified).toContain(companyApprover.id);
      expect(notified).not.toContain(self.id);
      expect(notified).not.toContain(both.id);
    });

    it('row 8, approved: the requester is 403; the procurement manager, told of the approval, cancels it with a reason — nobody waits on it, and the event is announced', async () => {
      const approved = await decided(
        companyApprover.token,
        await decided(rung.token, await pending(focalC)),
      );
      expect(approved.status).toBe('approved');
      expect(await told(AdministrationTemplates.PurchaseRequestApproved, approved.id)).toContain(
        manager.id,
      );
      // Row 8 is no withdrawal: the record offers the requester nothing, and the route agrees.
      expect(actsOf(await detailOf(focalC.token, approved.id))).toEqual([]);
      refused(await cancel(focalC.token, approved, 'لم يعد مطلوبًا'), 403, 'FORBIDDEN');
      expect(actsOf(await detailOf(manager.token, approved.id))).toEqual([`cancel:${CANCEL}:on`]);
      refused(await cancel(manager.token, approved), 422, 'ADMINISTRATION_REASON_REQUIRED', [
        'reason:required',
      ]);
      const out = await cancelled(manager.token, approved, 'اشتُري خارجيًا');
      expect(out).toMatchObject({
        status: 'cancelled',
        orderStatus: 'notOrdered',
        cancelledByUserId: manager.id,
        cancelReason: 'اشتُري خارجيًا',
      });
      expect(out.approvalTrail?.steps.map((step) => step.outcome)).toEqual([
        'approved',
        'approved',
      ]);
      expect(await told(CANCELLED, approved.id)).toEqual([]);
      expect(announced(approved.id).map((e) => e.payload)).toEqual([
        expect.objectContaining({ status: 'cancelled', orderStatus: 'notOrdered' }),
      ]);
    });

    it('refusals: a reader who is neither is 403; a key that does not cover the Unit is listed out of reach and 403; another copy’s reader, and a top bar on another branch, are 404; a rejected request defines no cancel', async () => {
      const mine = await draft(focalC);
      // A colleague of the same copy reads it, and may neither cancel nor withdraw it.
      expect(actsOf(await detailOf(colleagueC.token, mine.id))).toEqual([
        `edit:${EDIT}:notRequester`,
        `submit:${CREATE}:notRequester`,
      ]);
      refused(await cancel(colleagueC.token, mine), 403, 'FORBIDDEN');
      // `.cancel` over another copy: the record says out of reach, and the route agrees.
      expect(actsOf(await detailOf(narrow.token, mine.id))).toEqual([
        `cancel:${CANCEL}:outOfReach`,
      ]);
      refused(await cancel(narrow.token, mine), 403, 'FORBIDDEN');
      // Beyond `.view`'s reach it is not found, before anything else is said of it; and the
      // approve key alone meets the route's gate.
      refused(await cancel(focalB.token, mine), 404, 'NOT_FOUND');
      refused(await cancel(rung.token, mine), 403, 'FORBIDDEN');
      // The top bar narrows `.view`'s load and not `.cancel`'s cover (§7.4): the manager, whose
      // keys reach the whole organization, finds nothing of branch A while it shows branch B.
      const onB = as(manager.token, world.branchBId);
      refused(await onB.get(`/purchase-requests/${mine.id}`), 404, 'NOT_FOUND');
      refused(
        await onB.post(`/purchase-requests/${mine.id}/cancel`, { version: mine.version }),
        404,
        'NOT_FOUND',
      );
      expect((await stored(mine.id))?.status).toBe('draft');
      expect(await cancelRows(mine.id)).toEqual([]);

      const rejected = await decided(rung.token, await pending(focalC), {
        decision: 'rejected',
        comment: 'خارج خطة المشتريات',
      });
      for (const token of [manager.token, focalC.token]) {
        refused(await cancel(token, rejected, 'سبب'), 422, 'ADMINISTRATION_INVALID_TRANSITION', [
          'status:rejected',
        ]);
      }
      // The right is asked before the status: one who has none is 403 whatever the request's.
      refused(await cancel(colleagueC.token, rejected, 'سبب'), 403, 'FORBIDDEN');
    });

    it('a reader who opens the record through `.approve` while `.view` does not find it: the cancel is listed out of reach, and the route is 404, though `.cancel` covers the Unit', async () => {
      const there = await place(world.branchAId);
      const filer = await requester('cancel-twin', 'department', {
        branchId: world.branchAId,
        departmentId: there.copyId,
      });
      const mine = await draft(filer);
      // `.approve` and `.cancel` over the request's copy, through its company department in A.
      const reach = { departmentCatalogId: there.catalogId, branchIds: [] };
      // `.view` over another copy of the same branch, and `.view` over its holder's own requests:
      // each still names branch A, and neither finds the request.
      const otherCopy = await world.person('pr5-copy-view', [VIEW], 'department', {
        branchId: world.branchAId,
        departmentId: deptA2,
      });
      otherCopy.token = await grant(otherCopy, [APPROVE, CANCEL], 'department', reach);
      const ownOnly = await world.person('pr5-own-view', [VIEW], 'own', {
        branchId: world.branchAId,
        departmentId: deptA2,
      });
      ownOnly.token = await grant(ownOnly, [APPROVE, CANCEL], 'department', reach);
      for (const reader of [otherCopy, ownOnly]) {
        expect(actsOf(await detailOf(reader.token, mine.id))).toEqual([
          `cancel:${CANCEL}:outOfReach`,
        ]);
        refused(await cancel(reader.token, mine), 404, 'NOT_FOUND');
      }
      expect((await stored(mine.id))?.status).toBe('draft');
      expect(await cancelRows(mine.id)).toEqual([]);
    });

    it('a draft’s cancel is its versioned update (V): a submission landing first makes it 409 — the request is still cancellable — and another cancel 422', async () => {
      const mine = await draft(focalC);
      const asDraft = await administrationPurchaseRequestRepository.getById(mine.id);
      const submitted = await as(focalC.token).post(`/purchase-requests/${mine.id}/submit`, {
        version: mine.version,
      });
      expect(submitted.status, JSON.stringify(submitted.body)).toBe(200);
      // The load reads the draft as it was; the write's draft condition does not. The edit's 422
      // would tell the requester it can no longer be ended, which a reload proves untrue.
      vi.spyOn(administrationPurchaseRequestRepository, 'findById').mockResolvedValueOnce(asDraft);
      refused(await cancel(focalC.token, mine), 409, 'STALE_DOCUMENT');
      expect((await stored(mine.id))?.status).toBe('pendingApproval');
      expect(await cancelRows(mine.id)).toEqual([]);
      const reloaded = data<AdministrationPurchaseRequestDetailDto>(submitted);
      expect(actsOf(reloaded)).toEqual([`withdraw:${VIEW}:on`]);

      // Another cancel landing first ends it: then no status defines one, and the miss says so.
      const theirs = await draft(focalC);
      const stillDraft = await administrationPurchaseRequestRepository.getById(theirs.id);
      await cancelled(manager.token, theirs);
      vi.spyOn(administrationPurchaseRequestRepository, 'findById').mockResolvedValueOnce(
        stillDraft,
      );
      refused(await cancel(focalC.token, theirs), 422, 'ADMINISTRATION_INVALID_TRANSITION', [
        'status:cancelled',
      ]);
      expect(await cancelRows(theirs.id)).toHaveLength(1);
    });

    it('a cancel past draft is one conditional write (C): a decision landing first makes it 409, a rejection 422, an order 422 · ordered', async () => {
      // A decision on rung 0 lands after the requester's load: the withdrawal judged "before a
      // decision" misses on the version, and read again it is refused as decided.
      const sent = await pending(focalC);
      const waiting = await administrationPurchaseRequestRepository.getById(sent.id);
      const first = await decided(rung.token, sent);
      vi.spyOn(administrationPurchaseRequestRepository, 'findById').mockResolvedValueOnce(waiting);
      refused(await cancel(focalC.token, sent, 'لم يعد مطلوبًا'), 409, 'STALE_DOCUMENT');
      refused(
        await cancel(focalC.token, first, 'لم يعد مطلوبًا'),
        422,
        'ADMINISTRATION_TRANSITION_BLOCKED',
        ['approvalSteps:decided'],
      );
      expect((await stored(sent.id))?.status).toBe('pendingApproval');

      // A rejection lands after the manager's load: the request defines no cancel any more.
      const other = await pending(focalC);
      const beforeIt = await administrationPurchaseRequestRepository.getById(other.id);
      await decided(rung.token, other, { decision: 'rejected', comment: 'خارج خطة المشتريات' });
      vi.spyOn(administrationPurchaseRequestRepository, 'findById').mockResolvedValueOnce(beforeIt);
      refused(
        await cancel(manager.token, other, 'اشتُري خارجيًا'),
        422,
        'ADMINISTRATION_INVALID_TRANSITION',
        ['status:rejected'],
      );

      // Something ordered on a line — where P4's order would leave it, at the same version — is
      // refused before the write, and by the write itself when the load did not see it (OD-28 A).
      const approved = await decided(
        companyApprover.token,
        await decided(rung.token, await pending(focalC)),
      );
      const unordered = await administrationPurchaseRequestRepository.getById(approved.id);
      await plant(approved.id, { 'lines.0.orderedQty': 1 });
      refused(
        await cancel(manager.token, approved, 'اشتُري خارجيًا'),
        422,
        'ADMINISTRATION_TRANSITION_BLOCKED',
        ['lines.0.orderedQty:ordered'],
      );
      vi.spyOn(administrationPurchaseRequestRepository, 'findById').mockResolvedValueOnce(
        unordered,
      );
      refused(
        await cancel(manager.token, approved, 'اشتُري خارجيًا'),
        422,
        'ADMINISTRATION_TRANSITION_BLOCKED',
        ['lines.0.orderedQty:ordered'],
      );
      expect((await stored(approved.id))?.status).toBe('approved');
      for (const id of [sent.id, other.id, approved.id]) {
        expect(await cancelRows(id)).toEqual([]);
        expect(announced(id)).toEqual([]);
      }
    });

    it('once a request naming an item is a cancelled draft that never took a number, the item’s unit changes (§6.2)', async () => {
      const ink = await freshItem('حبر طابعة', 'Printer ink');
      const mine = await draft(focalC, { lines: [line(ink)] });
      const unitChange = () =>
        as(world.adminToken).patch(`/items/${ink.id}`, { unitId: unitB.id, version: ink.version });
      refused(await unitChange(), 422, 'ADMINISTRATION_ITEM_UNIT_LOCKED', [
        'unitId:purchaseRequestLine',
      ]);
      await cancelled(focalC.token, mine);
      const changed = await unitChange();
      expect(changed.status, JSON.stringify(changed.body)).toBe(200);
    });
  });

  describe('what orders buy of it, and the cancel of what is left (P4.3; P4 plan §7.5, §7.7)', () => {
    let at: { catalogId: string; copyId: string };
    let focalP: Requester;
    let rung: { id: string; email: string; token: string };
    /** `.view` and `.cancel` over the requests' own copy. */
    let holder: { id: string; email: string; token: string };
    /** `.cancel` over the same copy, and nothing that opens a request. */
    let blind: { id: string; email: string; token: string };

    /** An approved request of 10 reams and 4 pens, or of the lines a case names. */
    const approved = async (
      lines: Record<string, unknown>[] = [line(paper, 10), line(pens, 4)],
    ): Promise<AdministrationPurchaseRequestDetailDto> => {
      const pr = await decided(rung.token, await pending(focalP, lines));
      expect(pr.status).toBe('approved');
      return pr;
    };
    /** `qty` of the request's line at `i`, as an order's source names it. */
    const of = (
      pr: AdministrationPurchaseRequestDetailDto,
      qty: number,
      i = 0,
    ): PurchaseRequestQuantity => ({
      purchaseRequestId: pr.id,
      prLineId: pr.lines[i]?.lineId ?? '',
      qty,
    });
    /** What stands for the orders that hold these claims, all issued: how many units of each request. */
    const open = new Map<string, number>();
    const hold = (sources: readonly PurchaseRequestQuantity[], sign: 1 | -1): void => {
      for (const { purchaseRequestId: id, qty } of sources) {
        open.set(id, (open.get(id) ?? 0) + sign * qty);
      }
    };
    /** The order's transaction, as its submission and its ends will open it. */
    const claim = async (...sources: PurchaseRequestQuantity[]) => {
      const moved = await unitOfWork((session) => claimPurchaseRequestLines(sources, session));
      hold(sources, 1);
      return moved;
    };
    const giveBack = async (...sources: PurchaseRequestQuantity[]) => {
      const moved = await unitOfWork((session) => giveBackPurchaseRequestLines(sources, session));
      hold(sources, -1);
      return moved;
    };
    /** What the database holds of it: how far each line went, and what the request says of itself. */
    const progress = async (pr: { id: string }) => {
      const row = await stored(pr.id);
      return {
        lines: row?.lines.map((one) => [one.orderedQty, one.cancelledQty]),
        orderStatus: row?.orderStatus,
        status: row?.status,
        version: row?.__v,
      };
    };

    const cancelRemainder = (
      token: string,
      pr: { id: string; version: number },
      body: Record<string, unknown> = {},
    ) =>
      as(token).post(`/purchase-requests/${pr.id}/cancel-remainder`, {
        version: pr.version,
        reason: 'الباقي متوفر في المخزن',
        ...body,
      });
    const BLOCKED = 'ADMINISTRATION_TRANSITION_BLOCKED';
    /** How much its first detail says is open. */
    const openSaid = (res: { body: unknown }): string | undefined =>
      (res.body as { error: { details: { message: string }[] } }).error.details[0]?.message;

    beforeAll(async () => {
      // With no order behind them the cancel of what is left would close the request (P5 plan §7.11),
      // which is `administration-order-closing.spec.ts`'s to say.
      registerPurchaseOrderClaimReader((ids) =>
        Promise.resolve(new Set(ids.filter((id) => (open.get(id) ?? 0) > 0))),
      );
      at = await place(world.branchAId);
      await writeChain(at.catalogId, world.branchAId, [unitRung]);
      const home = { branchId: world.branchAId, departmentId: at.copyId };
      focalP = await requester('progress-focal', 'department', home);
      rung = await onUnit('p43-unit', world.branchAId, at);
      holder = await world.person('p43-holder', [VIEW, CANCEL], 'department', home);
      blind = await world.person('p43-blind', [CANCEL], 'department', home);
    });

    afterEach(() => {
      setAdministrationHookForTests('purchaseRequest.cancelRemainder.beforeWrite', null);
      vi.restoreAllMocks();
    });

    describe('a claim and a give-back', () => {
      it('raise and lower each line, the version once each, and keep the order status beside them', async () => {
        const pr = await approved();
        expect(await claim(of(pr, 6), of(pr, 4, 1))).toEqual([
          { id: pr.id, branchId: world.branchAId },
        ]);
        expect(await progress(pr)).toEqual({
          lines: [
            [6, 0],
            [4, 0],
          ],
          orderStatus: 'partiallyOrdered',
          status: 'approved',
          version: pr.version + 1,
        });
        await claim(of(pr, 4));
        expect(await progress(pr)).toMatchObject({ orderStatus: 'fullyOrdered' });
        expect((await detailOf(holder.token, pr.id)).lines.map((one) => one.orderedQty)).toEqual([
          10, 4,
        ]);
        // Two orders end without buying: the first gives back its share alone.
        await giveBack(of(pr, 6), of(pr, 4, 1));
        expect(await progress(pr)).toMatchObject({
          lines: [
            [4, 0],
            [0, 0],
          ],
          orderStatus: 'partiallyOrdered',
        });
        await giveBack(of(pr, 4));
        expect(await progress(pr)).toMatchObject({
          orderStatus: 'notOrdered',
          version: pr.version + 4,
        });
      });

      it('a claim takes up to what is left once a cut is off it, and not one more', async () => {
        const sent = await pending(focalP, [line(paper, 10)]);
        const pr = await decided(rung.token, sent, {
          decision: 'approved',
          cuts: [{ lineId: sent.lines[0]?.lineId, qty: 3 }],
        });
        await claim(of(pr, 5));
        await expect(claim(of(pr, 3))).rejects.toBeInstanceOf(PurchaseRequestClaimMissed);
        await claim(of(pr, 2));
        expect(await progress(pr)).toMatchObject({ lines: [[7, 3]], orderStatus: 'fullyOrdered' });
      });

      it('one line that does not fit undoes them all, on every request before it', async () => {
        const [one, two] = [await approved(), await approved()];
        await expect(claim(of(one, 10), of(two, 1), of(two, 5, 1))).rejects.toBeInstanceOf(
          PurchaseRequestClaimMissed,
        );
        for (const pr of [one, two]) {
          expect(await progress(pr)).toMatchObject({
            lines: [
              [0, 0],
              [0, 0],
            ],
            orderStatus: 'notOrdered',
            version: pr.version,
          });
        }
      });

      it('a claim takes nothing of a request that no longer buys, nor of a line that is not there', async () => {
        const pr = await approved();
        await expect(
          claim({ ...of(pr, 1), prLineId: String(new Types.ObjectId()) }),
        ).rejects.toBeInstanceOf(PurchaseRequestClaimMissed);
        for (const status of ['draft', 'pendingApproval', 'rejected', 'cancelled', 'closed']) {
          await plant(pr.id, { status });
          await expect(claim(of(pr, 1)), status).rejects.toBeInstanceOf(PurchaseRequestClaimMissed);
        }
        expect(await progress(pr)).toMatchObject({ version: pr.version });
      });

      it('a give-back returns what an order held whatever the request’s status, and never more than it held', async () => {
        const pr = await approved();
        await claim(of(pr, 3), of(pr, 2, 1));
        await expect(giveBack(of(pr, 3), of(pr, 3, 1))).rejects.toMatchObject({ httpStatus: 500 });
        expect(await progress(pr)).toMatchObject({
          lines: [
            [3, 0],
            [2, 0],
          ],
        });
        await plant(pr.id, { status: 'closed' });
        // It buys no more, so what comes back to it is cancelled there (P5 plan §7.11).
        await giveBack(of(pr, 2), of(pr, 1, 1));
        expect(await progress(pr)).toMatchObject({
          lines: [
            [1, 2],
            [1, 1],
          ],
          orderStatus: 'partiallyOrdered',
          status: 'closed',
        });
        await giveBack(of(pr, 1), of(pr, 1, 1));
        expect(await progress(pr)).toMatchObject({
          lines: [
            [0, 3],
            [0, 2],
          ],
          orderStatus: 'notOrdered',
          status: 'closed',
        });
      });

      it('two claims at once on the last of a line: one takes it, the other finds it gone', async () => {
        const pr = await approved([line(paper, 10)]);
        const settled = await Promise.allSettled([claim(of(pr, 6)), claim(of(pr, 6))]);
        expect(settled.map((one) => one.status).sort()).toEqual(['fulfilled', 'rejected']);
        const lost = settled.find((one) => one.status === 'rejected');
        expect(lost?.reason).toBeInstanceOf(PurchaseRequestClaimMissed);
        expect(await progress(pr)).toMatchObject({ lines: [[6, 0]] });
      });

      it('two claims at once on one request that both fit: both are kept, and so are the last two give-backs, in either order of requests', async () => {
        const [one, two] = [await approved(), await approved()];
        await Promise.all([claim(of(one, 6), of(two, 1)), claim(of(two, 9), of(one, 4))]);
        for (const pr of [one, two]) {
          expect(await progress(pr)).toMatchObject({
            lines: [
              [10, 0],
              [0, 0],
            ],
            orderStatus: 'partiallyOrdered',
          });
        }
        await Promise.all([giveBack(of(one, 6), of(two, 1)), giveBack(of(two, 9), of(one, 4))]);
        for (const pr of [one, two]) {
          expect(await progress(pr)).toMatchObject({
            orderStatus: 'notOrdered',
            version: pr.version + 4,
          });
        }
      });

      it('a cancel that an order beat to the request answers that it is ordered, not that someone changed it (P4 plan §7.7)', async () => {
        const pr = await approved();
        const unordered = await administrationPurchaseRequestRepository.getById(pr.id);
        await claim(of(pr, 1, 1));
        vi.spyOn(administrationPurchaseRequestRepository, 'findById').mockResolvedValueOnce(
          unordered,
        );
        refused(
          await as(holder.token).post(`/purchase-requests/${pr.id}/cancel`, {
            version: pr.version,
            reason: 'لم يعد مطلوبًا',
          }),
          422,
          BLOCKED,
          ['lines.1.orderedQty:ordered'],
        );
        // Every order of it ended without buying: the plain cancel applies again.
        await giveBack(of(pr, 1, 1));
        const free = await detailOf(holder.token, pr.id);
        expect(actsOf(free)).toEqual([`cancel:${CANCEL}:on`]);
        const res = await as(holder.token).post(`/purchase-requests/${pr.id}/cancel`, {
          version: free.version,
          reason: 'لم يعد مطلوبًا',
        });
        expect(res.status, JSON.stringify(res.body)).toBe(200);
      });
    });

    describe('the cancel of what is left', () => {
      it('takes every line’s open quantity: the request stays approved, stamped, and settles its order status — one audit row, no event, nobody told', async () => {
        const pr = await approved();
        expect(actsOf(await detailOf(holder.token, pr.id))).toEqual([`cancel:${CANCEL}:on`]);
        await claim(of(pr, 6), of(pr, 4, 1));
        const partly = await detailOf(holder.token, pr.id);
        expect(actsOf(partly)).toEqual([`cancelRemainder:${CANCEL}:on`]);
        expect(partly).toMatchObject({
          remainderCancelledAt: null,
          remainderCancelledByUserId: null,
          remainderCancelReason: null,
        });
        // A request stored before the fields existed reads the same.
        const FIELDS = [
          'remainderCancelledAt',
          'remainderCancelledByUserId',
          'remainderCancelReason',
        ];
        await AdministrationPurchaseRequestModel.collection.updateOne(
          { _id: new Types.ObjectId(pr.id) },
          { $unset: Object.fromEntries(FIELDS.map((field) => [field, ''])) },
        );
        const old = await AdministrationPurchaseRequestModel.collection.findOne({
          _id: new Types.ObjectId(pr.id),
        });
        expect(FIELDS.filter((field) => field in (old ?? {}))).toEqual([]);
        expect(await detailOf(holder.token, pr.id)).toEqual(partly);

        const res = await cancelRemainder(holder.token, partly);
        expect(res.status, JSON.stringify(res.body)).toBe(200);
        const out = data<AdministrationPurchaseRequestDetailDto>(res);
        expect(out).toMatchObject({
          status: 'approved',
          orderStatus: 'fullyOrdered',
          version: partly.version + 1,
          remainderCancelledByUserId: holder.id,
          remainderCancelReason: 'الباقي متوفر في المخزن',
          cancelledAt: null,
          cancelReason: null,
        });
        expect(String((await stored(pr.id))?.updatedBy)).toBe(holder.id);
        expect(out.remainderCancelledAt).not.toBeNull();
        expect(out.lines.map((one) => [one.orderedQty, one.cancelledQty])).toEqual([
          [6, 4],
          [4, 0],
        ]);
        // Nothing is open, so neither cancel is offered, and the route says the same.
        expect(actsOf(out)).toEqual([]);
        refused(await cancelRemainder(holder.token, out), 422, BLOCKED, ['lines:nothingOpen']);

        const rows = (await trail(pr.id)).filter((row) => row.action === 'cancel');
        expect(rows.map((row) => row.changes)).toEqual([
          [
            { field: 'scope', old: null, new: 'remainder' },
            { field: 'lines', old: null, new: [{ itemCode: paper.code, qty: 4 }] },
            { field: 'orderStatus', old: 'partiallyOrdered', new: 'fullyOrdered' },
            { field: 'reason', old: null, new: 'الباقي متوفر في المخزن' },
          ],
        ]);
        expect(
          heard.filter(
            (e) =>
              e.name === AdministrationEvents.PurchaseRequestCancelled &&
              (e.payload as { purchaseRequestId?: string }).purchaseRequestId === pr.id,
          ),
        ).toEqual([]);
        expect(await told(AdministrationTemplates.PurchaseRequestCancelled, pr.id)).toEqual([]);
      });

      it('takes the lines named and no more; the next one adds to it, and what an order gives back is open again', async () => {
        const pr = await approved();
        await claim(of(pr, 6));
        const first = await cancelRemainder(
          holder.token,
          { id: pr.id, version: pr.version + 1 },
          { lines: [{ lineId: pr.lines[0]?.lineId?.toUpperCase(), qty: 1 }], reason: 'رزمة تالفة' },
        );
        expect(first.status, JSON.stringify(first.body)).toBe(200);
        const once = data<AdministrationPurchaseRequestDetailDto>(first);
        expect(once.lines.map((one) => one.cancelledQty)).toEqual([1, 0]);
        expect(once.orderStatus).toBe('partiallyOrdered');

        const second = await cancelRemainder(holder.token, once);
        expect(second.status, JSON.stringify(second.body)).toBe(200);
        expect(await progress(pr)).toMatchObject({
          lines: [
            [6, 4],
            [0, 4],
          ],
          orderStatus: 'fullyOrdered',
        });
        await giveBack(of(pr, 2));
        expect(await progress(pr)).toMatchObject({ orderStatus: 'partiallyOrdered' });
        const reopened = await detailOf(holder.token, pr.id);
        expect(actsOf(reopened)).toEqual([`cancelRemainder:${CANCEL}:on`]);
        // The last one's stamp; the trail keeps each.
        expect(reopened.remainderCancelReason).toBe('الباقي متوفر في المخزن');
        expect((await trail(pr.id)).filter((row) => row.action === 'cancel')).toHaveLength(2);
      });

      it('answers the load, the status, the version, then its rules (P4 plan §4.2)', async () => {
        const pr = await approved();
        const strange = { id: String(new Types.ObjectId()), version: 0 };
        refused(await cancelRemainder(holder.token, strange), 404, 'NOT_FOUND');
        // Another copy's holder does not find it; a reader without the key does not reach the act.
        const elsewhere = await world.person('p43-elsewhere', [VIEW, CANCEL], 'department', {
          branchId: world.branchAId,
          departmentId: deptA2,
        });
        refused(await cancelRemainder(elsewhere.token, pr), 404, 'NOT_FOUND');
        refused(await cancelRemainder(focalP.token, pr), 403, 'FORBIDDEN');

        const waiting = await pending(focalP);
        refused(
          await cancelRemainder(holder.token, { id: waiting.id, version: 99 }),
          422,
          'ADMINISTRATION_INVALID_TRANSITION',
          ['status:pendingApproval'],
        );
        refused(
          await cancelRemainder(holder.token, { id: pr.id, version: 99 }),
          409,
          'STALE_DOCUMENT',
        );
        // Nothing ordered yet: it is the cancel that ends it.
        refused(await cancelRemainder(holder.token, pr), 422, BLOCKED, ['lines:nothingOrdered']);

        await claim(of(pr, 8));
        const ordered = await detailOf(holder.token, pr.id);
        const lineId = pr.lines[0]?.lineId;
        const over = await cancelRemainder(holder.token, ordered, {
          lines: [
            { lineId, qty: 3 },
            { lineId: String(new Types.ObjectId()), qty: 1 },
            { lineId, qty: 1 },
          ],
        });
        refused(over, 422, BLOCKED, [
          'lines.0.qty:qtyTooLarge',
          'lines.1.lineId:unknownLine',
          'lines.2.lineId:duplicateLine',
        ]);
        expect(openSaid(over)).toBe('2');
        for (const body of [{ reason: ' ' }, { reason: undefined }, { lines: [] }]) {
          refused(await cancelRemainder(holder.token, ordered, body), 400, 'VALIDATION_FAILED');
        }
        expect(await progress(pr)).toMatchObject({
          lines: [
            [8, 0],
            [0, 0],
          ],
          version: ordered.version,
        });
      });

      it('a cancel key that finds the request and does not cover its Unit: listed out of reach, and 403', async () => {
        // An `own` grant finds what its holder raised, and is no authority over the department.
        const owner = await requester('p43-own-cancel', 'department', {
          branchId: world.branchAId,
          departmentId: at.copyId,
        });
        owner.token = await grant(owner, [CANCEL], 'own');
        const pr = await decided(rung.token, await pending(owner));
        await claim(of(pr, 1));
        const seen = await detailOf(owner.token, pr.id);
        expect(actsOf(seen)).toEqual([`cancelRemainder:${CANCEL}:outOfReach`]);
        // Before its version is looked at (P4 plan §4.2).
        for (const version of [seen.version, 99]) {
          refused(await cancelRemainder(owner.token, { id: pr.id, version }), 403, 'FORBIDDEN');
        }
        expect(await progress(pr)).toMatchObject({ version: seen.version });
      });

      it('a holder who may not open the request is answered 204, with no body', async () => {
        const pr = await approved();
        await claim(of(pr, 6));
        const res = await cancelRemainder(blind.token, { id: pr.id, version: pr.version + 1 });
        expect(res.status, JSON.stringify(res.body)).toBe(204);
        expect(res.body).toEqual({});
        expect(await progress(pr)).toMatchObject({ orderStatus: 'fullyOrdered' });
      });

      it('two at once: the second is 409 while something is still open, and 422 · nothingOpen once nothing is', async () => {
        const pr = await approved();
        await claim(of(pr, 6));
        const seen = { id: pr.id, version: pr.version + 1 };
        const some = { lines: [{ lineId: pr.lines[0]?.lineId, qty: 1 }] };
        setAdministrationHookForTests('purchaseRequest.cancelRemainder.beforeWrite', async () => {
          const res = await cancelRemainder(holder.token, seen, some);
          expect(res.status, JSON.stringify(res.body)).toBe(200);
        });
        refused(await cancelRemainder(holder.token, seen, some), 409, 'STALE_DOCUMENT');
        expect(await progress(pr)).toMatchObject({
          lines: [
            [6, 1],
            [0, 0],
          ],
        });

        const again = await detailOf(holder.token, pr.id);
        setAdministrationHookForTests('purchaseRequest.cancelRemainder.beforeWrite', async () => {
          const res = await cancelRemainder(holder.token, again);
          expect(res.status, JSON.stringify(res.body)).toBe(200);
        });
        refused(await cancelRemainder(holder.token, again), 422, BLOCKED, ['lines:nothingOpen']);
        expect(await progress(pr)).toMatchObject({
          lines: [
            [6, 4],
            [0, 4],
          ],
        });
      });

      it('an order that claims first: what it took is not cancelled under it', async () => {
        const pr = await approved();
        await claim(of(pr, 6));
        const seen = await detailOf(holder.token, pr.id);
        const four = { lines: [{ lineId: pr.lines[0]?.lineId, qty: 4 }] };
        setAdministrationHookForTests('purchaseRequest.cancelRemainder.beforeWrite', async () => {
          await claim(of(pr, 3));
        });
        const res = await cancelRemainder(holder.token, seen, four);
        refused(res, 422, BLOCKED, ['lines.0.qty:qtyTooLarge']);
        expect(openSaid(res)).toBe('1');
        // Naming no line, the caller asked for whatever is left; it moved, so they look again.
        const later = await detailOf(holder.token, pr.id);
        setAdministrationHookForTests('purchaseRequest.cancelRemainder.beforeWrite', async () => {
          await claim(of(pr, 1, 1));
        });
        refused(await cancelRemainder(holder.token, later), 409, 'STALE_DOCUMENT');
        expect(await progress(pr)).toMatchObject({
          lines: [
            [9, 0],
            [1, 0],
          ],
        });
        // A cancel that lands first leaves the order nothing to claim.
        const now = await detailOf(holder.token, pr.id);
        expect((await cancelRemainder(holder.token, now)).status).toBe(200);
        await expect(claim(of(pr, 1))).rejects.toBeInstanceOf(PurchaseRequestClaimMissed);
      });

      it('a request that ended meanwhile is answered by its status, before what its lines have left', async () => {
        const pr = await approved();
        await claim(of(pr, 6));
        const seen = await detailOf(holder.token, pr.id);
        // The last order of it gives back, and the whole request is then cancelled.
        setAdministrationHookForTests('purchaseRequest.cancelRemainder.beforeWrite', async () => {
          await giveBack(of(pr, 6));
          const free = await detailOf(holder.token, pr.id);
          const res = await as(holder.token).post(`/purchase-requests/${pr.id}/cancel`, {
            version: free.version,
            reason: 'لم يعد مطلوبًا',
          });
          expect(res.status, JSON.stringify(res.body)).toBe(200);
        });
        refused(
          await cancelRemainder(holder.token, seen),
          422,
          'ADMINISTRATION_INVALID_TRANSITION',
          ['status:cancelled'],
        );
      });
    });

    it('the register and its summary read by how far each request is ordered', async () => {
      const [none, some, all] = [await approved(), await approved(), await approved()];
      await claim(of(some, 1));
      await claim(of(all, 10), of(all, 4, 1));
      const mine = `&requesterUserId=${focalP.id}&search=`;
      const ours = async (orderStatus: string) => {
        const found = await listed(holder.token, `${mine}&orderStatus=${orderStatus}`);
        return [none, some, all].filter((pr) => found.includes(pr.id)).map((pr) => pr.id);
      };
      expect(await ours('notOrdered')).toEqual([none.id]);
      expect(await ours('partiallyOrdered')).toEqual([some.id]);
      expect(await ours('partiallyOrdered,fullyOrdered')).toEqual([some.id, all.id]);
      for (const orderStatus of ['notOrdered', 'partiallyOrdered,fullyOrdered']) {
        const filters = `requesterUserId=${focalP.id}&orderStatus=${orderStatus}`;
        const register = await as(holder.token).get(`/purchase-requests?pageSize=1&${filters}`);
        const summary = await as(holder.token).get(`/purchase-requests/summary?${filters}`);
        expect(summary.status, JSON.stringify(summary.body)).toBe(200);
        expect(data<AdministrationPurchaseRequestSummaryDto>(summary).total).toBe(
          (register.body as { meta: { totalItems: number } }).meta.totalItems,
        );
      }
      refused(
        await as(holder.token).get('/purchase-requests?orderStatus=ordered'),
        400,
        'VALIDATION_FAILED',
      );
    });
  });

  describe('nobody left to decide it (P2 plan §8.6; PRQ-2 (b), PRQ-4)', () => {
    it('a later rung held only by the requester passes submission; after rung 0 the request waits, and the stuck notice goes out (spec 15)', async () => {
      const at = await place(world.branchAId);
      await writeChain(at.catalogId, world.branchAId, [unitRung, departmentRung]);
      const focalS = await requester('stuck-a1-focal', 'department', {
        branchId: world.branchAId,
        departmentId: at.copyId,
      });
      // The company department's rung, everywhere: the requester alone holds it.
      focalS.token = await grant(focalS, [APPROVE], 'department', {
        departmentCatalogId: at.catalogId,
        allBranches: true,
      });
      // And the override with `.view` organization-wide, so only pair A1 keeps them off the stuck
      // notice (the owner's answer of 2026-11-29): they may neither decide nor return it.
      focalS.token = await grant(focalS, [OVERRIDE, VIEW], 'organization');
      const rung = await onUnit('pr4-stuck-a1-unit', world.branchAId, at);
      const sent = await pending(focalS);
      const after = await decided(rung.token, sent);
      expect(after.status).toBe('pendingApproval');
      // The chain is pending to the engine — its live rung is staffed — but by pair A1 alone.
      expect(after.approvalTrail?.currentStep).toBe(1);
      expect(await told(AdministrationTemplates.PurchaseRequestAwaitingDecision, sent.id)).toEqual([
        rung.id,
      ]);
      // A department rung is left, so the organization's override holders who can open it hear,
      // less the requester, who holds both keys there.
      const stuck = await told(AdministrationTemplates.PurchaseRequestStuck, sent.id);
      expect(stuck).toEqual(expect.arrayContaining([overrider.id, overrider2.id, world.adminId]));
      expect(stuck).not.toContain(focalS.id);
    });

    it('a department rung nobody holds after rung 0: the request waits; the organization’s override holders who read it are told, and an organization override decides it', async () => {
      const at = await place(world.branchAId);
      await writeChain(at.catalogId, world.branchAId, [unitRung, departmentRung]);
      const focalE = await requester('empty-focal', 'department', {
        branchId: world.branchAId,
        departmentId: at.copyId,
      });
      const rung = await onUnit('pr4-empty-unit', world.branchAId, at);
      const branchOverride = await world.person('pr4-empty-branch-ov', [], 'own', {
        branchId: world.branchAId,
      });
      branchOverride.token = await grant(branchOverride, [OVERRIDE, VIEW], 'branch');
      const blind = await world.person('pr4-empty-blind-ov', [OVERRIDE], 'organization');

      const after = await decided(rung.token, await pending(focalE));
      expect(after.status).toBe('pendingApproval');
      // Unstaffed: the rung to decide is the empty one, which only an override settles.
      expect(after.approvalTrail?.currentStep).toBe(1);
      const stuck = await told(AdministrationTemplates.PurchaseRequestStuck, after.id);
      expect(stuck).toEqual(expect.arrayContaining([overrider.id, world.adminId]));
      // A branch's override reaches no department rung; an override with no read key cannot open it.
      expect(stuck).not.toContain(branchOverride.id);
      expect(stuck).not.toContain(blind.id);
      expect(stuck.length, 'one notice each').toBe(new Set(stuck).size);

      const settled = await decided(overrider.token, after);
      expect(settled.status).toBe('approved');
      expect((await stored(after.id))?.approvalSteps[1]).toMatchObject({
        stepIndex: 1,
        deciderUserId: new Types.ObjectId(overrider.id),
        overriddenWith: OVERRIDE,
      });
      expect((await decisionRows(after.id))[1]?.changes).toEqual(
        expect.arrayContaining([{ field: 'overriddenWith', old: null, new: OVERRIDE }]),
      );
    });

    it('an override within reach returns a stuck request; one who cannot open it acts, and is answered with no record', async () => {
      const at = await place(world.branchAId);
      await writeChain(at.catalogId, world.branchAId, [unitRung, departmentRung]);
      const focalO = await requester('stuck-return-focal', 'department', {
        branchId: world.branchAId,
        departmentId: at.copyId,
      });
      const rung = await onUnit('pr4-stuck-return-unit', world.branchAId, at);

      const first = await decided(rung.token, await pending(focalO));
      const res = await returnOf(overrider.token, first);
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      expect(data<AdministrationPurchaseRequestDetailDto>(res)).toMatchObject({
        status: 'draft',
        returnedByUserId: overrider.id,
        approvalTrail: null,
      });
      expect((await stored(first.id))?.approvalRounds).toEqual([
        expect.objectContaining({ round: 1, endedBy: 'returned' }),
      ]);

      // `approval.override` alone (design §13.4 note ³): each act is written, and its answer is
      // 204 with no body, since the reader may not open what they acted on.
      const blind = await world.person('pr4-stuck-return-blind', [OVERRIDE], 'organization');
      const second = await decided(rung.token, await pending(focalO));
      const sentBack = await returnOf(blind.token, second);
      expect(sentBack.status, JSON.stringify(sentBack.body)).toBe(204);
      expect(sentBack.body).toEqual({});
      expect(await stored(second.id)).toMatchObject({
        status: 'draft',
        returnedByUserId: new Types.ObjectId(blind.id),
      });
      const third = await decided(rung.token, await pending(focalO));
      const settled = await decide(blind.token, third);
      expect(settled.status, JSON.stringify(settled.body)).toBe(204);
      expect(settled.body).toEqual({});
      expect((await stored(third.id))?.status).toBe('approved');
      refused(await as(blind.token).get(`/purchase-requests/${third.id}`), 403, 'FORBIDDEN');
    });

    it('the last two rungs empty: one override settles the first and is 403 · B1 on the second, which another settles', async () => {
      const at = await place(world.branchAId);
      await writeChain(at.catalogId, world.branchAId, [unitRung, departmentRung, branchRung]);
      const focalT = await requester('two-empty-focal', 'department', {
        branchId: world.branchAId,
        departmentId: at.copyId,
      });
      const rung = await onUnit('pr4-two-empty-unit', world.branchAId, at);
      const branchOverride = await world.person('pr4-two-empty-branch-ov', [], 'own', {
        branchId: world.branchAId,
      });
      branchOverride.token = await grant(branchOverride, [OVERRIDE, VIEW], 'branch');

      const after = await decided(rung.token, await pending(focalT));
      const once = await decided(overrider.token, after);
      expect(once).toMatchObject({ status: 'pendingApproval', approvalTrail: { currentStep: 2 } });
      // Only a branch rung is left now: the branch's audience hears, its override holder included.
      const stops = await told(AdministrationTemplates.PurchaseRequestStuck, after.id);
      expect(stops).toEqual(expect.arrayContaining([branchOverride.id]));
      // One notice per stop: the key carries the rung it stopped at, so a second stop the same day
      // is told again to whoever reads both audiences.
      expect(stops.filter((id) => id === overrider2.id)).toHaveLength(2);
      // Pair B1 is not left out (the owner's answer of 2026-11-29): the override holder who settled
      // the first empty rung is told of the second, where they may still return the request.
      expect(stops.filter((id) => id === overrider.id)).toHaveLength(2);
      refused(await decide(overrider.token, once), 403, 'ADMINISTRATION_SEPARATION_OF_DUTIES', [
        'actor:B1',
      ]);
      const done = await decided(overrider2.token, once);
      expect(done.status).toBe('approved');
      expect(
        (await stored(after.id))?.approvalSteps.map((e) => [e.stepIndex, e.overriddenWith]),
      ).toEqual([
        [0, null],
        [1, OVERRIDE],
        [2, OVERRIDE],
      ]);
    });

    it('`.approve` on a unit rung of branch A and an organization override find and decide a stuck request of branch B', async () => {
      const there = await place(world.branchBId);
      await writeChain(there.catalogId, world.branchBId, [unitRung, departmentRung]);
      const focalOther = await requester('cross-focal', 'department', {
        branchId: world.branchBId,
        departmentId: there.copyId,
      });
      const rungB = await onUnit('pr4-cross-unit-b', world.branchBId, there);
      const stuck = await decided(rungB.token, await pending(focalOther));

      // An override held over branch A alone, `.view` beside it: branch B's request is not theirs
      // to find, by the override's own scope.
      const branchOnly = await world.person('pr4-cross-branch-ov', [], 'own', {
        branchId: world.branchAId,
      });
      branchOnly.token = await grant(branchOnly, [OVERRIDE, VIEW], 'branch');
      refused(await decide(branchOnly.token, stuck), 404, 'NOT_FOUND');
      refused(await returnOf(branchOnly.token, stuck), 404, 'NOT_FOUND');

      const here = await place(world.branchAId);
      const caller = await onUnit('pr4-cross-caller', world.branchAId, here);
      caller.token = await grant(caller, [OVERRIDE], 'organization');
      // Neither read key's scope reaches branch B, so the decision answers no record (§8.6).
      const done = await decide(caller.token, stuck);
      expect(done.status, JSON.stringify(done.body)).toBe(204);
      expect(await stored(stuck.id)).toMatchObject({ status: 'approved' });
      expect((await stored(stuck.id))?.approvalSteps[1]?.overriddenWith).toBe(OVERRIDE);
      refused(await as(caller.token).get(`/purchase-requests/${stuck.id}`), 404, 'NOT_FOUND');
    });
  });

  // P2.7 — the daily sweep (P2 plan §11.2), here for the chains and people above. It is run as the
  // scheduler runs it, through the platform's run-now route, so the task the manifest declares is
  // the one exercised; it reads every waiting request of the suite, which only its own cases'
  // notices are asserted of.
  describe('the daily sweep (P2.7; P2 plan §11.2)', () => {
    const TASK = 'administration.purchaseRequestApprovals';
    const DAY = 24 * 60 * 60 * 1000;
    const sweep = async (): Promise<void> => {
      const res = await request(world.app)
        .post(`/api/v1/platform/scheduled-tasks/${TASK}/run`)
        .set('Authorization', `Bearer ${world.adminToken}`);
      expect(res.status, JSON.stringify(res.body)).toBe(204);
    };
    /** Each notice of one template about one request: who, and under which key. */
    const keyed = async (template: string, requestId: string) =>
      (
        await NotificationModel.find({ templateKey: template, 'entityRef.entityId': requestId })
          .lean()
          .exec()
      ).map((notice) => ({ to: String(notice.recipientUserId), key: notice.idempotencyKey }));

    it('is declared to the scheduler as the manifest writes it', async () => {
      const res = await request(world.app)
        .get('/api/v1/platform/scheduled-tasks')
        .set('Authorization', `Bearer ${world.adminToken}`);
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      expect(data<{ key: string }[]>(res).find((task) => task.key === TASK)).toMatchObject({
        cron: '0 6 * * *',
        ownerService: 'administration',
        status: 'active',
      });
    });

    it('reads the waiting requests by `_id`, unscoped, a page after the cursor', async () => {
      // Three waiting requests of its own, so the case reads some whatever ran before it.
      const planted: string[] = [];
      for (let i = 0; i < 3; i += 1) {
        const doc = await draft(focal);
        await plant(doc.id, {
          status: 'pendingApproval',
          number: formatAdministrationNumber('purchaseRequest', 2023, 901 + i),
        });
        planted.push(doc.id);
      }
      // One P2.5 cancelled from its chain: no longer waiting, so never read.
      const ended = await draft(focal);
      await plant(ended.id, {
        status: 'cancelled',
        number: formatAdministrationNumber('purchaseRequest', 2023, 904),
      });
      /** A page after `lastId` as the collection holds it, read straight. */
      const expected = async (lastId: Types.ObjectId | null): Promise<string[]> =>
        (
          await AdministrationPurchaseRequestModel.find({
            status: 'pendingApproval',
            isDeleted: false,
            ...(lastId === null ? {} : { _id: { $gt: lastId } }),
          })
            .sort({ _id: 1 })
            .limit(100)
            .lean()
            .exec()
        ).map((doc) => String(doc._id));
      // Every page to the end, each from the last one's cursor; and one after the first request.
      const read: string[] = [];
      let lastId: Types.ObjectId | null = null;
      for (;;) {
        const page = await administrationPurchaseRequestRepository.pendingApprovalAfter(lastId);
        const ids = page.map((doc) => String(doc._id));
        expect(ids).toEqual(await expected(lastId));
        read.push(...ids);
        if (page.length < 100) break;
        lastId = page.at(-1)?._id ?? null;
      }
      expect(read).toEqual([...read].sort());
      expect(new Set(read).size).toBe(read.length);
      expect(read.filter((id) => planted.includes(id))).toEqual(planted);
      expect(read).not.toContain(ended.id);
      const first = new Types.ObjectId(read[0]);
      const next = await administrationPurchaseRequestRepository.pendingApprovalAfter(first);
      expect(next.map((doc) => String(doc._id))).toEqual(await expected(first));
    });

    it('reminds each eligible approver once on a later Cairo day — none the same day, nothing twice on a rerun — and the next rung’s once its wait crosses a day', async () => {
      const at = await place(world.branchAId);
      await writeChain(at.catalogId, world.branchAId, [unitRung, companyRung]);
      const focalR = await requester('sweep-focal', 'department', {
        branchId: world.branchAId,
        departmentId: at.copyId,
      });
      // The requester holds the company rung's key too: pair A1 keeps them off its reminders.
      focalR.token = await grant(focalR, [APPROVE], 'organization');
      const rung = await onUnit('pr7-sweep-unit', world.branchAId, at);
      const sent = await pending(focalR);
      const today = cairoYmd(new Date());
      const reminded = () => keyed(AdministrationTemplates.PurchaseRequestReminder, sent.id);

      // Submitted today: the awaiting-decision notice is today's word, so no reminder.
      await sweep();
      expect(await reminded()).toEqual([]);

      // The wait began two days ago: rung 0's eligible approver is reminded, once, and a rerun
      // that day sends nothing more.
      await plant(sent.id, { submittedAt: new Date(Date.now() - 2 * DAY) });
      await sweep();
      await sweep();
      expect(await reminded()).toEqual([
        {
          to: rung.id,
          key: `${AdministrationTemplates.PurchaseRequestReminder}:${sent.id}:0:${today}`,
        },
      ]);

      // Rung 0 decides today: rung 1 began waiting today, and is not reminded yet.
      const moved = await decided(rung.token, { ...sent, version: sent.version });
      expect(moved.status).toBe('pendingApproval');
      await sweep();
      expect(await reminded()).toHaveLength(1);

      // Once that decision is two days old, rung 1's eligible approvers are reminded, each once,
      // under its own rung — never the requester (A1) nor rung 0's decider (B1), who now holds
      // rung 1's key too, so only the pair keeps them off it.
      await grant(rung, [APPROVE], 'organization');
      await AdministrationPurchaseRequestModel.collection.updateOne(
        { _id: new Types.ObjectId(sent.id) },
        { $set: { 'approvalSteps.0.decidedAt': new Date(Date.now() - 2 * DAY) } },
      );
      await sweep();
      await sweep();
      const second = (await reminded()).filter((notice) => notice.key?.includes(':1:'));
      const recipients = second.map((notice) => notice.to);
      expect(recipients).toEqual(expect.arrayContaining([companyApprover.id, world.adminId]));
      expect(recipients).not.toContain(focalR.id);
      expect(recipients).not.toContain(rung.id);
      expect(new Set(recipients).size).toBe(recipients.length);
      expect(new Set(second.map((notice) => notice.key))).toEqual(
        new Set([`${AdministrationTemplates.PurchaseRequestReminder}:${sent.id}:1:${today}`]),
      );
      // Nothing written by the sweep: the request is as the decision left it.
      expect((await stored(sent.id))?.__v).toBe(moved.version);
    });

    it('reports a stuck request once a day, to the stuck notice’s audience — not again after the decision’s that day, nor on a rerun', async () => {
      const at = await place(world.branchAId);
      await writeChain(at.catalogId, world.branchAId, [unitRung, departmentRung]);
      const focalK = await requester('sweep-stuck-focal', 'department', {
        branchId: world.branchAId,
        departmentId: at.copyId,
      });
      const rung = await onUnit('pr7-sweep-stuck-unit', world.branchAId, at);
      const stuck = await decided(rung.token, await pending(focalK));
      expect(stuck.status).toBe('pendingApproval');
      const key = `${AdministrationTemplates.PurchaseRequestStuck}:${stuck.id}:1:${cairoYmd(new Date())}`;
      const reported = () => keyed(AdministrationTemplates.PurchaseRequestStuck, stuck.id);
      const byDecision = await reported();
      expect(byDecision.map((notice) => notice.to)).toEqual(
        expect.arrayContaining([overrider.id, overrider2.id, world.adminId]),
      );
      expect(byDecision.every((notice) => notice.key === key)).toBe(true);

      // The decision told them today, under the sweep's own key: the sweep adds nothing.
      await sweep();
      expect(await reported()).toHaveLength(byDecision.length);

      // As if that notice were an earlier day's: today's run reports the stop again, to the same
      // audience, once each, and a rerun adds nothing.
      await NotificationModel.deleteMany({
        templateKey: AdministrationTemplates.PurchaseRequestStuck,
        'entityRef.entityId': stuck.id,
      });
      await sweep();
      await sweep();
      const bySweep = await reported();
      expect(bySweep.map((notice) => notice.to).sort()).toEqual(
        byDecision.map((notice) => notice.to).sort(),
      );
      expect(bySweep.every((notice) => notice.key === key)).toBe(true);
      expect(await told(AdministrationTemplates.PurchaseRequestReminder, stuck.id)).toEqual([]);
      expect((await stored(stuck.id))?.__v).toBe(stuck.version);
    });
  });

  describe('the awaiting-decision list (P2 plan §4.1)', () => {
    it('lists every pending request the caller’s `.approve` reaches, oldest submission first — a settled rung’s holder’s too — and none outside it', async () => {
      const at = await place(world.branchAId);
      await writeChain(at.catalogId, world.branchAId, [unitRung, companyRung]);
      const focalQ = await requester('queue-focal', 'department', {
        branchId: world.branchAId,
        departmentId: at.copyId,
      });
      const rung = await onUnit('pr4-queue-unit', world.branchAId, at);
      const submit = async (pr: { id: string; version: number }) => {
        const res = await as(focalQ.token).post(`/purchase-requests/${pr.id}/submit`, {
          version: pr.version,
        });
        expect(res.status, JSON.stringify(res.body)).toBe(200);
      };
      // The order is the latest submission's: not the making's (made first, sent after `middle`),
      // not the number's (`older`, returned and sent again, keeps the lowest), and no decision
      // since moves a request in it.
      const madeFirst = await draft(focalQ);
      const older = await pending(focalQ);
      const middle = await pending(focalQ);
      await submit(madeFirst);
      const back = await returnOf(rung.token, older);
      expect(back.status, JSON.stringify(back.body)).toBe(200);
      await submit(data<AdministrationPurchaseRequestDetailDto>(back));
      await draft(focalQ);
      // Rung 0 of the middle one is the reader's, and settled: it still waits, on rung 1.
      await decided(rung.token, middle);
      const elsewhere = await place(world.branchAId);
      await writeChain(elsewhere.catalogId, world.branchAId, [unitRung]);
      await onUnit('pr4-queue-other-unit', world.branchAId, elsewhere);
      await pending(
        await requester('queue-other', 'department', {
          branchId: world.branchAId,
          departmentId: elsewhere.copyId,
        }),
      );

      const res = await as(rung.token).get('/purchase-requests/awaiting-decision?pageSize=100');
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      expect(data<AdministrationPurchaseRequestDto[]>(res).map((r) => r.id)).toEqual([
        middle.id,
        madeFirst.id,
        older.id,
      ]);
      const page = await as(rung.token).get('/purchase-requests/awaiting-decision?pageSize=1');
      expect(data<AdministrationPurchaseRequestDto[]>(page).map((r) => r.id)).toEqual([middle.id]);
      expect((page.body as { meta: { totalItems: number } }).meta.totalItems).toBe(3);
      // Paging only; and a reader with no approve key is refused at the gate.
      expect(
        (await as(rung.token).get('/purchase-requests/awaiting-decision?status=draft')).status,
      ).toBe(400);
      refused(await as(focalQ.token).get('/purchase-requests/awaiting-decision'), 403, 'FORBIDDEN');
    });
  });

  describe('the awaiting-sourcing queue and its lines (P3.1; P3 plan §7.7)', () => {
    let atA: { catalogId: string; copyId: string };
    let atA2: { catalogId: string; copyId: string };
    let focalS: Requester;
    /** The seeded procurement officer at organization scope: the queue's reader (P3Q-2). */
    let officer: { id: string; email: string; token: string };
    let manager: { id: string; email: string; token: string };
    /** Approved through its chain, with a cut; the latest approval of the four. */
    let cut: AdministrationPurchaseRequestDetailDto;
    /** Approved first: one line partly cut and partly ordered, one ordered in full, one cut away. */
    let part: AdministrationPurchaseRequestDetailDto;
    /** Two approved at one instant, in branch A's other copy, and one between them and `cut` in B. */
    let twinOne: AdministrationPurchaseRequestDetailDto;
    let twinTwo: AdministrationPurchaseRequestDetailDto;
    let inB: AdministrationPurchaseRequestDetailDto;
    /** One of `focalS`'s in every state the queue leaves out. */
    const left: Record<string, string> = {};

    /** The queue as one reader sees it, every row a case needs on one page. */
    const queue = async (
      token: string,
      activeBranchId?: string,
    ): Promise<AdministrationPurchaseRequestAwaitingSourcingDto[]> => {
      const res = await as(token, activeBranchId).get(
        '/purchase-requests/awaiting-sourcing?pageSize=100',
      );
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      return data<AdministrationPurchaseRequestAwaitingSourcingDto[]>(res);
    };
    /** Which of this block's requests a page names, in its order: other cases approve some too. */
    const ours = (rows: { id: string }[]): string[] => {
      const ids = [cut, part, twinOne, twinTwo, inB].map((pr) => pr.id);
      return rows.map((row) => row.id).filter((id) => ids.includes(id));
    };
    const lineOf = (pr: AdministrationPurchaseRequestDetailDto, i = 0) => ({
      purchaseRequestId: pr.id,
      prLineId: pr.lines[i]?.lineId ?? '',
    });
    /** A caller of the read as the RFQ feature will hand them on. */
    const reader = (over: Partial<AuthContext> = {}): AuthContext => ({
      userId: officer.id,
      sessionId: 'p3.1',
      branchId: null,
      departmentId: null,
      sectionId: null,
      locale: 'ar',
      permissions: { [VIEW]: 'organization' },
      permissionVersion: 1,
      isPrivileged: false,
      ...over,
    });

    beforeAll(async () => {
      atA = await place(world.branchAId);
      atA2 = await place(world.branchAId);
      const atB = await place(world.branchBId);
      await writeChain(atA.catalogId, world.branchAId, [unitRung]);
      const focalAt = (who: string, branchId: string, departmentId: string) =>
        requester(who, 'department', { branchId, departmentId });
      focalS = await focalAt('sourcing-a', world.branchAId, atA.copyId);
      const focalS2 = await focalAt('sourcing-a2', world.branchAId, atA2.copyId);
      const focalSB = await focalAt('sourcing-b', world.branchBId, atB.copyId);
      const rung = await onUnit('p31-unit', world.branchAId, atA);
      const procurement = async (who: string, key: string) => {
        const signed = await world.person(who, [], 'own');
        const bundle = await RoleModel.findOne({ key }).lean().exec();
        await rbacService.ensureAssignment(signed.id, String(bundle?._id), 'organization');
        return { ...signed, token: await world.login(signed.email) };
      };
      officer = await procurement('p31-officer', 'administration-procurement-officer');
      manager = await procurement('p31-manager', 'administration-procurement-manager');

      const approvedAs = async (
        who: Requester,
        lines: Record<string, unknown>[],
        set: Record<string, unknown>,
      ): Promise<AdministrationPurchaseRequestDetailDto> => {
        const pr = await draft(who, { lines });
        await plant(pr.id, { status: 'approved', ...set });
        return pr;
      };
      // Made in another order than they are approved in, so neither the making's order nor the
      // number's passes for the approval's.
      const sent = await pending(focalS);
      cut = await decided(rung.token, sent, {
        decision: 'approved',
        cuts: [{ lineId: sent.lines[0]?.lineId, qty: 2 }],
      });
      expect(cut.status).toBe('approved');
      const twins = { approvedAt: new Date('2026-03-02T08:00:00.000Z') };
      twinOne = await approvedAs(focalS2, [line(paper)], { ...twins, number: 'PR-2025-000403' });
      twinTwo = await approvedAs(focalS2, [line(paper)], { ...twins, number: 'PR-2025-000402' });
      inB = await approvedAs(focalSB, [line(pens, 7)], {
        approvedAt: new Date('2026-03-03T08:00:00.000Z'),
        number: 'PR-2025-000401',
      });
      part = await approvedAs(
        focalS2,
        [line(paper, 10, 'مقاس A4'), line(pens, 4), line(paper, 6, 'مقاس A3')],
        {
          approvedAt: new Date('2026-03-01T08:00:00.000Z'),
          number: 'PR-2025-000404',
          neededBy: new Date('2026-04-15T00:00:00.000Z'),
          orderStatus: 'partiallyOrdered',
          'lines.0.orderedQty': 4,
          'lines.0.cancelledQty': 1,
          'lines.1.orderedQty': 4,
          'lines.2.cancelledQty': 6,
        },
      );
      // What the queue leaves out: every status but the approved one, and an approved request
      // whose every line is ordered.
      left.draft = (await draft(focalS)).id;
      left.pendingApproval = (await pending(focalS)).id;
      for (const status of ['rejected', 'cancelled', 'closed']) {
        const pr = await draft(focalS);
        await plant(pr.id, { status, approvedAt: new Date('2026-03-01T09:00:00.000Z') });
        left[status] = pr.id;
      }
      left.fullyOrdered = (
        await approvedAs(focalS, [line(paper, 2)], {
          approvedAt: new Date('2026-03-01T09:00:00.000Z'),
          orderStatus: 'fullyOrdered',
          'lines.0.orderedQty': 2,
        })
      ).id;
    });

    it('lists the approved requests with something still to buy, oldest approval first, two of one instant in the order they were made', async () => {
      const rows = await queue(officer.token);
      expect(ours(rows)).toEqual([part.id, twinOne.id, twinTwo.id, inB.id, cut.id]);
      const listedIds = rows.map((row) => row.id);
      for (const [state, id] of Object.entries(left)) expect(listedIds, state).not.toContain(id);
    });

    it('a row names its request and its lines still to buy, each at what is left of it', async () => {
      const rows = await queue(officer.token);
      const branch = await BranchModel.findById(world.branchAId).lean().exec();
      const copy = await DepartmentModel.findById(atA2.copyId).lean().exec();
      expect(rows.find((row) => row.id === part.id)).toEqual({
        id: part.id,
        number: 'PR-2025-000404',
        branchId: world.branchAId,
        branchName: { ar: branch?.name.ar, en: branch?.name.en },
        departmentId: atA2.copyId,
        departmentName: { ar: copy?.name.ar, en: copy?.name.en },
        requesterUserId: part.requesterUserId,
        requesterName: 'موظف sourcing-a2',
        neededBy: '2026-04-15',
        // 10 asked for, 1 cut, 4 ordered. The line ordered in full and the one cut away are gone.
        lines: [
          {
            lineId: part.lines[0]?.lineId,
            itemId: paper.id,
            itemCode: paper.code,
            itemName: paper.name,
            unitId: unitA.id,
            unitName: unitA.name,
            notes: 'مقاس A4',
            sourceableQty: 5,
            // No RFQ cites it; the hint with one is the RFQ suite's (P3.2).
            rfqs: [],
          },
        ],
      });
      // An approver's cut, made on the chain: 5 asked for, 2 cut.
      expect(
        rows.find((row) => row.id === cut.id)?.lines.map((l) => [l.itemId, l.sourceableQty]),
      ).toEqual([
        [paper.id, 3],
        [pens.id, 3],
      ]);
    });

    it('pages by request, 50 unless asked otherwise, and takes nothing but the page: 400', async () => {
      // The other copy's focal point reads its three requests alone, so the pages are exact.
      const own = await world.person('p31-copy', [VIEW], 'department', {
        branchId: world.branchAId,
        departmentId: atA2.copyId,
      });
      const paged = async (query: string) => {
        const res = await as(own.token).get(`/purchase-requests/awaiting-sourcing${query}`);
        expect(res.status, JSON.stringify(res.body)).toBe(200);
        return {
          ids: data<AdministrationPurchaseRequestAwaitingSourcingDto[]>(res).map((row) => row.id),
          meta: (res.body as { meta: Record<string, number> }).meta,
        };
      };
      expect(await paged('')).toEqual({
        ids: [part.id, twinOne.id, twinTwo.id],
        meta: { page: 1, pageSize: 50, totalItems: 3, totalPages: 1 },
      });
      expect(await paged('?page=2&pageSize=2')).toEqual({
        ids: [twinTwo.id],
        meta: { page: 2, pageSize: 2, totalItems: 3, totalPages: 2 },
      });
      for (const query of ['pageSize=101', 'page=0', 'status=approved', 'sortBy=number']) {
        refused(
          await as(own.token).get(`/purchase-requests/awaiting-sourcing?${query}`),
          400,
          'VALIDATION_FAILED',
        );
      }
    });

    it('reads within `.view`’s scope, as the top bar narrows it; `.approve` alone, or no key of the module, is 403', async () => {
      expect(ours(await queue(focalS.token))).toEqual([cut.id]);
      const inBranchB = await queue(officer.token, world.branchBId);
      expect(ours(inBranchB)).toEqual([inB.id]);
      expect(new Set(inBranchB.map((row) => row.branchId))).toEqual(new Set([world.branchBId]));
      const section = await world.person('p31-section', [VIEW], 'section', {
        branchId: world.branchAId,
        departmentId: atA2.copyId,
      });
      expect(await queue(section.token)).toEqual([]);

      const approver = await world.person('p31-approver', [APPROVE], 'organization');
      for (const token of [approver.token, world.outsiderToken]) {
        refused(await as(token).get('/purchase-requests/awaiting-sourcing'), 403, 'FORBIDDEN');
      }
      const unsigned = await request(world.app).get(
        '/api/v1/administration/purchase-requests/awaiting-sourcing',
      );
      expect(unsigned.status).toBe(401);
    });

    describe('the read of an RFQ’s sources', () => {
      it('answers each source in its place: its request’s number, item, unit, what is left and whether it may be cited', async () => {
        const [partLine, spent, inOther, ended, noRequest, noLine] = await sourceableLines(
          [
            // Ids compare without regard to case, as the contract takes them.
            {
              purchaseRequestId: part.id.toUpperCase(),
              prLineId: lineOf(part).prLineId.toUpperCase(),
            },
            lineOf(part, 1),
            lineOf(inB),
            {
              purchaseRequestId: left.closed ?? '',
              prLineId: String((await stored(left.closed ?? ''))?.lines[0]?._id),
            },
            { ...lineOf(part), purchaseRequestId: String(new Types.ObjectId()) },
            { ...lineOf(part), prLineId: lineOf(inB).prLineId },
          ],
          reader(),
        );
        expect(partLine).toEqual({
          number: 'PR-2025-000404',
          itemId: paper.id,
          unitId: unitA.id,
          sourceableQty: 5,
          sourceable: true,
          // Who asked, where and since when: what an order says of a need, and shares it by (P4.4).
          requesterName: 'موظف sourcing-a2',
          branchName: { ar: 'فرع أ', en: 'Branch A' },
          approvedAt: (await stored(part.id))?.approvedAt,
        });
        // Ordered in full: its request may still be cited, and nothing of it is left to.
        expect(spent).toMatchObject({ itemId: pens.id, sourceableQty: 0, sourceable: true });
        expect(inOther).toMatchObject({ number: 'PR-2025-000401', sourceableQty: 7 });
        expect(ended).toMatchObject({ sourceable: false });
        // An unknown request, and another request's line, are no source at all.
        expect([noRequest, noLine]).toEqual([null, null]);
        expect(await sourceableLines([], reader())).toEqual([]);
      });

      it('judges a source named anew under the queue’s own scope, and finds none for a caller without `.view`', async () => {
        const sources = [lineOf(cut), lineOf(part), lineOf(inB)];
        const found = async (ctx: AuthContext | null) =>
          (await sourceableLines(sources, ctx)).map((entry) => entry !== null);
        expect(await found(reader())).toEqual([true, true, true]);
        expect(await found(reader({ activeBranchId: world.branchBId }))).toEqual([
          false,
          false,
          true,
        ]);
        expect(
          await found(
            reader({
              branchId: world.branchAId,
              departmentId: atA2.copyId,
              permissions: { [VIEW]: 'department' },
            }),
          ),
        ).toEqual([false, true, false]);
        // The requester of `cut`, holding other keys alone: not even their own request.
        expect(
          await found(reader({ userId: focalS.id, permissions: { [CREATE]: 'organization' } })),
        ).toEqual([false, false, false]);
        // What an RFQ already cites is read again with nobody's scope.
        expect(await found(null)).toEqual([true, true, true]);
      });
    });

    // Last: it ends `cut`.
    it('a request procurement cancels leaves the queue, and its lines may no longer be cited', async () => {
      const res = await as(manager.token).post(`/purchase-requests/${cut.id}/cancel`, {
        version: cut.version,
        reason: 'لم تعد الإدارة بحاجة إليه',
      });
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      expect(ours(await queue(officer.token))).toEqual([part.id, twinOne.id, twinTwo.id, inB.id]);
      expect(await sourceableLines([lineOf(cut)], null)).toEqual([
        expect.objectContaining({ number: cut.number, sourceable: false }),
      ]);
    });
  });
});

// From P2.W1 (P2 plan §12.2, criterion 11): the purchase-request register's row is the whole
// sidebar of a role holding only the seeded department requester bundle — the suppliers suite's
// case, over the seeded catalog and the seeded bundle.
describe('the sidebar (P2.W1)', () => {
  beforeAll(async () => {
    await syncNavigationCatalog();
  });

  it('a role holding only the department requester bundle gets exactly the Purchase requests row', async () => {
    const focalW1 = await world.person('pr-w1-sidebar', [], 'own', {
      branchId: world.branchAId,
      departmentId: deptA1,
    });
    const bundle = await RoleModel.findOne({ key: 'administration-department-requester' })
      .lean()
      .exec();
    expect(bundle?.permissionKeys).toEqual(REQUESTER_KEYS);
    await rbacService.ensureAssignment(focalW1.id, String(bundle?._id), 'department');
    const token = await world.login(focalW1.email);
    const res = await request(world.app)
      .get('/api/v1/platform/me/applications')
      .set('Authorization', `Bearer ${token}`);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const sidebar = data<MyApplicationCategoryDto[]>(res).map((group) => [
      group.name.en,
      [
        ...group.applications.map((a) => a.route),
        ...group.sections.flatMap((section) => section.applications.map((a) => a.route)),
      ],
    ]);
    expect(sidebar).toEqual([['Administrative Affairs', ['/administration/purchase-requests']]]);
  });
});
