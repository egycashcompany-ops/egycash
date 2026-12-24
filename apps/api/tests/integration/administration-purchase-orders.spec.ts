// Purchase orders over real HTTP, real RBAC and a real database (P4 plan §12.2; P4.4): the draft
// written from an award, what it may take of the award and of the requests behind it, its edit and
// its cancel; what may be ordered of an award now; the record and the register, as each reader has
// them; and what the orders answer to the item, the warehouse, the request and the RFQ they name.
//
// What a mocked spec cannot see: the award read from the RFQ and its quotations as they were stored;
// quantities the live orders of an award hold together, whoever may open them; scope by real grants,
// under the branch the buyer works in; and an edit or a cancel meeting another act on the same row.
//
// Submission is P4.5b's: a case that needs an order past it has `submitted` write it as that act
// will, its quantities claimed by the same function. After every case the claims the requests carry
// are the quantities the live orders hold.
import request from 'supertest';
import { Types } from 'mongoose';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  PO_CONTENT_EDITABLE,
  type AdministrationCatalogItemDto,
  type AdministrationItemCategoryDto,
  type AdministrationItemDto,
  type AdministrationPurchaseOrderAwardDto,
  type AdministrationPurchaseOrderDetailDto,
  type AdministrationPurchaseOrderDto,
  type AdministrationPurchaseOrderStatus,
  type AdministrationPurchaseRequestAwaitingSourcingDto,
  type AdministrationPurchaseRequestDetailDto,
  type AdministrationQuotationDto,
  type AdministrationRfqDetailDto,
  type AdministrationSupplierDetailDto,
  type AdministrationWarehouseDto,
  type DataScope,
} from '@ecms/contracts';
import { AuditLogModel } from '../../src/platform/audit/audit.model';
import { rbacService } from '../../src/platform/rbac';
import { RoleModel } from '../../src/platform/rbac/role.model';
import { unitOfWork } from '../../src/platform/kernel/unit-of-work';
import { AdministrationPurchaseOrderModel } from '../../src/modules/administration/procurement/purchase-orders/purchase-order.model';
import { administrationPurchaseOrderRepository } from '../../src/modules/administration/procurement/purchase-orders/purchase-order.repository';
import {
  claimPurchaseRequestLines,
  giveBackPurchaseRequestLines,
} from '../../src/modules/administration/procurement/purchase-requests/purchase-request-progress';
import { AdministrationPurchaseRequestModel } from '../../src/modules/administration/procurement/purchase-requests/purchase-request.model';
import { AdministrationQuotationModel } from '../../src/modules/administration/procurement/quotations/quotation.model';
import { AdministrationCounterModel } from '../../src/modules/administration/shared/counter.model';
import { cairoYmd } from '../../src/modules/administration/shared/cairo-day';
import { documentNumberAt } from '../../src/modules/administration/shared/document-number';
import { setAdministrationHookForTests } from '../../src/modules/administration/shared/test-hooks';
import {
  administrationApi,
  approvedRequest,
  awardedRfq,
  bootAdministration,
  data,
  orderedClaims,
  plantEmployee,
  refusal,
  stopAdministration,
  type AdministrationWorld,
  type OfferedQuotation,
} from './helpers/administration-fixtures';
import { commandsOn } from './helpers/explain-plan';

const VIEW = 'administrationPurchaseOrder.view';
const CREATE = 'administrationPurchaseOrder.create';
const EDIT = 'administrationPurchaseOrder.edit';
const APPROVE = 'administrationPurchaseOrder.approve';
const CLOSE = 'administrationPurchaseOrder.close';
const RFQ_VIEW = 'administrationRfq.view';
const BLOCKED = 'ADMINISTRATION_TRANSITION_BLOCKED';
const INACTIVE = 'ADMINISTRATION_REFERENCE_INACTIVE';

let world: AdministrationWorld;
let atA: { branchId: string; departmentId: string };
let atB: { branchId: string; departmentId: string };
/** A's other department, which no order is written for. */
let elsewhereInA: { branchId: string; departmentId: string };
/** This Cairo year's series as the boot raised it. */
let yearAtBoot: string;
let ream: AdministrationCatalogItemDto;
let box: AdministrationCatalogItemDto;
let category: AdministrationItemCategoryDto;
let paper: AdministrationItemDto;
let toner: AdministrationItemDto;
let palm: AdministrationSupplierDetailDto;
let nile: AdministrationSupplierDetailDto;
/** One store in A and one in B: an order of A's may be delivered to either. */
let storeA: AdministrationWarehouseDto;
let storeB: AdministrationWarehouseDto;

interface Person {
  id: string;
  email: string;
  token: string;
}
/** Holders of the seeded bundles, organization-wide and placed in A. */
let officer: Person;
let manager: Person;
let affairs: Person;
let auditor: Person;
/** The officer's bundle over branch B alone, by somebody who works there. */
let buyerB: Person;
/** Whose approved requests the awards buy for, one per branch. */
let focalA: Person;
let focalB: Person;

const as = (token: string, activeBranchId?: string) =>
  administrationApi(world.app, token, activeBranchId);
type Answer = Awaited<ReturnType<ReturnType<typeof as>['get']>>;

const refused = (res: Answer, status: number, code: string, details?: string[]): void => {
  expect(res.status, JSON.stringify(res.body)).toBe(status);
  expect(refusal(res).code).toBe(code);
  if (details === undefined) return;
  const said = (
    res.body as { error: { details: { field: string; code: string; message: string }[] } }
  ).error.details;
  // A limit answers with what is left of it, which is all its message is.
  expect(
    said.map(({ field, code: why, message }) =>
      /^\d+$/.test(message) ? `${field}:${why}:${message}` : `${field}:${why}`,
    ),
  ).toEqual(details);
};
const answered = <T>(res: Answer, status = 200): T => {
  expect(res.status, JSON.stringify(res.body)).toBe(status);
  return data<T>(res);
};

let serial = 0;
const next = (): string => String((serial += 1)).padStart(3, '0');

const made = async <T>(path: string, body: Record<string, unknown>): Promise<T> =>
  answered(await as(world.adminToken).post(path, body), 201);
const item = (): Promise<AdministrationItemDto> => {
  const n = next();
  return made('/items', {
    name: { ar: `صنف ${n}`, en: `Item ${n}` },
    categoryId: category.id,
    unitId: ream.id,
  });
};
const supplier = (over: Record<string, unknown> = {}): Promise<AdministrationSupplierDetailDto> => {
  const n = next();
  return made('/suppliers', { name: { ar: `مورد ${n}`, en: `Supplier ${n}` }, ...over });
};
const warehouse = (branchId = world.branchAId): Promise<AdministrationWarehouseDto> => {
  const n = next();
  return made('/warehouses', {
    code: `ST-${n}`,
    name: { ar: `مخزن ${n}`, en: `Store ${n}` },
    branchId,
    type: 'main',
  });
};
/** One master row changed by the administrator, as its own screen changes it. */
const change = async (
  path: string,
  { id, version }: { id: string; version: number },
  body: Record<string, unknown>,
) => as(world.adminToken).patch(`${path}/${id}`, { version, ...body });
const retire = async (path: string, row: { id: string; version: number }): Promise<void> => {
  answered(await change(path, row, { isActive: false }));
};

/** An approved request of A's focal point, or of `who`, approved on `day` of December where it matters. */
const approved = async (
  lines: { itemId: string; qty: number }[] = [
    { itemId: paper.id, qty: 10 },
    { itemId: toner.id, qty: 4 },
  ],
  who = focalA,
  day?: number,
): Promise<AdministrationPurchaseRequestDetailDto> =>
  approvedRequest(world.app, who.token, lines, {
    number: `PR-2025-${next().padStart(6, '0')}`,
    ...(day === undefined ? {} : { approvedAt: new Date(Date.UTC(2025, 11, day)) }),
  });
const source = (pr: AdministrationPurchaseRequestDetailDto, qty: number, i = 0) => ({
  purchaseRequestId: pr.id,
  prLineId: pr.lines[i]?.lineId ?? '',
  qty,
});

interface Award {
  rfq: AdministrationRfqDetailDto;
  /** The two quotations: Palm's, who offers both lines, and Nile's. */
  palms: AdministrationQuotationDto;
  niles: AdministrationQuotationDto;
  pr: AdministrationPurchaseRequestDetailDto;
}
/** What Palm offers of the ten reams and the four cartridges: 50.00 and 200.00, 100.00 off, and tax. */
const palmOffers = (): OfferedQuotation => ({
  supplierId: palm.id,
  offers: [
    [10, 50],
    [4, 200],
  ],
  adjustment: -100,
  tax: 168,
  said: {
    supplierQuoteRef: 'PQ-7',
    deliveryTerms: 'التسليم خلال أسبوع',
    paymentTerms: 'خلال 30 يومًا',
    notes: 'السعر شامل النقل',
  },
});
const nileOffers = (): OfferedQuotation => ({
  supplierId: nile.id,
  offers: [
    [10, 60],
    [4, 190],
  ],
});
/**
 * An award of one request's two lines: both to Palm unless `winners` says otherwise. B's buyer reads
 * the requests of their branch alone, so what they buy for is asked for there.
 */
const award = async (
  over: {
    pr?: AdministrationPurchaseRequestDetailDto;
    lines?: { sources: ReturnType<typeof source>[] }[];
    quotations?: OfferedQuotation[];
    winners?: (readonly [quotation: number, justification?: string] | null)[];
    buyer?: Person;
  } = {},
): Promise<Award> => {
  const pr = over.pr ?? (await approved(undefined, over.buyer === buyerB ? focalB : focalA));
  const { rfq, quotations } = await awardedRfq(
    world.app,
    { buyer: (over.buyer ?? officer).token, awarder: manager.token },
    {
      lines: over.lines ?? [{ sources: [source(pr, 10)] }, { sources: [source(pr, 4, 1)] }],
      quotations: over.quotations ?? [palmOffers(), nileOffers()],
      winners: over.winners ?? [[0], [0, 'مورد واحد للطلبين']],
    },
  );
  const [palms, niles] = quotations;
  if (palms === undefined) throw new Error('an award needs a quotation');
  return { rfq, palms, niles: niles ?? palms, pr };
};

type Line = Record<string, unknown>;
/** `qty` of a quotation's line at `i`, bought for the request's line of the same place. */
const lineOf = (
  { pr }: Pick<Award, 'pr'>,
  quotation: AdministrationQuotationDto,
  qty: number,
  i = 0,
  over: Line = {},
): Line => ({
  quotationLineId: quotation.lines[i]?.lineId,
  sources: [source(pr, qty, i)],
  ...over,
});
const post = (who: Person, body: Record<string, unknown>, activeBranchId?: string) =>
  as(who.token, activeBranchId).post('/purchase-orders', body);
/** Of Palm's offer, and no charge of its own, unless `over` says otherwise. */
const bodyOf = (
  { rfq, palms }: Award,
  lines: Line[],
  over: Line = {},
): Record<string, unknown> => ({
  rfqId: rfq.id,
  quotationId: palms.id,
  tax: 0,
  lines,
  ...over,
});
const drafted = async (
  from: Award,
  lines: Line[] = [lineOf(from, from.palms, 10), lineOf(from, from.palms, 4, 1)],
  over: Line = {},
  who = officer,
): Promise<AdministrationPurchaseOrderDetailDto> =>
  answered(await post(who, bodyOf(from, lines, over)), 201);

type Read = { id: string; version: number };
const edit = (who: Person, order: Read, body: Record<string, unknown>) =>
  as(who.token).patch(`/purchase-orders/${order.id}`, { version: order.version, ...body });
const edited = async (
  order: Read,
  body: Record<string, unknown>,
): Promise<AdministrationPurchaseOrderDetailDto> => answered(await edit(officer, order, body));
const cancel = (who: Person, order: Read, body: Record<string, unknown> = {}) =>
  as(who.token).post(`/purchase-orders/${order.id}/cancel`, { version: order.version, ...body });
const read = async (
  { id }: { id: string },
  who = officer,
  activeBranchId?: string,
): Promise<AdministrationPurchaseOrderDetailDto> =>
  answered(await as(who.token, activeBranchId).get(`/purchase-orders/${id}`));
const listed = async (
  who: Person,
  query = '',
  activeBranchId?: string,
): Promise<AdministrationPurchaseOrderDto[]> =>
  answered(await as(who.token, activeBranchId).get(`/purchase-orders?pageSize=100${query}`));
const awardNow = (who: Person, rfqId: string, purchaseOrderId?: string, activeBranchId?: string) =>
  as(who.token, activeBranchId).get(
    `/purchase-orders/award?rfqId=${rfqId}${
      purchaseOrderId === undefined ? '' : `&purchaseOrderId=${purchaseOrderId}`
    }`,
  );
const actsOf = ({ availableActions }: AdministrationPurchaseOrderDetailDto): string[] =>
  availableActions.map((act) => `${act.key}:${act.enabled ? 'on' : (act.reason ?? '')}`);

const stored = (id: string) => AdministrationPurchaseOrderModel.findById(id).lean().exec();
/** Puts an order where a later slice's act would, written straight to the collection. */
const plant = async ({ id }: { id: string }, set: Record<string, unknown>): Promise<void> => {
  await AdministrationPurchaseOrderModel.collection.updateOne(
    { _id: new Types.ObjectId(id) },
    { $set: set },
  );
};
const plantQuotation = async (id: string, set: Record<string, unknown>): Promise<void> => {
  await AdministrationQuotationModel.collection.updateOne(
    { _id: new Types.ObjectId(id) },
    { $set: set },
  );
};

type Claimed = AdministrationPurchaseOrderDetailDto & { number: string };
const claimsOf = ({ lines }: AdministrationPurchaseOrderDetailDto) =>
  lines.flatMap(({ sources }) => sources);
/** The draft as its submission will leave it: numbered, and its quantities claimed. */
const submitted = async (
  order: AdministrationPurchaseOrderDetailDto,
  status: AdministrationPurchaseOrderStatus = 'pendingApproval',
): Promise<Claimed> => {
  const number = `PO-2025-${next().padStart(6, '0')}`;
  await unitOfWork((session) => claimPurchaseRequestLines(claimsOf(order), session));
  await plant(order, { status, number, submittedAt: new Date() });
  return { ...order, number, status };
};
/** The same, ended without buying: what it held is given back. */
const ended = async (
  order: Claimed,
  status: 'draft' | 'rejected' | 'cancelled',
  set: Record<string, unknown> = {},
): Promise<void> => {
  await unitOfWork((session) => giveBackPurchaseRequestLines(claimsOf(order), session));
  await plant(order, { status, ...set });
};

const trail = async ({ id }: { id: string }) =>
  (
    await AuditLogModel.find({
      'entityRef.moduleId': 'administration',
      'entityRef.entityType': 'purchaseOrder',
      'entityRef.entityId': id,
    })
      .sort({ _id: 1 })
      .lean()
      .exec()
  ).map(({ action, actor, changes }) => ({
    action,
    by: String(actor.userId),
    fields: changes.map(({ field }) => field),
    changes,
  }));

/** Lands `rival` as the act makes sure of its collection: after its checks, before it writes. */
const landFirst = (rival: () => Promise<unknown>): void => {
  vi.spyOn(administrationPurchaseOrderRepository, 'ensureCollection').mockImplementationOnce(
    async () => {
      await rival();
    },
  );
};

const signIn = async (
  who: string,
  keys: string[],
  scope: DataScope,
  at: typeof atA,
  employed = true,
): Promise<Person> => {
  const signed = await world.person(who, keys, scope, at);
  if (employed) {
    const code = `PO-${next()}`;
    await plantEmployee(code, `موظف ${who}`, at.branchId, at.departmentId, 'active', signed.id);
  }
  return signed;
};

beforeAll(async () => {
  yearAtBoot = documentNumberAt('purchaseOrder', new Date()).series.key;
  world = await bootAdministration('purchase-orders');
  const org = async (path: string, body: Record<string, unknown>): Promise<string> => {
    const res = await request(world.app)
      .post(`/api/v1/platform${path}`)
      .set('Authorization', `Bearer ${world.adminToken}`)
      .send(body);
    expect(res.status, `${path}: ${JSON.stringify(res.body)}`).toBe(201);
    return data<{ id: string }>(res).id;
  };
  const catalogId = await org('/department-catalog', {
    code: 'ADM-PO',
    name: { ar: 'المشتريات', en: 'Purchasing' },
  });
  const otherId = await org('/department-catalog', {
    code: 'ADM-PO-2',
    name: { ar: 'الأرشيف', en: 'Archive' },
  });
  const department = (code: string, branchId: string, of = catalogId) =>
    org('/departments', { code, branchId, catalogId: of });
  atA = { branchId: world.branchAId, departmentId: await department('PO-A', world.branchAId) };
  atB = { branchId: world.branchBId, departmentId: await department('PO-B', world.branchBId) };
  elsewhereInA = {
    branchId: world.branchAId,
    departmentId: await department('PO-A2', world.branchAId, otherId),
  };

  ream = await made('/catalog-items', { kind: 'unit', name: { ar: 'رزمة', en: 'Ream' } });
  box = await made('/catalog-items', { kind: 'unit', name: { ar: 'علبة', en: 'Box' } });
  category = await made('/item-categories', { name: { ar: 'قرطاسية', en: 'Stationery' } });
  [paper, toner] = [await item(), await item()];
  palm = await supplier({
    taxNumber: '100-200-300',
    commercialRegistry: '4455',
    address: 'المنطقة الصناعية',
  });
  nile = await supplier();
  [storeA, storeB] = [await warehouse(), await warehouse(world.branchBId)];

  // The seeded bundles, not roles made for the case: what each holds is what its holder has (§9.3).
  const bundled = async (
    who: string,
    key: string,
    scope: 'organization' | 'branch' = 'organization',
    at = atA,
  ): Promise<Person> => {
    const signed = await signIn(who, [], 'own', at);
    const bundle = await RoleModel.findOne({ key }).lean().exec();
    await rbacService.ensureAssignment(signed.id, String(bundle?._id), scope);
    return { ...signed, token: await world.login(signed.email) };
  };
  officer = await bundled('officer', 'administration-procurement-officer');
  manager = await bundled('head-buyer', 'administration-procurement-manager');
  affairs = await bundled('affairs', 'administration-affairs-manager');
  auditor = await bundled('auditor', 'administration-auditor');
  buyerB = await bundled('buyer-b', 'administration-procurement-officer', 'branch', atB);
  const requesterKeys = [
    'administrationPurchaseRequest.view',
    'administrationPurchaseRequest.create',
  ];
  focalA = await signIn('focal-a', requesterKeys, 'department', atA);
  focalB = await signIn('focal-b', requesterKeys, 'department', atB);
}, 240_000);

afterEach(async () => {
  vi.restoreAllMocks();
  setAdministrationHookForTests('purchaseOrder.cancel.beforeWrite', null);
  const { held, said, reached, told } = await orderedClaims();
  expect(said, 'what the requests say was ordered is what the live orders hold').toEqual(held);
  expect(told, 'and how far each says it went is how far its lines did').toEqual(reached);
});

afterAll(async () => {
  await stopAdministration();
});

describe('a draft written from an award (PO1; P4 plan §4.2, §7.8)', () => {
  it('takes the supplier, the items, the prices and the words from the award, and the quantities from the buyer', async () => {
    const from = await award();
    const order = await drafted(
      from,
      [
        lineOf(from, from.palms, 10, 0, { deliveryWarehouseId: storeA.id, notes: 'الدور الأرضي' }),
        lineOf(from, from.palms, 3, 1, { deliveryWarehouseId: storeB.id }),
      ],
      {
        expectedDeliveryAt: '2099-01-15',
        adjustment: -20.5,
        adjustmentNote: 'خصم الكمية',
        tax: 154,
      },
    );
    expect(order).toMatchObject({
      number: null,
      status: 'draft',
      receiptStatus: 'notReceived',
      supplier: {
        supplierId: palm.id,
        code: palm.code,
        name: palm.name,
        taxNumber: '100-200-300',
        commercialRegistry: '4455',
        address: 'المنطقة الصناعية',
      },
      rfqId: from.rfq.id,
      rfqNumber: from.rfq.number,
      currency: 'EGP',
      expectedDeliveryAt: '2099-01-15',
      branchId: world.branchAId,
      createdByUserId: officer.id,
      deliveryTerms: 'التسليم خلال أسبوع',
      paymentTerms: 'خلال 30 يومًا',
      notes: 'السعر شامل النقل',
      netTotal: 1100,
      adjustment: -20.5,
      adjustmentNote: 'خصم الكمية',
      tax: 154,
      finalTotal: 1233.5,
      expiredOfferNote: null,
      otherOrders: [],
      version: 0,
    });
    expect(order.lines).toEqual([
      expect.objectContaining({
        quotationLineId: from.palms.lines[0]?.lineId,
        itemId: paper.id,
        itemCode: paper.code,
        itemName: paper.name,
        unitName: { ar: 'رزمة', en: 'Ream' },
        qty: 10,
        receivedQty: 0,
        cancelledQty: 0,
        unitPrice: 50,
        lineTotal: 500,
        deliveryWarehouse: { warehouseId: storeA.id, code: storeA.code, name: storeA.name },
        notes: 'الدور الأرضي',
        sources: [{ ...source(from.pr, 10), purchaseRequestNumber: from.pr.number }],
      }),
      expect.objectContaining({
        itemId: toner.id,
        qty: 3,
        unitPrice: 200,
        lineTotal: 600,
        deliveryWarehouse: { warehouseId: storeB.id, code: storeB.code, name: storeB.name },
        notes: null,
      }),
    ]);
    // The offer it stands on, and who may not approve what is bought by it (OD-21, B3).
    expect(await stored(order.id)).toMatchObject({
      quotationId: new Types.ObjectId(from.palms.id),
      supplierQuoteRef: 'PQ-7',
      offerValidUntil: new Date('2099-06-30T00:00:00.000Z'),
      awardedByUserId: new Types.ObjectId(manager.id),
      departmentId: new Types.ObjectId(atA.departmentId),
      departmentName: { ar: 'المشتريات', en: 'Purchasing' },
      lines: [
        { deliveryBranchId: new Types.ObjectId(world.branchAId) },
        { deliveryBranchId: new Types.ObjectId(world.branchBId) },
      ],
    });
    expect(await trail(order)).toEqual([
      expect.objectContaining({
        action: 'create',
        by: officer.id,
        fields: expect.arrayContaining(['supplier', 'rfq', 'lines', 'finalTotalMinor']) as string[],
      }),
    ]);
    // A draft holds nothing: the request has all of it still to buy.
    const request = await AdministrationPurchaseRequestModel.findById(from.pr.id).lean().exec();
    expect(request).toMatchObject({ orderStatus: 'notOrdered', __v: from.pr.version });
  });

  it('says the buyer’s own words where they gave some, none where they said none, and may hold no line yet', async () => {
    const from = await award();
    const order = await drafted(from, [], {
      deliveryTerms: 'التسليم بالمخزن',
      paymentTerms: null,
      notes: null,
    });
    expect(order).toMatchObject({
      deliveryTerms: 'التسليم بالمخزن',
      paymentTerms: null,
      notes: null,
      lines: [],
      netTotal: 0,
      finalTotal: 0,
    });
  });

  it('splits an offer by warehouse, each line its own part, and puts the request approved first at the head', async () => {
    const [late, early] = [
      await approved([{ itemId: paper.id, qty: 6 }], focalA, 9),
      await approved([{ itemId: paper.id, qty: 4 }], focalB, 2),
    ];
    const from = await award({
      pr: late,
      lines: [{ sources: [source(late, 6), source(early, 4)] }],
      quotations: [{ supplierId: palm.id, offers: [[10, 50]] }],
      winners: [[0]],
    });
    const part = (sources: ReturnType<typeof source>[], store: AdministrationWarehouseDto) => ({
      quotationLineId: from.palms.lines[0]?.lineId,
      deliveryWarehouseId: store.id,
      sources,
    });
    const order = await drafted(from, [
      part([source(late, 4), source(early, 1)], storeA),
      part([source(late, 2), source(early, 3)], storeB),
    ]);
    expect(
      order.lines.map(({ qty, lineTotal, deliveryWarehouse, sources }) => ({
        qty,
        lineTotal,
        store: deliveryWarehouse?.code,
        sources: sources.map((one) => [one.purchaseRequestNumber, one.qty]),
      })),
    ).toEqual([
      {
        qty: 5,
        lineTotal: 250,
        store: storeA.code,
        sources: [
          [early.number, 1],
          [late.number, 4],
        ],
      },
      {
        qty: 5,
        lineTotal: 250,
        store: storeB.code,
        sources: [
          [early.number, 3],
          [late.number, 2],
        ],
      },
    ]);
  });

  it('is filed where its buyer works, whichever branch the RFQ is in: one department buys for all (P3Q-2)', async () => {
    const from = await award({ buyer: buyerB });
    expect(from.rfq.branchId).toBe(world.branchBId);
    const order = await drafted(from);
    expect(order.branchId).toBe(world.branchAId);
    // Under the top bar's other branch it would be filed where the buyer cannot see it.
    refused(await post(officer, bodyOf(from, []), world.branchBId), 400, 'VALIDATION_FAILED', [
      'branchId:OUT_OF_REACH',
    ]);
    const nobody = await signIn('no-employee', [CREATE, RFQ_VIEW], 'organization', atA, false);
    refused(await post(nobody, bodyOf(from, [])), 422, BLOCKED, ['requester:noEmployee']);
    const clerk = await signIn('clerk', [CREATE, RFQ_VIEW], 'department', atA);
    refused(await post(clerk, bodyOf(from, [])), 403, 'FORBIDDEN');
  });

  it('is written from an RFQ the buyer may open, once it is awarded, and from a quotation the award chose', async () => {
    const from = await award({ winners: [[0], [0, 'مورد واحد للطلبين']] });
    // A's award, and a buyer of B's.
    refused(await post(buyerB, bodyOf(from, [])), 404, 'NOT_FOUND');
    refused(
      await post(officer, bodyOf(from, [], { rfqId: String(new Types.ObjectId()) })),
      404,
      'NOT_FOUND',
    );
    refused(await post(officer, bodyOf(from, [], { quotationId: from.niles.id })), 422, BLOCKED, [
      'quotationId:notSelected',
    ]);
    const pr = await approved();
    const draft = answered<AdministrationRfqDetailDto>(
      await as(officer.token).post('/rfqs', { lines: [{ sources: [source(pr, 1)] }] }),
      201,
    );
    refused(await post(officer, bodyOf(from, [], { rfqId: draft.id })), 422, BLOCKED, [
      'rfqId:notAwarded',
    ]);
    expect(await AdministrationPurchaseOrderModel.countDocuments({ rfqId: from.rfq.id })).toBe(0);
  });

  it('takes no price, no supplier and no branch from the body: 400', async () => {
    const from = await award();
    for (const over of [
      { supplierId: nile.id },
      { branchId: world.branchBId },
      { status: 'approved' },
      { tax: undefined },
      { lines: [lineOf(from, from.palms, 1, 0, { unitPrice: 1 })] },
    ]) {
      refused(await post(officer, bodyOf(from, [], over)), 400, 'VALIDATION_FAILED');
    }
  });
});

describe('what a draft may take (P4 plan §4.4)', () => {
  it('only a line the award gave this supplier, for a need its RFQ asked for, once', async () => {
    const other = await approved();
    const from = await award({ winners: [[0], [1]] });
    refused(
      await post(
        officer,
        bodyOf(from, [
          // The cartridges went to the other supplier.
          lineOf(from, from.palms, 1, 1),
          lineOf({ pr: other }, from.palms, 1),
          { ...lineOf(from, from.palms, 1), sources: [source(from.pr, 1), source(from.pr, 2)] },
        ]),
      ),
      422,
      BLOCKED,
      [
        'lines.0.quotationLineId:notSelected',
        'lines.1.sources.0:notSource',
        'lines.2.sources.1:duplicateSource',
      ],
    );
  });

  it('no more of a request than is still to buy, nor of an offer than the live orders left, over the whole draft', async () => {
    const [mine, theirs] = [
      await approved([{ itemId: paper.id, qty: 6 }]),
      await approved([{ itemId: paper.id, qty: 8 }]),
    ];
    const from = await award({
      pr: mine,
      lines: [{ sources: [source(mine, 6), source(theirs, 8)] }],
      quotations: [{ supplierId: palm.id, offers: [[10, 50]] }],
      winners: [[0]],
    });
    const buy = (...sources: ReturnType<typeof source>[]) => ({
      quotationLineId: from.palms.lines[0]?.lineId,
      sources,
    });
    // Each limit counts every line of the draft, split by warehouse as it may be.
    refused(
      await post(officer, bodyOf(from, [buy(source(mine, 4)), buy(source(mine, 3))])),
      422,
      BLOCKED,
      ['lines.0.sources.0.qty:qtyTooLarge:6', 'lines.1.sources.0.qty:qtyTooLarge:6'],
    );
    refused(
      await post(officer, bodyOf(from, [buy(source(mine, 6)), buy(source(theirs, 5))])),
      422,
      BLOCKED,
      ['lines.0.qty:overOffered:10', 'lines.1.qty:overOffered:10'],
    );
    // Another order takes seven, five of them the first need's: one is left of it, and three offered.
    const live = await submitted(
      await drafted(from, [buy(source(mine, 5), source(theirs, 2))]),
      'approved',
    );
    refused(
      await post(officer, bodyOf(from, [buy(source(mine, 2), source(theirs, 2))])),
      422,
      BLOCKED,
      ['lines.0.sources.0.qty:qtyTooLarge:1', 'lines.0.qty:overOffered:3'],
    );
    const rest = await drafted(from, [buy(source(mine, 1), source(theirs, 2))]);
    expect(rest.lines[0]?.qty).toBe(3);
    // Once that order ends without buying, all of it is there to order again.
    await ended(live, 'rejected');
    expect(
      (await edited(rest, { lines: [buy(source(mine, 6), source(theirs, 4))] })).netTotal,
    ).toBe(500);
  });

  it('nothing of a request that is no longer approved', async () => {
    const from = await award();
    await AdministrationPurchaseRequestModel.collection.updateOne(
      { _id: new Types.ObjectId(from.pr.id) },
      { $set: { status: 'cancelled' } },
    );
    refused(await post(officer, bodyOf(from, [lineOf(from, from.palms, 1)])), 422, BLOCKED, [
      'lines.0.sources.0:notSourceable',
    ]);
  });

  it('names no retired warehouse, item or supplier, each said by its place, and no unknown warehouse', async () => {
    const [goes, sells] = [await item(), await supplier()];
    const pr = await approved([
      { itemId: paper.id, qty: 5 },
      { itemId: goes.id, qty: 5 },
    ]);
    const from = await award({
      pr,
      lines: [{ sources: [source(pr, 5)] }, { sources: [source(pr, 5, 1)] }],
      quotations: [
        {
          supplierId: sells.id,
          offers: [
            [5, 10],
            [5, 10],
          ],
        },
      ],
      winners: [[0], [0]],
    });
    const closes = await warehouse();
    await retire('/warehouses', closes);
    await retire('/items', goes);
    await retire('/suppliers', sells);
    refused(
      await post(
        officer,
        bodyOf(from, [
          lineOf(from, from.palms, 1, 0, { deliveryWarehouseId: closes.id }),
          lineOf(from, from.palms, 1, 1, { deliveryWarehouseId: storeA.id }),
        ]),
      ),
      422,
      INACTIVE,
      ['lines.0.deliveryWarehouseId:inactive', 'lines.1.itemId:inactive', 'supplierId:inactive'],
    );
    const unknown = { deliveryWarehouseId: String(new Types.ObjectId()) };
    refused(
      await post(officer, bodyOf(from, [lineOf(from, from.palms, 1, 0, unknown)])),
      404,
      'NOT_FOUND',
    );
  });

  it('an amount added or taken off says why, and what the supplier is paid is never below zero', async () => {
    const from = await award();
    const lines = [lineOf(from, from.palms, 1)];
    refused(await post(officer, bodyOf(from, lines, { adjustment: -60 })), 422, BLOCKED, [
      'adjustmentNote:required',
      'finalTotal:negative',
    ]);
    const free = await drafted(from, lines, { adjustment: -50, adjustmentNote: 'عينة مجانية' });
    expect(free.finalTotal).toBe(0);
  });

  it('says everything wrong with the lines and the charges in one answer, and then what they name', async () => {
    const from = await award();
    const closes = await warehouse();
    await retire('/warehouses', closes);
    const to = { deliveryWarehouseId: closes.id };
    const [tooMany, enough] = [
      [lineOf(from, from.palms, 11, 0, to)],
      [lineOf(from, from.palms, 10, 0, to)],
    ];
    const order = await drafted(from, []);
    const charge = { adjustment: 5 };
    for (const send of [
      (lines: Line[], over: Line) => post(officer, bodyOf(from, lines, over)),
      (lines: Line[], over: Line) => edit(officer, order, { lines, ...over }),
    ]) {
      refused(await send(tooMany, charge), 422, BLOCKED, [
        'lines.0.sources.0.qty:qtyTooLarge:10',
        'lines.0.qty:overOffered:10',
        'adjustmentNote:required',
      ]);
      refused(await send(enough, { ...charge, adjustmentNote: 'نقل' }), 422, INACTIVE, [
        'lines.0.deliveryWarehouseId:inactive',
      ]);
    }
  });
});

describe('a draft’s edit (P4 plan §4.2, §7.3)', () => {
  it('replaces its lines, each under the id it is sent with, and its trail says what changed', async () => {
    const from = await award();
    const order = await drafted(from);
    const [papers, cartridges] = order.lines;
    const after = await edited(order, {
      lines: [
        lineOf(from, from.palms, 2, 1, { lineId: cartridges?.lineId }),
        lineOf(from, from.palms, 1, 1, { deliveryWarehouseId: storeB.id }),
      ],
      tax: 84,
    });
    expect(after).toMatchObject({ version: order.version + 1, netTotal: 600, finalTotal: 684 });
    expect(after.lines.map(({ lineId, qty }) => [lineId === cartridges?.lineId, qty])).toEqual([
      [true, 2],
      [false, 1],
    ]);
    expect((await trail(order)).slice(1)).toEqual([
      expect.objectContaining({
        action: 'update',
        by: officer.id,
        fields: ['totalMinor', 'taxMinor', 'finalTotalMinor', 'lines'],
      }),
    ]);
    // A line that went is not one to keep any more, and none is kept twice.
    const kept = lineOf(from, from.palms, 1, 1, { lineId: cartridges?.lineId });
    refused(
      await edit(officer, after, { lines: [{ ...kept, lineId: papers?.lineId }, kept, kept] }),
      422,
      BLOCKED,
      ['lines.0.lineId:unknownLine', 'lines.2.lineId:duplicateLine'],
    );
  });

  it('keeps the lines it leaves out as they are, whatever has been retired or cut since, and says them as they are named now', async () => {
    const [goes, sells, closes] = [await item(), await supplier(), await warehouse()];
    const pr = await approved([{ itemId: goes.id, qty: 5 }]);
    const from = await award({
      pr,
      lines: [{ sources: [source(pr, 5)] }],
      quotations: [{ supplierId: sells.id, offers: [[5, 10]] }],
      winners: [[0]],
    });
    const order = await drafted(from, [
      lineOf(from, from.palms, 5, 0, { deliveryWarehouseId: closes.id }),
    ]);
    const renamed = { ar: 'مخزن القاهرة الجديد', en: 'New Cairo store' };
    const [itemNow, supplierNow] = [
      { ar: 'ورق طباعة', en: 'Printing paper' },
      { ar: 'شركة النيل الجديدة', en: 'New Nile Company' },
    ];
    answered(await change('/warehouses', closes, { name: renamed }));
    await retire('/items', answered(await change('/items', goes, { name: itemNow })));
    await retire('/suppliers', answered(await change('/suppliers', sells, { name: supplierNow })));
    await AdministrationPurchaseRequestModel.collection.updateOne(
      { _id: new Types.ObjectId(pr.id) },
      { $set: { status: 'cancelled' } },
    );
    const after = await edited(order, { notes: 'الاتصال قبل التسليم' });
    expect(after).toMatchObject({
      notes: 'الاتصال قبل التسليم',
      supplier: { supplierId: sells.id, name: supplierNow },
      netTotal: 50,
    });
    expect(after.lines).toEqual([
      {
        ...order.lines[0],
        itemName: itemNow,
        deliveryWarehouse: { warehouseId: closes.id, code: closes.code, name: renamed },
      },
    ]);
    // The same line sent again is judged as it stands now.
    refused(
      await edit(officer, after, {
        lines: [lineOf(from, from.palms, 5, 0, { lineId: order.lines[0]?.lineId })],
      }),
      422,
      BLOCKED,
      ['lines.0.sources.0:notSourceable'],
    );
  });

  it('is not written again for a supplier retired since', async () => {
    const [sells, pr] = [await supplier(), await approved()];
    const from = await award({
      pr,
      lines: [{ sources: [source(pr, 5)] }],
      quotations: [{ supplierId: sells.id, offers: [[5, 10]] }],
      winners: [[0]],
    });
    const order = await drafted(from, [lineOf(from, from.palms, 5)]);
    await retire('/suppliers', sells);
    const lines = [lineOf(from, from.palms, 4, 0, { lineId: order.lines[0]?.lineId })];
    refused(await edit(officer, order, { lines }), 422, INACTIVE, ['supplierId:inactive']);
    expect((await edited(order, { notes: 'x' })).lines).toEqual(order.lines);
  });

  it('clears what may be empty, keeps what it does not name, and writes no row when no fact changed', async () => {
    const from = await award();
    const order = await drafted(from, undefined, {
      expectedDeliveryAt: '2099-01-15',
      adjustment: 30,
      adjustmentNote: 'نقل',
      tax: 100,
      expiredOfferNote: 'أكد المورد السعر',
    });
    expect(order).toMatchObject({
      expectedDeliveryAt: '2099-01-15',
      expiredOfferNote: 'أكد المورد السعر',
    });
    const after = await edited(order, {
      expectedDeliveryAt: null,
      paymentTerms: null,
      adjustment: null,
      adjustmentNote: null,
      expiredOfferNote: null,
    });
    expect(after).toMatchObject({
      expectedDeliveryAt: null,
      deliveryTerms: 'التسليم خلال أسبوع',
      paymentTerms: null,
      adjustment: 0,
      adjustmentNote: null,
      expiredOfferNote: null,
      tax: 100,
      netTotal: 1300,
      finalTotal: 1400,
    });
    const rows = await trail(order);
    const same = await edited(after, { tax: 100 });
    expect(same.version).toBe(after.version + 1);
    expect(await trail(order)).toEqual(rows);
    // The amount kept from before still asks for its word.
    const charged = await edited(same, { adjustment: 10, adjustmentNote: 'نقل' });
    refused(await edit(officer, charged, { adjustmentNote: null }), 422, BLOCKED, [
      'adjustmentNote:required',
    ]);
    const words = {
      expectedDeliveryAt: '2099-02-01',
      deliveryTerms: 'التسليم على دفعتين',
      expiredOfferNote: 'مدّ المورد عرضه',
    };
    expect(await edited(charged, words)).toMatchObject(words);
  });

  it('answers a stale version 409, and an order past its draft 422 whatever its version', async () => {
    const from = await award();
    const order = await drafted(from);
    await edited(order, { notes: 'أول' });
    refused(await edit(officer, order, { notes: 'ثان' }), 409, 'STALE_DOCUMENT');
    const statuses = Object.entries(PO_CONTENT_EDITABLE).filter(([, editable]) => !editable);
    expect(statuses).toHaveLength(6);
    const live = await submitted(order);
    for (const [status] of statuses) {
      await plant(live, { status });
      refused(
        await edit(officer, order, { notes: 'x' }),
        422,
        'ADMINISTRATION_INVALID_TRANSITION',
        [`status:${status}`],
      );
    }
    await plant(live, { status: 'approved' });
    expect(await stored(order.id)).toMatchObject({ notes: 'أول', __v: order.version + 1 });
  });
});

describe('a draft’s cancel (PO9)', () => {
  it('needs no reason of a draft that never took a number, and is the manager’s, not the officer’s (OD-28 A)', async () => {
    const order = await drafted(await award());
    refused(await cancel(officer, order), 403, 'FORBIDDEN');
    expect(actsOf(await read(order))).toEqual(['edit:on']);
    expect(actsOf(await read(order, manager))).toEqual(['edit:on', 'cancel:on']);
    const gone = answered<AdministrationPurchaseOrderDetailDto>(await cancel(manager, order));
    expect(gone).toMatchObject({
      status: 'cancelled',
      number: null,
      cancelledByUserId: manager.id,
      cancelReason: null,
      availableActions: [],
      version: order.version + 1,
    });
    expect(gone.cancelledAt).not.toBeNull();
    expect((await trail(order)).slice(1)).toEqual([
      expect.objectContaining({ action: 'cancel', by: manager.id, fields: ['status'] }),
    ]);
    refused(await cancel(manager, gone), 422, 'ADMINISTRATION_INVALID_TRANSITION', [
      'status:cancelled',
    ]);
  });

  it('asks why of one that took a number and was returned', async () => {
    const live = await submitted(await drafted(await award()));
    await ended(live, 'draft');
    refused(await cancel(manager, live), 422, 'ADMINISTRATION_REASON_REQUIRED', [
      'reason:required',
    ]);
    refused(await cancel(manager, live, { reason: '  ' }), 400, 'VALIDATION_FAILED');
    const gone = answered<AdministrationPurchaseOrderDetailDto>(
      await cancel(manager, live, { reason: 'اعتذر المورد' }),
    );
    expect(gone).toMatchObject({ number: live.number, cancelReason: 'اعتذر المورد' });
    expect((await trail(live)).at(-1)?.changes).toEqual([
      { field: 'status', old: 'draft', new: 'cancelled' },
      { field: 'reason', old: null, new: 'اعتذر المورد' },
    ]);
  });

  it('leaves an order past its draft alone until its own slice gives back what it holds', async () => {
    const live = await submitted(await drafted(await award()));
    refused(
      await cancel(manager, live, { reason: 'اعتذر المورد' }),
      422,
      'ADMINISTRATION_INVALID_TRANSITION',
      ['status:pendingApproval'],
    );
    expect(actsOf(await read(live, manager))).toEqual([]);
  });
});

describe('what may be ordered of an award now (P4 plan §7.5, §7.8)', () => {
  const offers = async (
    rfqId: string,
    who = officer,
    purchaseOrderId?: string,
  ): Promise<AdministrationPurchaseOrderAwardDto> =>
    answered(await awardNow(who, rfqId, purchaseOrderId));
  /** Of each offer, each line: what is ordered of it, what may be, and how a new draft shares it. */
  const shared = ({ offers: all }: AdministrationPurchaseOrderAwardDto) =>
    all.map(({ takesWhole, lines }) => ({
      takesWhole,
      lines: lines.map(({ orderedQty, orderableQty, sources }) => [
        orderedQty,
        orderableQty,
        ...sources.map(({ openQty, defaultQty }) => [openQty, defaultQty]),
      ]),
    }));

  it('is each supplier the award chose, with their words, their money and the needs behind each line', async () => {
    const from = await award({ winners: [[0], [1, 'أسرع توريدًا']] });
    const now = await offers(from.rfq.id);
    expect(now).toMatchObject({ rfqId: from.rfq.id, rfqNumber: from.rfq.number });
    expect(now.offers.map((offer) => [offer.quotationId, offer.supplier.code])).toEqual([
      [from.palms.id, palm.code],
      [from.niles.id, nile.code],
    ]);
    expect(now.offers[0]).toMatchObject({
      supplierQuoteRef: 'PQ-7',
      validUntil: '2099-06-30',
      expired: false,
      deliveryTerms: 'التسليم خلال أسبوع',
      paymentTerms: 'خلال 30 يومًا',
      notes: 'السعر شامل النقل',
      linesTotal: 1300,
      adjustment: -100,
      tax: 168,
      total: 1368,
      // It lost the cartridges, so its charges are not all this order's.
      takesWhole: false,
      lines: [
        {
          quotationLineId: from.palms.lines[0]?.lineId,
          itemCode: paper.code,
          offeredQty: 10,
          unitPrice: 50,
          orderedQty: 0,
          orderableQty: 10,
          justification: null,
          sources: [
            {
              ...source(from.pr, 10),
              purchaseRequestNumber: from.pr.number,
              requesterName: 'موظف focal-a',
              branchName: { ar: 'فرع أ', en: 'Branch A' },
              openQty: 10,
              defaultQty: 10,
            },
          ],
        },
      ],
    });
    expect(now.offers[1]?.lines.map((line) => [line.itemCode, line.justification])).toEqual([
      [toner.code, 'أسرع توريدًا'],
    ]);
  });

  it('follows what the live orders hold and what was cut of the needs, a draft holding nothing', async () => {
    const from = await award();
    const all = [
      {
        takesWhole: true,
        lines: [
          [0, 10, [10, 10]],
          [0, 4, [4, 4]],
        ],
      },
    ];
    expect(shared(await offers(from.rfq.id))).toEqual(all);
    const order = await drafted(from, [lineOf(from, from.palms, 7)]);
    expect(shared(await offers(from.rfq.id)), 'a draft holds nothing').toEqual(all);
    const live = await submitted(order);
    expect(shared(await offers(from.rfq.id))).toEqual([
      {
        takesWhole: false,
        lines: [
          [7, 3, [3, 3]],
          [0, 4, [4, 4]],
        ],
      },
    ]);
    // Three of the cartridges were cut from the request since: the offer stands, and one is to buy.
    await AdministrationPurchaseRequestModel.collection.updateOne(
      { _id: new Types.ObjectId(from.pr.id) },
      { $set: { 'lines.1.cancelledQty': 3 } },
    );
    expect(shared(await offers(from.rfq.id))[0]?.lines[1]).toEqual([0, 1, [1, 1]]);
    await ended(live, 'cancelled');
    expect(shared(await offers(from.rfq.id))[0]?.lines[0]).toEqual([0, 10, [10, 10]]);
  });

  it('says that an offer’s last day has passed: the order must say what the supplier answered (P4Q-5)', async () => {
    const from = await award({ winners: [[0], [1]] });
    await plantQuotation(from.palms.id, { validUntil: new Date('2026-01-10T00:00:00.000Z') });
    expect(
      (await offers(from.rfq.id)).offers.map(({ validUntil, expired }) => [validUntil, expired]),
    ).toEqual([
      ['2026-01-10', true],
      ['2099-06-30', false],
    ]);
  });

  it('is the buyer’s for a new draft: `.create`, and an RFQ they may open, once awarded', async () => {
    const from = await award();
    refused(await awardNow(buyerB, from.rfq.id), 404, 'NOT_FOUND');
    refused(await awardNow(auditor, from.rfq.id), 403, 'FORBIDDEN');
    const editor = await signIn('award-editor', [EDIT, VIEW, RFQ_VIEW], 'organization', atA);
    refused(await awardNow(editor, from.rfq.id), 403, 'FORBIDDEN');
    const draft = answered<AdministrationRfqDetailDto>(
      await as(officer.token).post('/rfqs', { lines: [{ sources: [source(from.pr, 1)] }] }),
      201,
    );
    refused(await awardNow(officer, draft.id), 422, BLOCKED, ['rfqId:notAwarded']);
    refused(await awardNow(officer, 'x'), 400, 'VALIDATION_FAILED');
  });

  it('is the editor’s for the draft they edit, which already cites the RFQ, and for no other', async () => {
    const from = await award({ winners: [[0], [1]] });
    const other = await award();
    const order = await drafted(from, [lineOf(from, from.palms, 10)]);
    // Whoever edits orders may hold no key on RFQs at all. What another supplier asked is not theirs
    // to read (OD-73 A), nor of use to them: an order keeps its quotation.
    const editor = await signIn('draft-editor', [EDIT], 'branch', atA);
    for (const who of [editor, officer]) {
      const mine = await offers(from.rfq.id, who, order.id);
      expect(mine.offers.map(({ quotationId }) => quotationId)).toEqual([from.palms.id]);
      // What is open of the requests, which this editor may not open either.
      expect(shared(mine)[0]?.lines[0]).toEqual([0, 10, [10, 10]]);
    }
    const lines = [lineOf(from, from.palms, 9, 0, { lineId: order.lines[0]?.lineId })];
    expect((await edit(editor, order, { lines })).status).toBe(204);
    expect((await stored(order.id))?.lines.map(({ qty }) => qty)).toEqual([9]);
    refused(await awardNow(editor, other.rfq.id, order.id), 404, 'NOT_FOUND');
    refused(await awardNow(buyerB, from.rfq.id, order.id), 404, 'NOT_FOUND');
    await submitted(await read(order));
    refused(
      await awardNow(editor, from.rfq.id, order.id),
      422,
      'ADMINISTRATION_INVALID_TRANSITION',
      ['status:pendingApproval'],
    );
  });
});

describe('the record (P4 plan §6.7)', () => {
  it('says what the award’s quotation said, and why the award chose it', async () => {
    const from = await award();
    const order = await drafted(from, [lineOf(from, from.palms, 1, 1)]);
    const facts = {
      quotationId: from.palms.id,
      supplierQuoteRef: 'PQ-7',
      linesTotal: 1300,
      adjustment: -100,
      tax: 168,
      total: 1368,
      validUntil: '2099-06-30',
      expired: false,
      awardedByUserId: manager.id,
      shortfallReason: 'لا يوجد موردون آخرون',
      justifications: [
        { itemCode: toner.code, itemName: toner.name, justification: 'مورد واحد للطلبين' },
      ],
    };
    expect((await read(order)).award).toEqual(facts);
    // Its last day passes: today on a draft, and the day it was submitted on what follows.
    await plantQuotation(from.palms.id, { validUntil: new Date('2026-01-10T00:00:00.000Z') });
    const expired = { ...facts, validUntil: '2026-01-10' };
    expect((await read(order)).award).toEqual({ ...expired, expired: true });
    const live = await submitted(order);
    await plant(order, { submittedAt: new Date('2026-01-10T20:00:00.000Z') });
    expect((await read(order)).award).toEqual({ ...expired, expired: false });
    // Half past midnight on the 11th in Cairo.
    await plant(order, { submittedAt: new Date('2026-01-10T22:30:00.000Z') });
    expect((await read(order)).award).toEqual({ ...expired, expired: true });
    // Returned, it is a draft again, whatever day it was sent on: judged today.
    await ended(live, 'draft', { submittedAt: new Date('2026-01-10T20:00:00.000Z') });
    expect((await read(order)).award).toEqual({ ...expired, expired: true });
  });

  it('marks what the orders of a quotation carry together above what it said (P4-R3)', async () => {
    const from = await award();
    const marks = async (order: { id: string }) => (await read(order)).aboveQuotation;
    const half = (over: Line = {}) => drafted(from, [lineOf(from, from.palms, 5)], over);
    const first = await half({ tax: 100 });
    expect(await marks(first)).toEqual({ adjustment: false, tax: false });
    // Two drafts promise nothing: each is counted on its own record alone.
    const second = await half({ tax: 100, adjustment: 1, adjustmentNote: 'نقل' });
    expect(await marks(first)).toEqual({ adjustment: false, tax: false });
    expect(await marks(second)).toEqual({ adjustment: true, tax: false });
    const live = await submitted(first);
    expect(await marks(second), 'the first’s tax counted beside it').toEqual({
      adjustment: true,
      tax: true,
    });
    expect(await marks(first)).toEqual({ adjustment: false, tax: false });
    await ended(live, 'rejected');
    expect(await marks(first), 'an order that bought nothing carries nothing').toEqual({
      adjustment: false,
      tax: false,
    });
    expect(await marks(second)).toEqual({ adjustment: true, tax: false });
    // One above the quotation by itself carries nothing either, once it bought nothing.
    await ended(await submitted(second), 'rejected');
    expect(await marks(second)).toEqual({ adjustment: false, tax: false });
  });

  it('counts for that mark the orders of its own quotation, and not another supplier’s', async () => {
    const from = await award({ winners: [[0], [1]] });
    await submitted(
      await drafted(from, [lineOf(from, from.niles, 4, 1)], {
        quotationId: from.niles.id,
        tax: 900,
        adjustment: 50,
        adjustmentNote: 'نقل',
      }),
    );
    const palms = await drafted(from, [lineOf(from, from.palms, 5)], { tax: 168 });
    expect((await read(palms)).aboveQuotation).toEqual({ adjustment: false, tax: false });
  });

  it('names the other orders of its award that the reader may open, no draft, and the reason one was rejected', async () => {
    const from = await award({ winners: [[0], [1]] });
    const rejected = await submitted(
      await drafted(from, [lineOf(from, from.palms, 6)], {
        tax: 10,
        adjustment: 5,
        adjustmentNote: 'نقل',
      }),
    );
    await ended(rejected, 'rejected', {
      approvalSteps: [
        {
          stepIndex: 0,
          approverUserId: new Types.ObjectId(affairs.id),
          outcome: 'rejected',
          comment: 'السعر مرتفع',
          at: new Date(),
        },
      ],
    });
    const niles = await submitted(
      await drafted(from, [lineOf(from, from.niles, 4, 1)], { quotationId: from.niles.id }),
      'issued',
    );
    await drafted(from, [lineOf(from, from.palms, 1)]);
    // One cancelled before it was ever sent has no number to be named by.
    answered(await cancel(manager, await drafted(from, [lineOf(from, from.palms, 1)])));
    // One returned for amendment is a draft again, though it keeps its number.
    await ended(await submitted(await drafted(from, [lineOf(from, from.palms, 1)])), 'draft');
    const again = await drafted(from, [lineOf(from, from.palms, 4)]);
    const others = [
      expect.objectContaining({
        id: niles.id,
        number: niles.number,
        status: 'issued',
        supplier: expect.objectContaining({ code: nile.code }) as object,
        netTotal: 760,
        finalTotal: 760,
        rejectionReason: null,
      }),
      {
        id: rejected.id,
        number: rejected.number,
        status: 'rejected',
        supplier: { supplierId: palm.id, code: palm.code, name: palm.name },
        netTotal: 300,
        adjustment: 5,
        tax: 10,
        finalTotal: 315,
        rejectionReason: 'السعر مرتفع',
      },
    ];
    expect((await read(again)).otherOrders).toEqual(others);
    // Whoever decides orders reads the same record.
    const decides = await signIn('decides', [APPROVE], 'organization', atA);
    expect((await read(again, decides)).otherOrders).toEqual(others);
    expect((await read(niles)).otherOrders.map(({ id }) => id)).toEqual([rejected.id]);
  });

  it('hides an order the reader may not open, and still counts what it carries', async () => {
    const from = await award({ buyer: buyerB });
    // B's own buyer and one of A's order from the same award.
    const here = await submitted(
      await drafted(from, [lineOf(from, from.palms, 5)], { tax: 168 }, officer),
    );
    const there = await drafted(from, [lineOf(from, from.palms, 5)], { tax: 1 }, buyerB);
    const seen = await read(there, buyerB);
    expect(seen).toMatchObject({ otherOrders: [], aboveQuotation: { tax: true } });
    expect((await read(there)).otherOrders.map(({ id }) => id)).toEqual([here.id]);
    expect((await read(here)).otherOrders, 'a draft is nobody’s other order').toEqual([]);
  });
});

describe('the register (P4 plan §4.1)', () => {
  let first: AdministrationPurchaseOrderDetailDto;
  let second: Claimed;
  let third: AdministrationPurchaseOrderDetailDto;
  let from: Award;
  const found = async (query: string): Promise<string[]> =>
    (await listed(auditor, query))
      .map(({ id }) => id)
      .filter((id) => [first, second, third].some((one) => one.id === id));

  beforeAll(async () => {
    from = await award({ winners: [[0], [1]] });
    const stationer = await supplier({ name: { ar: 'مكتبة النخيل', en: 'Palm Stationers' } });
    const pr = await approved([{ itemId: paper.id, qty: 1 }]);
    const other = await award({
      pr,
      lines: [{ sources: [source(pr, 1)] }],
      quotations: [{ supplierId: stationer.id, offers: [[1, 10]] }],
      winners: [[0]],
    });
    first = await drafted(from, [lineOf(from, from.palms, 1)]);
    second = await submitted(
      await drafted(from, [lineOf(from, from.niles, 1, 1)], { quotationId: from.niles.id }),
      'issued',
    );
    third = await drafted(other, [lineOf(other, other.palms, 1)]);
  });

  it('is newest first, 25 to a page unless asked otherwise, each row by the order’s own words', async () => {
    expect(await found('')).toEqual([third.id, second.id, first.id]);
    const page = await as(auditor.token).get('/purchase-orders');
    expect((page.body as { meta: { pageSize: number } }).meta.pageSize).toBe(25);
    const row = (await listed(auditor)).find(({ id }) => id === second.id);
    expect(row).toEqual({
      id: second.id,
      number: second.number,
      status: 'issued',
      receiptStatus: 'notReceived',
      supplier: { supplierId: nile.id, code: nile.code, name: nile.name },
      rfqId: from.rfq.id,
      rfqNumber: from.rfq.number,
      currency: 'EGP',
      finalTotal: 190,
      expectedDeliveryAt: null,
      branchId: world.branchAId,
      branchName: { ar: 'فرع أ', en: 'Branch A' },
      createdByUserId: officer.id,
      createdAt: second.createdAt,
      issuedAt: null,
      version: 0,
    });
  });

  it('is narrowed by status, supplier, RFQ, request and day', async () => {
    expect(await found('&status=issued')).toEqual([second.id]);
    expect(await found('&status=draft,issued')).toEqual([third.id, second.id, first.id]);
    expect(await found(`&supplierId=${nile.id}`)).toEqual([second.id]);
    expect(await found(`&rfqId=${from.rfq.id}`)).toEqual([second.id, first.id]);
    expect(await found(`&purchaseRequestId=${from.pr.id}`)).toEqual([second.id, first.id]);
    // Cairo days, both included.
    await plant(first, { createdAt: new Date('2026-03-04T21:59:59.000Z') });
    await plant(second, { createdAt: new Date('2026-03-04T22:00:00.000Z') });
    expect(await found('&to=2026-03-04')).toEqual([first.id]);
    expect(await found('&from=2026-03-05&to=2026-03-05')).toEqual([second.id]);
    expect(await found(`&from=${cairoYmd(new Date(third.createdAt))}`)).toEqual([third.id]);
  });

  it('is searched by the start of a number or any part of the supplier’s name', async () => {
    expect(await found(`&search=${second.number.toLowerCase()}`)).toEqual([second.id]);
    expect(await found(`&search=${second.number.slice(3)}`)).toEqual([]);
    expect(await found('&search=stationers')).toEqual([third.id]);
    expect(await found(`&search=${encodeURIComponent('النخيل')}`)).toEqual([third.id]);
    // A character the search would otherwise read as a pattern is only itself.
    expect(await found('&search=.')).toEqual([]);
  });

  it('takes no other parameter, and no other status: 400', async () => {
    for (const query of ['status=evaluating', 'pageSize=101', 'sortBy=number', 'branchId=x']) {
      refused(await as(auditor.token).get(`/purchase-orders?${query}`), 400, 'VALIDATION_FAILED');
    }
  });
});

describe('who reads and who writes (P4 plan §4.2, §9.3; design §7.2)', () => {
  let from: Award;
  let inA: AdministrationPurchaseOrderDetailDto;
  let inB: AdministrationPurchaseOrderDetailDto;

  beforeAll(async () => {
    from = await award({ buyer: buyerB });
    inA = await drafted(from, [lineOf(from, from.palms, 1)]);
    inB = await drafted(from, [lineOf(from, from.palms, 1)], {}, buyerB);
  });

  it('a branch’s buyer has their branch’s orders alone; another branch’s is 404 to read or change', async () => {
    expect(new Set((await listed(buyerB)).map(({ branchId }) => branchId))).toEqual(
      new Set([world.branchBId]),
    );
    expect((await listed(buyerB)).map(({ id }) => id)).toContain(inB.id);
    refused(await as(buyerB.token).get(`/purchase-orders/${inA.id}`), 404, 'NOT_FOUND');
    refused(await edit(buyerB, inA, { notes: 'x' }), 404, 'NOT_FOUND');
  });

  it('an organization’s buyer has both, as the top bar narrows them', async () => {
    const ids = (await listed(officer)).map(({ id }) => id);
    expect(ids).toEqual(expect.arrayContaining([inA.id, inB.id]));
    const narrowed = (await listed(officer, '', world.branchBId)).map(({ id }) => id);
    expect(narrowed).toContain(inB.id);
    expect(narrowed).not.toContain(inA.id);
    const under = as(officer.token, world.branchBId);
    refused(await under.get(`/purchase-orders/${inA.id}`), 404, 'NOT_FOUND');
    refused(
      await under.patch(`/purchase-orders/${inA.id}`, { version: inA.version }),
      404,
      'NOT_FOUND',
    );
  });

  it('a department’s grant reads its branch’s orders, whichever department wrote them, and writes none: 403, its acts out of reach', async () => {
    const clerk = await signIn('department', [VIEW, EDIT, CLOSE], 'department', elsewhereInA);
    expect(actsOf(await read(inA, clerk))).toEqual(['edit:outOfReach', 'cancel:outOfReach']);
    refused(await as(clerk.token).get(`/purchase-orders/${inB.id}`), 404, 'NOT_FOUND');
    refused(await edit(clerk, inA, { notes: 'x' }), 403, 'FORBIDDEN');
    refused(await cancel(clerk, inA), 403, 'FORBIDDEN');
  });

  it('an `own` grant reads nothing, its holder’s orders included: an order is a branch’s', async () => {
    const own = await signIn('own', [VIEW], 'own', atA);
    await plant(inA, { createdBy: new Types.ObjectId(own.id) });
    expect(await listed(own)).toEqual([]);
    refused(await as(own.token).get(`/purchase-orders/${inA.id}`), 404, 'NOT_FOUND');
    await plant(inA, { createdBy: new Types.ObjectId(officer.id) });
  });

  it('whoever decides orders opens one, and has no register of them without `.view`', async () => {
    const decides = await signIn('approver', [APPROVE], 'branch', atA);
    expect((await read(inA, decides)).availableActions).toEqual([]);
    refused(await as(decides.token).get(`/purchase-orders/${inB.id}`), 404, 'NOT_FOUND');
    refused(await as(decides.token).get('/purchase-orders'), 403, 'FORBIDDEN');
    // The two keys are asked apart: a branch's `.view` beside an organization's `.approve`.
    const role = await rbacService.createRole(
      { name: { en: 'Order approver', ar: 'معتمد أوامر الشراء' }, permissionKeys: [APPROVE] },
      world.adminId,
    );
    const both = await signIn('view-and-approve', [VIEW], 'branch', atA);
    await rbacService.ensureAssignment(both.id, String(role._id), 'organization');
    expect((await read(inB, both)).id).toBe(inB.id);
    expect((await listed(both)).map(({ id }) => id)).not.toContain(inB.id);
  });

  it('each route asks for its own key, and each bundle holds what its work needs', async () => {
    const writes = (who: { token: string }) => [
      as(who.token).post('/purchase-orders', bodyOf(from, [])),
      as(who.token).patch(`/purchase-orders/${inA.id}`, { version: inA.version }),
      as(who.token).post(`/purchase-orders/${inA.id}/cancel`, { version: inA.version }),
      as(who.token).get(`/purchase-orders/award?rfqId=${from.rfq.id}`),
    ];
    // The affairs manager and the auditor read; the outsider and nobody do nothing.
    for (const who of [affairs, auditor]) {
      expect(actsOf(await read(inA, who))).toEqual([]);
      for (const answer of writes(who)) refused(await answer, 403, 'FORBIDDEN');
    }
    const outsider = { token: world.outsiderToken };
    for (const answer of [
      ...writes(outsider),
      as(outsider.token).get('/purchase-orders'),
      as(outsider.token).get(`/purchase-orders/${inA.id}`),
    ]) {
      refused(await answer, 403, 'FORBIDDEN');
    }
    expect((await request(world.app).get('/api/v1/administration/purchase-orders')).status).toBe(
      401,
    );
  });

  it('a writer who may not open the order is answered 204 to every act, and each write stands', async () => {
    const blind = await signIn('blind', [CREATE, EDIT, CLOSE, RFQ_VIEW], 'organization', atA);
    const done = (res: Answer): void => {
      expect(res.status, JSON.stringify(res.body)).toBe(204);
      expect(res.body).toEqual({});
    };
    done(await post(blind, bodyOf(from, [])));
    const order = await AdministrationPurchaseOrderModel.findOne({ createdBy: blind.id })
      .lean()
      .exec();
    const id = String(order?._id);
    done(await edit(blind, { id, version: 0 }, { notes: 'دون عرض' }));
    done(await cancel(blind, { id, version: 1 }));
    expect(await stored(id)).toMatchObject({ status: 'cancelled', notes: 'دون عرض', __v: 2 });
  });
});

describe('what an order names answers for it (P4 plan §6.7, §7.7, §7.8)', () => {
  it('an item keeps its unit while an order that is not cancelled names it', async () => {
    const named = await item();
    const pr = await approved([{ itemId: named.id, qty: 1 }]);
    const from = await award({
      pr,
      lines: [{ sources: [source(pr, 1)] }],
      quotations: [{ supplierId: palm.id, offers: [[1, 10]] }],
      winners: [[0]],
    });
    const order = await drafted(from, [lineOf(from, from.palms, 1)]);
    const rename = () => change('/items', named, { unitId: box.id });
    refused(await rename(), 422, 'ADMINISTRATION_ITEM_UNIT_LOCKED', [
      'unitId:purchaseRequestLine',
      'unitId:rfqLine',
      'unitId:purchaseOrderLine',
    ]);
    answered(await cancel(manager, order));
    refused(await rename(), 422, 'ADMINISTRATION_ITEM_UNIT_LOCKED', [
      'unitId:purchaseRequestLine',
      'unitId:rfqLine',
    ]);
  });

  it('a warehouse stays open while an order that has not ended is delivered to it (OD-70 B)', async () => {
    const store = await warehouse();
    const from = await award();
    const order = await drafted(from, [
      lineOf(from, from.palms, 1),
      lineOf(from, from.palms, 1, 1, { deliveryWarehouseId: store.id }),
    ]);
    const close = () => change('/warehouses', store, { isActive: false });
    refused(await close(), 422, 'ADMINISTRATION_DEACTIVATION_BLOCKED', ['isActive:openDocument']);
    answered(await cancel(manager, order));
    answered(await close());
  });

  it('a request’s record and an RFQ’s name the orders their reader may open, and never a price', async () => {
    const from = await award({ buyer: buyerB });
    const mine = await submitted(await drafted(from, [lineOf(from, from.palms, 5)]), 'issued');
    const theirs = await drafted(from, [lineOf(from, from.palms, 5)], {}, buyerB);
    const refs = [
      { id: theirs.id, number: null, status: 'draft' },
      { id: mine.id, number: mine.number, status: 'issued' },
    ];
    const requestFor = async (who: Person) =>
      answered<AdministrationPurchaseRequestDetailDto>(
        await as(who.token).get(`/purchase-requests/${from.pr.id}`),
      );
    const rfqFor = async (who: Person) =>
      answered<AdministrationRfqDetailDto>(await as(who.token).get(`/rfqs/${from.rfq.id}`));
    expect((await requestFor(officer)).orders).toEqual(refs);
    expect((await rfqFor(officer)).orders).toEqual(refs);
    expect((await rfqFor(buyerB)).orders).toEqual([refs[0]]);
    // The requester sees how far the request went, and no order.
    const seen = await requestFor(focalB);
    expect(seen).toMatchObject({ orders: [], orderStatus: 'partiallyOrdered' });
    expect(seen.lines.map(({ orderedQty }) => orderedQty)).toEqual([5, 0]);
  });

  it('the queue says of each awarded line whether it is ordered, drafted, or neither yet', async () => {
    const from = await award();
    const hints = async (who = officer) =>
      answered<AdministrationPurchaseRequestAwaitingSourcingDto[]>(
        await as(who.token).get('/purchase-requests/awaiting-sourcing?pageSize=100'),
      )
        .find(({ id }) => id === from.pr.id)
        ?.lines.map(({ rfqs }) => rfqs.map(({ order }) => order));
    const none = { state: 'notOrdered', number: null };
    expect(await hints()).toEqual([[none], [none]]);
    const order = await drafted(from, [lineOf(from, from.palms, 5)]);
    expect(await hints()).toEqual([[{ state: 'drafted', number: null }], [none]]);
    const live = await submitted(order);
    expect(await hints()).toEqual([[{ state: 'ordered', number: live.number }], [none]]);
    // A buyer who may not open orders is told that one holds it, and not which.
    const reads = await signIn(
      'queue-reader',
      ['administrationPurchaseRequest.view', 'administrationRfq.create'],
      'organization',
      atA,
    );
    expect(await hints(reads)).toEqual([[{ state: 'ordered', number: null }], [none]]);
    await ended(live, 'rejected');
    expect(await hints()).toEqual([[none], [none]]);
  });

  it('a request that something is ordered of is not cancelled, and the refusal names the orders that hold it', async () => {
    const from = await award();
    const cancelPr = async () =>
      as(manager.token).post(`/purchase-requests/${from.pr.id}/cancel`, {
        version: (await AdministrationPurchaseRequestModel.findById(from.pr.id).lean().exec())?.__v,
        reason: 'لم يعد مطلوبًا',
      });
    const [one, two] = [
      await submitted(await drafted(from, [lineOf(from, from.palms, 6)])),
      await submitted(await drafted(from, [lineOf(from, from.palms, 4)]), 'issued'),
    ];
    const res = await cancelPr();
    refused(res, 422, BLOCKED, ['lines.0.orderedQty:ordered']);
    const said = () => (res.body as { error: { details: { message: string }[] } }).error.details;
    expect(said().map(({ message }) => message)).toEqual([`${two.number}, ${one.number}`]);
    await ended(one, 'rejected');
    await ended(two, 'cancelled');
    answered(await cancelPr());
  });
});

describe('two acts at once (P4 plan §12.2)', () => {
  it('an edit against a cancel: whichever lands first, the other says the order ended or changed', async () => {
    const from = await award();
    const order = await drafted(from);
    landFirst(() => cancel(manager, order));
    refused(
      await edit(officer, order, { notes: 'متأخر' }),
      422,
      'ADMINISTRATION_INVALID_TRANSITION',
      ['status:cancelled'],
    );
    expect(await stored(order.id)).toMatchObject({ status: 'cancelled', __v: order.version + 1 });

    const other = await drafted(from);
    setAdministrationHookForTests('purchaseOrder.cancel.beforeWrite', async () => {
      await edited(other, { notes: 'أسبق' });
    });
    refused(await cancel(manager, other), 409, 'STALE_DOCUMENT');
    expect(await stored(other.id)).toMatchObject({ status: 'draft', notes: 'أسبق' });
    expect((await trail(other)).map(({ action }) => action)).toEqual(['create', 'update']);
  });

  it('an act holds the order to its status as well as its version, for a write that counted none', async () => {
    const from = await award();
    const [edits, cancels] = [await drafted(from), await drafted(from)];
    landFirst(() => plant(edits, { status: 'rejected' }));
    refused(await edit(officer, edits, { notes: 'x' }), 422, 'ADMINISTRATION_INVALID_TRANSITION', [
      'status:rejected',
    ]);
    setAdministrationHookForTests('purchaseOrder.cancel.beforeWrite', () =>
      plant(cancels, { status: 'rejected' }),
    );
    refused(await cancel(manager, cancels), 422, 'ADMINISTRATION_INVALID_TRANSITION', [
      'status:rejected',
    ]);
    for (const { id, version } of [edits, cancels]) {
      expect(await stored(id)).toMatchObject({ status: 'rejected', __v: version });
    }
  });

  it('two cancels, or two edits: one lands', async () => {
    const from = await award();
    const [order, other] = [await drafted(from), await drafted(from)];
    const cancels = await Promise.all([cancel(manager, order), cancel(manager, order)]);
    expect(cancels.map(({ status }) => status).sort((a, b) => a - b)).toEqual([200, 422]);
    expect((await trail(order)).map(({ action }) => action)).toEqual(['create', 'cancel']);
    const edits = await Promise.all([
      edit(officer, other, { notes: 'أ' }),
      edit(officer, other, { notes: 'ب' }),
    ]);
    expect(edits.map(({ status }) => status).sort((a, b) => a - b)).toEqual([200, 409]);
    expect((await stored(other.id))?.__v).toBe(other.version + 1);
  });
});

describe('what the boot leaves (P4 plan §6.5, §6.6)', () => {
  it('raises this year’s counter, and the indexes the reads of an award and of a request need', async () => {
    expect(
      await AdministrationCounterModel.findOne({ key: yearAtBoot }).lean().exec(),
    ).toMatchObject({ seq: 0 });
    const indexes = await AdministrationPurchaseOrderModel.collection.indexes();
    expect(indexes.map(({ name }) => name).sort()).toEqual([
      '_id_',
      'ix_branch_status_created',
      'ix_pr',
      'ix_rfq',
      'ix_supplier_status',
      'ux_number',
    ]);
    expect(indexes.find(({ name }) => name === 'ux_number')).toMatchObject({ unique: true });
  });

  it('answers an RFQ’s orders from `ix_rfq` and a request’s from `ix_pr`, never by reading every order', async () => {
    const from = await award();
    const order = await drafted(from);
    const { collection } = AdministrationPurchaseOrderModel;
    /** The indexes the planner may answer the read with, as the code sends it. */
    const mayUse = async (run: () => Promise<unknown>): Promise<string[]> => {
      const sent = (await commandsOn(collection.name, run)).find(
        ({ commandName }) => commandName === 'find',
      );
      const { filter, sort } = sent?.command as {
        filter: Record<string, unknown>;
        sort: Record<string, 1 | -1>;
      };
      const plans = await collection.find(filter).sort(sort).explain('queryPlanner');
      return [...JSON.stringify(plans).matchAll(/"indexName":"([^"]+)"/g)].map((m) => String(m[1]));
    };
    const repository = administrationPurchaseOrderRepository;
    expect(await mayUse(() => repository.ofRfq(from.rfq.id))).toContain('ix_rfq');
    expect(await mayUse(() => listed(auditor, `&rfqId=${from.rfq.id}`))).toContain('ix_rfq');
    expect(await mayUse(() => repository.citing([from.pr.id]))).toContain('ix_pr');
    expect((await repository.ofRfq(from.rfq.id)).map(({ _id }) => String(_id))).toEqual([order.id]);
  });
});
