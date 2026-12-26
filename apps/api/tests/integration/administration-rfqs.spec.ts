// Administrative Affairs' requests for quotation over real HTTP, real RBAC and a real database (P3
// plan §12.2), one file grown by each slice of P3. P3.2: drafts — the create from chosen lines of
// approved purchase requests, its edit, its cancel, the register and the record; the item's unit
// lock; the queue's hint; and the purchase request's cancel, refused while an RFQ holds it. P3.3:
// the issue and its yearly number, the close of bidding, the cancel once issued, and the request's
// paper with the signatories in force. P3.5: the procurement policy, its one row and its default,
// two saves meeting on it, and the signatories saved under its key. P3.8: whom the close of bidding
// tells, and the daily reminder of a response day that is over. P4.2: each band's approval number, and
// its chains as the policy's page reads them.
//
// What a mocked spec cannot see: the RFQ filed on the branch its creator's own employee works in,
// under the top bar's choice; what a source says read from the request it names, within the caller's
// `.view` of purchase requests; scope by real grants — a branch's, a department's that reads its
// branch and writes nothing, `own`, which reads nothing; a write's checks in P3 plan §4.2's order;
// two acts meeting on one RFQ, whichever lands first; a number taken by the transaction that issues
// and given back by one that fails; and the year it is taken in, which turns at Cairo's midnight.
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { Types } from 'mongoose';
import {
  AdministrationEvents,
  AdministrationSettingKeys,
  AdministrationTemplates,
  DEFAULT_QUOTATION_BANDS,
  RFQ_HOLDS_PR,
  formatAdministrationNumber,
  type AdministrationCatalogItemDto,
  type AdministrationItemCategoryDto,
  type AdministrationItemDto,
  type AdministrationPolicyBand,
  type AdministrationProcurementPolicyDto,
  type AdministrationPurchaseRequestAwaitingSourcingDto,
  type AdministrationPurchaseRequestDetailDto,
  type AdministrationQuotationDto,
  type AdministrationQuotationUploadDto,
  type AdministrationRfqAwardSheetPaperDto,
  type AdministrationRfqDetailDto,
  type AdministrationRfqDto,
  type AdministrationRfqRequestPaperDto,
  type AdministrationRfqStatus,
  type AdministrationSettingKey,
  type AdministrationSignatoryDto,
  type AdministrationSupplierDetailDto,
  type ApprovalWorkflowDto,
  type CreateRoleAssignment,
  type DataScope,
  type EventEnvelope,
} from '@ecms/contracts';
import { getCache } from '../../src/infrastructure/redis/cache';
import { AuditLogModel } from '../../src/platform/audit/audit.model';
import { subscribe } from '../../src/platform/kernel/event-bus';
import { NotificationModel } from '../../src/platform/notifications/notification.model';
import { NotificationTemplateModel } from '../../src/platform/notifications/notification-template.model';
import { rbacService } from '../../src/platform/rbac';
import { RoleModel } from '../../src/platform/rbac/role.model';
import { BranchModel } from '../../src/platform/organization/branches/branch.model';
import { userService } from '../../src/platform/users';
import { seedAdministration } from '../../src/modules/administration/administration.seed';
import { cairoDayStart, cairoYmd } from '../../src/modules/administration/shared/cairo-day';
import { AdministrationCounterModel } from '../../src/modules/administration/shared/counter.model';
import { documentNumberAt } from '../../src/modules/administration/shared/document-number';
import { administrationProcurementPolicyService } from '../../src/modules/administration/procurement/procurement-policy';
import { AdministrationProcurementPolicyModel } from '../../src/modules/administration/procurement/procurement-policy/procurement-policy.model';
import { administrationProcurementPolicyRepository } from '../../src/modules/administration/procurement/procurement-policy/procurement-policy.repository';
import { registerPurchaseOrderClaimReader } from '../../src/modules/administration/procurement/purchase-requests';
import { AdministrationPurchaseRequestModel } from '../../src/modules/administration/procurement/purchase-requests/purchase-request.model';
import { AdministrationRfqModel } from '../../src/modules/administration/procurement/rfqs/rfq.model';
import { administrationRfqRepository } from '../../src/modules/administration/procurement/rfqs/rfq.repository';
import { rfqSweeps } from '../../src/modules/administration/procurement/rfqs/rfq-sweeps';
import { administrationRfqService } from '../../src/modules/administration/procurement/rfqs/rfq.service';
import type { AuthContext } from '../../src/shared/types';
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
const AWARD = 'administrationRfq.award';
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
/** Who may cancel an approved purchase request. */
let manager: Buyer;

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

type Read = { id: string; version: number };
/** One act on an RFQ as it was read, and the record it leaves. */
const act = (who: Buyer, path: string, rfq: Read, body: Record<string, unknown> = {}) =>
  as(who.token).post(`/rfqs/${rfq.id}/${path}`, { version: rfq.version, ...body });
const acted = async (...args: Parameters<typeof act>): Promise<AdministrationRfqDetailDto> => {
  const res = await act(...args);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return data<AdministrationRfqDetailDto>(res);
};

/** A response time to come, for a draft that is to be issued. */
const LATER = '2099-06-30T12:00:00.000Z';
/** A draft that lacks nothing: a subject, a response time, one supplier, one line of `pr`. */
const complete = async (
  who: Buyer = officer,
  pr?: AdministrationPurchaseRequestDetailDto,
): Promise<AdministrationRfqDetailDto> => {
  const rfq = await draft(who, {
    subject: 'ورق تصوير',
    lines: [{ sources: [source(pr ?? (await approved(undefined, focalB)), 2)] }],
  });
  return edited(who, rfq, { responseDueAt: LATER, supplierIds: [(await supplier()).id] });
};
/** The same, sent to its supplier. */
const issued = async (
  who: Buyer = officer,
  pr?: AdministrationPurchaseRequestDetailDto,
): Promise<AdministrationRfqDetailDto> => acted(who, 'issue', await complete(who, pr));
/** The same once its response time has come, and so its bidding may close. */
const due = async (
  pr?: AdministrationPurchaseRequestDetailDto,
): Promise<AdministrationRfqDetailDto> => {
  const rfq = await issued(officer, pr);
  await plant(rfq.id, { responseDueAt: new Date(Date.now() - 1_000) });
  return rfq;
};

/** The request's paper, for the first supplier the RFQ invites. */
const print = async (
  rfq: AdministrationRfqDetailDto,
  who: Buyer = officer,
): Promise<AdministrationRfqRequestPaperDto> => {
  const res = await as(who.token).post(`/rfqs/${rfq.id}/print`, {
    kind: 'request',
    supplierId: rfq.invitedSuppliers[0]?.supplierId,
  });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return data<AdministrationRfqRequestPaperDto>(res);
};

/** The cancel of an approved purchase request, by a holder of its key (OD-28.3). */
const cancelPr = (pr: AdministrationPurchaseRequestDetailDto) =>
  as(manager.token).post(`/purchase-requests/${pr.id}/cancel`, {
    version: pr.version,
    reason: 'لم تعد الإدارة بحاجة إليه',
  });

/** The series of a Cairo year, this one unless told, and the last number it gave. */
const seriesAt = (at = new Date()) => documentNumberAt('rfq', at).series;
const numbered = (seq: number) => formatAdministrationNumber('rfq', seriesAt().year, seq);
const counter = async (at = new Date()): Promise<number> =>
  (
    await AdministrationCounterModel.findOne({ key: seriesAt(at).key })
      .lean()
      .exec()
  )?.seq ?? -1;

/** What the RFQ events said, by the RFQ. */
const heard: EventEnvelope[] = [];
const announced = (rfqId: string) =>
  heard
    .filter((event) => (event.payload as { rfqId?: string }).rfqId === rfqId)
    .map(({ name, payload }) => ({ name, payload }));

/** Lands `rival` after the next act's checks and before its write (P3 plan §12.2). */
const landFirst = (rival: () => Promise<unknown>): void => {
  vi.spyOn(administrationRfqRepository, 'ensureCollection').mockImplementationOnce(async () => {
    await rival();
  });
};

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
  manager = await buyer(
    'pr-manager',
    [PR_VIEW, 'administrationPurchaseRequest.cancel'],
    'organization',
    {},
    null,
  );
  // The seeded bundle, not a role made for the case: what it holds is what a buyer has (§9.3).
  const signed = await buyer('officer', [], 'own', atA);
  const bundle = await RoleModel.findOne({ key: 'administration-procurement-officer' })
    .lean()
    .exec();
  await rbacService.ensureAssignment(signed.id, String(bundle?._id), 'organization');
  officer = { ...signed, token: await world.login(signed.email) };

  for (const name of [AdministrationEvents.RfqIssued, AdministrationEvents.RfqCancelled]) {
    subscribe(name, 'p3.3-integration', (envelope) => {
      heard.push(envelope);
    });
  }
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
      issuedByUserId: null,
      biddingClosedAt: null,
      biddingClosedByUserId: null,
      cancelledAt: null,
      cancelledByUserId: null,
      cancelReason: null,
      awards: [],
      awardFigures: null,
      awardedAt: null,
      awardedByUserId: null,
      awardSignedCopy: null,
      papers: ['request'],
      orders: [],
      availableActions: [
        { key: 'edit', permission: EDIT, enabled: true, reason: null },
        { key: 'issue', permission: CREATE, enabled: true, reason: null },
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
    // The same draft, without a subject, a response time or a supplier, is as far from its issue;
    // and what has not been issued has no bidding to close.
    refused(await act(officer, 'issue', rfq), 409, 'STALE_DOCUMENT');
    refused(await act(officer, 'issue', now), 422, 'ADMINISTRATION_TRANSITION_BLOCKED');
    const stale = { id: rfq.id, version: 0 };
    const edit = () => as(officer.token).patch(`/rfqs/${rfq.id}`, { version: 0, ...badLine });
    const issue = () => act(officer, 'issue', stale);
    const close = () => act(officer, 'close-bidding', stale);
    const cancel = () => act(officer, 'cancel', stale);
    for (const [status, undefinedThere, staleThere] of [
      ['draft', [close], [edit, issue, cancel]],
      ['issued', [edit, issue], [close, cancel]],
      ['evaluating', [edit, issue, close], [cancel]],
      ['awarded', [edit, issue, close, cancel], []],
      ['cancelled', [edit, issue, close, cancel], []],
    ] as const) {
      await plant(rfq.id, { status });
      for (const one of undefinedThere) {
        refused(await one(), 422, 'ADMINISTRATION_INVALID_TRANSITION', [`status:${status}`]);
      }
      for (const one of staleThere) refused(await one(), 409, 'STALE_DOCUMENT');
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

describe('the issue (RF2; P3 plan §4.2)', () => {
  it('numbers the draft, dates it, takes its words and its signatories as they are now, and is told once', async () => {
    const named = await item();
    const pr = await approved([{ itemId: named.id, qty: 5 }]);
    const invited = await supplier();
    const rfq = await edited(
      officer,
      await draft(officer, { subject: 'أحبار', lines: [{ sources: [source(pr, 5)] }] }),
      { responseDueAt: LATER, supplierIds: [invited.id] },
    );
    // All three are renamed after the draft's last save, so the issue is what reads them again.
    const words = { ar: 'حبر طابعة', en: 'Printer ink' };
    for (const [path, row] of [
      ['items', named],
      ['suppliers', invited],
    ] as const) {
      const res = await as(world.adminToken).patch(`/${path}/${row.id}`, {
        name: words,
        version: row.version,
      });
      expect(res.status, JSON.stringify(res.body)).toBe(200);
    }
    const branchName = { ar: 'فرع أ الجديد', en: 'New Branch A' };
    const nameBranch = (name: { ar: string; en: string }) =>
      BranchModel.updateOne(
        { _id: new Types.ObjectId(world.branchAId) },
        { $set: { name } },
      ).exec();
    await nameBranch(branchName);
    const before = await counter();
    // Its own name again at once, for every other case reads it.
    const sent = await acted(officer, 'issue', rfq).finally(() => nameBranch(rfq.branchName));
    expect(sent).toMatchObject({
      status: 'issued',
      number: numbered(before + 1),
      branchName,
      issuedByUserId: officer.id,
      version: rfq.version + 1,
      lines: [{ lineId: rfq.lines[0]?.lineId, itemName: words, qty: 5 }],
      invitedSuppliers: [{ supplierId: invited.id, name: words }],
      papers: ['request'],
    });
    expect(actsOf(sent)).toEqual(['recordQuotation:on', 'closeBidding:beforeDue', 'cancel:on']);
    expect(await counter()).toBe(before + 1);

    const row = await stored(rfq.id);
    expect(row?.branch.name).toEqual(branchName);
    expect((await print(sent)).branch.name).toEqual(branchName);
    expect(row?.issuedAt).toBeInstanceOf(Date);
    // The Cairo day of the same instant the issue is stamped with (OD-58 A).
    expect(row?.businessDate).toEqual(
      documentNumberAt('rfq', row?.issuedAt ?? new Date()).businessDate,
    );
    expect(row?.signatories).toEqual([
      { role: 'procurementOfficer', title: 'مسؤول المشتريات', name: null },
      { role: 'procurementManager', title: 'مدير المشتريات', name: null },
      { role: 'affairsManager', title: 'مدير الشئون الإدارية', name: null },
    ]);
    expect((await trail(rfq.id)).at(-1)).toMatchObject({
      action: 'statusChange',
      changes: [
        { field: 'status', old: 'draft', new: 'issued' },
        { field: 'number', old: null, new: numbered(before + 1) },
      ],
    });
    expect(announced(rfq.id)).toEqual([
      {
        name: 'administration.rfq.issued',
        payload: {
          rfqId: rfq.id,
          number: numbered(before + 1),
          branchId: world.branchAId,
          lineCount: 1,
          supplierIds: [invited.id],
        },
      },
    ]);
    // Its words are fixed from here, and the request it cites is as it was.
    refused(
      await as(officer.token).patch(`/rfqs/${rfq.id}`, { version: sent.version, notes: 'بعده' }),
      422,
      'ADMINISTRATION_INVALID_TRANSITION',
      ['status:issued'],
    );
    const cited = await AdministrationPurchaseRequestModel.findById(pr.id).lean().exec();
    expect(cited).toMatchObject({ status: 'approved', __v: 0 });
  });

  it('says everything the draft lacks at once, and leaves it a draft with no number taken', async () => {
    const empty = await draft(officer, { lines: [] });
    const before = await counter();
    refused(await act(officer, 'issue', empty), 422, 'ADMINISTRATION_TRANSITION_BLOCKED', [
      'lines:noLines',
      'supplierIds:noSuppliers',
      'subject:missing',
      'responseDueAt:missing',
    ]);
    const passed = await edited(officer, await complete(), {
      responseDueAt: '2026-01-01T09:00:00.000Z',
    });
    refused(await act(officer, 'issue', passed), 422, 'ADMINISTRATION_TRANSITION_BLOCKED', [
      'responseDueAt:notFuture',
    ]);
    for (const rfq of [empty, passed]) {
      expect(await stored(rfq.id)).toMatchObject({
        status: 'draft',
        number: null,
        issuedAt: null,
        signatories: [],
        __v: rfq.version,
      });
      expect(announced(rfq.id)).toEqual([]);
    }
    expect(await counter()).toBe(before);
  });

  it('judges what it cites as it is now: a line since cut, one ordered whole, a request that ended', async () => {
    const pr = await approved([
      { itemId: paper.id, qty: 10 },
      { itemId: pens.id, qty: 4 },
    ]);
    const other = await approved();
    const rfq = await edited(
      officer,
      await draft(officer, {
        subject: 'ورق وأقلام',
        lines: [
          { sources: [source(pr, 10)] },
          { sources: [source(pr, 4, 1)] },
          { sources: [source(other)] },
        ],
      }),
      { responseDueAt: LATER, supplierIds: [(await supplier()).id] },
    );
    const move = (id: string, set: Record<string, unknown>) =>
      AdministrationPurchaseRequestModel.collection.updateOne(
        { _id: new Types.ObjectId(id) },
        { $set: set },
      );
    await move(pr.id, { 'lines.0.cancelledQty': 1, 'lines.1.orderedQty': 4 });
    await move(other.id, { status: 'closed' });
    refused(await act(officer, 'issue', rfq), 422, 'ADMINISTRATION_TRANSITION_BLOCKED', [
      'lines.0.sources.0.qty:qtyTooLarge',
      'lines.1.sources.0.qty:qtyTooLarge',
      'lines.2.sources.0:notSourceable',
    ]);
    // Cut back to what is still to buy, it goes.
    await move(other.id, { status: 'approved' });
    const mended = await edited(officer, rfq, {
      lines: [{ sources: [source(pr, 9)] }, { sources: [source(other)] }],
    });
    expect((await acted(officer, 'issue', mended)).lines.map((line) => line.qty)).toEqual([9, 1]);
  });

  it('refuses an item or a supplier retired since the draft named it, each by its place', async () => {
    const retiring = await item();
    const pr = await approved([
      { itemId: paper.id, qty: 1 },
      { itemId: retiring.id, qty: 1 },
    ]);
    const [stays, goes] = [await supplier(), await supplier()];
    const rfq = await edited(
      officer,
      await draft(officer, {
        subject: 'أصناف',
        lines: [{ sources: [source(pr)] }, { sources: [source(pr, 1, 1)] }],
      }),
      { responseDueAt: LATER, supplierIds: [stays.id, goes.id] },
    );
    await retireSupplier(goes);
    const res = await as(world.adminToken).patch(`/items/${retiring.id}`, {
      isActive: false,
      version: retiring.version,
    });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const before = await counter();
    refused(await act(officer, 'issue', rfq), 422, 'ADMINISTRATION_REFERENCE_INACTIVE', [
      'lines.1.itemId:inactive',
      'supplierIds.1:inactive',
    ]);
    expect(await stored(rfq.id)).toMatchObject({ status: 'draft', number: null });
    expect(await counter()).toBe(before);
  });

  it('takes the version alone: no number, date or signatory is the caller’s to give: 400', async () => {
    const rfq = await complete();
    for (const body of [
      { number: numbered(900) },
      { businessDate: '2026-01-01' },
      { signatories: [] },
    ]) {
      refused(await act(officer, 'issue', rfq, body), 400, 'VALIDATION_FAILED');
    }
    refused(await as(officer.token).post(`/rfqs/${rfq.id}/issue`, {}), 400, 'VALIDATION_FAILED');
  });

  it('two issues of one draft: one is sent, and the other’s number goes back', async () => {
    const rfq = await complete();
    const before = await counter();
    landFirst(() => acted(officer, 'issue', rfq));
    refused(await act(officer, 'issue', rfq), 422, 'ADMINISTRATION_INVALID_TRANSITION', [
      'status:issued',
    ]);
    expect(await stored(rfq.id)).toMatchObject({
      status: 'issued',
      number: numbered(before + 1),
      __v: rfq.version + 1,
    });
    expect(await counter()).toBe(before + 1);
    expect((await trail(rfq.id)).filter((row) => row.action === 'statusChange')).toHaveLength(1);
    expect(announced(rfq.id)).toHaveLength(1);
  });

  it('meets an edit: whichever lands first stands, and an overtaken issue takes no number', async () => {
    const rfq = await complete();
    const before = await counter();
    landFirst(() => edited(officer, rfq, { notes: 'أسبق' }));
    refused(await act(officer, 'issue', rfq), 409, 'STALE_DOCUMENT');
    expect(await stored(rfq.id)).toMatchObject({ status: 'draft', number: null, notes: 'أسبق' });
    expect(await counter()).toBe(before);

    const other = await complete();
    landFirst(() => acted(officer, 'issue', other));
    refused(
      await as(officer.token).patch(`/rfqs/${other.id}`, { version: other.version, notes: 'x' }),
      422,
      'ADMINISTRATION_INVALID_TRANSITION',
      ['status:issued'],
    );
    expect(await stored(other.id)).toMatchObject({ status: 'issued', notes: null });
  });

  it('meets a cancel: a cancelled draft is not issued, and an issued one is cancelled again with its reason', async () => {
    const rfq = await complete();
    const before = await counter();
    landFirst(() => acted(officer, 'cancel', rfq));
    refused(await act(officer, 'issue', rfq), 422, 'ADMINISTRATION_INVALID_TRANSITION', [
      'status:cancelled',
    ]);
    // A draft's cancel takes no number and is no event, and neither does the issue it beat.
    expect(await stored(rfq.id)).toMatchObject({ status: 'cancelled', number: null });
    expect(await counter()).toBe(before);
    expect(announced(rfq.id)).toEqual([]);

    const other = await complete();
    landFirst(() => acted(officer, 'issue', other));
    refused(await act(officer, 'cancel', other), 409, 'STALE_DOCUMENT');
    expect(await stored(other.id)).toMatchObject({ status: 'issued', cancelledAt: null });
    refused(
      await act(officer, 'cancel', { id: other.id, version: other.version + 1 }),
      422,
      'ADMINISTRATION_REASON_REQUIRED',
      ['reason:required'],
    );
  });
});

describe('the RFQ’s number (OD-57 A, OD-58 A; P3 plan §6.5)', () => {
  it('twenty issues at once take twenty numbers, none twice and none skipped', async () => {
    const drafts = await Promise.all(Array.from({ length: 20 }, () => complete()));
    const lacking = await draft(officer, { lines: [] });
    const before = await counter();
    const answers = await Promise.all([
      ...drafts.map((rfq) => act(officer, 'issue', rfq)),
      // One of them a second time, and one its rules refuse: neither leaves a number behind.
      act(officer, 'issue', drafts[0] ?? lacking),
      act(officer, 'issue', lacking),
    ]);
    const lost = answers.filter((res) => res.status !== 200);
    expect(lost.map((res) => `${String(res.status)} ${refusal(res).code}`).sort()).toEqual([
      '422 ADMINISTRATION_INVALID_TRANSITION',
      '422 ADMINISTRATION_TRANSITION_BLOCKED',
    ]);
    const numbers = answers
      .filter((res) => res.status === 200)
      .map((res) => data<AdministrationRfqDetailDto>(res).number);
    expect(numbers.sort()).toEqual(Array.from({ length: 20 }, (_, i) => numbered(before + i + 1)));
    expect(await counter()).toBe(before + 20);
  }, 60_000);

  it('a lost counter comes back above the numbers taken, a cancelled RFQ’s among them', async () => {
    const top = await counter();
    const taken = await draft(officer, { lines: [] });
    await plant(taken.id, { status: 'cancelled', number: numbered(top + 40) });
    await AdministrationCounterModel.deleteOne({ key: seriesAt().key }).exec();
    expect((await issued()).number).toBe(numbered(top + 41));
    expect(await counter()).toBe(top + 41);
  });

  it('the seed, run twice, keeps one counter for the year, at the last number given', async () => {
    const top = await counter();
    await AdministrationCounterModel.deleteOne({ key: seriesAt().key }).exec();
    await seedAdministration();
    await seedAdministration();
    const rows = await AdministrationCounterModel.find({ key: /^rfq:/ }).lean().exec();
    expect(rows.map((row) => [row.key, row.seq])).toEqual([[seriesAt().key, top]]);
  });

  it('begins again with the year, which turns at Cairo’s midnight', async () => {
    // Midnight of 1 January 2032 in Cairo is 22:00 UTC the evening before. The service is asked
    // itself: a session opened today would have expired by then.
    const ctx: AuthContext = {
      userId: officer.id,
      sessionId: 'year-turn',
      branchId: world.branchAId,
      departmentId: deptA,
      sectionId: null,
      locale: 'ar',
      permissions: { [CREATE]: 'organization' },
      permissionVersion: 1,
      isPrivileged: false,
    };
    const drafts = [await complete(), await complete(), await complete()];
    const instants = [
      '2031-12-31T21:59:59.999Z',
      '2031-12-31T22:00:00.000Z',
      '2032-01-01T08:00:00.000Z',
    ];
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      const said: unknown[] = [];
      for (const [i, instant] of instants.entries()) {
        vi.setSystemTime(new Date(instant));
        const { id = '', version = 0 } = drafts[i] ?? {};
        const doc = await administrationRfqService.issue(id, { version }, ctx);
        said.push([doc.number, doc.businessDate?.toISOString(), doc.issuedAt?.toISOString()]);
      }
      expect(said).toEqual([
        ['RFQ-2031-000001', '2031-12-31T00:00:00.000Z', instants[0]],
        ['RFQ-2032-000001', '2032-01-01T00:00:00.000Z', instants[1]],
        ['RFQ-2032-000002', '2032-01-01T00:00:00.000Z', instants[2]],
      ]);
    } finally {
      vi.useRealTimers();
    }
    for (const at of instants) {
      expect(await counter(new Date(at)), at).toBe(at.startsWith('2031-12-31T21') ? 1 : 2);
    }
  });
});

describe('the close of bidding (RF3)', () => {
  it('is refused before the response time, and ends the offers from it', async () => {
    const early = await issued();
    refused(await act(officer, 'close-bidding', early), 422, 'ADMINISTRATION_TRANSITION_BLOCKED', [
      'responseDueAt:notReached',
    ]);
    expect(await stored(early.id)).toMatchObject({ status: 'issued', biddingClosedAt: null });

    const rfq = await due();
    const read = data<AdministrationRfqDetailDto>(await as(officer.token).get(`/rfqs/${rfq.id}`));
    // A late quotation may still be recorded: the close ends the bidding, not the clock.
    expect(actsOf(read)).toEqual(['recordQuotation:on', 'closeBidding:on', 'cancel:on']);
    const closed = await acted(officer, 'close-bidding', rfq);
    expect(closed).toMatchObject({
      status: 'evaluating',
      number: rfq.number,
      biddingClosedByUserId: officer.id,
      version: rfq.version + 1,
      papers: ['request', 'awardSheet'],
    });
    expect(closed.biddingClosedAt).not.toBeNull();
    expect(actsOf(closed)).toEqual(['cancel:on']);
    expect((await trail(rfq.id)).at(-1)).toMatchObject({
      action: 'statusChange',
      changes: [{ field: 'status', old: 'issued', new: 'evaluating' }],
    });
    // The issue's event alone: a close is a notice (below), not an event.
    expect(announced(rfq.id).map((event) => event.name)).toEqual(['administration.rfq.issued']);
  });

  it('meets a cancel, or another close: the later write misses and says what the RFQ became', async () => {
    const rfq = await due();
    landFirst(() => acted(officer, 'cancel', rfq, { reason: 'ألغي الاحتياج' }));
    refused(await act(officer, 'close-bidding', rfq), 422, 'ADMINISTRATION_INVALID_TRANSITION', [
      'status:cancelled',
    ]);
    expect(await stored(rfq.id)).toMatchObject({ status: 'cancelled', biddingClosedAt: null });

    const twice = await due();
    landFirst(() => acted(officer, 'close-bidding', twice));
    refused(await act(officer, 'close-bidding', twice), 422, 'ADMINISTRATION_INVALID_TRANSITION', [
      'status:evaluating',
    ]);
    expect(await stored(twice.id)).toMatchObject({ __v: twice.version + 1 });
    // A cancel the close overtook is read again: the offers it ends are now all in.
    const last = await due();
    landFirst(() => acted(officer, 'close-bidding', last));
    refused(await act(officer, 'cancel', last, { reason: 'سبب' }), 409, 'STALE_DOCUMENT');
    expect(await stored(last.id)).toMatchObject({ status: 'evaluating', cancelReason: null });
  });
});

describe('the cancel once issued (RF6, RF7)', () => {
  it.each([
    [
      'before its bidding closed',
      (pr: AdministrationPurchaseRequestDetailDto) => issued(officer, pr),
      ['request'],
    ],
    [
      'after it',
      async (pr: AdministrationPurchaseRequestDetailDto) =>
        acted(officer, 'close-bidding', await due(pr)),
      ['request', 'awardSheet'],
    ],
  ])(
    '%s: needs its reason, keeps its number and its papers, is told, and lets its request go',
    async (_n, make, papers) => {
      const pr = await approved(undefined, focalB);
      const rfq = await make(pr);
      // Until then it holds the request, whose own cancel names it (OD-28.3).
      const held = await cancelPr(pr);
      refused(held, 422, 'ADMINISTRATION_TRANSITION_BLOCKED', [`rfqs.${rfq.id}:cited`]);
      expect(held.body).toMatchObject({ error: { details: [{ message: rfq.number }] } });

      refused(await act(officer, 'cancel', rfq), 422, 'ADMINISTRATION_REASON_REQUIRED', [
        'reason:required',
      ]);
      expect(await stored(rfq.id)).toMatchObject({ status: rfq.status, __v: rfq.version });

      const ended = await acted(officer, 'cancel', rfq, { reason: 'ألغي الاحتياج' });
      expect(ended).toMatchObject({
        status: 'cancelled',
        number: rfq.number,
        cancelReason: 'ألغي الاحتياج',
        cancelledByUserId: officer.id,
        papers,
        availableActions: [],
      });
      expect((await trail(rfq.id)).at(-1)).toMatchObject({
        action: 'cancel',
        changes: [
          { field: 'status', old: rfq.status, new: 'cancelled' },
          { field: 'reason', old: null, new: 'ألغي الاحتياج' },
        ],
      });
      expect(announced(rfq.id).at(-1)).toEqual({
        name: 'administration.rfq.cancelled',
        payload: {
          rfqId: rfq.id,
          number: rfq.number,
          branchId: world.branchAId,
          lineCount: 1,
          status: 'cancelled',
        },
      });
      const freed = await cancelPr(pr);
      expect(freed.status, JSON.stringify(freed.body)).toBe(200);
      expect((await listed(officer, `&search=${rfq.number ?? ''}`)).map((row) => row.id)).toEqual([
        rfq.id,
      ]);
    },
  );

  it('two cancels of one RFQ: the later misses, and the reason first given stands', async () => {
    const rfq = await issued();
    landFirst(() => acted(officer, 'cancel', rfq, { reason: 'السبب الأول' }));
    refused(
      await act(officer, 'cancel', rfq, { reason: 'السبب الثاني' }),
      422,
      'ADMINISTRATION_INVALID_TRANSITION',
      ['status:cancelled'],
    );
    expect(await stored(rfq.id)).toMatchObject({
      cancelReason: 'السبب الأول',
      __v: rfq.version + 1,
    });
    expect((await trail(rfq.id)).filter((row) => row.action === 'cancel')).toHaveLength(1);
  });

  it('a draft’s takes no number, tells nobody, and asks no reason', async () => {
    const rfq = await complete();
    const before = await counter();
    expect((await acted(officer, 'cancel', rfq)).number).toBeNull();
    expect(await counter()).toBe(before);
    expect(announced(rfq.id)).toEqual([]);
  });
});

describe('the request’s paper (P3 plan §8.2, §8.3)', () => {
  const set = async (key: AdministrationSettingKey, value: string): Promise<void> => {
    const res = await request(world.app)
      .patch('/api/v1/platform/settings/values')
      .set('Authorization', `Bearer ${world.adminToken}`)
      .send({ key, scope: 'organization', value });
    expect(res.status, JSON.stringify(res.body)).toBeLessThan(300);
  };
  /** Who signs the request as the settings ship. */
  const AS_SHIPPED: AdministrationSignatoryDto[] = [
    { role: 'procurementOfficer', title: 'مسؤول المشتريات', name: null },
    { role: 'procurementManager', title: 'مدير المشتريات', name: null },
  ];

  it('a draft’s is unnumbered under who signs now; from the issue on it keeps who signed that day', async () => {
    const rfq = await complete();
    const paperNow = await print(rfq);
    expect(paperNow).toEqual({
      kind: 'request',
      number: null,
      businessDate: null,
      status: 'draft',
      branch: { code: expect.any(String) as string, name: { ar: 'فرع أ', en: 'Branch A' } },
      subject: 'ورق تصوير',
      responseDueAt: LATER,
      cancelledAt: null,
      signatories: AS_SHIPPED,
      supplier: rfq.invitedSuppliers[0],
      notes: null,
      lines: [
        { itemCode: paper.code, itemName: paper.name, unitName: unit.name, qty: 2, notes: null },
      ],
    });
    const old = [
      await issued(),
      await acted(officer, 'close-bidding', await due()),
      await acted(officer, 'cancel', await issued(), { reason: 'ألغي الاحتياج' }),
    ];
    expect(old.map((one) => one.status)).toEqual(['issued', 'evaluating', 'cancelled']);
    try {
      await set(AdministrationSettingKeys.ProcurementManagerTitle, 'رئيس المشتريات');
      await set(AdministrationSettingKeys.ProcurementManagerName, 'مدير تجريبي');
      const renamed = { role: 'procurementManager', title: 'رئيس المشتريات', name: 'مدير تجريبي' };
      expect((await print(rfq)).signatories[1]).toEqual(renamed);
      const sent = await acted(officer, 'issue', rfq);
      const row = await stored(rfq.id);
      expect(await print(sent)).toMatchObject({
        number: sent.number,
        businessDate: row?.businessDate?.toISOString().slice(0, 10),
        status: 'issued',
        signatories: [{ role: 'procurementOfficer' }, renamed],
      });
      for (const one of old) {
        expect((await print(one)).signatories, one.status).toEqual(AS_SHIPPED);
      }
    } finally {
      await set(AdministrationSettingKeys.ProcurementManagerTitle, 'مدير المشتريات');
      await set(AdministrationSettingKeys.ProcurementManagerName, '');
    }
  });

  it('writes nothing and leaves no trail, whoever of the branch’s readers prints it', async () => {
    const clerk = await buyer('printer', [VIEW], 'department', {
      branchId: world.branchAId,
      departmentId: deptA,
    });
    const rfq = await issued();
    const before = await stored(rfq.id);
    expect((await print(rfq, clerk)).number).toBe(rfq.number);
    expect(await stored(rfq.id)).toEqual(before);
    expect((await trail(rfq.id)).map((row) => row.action)).toEqual([
      'create',
      'update',
      'statusChange',
    ]);
  });

  it('is one invited supplier’s, and no award sheet is to be had while bidding is open', async () => {
    const rfq = await issued();
    const ask = (body: Record<string, unknown>) =>
      as(officer.token).post(`/rfqs/${rfq.id}/print`, body);
    refused(
      await ask({ kind: 'request', supplierId: (await supplier()).id }),
      422,
      'ADMINISTRATION_TRANSITION_BLOCKED',
      ['supplierId:notInvited'],
    );
    refused(await ask({ kind: 'awardSheet' }), 422, 'ADMINISTRATION_TRANSITION_BLOCKED', [
      'kind:notAvailable',
    ]);
    for (const body of [{}, { kind: 'request' }, { kind: 'comparison' }]) {
      refused(await ask(body), 400, 'VALIDATION_FAILED');
    }
    // An id is the same id in capitals.
    const shouted = rfq.invitedSuppliers[0]?.supplierId.toUpperCase();
    expect((await ask({ kind: 'request', supplierId: shouted })).status).toBe(200);
  });

  it('after a cancel says when it ended and not why; of a cancelled draft there is none', async () => {
    const rfq = await issued();
    const ended = await acted(officer, 'cancel', rfq, { reason: 'ألغي الاحتياج' });
    const paperNow = await print(ended);
    expect(paperNow).toMatchObject({
      number: rfq.number,
      status: 'cancelled',
      cancelledAt: ended.cancelledAt,
    });
    expect(JSON.stringify(paperNow)).not.toContain('ألغي الاحتياج');

    const unsent = await acted(officer, 'cancel', await complete());
    expect(unsent.papers).toEqual([]);
    refused(
      await as(officer.token).post(`/rfqs/${unsent.id}/print`, {
        kind: 'request',
        supplierId: unsent.invitedSuppliers[0]?.supplierId,
      }),
      422,
      'ADMINISTRATION_TRANSITION_BLOCKED',
      ['kind:notAvailable'],
    );
  });
});

describe('the procurement policy (P3 plan §6.3, §8.3; P3.5)', () => {
  const POLICY = 'administrationProcurementPolicy.manage';
  /** Holds the policy's key company-wide, and no `setting.edit`. */
  let keeper: Buyer;

  beforeAll(async () => {
    keeper = await buyer('policy-keeper', [POLICY], 'organization', {}, null);
  });

  const read = async (activeBranchId?: string): Promise<AdministrationProcurementPolicyDto> => {
    const res = await as(keeper.token, activeBranchId).get('/procurement-policy');
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    return data<AdministrationProcurementPolicyDto>(res);
  };
  const save = (version: number, quotationBands: readonly AdministrationPolicyBand[]) =>
    as(keeper.token).patch('/procurement-policy', { version, quotationBands });
  const saved = async (
    ...args: Parameters<typeof save>
  ): Promise<AdministrationProcurementPolicyDto> => {
    const res = await save(...args);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    return data<AdministrationProcurementPolicyDto>(res);
  };
  /** Two bands as they are sent: the open one keeps the shipped band's approval number (P4.2). */
  const upTo = (limit: number, below: number, above: number): AdministrationPolicyBand[] => [
    { upTo: limit, minimumQuotations: below, approvalBand: 2 },
    { upTo: null, minimumQuotations: above, approvalBand: 1 },
  ];
  /** The default, as a page that read it sends it back. */
  const SHIPPED_BANDS = DEFAULT_QUOTATION_BANDS.map((band) => ({ ...band, approvalBand: 1 }));
  const rows = () => AdministrationProcurementPolicyModel.find({}).lean().exec();
  /** The policy's own trail, or the signatory settings', oldest first. */
  const trailOf = (moduleId: string, entityType: string, entityId: string | RegExp) =>
    AuditLogModel.find({
      'entityRef.moduleId': moduleId,
      'entityRef.entityType': entityType,
      'entityRef.entityId': entityId,
    })
      .sort({ _id: 1 })
      .lean()
      .exec();
  const edits = () => trailOf('administration', 'procurementPolicy', /./);
  const settingRows = () => trailOf('platform', 'setting', /^administration\.signatory\./);

  describe('its one row', () => {
    /** As a deployment whose seed could not write it. */
    const unseeded = async (): Promise<void> => {
      await AdministrationProcurementPolicyModel.collection.deleteMany({});
      vi.spyOn(administrationProcurementPolicyRepository, 'create').mockRejectedValueOnce(
        new Error('the seed could not write'),
      );
      await seedAdministration();
      expect(await rows()).toEqual([]);
    };
    const shipped = {
      key: 'organization',
      quotationBands: [{ upToMinor: null, minimumQuotations: 3, approvalBand: 1 }],
      currency: 'EGP',
      createdBy: null,
      __v: 0,
    };

    it('is seeded with the default, once, and no later boot touches it, edited or not', async () => {
      const [first, ...others] = await rows();
      expect(first).toMatchObject(shipped);
      expect(others).toEqual([]);
      await seedAdministration();
      expect(await rows()).toEqual([first]);
      await saved(0, SHIPPED_BANDS);
      expect(await rows()).toEqual([first]);

      await saved(0, upTo(50_000, 1, 3));
      const edited = await rows();
      expect(edited).toMatchObject([{ _id: first?._id, __v: 1 }]);
      await seedAdministration();
      expect(await rows()).toEqual(edited);
    });

    it('is written by the first read when the seed failed, as nobody’s act', async () => {
      await unseeded();
      const answers = await Promise.all([read(), read(), read(), read()]);
      for (const answer of answers) {
        expect(answer).toMatchObject({ quotationBands: SHIPPED_BANDS, version: 0 });
      }
      const [row, ...others] = await rows();
      expect(row).toMatchObject(shipped);
      expect(others).toEqual([]);
      expect(await trailOf('administration', 'procurementPolicy', String(row?._id))).toEqual([]);
    });

    it('is the other reader’s when two write it at once', async () => {
      await unseeded();
      // Another process writes it after this read found none and before its own insert.
      vi.spyOn(
        administrationProcurementPolicyRepository,
        'ensureCollection',
      ).mockImplementationOnce(async () => {
        await administrationProcurementPolicyService.ensure();
      });
      expect(await read()).toMatchObject({ quotationBands: SHIPPED_BANDS, version: 0 });
      expect(await rows()).toHaveLength(1);
    });
  });

  describe('its bands', () => {
    it('are read and saved in pounds, with one audit row holding them before and after', async () => {
      const before = await read();
      const [stored] = await rows();
      const trailBefore = (await edits()).length;
      const after = await saved(before.version, upTo(1_000.25, 2, 4));
      expect(after).toMatchObject({
        quotationBands: upTo(1_000.25, 2, 4),
        version: before.version + 1,
      });
      // Read the same from the page, whatever branch the top bar names: the policy has none.
      expect(await read()).toEqual(after);
      expect(await read(world.branchBId)).toEqual(after);
      const [row] = await rows();
      expect(row).toMatchObject({
        quotationBands: [
          { upToMinor: 100_025, minimumQuotations: 2, approvalBand: 2 },
          { upToMinor: null, minimumQuotations: 4, approvalBand: 1 },
        ],
        updatedBy: new Types.ObjectId(keeper.id),
      });
      const written = (await edits()).slice(trailBefore);
      expect(written).toHaveLength(1);
      expect(written[0]).toMatchObject({
        action: 'update',
        entityRef: { entityId: String(row?._id) },
        actor: { userId: new Types.ObjectId(keeper.id) },
        changes: [
          { field: 'quotationBands', old: stored?.quotationBands, new: row?.quotationBands },
        ],
      });
      // The same bands again change nothing, the version included: no open page is told of a save
      // that leaves no row, and its next one must not be refused for it.
      expect(await saved(after.version, upTo(1_000.25, 2, 4))).toEqual(after);
      expect(await rows()).toEqual([row]);
      expect((await edits()).slice(trailBefore)).toHaveLength(1);
    });

    it('are refused out of order, without an open band or without their numbers: 400, and the policy stands', async () => {
      const { version } = await read();
      const before = await rows();
      const band = (limit: number | null) => ({
        upTo: limit,
        minimumQuotations: 3,
        approvalBand: null,
      });
      // What a page loaded before the approval numbers sends: it would move every band off its chain.
      const unnumbered = await as(keeper.token).patch('/procurement-policy', {
        version,
        quotationBands: DEFAULT_QUOTATION_BANDS,
      });
      refused(unnumbered, 400, 'VALIDATION_FAILED');
      for (const bands of [
        [],
        [band(100)],
        [band(200), band(100), band(null)],
        [band(null), band(null)],
      ]) {
        refused(await save(version, bands), 400, 'VALIDATION_FAILED');
      }
      expect(await rows()).toEqual(before);
    });

    it('show who approves a band’s orders, set on the platform’s own screen, to a keeper who may not open it (P4.2)', async () => {
      const chains = (token: string) =>
        request(world.app)
          .get('/api/v1/platform/approvals')
          .set('Authorization', `Bearer ${token}`);
      const chained = async (band: number, isActive = true): Promise<string> => {
        const res = await request(world.app)
          .put('/api/v1/platform/approvals')
          .set('Authorization', `Bearer ${world.adminToken}`)
          .send({
            requestType: `administration.purchaseOrder.band${band}`,
            departmentCatalogId: null,
            branchId: null,
            steps: [
              {
                permissionKey: 'administrationPurchaseOrder.approve',
                level: 'organization',
                label: { ar: 'المدير العام', en: 'General manager' },
              },
            ],
            isActive,
            basedOn: null,
          });
        expect(res.status, JSON.stringify(res.body)).toBe(200);
        return data<ApprovalWorkflowDto>(res).id;
      };
      const opened = await saved((await read()).version, SHIPPED_BANDS);
      expect(opened.quotationBands).toMatchObject([{ approvalBand: 1, chains: [] }]);
      const set = [await chained(1), await chained(2, false)];
      expect((await chains(keeper.token)).status).toBe(403);

      // A band added now: neither band 1's chain nor band 2's, switched off, becomes its own.
      const { quotationBands } = await saved(opened.version, [
        { upTo: 5_000, minimumQuotations: 1, approvalBand: null },
        ...SHIPPED_BANDS,
      ]);
      expect(quotationBands).toEqual([
        { upTo: 5_000, minimumQuotations: 1, approvalBand: 3, chains: [] },
        {
          upTo: null,
          minimumQuotations: 3,
          approvalBand: 1,
          chains: [
            {
              department: null,
              branch: null,
              rungs: [
                { level: 'organization', label: { ar: 'المدير العام', en: 'General manager' } },
              ],
            },
          ],
        },
      ]);
      expect((await read()).quotationBands).toEqual(quotationBands);
      // Nor when a page left open sends band 2 under its old number, after somebody removed it.
      const without = await saved((await read()).version, SHIPPED_BANDS);
      const back = await saved(without.version, [
        { upTo: 5_000, minimumQuotations: 1, approvalBand: 2 },
        ...SHIPPED_BANDS,
      ]);
      expect(back.quotationBands).toEqual(quotationBands);

      for (const id of set) {
        const res = await request(world.app)
          .delete(`/api/v1/platform/approvals/${id}`)
          .set('Authorization', `Bearer ${world.adminToken}`);
        expect(res.status, JSON.stringify(res.body)).toBeLessThan(300);
      }
      expect((await read()).quotationBands.map(({ chains: left }) => left)).toEqual([[], []]);
    });

    it('a save against a version the policy has left is 409, and writes nothing', async () => {
      const { version } = await read();
      await saved(version, upTo(2_000, 1, 2));
      const before = [await rows(), (await edits()).length];
      refused(await save(version, upTo(3_000, 1, 5)), 409, 'STALE_DOCUMENT');
      expect([await rows(), (await edits()).length]).toEqual(before);
    });

    it('of two saves at once the first to land stands, and the other is 409', async () => {
      const { version } = await read();
      const trailBefore = (await edits()).length;
      // The rival lands after this save's checks and before its write.
      vi.spyOn(
        administrationProcurementPolicyRepository,
        'ensureCollection',
      ).mockImplementationOnce(async () => {
        await saved(version, upTo(4_000, 1, 2));
      });
      refused(await save(version, upTo(5_000, 1, 9)), 409, 'STALE_DOCUMENT');
      expect(await read()).toMatchObject({
        quotationBands: upTo(4_000, 1, 2),
        version: version + 1,
      });
      // And with neither held back.
      const pair = await Promise.all([
        save(version + 1, upTo(6_000, 1, 2)),
        save(version + 1, upTo(7_000, 1, 2)),
      ]);
      expect(pair.map((res) => res.status).sort()).toEqual([200, 409]);
      expect((await read()).version).toBe(version + 2);
      expect((await edits()).slice(trailBefore)).toHaveLength(2);
    });
  });

  describe('who signs the papers', () => {
    const SHIPPED: AdministrationSignatoryDto[] = [
      { role: 'procurementOfficer', title: 'مسؤول المشتريات', name: null },
      { role: 'procurementManager', title: 'مدير المشتريات', name: null },
      { role: 'affairsManager', title: 'مدير الشئون الإدارية', name: null },
    ];
    const sign = (...signatories: Record<string, unknown>[]) =>
      as(keeper.token).patch('/procurement-policy/signatories', { signatories });
    const signed = async (...args: Parameters<typeof sign>): Promise<void> => {
      const res = await sign(...args);
      expect(res.status, JSON.stringify(res.body)).toBe(204);
    };
    /** The whole card sent, as a page that does not know what changed would. */
    const whole = (signatories: AdministrationSignatoryDto[]) =>
      signatories.map(({ role, title, name }) => ({ role, title, name: name ?? '' }));

    afterEach(async () => {
      await signed(...whole(SHIPPED));
    });

    it('one value of six is one write and one row, the caller’s, without `setting.edit`', async () => {
      expect((await read()).signatories).toEqual(SHIPPED);
      const { version } = await read();
      const before = (await settingRows()).length;
      const [officerNow, managerNow, affairsNow] = SHIPPED;
      const renamed = [officerNow, { ...managerNow, name: 'مدير تجريبي' }, affairsNow];
      await signed(...whole(renamed as AdministrationSignatoryDto[]));
      const written = (await settingRows()).slice(before);
      expect(written).toHaveLength(1);
      expect(written[0]).toMatchObject({
        action: 'settingChanged',
        entityRef: { entityId: AdministrationSettingKeys.ProcurementManagerName },
        actor: { userId: new Types.ObjectId(keeper.id) },
        changes: [{ new: 'مدير تجريبي' }],
      });
      // The policy itself has not moved: its bands' next save still holds the version it read.
      expect(await read()).toMatchObject({ signatories: renamed, version });

      // Their key opens the settings for this and nothing else.
      refused(
        await request(world.app)
          .patch('/api/v1/platform/settings/values')
          .set('Authorization', `Bearer ${keeper.token}`)
          .send({
            key: AdministrationSettingKeys.ProcurementManagerName,
            scope: 'organization',
            value: 'اسم آخر',
          }),
        403,
        'FORBIDDEN',
      );
    });

    it('two values changed in one save are a row each', async () => {
      const before = (await settingRows()).length;
      const [officerNow, managerNow, affairsNow] = whole(SHIPPED);
      await signed(
        { ...officerNow, name: 'موظف تجريبي' },
        { ...managerNow, title: 'رئيس المشتريات' },
        { ...affairsNow },
      );
      const written = (await settingRows()).slice(before);
      expect(
        written.map(({ action, entityRef, actor, changes }) => [
          action,
          entityRef.entityId,
          String(actor.userId),
          changes.map((change) => change.new),
        ]),
      ).toEqual([
        [
          'settingChanged',
          AdministrationSettingKeys.ProcurementOfficerName,
          keeper.id,
          ['موظف تجريبي'],
        ],
        [
          'settingChanged',
          AdministrationSettingKeys.ProcurementManagerTitle,
          keeper.id,
          ['رئيس المشتريات'],
        ],
      ]);
    });

    it('a save that changes nothing writes nothing', async () => {
      const before = (await settingRows()).length;
      await signed(...whole(SHIPPED));
      await signed();
      expect(await settingRows()).toHaveLength(before);
    });

    it('is judged by the stored value: one put back is written while the cache still holds it', async () => {
      const key = `settings:${AdministrationSettingKeys.ProcurementManagerName}:u:-:b:-`;
      await signed({ role: 'procurementManager', name: 'اسم أول' });
      expect((await read()).signatories[1]?.name).toBe('اسم أول');
      const old = await getCache().get(key);
      expect(old).toContain('اسم أول');
      await signed({ role: 'procurementManager', name: 'اسم ثان' });
      // A reader that had read the first name before that save, and caches it after.
      await getCache().set(key, old ?? '', 60);
      const before = (await settingRows()).length;
      await signed({ role: 'procurementManager', name: 'اسم أول' });
      const written = (await settingRows()).slice(before);
      expect(written.map(({ changes }) => changes)).toMatchObject([
        [{ old: 'اسم ثان', new: 'اسم أول' }],
      ]);
      expect((await read()).signatories[1]?.name).toBe('اسم أول');
    });

    it('cut short after its write, with the old name still cached, is completed by saving again', async () => {
      const renamed = { role: 'procurementManager', name: 'اسم ثان' };
      await signed({ ...renamed, name: 'اسم أول' });
      expect((await read()).signatories[1]?.name).toBe('اسم أول');
      const draft = await complete();
      const before = (await settingRows()).length;

      // The value is stored, then the cache fails to clear: the old name is in force until the next
      // save, or until its minute is over.
      vi.spyOn(getCache(), 'delByPrefix').mockRejectedValueOnce(new Error('the cache is down'));
      refused(await sign(renamed), 500, 'INTERNAL');
      expect((await read()).signatories[1]?.name).toBe('اسم أول');
      expect(await settingRows()).toHaveLength(before);

      await signed(renamed);
      expect((await read()).signatories[1]?.name).toBe('اسم ثان');
      expect((await print(await acted(officer, 'issue', draft))).signatories[1]?.name).toBe(
        'اسم ثان',
      );
      // The first save's row was lost with it; this one's names the value stored on both sides.
      const written = (await settingRows()).slice(before);
      expect(written.map(({ changes }) => changes)).toMatchObject([
        [{ old: 'اسم ثان', new: 'اسم ثان' }],
      ]);

      // Stored and in force: the same name once more is no change.
      await signed(renamed);
      expect(await settingRows()).toHaveLength(before + 1);
    });

    it('a value not sent stays, a blank name is taken, and a blank title is 400', async () => {
      await signed({ role: 'affairsManager', title: 'رئيس الشئون الإدارية', name: 'اسم أول' });
      // Someone whose page still shows the first name renames the office alone.
      await signed({ role: 'affairsManager', title: 'مدير عام الشئون الإدارية' });
      expect((await read()).signatories[2]).toEqual({
        role: 'affairsManager',
        title: 'مدير عام الشئون الإدارية',
        name: 'اسم أول',
      });
      await signed({ role: 'affairsManager', name: '  ' });
      expect((await read()).signatories[2]?.name).toBeNull();

      const before = (await settingRows()).length;
      for (const entries of [
        [{ role: 'affairsManager', title: '  ' }],
        [{ role: 'affairsManager' }],
        [
          { role: 'affairsManager', name: 'أ' },
          { role: 'affairsManager', name: 'ب' },
        ],
        // One refused value refuses the whole save.
        [
          { role: 'procurementOfficer', name: 'أ' },
          { role: 'affairsManager', name: 'م'.repeat(161) },
        ],
      ]) {
        refused(await sign(...entries), 400, 'VALIDATION_FAILED');
      }
      expect(await settingRows()).toHaveLength(before);
    });

    it('a draft’s paper and the next issue carry the new names; an RFQ already issued keeps its own', async () => {
      const old = await issued();
      const next = await complete();
      await signed(
        { role: 'procurementOfficer', name: 'موظف تجريبي' },
        { role: 'procurementManager', title: 'رئيس المشتريات' },
      );
      const now = [
        { role: 'procurementOfficer', title: 'مسؤول المشتريات', name: 'موظف تجريبي' },
        { role: 'procurementManager', title: 'رئيس المشتريات', name: null },
      ];
      expect((await print(next)).signatories).toEqual(now);
      expect((await print(await acted(officer, 'issue', next))).signatories).toEqual(now);
      expect((await print(old)).signatories).toEqual(SHIPPED.slice(0, 2));
    });

    it('the award sheet carries the names its RFQ was issued with, whatever was saved since', async () => {
      await signed({ role: 'procurementManager', name: 'مدير تجريبي' });
      const asIssued = (await read()).signatories;
      expect(asIssued[1]?.name).toBe('مدير تجريبي');
      const rfq = await due();
      await signed(
        { role: 'procurementManager', name: 'مدير لاحق' },
        { role: 'affairsManager', title: 'رئيس الشئون الإدارية', name: 'رئيس لاحق' },
      );
      await acted(officer, 'close-bidding', rfq);
      const sheet = await as(officer.token).post(`/rfqs/${rfq.id}/print`, { kind: 'awardSheet' });
      expect(sheet.status, JSON.stringify(sheet.body)).toBe(200);
      expect(data<AdministrationRfqAwardSheetPaperDto>(sheet).signatories).toEqual(asIssued);
    });
  });

  it('is its key’s alone, at organization scope: a branch’s holder, a delegate and `setting.edit` are 403 on all three', async () => {
    const here = { branchId: world.branchAId, departmentId: deptA };
    const local = await buyer('policy-branch', [POLICY], 'branch', here);
    const editor = await buyer('policy-settings', ['setting.edit'], 'organization', {}, null);
    const deputy = await buyer('policy-deputy', [], 'own', here);
    const delegation = await request(world.app)
      .put(`/api/v1/platform/delegations/users/${deputy.id}/grants`)
      .set('Authorization', `Bearer ${world.adminToken}`)
      .send({ ...here, permissionKeys: [POLICY] });
    expect(delegation.status, JSON.stringify(delegation.body)).toBe(200);
    const delegated = await world.login(deputy.email);

    const { version, signatories } = await read();
    const before = [await rows(), (await settingRows()).length];
    for (const [who, token] of Object.entries({
      local: local.token,
      delegated,
      editor: editor.token,
      outsider: world.outsiderToken,
    })) {
      for (const answer of [
        as(token).get('/procurement-policy'),
        as(token).patch('/procurement-policy', {
          version,
          quotationBands: SHIPPED_BANDS,
        }),
        as(token).patch('/procurement-policy/signatories', {
          signatories: [{ role: 'procurementOfficer', name: 'اسم' }],
        }),
      ]) {
        const res = await answer;
        expect(res.status, `${who}: ${JSON.stringify(res.body)}`).toBe(403);
        expect(refusal(res).code, who).toBe('FORBIDDEN');
      }
    }
    expect([await rows(), (await settingRows()).length]).toEqual(before);
    expect((await read()).signatories).toEqual(signatories);
    expect((await request(world.app).get('/api/v1/administration/procurement-policy')).status).toBe(
      401,
    );
  });
});

describe('who reads and who writes (P3 plan §4.2; design §7.2)', () => {
  let inA: AdministrationRfqDetailDto;
  let inB: AdministrationRfqDetailDto;

  beforeAll(async () => {
    inA = await anyDraft(officer);
    inB = await anyDraft(buyerB);
  });

  it('a branch’s buyer has their branch’s RFQs alone; another branch’s is 404 to read, print or change', async () => {
    const rows = await listed(buyerB);
    expect(rows.map((row) => row.id)).toContain(inB.id);
    expect(new Set(rows.map((row) => row.branchId))).toEqual(new Set([world.branchBId]));
    for (const answer of [
      as(buyerB.token).get(`/rfqs/${inA.id}`),
      as(buyerB.token).patch(`/rfqs/${inA.id}`, { version: inA.version }),
      act(buyerB, 'issue', inA),
      act(buyerB, 'close-bidding', inA),
      act(buyerB, 'cancel', inA),
      as(buyerB.token).post(`/rfqs/${inA.id}/print`, { kind: 'awardSheet' }),
    ]) {
      refused(await answer, 404, 'NOT_FOUND');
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
      'issue:outOfReach',
      'cancel:outOfReach',
    ]);
    refused(await as(clerk.token).get(`/rfqs/${inB.id}`), 404, 'NOT_FOUND');
    for (const answer of [
      as(clerk.token).post('/rfqs', { lines: [{ sources: [source(await approved())] }] }),
      as(clerk.token).patch(`/rfqs/${inA.id}`, { version: inA.version, notes: 'x' }),
      act(clerk, 'issue', inA),
      act(clerk, 'close-bidding', inA),
      act(clerk, 'cancel', inA),
    ]) {
      refused(await answer, 403, 'FORBIDDEN');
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

  it('each route asks for its own key: `.view` alone reads and prints, and no key of the module does nothing', async () => {
    const reader = await buyer('reader', [VIEW], 'organization', {}, null);
    const res = await as(reader.token).get(`/rfqs/${inA.id}`);
    expect(actsOf(data<AdministrationRfqDetailDto>(res))).toEqual([]);
    const writes = (token: string) => [
      as(token).post('/rfqs', { lines: [] }),
      as(token).patch(`/rfqs/${inA.id}`, { version: inA.version }),
      ...['issue', 'close-bidding', 'cancel'].map((path) =>
        as(token).post(`/rfqs/${inA.id}/${path}`, { version: inA.version }),
      ),
    ];
    const print = (token: string) =>
      as(token).post(`/rfqs/${inA.id}/print`, { kind: 'awardSheet' });
    for (const answer of writes(reader.token)) refused(await answer, 403, 'FORBIDDEN');
    // Past the key: refused for the paper, which this RFQ does not have.
    refused(await print(reader.token), 422, 'ADMINISTRATION_TRANSITION_BLOCKED', [
      'kind:notAvailable',
    ]);
    for (const answer of [
      ...writes(world.outsiderToken),
      print(world.outsiderToken),
      as(world.outsiderToken).get('/rfqs'),
      as(world.outsiderToken).get(`/rfqs/${inA.id}`),
    ]) {
      refused(await answer, 403, 'FORBIDDEN');
    }
    expect((await request(world.app).get('/api/v1/administration/rfqs')).status).toBe(401);
  });

  it('the issue is the create key’s; the close and the cancel are the edit key’s', async () => {
    const here = { branchId: world.branchAId, departmentId: deptA };
    const sender = await buyer('sender', [VIEW, CREATE], 'branch', here);
    const editor = await buyer('editor', [VIEW, EDIT], 'branch', here);
    const rfq = await complete();
    refused(await act(editor, 'issue', rfq), 403, 'FORBIDDEN');
    // Neither reads purchase requests: what the draft cites is judged by the server (§4.2).
    const sent = await acted(sender, 'issue', rfq);
    expect([sent.issuedByUserId, actsOf(sent)]).toEqual([sender.id, []]);
    await plant(rfq.id, { responseDueAt: new Date(Date.now() - 1_000) });
    refused(await act(sender, 'close-bidding', sent), 403, 'FORBIDDEN');
    refused(await act(sender, 'cancel', sent, { reason: 'سبب' }), 403, 'FORBIDDEN');
    expect((await acted(editor, 'close-bidding', sent)).biddingClosedByUserId).toBe(editor.id);
  });

  it('a writer who may not open the RFQ is answered 204 to every act, and each write stands', async () => {
    const here = { branchId: world.branchAId, departmentId: deptA };
    const writer = await buyer('blind', [PR_VIEW, CREATE, EDIT], 'organization', here);
    const blind = (res: Answer): void => {
      expect(res.status, JSON.stringify(res.body)).toBe(204);
      expect(res.body).toEqual({});
    };
    blind(
      await as(writer.token).post('/rfqs', { lines: [{ sources: [source(await approved())] }] }),
    );
    const rfq = await AdministrationRfqModel.findOne({ createdBy: writer.id }).lean().exec();
    const id = String(rfq?._id);
    blind(
      await as(writer.token).patch(`/rfqs/${id}`, {
        version: 0,
        subject: 'دون عرض',
        responseDueAt: LATER,
        supplierIds: [(await supplier()).id],
      }),
    );
    blind(await act(writer, 'issue', { id, version: 1 }));
    await plant(id, { responseDueAt: new Date(Date.now() - 1_000) });
    blind(await act(writer, 'close-bidding', { id, version: 2 }));
    blind(await act(writer, 'cancel', { id, version: 3 }, { reason: 'ألغي الاحتياج' }));
    const by = new Types.ObjectId(writer.id);
    expect(await stored(id)).toMatchObject({
      status: 'cancelled',
      subject: 'دون عرض',
      issuedByUserId: by,
      biddingClosedByUserId: by,
      cancelledByUserId: by,
      __v: 4,
    });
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
    // As an award leaves it, which chose an offer for the first line, and none for the second.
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

  it('what is left of it: a line an RFQ holds refuses, and a line none holds may be cancelled (P4.3; P4 plan §7.7)', async () => {
    const pr = await approved([
      { itemId: paper.id, qty: 10 },
      { itemId: pens.id, qty: 4 },
    ]);
    // Something of the first line is ordered already, as an order would leave it.
    await AdministrationPurchaseRequestModel.collection.updateOne(
      { _id: new Types.ObjectId(pr.id) },
      { $set: { 'lines.0.orderedQty': 6, orderStatus: 'partiallyOrdered' } },
    );
    // And as one that still waits for its goods: with none, the last cancel would close the request.
    registerPurchaseOrderClaimReader(() => Promise.resolve(new Set([pr.id])));
    const held = await draft(officer, { lines: [{ sources: [source(pr, 2)] }] });
    const cancelLeft = (version: number, lines?: { lineId: string | undefined; qty: number }[]) =>
      as(manager.token).post(`/purchase-requests/${pr.id}/cancel-remainder`, {
        version,
        reason: 'الباقي متوفر',
        ...(lines === undefined ? {} : { lines }),
      });
    const [papers, penLine] = pr.lines;
    for (const res of [
      await cancelLeft(pr.version),
      await cancelLeft(pr.version, [{ lineId: papers?.lineId, qty: 1 }]),
    ]) {
      refused(res, 422, 'ADMINISTRATION_TRANSITION_BLOCKED', [`rfqs.${held.id}:cited`]);
    }
    // More asked than is open of a line that is also held: one answer says both (P4 plan §4.2).
    refused(
      await cancelLeft(pr.version, [{ lineId: papers?.lineId, qty: 5 }]),
      422,
      'ADMINISTRATION_TRANSITION_BLOCKED',
      ['lines.0.qty:qtyTooLarge', `rfqs.${held.id}:cited`],
    );
    const passed = await cancelLeft(pr.version, [{ lineId: penLine?.lineId, qty: 4 }]);
    expect(passed.status, JSON.stringify(passed.body)).toBe(200);
    // Awarded, it holds nothing: what the award did not choose may go.
    await plant(held.id, { status: 'awarded', number: 'RFQ-2025-000013' });
    const rest = await cancelLeft(pr.version + 1);
    expect(rest.status, JSON.stringify(rest.body)).toBe(200);
    const after = data<AdministrationPurchaseRequestDetailDto>(rest);
    expect(after.lines.map((line) => [line.orderedQty, line.cancelledQty])).toEqual([
      [6, 4],
      [0, 4],
    ]);
    expect(after).toMatchObject({ status: 'approved', orderStatus: 'fullyOrdered' });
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

// P3.8 — whom an RFQ tells (P3 plan §11): the holders of its award, at the close; and whoever issued
// it, once, when its response day is over and its bidding still open. The sweep is run as the
// scheduler runs it, through the platform's run-now route, unless a case needs two runs or a clock.
describe('the RFQ’s notices (P3 plan §11; P3.8)', () => {
  const TASK = 'administration.rfqBiddingDue';
  const AWAITING = AdministrationTemplates.RfqAwaitingAward;
  const DUE = AdministrationTemplates.RfqBiddingDue;
  const DAY = 24 * 60 * 60 * 1000;

  const notices = (template: string, rfqId: string) =>
    NotificationModel.find({ templateKey: template, 'entityRef.entityId': rfqId }).lean().exec();
  /** Whom one notice of one RFQ reached, a person as often as they were told. */
  const told = async (template: string, rfqId: string): Promise<string[]> =>
    (await notices(template, rfqId)).map((notice) => String(notice.recipientUserId)).sort();

  const grant = async (
    who: Buyer,
    keys: string[],
    scope: DataScope,
    reach: Partial<CreateRoleAssignment> = {},
  ): Promise<string> => {
    serial += 1;
    const role = await rbacService.createRole(
      {
        name: { en: `RFQ grant ${String(serial)}`, ar: `صلاحية عروض ${String(serial)}` },
        permissionKeys: keys,
      },
      world.adminId,
    );
    const assigned = await rbacService.assignRole(
      { userId: who.id, roleId: String(role._id), scope, ...reach },
      world.adminId,
    );
    return String(assigned._id);
  };

  /** The record at the version it stands at now: every act on a quotation raises it. */
  const reread = async (id: string): Promise<AdministrationRfqDetailDto> => {
    const res = await as(officer.token).get(`/rfqs/${id}`);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    return data<AdministrationRfqDetailDto>(res);
  };
  /** An RFQ whose response time has come, with its supplier's offer recorded, as it now stands. */
  const offered = async (
    over: Record<string, unknown> = {},
  ): Promise<{ rfq: AdministrationRfqDetailDto; quotation: AdministrationQuotationDto }> => {
    const { id, invitedSuppliers, lines } = await due();
    const file = await as(officer.token).upload(
      `/rfqs/${id}/quotations/file`,
      {},
      {
        buffer: Buffer.from('%PDF-1.4 offer'),
        filename: 'عرض.pdf',
        contentType: 'application/pdf',
      },
    );
    expect(file.status, JSON.stringify(file.body)).toBe(201);
    const recorded = await as(officer.token).post(`/rfqs/${id}/quotations`, {
      supplierId: invitedSuppliers[0]?.supplierId,
      validUntil: '2099-06-30',
      currency: 'EGP',
      tax: 0,
      total: 100,
      fileId: data<AdministrationQuotationUploadDto>(file).fileId,
      lines: [{ rfqLineId: lines[0]?.lineId, offeredQty: 2, unitPrice: 50 }],
      ...over,
    });
    expect(recorded.status, JSON.stringify(recorded.body)).toBe(201);
    return { rfq: await reread(id), quotation: data<AdministrationQuotationDto>(recorded) };
  };

  /** One template taken out of use for as long as `during` runs: a real send that fails. */
  const without = async (template: string, during: () => Promise<void>): Promise<void> => {
    const set = (status: 'active' | 'inactive') =>
      NotificationTemplateModel.updateOne({ key: template, isLatest: true }, { status }).exec();
    await set('inactive');
    try {
      await during();
    } finally {
      await set('active');
    }
  };

  describe('bidding closed, to whoever may award it', () => {
    it('tells every holder of `.award` at organization scope who may open it once, the closer among them, and nobody else', async () => {
      const here = { branchId: world.branchAId, departmentId: deptA };
      // Who closes it holds the award as well, and twice: the seeded manager's bundle, and a role.
      const closer = await buyer('award-closer', [], 'own', here);
      const bundle = await RoleModel.findOne({ key: 'administration-procurement-manager' })
        .lean()
        .exec();
      await rbacService.ensureAssignment(closer.id, String(bundle?._id), 'organization');
      await grant(closer, [AWARD], 'organization');
      closer.token = await world.login(closer.email);
      // The key alone, at organization scope: it opens no RFQ, so there is nothing to tell of one.
      const blind = await buyer('award-blind', [AWARD], 'organization', {}, null);
      // The key over the RFQ's own branch, over every branch, or delegated: none is the audience.
      const branch = await buyer('award-branch', [VIEW, AWARD], 'branch', here);
      const everyBranch = await buyer('award-every-branch', [], 'own', here);
      await grant(everyBranch, [VIEW, AWARD], 'branch', { allBranches: true });
      const deputy = await buyer('award-deputy', [], 'own', here);
      const delegation = await request(world.app)
        .put(`/api/v1/platform/delegations/users/${deputy.id}/grants`)
        .set('Authorization', `Bearer ${world.adminToken}`)
        .send({ branchId: world.branchAId, departmentId: deptA, permissionKeys: [VIEW, AWARD] });
      expect(delegation.status, JSON.stringify(delegation.body)).toBe(200);

      const { rfq } = await offered();
      expect(await told(AWAITING, rfq.id)).toEqual([]);
      await acted(closer, 'close-bidding', rfq);
      const holders = await rbacService.listUserIdsWithPermission(AWARD, 'organization');
      expect(holders).toEqual(expect.arrayContaining([closer.id, blind.id, world.adminId]));
      const reached = await told(AWAITING, rfq.id);
      expect(reached).toEqual(holders.filter((id) => id !== blind.id).sort());
      refused(await as(blind.token).get(`/rfqs/${rfq.id}`), 403, 'FORBIDDEN');
      // The officer who issued it holds no `.award`.
      for (const other of [branch, everyBranch, deputy, officer]) {
        expect(reached).not.toContain(other.id);
      }
    });

    it('tells nobody when no offer waits: none recorded, the only one withdrawn, or the only one expired', async () => {
      const none = await due();
      const { rfq: withdrawn, quotation } = await offered();
      const taken = await as(officer.token).post(
        `/rfqs/${withdrawn.id}/quotations/${quotation.id}/withdraw`,
        { version: quotation.version, reason: 'سحبه المورد' },
      );
      expect(taken.status, JSON.stringify(taken.body)).toBe(200);
      const { rfq: expired } = await offered({ validUntil: '2020-01-31' });
      for (const { id } of [none, withdrawn, expired]) {
        const closed = await acted(officer, 'close-bidding', await reread(id));
        expect(closed.status).toBe('evaluating');
        expect(await told(AWAITING, id)).toEqual([]);
      }
    });

    it('tells nobody when the file of the only offer was deleted, which nothing brings back; one archived still waits', async () => {
      const holder = await world.person(
        'award-files',
        [EDIT, 'file.view', 'file.edit', 'file.delete'],
        'organization',
      );
      const inFiles = (what: 'delete' | 'archive' | 'restore', id: string) => {
        const at = `/api/v1/platform/files/${id}`;
        const asked = request(world.app);
        return (what === 'delete' ? asked.delete(at) : asked.post(`${at}/${what}`)).set(
          'Authorization',
          `Bearer ${holder.token}`,
        );
      };
      const gone = await offered();
      const { fileId } = gone.quotation.quotationFile;
      const deleted = await inFiles('delete', fileId);
      expect(deleted.status, JSON.stringify(deleted.body)).toBe(204);
      const { rfq: kept, quotation } = await offered();
      const archived = await inFiles('archive', quotation.quotationFile.fileId);
      expect(archived.status, JSON.stringify(archived.body)).toBe(200);
      for (const { id } of [gone.rfq, kept]) {
        await acted(officer, 'close-bidding', await reread(id));
      }

      expect(await told(AWAITING, gone.rfq.id)).toEqual([]);
      expect(await told(AWAITING, kept.id)).toContain(world.adminId);
      // Why: with bidding closed the first is not to be put right, and the second is.
      refused(await inFiles('restore', fileId), 404, 'NOT_FOUND');
      refused(
        await as(officer.token).upload(
          `/rfqs/${gone.rfq.id}/quotations/${gone.quotation.id}/file`,
          { version: String(gone.quotation.version) },
          {
            buffer: Buffer.from('%PDF-1.4 again'),
            filename: 'عرض.pdf',
            contentType: 'application/pdf',
          },
        ),
        422,
        'ADMINISTRATION_TRANSITION_BLOCKED',
        ['quotationFile:frozen'],
      );
      const restored = await inFiles('restore', quotation.quotationFile.fileId);
      expect(restored.status, JSON.stringify(restored.body)).toBe(200);
    });

    it('says the RFQ’s number and nothing else, in the owner’s words, and opens the RFQ', async () => {
      const { rfq } = await offered();
      await acted(officer, 'close-bidding', rfq);
      const number = rfq.number ?? '';
      expect((await notices(AWAITING, rfq.id)).at(0)).toMatchObject({
        category: 'approval',
        title: { ar: 'طلب عروض أسعار بانتظار الترسية', en: 'Request for quotation awaiting award' },
        body: {
          ar: `أُغلق باب تقديم العروض على الطلب ${number}، وهو بانتظار الترسية.`,
          en: `Bidding on ${number} is closed. It is awaiting your award.`,
        },
        entityRef: { moduleId: 'administration', entityType: 'rfq', entityId: rfq.id },
      });
    });

    it('that cannot be sent leaves the close as it was recorded; a refused close tells nobody', async () => {
      const { rfq } = await offered();
      await without(AWAITING, async () => {
        const closed = await acted(officer, 'close-bidding', rfq);
        expect(closed.status).toBe('evaluating');
      });
      expect(await stored(rfq.id)).toMatchObject({ status: 'evaluating', __v: rfq.version + 1 });
      expect(await told(AWAITING, rfq.id)).toEqual([]);

      const { rfq: overtaken } = await offered();
      landFirst(() => acted(officer, 'cancel', overtaken, { reason: 'ألغي الاحتياج' }));
      refused(
        await act(officer, 'close-bidding', overtaken),
        422,
        'ADMINISTRATION_INVALID_TRANSITION',
      );
      expect(await told(AWAITING, overtaken.id)).toEqual([]);
    });
  });

  describe('a response day over with bidding still open, to whoever issued it', () => {
    const sweep = async (): Promise<void> => {
      const res = await request(world.app)
        .post(`/api/v1/platform/scheduled-tasks/${TASK}/run`)
        .set('Authorization', `Bearer ${world.adminToken}`);
      expect(res.status, JSON.stringify(res.body)).toBe(204);
    };
    /** The last instant of yesterday in Cairo: the latest response time a run of today is due for. */
    const yesterday = (): Date => new Date(cairoDayStart(cairoYmd(new Date())).getTime() - 1);
    /** An issued RFQ whose response day is over, unless a case gives another time. */
    const overdue = async (
      responseDueAt = yesterday(),
      who: Buyer = officer,
    ): Promise<AdministrationRfqDetailDto> => {
      const rfq = await issued(who);
      await plant(rfq.id, { responseDueAt });
      return rfq;
    };
    const reminder = (rfq: { id: string }, to = officer.id) => ({
      to,
      key: `administration.rfq.biddingDue:${rfq.id}`,
    });
    const reminded = async (rfq: { id: string }) =>
      (await notices(DUE, rfq.id)).map((notice) => ({
        to: String(notice.recipientUserId),
        key: notice.idempotencyKey,
      }));

    beforeAll(async () => {
      // What the cases above left open is not due, so a run here has this block's RFQs alone.
      await AdministrationRfqModel.collection.updateMany(
        { status: 'issued' },
        { $set: { responseDueAt: new Date(LATER) } },
      );
    });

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

    it('comes the day after the response day, not on it, whatever its hour; and is one notice however often the task runs', async () => {
      // From Cairo's first instant of today: past its hour, and so open to a close, yet not due.
      const today = await overdue(cairoDayStart(cairoYmd(new Date())));
      const late = await overdue();
      const longAgo = await overdue(new Date(Date.now() - 5 * DAY));
      await sweep();
      await sweep();
      expect(await reminded(today)).toEqual([]);
      expect(await reminded(late)).toEqual([reminder(late)]);
      expect(await reminded(longAgo)).toEqual([reminder(longAgo)]);

      // Tomorrow's run: today's RFQ is due by then, and the others are not told again.
      await rfqSweeps.run(new Date(Date.now() + DAY));
      expect(await reminded(today)).toEqual([reminder(today)]);
      expect(await reminded(late)).toHaveLength(1);
      expect(await reminded(longAgo)).toHaveLength(1);
    });

    it('says the RFQ’s number and nothing else, in the owner’s words, opens the RFQ, and leaves it as it was', async () => {
      const rfq = await overdue();
      const before = await stored(rfq.id);
      const rows = (await trail(rfq.id)).length;
      await sweep();
      const number = rfq.number ?? '';
      expect((await notices(DUE, rfq.id)).at(0)).toMatchObject({
        category: 'workflow',
        title: { ar: 'انتهى موعد استلام العروض', en: 'Bidding time has passed' },
        body: {
          ar: `انتهى موعد استلام العروض على الطلب ${number} ولم يُغلق بعد.`,
          en: `The response time of ${number} has passed and bidding is still open.`,
        },
        entityRef: { moduleId: 'administration', entityType: 'rfq', entityId: rfq.id },
      });
      expect(await stored(rfq.id)).toEqual(before);
      expect(await trail(rfq.id)).toHaveLength(rows);
    });

    it('of two runs at once sends one, and the retry of the run that lost sends none', async () => {
      const rfq = await overdue();
      // Each run waits, just before its send, for the other to get there too.
      const read = administrationRfqRepository.findById.bind(administrationRfqRepository);
      const waiting = new Map<string, () => void>();
      vi.spyOn(administrationRfqRepository, 'findById').mockImplementation(async (id, scope) => {
        const doc = await read(id, scope);
        const other = waiting.get(id);
        if (other === undefined) await new Promise<void>((go) => waiting.set(id, go));
        else other();
        return doc;
      });
      const runs = await Promise.allSettled([rfqSweeps.run(), rfqSweeps.run()]);
      expect(runs.map((run) => run.status)).toContain('fulfilled');
      expect(await reminded(rfq)).toEqual([reminder(rfq)]);
      vi.restoreAllMocks();
      await sweep();
      expect(await reminded(rfq)).toEqual([reminder(rfq)]);
    });

    it('tells nobody of one closed, cancelled or awarded, before the run or while it runs', async () => {
      const closed = await overdue();
      await acted(officer, 'close-bidding', closed);
      const cancelled = await overdue();
      await acted(officer, 'cancel', cancelled, { reason: 'ألغي الاحتياج' });
      const awarded = await overdue();
      await plant(awarded.id, { status: 'awarded' });
      // Its page is read with the RFQ still issued, and its close lands before the send.
      const overtaken = await overdue();
      const page = administrationRfqRepository.issuedAfter.bind(administrationRfqRepository);
      vi.spyOn(administrationRfqRepository, 'issuedAfter').mockImplementationOnce(async (after) => {
        const rows = await page(after);
        expect(rows.map((row) => String(row._id))).toContain(overtaken.id);
        await acted(officer, 'close-bidding', overtaken);
        return rows;
      });
      await sweep();
      for (const rfq of [closed, cancelled, awarded, overtaken]) {
        expect(await reminded(rfq)).toEqual([]);
      }
    });

    it('still names an issuer whose account is disabled or who no longer holds a key, as a purchase request’s notices do its requester', async () => {
      const here = { branchId: world.branchAId, departmentId: deptA };
      const left = await buyer('left', BUYER_KEYS, 'organization', here);
      const moved = await buyer('moved', [], 'own', here);
      const role = await grant(moved, BUYER_KEYS, 'organization');
      moved.token = await world.login(moved.email);
      const rfq = await overdue(undefined, left);
      const theirs = await overdue(undefined, moved);
      await rbacService.revokeAssignment(role, world.adminId);
      refused(await as(moved.token).get(`/rfqs/${theirs.id}`), 403, 'FORBIDDEN');
      const account = await userService.getById(left.id);
      await userService.changeStatus(
        left.id,
        { status: 'suspended', version: account.__v },
        world.adminId,
      );
      await sweep();
      expect(await reminded(rfq)).toEqual([reminder(rfq, left.id)]);
      expect(await reminded(theirs)).toEqual([reminder(theirs, moved.id)]);
    });

    it('that cannot be sent fails its run, and the next one sends it', async () => {
      const rfq = await overdue();
      await without(DUE, async () => {
        await expect(rfqSweeps.run()).rejects.toThrow('the RFQ sweep could not sweep');
      });
      expect(await reminded(rfq)).toEqual([]);
      await sweep();
      expect(await reminded(rfq)).toEqual([reminder(rfq)]);
    });

    it('has one key for one response time: an RFQ once issued keeps the time its suppliers were given', async () => {
      const rfq = await issued();
      refused(
        await as(officer.token).patch(`/rfqs/${rfq.id}`, {
          version: rfq.version,
          responseDueAt: '2099-07-31T12:00:00.000Z',
        }),
        422,
        'ADMINISTRATION_INVALID_TRANSITION',
        ['status:issued'],
      );
      expect((await stored(rfq.id))?.responseDueAt?.toISOString()).toBe(LATER);
    });

    it('reads the issued RFQs by `_id`, unscoped, a page after the cursor', async () => {
      // One a branch's buyer issued among them; a draft and a cancelled one are never read.
      const rows = [await issued(), await issued(buyerB, await approved(undefined, focalB))];
      const never = [await complete(), await issued()];
      await acted(officer, 'cancel', never[1] as Read, { reason: 'سبب' });
      const expected = async (lastId: Types.ObjectId | null): Promise<string[]> =>
        (
          await AdministrationRfqModel.find({
            status: 'issued',
            isDeleted: false,
            ...(lastId === null ? {} : { _id: { $gt: lastId } }),
          })
            .sort({ _id: 1 })
            .limit(100)
            .lean()
            .exec()
        ).map((doc) => String(doc._id));
      const read = async (lastId: Types.ObjectId | null): Promise<string[]> =>
        (await administrationRfqRepository.issuedAfter(lastId)).map((doc) => String(doc._id));
      const first = await read(null);
      expect(first).toEqual(await expected(null));
      expect(first).toEqual(expect.arrayContaining(rows.map((rfq) => rfq.id)));
      for (const rfq of never) expect(first).not.toContain(rfq.id);
      const cursor = new Types.ObjectId(first[0]);
      expect(await read(cursor)).toEqual(await expected(cursor));
      expect(await read(cursor)).toEqual(first.slice(1));
    });
  });
});
