// Administrative Affairs' requests for quotation over real HTTP, real RBAC and a real database (P3
// plan §12.2), one file grown by each slice of P3. P3.2: drafts — the create from chosen lines of
// approved purchase requests, its edit, its cancel, the register and the record; the item's unit
// lock; the queue's hint; and the purchase request's cancel, refused while an RFQ holds it.
//
// What a mocked spec cannot see: the RFQ filed on the branch its creator's own employee works in,
// under the top bar's choice; what a source says read from the request it names, within the caller's
// `.view` of purchase requests; scope by real grants — a branch's, a department's that reads its
// branch and writes nothing, `own`, which reads nothing; a write's checks in P3 plan §4.2's order;
// and an edit and a cancel meeting on one draft.
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { Types } from 'mongoose';
import {
  RFQ_HOLDS_PR,
  type AdministrationCatalogItemDto,
  type AdministrationItemCategoryDto,
  type AdministrationItemDto,
  type AdministrationPurchaseRequestAwaitingSourcingDto,
  type AdministrationPurchaseRequestDetailDto,
  type AdministrationRfqDetailDto,
  type AdministrationRfqDto,
  type AdministrationRfqStatus,
  type AdministrationSupplierDetailDto,
  type DataScope,
} from '@ecms/contracts';
import { AuditLogModel } from '../../src/platform/audit/audit.model';
import { rbacService } from '../../src/platform/rbac';
import { RoleModel } from '../../src/platform/rbac/role.model';
import { BranchModel } from '../../src/platform/organization/branches/branch.model';
import { AdministrationPurchaseRequestModel } from '../../src/modules/administration/procurement/purchase-requests/purchase-request.model';
import { AdministrationRfqModel } from '../../src/modules/administration/procurement/rfqs/rfq.model';
import { administrationRfqRepository } from '../../src/modules/administration/procurement/rfqs/rfq.repository';
import {
  administrationApi,
  approvedRequest,
  bootAdministration,
  data,
  plantEmployee,
  refusal,
  stopAdministration,
  type AdministrationWorld,
  type Placement,
} from './helpers/administration-fixtures';

const VIEW = 'administrationRfq.view';
const CREATE = 'administrationRfq.create';
const EDIT = 'administrationRfq.edit';
const PR_VIEW = 'administrationPurchaseRequest.view';
/** What the procurement officer's bundle gives a buyer: the RFQ's three keys, and the queue. */
const BUYER_KEYS = [PR_VIEW, VIEW, CREATE, EDIT];

let world: AdministrationWorld;

let deptA: string;
let deptB: string;
let unit: AdministrationCatalogItemDto;
let box: AdministrationCatalogItemDto;
let category: AdministrationItemCategoryDto;
let paper: AdministrationItemDto;
let pens: AdministrationItemDto;

interface Buyer {
  id: string;
  email: string;
  token: string;
}
/** A holder of the seeded officer bundle, organization-wide, placed in A; and a branch's buyer in B. */
let officer: Buyer;
let buyerB: Buyer;
/** The focal points whose requests the RFQs cite, one per branch. */
let focalA: Buyer;
let focalB: Buyer;

const as = (token: string, activeBranchId?: string) =>
  administrationApi(world.app, token, activeBranchId);

type Answer = Awaited<ReturnType<ReturnType<typeof as>['get']>>;

const refused = (res: Answer, status: number, code: string, details?: string[]): void => {
  expect(res.status, JSON.stringify(res.body)).toBe(status);
  expect(refusal(res).code).toBe(code);
  if (details !== undefined) {
    expect(refusal(res).details?.map((detail) => `${detail.field ?? ''}:${detail.code}`)).toEqual(
      details,
    );
  }
};

let serial = 0;
/** Someone signed in with `keys`, whose own employee works at `employee` — or nobody's, for null. */
const buyer = async (
  who: string,
  keys: string[],
  scope: DataScope,
  placement: Placement,
  employee: { branchId: string; departmentId: string; status?: 'active' | 'exited' } | null = {
    branchId: placement.branchId ?? '',
    departmentId: placement.departmentId ?? '',
  },
): Promise<Buyer> => {
  const signed = await world.person(`rfq-${who}`, keys, scope, placement);
  serial += 1;
  if (employee !== null) {
    await plantEmployee(
      `RFQ-${String(serial).padStart(3, '0')}`,
      `موظف ${String(serial)}`,
      employee.branchId,
      employee.departmentId,
      employee.status ?? 'active',
      signed.id,
    );
  }
  return signed;
};

/** An approved request of A's focal point, or of `who`, with a number of its own. */
const approved = async (
  lines: { itemId: string; qty: number; notes?: string }[] = [{ itemId: paper.id, qty: 10 }],
  who: Buyer = focalA,
  set: Record<string, unknown> = {},
): Promise<AdministrationPurchaseRequestDetailDto> => {
  serial += 1;
  return approvedRequest(world.app, who.token, lines, {
    number: `PR-2025-${String(serial).padStart(6, '0')}`,
    ...set,
  });
};

const source = (pr: AdministrationPurchaseRequestDetailDto, qty = 1, i = 0) => ({
  purchaseRequestId: pr.id,
  prLineId: pr.lines[i]?.lineId ?? '',
  qty,
});

const draft = async (
  who: Buyer,
  body: Record<string, unknown>,
): Promise<AdministrationRfqDetailDto> => {
  const res = await as(who.token).post('/rfqs', body);
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return data<AdministrationRfqDetailDto>(res);
};

/** A draft over one fresh request, for the cases that need no more of it. */
const anyDraft = async (who: Buyer = officer): Promise<AdministrationRfqDetailDto> =>
  draft(who, { lines: [{ sources: [source(await approved(undefined, focalB))] }] });

const edited = async (
  who: Buyer,
  rfq: AdministrationRfqDetailDto,
  body: Record<string, unknown>,
): Promise<AdministrationRfqDetailDto> => {
  const res = await as(who.token).patch(`/rfqs/${rfq.id}`, { version: rfq.version, ...body });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return data<AdministrationRfqDetailDto>(res);
};

const supplier = async (): Promise<AdministrationSupplierDetailDto> => {
  serial += 1;
  const res = await as(world.adminToken).post('/suppliers', {
    name: { ar: `مورد ${String(serial)}`, en: `Supplier ${String(serial)}` },
  });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return data<AdministrationSupplierDetailDto>(res);
};
const retireSupplier = async (named: AdministrationSupplierDetailDto): Promise<void> => {
  const res = await as(world.adminToken).patch(`/suppliers/${named.id}`, {
    isActive: false,
    version: named.version,
  });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
};

const item = async (): Promise<AdministrationItemDto> => {
  serial += 1;
  const res = await as(world.adminToken).post('/items', {
    name: { ar: `صنف ${String(serial)}`, en: `Item ${String(serial)}` },
    categoryId: category.id,
    unitId: unit.id,
  });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return data<AdministrationItemDto>(res);
};

/** Puts an RFQ where a later slice's act would, written straight to the collection. */
const plant = async (id: string, set: Record<string, unknown>): Promise<void> => {
  await AdministrationRfqModel.collection.updateOne({ _id: new Types.ObjectId(id) }, { $set: set });
};
const stored = (id: string) => AdministrationRfqModel.findById(id).lean().exec();

const trail = (entityId: string) =>
  AuditLogModel.find({
    'entityRef.moduleId': 'administration',
    'entityRef.entityType': 'rfq',
    'entityRef.entityId': entityId,
  })
    .sort({ _id: 1 })
    .lean()
    .exec();

/** The register as one person reads it, every row a case needs on one page. */
const listed = async (
  who: Buyer | { token: string },
  query = '',
  activeBranchId?: string,
): Promise<AdministrationRfqDto[]> => {
  const res = await as(who.token, activeBranchId).get(`/rfqs?pageSize=100${query}`);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return data<AdministrationRfqDto[]>(res);
};
const actsOf = (rfq: AdministrationRfqDetailDto): string[] =>
  rfq.availableActions.map((act) => `${act.key}:${act.enabled ? 'on' : (act.reason ?? '')}`);

beforeAll(async () => {
  world = await bootAdministration('rfqs');
  const org = async (path: string, body: Record<string, unknown>): Promise<string> => {
    const res = await request(world.app)
      .post(`/api/v1/platform${path}`)
      .set('Authorization', `Bearer ${world.adminToken}`)
      .send(body);
    expect(res.status, `${path}: ${JSON.stringify(res.body)}`).toBe(201);
    return data<{ id: string }>(res).id;
  };
  const catalogId = await org('/department-catalog', {
    code: 'ADM-RFQ',
    name: { ar: 'المشتريات', en: 'Purchasing' },
  });
  deptA = await org('/departments', { code: 'RFQ-A', branchId: world.branchAId, catalogId });
  deptB = await org('/departments', { code: 'RFQ-B', branchId: world.branchBId, catalogId });

  const made = async <T>(path: string, body: Record<string, unknown>): Promise<T> => {
    const res = await as(world.adminToken).post(path, body);
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    return data<T>(res);
  };
  unit = await made('/catalog-items', { kind: 'unit', name: { ar: 'رزمة', en: 'Ream' } });
  box = await made('/catalog-items', { kind: 'unit', name: { ar: 'علبة', en: 'Box' } });
  category = await made('/item-categories', { name: { ar: 'قرطاسية', en: 'Stationery' } });
  paper = await item();
  pens = await item();

  const atA = { branchId: world.branchAId, departmentId: deptA };
  const atB = { branchId: world.branchBId, departmentId: deptB };
  const requesterKeys = [
    PR_VIEW,
    'administrationPurchaseRequest.create',
    'administrationPurchaseRequest.edit',
  ];
  focalA = await buyer('focal-a', requesterKeys, 'department', atA);
  focalB = await buyer('focal-b', requesterKeys, 'department', atB);
  buyerB = await buyer('buyer-b', BUYER_KEYS, 'branch', atB);
  // The seeded bundle, not a role made for the case: what it holds is what a buyer has (§9.3).
  const signed = await buyer('officer', [], 'own', atA);
  const bundle = await RoleModel.findOne({ key: 'administration-procurement-officer' })
    .lean()
    .exec();
  await rbacService.ensureAssignment(signed.id, String(bundle?._id), 'organization');
  officer = { ...signed, token: await world.login(signed.email) };
}, 240_000);

afterEach(() => {
  vi.restoreAllMocks();
});

afterAll(async () => {
  await stopAdministration();
});

describe('a draft from chosen lines (P3 plan §4.1, §4.2)', () => {
  it('takes lines of several departments’ requests, and reads the item, its unit and the quantity from them', async () => {
    const inA = await approved([
      { itemId: paper.id, qty: 10 },
      { itemId: pens.id, qty: 4 },
    ]);
    const inB = await approved([{ itemId: paper.id, qty: 6 }], focalB);
    const rfq = await draft(officer, {
      subject: 'ورق وأقلام',
      notes: 'التوريد على دفعة واحدة',
      lines: [
        { sources: [source(inA, 7), source(inB, 6)], notes: 'مقاس A4' },
        { sources: [source(inA, 4, 1)] },
      ],
    });
    expect(rfq).toEqual({
      id: rfq.id,
      number: null,
      status: 'draft',
      subject: 'ورق وأقلام',
      notes: 'التوريد على دفعة واحدة',
      // The creator's own branch, though half of it is B's need (OD-22 A, OD-25 A).
      branchId: world.branchAId,
      branchName: { ar: 'فرع أ', en: 'Branch A' },
      responseDueAt: null,
      lineCount: 2,
      supplierCount: 0,
      createdAt: rfq.createdAt,
      issuedAt: null,
      version: 0,
      lines: [
        {
          lineId: rfq.lines[0]?.lineId,
          itemId: paper.id,
          itemCode: paper.code,
          itemName: paper.name,
          unitId: unit.id,
          unitName: unit.name,
          stockTracked: paper.stockTracked,
          qty: 13,
          notes: 'مقاس A4',
          sources: [
            { ...source(inA, 7), purchaseRequestNumber: inA.number },
            { ...source(inB, 6), purchaseRequestNumber: inB.number },
          ],
        },
        expect.objectContaining({ itemId: pens.id, qty: 4, notes: null }),
      ],
      invitedSuppliers: [],
      createdByUserId: officer.id,
      cancelledAt: null,
      cancelledByUserId: null,
      cancelReason: null,
      availableActions: [
        { key: 'edit', permission: EDIT, enabled: true, reason: null },
        { key: 'cancel', permission: EDIT, enabled: true, reason: null },
      ],
    });
    expect(data(await as(officer.token).get(`/rfqs/${rfq.id}`))).toEqual(rfq);

    const rows = await trail(rfq.id);
    expect(rows.map((row) => [row.action, String(row.actor.userId)])).toEqual([
      ['create', officer.id],
    ]);
    // Citing a line claims none of it: the request is as it was (P3 plan §7.7).
    const cited = await AdministrationPurchaseRequestModel.findById(inA.id).lean().exec();
    expect(cited?.lines.map((line) => line.orderedQty)).toEqual([0, 0]);
    expect(cited?.__v).toBe(0);
  });

  it('may start with no line at all, and takes nothing it does not define: 400', async () => {
    expect((await draft(officer, { lines: [] })).lines).toEqual([]);
    const pr = await approved();
    const one = { sources: [source(pr)] };
    for (const body of [
      {},
      { lines: [{ sources: [] }] },
      { lines: [one], branchId: world.branchBId },
      { lines: [one], supplierIds: [] },
      { lines: [{ ...one, itemId: paper.id }] },
      { lines: [{ ...one, qty: 3 }] },
      { lines: [{ sources: [{ ...source(pr), qty: 0 }] }] },
      { lines: [one], subject: '' },
    ]) {
      refused(await as(officer.token).post('/rfqs', body), 400, 'VALIDATION_FAILED');
    }
  });

  it('is filed on a place its creator has: no employee, no department, one who left, one HR places twice', async () => {
    const pr = await approved();
    const body = { lines: [{ sources: [source(pr)] }] };
    const atA = { branchId: world.branchAId, departmentId: deptA };
    const cases = [
      ['no-employee', null, 'ADMINISTRATION_TRANSITION_BLOCKED', 'noEmployee'],
      [
        'unplaced',
        { ...atA, departmentId: String(new Types.ObjectId()) },
        'ADMINISTRATION_TRANSITION_BLOCKED',
        'unplaced',
      ],
      ['leaver', { ...atA, status: 'exited' as const }, 'ADMINISTRATION_EMPLOYEE_EXITED', 'exited'],
      [
        'mismatch',
        { ...atA, departmentId: deptB },
        'ADMINISTRATION_TRANSITION_BLOCKED',
        'placementMismatch',
      ],
    ] as const;
    for (const [who, employee, code, problem] of cases) {
      const creator = await buyer(who, BUYER_KEYS, 'organization', atA, employee);
      refused(await as(creator.token).post('/rfqs', body), 422, code, [`requester:${problem}`]);
      expect(await AdministrationRfqModel.countDocuments({ createdBy: creator.id })).toBe(0);
    }
  });

  it('under another branch’s top bar: 400, and leaves no draft', async () => {
    const body = { lines: [{ sources: [source(await approved(undefined, focalB))] }] };
    const before = await AdministrationRfqModel.countDocuments({});
    refused(
      await as(officer.token, world.branchBId).post('/rfqs', body),
      400,
      'VALIDATION_FAILED',
      ['branchId:OUT_OF_REACH'],
    );
    expect(await AdministrationRfqModel.countDocuments({})).toBe(before);
    // The creator's own branch chosen there files as no choice does.
    const own = await as(officer.token, world.branchAId).post('/rfqs', {
      lines: [{ sources: [source(await approved())] }],
    });
    expect(own.status, JSON.stringify(own.body)).toBe(201);
  });
});

describe('what a line may cite (P3 plan §4.4)', () => {
  const answer = async (lines: Record<string, unknown>[], who: Buyer = officer) =>
    as(who.token).post('/rfqs', { lines });
  const BLOCKED = 'ADMINISTRATION_TRANSITION_BLOCKED';

  it('nothing outside the caller’s scope of purchase requests, nothing not approved, nothing unknown', async () => {
    const inA = await approved();
    refused(await answer([{ sources: [source(inA)] }], buyerB), 422, BLOCKED, [
      'lines.0.sources.0:notSourceable',
    ]);
    // A role that drafts RFQs and may not read purchase requests cites none.
    const blind = await buyer('no-pr-view', [VIEW, CREATE], 'organization', {
      branchId: world.branchAId,
      departmentId: deptA,
    });
    refused(await answer([{ sources: [source(inA)] }], blind), 422, BLOCKED, [
      'lines.0.sources.0:notSourceable',
    ]);
    const others = [
      await approved(undefined, focalA, { status: 'pendingApproval' }),
      await approved(undefined, focalA, { status: 'cancelled' }),
      { ...inA, id: String(new Types.ObjectId()) },
    ];
    refused(
      await answer(others.map((pr) => ({ sources: [source(pr)] }))),
      422,
      BLOCKED,
      others.map((_, i) => `lines.${String(i)}.sources.0:notSourceable`),
    );
  });

  it('no more than is still to buy, no line twice, no two items in one line — every fault at once', async () => {
    // 10 asked for, 2 cut, 5 ordered: 3 are still to buy.
    const partly = await approved(
      [
        { itemId: paper.id, qty: 10 },
        { itemId: pens.id, qty: 4 },
      ],
      focalA,
      { 'lines.0.cancelledQty': 2, 'lines.0.orderedQty': 5 },
    );
    expect(
      (await draft(officer, { lines: [{ sources: [source(partly, 3)] }] })).lines[0]?.qty,
    ).toBe(3);
    refused(
      await answer([
        { sources: [source(partly, 4), source(partly, 1, 1)] },
        { sources: [source(partly, 1)] },
      ]),
      422,
      BLOCKED,
      [
        'lines.0.sources.0.qty:qtyTooLarge',
        'lines.0.sources:mixedItems',
        'lines.1.sources.0:duplicateSource',
      ],
    );
  });

  it('no line twice in two spellings of its ids: each spelling alone asks for no more than is left', async () => {
    const pr = await approved();
    const [plain, shouted] = [
      source(pr, 10),
      {
        purchaseRequestId: pr.id.toUpperCase(),
        prLineId: source(pr).prLineId.toUpperCase(),
        qty: 10,
      },
    ];
    refused(await answer([{ sources: [plain, shouted] }]), 422, BLOCKED, [
      'lines.0.sources.1:duplicateSource',
    ]);
    // Said once, in capitals, it is the same line, cited under the id the database holds.
    expect((await draft(officer, { lines: [{ sources: [shouted] }] })).lines[0]?.sources).toEqual([
      { ...plain, purchaseRequestNumber: pr.number },
    ]);
  });

  it('no retired item, at the create or at an edit, though its request was approved before it was retired', async () => {
    const retiring = await item();
    const pr = await approved([{ itemId: retiring.id, qty: 2 }]);
    const res = await as(world.adminToken).patch(`/items/${retiring.id}`, {
      isActive: false,
      version: retiring.version,
    });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    refused(await answer([{ sources: [source(pr)] }]), 422, 'ADMINISTRATION_REFERENCE_INACTIVE', [
      'lines.0.itemId:inactive',
    ]);
    // An edit that brings the line in is refused too, with every retired thing it names (§4.2).
    const gone = await supplier();
    await retireSupplier(gone);
    const rfq = await draft(officer, { lines: [] });
    refused(
      await as(officer.token).patch(`/rfqs/${rfq.id}`, {
        version: rfq.version,
        lines: [{ sources: [source(pr)] }],
        supplierIds: [gone.id],
      }),
      422,
      'ADMINISTRATION_REFERENCE_INACTIVE',
      ['lines.0.itemId:inactive', 'supplierIds.0:inactive'],
    );
    expect(await stored(rfq.id)).toMatchObject({ lines: [], invitedSuppliers: [], __v: 0 });
  });

  it('more than 100 sources, or more than 100 lines: 400', async () => {
    const pr = await approved();
    const many = Array.from({ length: 101 }, () => ({
      ...source(pr),
      prLineId: String(new Types.ObjectId()),
    }));
    refused(await answer([{ sources: many }]), 400, 'VALIDATION_FAILED');
    refused(await answer(many.map((one) => ({ sources: [one] }))), 400, 'VALIDATION_FAILED');
  });
});

describe('a draft’s edit (P3 plan §4.2)', () => {
  it('changes what it sends, clears what it sends as null, and keeps the rest', async () => {
    const pr = await approved();
    const [one, two] = [await supplier(), await supplier()];
    const rfq = await draft(officer, {
      subject: 'أول',
      notes: 'ملاحظة',
      lines: [{ sources: [source(pr, 4)] }],
    });
    const due = '2026-12-31T12:00:00.000Z';
    const full = await edited(officer, rfq, {
      subject: 'ثانٍ',
      responseDueAt: '2026-12-31T14:00:00+02:00',
      supplierIds: [two.id, one.id],
    });
    expect(full).toMatchObject({
      version: 1,
      subject: 'ثانٍ',
      notes: 'ملاحظة',
      responseDueAt: due,
      supplierCount: 2,
      // The body's order, each named as the register names it now.
      invitedSuppliers: [
        { supplierId: two.id, code: two.code, name: two.name },
        { supplierId: one.id, code: one.code, name: one.name },
      ],
    });
    // A list left out is kept, its lines under the ids they have.
    expect(full.lines).toEqual(rfq.lines);

    const cleared = await edited(officer, full, {
      subject: null,
      notes: null,
      responseDueAt: null,
      supplierIds: [one.id],
      lines: [{ sources: [source(pr, 2)], notes: 'أقل' }],
    });
    expect(cleared).toMatchObject({
      version: 2,
      subject: null,
      notes: null,
      responseDueAt: null,
      invitedSuppliers: [{ supplierId: one.id }],
      lines: [{ qty: 2, notes: 'أقل' }],
    });
    expect(cleared.lines[0]?.lineId).not.toBe(rfq.lines[0]?.lineId);
    expect((await trail(rfq.id)).map((row) => row.action)).toEqual(['create', 'update', 'update']);
  });

  it('reads the snapshots again on every save, and writes no audit row for a save that changed no fact', async () => {
    const named = await supplier();
    const renamed = await item();
    // B's, so the branch renamed here is the one no other case names.
    const pr = await approved([{ itemId: renamed.id, qty: 1 }], focalB);
    const rfq = await edited(buyerB, await draft(buyerB, { lines: [{ sources: [source(pr)] }] }), {
      supplierIds: [named.id],
    });
    const name = { ar: 'مكتبة النخيل', en: 'Palm Stationers' };
    const itemName = { ar: 'ورق مقوى', en: 'Card stock' };
    const branchName = { ar: 'فرع ب الجديد', en: 'New Branch B' };
    for (const [path, body] of [
      [`/suppliers/${named.id}`, { name, version: named.version }],
      [`/items/${renamed.id}`, { name: itemName, version: renamed.version }],
    ] as const) {
      const res = await as(world.adminToken).patch(path, body);
      expect(res.status, JSON.stringify(res.body)).toBe(200);
    }
    await BranchModel.updateOne(
      { _id: new Types.ObjectId(world.branchBId) },
      { $set: { name: branchName } },
    ).exec();
    const saved = await edited(buyerB, rfq, {});
    expect(saved).toMatchObject({ branchId: world.branchBId, branchName });
    expect(saved.invitedSuppliers[0]?.name).toEqual(name);
    expect(saved.lines[0]).toMatchObject({ lineId: rfq.lines[0]?.lineId, itemName });
    expect(await trail(rfq.id)).toHaveLength(2);
  });

  it('keeps a source the caller could not name anew, and judges what it cites as it is now', async () => {
    const inA = await approved();
    const rfq = await draft(officer, { lines: [{ sources: [source(inA, 3)] }] });
    // A colleague who edits every RFQ and reads B's purchase requests alone.
    const colleague = await buyer('colleague', [VIEW, EDIT], 'organization', {
      branchId: world.branchBId,
      departmentId: deptB,
    });
    const role = await rbacService.createRole(
      { name: { en: 'RFQ PR reader B', ar: 'قارئ طلبات ب' }, permissionKeys: [PR_VIEW] },
      world.adminId,
    );
    await rbacService.ensureAssignment(colleague.id, String(role._id), 'branch');
    colleague.token = await world.login(colleague.email);

    const kept = await edited(colleague, rfq, {
      lines: [
        { sources: [source(inA, 5)] },
        { sources: [source(await approved([{ itemId: pens.id, qty: 1 }], focalB))] },
      ],
    });
    expect(kept.lines.map((line) => line.qty)).toEqual([5, 1]);
    refused(
      await as(colleague.token).patch(`/rfqs/${rfq.id}`, {
        version: kept.version,
        lines: [{ sources: [source(inA, 5), source(await approved(), 1)] }],
      }),
      422,
      'ADMINISTRATION_TRANSITION_BLOCKED',
      ['lines.0.sources.1:notSourceable'],
    );

    // The request ends: a save that sends its line is refused, and one that leaves the lines out
    // still saves the rest.
    await AdministrationPurchaseRequestModel.collection.updateOne(
      { _id: new Types.ObjectId(inA.id) },
      { $set: { status: 'cancelled' } },
    );
    refused(
      await as(officer.token).patch(`/rfqs/${rfq.id}`, {
        version: kept.version,
        lines: [{ sources: [source(inA, 5)] }],
      }),
      422,
      'ADMINISTRATION_TRANSITION_BLOCKED',
      ['lines.0.sources.0:notSourceable'],
    );
    expect((await edited(officer, kept, { notes: 'بعد الإلغاء' })).lines).toHaveLength(2);
  });

  it('invites suppliers that exist and are at work, each once, and no more than 20', async () => {
    const [working, retired] = [await supplier(), await supplier()];
    const rfq = await edited(officer, await anyDraft(), { supplierIds: [retired.id] });
    await retireSupplier(retired);
    const send = (supplierIds: string[]) =>
      as(officer.token).patch(`/rfqs/${rfq.id}`, { version: rfq.version, supplierIds });
    refused(await send([working.id, retired.id]), 422, 'ADMINISTRATION_REFERENCE_INACTIVE', [
      'supplierIds.1:inactive',
    ]);
    refused(await send([working.id, String(new Types.ObjectId())]), 404, 'NOT_FOUND');
    refused(await send([working.id, working.id.toUpperCase()]), 400, 'VALIDATION_FAILED');
    refused(
      await send(Array.from({ length: 21 }, () => String(new Types.ObjectId()))),
      400,
      'VALIDATION_FAILED',
    );
    // Left out, the retired one is kept: the issue is what refuses it.
    const kept = await edited(officer, rfq, { notes: 'x' });
    expect(kept.invitedSuppliers.map((one) => one.supplierId)).toEqual([retired.id]);
    // An id in capitals names the same supplier.
    const invited = await edited(officer, kept, { supplierIds: [working.id.toUpperCase()] });
    expect(invited.invitedSuppliers).toEqual([
      { supplierId: working.id, code: working.code, name: working.name },
    ]);
  });

  it('takes a response time that names an instant, and refuses one that names none: 400', async () => {
    const rfq = await anyDraft();
    // Each reads as an ISO time with an offset, and no clock has that offset.
    for (const offset of ['+24:00', '+02:60', '-99:99']) {
      refused(
        await as(officer.token).patch(`/rfqs/${rfq.id}`, {
          version: rfq.version,
          responseDueAt: `2026-12-31T10:00:00${offset}`,
        }),
        400,
        'VALIDATION_FAILED',
        ['body.responseDueAt:CUSTOM'],
      );
    }
    expect(await stored(rfq.id)).toMatchObject({ responseDueAt: null, __v: rfq.version });
  });

  it('answers a status before a version, and a version before its rules', async () => {
    const rfq = await anyDraft();
    const badLine = { lines: [{ sources: [source(await approved(), 999)] }] };
    const now = await edited(officer, rfq, { notes: 'نسخة أحدث' });
    refused(
      await as(officer.token).patch(`/rfqs/${rfq.id}`, { version: rfq.version, ...badLine }),
      409,
      'STALE_DOCUMENT',
    );
    refused(
      await as(officer.token).patch(`/rfqs/${rfq.id}`, { version: now.version, ...badLine }),
      422,
      'ADMINISTRATION_TRANSITION_BLOCKED',
    );
    for (const status of ['issued', 'evaluating', 'awarded', 'cancelled']) {
      await plant(rfq.id, { status });
      for (const act of [
        as(officer.token).patch(`/rfqs/${rfq.id}`, { version: 0, ...badLine }),
        as(officer.token).post(`/rfqs/${rfq.id}/cancel`, { version: 0 }),
      ]) {
        refused(await act, 422, 'ADMINISTRATION_INVALID_TRANSITION', [`status:${status}`]);
      }
    }
  });
});

describe('a draft’s cancel (RF5)', () => {
  it('ends it with no number and no reason asked, and keeps a reason given', async () => {
    const rfq = await anyDraft();
    const res = await as(officer.token).post(`/rfqs/${rfq.id}/cancel`, { version: rfq.version });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const ended = data<AdministrationRfqDetailDto>(res);
    expect(ended).toMatchObject({
      status: 'cancelled',
      number: null,
      cancelReason: null,
      cancelledByUserId: officer.id,
      version: rfq.version + 1,
      availableActions: [],
    });
    expect(ended.cancelledAt).not.toBeNull();
    const reasoned = await anyDraft();
    const told = await as(officer.token).post(`/rfqs/${reasoned.id}/cancel`, {
      version: reasoned.version,
      reason: 'اشتُري من مورد متعاقد',
    });
    expect(data<AdministrationRfqDetailDto>(told).cancelReason).toBe('اشتُري من مورد متعاقد');

    const [, cancelled] = await trail(reasoned.id);
    expect(cancelled?.action).toBe('cancel');
    expect(cancelled?.changes).toEqual([
      expect.objectContaining({ field: 'status', old: 'draft', new: 'cancelled' }),
      expect.objectContaining({ field: 'reason', old: null, new: 'اشتُري من مورد متعاقد' }),
    ]);
  });

  it('a stale version is 409, and a blank reason 400', async () => {
    const rfq = await anyDraft();
    await edited(officer, rfq, { notes: 'أحدث' });
    refused(
      await as(officer.token).post(`/rfqs/${rfq.id}/cancel`, { version: rfq.version }),
      409,
      'STALE_DOCUMENT',
    );
    refused(
      await as(officer.token).post(`/rfqs/${rfq.id}/cancel`, { version: 1, reason: '  ' }),
      400,
      'VALIDATION_FAILED',
    );
    expect((await stored(rfq.id))?.status).toBe('draft');
  });

  it('meets an edit on one draft: the later write misses, and neither act is half done', async () => {
    // The cancel lands after the edit's load and before its write.
    const rfq = await anyDraft();
    vi.spyOn(administrationRfqRepository, 'ensureCollection').mockImplementationOnce(async () => {
      await as(officer.token).post(`/rfqs/${rfq.id}/cancel`, { version: rfq.version });
    });
    refused(
      await as(officer.token).patch(`/rfqs/${rfq.id}`, { version: rfq.version, notes: 'متأخر' }),
      422,
      'ADMINISTRATION_INVALID_TRANSITION',
      ['status:cancelled'],
    );
    expect(await stored(rfq.id)).toMatchObject({ status: 'cancelled', notes: null });
    expect((await trail(rfq.id)).map((row) => row.action)).toEqual(['create', 'cancel']);

    // An edit that lands first leaves the draft to its canceller, who reads it again.
    const other = await anyDraft();
    vi.spyOn(administrationRfqRepository, 'ensureCollection').mockImplementationOnce(async () => {
      await as(officer.token).patch(`/rfqs/${other.id}`, { version: other.version, notes: 'أسبق' });
    });
    refused(
      await as(officer.token).post(`/rfqs/${other.id}/cancel`, { version: other.version }),
      409,
      'STALE_DOCUMENT',
    );
    expect(await stored(other.id)).toMatchObject({ status: 'draft', notes: 'أسبق' });
  });
});

describe('who reads and who writes (P3 plan §4.2; design §7.2)', () => {
  let inA: AdministrationRfqDetailDto;
  let inB: AdministrationRfqDetailDto;

  beforeAll(async () => {
    inA = await anyDraft(officer);
    inB = await anyDraft(buyerB);
  });

  it('a branch’s buyer has their branch’s RFQs alone; another branch’s is 404 to read, edit and cancel', async () => {
    const rows = await listed(buyerB);
    expect(rows.map((row) => row.id)).toContain(inB.id);
    expect(new Set(rows.map((row) => row.branchId))).toEqual(new Set([world.branchBId]));
    for (const act of [
      as(buyerB.token).get(`/rfqs/${inA.id}`),
      as(buyerB.token).patch(`/rfqs/${inA.id}`, { version: inA.version }),
      as(buyerB.token).post(`/rfqs/${inA.id}/cancel`, { version: inA.version }),
    ]) {
      refused(await act, 404, 'NOT_FOUND');
    }
  });

  it('an organization’s buyer has both, as the top bar narrows them', async () => {
    const ids = (await listed(officer)).map((row) => row.id);
    expect(ids).toEqual(expect.arrayContaining([inA.id, inB.id]));
    const narrowed = (await listed(officer, '', world.branchBId)).map((row) => row.id);
    expect(narrowed).toContain(inB.id);
    expect(narrowed).not.toContain(inA.id);
    refused(await as(officer.token, world.branchBId).get(`/rfqs/${inA.id}`), 404, 'NOT_FOUND');
    refused(
      await as(officer.token, world.branchBId).patch(`/rfqs/${inA.id}`, { version: inA.version }),
      404,
      'NOT_FOUND',
    );
  });

  it('offers no act the top bar keeps from the RFQ, though the reader’s `.view` still opens it', async () => {
    // A branch's `.view` reads its branch whatever the top bar says; an organization's `.edit`
    // follows the choice, so under B its write would not find A's RFQ.
    const mixed = await buyer('mixed', [VIEW], 'branch', {
      branchId: world.branchAId,
      departmentId: deptA,
    });
    const role = await rbacService.createRole(
      { name: { en: 'RFQ editor', ar: 'محرر طلبات العروض' }, permissionKeys: [EDIT] },
      world.adminId,
    );
    await rbacService.ensureAssignment(mixed.id, String(role._id), 'organization');
    const acts = async (activeBranchId?: string) =>
      actsOf(
        data<AdministrationRfqDetailDto>(
          await as(mixed.token, activeBranchId).get(`/rfqs/${inA.id}`),
        ),
      );
    expect(await acts()).toEqual(['edit:on', 'cancel:on']);
    expect(await acts(world.branchBId)).toEqual(['edit:outOfReach', 'cancel:outOfReach']);
    refused(
      await as(mixed.token, world.branchBId).patch(`/rfqs/${inA.id}`, { version: inA.version }),
      404,
      'NOT_FOUND',
    );
  });

  it('a department’s grant reads its branch’s RFQs and writes none: 403, its acts shown out of reach', async () => {
    const here = { branchId: world.branchAId, departmentId: deptA };
    const clerk = await buyer('department', BUYER_KEYS, 'department', here);
    const res = await as(clerk.token).get(`/rfqs/${inA.id}`);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(actsOf(data<AdministrationRfqDetailDto>(res))).toEqual([
      'edit:outOfReach',
      'cancel:outOfReach',
    ]);
    refused(await as(clerk.token).get(`/rfqs/${inB.id}`), 404, 'NOT_FOUND');
    for (const act of [
      as(clerk.token).post('/rfqs', { lines: [{ sources: [source(await approved())] }] }),
      as(clerk.token).patch(`/rfqs/${inA.id}`, { version: inA.version, notes: 'x' }),
      as(clerk.token).post(`/rfqs/${inA.id}/cancel`, { version: inA.version }),
    ]) {
      refused(await act, 403, 'FORBIDDEN');
    }
    expect(await stored(inA.id)).toMatchObject({ status: 'draft', notes: null });
  });

  it('an `own` grant reads nothing, its holder’s RFQs included: an RFQ is a branch’s', async () => {
    const own = await buyer('own', [VIEW], 'own', {
      branchId: world.branchAId,
      departmentId: deptA,
    });
    await plant(inA.id, { createdBy: new Types.ObjectId(own.id) });
    expect(await listed(own)).toEqual([]);
    refused(await as(own.token).get(`/rfqs/${inA.id}`), 404, 'NOT_FOUND');
    await plant(inA.id, { createdBy: new Types.ObjectId(officer.id) });
  });

  it('each route asks for its own key: `.view` alone writes nothing, and no key of the module does nothing', async () => {
    const reader = await buyer('reader', [VIEW], 'organization', {}, null);
    const res = await as(reader.token).get(`/rfqs/${inA.id}`);
    expect(actsOf(data<AdministrationRfqDetailDto>(res))).toEqual([]);
    const writes = (token: string) => [
      as(token).post('/rfqs', { lines: [] }),
      as(token).patch(`/rfqs/${inA.id}`, { version: inA.version }),
      as(token).post(`/rfqs/${inA.id}/cancel`, { version: inA.version }),
    ];
    for (const act of writes(reader.token)) refused(await act, 403, 'FORBIDDEN');
    for (const act of [
      ...writes(world.outsiderToken),
      as(world.outsiderToken).get('/rfqs'),
      as(world.outsiderToken).get(`/rfqs/${inA.id}`),
    ]) {
      refused(await act, 403, 'FORBIDDEN');
    }
    expect((await request(world.app).get('/api/v1/administration/rfqs')).status).toBe(401);
  });

  it('a writer who may not open the RFQ is answered 204, and the write stands', async () => {
    const here = { branchId: world.branchAId, departmentId: deptA };
    const writer = await buyer('blind', [PR_VIEW, CREATE, EDIT], 'organization', here);
    const made = await as(writer.token).post('/rfqs', {
      lines: [{ sources: [source(await approved())] }],
    });
    expect(made.status, JSON.stringify(made.body)).toBe(204);
    const rfq = await AdministrationRfqModel.findOne({ createdBy: writer.id }).lean().exec();
    const id = String(rfq?._id);
    expect(
      (await as(writer.token).patch(`/rfqs/${id}`, { version: 0, notes: 'دون عرض' })).status,
    ).toBe(204);
    expect((await as(writer.token).post(`/rfqs/${id}/cancel`, { version: 1 })).status).toBe(204);
    expect(await stored(id)).toMatchObject({ status: 'cancelled', notes: 'دون عرض', __v: 2 });
  });
});

describe('the register (P3 plan §4.1)', () => {
  /** Three RFQs of B's, one numbered as an issue will leave it. */
  let first: string;
  let second: string;
  let third: string;
  const found = async (query: string): Promise<string[]> =>
    (await listed(buyerB, query))
      .map((row) => row.id)
      .filter((id) => [first, second, third].includes(id));

  beforeAll(async () => {
    const named = async (subject: string) => {
      const pr = await approved(undefined, focalB);
      return (await draft(buyerB, { subject, lines: [{ sources: [source(pr)] }] })).id;
    };
    first = await named('أثاث مكتبي');
    second = await named('Office chairs');
    third = await named('أحبار طابعات');
    await plant(second, { status: 'issued', number: 'RFQ-2025-000007' });
  });

  it('is newest first, 25 to a page unless asked otherwise', async () => {
    expect(await found('')).toEqual([third, second, first]);
    const res = await as(buyerB.token).get('/rfqs');
    expect((res.body as { meta: { pageSize: number } }).meta.pageSize).toBe(25);
    const paged = await as(buyerB.token).get('/rfqs?page=2&pageSize=1');
    expect(data<AdministrationRfqDto[]>(paged).map((row) => row.id)).toEqual([second]);
  });

  it('is searched by the start of a number or any part of a subject, and narrowed to its statuses', async () => {
    expect(await found('&search=rfq-2025-0')).toEqual([second]);
    expect(await found('&search=2025-000007')).toEqual([]);
    expect(await found('&search=CHAIR')).toEqual([second]);
    expect(await found(`&search=${encodeURIComponent('مكتب')}`)).toEqual([first]);
    // A character the search would otherwise read as a pattern is only itself.
    expect(await found('&search=.')).toEqual([]);
    expect(await found('&status=issued')).toEqual([second]);
    expect(await found('&status=draft,issued')).toEqual([third, second, first]);
  });

  it('takes no other parameter, and no other status: 400', async () => {
    for (const query of ['status=closed', 'pageSize=101', 'sortBy=number', 'branchId=x']) {
      refused(await as(buyerB.token).get(`/rfqs?${query}`), 400, 'VALIDATION_FAILED');
    }
  });
});

describe('the purchase request under an RFQ (OD-28.3; P3 plan §7.7, §7.8)', () => {
  let manager: Buyer;
  beforeAll(async () => {
    manager = await buyer(
      'pr-manager',
      [PR_VIEW, 'administrationPurchaseRequest.cancel'],
      'organization',
      {},
      null,
    );
  });
  const cancelPr = (pr: AdministrationPurchaseRequestDetailDto) =>
    as(manager.token).post(`/purchase-requests/${pr.id}/cancel`, {
      version: pr.version,
      reason: 'لم تعد الإدارة بحاجة إليه',
    });
  const hints = async (
    pr: AdministrationPurchaseRequestDetailDto,
  ): Promise<(string | boolean | null)[][][]> => {
    const res = await as(officer.token).get('/purchase-requests/awaiting-sourcing?pageSize=100');
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const row = data<AdministrationPurchaseRequestAwaitingSourcingDto[]>(res).find(
      (one) => one.id === pr.id,
    );
    return (row?.lines ?? []).map((line) =>
      line.rfqs.map((rfq) => [rfq.rfqId, rfq.number, rfq.status, rfq.awarded]),
    );
  };

  it('the queue names, beside each line, the RFQs that ask prices for it — an award keeps it there, a cancel takes it off', async () => {
    const pr = await approved([
      { itemId: paper.id, qty: 10 },
      { itemId: pens.id, qty: 4 },
    ]);
    expect(await hints(pr)).toEqual([[], []]);
    const both = await draft(officer, {
      lines: [{ sources: [source(pr, 2)] }, { sources: [source(pr, 1, 1)] }],
    });
    const one = await draft(officer, { lines: [{ sources: [source(pr, 10)] }] });
    expect(await hints(pr)).toEqual([
      [
        [both.id, null, 'draft', false],
        [one.id, null, 'draft', false],
      ],
      [[both.id, null, 'draft', false]],
    ]);
    // As P3.6 will leave it: the award chose an offer for the first line, and none for the second.
    await plant(both.id, {
      status: 'awarded',
      number: 'RFQ-2025-000011',
      awards: [{ rfqLineId: new Types.ObjectId(both.lines[0]?.lineId) }],
    });
    const ended = await as(officer.token).post(`/rfqs/${one.id}/cancel`, { version: one.version });
    expect(ended.status, JSON.stringify(ended.body)).toBe(200);
    expect(await hints(pr)).toEqual([
      [[both.id, 'RFQ-2025-000011', 'awarded', true]],
      [[both.id, 'RFQ-2025-000011', 'awarded', false]],
    ]);
  });

  it('cannot be cancelled while an RFQ holds it, and the refusal names each one', async () => {
    const pr = await approved();
    const held = await draft(officer, { lines: [{ sources: [source(pr)] }] });
    const holding = Object.entries(RFQ_HOLDS_PR)
      .filter(([, holds]) => holds)
      .map(([status]) => status as AdministrationRfqStatus);
    expect(holding).toEqual(['draft', 'issued', 'evaluating']);
    for (const status of holding) {
      await plant(held.id, { status, number: status === 'draft' ? null : 'RFQ-2025-000012' });
      const res = await cancelPr(pr);
      refused(res, 422, 'ADMINISTRATION_TRANSITION_BLOCKED', [`rfqs.${held.id}:cited`]);
      const [detail] = (res.body as { error: { details: { message: string }[] } }).error.details;
      expect(detail?.message).toBe(status === 'draft' ? 'draft' : 'RFQ-2025-000012');
    }
    // A second RFQ over the same line is named beside the first.
    const other = await draft(officer, { lines: [{ sources: [source(pr)] }] });
    refused(await cancelPr(pr), 422, 'ADMINISTRATION_TRANSITION_BLOCKED', [
      `rfqs.${held.id}:cited`,
      `rfqs.${other.id}:cited`,
    ]);
    const after = await AdministrationPurchaseRequestModel.findById(pr.id).lean().exec();
    expect(after).toMatchObject({ status: 'approved', __v: pr.version });

    // Awarded, it holds nothing; cancelled, neither does the other.
    await plant(held.id, { status: 'awarded' });
    refused(await cancelPr(pr), 422, 'ADMINISTRATION_TRANSITION_BLOCKED', [
      `rfqs.${other.id}:cited`,
    ]);
    const ended = await as(officer.token).post(`/rfqs/${other.id}/cancel`, {
      version: other.version,
    });
    expect(ended.status, JSON.stringify(ended.body)).toBe(200);
    const passed = await cancelPr(pr);
    expect(passed.status, JSON.stringify(passed.body)).toBe(200);
    expect(data<AdministrationPurchaseRequestDetailDto>(passed).status).toBe('cancelled');
  });
});

describe('the item a line names (P3 plan §6.2)', () => {
  it('keeps its unit while an RFQ that is not cancelled names it: 422 · rfqLine', async () => {
    const named = await item();
    const pr = await approved([{ itemId: named.id, qty: 1 }]);
    const rfq = await draft(officer, { lines: [{ sources: [source(pr)] }] });
    const change = () =>
      as(world.adminToken).patch(`/items/${named.id}`, { unitId: box.id, version: named.version });
    refused(await change(), 422, 'ADMINISTRATION_ITEM_UNIT_LOCKED', [
      'unitId:purchaseRequestLine',
      'unitId:rfqLine',
    ]);
    // The request put where it locks nothing — a draft cancelled before it took a number — so the
    // RFQ alone answers.
    await AdministrationPurchaseRequestModel.collection.updateOne(
      { _id: new Types.ObjectId(pr.id) },
      { $set: { status: 'cancelled', number: null } },
    );
    refused(await change(), 422, 'ADMINISTRATION_ITEM_UNIT_LOCKED', ['unitId:rfqLine']);
    const ended = await as(officer.token).post(`/rfqs/${rfq.id}/cancel`, { version: rfq.version });
    expect(ended.status, JSON.stringify(ended.body)).toBe(200);
    const changed = await change();
    expect(changed.status, JSON.stringify(changed.body)).toBe(200);
  });
});
