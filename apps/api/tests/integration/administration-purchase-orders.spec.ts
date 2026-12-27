// Purchase orders over real HTTP, real RBAC and a real database (P4 plan §12.2; P4.4): the draft
// written from an award, what it may take of the award and of the requests behind it, its edit and
// its cancel; what may be ordered of an award now; the record and the register, as each reader has
// them; and what the orders answer to the item, the warehouse, the request and the RFQ they name.
// From P4.5 its submission — numbered, its quantities claimed, on the chain of the band its net total
// falls in, all of it or nothing — and its ways out: decided rung by rung, returned, or cancelled, each
// giving back what it held. From P4.6 its paper, previewed until it is approved and counted from then
// on; its issue to its supplier; and the copy that comes back signed. From P4.7 the cancel of what is
// left of it, and the register taken away as a file. From P4.8 whom each of its acts tells, its
// approvers' daily reminder, and the page the company's management decides it on.
//
// What a mocked spec cannot see: the award read from the RFQ and its quotations as they were stored;
// quantities the live orders of an award hold together, whoever may open them; scope by real grants,
// under the branch the buyer works in; and an act meeting another on the same row, or two submissions
// on the same offer, the same request or the same counter.
//
// A close has its own suites, `administration-order-closing` and `-order-receiving`: a case here that needs a closed order plants it. After every case the claims the requests carry are the quantities the live orders hold.
import { Readable } from 'node:stream';
import ExcelJS from 'exceljs';
import request from 'supertest';
import { Types } from 'mongoose';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  AdministrationEvents,
  AdministrationTemplates,
  ExecutiveTemplates,
  PO_CANCELLABLE,
  PO_CONTENT_EDITABLE,
  type AdministrationCatalogItemDto,
  type AdministrationItemCategoryDto,
  type AdministrationItemDto,
  type AdministrationPurchaseOrderAwaitingDecisionDto,
  type AdministrationPurchaseOrderAwardDto,
  type AdministrationPurchaseOrderDetailDto,
  type AdministrationPurchaseOrderDto,
  type AdministrationPurchaseOrderPaperDto,
  type AdministrationPurchaseRequestAwaitingSourcingDto,
  type AdministrationProcurementPolicyDto,
  type AdministrationPurchaseRequestDetailDto,
  type AdministrationQuotationDto,
  type AdministrationRfqDetailDto,
  type AdministrationSupplierDetailDto,
  type AdministrationWarehouseDto,
  type DataScope,
  type EventEnvelope,
  type ExecutiveDecisionDto,
  type ExecutiveFiguresDto,
} from '@ecms/contracts';
import { subscribe } from '../../src/platform/kernel/event-bus';
import { AuditLogModel } from '../../src/platform/audit/audit.model';
import { directoryProfileService } from '../../src/platform/directory';
import { FileModel } from '../../src/platform/files/file.model';
import { NotificationModel } from '../../src/platform/notifications/notification.model';
import { rbacService } from '../../src/platform/rbac';
import { RoleModel } from '../../src/platform/rbac/role.model';
import { UserModel } from '../../src/platform/users/user.model';
import { unitOfWork } from '../../src/platform/kernel/unit-of-work';
import { AdministrationPurchaseOrderModel } from '../../src/modules/administration/procurement/purchase-orders/purchase-order.model';
import { administrationPurchaseOrderRepository } from '../../src/modules/administration/procurement/purchase-orders/purchase-order.repository';
import { giveBackPurchaseRequestLines } from '../../src/modules/administration/procurement/purchase-requests/purchase-request-progress';
import { AdministrationPurchaseRequestModel } from '../../src/modules/administration/procurement/purchase-requests/purchase-request.model';
import { administrationPurchaseRequestRepository } from '../../src/modules/administration/procurement/purchase-requests/purchase-request.repository';
import { AdministrationQuotationModel } from '../../src/modules/administration/procurement/quotations/quotation.model';
import { AdministrationRfqModel } from '../../src/modules/administration/procurement/rfqs/rfq.model';
import { purchaseOrderApprovalType } from '../../src/modules/administration/shared/approvals';
import { AdministrationCounterModel } from '../../src/modules/administration/shared/counter.model';
import { cairoYmd } from '../../src/modules/administration/shared/cairo-day';
import { documentNumberAt } from '../../src/modules/administration/shared/document-number';
import { setAdministrationHookForTests } from '../../src/modules/administration/shared/test-hooks';
import { AdministrationWarehouseModel } from '../../src/modules/administration/warehouses/warehouses/warehouse.model';
import { ExecutiveDecisionNoteModel } from '../../src/modules/executive/decisions/decision-note.model';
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
const PRINT = 'administrationPurchaseOrder.print';
const ISSUE = 'administrationPurchaseOrder.issue';
const CLOSE = 'administrationPurchaseOrder.close';
const EXPORT = 'administrationPurchaseOrder.export';
const OVERRIDE = 'approval.override';
const RFQ_VIEW = 'administrationRfq.view';
const RFQ_AWARD = 'administrationRfq.award';
const BLOCKED = 'ADMINISTRATION_TRANSITION_BLOCKED';
const NOT_PENDING = 'ADMINISTRATION_APPROVAL_NOT_PENDING';
const INACTIVE = 'ADMINISTRATION_REFERENCE_INACTIVE';
const NOT_IN_STATUS = 'ADMINISTRATION_INVALID_TRANSITION';
const DEACTIVATION_BLOCKED = 'ADMINISTRATION_DEACTIVATION_BLOCKED';
const NO_CHAIN = 'ADMINISTRATION_APPROVAL_CHAIN_MISSING';
/** By when the drafts of these cases are due, unless the case says otherwise. */
const DUE = '2099-03-01';

let world: AdministrationWorld;
let atA: { branchId: string; departmentId: string };
let atB: { branchId: string; departmentId: string };
/** A's other department, which no order is written for. */
let elsewhereInA: { branchId: string; departmentId: string };
/** This Cairo year's series, and the counter of it that the boot left. */
let yearAtBoot: string;
let counterAtBoot: { seq: number } | null;
/** The buyers' department as both branches list it, which the chains are written for. */
let purchasing: string;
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
const BRANCH_A = { ar: 'فرع أ', en: 'Branch A' };
const BRANCH_B = { ar: 'فرع ب', en: 'Branch B' };
/** A store as an order's line and its paper name it. */
const storeOf = ({ id, code, name }: AdministrationWarehouseDto, branchName = BRANCH_A) => ({
  warehouseId: id,
  code,
  name,
  branchName,
});
/** Whose approved requests the awards buy for, one per branch. */
let focalA: Person;
let focalB: Person;
/** On the first rung of an order of A's; the second is the affairs manager's, over the company. */
let firstApprover: Person;
/** Holds the platform's override over the company, and stands on no rung. */
let overrider: Person;
/** What the acts told the rest of the system, as an automation would hear it. */
const heard: EventEnvelope[] = [];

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
    awarder?: Person;
  } = {},
): Promise<Award> => {
  const pr = over.pr ?? (await approved(undefined, over.buyer === buyerB ? focalB : focalA));
  const { rfq, quotations } = await awardedRfq(
    world.app,
    { buyer: (over.buyer ?? officer).token, awarder: (over.awarder ?? manager).token },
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
/** `qty` of a quotation's line at `i`, bought for the request's line of the same place, into A's store. */
const lineOf = (
  { pr }: Pick<Award, 'pr'>,
  quotation: AdministrationQuotationDto,
  qty: number,
  i = 0,
  over: Line = {},
): Line => ({
  quotationLineId: quotation.lines[i]?.lineId,
  sources: [source(pr, qty, i)],
  deliveryWarehouseId: storeA.id,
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
  expectedDeliveryAt: DUE,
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
const submit = (who: Person, order: Read) =>
  as(who.token).post(`/purchase-orders/${order.id}/submit`, { version: order.version });
const cancel = (who: Person, order: Read, body: Record<string, unknown> = {}) =>
  as(who.token).post(`/purchase-orders/${order.id}/cancel`, { version: order.version, ...body });
/** `lines` as the place of each of the order's lines and the quantity cut of it. */
const cancelRemainder = (
  who: { token: string },
  order: Pick<AdministrationPurchaseOrderDetailDto, 'id' | 'version' | 'lines'>,
  lines: [at: number, qty: number][],
  reason = 'اعتذر عن الباقي',
) =>
  as(who.token).post(`/purchase-orders/${order.id}/cancel-remainder`, {
    version: order.version,
    reason,
    lines: lines.map(([at, qty]) => ({ lineId: order.lines[at]?.lineId, qty })),
  });
const decide = (who: { token: string }, order: Read, decision: string, comment?: string) =>
  as(who.token).post(`/purchase-orders/${order.id}/decide`, {
    version: order.version,
    decision,
    ...(comment === undefined ? {} : { comment }),
  });
const issue = (who: { token: string }, order: Read) =>
  as(who.token).post(`/purchase-orders/${order.id}/issue`, { version: order.version });
const print = (who: { token: string }, { id }: { id: string }, activeBranchId?: string) =>
  as(who.token, activeBranchId).post(`/purchase-orders/${id}/print`, {});
const printed = async (
  order: { id: string },
  who = officer,
): Promise<AdministrationPurchaseOrderPaperDto> => answered(await print(who, order));
const returned = (who: { token: string }, order: Read, reason = 'راجع الكميات') =>
  as(who.token).post(`/purchase-orders/${order.id}/return`, { version: order.version, reason });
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
/** One more key, over the company, for someone whose own keys reach a branch. */
const holdsEverywhere = async (who: Person, key: string): Promise<void> => {
  const role = await rbacService.createRole(
    { name: { en: `${key} ${next()}`, ar: `${key} ${next()}` }, permissionKeys: [key] },
    world.adminId,
  );
  await rbacService.ensureAssignment(who.id, String(role._id), 'organization');
};
/** What a request says was ordered of each of its lines, and how far it went. */
const orderedOf = async ({ id }: { id: string }) => {
  const doc = await AdministrationPurchaseRequestModel.findById(id).lean().exec();
  return [doc?.orderStatus, ...(doc?.lines ?? []).map(({ orderedQty }) => orderedQty)];
};
const allEventsOf = ({ id }: { id: string }) =>
  heard
    .filter(({ payload }) => (payload as { purchaseOrderId: string }).purchaseOrderId === id)
    .map(({ name, payload }) => ({ name, payload }));
/** What was told of an order beside its submission. */
const eventsOf = (order: { id: string }) =>
  allEventsOf(order).filter(({ name }) => name !== AdministrationEvents.PurchaseOrderSubmitted);
/** What every event of an order says: which one, whose, and how many lines. */
const factsOf = (order: Claimed) => ({
  purchaseOrderId: order.id,
  number: order.number,
  branchId: order.branchId,
  lineCount: order.lines.length,
  supplierId: order.supplier.supplierId,
});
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
/** The draft submitted; and approved, by the desk over its first; and sent, where the case needs it. */
const submitted = async (
  order: Read,
  status: 'pendingApproval' | 'approved' | 'issued' = 'pendingApproval',
  who = officer,
): Promise<Claimed> => {
  let sent = answered<AdministrationPurchaseOrderDetailDto>(await submit(who, order));
  if (status !== 'pendingApproval') sent = answered(await decide(affairs, sent, 'approved'));
  if (status === 'issued') sent = answered(await issue(officer, sent));
  const { number } = sent;
  if (number === null) throw new Error('a submission numbers its order');
  expect(sent.status).toBe(status);
  return { ...sent, number };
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

/** The copy that comes back from the supplier: `label` tells one from another. */
const copy = (label = next()) => ({
  buffer: Buffer.from(`%PDF-1.4 signed order ${label}`),
  filename: `أمر موقع ${label}.pdf`,
  contentType: 'application/pdf',
});
const copyOf = ({ id }: { id: string }): string => `/purchase-orders/${id}/signed-copy`;
const fileCopy = (who: { token: string }, order: Read, file = copy()) =>
  as(who.token).upload(copyOf(order), { version: String(order.version) }, file);
const withdrawCopy = (who: { token: string }, order: Read) =>
  as(who.token).delete(`${copyOf(order)}?version=${String(order.version)}`);
const readCopy = (who: { token: string }, order: { id: string }) =>
  as(who.token).get(copyOf(order));
const copyId = ({ signedCopy }: AdministrationPurchaseOrderDetailDto): string | null =>
  signedCopy?.fileId ?? null;
const filesOf = ({ id }: { id: string }) =>
  FileModel.find({
    'entityRef.moduleId': 'administration',
    'entityRef.entityType': 'purchaseOrder',
    'entityRef.entityId': id,
  })
    .sort({ _id: 1 })
    .lean()
    .exec();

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

/**
 * The chain of a band's orders, by its approval number, as the platform's screen writes it: a desk in
 * the department, then one over the company.
 */
const chained = async (band: number): Promise<void> => {
  const res = await request(world.app)
    .put('/api/v1/platform/approvals')
    .set('Authorization', `Bearer ${world.adminToken}`)
    .send({
      requestType: purchaseOrderApprovalType(band),
      departmentCatalogId: purchasing,
      branchId: null,
      steps: ['unit', 'organization'].map((level) => ({
        permissionKey: APPROVE,
        level,
        label: null,
      })),
      isActive: true,
      basedOn: null,
    });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
};

/** The policy's bands, each a limit in pounds, null for the open one; the first keeps its chain. */
const setLimits = async (limits: readonly (number | null)[]): Promise<number[]> => {
  const { version, quotationBands } = answered<AdministrationProcurementPolicyDto>(
    await as(world.adminToken).get('/procurement-policy'),
  );
  const minimumQuotations = quotationBands[0]?.minimumQuotations ?? 1;
  const after = answered<AdministrationProcurementPolicyDto>(
    await as(world.adminToken).patch('/procurement-policy', {
      version,
      quotationBands: limits.map((upTo, i) => ({
        upTo,
        minimumQuotations,
        approvalBand: quotationBands[i]?.approvalBand ?? null,
      })),
    }),
  );
  return after.quotationBands.map(({ approvalBand }) => approvalBand);
};
/** A case under bands of its own, by their approval numbers; then the one open band again. */
const withBands = async (
  limits: readonly (number | null)[],
  run: (bands: [first: number, second: number]) => Promise<void>,
): Promise<void> => {
  const [first = 0, second = 0] = await setLimits(limits);
  try {
    await run([first, second]);
  } finally {
    await setLimits([null]);
  }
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
  counterAtBoot = await AdministrationCounterModel.findOne({ key: yearAtBoot }).lean().exec();
  purchasing = await org('/department-catalog', {
    code: 'ADM-PO',
    name: { ar: 'المشتريات', en: 'Purchasing' },
  });
  const otherId = await org('/department-catalog', {
    code: 'ADM-PO-2',
    name: { ar: 'الأرشيف', en: 'Archive' },
  });
  const department = (code: string, branchId: string, of = purchasing) =>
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

  await chained(1);
  firstApprover = await world.person('po-unit', [APPROVE], 'department', atA, {
    departmentCatalogId: purchasing,
    branchIds: [],
  });
  overrider = await world.person('po-override', [OVERRIDE, VIEW], 'organization', atA);
  for (const name of [
    AdministrationEvents.PurchaseOrderSubmitted,
    AdministrationEvents.PurchaseOrderApproved,
    AdministrationEvents.PurchaseOrderRejected,
    AdministrationEvents.PurchaseOrderIssued,
    AdministrationEvents.PurchaseOrderCancelled,
  ]) {
    subscribe(name, `purchase-orders-integration-${name}`, (envelope) => {
      heard.push(envelope);
    });
  }
}, 240_000);

afterEach(async () => {
  vi.restoreAllMocks();
  const acts = [
    'submit',
    'decide',
    'return',
    'print',
    'issue',
    'signedCopy',
    'cancel',
    'cancelRemainder',
  ] as const;
  for (const act of acts) {
    setAdministrationHookForTests(`purchaseOrder.${act}.beforeWrite`, null);
  }
  setAdministrationHookForTests('purchaseRequest.cancelRemainder.beforeWrite', null);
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
        deliveryWarehouse: storeOf(storeA),
        notes: 'الدور الأرضي',
        sources: [{ ...source(from.pr, 10), purchaseRequestNumber: from.pr.number }],
      }),
      expect.objectContaining({
        itemId: toner.id,
        qty: 3,
        unitPrice: 200,
        lineTotal: 600,
        deliveryWarehouse: storeOf(storeB, BRANCH_B),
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
      deliveryWarehouseId: storeA.id,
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
        deliveryWarehouse: { ...storeOf(closes), name: renamed },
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
    const live = await submitted(await read(order));
    for (const [status] of statuses) {
      await plant(live, { status });
      refused(await edit(officer, order, { notes: 'x' }), 422, NOT_IN_STATUS, [`status:${status}`]);
    }
    await plant(live, { status: 'approved' });
    expect(await stored(order.id)).toMatchObject({ notes: 'أول', __v: order.version + 2 });
  });
});

describe('a draft’s cancel (PO9)', () => {
  it('needs no reason of a draft that never took a number, and is the manager’s, not the officer’s (OD-28 A)', async () => {
    const order = await drafted(await award());
    refused(await cancel(officer, order), 403, 'FORBIDDEN');
    expect(actsOf(await read(order))).toEqual(['edit:on', 'submit:on', 'print:on']);
    expect(actsOf(await read(order, manager))).toEqual([
      'edit:on',
      'submit:on',
      'print:on',
      'cancel:on',
    ]);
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
    refused(await cancel(manager, gone), 422, NOT_IN_STATUS, ['status:cancelled']);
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

  it('is no event, and moves no request', async () => {
    const from = await award();
    const order = await drafted(from);
    answered(await cancel(manager, order));
    expect(eventsOf(order)).toEqual([]);
    expect(await orderedOf(from.pr)).toEqual(['notOrdered', 0, 0]);
  });
});

describe('a submission (PO2; P4 plan §4.2, §4.4, §7.8)', () => {
  /** How often this RFQ was written: a submission raises it by one, and writes nothing else of it. */
  const rfqVersion = async ({ rfq }: Award) =>
    (await AdministrationRfqModel.findById(rfq.id).lean().exec())?.__v ?? -1;
  const lastNumber = async () =>
    (await AdministrationCounterModel.findOne({ key: yearAtBoot }).lean().exec())?.seq ?? -1;
  const claimed = ({ pr }: Award, i: number) => ({
    purchaseRequest: pr.number,
    prLineId: pr.lines[i]?.lineId,
  });
  /** That a submission left the order, its request and the series as they were. */
  const leaves = async (from: Award, order: Read, act: () => Promise<void>): Promise<void> => {
    const before = [await orderedOf(from.pr), await rfqVersion(from), await lastNumber()];
    await act();
    expect([await orderedOf(from.pr), await rfqVersion(from), await lastNumber()]).toEqual(before);
    expect(await stored(order.id)).toMatchObject({
      status: 'draft',
      submittedAt: null,
      approvalRequestType: null,
      __v: order.version,
    });
    expect((await trail(order)).map(({ action }) => action)).not.toContain('statusChange');
    expect(allEventsOf(order)).toEqual([]);
  };

  it('takes the next number, claims what it buys and waits on its band’s chain: the record, its trail and its event', async () => {
    const from = await award();
    const order = await drafted(from);
    const [was, last] = [await rfqVersion(from), await lastNumber()];
    const sent = answered<AdministrationPurchaseOrderDetailDto>(await submit(officer, order));
    const number = `PO-${yearAtBoot.slice(-4)}-${String(last + 1).padStart(6, '0')}`;
    expect(sent).toMatchObject({
      status: 'pendingApproval',
      number,
      submittedBy: officer.id,
      businessDate: cairoYmd(new Date(sent.submittedAt ?? 0)),
      approvalTrail: {
        requestType: purchaseOrderApprovalType(1),
        currentStep: 0,
        viewerMayDecide: false,
      },
      version: order.version + 1,
    });
    expect(actsOf(sent)).toEqual(['print:on']);
    expect(await orderedOf(from.pr)).toEqual(['fullyOrdered', 10, 4]);
    expect(await rfqVersion(from)).toBe(was + 1);
    expect(await stored(order.id)).toMatchObject({
      signatories: [{ role: 'procurementOfficer' }, { role: 'procurementManager' }],
      approvalSteps: [],
      approvalChainShape: [{ level: 'unit' }, { level: 'organization' }],
    });
    const row = (await trail(order)).at(-1);
    expect(row).toMatchObject({ action: 'statusChange', by: officer.id });
    expect(row?.changes).toEqual([
      { field: 'status', old: 'draft', new: 'pendingApproval' },
      { field: 'number', old: null, new: number },
      { field: 'requestType', old: null, new: purchaseOrderApprovalType(1) },
      { field: 'totalMinor', old: null, new: 130_000 },
      { field: 'finalTotalMinor', old: null, new: 130_000 },
      {
        field: 'claimed',
        old: null,
        new: [
          { ...claimed(from, 0), itemCode: paper.code, qty: 10 },
          { ...claimed(from, 1), itemCode: toner.code, qty: 4 },
        ],
      },
    ]);
    expect(allEventsOf(order)).toEqual([
      {
        name: AdministrationEvents.PurchaseOrderSubmitted,
        payload: {
          purchaseOrderId: order.id,
          number,
          branchId: world.branchAId,
          lineCount: 2,
          supplierId: palm.id,
          status: 'pendingApproval',
        },
      },
    ]);
    refused(await submit(officer, sent), 422, NOT_IN_STATUS, ['status:pendingApproval']);
  });

  it('stores what it names as it is named that day, and an edit made after it was read is a 409', async () => {
    const [sells, store] = [await supplier(), await warehouse()];
    const pr = await approved([{ itemId: paper.id, qty: 5 }]);
    const from = await award({
      pr,
      lines: [{ sources: [source(pr, 5)] }],
      quotations: [{ supplierId: sells.id, offers: [[5, 10]] }],
      winners: [[0]],
    });
    const order = await drafted(from, [
      lineOf(from, from.palms, 5, 0, { deliveryWarehouseId: store.id, notes: 'الدور الثاني' }),
    ]);
    const [supplierNow, storeNow] = [
      { ar: 'شركة الواحة للتوريدات', en: 'Oasis Supplies' },
      { ar: 'مخزن المعادي', en: 'Maadi store' },
    ];
    // After the last edit, which reads the names too.
    const after = await edited(order, { notes: 'الاتصال قبل التسليم' });
    answered(await change('/suppliers', sells, { name: supplierNow }));
    answered(await change('/warehouses', store, { name: storeNow }));
    await plant(order, { branch: { code: 'OLD', name: { ar: 'اسم سابق', en: 'Former name' } } });
    refused(await submit(officer, order), 409, 'STALE_DOCUMENT');
    expect(await submitted(after)).toMatchObject({
      supplier: { name: supplierNow },
      lines: [
        {
          lineId: order.lines[0]?.lineId,
          deliveryWarehouse: { name: storeNow },
          notes: 'الدور الثاني',
        },
      ],
      notes: 'الاتصال قبل التسليم',
    });
    expect((await stored(order.id))?.branch.name).toEqual({ ar: 'فرع أ', en: 'Branch A' });
  });

  it('says all a draft lacks at once, beside what its lines are refused for, and writes nothing', async () => {
    const from = await award();
    const none = await drafted(from, [], { expectedDeliveryAt: undefined });
    await leaves(from, none, async () => {
      refused(await submit(officer, none), 422, BLOCKED, [
        'lines:noLines',
        'expectedDeliveryAt:missing',
      ]);
    });
    const order = await drafted(from, [
      lineOf(from, from.palms, 10, 0, { deliveryWarehouseId: undefined }),
      lineOf(from, from.palms, 4, 1),
    ]);
    await plantQuotation(from.palms.id, { validUntil: new Date('2026-01-10T00:00:00.000Z') });
    await plant(order, { expectedDeliveryAt: new Date('2026-01-10T00:00:00.000Z') });
    await AdministrationPurchaseRequestModel.collection.updateOne(
      { _id: new Types.ObjectId(from.pr.id) },
      { $set: { 'lines.1.cancelledQty': 3 } },
    );
    await leaves(from, order, async () => {
      refused(await submit(officer, order), 422, BLOCKED, [
        'lines.1.sources.0.qty:qtyTooLarge:1',
        'lines.0.deliveryWarehouseId:missing',
        'expectedDeliveryAt:past',
        'expiredOfferNote:required',
      ]);
    });
    const whole = await edited(order, {
      lines: [lineOf(from, from.palms, 10), lineOf(from, from.palms, 1, 1)],
      expectedDeliveryAt: cairoYmd(new Date()),
      expiredOfferNote: 'أكد المورد السعر',
    });
    const live = await submitted(whole);
    expect((await trail(live)).at(-1)?.changes).toContainEqual({
      field: 'expiredOfferNote',
      old: null,
      new: 'أكد المورد السعر',
    });
  });

  it('is refused for what was retired since the draft was written, each by its place', async () => {
    const [goes, sells, closes] = [await item(), await supplier(), await warehouse()];
    const pr = await approved([{ itemId: goes.id, qty: 5 }]);
    const from = await award({
      pr,
      lines: [{ sources: [source(pr, 5)] }],
      quotations: [{ supplierId: sells.id, offers: [[5, 10]] }],
      winners: [[0]],
    });
    const to = { deliveryWarehouseId: closes.id };
    const order = await drafted(from, [lineOf(from, from.palms, 5, 0, to)]);
    await retire('/items', goes);
    await retire('/suppliers', sells);
    // A draft keeps its warehouse open: one that closed as the draft was being written is found here.
    refused(await change('/warehouses', closes, { isActive: false }), 422, DEACTIVATION_BLOCKED);
    await AdministrationWarehouseModel.collection.updateOne(
      { _id: new Types.ObjectId(closes.id) },
      { $set: { isActive: false } },
    );
    await leaves(from, order, async () => {
      refused(await submit(officer, order), 422, INACTIVE, [
        'lines.0.deliveryWarehouseId:inactive',
        'lines.0.itemId:inactive',
        'supplierId:inactive',
      ]);
    });
  });

  it('is on the band its net total falls in, the limit included, whatever the supplier is paid', async () => {
    await withBands([1000, null], async ([, second]) => {
      const from = await award();
      const at = async (cartridges: number, over: Line) => {
        const lines = [lineOf(from, from.palms, 4), lineOf(from, from.palms, cartridges, 1)];
        return drafted(from, lines, over);
      };
      const small = await at(4, { tax: 140 });
      expect([small.netTotal, small.finalTotal]).toEqual([1000, 1140]);
      const large = await drafted(
        from,
        [lineOf(from, from.palms, 6), lineOf(from, from.palms, 4, 1)],
        {
          adjustment: -200,
          adjustmentNote: 'خصم الكمية',
        },
      );
      expect([large.netTotal, large.finalTotal]).toEqual([1100, 900]);
      // Nobody has said who approves the second band's: refused, by the number its chain goes by.
      await leaves(from, large, async () => {
        refused(await submit(officer, large), 422, NO_CHAIN, [
          `approval:noChain:${String(second)}`,
        ]);
      });
      await chained(second);
      expect((await submitted(large)).approvalTrail).toMatchObject({
        requestType: purchaseOrderApprovalType(second),
      });
      const other = await award();
      const inFirst = await submitted(
        await drafted(other, [lineOf(other, other.palms, 4), lineOf(other, other.palms, 4, 1)], {
          tax: 140,
        }),
      );
      expect(inFirst.approvalTrail).toMatchObject({ requestType: purchaseOrderApprovalType(1) });
    });
  });

  it('stays on its band while it waits, whatever the policy becomes, and takes its new total’s when it is sent again', async () => {
    await withBands([1000, null], async ([, second]) => {
      await chained(second);
      const from = await award();
      const order = await submitted(await drafted(from));
      expect(order.approvalTrail).toMatchObject({ requestType: purchaseOrderApprovalType(second) });
      await setLimits([5000, null]);
      const passed = answered<AdministrationPurchaseOrderDetailDto>(
        await decide(firstApprover, order, 'approved'),
      );
      expect(passed.approvalTrail).toMatchObject({
        requestType: purchaseOrderApprovalType(second),
      });
      await setLimits([1000, null]);
      const back = answered<AdministrationPurchaseOrderDetailDto>(await returned(affairs, passed));
      const less = await edited(back, { lines: [lineOf(from, from.palms, 4, 1)] });
      // Numbered last year, and signed for then by somebody who has left.
      const lastYear = new Date('2025-12-30T00:00:00.000Z');
      await plant(order, {
        businessDate: lastYear,
        submittedAt: lastYear,
        signatories: [{ role: 'procurementManager', title: 'مدير سابق', name: 'اسم سابق' }],
      });
      const [last, was] = [await lastNumber(), await rfqVersion(from)];
      // Another buyer may send what a colleague wrote, and is the one who sent it.
      const again = await submitted(less, undefined, manager);
      expect(again).toMatchObject({
        number: order.number,
        businessDate: '2025-12-30',
        submittedBy: manager.id,
        netTotal: 800,
        approvalTrail: { requestType: purchaseOrderApprovalType(1), currentStep: 0 },
      });
      expect(cairoYmd(new Date(again.submittedAt ?? 0))).toBe(cairoYmd(new Date()));
      expect((await stored(order.id))?.signatories).toMatchObject([
        { role: 'procurementOfficer', title: 'مسؤول المشتريات', name: null },
        { role: 'procurementManager', title: 'مدير المشتريات', name: null },
      ]);
      const row = (await trail(order)).at(-1);
      expect(row).toMatchObject({ action: 'statusChange', by: manager.id });
      expect(row?.changes).toContainEqual({
        field: 'number',
        old: order.number,
        new: order.number,
      });
      expect(row?.changes.at(-1)).toMatchObject({ field: 'claimed', new: [{ qty: 4 }] });
      expect(
        allEventsOf(order).filter(
          ({ name }) => name === AdministrationEvents.PurchaseOrderSubmitted,
        ),
      ).toHaveLength(2);
      expect(await rfqVersion(from), 'its award is touched again').toBe(was + 1);
      expect(await lastNumber(), 'and no other number is taken').toBe(last);
      expect(await orderedOf(from.pr)).toEqual(['partiallyOrdered', 0, 4]);
    });
  });

  it('is refused where the desk it would wait on is held only by whoever made its award (OD-21 B)', async () => {
    const chooser = await world.person('chooser-b', [APPROVE], 'department', atB, {
      departmentCatalogId: purchasing,
      branchIds: [],
    });
    for (const key of [RFQ_VIEW, RFQ_AWARD]) await holdsEverywhere(chooser, key);
    const mine = await award({ buyer: buyerB, awarder: chooser });
    const order = await drafted(mine, undefined, {}, buyerB);
    await leaves(mine, order, async () => {
      refused(await submit(buyerB, order), 422, NO_CHAIN, ['approval:noEligibleApprover:1']);
    });
    // Another's award waits on the same desk.
    const theirs = await award({ buyer: buyerB });
    const live = await submitted(await drafted(theirs, undefined, {}, buyerB), undefined, buyerB);
    expect((await read(live, chooser)).availableActions).toEqual([
      expect.objectContaining({ key: 'decide', enabled: true }),
      expect.objectContaining({ key: 'return', enabled: true }),
    ]);
  });

  it('is nobody’s to send once the buyer’s department left the branch', async () => {
    const from = await award();
    const order = await drafted(from);
    await plant(order, { departmentId: new Types.ObjectId(atB.departmentId) });
    await leaves(from, order, async () => {
      refused(await submit(officer, order), 422, BLOCKED, ['departmentId:copyMoved']);
    });
  });

  /** Six for one request and nine for another, drafted on an offer of ten: only the offer runs out. */
  const rivalsOnOneOffer = async () => {
    const [one, two] = [
      await approved([{ itemId: paper.id, qty: 6 }]),
      await approved([{ itemId: paper.id, qty: 9 }]),
    ];
    const from = await award({
      pr: one,
      lines: [{ sources: [source(one, 6), source(two, 9)] }],
      quotations: [{ supplierId: palm.id, offers: [[10, 50]] }],
      winners: [[0]],
    });
    const buy = (what: ReturnType<typeof source>) =>
      drafted(from, [{ ...lineOf(from, from.palms, 1), sources: [what] }]);
    return { one, two, first: await buy(source(one, 6)), second: await buy(source(two, 9)) };
  };

  it('two orders on one offer at once: the second is told what is left of it', async () => {
    const { one, first, second } = await rivalsOnOneOffer();
    setAdministrationHookForTests('purchaseOrder.submit.beforeWrite', async () => {
      setAdministrationHookForTests('purchaseOrder.submit.beforeWrite', null);
      await submitted(second);
    });
    refused(await submit(officer, first), 422, BLOCKED, ['lines.0.qty:overOffered:1']);
    expect(await orderedOf(one)).toEqual(['notOrdered', 0]);
    expect(await stored(first.id)).toMatchObject({ status: 'draft', number: null });
    // And with nobody holding either back.
    const [third, fourth] = [await award(), await award()];
    for (const each of [third, fourth]) {
      const rivals = [await drafted(each), await drafted(each)];
      const answers = await Promise.all(rivals.map((order) => submit(officer, order)));
      expect(answers.map(({ status }) => status).sort((a, b) => a - b)).toEqual([200, 422]);
      expect(await orderedOf(each.pr)).toEqual(['fullyOrdered', 10, 4]);
    }
  });

  it('two returned orders on one offer, sent again at once, meet on the RFQ they buy under', async () => {
    // They take no number and share no request, so nothing else they write is common.
    for (let round = 0; round < 2; round += 1) {
      const { one, two, first, second } = await rivalsOnOneOffer();
      const rivals: AdministrationPurchaseOrderDetailDto[] = [];
      for (const order of [first, second]) {
        rivals.push(answered(await returned(firstApprover, await submitted(order))));
      }
      // Both judged before either writes: the first to come waits for the second.
      let secondCame = (): void => undefined;
      const both = new Promise<void>((resolve) => {
        secondCame = resolve;
      });
      setAdministrationHookForTests('purchaseOrder.submit.beforeWrite', async () => {
        setAdministrationHookForTests('purchaseOrder.submit.beforeWrite', async () => {
          secondCame();
          return both;
        });
        await both;
      });
      const answers = await Promise.all(rivals.map((order) => submit(officer, order)));
      const lost = answers.find(({ status }) => status !== 200);
      expect(answers.map(({ status }) => status).sort((a, b) => a - b)).toEqual([200, 422]);
      expect(lost?.body).toMatchObject({ error: { details: [{ code: 'overOffered' }] } });
      const held = [await orderedOf(one), await orderedOf(two)].map(([, qty]) => Number(qty));
      expect([
        [6, 0],
        [0, 9],
      ]).toContainEqual(held);
    }
  });

  it('two awards of one request at once: the second is told what is still to buy', async () => {
    const pr = await approved();
    const [here, there] = [await award({ pr }), await award({ pr })];
    const [first, second] = [
      await drafted(here, [lineOf(here, here.palms, 7)]),
      await drafted(there, [lineOf(there, there.palms, 6)]),
    ];
    const last = await lastNumber();
    setAdministrationHookForTests('purchaseOrder.submit.beforeWrite', async () => {
      setAdministrationHookForTests('purchaseOrder.submit.beforeWrite', null);
      await submitted(second);
    });
    refused(await submit(officer, first), 422, BLOCKED, ['lines.0.sources.0.qty:qtyTooLarge:4']);
    expect(await orderedOf(pr)).toEqual(['partiallyOrdered', 6, 0]);
    expect(await lastNumber(), 'the number it had taken went back').toBe(last + 1);
  });

  it('takes all of its requests or none: the last one gone leaves the others as they were', async () => {
    const requests = [
      await approved([{ itemId: paper.id, qty: 3 }]),
      await approved([{ itemId: paper.id, qty: 3 }]),
      await approved([{ itemId: paper.id, qty: 3 }]),
    ].sort((a, b) => (a.id < b.id ? -1 : 1));
    const [first, , last] = requests;
    if (first === undefined || last === undefined) throw new Error('three requests');
    const sources = requests.map((pr) => source(pr, 3));
    const from = await award({
      pr: first,
      lines: [{ sources }],
      quotations: [{ supplierId: palm.id, offers: [[9, 50]] }],
      winners: [[0]],
    });
    const order = await drafted(from, [{ ...lineOf(from, from.palms, 3), sources }]);
    await leaves(from, order, async () => {
      setAdministrationHookForTests('purchaseOrder.submit.beforeWrite', async () => {
        answered(
          await as(manager.token).post(`/purchase-requests/${last.id}/cancel`, {
            version: last.version,
            reason: 'لم يعد مطلوبًا',
          }),
        );
      });
      refused(await submit(officer, order), 422, BLOCKED, [
        `lines.0.sources.${String(order.lines[0]?.sources.findIndex(({ purchaseRequestId }) => purchaseRequestId === last.id))}:notSourceable`,
      ]);
    });
    for (const pr of requests.slice(0, 2)) expect(await orderedOf(pr)).toEqual(['notOrdered', 0]);
  });

  it('against the cancel of what is left of a request: whichever lands first, the other is told', async () => {
    const pr = await approved();
    const [from, beside] = [await award({ pr }), await award({ pr })];
    await submitted(await drafted(beside, [lineOf(beside, beside.palms, 2)]));
    const now = async () =>
      (await AdministrationPurchaseRequestModel.findById(pr.id).lean().exec())?.__v ?? -1;
    const cut = async (qty: number) =>
      as(manager.token).post(`/purchase-requests/${pr.id}/cancel-remainder`, {
        version: await now(),
        reason: 'قلّ الاحتياج',
        lines: [{ lineId: pr.lines[0]?.lineId, qty }],
      });
    const [eight, five] = [
      await drafted(from, [lineOf(from, from.palms, 8)]),
      await drafted(from, [lineOf(from, from.palms, 5)]),
    ];
    setAdministrationHookForTests('purchaseOrder.submit.beforeWrite', async () => {
      answered(await cut(3));
    });
    refused(await submit(officer, eight), 422, BLOCKED, ['lines.0.sources.0.qty:qtyTooLarge:5']);
    setAdministrationHookForTests('purchaseOrder.submit.beforeWrite', null);
    setAdministrationHookForTests('purchaseRequest.cancelRemainder.beforeWrite', async () => {
      await submitted(five);
    });
    expect((await cut(1)).status).toBe(422);
    expect(await orderedOf(pr)).toEqual(['partiallyOrdered', 7, 0]);
  });

  it('against an edit or a cancel of the same draft: it says what the draft became', async () => {
    const from = await award();
    const [edits, ends] = [await drafted(from), await drafted(from)];
    setAdministrationHookForTests('purchaseOrder.submit.beforeWrite', async () => {
      await edited(edits, { notes: 'أسبق' });
    });
    refused(await submit(officer, edits), 409, 'STALE_DOCUMENT');
    setAdministrationHookForTests('purchaseOrder.submit.beforeWrite', async () => {
      answered(await cancel(manager, ends));
    });
    refused(await submit(officer, ends), 422, NOT_IN_STATUS, ['status:cancelled']);
    setAdministrationHookForTests('purchaseOrder.submit.beforeWrite', null);
    // Sent twice at once, it goes once and takes one number.
    const [order, last] = [await read(edits), await lastNumber()];
    const both = await Promise.all([submit(officer, order), submit(officer, order)]);
    expect(both.map(({ status }) => status).sort((a, b) => a - b)).toEqual([200, 422]);
    expect(await lastNumber()).toBe(last + 1);
    expect(await orderedOf(from.pr)).toEqual(['fullyOrdered', 10, 4]);
  });

  it('twenty at once take twenty numbers in a row, those of one award and those of others', async () => {
    const shared = await award();
    const drafts: AdministrationPurchaseOrderDetailDto[] = [];
    for (let i = 0; i < 10; i += 1) {
      drafts.push(await drafted(shared, [lineOf(shared, shared.palms, 1)]));
    }
    const others = await Promise.all(Array.from({ length: 10 }, () => approved()));
    for (const pr of others) drafts.push(await drafted(await award({ pr })));
    const last = await lastNumber();
    const answers = await Promise.all(drafts.map((order) => submit(officer, order)));
    expect(answers.map(({ status }) => status)).toEqual(drafts.map(() => 200));
    const numbers = answers.map((res) => data<AdministrationPurchaseOrderDetailDto>(res).number);
    expect(numbers.sort()).toEqual(
      drafts.map((_, i) => `PO-${yearAtBoot.slice(-4)}-${String(last + 1 + i).padStart(6, '0')}`),
    );
    expect(await orderedOf(shared.pr)).toEqual(['partiallyOrdered', 10, 0]);
  });
});

describe('a decision on an order’s chain (PO3, PO4; P4 plan §4.2, §7.6)', () => {
  it('passes from rung to rung, and the last approves: the record, its trail and its one event', async () => {
    const from = await award();
    const order = await submitted(await drafted(from));
    const waiting = await read(order, firstApprover);
    expect(actsOf(waiting)).toEqual(['decide:on', 'return:on']);
    expect(waiting.approvalTrail).toMatchObject({ currentStep: 0, viewerMayDecide: true });
    expect([waiting.submittedBy, waiting.submittedAt]).toEqual([officer.id, expect.any(String)]);
    const passed = answered<AdministrationPurchaseOrderDetailDto>(
      await decide(firstApprover, order, 'approved', 'السعر مناسب'),
    );
    expect(passed).toMatchObject({
      status: 'pendingApproval',
      approvedAt: null,
      version: order.version + 1,
      approvalTrail: { currentStep: 1, viewerMayDecide: false },
    });
    expect(actsOf(passed)).toEqual(['decide:separationOfDuties', 'return:notYourStep']);
    expect(eventsOf(order), 'a rung that does not settle is no event').toEqual([]);

    const approvedBy = answered<AdministrationPurchaseOrderDetailDto>(
      await decide(affairs, passed, 'approved'),
    );
    expect(approvedBy).toMatchObject({
      status: 'approved',
      approvedByUserId: affairs.id,
      availableActions: [],
      approvalTrail: { currentStep: null, viewerMayDecide: false, viewerMayOverride: false },
    });
    expect(approvedBy.approvedAt).not.toBeNull();
    expect(actsOf(await read(order, manager))).toEqual([
      'print:on',
      'issue:on',
      'cancel:on',
      'cancelRemainder:on',
    ]);
    expect(await orderedOf(from.pr), 'an approved order still holds').toEqual([
      'fullyOrdered',
      10,
      4,
    ]);
    expect(eventsOf(order)).toEqual([
      {
        name: AdministrationEvents.PurchaseOrderApproved,
        payload: { ...factsOf(order), status: 'approved' },
      },
    ]);
    const rows = (await trail(order)).slice(2);
    expect(rows.map(({ action, by }) => [action, by])).toEqual([
      ['approvalDecision', firstApprover.id],
      ['approvalDecision', affairs.id],
    ]);
    expect(rows[0]?.changes).toEqual(
      expect.arrayContaining([
        { field: 'requestType', old: null, new: purchaseOrderApprovalType(1) },
        { field: 'comment', old: null, new: 'السعر مناسب' },
      ]),
    );
    expect(
      rows.map(({ fields }) => [fields.includes('status'), fields.includes('givenBack')]),
    ).toEqual([
      [false, false],
      [true, false],
    ]);
    refused(
      await decide(affairs, approvedBy, 'approved'),
      422,
      'ADMINISTRATION_APPROVAL_NOT_PENDING',
      ['status:approved'],
    );
  });

  it('is refused for good with a reason, and gives back to each request what the order held', async () => {
    const from = await award();
    const [order, other] = [
      await submitted(await drafted(from, [lineOf(from, from.palms, 6)])),
      await submitted(await drafted(from, [lineOf(from, from.palms, 4)])),
    ];
    refused(await decide(affairs, order, 'rejected'), 422, 'ADMINISTRATION_REASON_REQUIRED', [
      'comment:required',
    ]);
    const rejected = answered<AdministrationPurchaseOrderDetailDto>(
      await decide(affairs, order, 'rejected', 'السعر أعلى من السوق'),
    );
    expect(rejected).toMatchObject({
      status: 'rejected',
      rejectedByUserId: affairs.id,
      rejectedAt: expect.any(String) as string,
      availableActions: [],
      number: order.number,
    });
    // The other order's four stay ordered.
    expect(await orderedOf(from.pr)).toEqual(['partiallyOrdered', 4, 0]);
    const row = (await trail(order)).at(-1);
    expect(row).toMatchObject({ action: 'approvalDecision', by: affairs.id });
    expect(row?.changes.at(-1)).toEqual({
      field: 'givenBack',
      old: null,
      new: [
        {
          purchaseRequest: from.pr.number,
          prLineId: from.pr.lines[0]?.lineId,
          itemCode: paper.code,
          qty: 6,
        },
      ],
    });
    const [event, ...more] = eventsOf(order);
    expect([event?.name, more]).toEqual([AdministrationEvents.PurchaseOrderRejected, []]);
    expect(JSON.stringify(event)).not.toContain('أعلى');
    expect((await read(other)).otherOrders).toEqual([
      expect.objectContaining({ id: order.id, rejectionReason: 'السعر أعلى من السوق' }),
    ]);
    refused(await returned(affairs, rejected), 422, 'ADMINISTRATION_APPROVAL_NOT_PENDING', [
      'status:rejected',
    ]);
  });

  it('is refused to the pairs, through the override and a delegation too, and the awarder may return (OD-21 B)', async () => {
    const PAIR = 'ADMINISTRATION_SEPARATION_OF_DUTIES';
    const from = await award();
    // The submitter, who sent what the officer wrote, holding the override; the creator, by a
    // delegation of the first desk's key.
    const sender = await signIn('sender', [VIEW, CREATE, OVERRIDE], 'organization', atA);
    const order = await submitted(
      await drafted(from, [lineOf(from, from.palms, 1)]),
      undefined,
      sender,
    );
    const made = (who: { id: string }) => new Types.ObjectId(who.id);
    expect(order.submittedBy).toBe(sender.id);
    for (const act of [decide(sender, order, 'approved'), returned(sender, order)]) {
      refused(await act, 403, PAIR, ['actor:A1']);
    }
    const deputy = await signIn('deputy', [], 'own', atA);
    const granted = await request(world.app)
      .put(`/api/v1/platform/delegations/users/${deputy.id}/grants`)
      .set('Authorization', `Bearer ${world.adminToken}`)
      .send({ ...atA, permissionKeys: [APPROVE] });
    expect(granted.status, JSON.stringify(granted.body)).toBe(200);
    deputy.token = await world.login(deputy.email);
    await plant(order, { createdBy: made(deputy), submittedBy: made(officer) });
    refused(await decide(deputy, order, 'approved'), 403, PAIR, ['actor:A1']);
    // Whoever chose the offer, by an override, a delegation, and the decision's own key.
    await plant(order, { createdBy: made(officer) });
    for (const who of [overrider, deputy, affairs]) {
      await plant(order, { awardedByUserId: made(who) });
      refused(await decide(who, order, 'approved'), 403, PAIR, ['actor:B3']);
    }
    refused(await decide(affairs, order, 'rejected'), 403, PAIR, ['actor:B3']);
    // Whoever decided the rung below: the override settles one rung, and no second.
    const passed = answered<AdministrationPurchaseOrderDetailDto>(
      await decide(overrider, order, 'approved'),
    );
    refused(await decide(overrider, passed, 'approved'), 403, PAIR, ['actor:B1']);
    expect(actsOf(await read(order, affairs))).toEqual(['decide:separationOfDuties', 'return:on']);
    const back = answered<AdministrationPurchaseOrderDetailDto>(await returned(affairs, passed));
    expect(back).toMatchObject({ status: 'draft', returnedByUserId: affairs.id });
    // The deputy, by the delegated key itself: the rung below is theirs to decide, and then no other.
    const next = await submitted(await drafted(from, [lineOf(from, from.palms, 1)]));
    const once = answered<AdministrationPurchaseOrderDetailDto>(
      await decide(deputy, next, 'approved'),
    );
    expect((await stored(next.id))?.approvalSteps).toHaveLength(1);
    refused(await decide(deputy, once, 'approved'), 403, PAIR, ['actor:B1']);
  });

  it('answers whether it may be read, then its status, its version, the pairs, the reason, and the rung last', async () => {
    const from = await award();
    const order = await submitted(await drafted(from, [lineOf(from, from.palms, 1)]));
    const [elsewhere, branch] = [
      await signIn('approver-b', [APPROVE], 'branch', atB),
      await signIn('approver-branch', [APPROVE], 'branch', atA),
    ];
    for (const act of [decide(elsewhere, order, 'approved'), returned(elsewhere, order)]) {
      refused(await act, 404, 'NOT_FOUND');
    }
    for (const act of [decide(officer, order, 'approved'), returned(officer, order)]) {
      refused(await act, 403, 'FORBIDDEN');
    }
    // Each clash below is of two refusals, and the first of them answers.
    const stale = ({ id, version }: Read) => ({ id, version: version + 5 });
    const draft = await drafted(from, []);
    refused(await decide(affairs, stale(draft), 'approved'), 422, NOT_PENDING, ['status:draft']);
    await plant(order, { awardedByUserId: new Types.ObjectId(affairs.id) });
    refused(await decide(affairs, stale(order), 'approved'), 409, 'STALE_DOCUMENT');
    await plant(order, { awardedByUserId: new Types.ObjectId(manager.id) });
    // Reads the branch's orders, and stands on neither of this one's rungs.
    expect(actsOf(await read(order, branch))).toEqual(['decide:notYourStep', 'return:notYourStep']);
    refused(await decide(branch, order, 'rejected'), 422, 'ADMINISTRATION_REASON_REQUIRED');
    for (const act of [decide(branch, order, 'approved'), returned(branch, order)]) {
      refused(await act, 422, 'ADMINISTRATION_APPROVAL_NOT_YOUR_STEP');
    }
    for (const body of [
      { decision: 'approved' },
      { version: order.version, decision: 'returned' },
    ]) {
      const path = `/purchase-orders/${order.id}/decide`;
      refused(await as(affairs.token).post(path, body), 400, 'VALIDATION_FAILED');
    }
    expect(await stored(order.id)).toMatchObject({
      status: 'pendingApproval',
      approvalSteps: [],
      __v: order.version,
    });
  });

  it('follows the top bar: an approver at work in another branch finds no order of this one', async () => {
    const order = await submitted(await drafted(await award()));
    const under = as(affairs.token, world.branchBId);
    const body = { version: order.version, decision: 'approved' };
    refused(await under.post(`/purchase-orders/${order.id}/decide`, body), 404, 'NOT_FOUND');
    expect(actsOf(await read(order, affairs))).toEqual(['decide:on', 'return:on']);
    // A branch's `.view` opens it all the same, and its acts say what the route would.
    const both = await signIn('view-a-approve-all', [VIEW], 'branch', atA);
    await holdsEverywhere(both, APPROVE);
    expect(actsOf(await read(order, both))).toEqual(['decide:on', 'return:on']);
    expect(actsOf(await read(order, both, world.branchBId))).toEqual([
      'decide:outOfReach',
      'return:outOfReach',
    ]);
  });

  it('is nobody’s once the buyer’s department left the branch: the order opens, and is cancelled', async () => {
    const order = await submitted(await drafted(await award()));
    await plant(order, { departmentId: new Types.ObjectId(atB.departmentId) });
    expect(await read(order, affairs)).toMatchObject({
      approvalTrail: null,
      availableActions: [
        expect.objectContaining({ key: 'decide', enabled: false, reason: 'notYourStep' }),
        expect.objectContaining({ key: 'return', enabled: false, reason: 'notYourStep' }),
      ],
    });
    for (const act of [decide(affairs, order, 'approved'), returned(affairs, order)]) {
      refused(await act, 422, BLOCKED, ['departmentId:copyMoved']);
    }
    answered(await cancel(manager, order, { reason: 'أُغلقت الإدارة' }));
  });

  it('is on the chain and the band it was submitted on, whatever the chain became since', async () => {
    const order = await submitted(await drafted(await award()));
    // Submitted on the second band, whose chain read then as the first's does.
    await plant(order, { approvalRequestType: purchaseOrderApprovalType(2) });
    const workflows = AdministrationPurchaseOrderModel.db.collection('approval_workflows');
    const row = { requestType: purchaseOrderApprovalType(1) };
    const live = await workflows.findOne(row);
    expect(live?.steps).toHaveLength(2);
    // One desk is left of the two it was submitted on.
    await workflows.updateOne(row, { $set: { steps: live?.steps.slice(1) } });
    try {
      const passed = answered<AdministrationPurchaseOrderDetailDto>(
        await decide(firstApprover, order, 'approved'),
      );
      expect(passed).toMatchObject({
        status: 'pendingApproval',
        approvalTrail: { requestType: purchaseOrderApprovalType(2), currentStep: 1 },
      });
    } finally {
      await workflows.updateOne(row, { $set: { steps: live?.steps } });
    }
  });

  it('by an override whose holder may not open orders stands, and answers 204', async () => {
    const blind = await signIn('blind-override', [OVERRIDE], 'organization', atA);
    const order = await submitted(await drafted(await award()));
    const res = await decide(blind, order, 'approved');
    expect([res.status, res.body]).toEqual([204, {}]);
    expect((await stored(order.id))?.approvalSteps).toHaveLength(1);
  });

  it('is asked under `.approve`, then under the override, which returns an order too', async () => {
    const who = await signIn('approve-b-override-all', [APPROVE], 'branch', atB);
    await holdsEverywhere(who, OVERRIDE);
    const order = await submitted(await drafted(await award()));
    // Neither of their reads opens an order of A's.
    const res = await returned(who, order);
    expect([res.status, res.body]).toEqual([204, {}]);
    expect((await stored(order.id))?.status).toBe('draft');
  });
});

describe('a return for amendment (PO5; OD-72 B; P4 plan §4.2)', () => {
  it('leaves a draft under its number, its round kept and its chain gone, and gives back what it held', async () => {
    const from = await award();
    const order = await submitted(await drafted(from));
    const passed = answered<AdministrationPurchaseOrderDetailDto>(
      await decide(firstApprover, order, 'approved'),
    );
    const path = `/purchase-orders/${order.id}/return`;
    refused(
      await as(affairs.token).post(path, { version: passed.version }),
      400,
      'VALIDATION_FAILED',
    );
    const back = answered<AdministrationPurchaseOrderDetailDto>(
      await returned(affairs, passed, 'قلّل كمية الورق'),
    );
    expect(back.returnedAt).not.toBeNull();
    expect(back).toMatchObject({
      status: 'draft',
      number: order.number,
      returnReason: 'قلّل كمية الورق',
      returnedByUserId: affairs.id,
      approvalTrail: null,
      approvalRounds: [
        {
          round: 1,
          endedBy: 'returned',
          at: back.returnedAt,
          steps: [
            expect.objectContaining({
              deciderUserId: firstApprover.id,
              deciderName: expect.any(String) as string,
            }),
          ],
        },
      ],
    });
    expect(await stored(order.id)).toMatchObject({
      approvalSteps: [],
      approvalChainShape: [],
      approvalWorkflowId: null,
      approvalRequestType: null,
    });
    expect(await orderedOf(from.pr)).toEqual(['notOrdered', 0, 0]);
    expect(eventsOf(order), 'a return is no event').toEqual([]);
    const row = (await trail(order)).at(-1);
    expect(row).toMatchObject({ action: 'statusChange', by: affairs.id });
    expect(row?.changes.slice(0, 3)).toEqual([
      { field: 'status', old: 'pendingApproval', new: 'draft' },
      { field: 'reason', old: null, new: 'قلّل كمية الورق' },
      { field: 'round', old: null, new: 1 },
    ]);
    expect(row?.fields.at(-1)).toBe('givenBack');

    // Written again and sent again, the first desk decides again: the round before bars nobody.
    const again = await submitted(
      await edited(back, {
        lines: [lineOf(from, from.palms, 3, 0, { lineId: back.lines[0]?.lineId })],
      }),
    );
    expect(again.number).toBe(order.number);
    const next = answered<AdministrationPurchaseOrderDetailDto>(
      await decide(firstApprover, again, 'approved'),
    );
    const twice = answered<AdministrationPurchaseOrderDetailDto>(await returned(affairs, next));
    expect(twice.approvalRounds.map(({ round, steps }) => [round, steps.length])).toEqual([
      [1, 1],
      [2, 1],
    ]);
    expect(await orderedOf(from.pr)).toEqual(['notOrdered', 0, 0]);
  });
});

describe('a cancel once submitted (PO10 to PO12)', () => {
  it.each(['pendingApproval', 'approved', 'issued'] as const)(
    'ends an order in %s with its reason, gives back all it held, and says where the goods were to go',
    async (status) => {
      const from = await award();
      const order = await submitted(
        await drafted(from, [
          lineOf(from, from.palms, 10, 0, { deliveryWarehouseId: storeA.id }),
          lineOf(from, from.palms, 4, 1, { deliveryWarehouseId: storeB.id }),
        ]),
        status,
      );
      refused(await cancel(officer, order, { reason: 'x' }), 403, 'FORBIDDEN');
      refused(await cancel(manager, order), 422, 'ADMINISTRATION_REASON_REQUIRED', [
        'reason:required',
      ]);
      const gone = answered<AdministrationPurchaseOrderDetailDto>(
        await cancel(manager, order, { reason: 'اعتذر المورد' }),
      );
      expect(gone).toMatchObject({
        status: 'cancelled',
        number: order.number,
        cancelReason: 'اعتذر المورد',
        // Its chain was left where it stood, and waits for nobody.
        approvalTrail: { currentStep: null, viewerMayDecide: false, viewerMayOverride: false },
      });
      // What was approved prints on, as the notice that it was cancelled (P4 plan §8.3).
      expect(actsOf(gone)).toEqual(status === 'pendingApproval' ? [] : ['print:on']);
      expect(await orderedOf(from.pr)).toEqual(['notOrdered', 0, 0]);
      expect(eventsOf(order).at(-1)).toEqual({
        name: AdministrationEvents.PurchaseOrderCancelled,
        payload: {
          ...factsOf(order),
          deliveryBranchIds: [world.branchAId, world.branchBId],
          receiptStatus: 'notReceived',
          shortClosed: false,
        },
      });
      expect((await trail(order)).at(-1)?.fields).toEqual(['status', 'reason', 'givenBack']);
    },
  );

  it('gives back what a source still held, and no more, where some was cancelled before', async () => {
    const [older, newer] = [
      await approved(undefined, focalA, 1),
      await approved(undefined, focalA, 2),
    ];
    const from = await award({
      pr: older,
      lines: [
        { sources: [source(older, 6), source(newer, 4)] },
        { sources: [source(older, 4, 1)] },
      ],
    });
    const order = await submitted(
      await drafted(from, [
        {
          quotationLineId: from.palms.lines[0]?.lineId,
          sources: [source(older, 6), source(newer, 4)],
          deliveryWarehouseId: storeA.id,
        },
      ]),
      'issued',
    );
    // Seven of the ten, as the remainder's cancel leaves them (P4.7): the newer need's four, then
    // three of the older's.
    await unitOfWork((session) =>
      giveBackPurchaseRequestLines([source(newer, 4), source(older, 3)], session),
    );
    await plant(order, { 'lines.0.cancelledQty': 7 });
    answered(await cancel(manager, order, { reason: 'اعتذر المورد' }));
    expect(await orderedOf(older)).toEqual(['notOrdered', 0, 0]);
    expect((await trail(order)).at(-1)?.changes.at(-1)?.new).toEqual([
      expect.objectContaining({ purchaseRequest: older.number, qty: 3 }),
    ]);
  });

  it('is not of an order that ended', async () => {
    const order = await submitted(await drafted(await award()));
    const ends = Object.entries(PO_CANCELLABLE).filter(([, may]) => !may);
    expect(ends).toHaveLength(3);
    for (const [status] of ends) {
      await plant(order, { status });
      refused(await cancel(manager, order, { reason: 'x' }), 422, NOT_IN_STATUS, [
        `status:${status}`,
      ]);
    }
    await plant(order, { status: 'approved' });
  });
});

describe('a cancel of what is left (OD-26 A; P4 plan §4.2, §4.4, §7.5)', () => {
  /** One order of an award of the reams, which two requests need: six by the older, four by the newer. */
  const shared = async (status: 'approved' | 'issued' = 'issued') => {
    const [older, newer] = [
      await approved(undefined, focalA, 1),
      await approved(undefined, focalA, 2),
    ];
    const from = await award({
      pr: older,
      lines: [
        { sources: [source(older, 6), source(newer, 4)] },
        { sources: [source(older, 4, 1)] },
      ],
    });
    const lines = [
      {
        quotationLineId: from.palms.lines[0]?.lineId,
        sources: [source(older, 6), source(newer, 4)],
        deliveryWarehouseId: storeA.id,
      },
      lineOf(from, from.palms, 4, 1, { deliveryWarehouseId: storeB.id }),
    ];
    return { from, older, newer, order: await submitted(await drafted(from, lines), status) };
  };

  it('cuts the lines it names and leaves the order as it was approved, giving back to the newest need first; what is left, the cancel gives back', async () => {
    const { from, older, newer, order } = await shared();
    expect(actsOf(await read(order, manager))).toEqual([
      'print:on',
      'signedCopy:on',
      'cancel:on',
      'cancelRemainder:on',
    ]);
    const told = eventsOf(order);
    const cut = answered<AdministrationPurchaseOrderDetailDto>(
      await cancelRemainder(manager, order, [[0, 5]], 'اعتذر عن الباقي'),
    );
    expect(cut).toMatchObject({
      status: 'issued',
      version: order.version + 1,
      number: order.number,
      netTotal: order.netTotal,
      finalTotal: order.finalTotal,
      cancelledTotal: 250,
      cancelledAt: null,
      cancelReason: null,
      remainderCancelledByUserId: manager.id,
      remainderCancelReason: 'اعتذر عن الباقي',
    });
    expect(cut.remainderCancelledAt).not.toBeNull();
    expect(cut.lines.map(({ qty, cancelledQty }) => [qty, cancelledQty])).toEqual([
      [10, 5],
      [4, 0],
    ]);
    // The newer need's four, then one of the older's.
    expect(await orderedOf(newer)).toEqual(['notOrdered', 0, 0]);
    expect(await orderedOf(older)).toEqual(['partiallyOrdered', 5, 4]);
    // It ends nothing, so it is no event (P4 plan §10.3); the trail says all of it.
    expect(eventsOf(order)).toEqual(told);
    const row = (await trail(order)).at(-1);
    expect(row).toMatchObject({ action: 'cancel', by: manager.id });
    expect(row?.changes).toEqual([
      { field: 'scope', old: null, new: 'remainder' },
      {
        field: 'lines',
        old: null,
        new: [{ itemCode: paper.code, deliveryWarehouse: storeA.code, qty: 5 }],
      },
      { field: 'reason', old: null, new: 'اعتذر عن الباقي' },
      {
        field: 'givenBack',
        old: null,
        new: [
          expect.objectContaining({ purchaseRequest: older.number, qty: 1 }),
          expect.objectContaining({ purchaseRequest: newer.number, qty: 4 }),
        ],
      },
    ]);
    expect(await printed(order)).toMatchObject({
      status: 'issued',
      cancelledTotal: 250,
      lines: [{ qty: 10, cancelledQty: 5 }, { cancelledQty: 0 }],
    });

    // What it freed is bought again, of the same award.
    const again = await submitted(
      await drafted(from, [
        {
          quotationLineId: from.palms.lines[0]?.lineId,
          sources: [source(older, 1), source(newer, 4)],
          deliveryWarehouseId: storeA.id,
        },
      ]),
      'approved',
    );
    expect(await orderedOf(newer)).toEqual(['partiallyOrdered', 4, 0]);

    // A second one goes on where the first stopped, over two lines at once.
    const twice = answered<AdministrationPurchaseOrderDetailDto>(
      await cancelRemainder(manager, cut, [
        [0, 2],
        [1, 4],
      ]),
    );
    expect(twice).toMatchObject({ cancelledTotal: 1150, version: cut.version + 1 });
    expect(await orderedOf(older)).toEqual(['partiallyOrdered', 4, 0]);
    // Three are left to it, which the cancel gives back; what the other order holds stays its own.
    answered(await cancel(manager, twice, { reason: 'اعتذر المورد' }));
    expect((await trail(order)).at(-1)?.changes.at(-1)?.new).toEqual([
      expect.objectContaining({ purchaseRequest: older.number, qty: 3 }),
    ]);
    expect(await orderedOf(older)).toEqual(['partiallyOrdered', 1, 0]);
    expect(await orderedOf(newer)).toEqual(['partiallyOrdered', 4, 0]);
    expect((await read(again)).lines[0]?.cancelledQty).toBe(0);
  });

  it('may come before the order is sent: the issue then names no store whose lines are all gone', async () => {
    const { older, order } = await shared('approved');
    const cut = answered<AdministrationPurchaseOrderDetailDto>(
      await cancelRemainder(manager, order, [[1, 4]]),
    );
    expect(cut).toMatchObject({ status: 'approved', cancelledTotal: 800 });
    expect(await orderedOf(older)).toEqual(['partiallyOrdered', 6, 0]);
    answered(await issue(officer, cut));
    expect(eventsOf(order).at(-1)).toMatchObject({
      name: AdministrationEvents.PurchaseOrderIssued,
      payload: { deliveryWarehouseIds: [storeA.id], deliveryBranchIds: [world.branchAId] },
    });
  });

  it('says every line it may not cut in one answer, and never leaves an order of nothing: that is the cancel', async () => {
    const { order } = await shared();
    const [first, second] = order.lines.map(({ lineId }) => lineId);
    const sent = (lines: { lineId: string | undefined; qty: number }[]) =>
      as(manager.token).post(`/purchase-orders/${order.id}/cancel-remainder`, {
        version: order.version,
        reason: 'x',
        lines,
      });
    refused(
      await sent([
        { lineId: String(new Types.ObjectId()), qty: 1 },
        { lineId: first, qty: 11 },
        { lineId: first?.toUpperCase(), qty: 1 },
        { lineId: second, qty: 5 },
      ]),
      422,
      BLOCKED,
      [
        'lines.0.lineId:unknownLine',
        'lines.1.qty:qtyTooLarge:10',
        'lines.2.lineId:duplicateLine',
        'lines.3.qty:qtyTooLarge:4',
      ],
    );
    const whole = [
      { lineId: first, qty: 10 },
      { lineId: second, qty: 4 },
    ];
    const all = await sent(whole);
    refused(all, 422, BLOCKED, ['lines:nothingLeft']);
    // The act that ends it, since no goods receipt stands on it (P5 plan §4.4).
    expect(refusal(all).details).toMatchObject([{ message: 'cancel' }]);
    // Down to the last one, which only the cancel takes: the record says why there is no part of it.
    const last = answered<AdministrationPurchaseOrderDetailDto>(
      await sent([
        { lineId: first?.toUpperCase(), qty: 9 },
        { lineId: second, qty: 4 },
      ]),
    );
    expect(actsOf(last)).toEqual([
      'print:on',
      'signedCopy:on',
      'cancel:on',
      'cancelRemainder:nothingLeft',
    ]);
    refused(await cancelRemainder(manager, last, [[0, 1]]), 422, BLOCKED, ['lines:nothingLeft']);
    refused(await cancelRemainder(manager, last, [[1, 1]]), 422, BLOCKED, [
      'lines.0.qty:qtyTooLarge:0',
    ]);
    expect(await trail(order)).toHaveLength(5);
  });

  it('is of an order approved or sent alone, at the version it was read at, with a reason and the lines it cuts', async () => {
    const order = await submitted(await drafted(await award()));
    refused(await cancelRemainder(manager, order, [[0, 1]]), 422, NOT_IN_STATUS, [
      'status:pendingApproval',
    ]);
    for (const status of ['draft', 'closed', 'rejected', 'cancelled']) {
      await plant(order, { status });
      refused(await cancelRemainder(manager, order, [[0, 1]]), 422, NOT_IN_STATUS, [
        `status:${status}`,
      ]);
    }
    await plant(order, { status: 'approved' });
    refused(
      await cancelRemainder(manager, { ...order, version: order.version - 1 }, [[0, 1]]),
      409,
      'STALE_DOCUMENT',
    );
    const lines = [{ lineId: order.lines[0]?.lineId, qty: 1 }];
    for (const body of [
      { lines },
      { reason: ' ', lines },
      { reason: 'x' },
      { reason: 'x', lines: [] },
      { reason: 'x', lines: [{ ...lines[0], qty: 0 }] },
    ]) {
      const res = await as(manager.token).post(`/purchase-orders/${order.id}/cancel-remainder`, {
        version: order.version,
        ...body,
      });
      refused(res, 400, 'VALIDATION_FAILED');
    }
    expect(await stored(order.id)).toMatchObject({
      __v: order.version,
      remainderCancelledAt: null,
    });
  });

  it('is the closer’s, within their reach: not the officer who issues, nor another branch’s', async () => {
    const order = await submitted(await drafted(await award()), 'issued');
    for (const who of [officer, affairs, auditor, firstApprover]) {
      refused(await cancelRemainder(who, order, [[0, 1]]), 403, 'FORBIDDEN');
    }
    const far = await signIn('closer-b', [VIEW, CLOSE], 'branch', atB);
    refused(await cancelRemainder(far, order, [[0, 1]]), 404, 'NOT_FOUND');
    const clerk = await signIn('closer-dept', [VIEW, CLOSE], 'department', atA);
    expect(actsOf(await read(order, clerk))).toEqual([
      'cancel:outOfReach',
      'cancelRemainder:outOfReach',
    ]);
    refused(await cancelRemainder(clerk, order, [[0, 1]]), 403, 'FORBIDDEN');
    refused(
      await as(manager.token, world.branchBId).post(
        `/purchase-orders/${order.id}/cancel-remainder`,
        {
          version: order.version,
          reason: 'x',
          lines: [{ lineId: order.lines[0]?.lineId, qty: 1 }],
        },
      ),
      404,
      'NOT_FOUND',
    );
    const near = await signIn('closer-a', [VIEW, CLOSE], 'branch', atA);
    answered(await cancelRemainder(near, order, [[0, 1]]));
  });

  it('two at once on one line take no more than was left of it: the second is told', async () => {
    const { older, newer, order } = await shared();
    setAdministrationHookForTests('purchaseOrder.cancelRemainder.beforeWrite', async () => {
      answered(await cancelRemainder(manager, order, [[0, 6]]));
    });
    refused(await cancelRemainder(manager, order, [[0, 6]]), 422, BLOCKED, [
      'lines.0.qty:qtyTooLarge:4',
    ]);
    expect((await read(order)).lines[0]?.cancelledQty).toBe(6);
    expect([await orderedOf(older), await orderedOf(newer)]).toEqual([
      ['partiallyOrdered', 4, 4],
      ['notOrdered', 0, 0],
    ]);
    // Where both would fit the second reads the order again, and may then send the same.
    const now = await read(order);
    setAdministrationHookForTests('purchaseOrder.cancelRemainder.beforeWrite', async () => {
      answered(await cancelRemainder(manager, now, [[0, 1]]));
    });
    refused(await cancelRemainder(manager, now, [[0, 1]]), 409, 'STALE_DOCUMENT');
    answered(await cancelRemainder(manager, await read(order), [[0, 1]]));
    expect((await read(order)).lines[0]?.cancelledQty).toBe(8);
  });

  it('holds each line to what is left of it as well as the order to its version, for a write that counted none', async () => {
    const { order } = await shared();
    setAdministrationHookForTests('purchaseOrder.cancelRemainder.beforeWrite', () =>
      plant(order, { 'lines.0.receivedQty': 8 }),
    );
    // As P5's receipts will count them: eight arrived, so two are still to come.
    refused(
      await cancelRemainder(manager, order, [
        [0, 3],
        [1, 1],
      ]),
      422,
      BLOCKED,
      ['lines.0.qty:qtyTooLarge:2'],
    );
    expect((await read(order)).lines.map(({ cancelledQty }) => cancelledQty)).toEqual([0, 0]);
    await plant(order, { 'lines.0.receivedQty': 0 });
  });

  it('against the cancel or the issue of the same order: whichever lands first, the other is told, and nothing is given back twice', async () => {
    const { older, order } = await shared();
    setAdministrationHookForTests('purchaseOrder.cancelRemainder.beforeWrite', async () => {
      answered(await cancel(manager, order, { reason: 'اعتذر المورد' }));
    });
    refused(await cancelRemainder(manager, order, [[0, 5]]), 422, NOT_IN_STATUS, [
      'status:cancelled',
    ]);
    expect(await orderedOf(older)).toEqual(['notOrdered', 0, 0]);

    const { order: other } = await shared('approved');
    setAdministrationHookForTests('purchaseOrder.cancel.beforeWrite', async () => {
      answered(await cancelRemainder(manager, other, [[0, 5]]));
    });
    refused(await cancel(manager, other, { reason: 'اعتذر المورد' }), 409, 'STALE_DOCUMENT');
    const cut = await read(other);
    setAdministrationHookForTests('purchaseOrder.issue.beforeWrite', async () => {
      answered(await cancelRemainder(manager, cut, [[0, 1]]));
    });
    refused(await issue(officer, cut), 409, 'STALE_DOCUMENT');
    const less = await read(other);
    expect(less).toMatchObject({ status: 'approved', issuedAt: null });
    setAdministrationHookForTests('purchaseOrder.cancelRemainder.beforeWrite', async () => {
      answered(await issue(officer, less));
    });
    refused(await cancelRemainder(manager, less, [[0, 1]]), 409, 'STALE_DOCUMENT');
    expect(await stored(other.id)).toMatchObject({ status: 'issued' });
    expect((await read(other)).lines[0]?.cancelledQty).toBe(6);
  });
});

describe('the order’s paper (P4 plan §8.3)', () => {
  const settle = (signatories: { role: string; title: string; name: string }[]) =>
    as(world.adminToken).patch('/procurement-policy/signatories', { signatories });
  /** The three of the policy's card, the procurement manager named `name`. */
  const signedBy = (name: string) => [
    { role: 'procurementOfficer', title: 'مسؤول المشتريات', name: '' },
    { role: 'procurementManager', title: 'مدير المشتريات', name },
    { role: 'affairsManager', title: 'مدير الشئون الإدارية', name: '' },
  ];
  const signers = ({ signatories }: AdministrationPurchaseOrderPaperDto) =>
    signatories.map(({ role, name }) => [role, name]);

  it('is a preview until the order is approved, and a preview counts nothing', async () => {
    const from = await award();
    const draft = await drafted(from);
    try {
      expect((await settle(signedBy('مدير أول'))).status).toBe(204);
      const first = await printed(draft);
      expect(first).toMatchObject({
        status: 'draft',
        number: null,
        businessDate: null,
        printNumber: null,
        approvals: [],
        cancelledAt: null,
      });
      // A draft's signatories are whoever signs today; an order sent keeps those of its submission.
      const bySent = [
        ['procurementOfficer', null],
        ['procurementManager', 'مدير أول'],
      ];
      expect(signers(first)).toEqual(bySent);
      const sent = await submitted(draft);
      expect((await settle(signedBy('مدير ثان'))).status).toBe(204);
      const waiting = await printed(sent);
      expect(waiting).toMatchObject({ number: sent.number, printNumber: null });
      expect(signers(waiting)).toEqual(bySent);
      // Returned, it is a draft again that keeps its number: whoever signs today is who will.
      const back = answered<AdministrationPurchaseOrderDetailDto>(await returned(affairs, sent));
      const again = await printed(back);
      expect(again).toMatchObject({ number: sent.number, printNumber: null, approvals: [] });
      expect(signers(again)).toEqual([
        ['procurementOfficer', null],
        ['procurementManager', 'مدير ثان'],
      ]);
      expect(signers(await printed(await drafted(from, [])))).toEqual([
        ['procurementOfficer', null],
        ['procurementManager', 'مدير ثان'],
      ]);
      expect(await stored(sent.id)).toMatchObject({ printCount: 0, __v: back.version });
      expect((await trail(sent)).map(({ action }) => action)).toEqual([
        'create',
        'statusChange',
        'statusChange',
      ]);
    } finally {
      await settle(signedBy(''));
    }
  });

  it('is counted from its approval on: the original, then each copy by its number, on the record and in the trail', async () => {
    const from = await award();
    const order = await submitted(
      await drafted(
        from,
        [
          lineOf(from, from.palms, 10),
          lineOf(from, from.palms, 4, 1, { deliveryWarehouseId: storeB.id }),
        ],
        { tax: 168, adjustment: -100, adjustmentNote: 'خصم الكمية', notes: 'التسليم صباحًا' },
      ),
      'approved',
    );
    const original = await printed(order);
    expect(original).toMatchObject({
      number: order.number,
      businessDate: cairoYmd(new Date()),
      status: 'approved',
      printNumber: 1,
      rfqNumber: from.rfq.number,
      supplierQuoteRef: 'PQ-7',
      supplier: { code: palm.code, taxNumber: '100-200-300', address: 'المنطقة الصناعية' },
      currency: 'EGP',
      netTotal: 1300,
      adjustment: -100,
      adjustmentNote: 'خصم الكمية',
      tax: 168,
      finalTotal: 1368,
      cancelledTotal: 0,
      expectedDeliveryAt: DUE,
      notes: 'التسليم صباحًا',
      // The first rung was answered for by the one above it, so one name stands for both.
      approvals: [{ deciderName: expect.any(String) as string }],
    });
    // Each line says its store and the store's branch, so that the supplier knows where to go.
    const paperStore = (store: AdministrationWarehouseDto, branchName = BRANCH_A) => ({
      code: store.code,
      name: store.name,
      branchName,
    });
    expect(original.lines.map((line) => [line.qty, line.unitPrice, line.warehouse])).toEqual([
      [10, 50, paperStore(storeA)],
      [4, 200, paperStore(storeB, BRANCH_B)],
    ]);
    const sent = answered<AdministrationPurchaseOrderDetailDto>(await issue(officer, order));
    expect(await printed(sent, manager)).toMatchObject({ status: 'issued', printNumber: 2 });
    const seen = await read(order);
    expect(seen).toMatchObject({ printCount: 2, version: sent.version });
    expect(seen.lastPrintedAt).not.toBeNull();
    const prints = (await trail(order)).filter(({ action }) => action === 'administrationPrint');
    expect(prints.map(({ by, changes }) => [by, changes])).toMatchObject([
      [officer.id, [{ new: 'purchaseOrder' }, { field: 'printNumber', new: 1 }]],
      [manager.id, [{ new: 'purchaseOrder' }, { field: 'printNumber', new: 2 }]],
    ]);
  });

  it('of several printed at once one is the original, and none has another’s number', async () => {
    const order = await submitted(await drafted(await award()), 'approved');
    const papers = await Promise.all([1, 2, 3, 4].map(() => printed(order)));
    expect(papers.map(({ printNumber }) => printNumber).sort()).toEqual([1, 2, 3, 4]);
    expect(await stored(order.id)).toMatchObject({ printCount: 4, __v: order.version });
  });

  it('is of the order as its count found it: marked after a cancel that lands first, and not before one', async () => {
    const order = await submitted(await drafted(await award()), 'approved');
    setAdministrationHookForTests('purchaseOrder.print.beforeWrite', async () => {
      answered(await cancel(manager, order, { reason: 'اعتذر المورد' }));
    });
    const paper = await printed(order);
    expect(paper).toMatchObject({ status: 'cancelled', printNumber: 1 });
    expect(paper.cancelledAt).not.toBeNull();
    expect(JSON.stringify(paper), 'no reason goes to the supplier').not.toContain('اعتذر');
    // It prints again, for whoever still holds the first.
    expect(await printed(order)).toMatchObject({ status: 'cancelled', printNumber: 2 });

    // The other way round: a print moves no version, so the cancel it lands under still stands.
    const other = await submitted(await drafted(await award()), 'approved');
    let before: AdministrationPurchaseOrderPaperDto | undefined;
    setAdministrationHookForTests('purchaseOrder.cancel.beforeWrite', async () => {
      before = await printed(other);
    });
    answered(await cancel(manager, other, { reason: 'اعتذر المورد' }));
    expect(before).toMatchObject({ status: 'approved', printNumber: 1, cancelledAt: null });
    expect(await printed(other)).toMatchObject({ status: 'cancelled', printNumber: 2 });
  });

  it('there is none of an order that no supplier ever held: rejected, or cancelled before its approval', async () => {
    const from = await award();
    const rejected = await submitted(await drafted(from, [lineOf(from, from.palms, 1)]));
    answered(await decide(affairs, rejected, 'rejected', 'لا'));
    const dropped = await submitted(await drafted(from, [lineOf(from, from.palms, 1)]));
    answered(await cancel(manager, dropped, { reason: 'اعتذر المورد' }));
    const draft = await drafted(from, [lineOf(from, from.palms, 1)]);
    answered(await cancel(manager, draft));
    for (const order of [rejected, dropped, draft]) {
      refused(await print(officer, order), 422, BLOCKED, ['status:notAvailable']);
      expect(actsOf(await read(order))).toEqual([]);
      expect((await stored(order.id))?.printCount).toBe(0);
    }
  });

  it('takes no word from the browser, and is printed within its key’s reach', async () => {
    const order = await submitted(await drafted(await award()), 'approved');
    const at = `/purchase-orders/${order.id}/print`;
    refused(await as(officer.token).post(at, { printNumber: 1 }), 400, 'VALIDATION_FAILED');
    refused(await print(buyerB, order), 404, 'NOT_FOUND');
    refused(await print(officer, order, world.branchBId), 404, 'NOT_FOUND');
    expect((await stored(order.id))?.printCount).toBe(0);
  });
});

describe('an issue to the supplier (PO6; design §5.6)', () => {
  it('sends an approved order: the record, its trail and its event, and it holds what it held', async () => {
    const from = await award();
    const order = await submitted(
      await drafted(from, [
        lineOf(from, from.palms, 10),
        lineOf(from, from.palms, 4, 1, { deliveryWarehouseId: storeB.id }),
      ]),
      'approved',
    );
    refused(await issue(affairs, order), 403, 'FORBIDDEN');
    refused(await issue(buyerB, order), 404, 'NOT_FOUND');
    const sent = answered<AdministrationPurchaseOrderDetailDto>(await issue(officer, order));
    expect(sent).toMatchObject({
      status: 'issued',
      issuedByUserId: officer.id,
      version: order.version + 1,
      signedCopy: null,
    });
    expect(sent.issuedAt).not.toBeNull();
    expect(actsOf(sent)).toEqual(['print:on', 'signedCopy:on']);
    expect(await orderedOf(from.pr)).toEqual(['fullyOrdered', 10, 4]);
    expect(eventsOf(order).at(-1)).toEqual({
      name: AdministrationEvents.PurchaseOrderIssued,
      payload: {
        ...factsOf(order),
        deliveryWarehouseIds: [storeA.id, storeB.id],
        deliveryBranchIds: [world.branchAId, world.branchBId],
      },
    });
    const row = (await trail(order)).at(-1);
    expect(row).toMatchObject({ action: 'statusChange', by: officer.id });
    expect(row?.changes).toEqual([
      { field: 'status', old: 'approved', new: 'issued' },
      { field: 'issuedAt', old: null, new: sent.issuedAt },
    ]);
  });

  it('is of an approved order alone, at the version it was read at', async () => {
    const waiting = await submitted(await drafted(await award()));
    refused(await issue(officer, { ...waiting, version: 0 }), 422, NOT_IN_STATUS, [
      'status:pendingApproval',
    ]);
    const order = answered<AdministrationPurchaseOrderDetailDto>(
      await decide(affairs, waiting, 'approved'),
    );
    refused(await issue(officer, waiting), 409, 'STALE_DOCUMENT');
    // A print raises no version, so whoever printed it first may still send it.
    await printed(order);
    answered(await issue(officer, order));
    refused(await issue(officer, order), 422, NOT_IN_STATUS, ['status:issued']);
  });

  it('asks nothing of what was retired since, nor of an offer whose last day has passed', async () => {
    const [sold, seller] = [await item(), await supplier()];
    const pr = await approved([{ itemId: sold.id, qty: 1 }]);
    const from = await award({
      pr,
      lines: [{ sources: [source(pr, 1)] }],
      quotations: [{ supplierId: seller.id, offers: [[1, 10]] }],
      winners: [[0]],
    });
    const order = await submitted(await drafted(from, [lineOf(from, from.palms, 1)]), 'approved');
    await retire('/items', sold);
    await retire('/suppliers', seller);
    await plant(order, { offerValidUntil: new Date('2020-01-01') });
    await plantQuotation(from.palms.id, { validUntil: new Date('2020-01-01') });
    expect(answered<AdministrationPurchaseOrderDetailDto>(await issue(officer, order)).status).toBe(
      'issued',
    );
  });

  it('against a cancel: whichever lands first, the other says what the order became', async () => {
    const from = await award();
    const [first, second] = [
      await submitted(await drafted(from, [lineOf(from, from.palms, 6)]), 'approved'),
      await submitted(await drafted(from, [lineOf(from, from.palms, 4)]), 'approved'),
    ];
    const reason = { reason: 'اعتذر المورد' };
    setAdministrationHookForTests('purchaseOrder.issue.beforeWrite', async () => {
      answered(await cancel(manager, first, reason));
    });
    refused(await issue(officer, first), 422, NOT_IN_STATUS, ['status:cancelled']);
    // An order sent may still be cancelled, once it is read again.
    setAdministrationHookForTests('purchaseOrder.cancel.beforeWrite', async () => {
      answered(await issue(officer, second));
    });
    refused(await cancel(manager, second, reason), 409, 'STALE_DOCUMENT');
    expect(await stored(second.id)).toMatchObject({ status: 'issued' });
    expect(eventsOf(first).map(({ name }) => name)).not.toContain(
      AdministrationEvents.PurchaseOrderIssued,
    );
  });

  it('of two at once one lands, and the supplier’s order is told of once', async () => {
    const order = await submitted(await drafted(await award()), 'approved');
    const both = await Promise.all([issue(officer, order), issue(manager, order)]);
    expect(both.map(({ status }) => status).sort((a, b) => a - b)).toEqual([200, 422]);
    expect(
      eventsOf(order).filter(({ name }) => name === AdministrationEvents.PurchaseOrderIssued),
    ).toHaveLength(1);
  });
});

describe('the copy the supplier signed (P4 plan §8.2; OD-31 A)', () => {
  const sentOrder = async (): Promise<Claimed> => {
    const from = await award();
    return submitted(await drafted(from, [lineOf(from, from.palms, 1)]), 'issued');
  };
  const filed = async (order: Read): Promise<AdministrationPurchaseOrderDetailDto> =>
    answered(await fileCopy(officer, order));

  it('is filed, filed again as a new version, read back and withdrawn, each audited on the order', async () => {
    const order = await sentOrder();
    refused(await readCopy(auditor, order), 404, 'NOT_FOUND');
    const first = answered<AdministrationPurchaseOrderDetailDto>(
      await fileCopy(officer, order, copy('first')),
    );
    expect(first).toMatchObject({
      status: 'issued',
      version: order.version + 1,
      signedCopy: { fileName: 'أمر موقع first.pdf', mime: 'application/pdf' },
    });
    // Whoever may open the order reads it, inline and uncached; whoever decides orders is one.
    const decides = await signIn('copy-reader', [APPROVE], 'branch', atA);
    for (const who of [auditor, affairs, decides]) {
      const res = await readCopy(who, order);
      expect(res.status).toBe(200);
      expect(res.headers).toMatchObject({
        'content-type': 'application/pdf',
        'cache-control': 'private, no-store',
        'content-disposition': `inline; filename*=UTF-8''${encodeURIComponent('أمر موقع first.pdf')}`,
      });
    }
    refused(await readCopy(buyerB, order), 404, 'NOT_FOUND');
    await FileModel.updateOne({ _id: copyId(first) }, { $set: { scanStatus: 'pending' } }).exec();
    refused(await readCopy(auditor, order), 422, 'FILE_SCAN_PENDING');
    expect((await read(order)).signedCopy?.scanStatus).toBe('pending');

    const second = await filed(first);
    expect((await filesOf(order)).map((row) => [String(row._id), row.fileVersion])).toEqual([
      [copyId(first), 1],
      [copyId(second), 2],
    ]);
    const third = answered<AdministrationPurchaseOrderDetailDto>(
      await withdrawCopy(officer, second),
    );
    expect([third.signedCopy, third.version]).toEqual([null, second.version + 1]);
    expect(await FileModel.findById(copyId(second)).lean()).toMatchObject({ isDeleted: true });
    refused(await withdrawCopy(officer, third), 404, 'NOT_FOUND');
    expect((await trail(order)).slice(-3).map(({ action, changes }) => [action, changes])).toEqual([
      ['update', [{ field: 'signedCopy', old: null, new: copyId(first) }]],
      ['update', [{ field: 'signedCopy', old: copyId(first), new: copyId(second) }]],
      ['update', [{ field: 'signedCopy', old: copyId(second), new: null }]],
    ]);
  });

  it('is taken once the order is sent, and never before, nor of one that ended otherwise', async () => {
    const from = await award();
    const draft = await drafted(from, [lineOf(from, from.palms, 1)]);
    refused(await fileCopy(officer, draft), 422, NOT_IN_STATUS, ['status:draft']);
    const sent = await submitted(draft);
    refused(await fileCopy(officer, sent), 422, NOT_IN_STATUS, ['status:pendingApproval']);
    const order = answered<AdministrationPurchaseOrderDetailDto>(
      await decide(affairs, sent, 'approved'),
    );
    refused(await fileCopy(officer, order), 422, NOT_IN_STATUS, ['status:approved']);
    const issued = answered<AdministrationPurchaseOrderDetailDto>(await issue(officer, order));
    refused(await fileCopy(affairs, issued), 403, 'FORBIDDEN');
    refused(await fileCopy(officer, order), 409, 'STALE_DOCUMENT');
    const large = { ...copy(), buffer: Buffer.alloc(11 * 1024 * 1024, 1) };
    refused(await fileCopy(officer, issued, large), 422, 'FILE_TOO_LARGE');
    const packed = { ...copy(), filename: 'copy.zip', contentType: 'application/zip' };
    refused(await fileCopy(officer, issued, packed), 422, 'FILE_TYPE_NOT_ALLOWED');
    refused(await as(officer.token).upload(copyOf(issued), {}, copy()), 400, 'VALIDATION_FAILED');
    refused(
      await as(officer.token).post(copyOf(issued), { version: issued.version }),
      400,
      'VALIDATION_FAILED',
      ['file:REQUIRED'],
    );
    expect(await filesOf(order)).toEqual([]);

    // One cancelled keeps the copy it had, to be read, and takes no other.
    const kept = await filed(issued);
    const gone = answered<AdministrationPurchaseOrderDetailDto>(
      await cancel(manager, kept, { reason: 'اعتذر المورد' }),
    );
    for (const act of [fileCopy, withdrawCopy]) {
      refused(await act(officer, gone), 422, NOT_IN_STATUS, ['status:cancelled']);
    }
    expect((await read(gone)).signedCopy?.fileId).toBe(copyId(kept));
    expect((await readCopy(auditor, gone)).status).toBe(200);
  });

  it('stays once the order closed: a clearer one may replace it, and neither a withdrawal nor Files’ own delete takes it (OD-59 (iii))', async () => {
    const holder = await world.person(
      'copy-platform',
      [VIEW, ISSUE, 'file.view', 'file.delete'],
      'organization',
    );
    const deleted = (fileId: string | null) =>
      request(world.app)
        .delete(`/api/v1/platform/files/${fileId ?? ''}`)
        .set('Authorization', `Bearer ${holder.token}`);
    const order = await filed(await sentOrder());
    await plant(order, { status: 'closed' });
    const closed = await read(order);
    expect(actsOf(closed)).toEqual(['print:on', 'signedCopy:on']);
    refused(await withdrawCopy(officer, closed), 422, NOT_IN_STATUS, ['status:closed']);
    refused(await deleted(copyId(closed)), 403, 'FORBIDDEN');
    const clearer = await filed(closed);
    expect(copyId(clearer)).not.toBe(copyId(closed));
    refused(await deleted(copyId(clearer)), 403, 'FORBIDDEN');
    expect((await filesOf(order)).map(({ isDeleted }) => isDeleted)).toEqual([false, false]);
    // The same person may delete that of an order still open, so it is the order that refused.
    const open = await filed(await sentOrder());
    expect((await deleted(copyId(open))).status).toBe(204);
    expect((await read(open)).signedCopy?.scanStatus).toBeNull();
  });

  it('of two filed at once one stands, and the other’s file is withdrawn; nor is one left by a cancel', async () => {
    const order = await sentOrder();
    let first: AdministrationPurchaseOrderDetailDto | undefined;
    setAdministrationHookForTests('purchaseOrder.signedCopy.beforeWrite', async () => {
      first = await filed(order);
    });
    refused(await fileCopy(officer, order), 409, 'STALE_DOCUMENT');
    const [lost, kept] = await filesOf(order);
    expect([lost?.isDeleted, kept?.isDeleted]).toEqual([true, false]);
    expect((await read(order)).signedCopy?.fileId).toBe(String(kept?._id));
    expect(first?.signedCopy?.fileId).toBe(String(kept?._id));

    const other = await sentOrder();
    setAdministrationHookForTests('purchaseOrder.signedCopy.beforeWrite', async () => {
      answered(await cancel(manager, other, { reason: 'اعتذر المورد' }));
    });
    refused(await fileCopy(officer, other), 422, NOT_IN_STATUS, ['status:cancelled']);
    // Its order names none, so Files lets go of the file nobody will find there.
    expect((await filesOf(other)).map(({ isDeleted }) => isDeleted)).toEqual([true]);
    expect((await stored(other.id))?.signedCopy).toBeNull();
  });
});

describe('what awaits a decision (P4 plan §4.1)', () => {
  const waiting = async (who: Person, query = '', activeBranchId?: string) =>
    answered<AdministrationPurchaseOrderAwaitingDecisionDto[]>(
      await as(who.token, activeBranchId).get(
        `/purchase-orders/awaiting-decision?pageSize=100${query}`,
      ),
    );

  it('is what its reader’s `.approve` reaches, the oldest submission first, with how long each waits', async () => {
    const from = await award();
    const [late, early, passed] = [
      await submitted(await drafted(from, [lineOf(from, from.palms, 1)])),
      await submitted(
        await drafted(from, [lineOf(from, from.palms, 1), lineOf(from, from.palms, 1, 1)]),
      ),
      await submitted(await drafted(from, [lineOf(from, from.palms, 1)])),
    ];
    await drafted(from, [lineOf(from, from.palms, 1)]);
    await submitted(await drafted(from, [lineOf(from, from.palms, 1)]), 'approved');
    const at = (day: number) => new Date(Date.UTC(2026, 0, day));
    await plant(late, { submittedAt: at(3) });
    await plant(early, { submittedAt: at(1) });
    await plant(passed, { submittedAt: at(2) });
    answered(await decide(firstApprover, passed, 'approved'));
    const mine = new Set([late.id, early.id, passed.id]);
    const rows = (await waiting(affairs)).filter(({ id }) => mine.has(id));
    expect(rows.map(({ id }) => id)).toEqual([early.id, passed.id, late.id]);
    expect((await waiting(affairs)).every(({ status }) => status === 'pendingApproval')).toBe(true);
    expect(rows[0]).toMatchObject({ lineCount: 2, waitingSince: at(1).toISOString() });
    // Its second rung began to wait when the first was decided.
    const step = (await stored(passed.id))?.approvalSteps[0];
    expect(rows[1]?.waitingSince).toBe(step?.decidedAt?.toISOString());
    // The first desk's holder has the branch's; another branch's approver has none of them.
    const reached = async (who: Person, activeBranchId?: string) =>
      (await waiting(who, '', activeBranchId)).filter(({ id }) => mine.has(id)).length;
    expect(await reached(firstApprover)).toBe(3);
    expect(await reached(affairs, world.branchBId)).toBe(0);
    expect(await reached(await signIn('awaiting-b', [APPROVE], 'branch', atB))).toBe(0);
  });

  it('is asked with `.approve` itself, and takes no filter', async () => {
    const path = '/purchase-orders/awaiting-decision';
    for (const who of [officer, auditor, overrider]) {
      refused(await as(who.token).get(path), 403, 'FORBIDDEN');
    }
    refused(await as(affairs.token).get(`${path}?status=draft`), 400, 'VALIDATION_FAILED');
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
    refused(await awardNow(editor, from.rfq.id, order.id), 422, NOT_IN_STATUS, [
      'status:pendingApproval',
    ]);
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
    await plant(order, { expiredOfferNote: 'أكد المورد السعر' });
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
    const seen = await read(again, decides);
    expect(seen.otherOrders).toEqual(others);
    expect(seen.award).toEqual((await read(again)).award);
    expect(seen.award?.quotationId).toBe(from.palms.id);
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
      expectedDeliveryAt: DUE,
      branchId: world.branchAId,
      branchName: { ar: 'فرع أ', en: 'Branch A' },
      createdByUserId: officer.id,
      createdAt: second.createdAt,
      issuedAt: second.issuedAt,
      version: second.version,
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
    // One that MongoDB refuses in a pattern is read as a space.
    for (const cut of ['%00', '%E2%80%A8']) {
      expect(await found(`&search=${cut}stationers${cut}`), cut).toEqual([third.id]);
      const none = await found(`&purchaseRequestId=${from.pr.id}&search=${cut}`);
      expect(none, cut).toEqual([second.id, first.id]);
    }
  });

  it('takes no other parameter, and no other status: 400', async () => {
    for (const query of ['status=evaluating', 'pageSize=101', 'sortBy=number', 'branchId=x']) {
      refused(await as(auditor.token).get(`/purchase-orders?${query}`), 400, 'VALIDATION_FAILED');
    }
  });
});

describe('the register taken away as a file (P4 plan §8.5; OD-60 A)', () => {
  /** What Excel would hold: the headings, then a row per line, each cell the text it was sent as. */
  const sheetOf = async (res: Answer): Promise<Record<string, string>[]> => {
    expect(res.status, res.text).toBe(200);
    const sheet = await new ExcelJS.Workbook().csv.read(Readable.from([res.text]), {
      map: (cell: string) => cell,
    });
    const [headers = [], ...rows] = sheet
      .getSheetValues()
      .slice(1)
      .map((row) => (row as string[]).slice(1));
    return rows.map((row) => Object.fromEntries(headers.map((name, at) => [name, row[at] ?? ''])));
  };
  const exported = (query: string, who: { token: string } = auditor, activeBranchId?: string) =>
    as(who.token, activeBranchId).get(`/purchase-orders/export?${query}`);
  /** The trail's rows of the exports asked with `filter`, once `n` landed: each does after its file. */
  const exportsOf = async (filter: Record<string, unknown>, n: number) => {
    const rows = async () =>
      (await trail({ id: 'export' })).filter(({ changes }) =>
        changes.some(
          ({ field, new: said }) => field === 'filter' && said === JSON.stringify(filter),
        ),
      );
    await vi.waitFor(async () => expect(await rows()).toHaveLength(n), {
      timeout: 10_000,
      interval: 20,
    });
    return rows();
  };
  const NET = 'Order net total before tax (EGP), on the order’s first row';
  const TOTAL = 'Order total (EGP), on the order’s first row';
  let from: Award;
  let sent: Claimed;

  beforeAll(async () => {
    from = await award({ buyer: buyerB });
    sent = await submitted(
      await drafted(
        from,
        [
          lineOf(from, from.palms, 6),
          lineOf(from, from.palms, 3, 1, { deliveryWarehouseId: storeB.id }),
        ],
        { tax: 100, adjustment: -50, adjustmentNote: 'خصم الكمية' },
      ),
      'issued',
    );
    sent = {
      ...sent,
      ...answered<AdministrationPurchaseOrderDetailDto>(
        await cancelRemainder(manager, sent, [[0, 2]]),
      ),
      number: sent.number,
    };
    await drafted(from, []);
    await drafted(from, [lineOf(from, from.palms, 1)], {}, buyerB);
    // The fixtures give everybody one name.
    await UserModel.updateOne(
      { _id: buyerB.id },
      { $set: { 'profile.firstName': { ar: 'هالة', en: 'Hala' } } },
    );
  });

  it('holds every order the filters find, newest first, a row per line, and says who took it', async () => {
    const res = await exported(`rfqId=${from.rfq.id}`);
    expect(res.headers).toMatchObject({
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': `attachment; filename="purchase-orders-${cairoYmd(new Date())}.csv"`,
      'cache-control': 'private, no-store',
    });
    expect(res.text.startsWith('\uFEFF')).toBe(true);
    const rows = await sheetOf(res);
    expect(
      rows.map((row) => [
        row['Purchase order'],
        row.Status,
        row.Branch,
        row['Line number'],
        row.Quantity,
        row['Cancelled quantity'],
        row[NET],
        row[TOTAL],
      ]),
    ).toEqual([
      ['', 'Draft', 'Branch B', '1', '1', '0', '50.00', '50.00'],
      // A draft with no line yet is in the register, so it is in its file.
      ['', 'Draft', 'Branch A', '', '', '', '0.00', '0.00'],
      [sent.number, 'Issued', 'Branch A', '1', '6', '2', '900.00', '950.00'],
      [sent.number, 'Issued', 'Branch A', '2', '3', '0', '', ''],
    ]);
    expect(rows[2]).toMatchObject({
      Date: cairoYmd(new Date()),
      'Supplier code': palm.code,
      Supplier: palm.name.en,
      RFQ: from.rfq.number,
      'Supplier’s reference': 'PQ-7',
      'Item code': paper.code,
      Item: paper.name.en,
      Unit: 'Ream',
      'Unit price before tax (EGP)': '50.00',
      'Line total before tax (EGP)': '300.00',
      'Delivery warehouse': storeA.name.en,
      'Delivery date': DUE,
      'Purchase requests': from.pr.number,
      'Order adjustment (EGP), on the order’s first row': '-50.00',
      'Order tax (EGP), on the order’s first row': '100.00',
    });
    expect(rows[3]?.['Delivery warehouse']).toBe(storeB.name.en);
    expect(rows.map((row) => row.Buyer)).toEqual(['Hala T', 'T T', 'T T', 'T T']);

    const [taken] = await exportsOf({ rfqId: from.rfq.id }, 1);
    expect(taken).toMatchObject({ action: 'export', by: auditor.id });
    expect(taken?.changes.slice(0, 2)).toMatchObject([
      { field: 'rowCount', new: 4 },
      { field: 'completed', new: true },
    ]);
  });

  it('takes the register’s filters, as the register takes them, and no page', async () => {
    const numbersOf = async (query: string) =>
      (await sheetOf(await exported(`rfqId=${from.rfq.id}&${query}`))).map(
        (row) => row['Purchase order'],
      );
    expect(await numbersOf('status=issued')).toEqual([sent.number, sent.number]);
    expect(await numbersOf(`supplierId=${nile.id}`)).toEqual([]);
    expect(await numbersOf(`search=${sent.number}`)).toEqual([sent.number, sent.number]);
    expect(await numbersOf(`purchaseRequestId=${from.pr.id}`)).toHaveLength(3);
    expect(await numbersOf(`to=2026-01-01`)).toEqual([]);
    for (const query of ['page=1', 'pageSize=25', 'status=evaluating', 'branchId=x']) {
      refused(await exported(query), 400, 'VALIDATION_FAILED');
    }
  });

  it('is its own key’s, within its own reach: neither `.view` nor the buyers’ keys take it', async () => {
    const mine = `rfqId=${from.rfq.id}`;
    const reader = await signIn('export-reader', [VIEW], 'organization', atA);
    const outsider = { token: world.outsiderToken };
    for (const who of [reader, officer, manager, affairs, outsider]) {
      refused(await exported(mine, who), 403, 'FORBIDDEN');
    }
    const branches = async (who: { token: string }, activeBranchId?: string) => [
      ...new Set((await sheetOf(await exported(mine, who, activeBranchId))).map((r) => r.Branch)),
    ];
    // The key needs no other, and reaches what its own grant does, whatever `.view` beside it does.
    const near = await signIn('export-b', [EXPORT], 'branch', atB);
    expect(await branches(near)).toEqual(['Branch B']);
    refused(await as(near.token).get('/purchase-orders'), 403, 'FORBIDDEN');
    await holdsEverywhere(near, VIEW);
    const now = { token: await world.login(near.email) };
    expect((await listed({ ...near, ...now })).map(({ id }) => id)).toContain(sent.id);
    expect(await branches(now)).toEqual(['Branch B']);
    // The top bar narrows an organization's, and an `own` grant reaches no order (design §7.2).
    expect(await branches(auditor, world.branchAId)).toEqual(['Branch A']);
    const own = await signIn('export-own', [EXPORT], 'own', atA);
    expect(await branches(own)).toEqual([]);
  });

  it('HEAD answers the headers and reads no less strictly, and a read that fails is an error: neither is in the trail', async () => {
    const mine = `purchaseRequestId=${from.pr.id}`;
    const head = (who: { token: string }) =>
      request(world.app)
        .head(`/api/v1/administration/purchase-orders/export?${mine}`)
        .set('Authorization', `Bearer ${who.token}`);
    const res = await head(auditor);
    expect(res.status).toBe(200);
    expect(res.headers).toMatchObject({
      'content-type': 'text/csv; charset=utf-8',
      'cache-control': 'private, no-store',
    });
    expect(res.text ?? '').toBe('');
    expect((await head(officer)).status).toBe(403);
    vi.spyOn(directoryProfileService, 'resolve').mockRejectedValueOnce(new Error('gone'));
    const failed = await exported(mine);
    expect(failed.status).toBe(500);
    expect(failed.headers['content-type']).toContain('application/json');
    expect(failed.headers['content-disposition']).toBeUndefined();
    // The one row is of the file that was then taken.
    expect((await exported(mine)).status).toBe(200);
    await exportsOf({ purchaseRequestId: from.pr.id }, 1);
  });
  it('is in the reader’s language', async () => {
    const speak = async (locale: 'ar' | 'en'): Promise<void> => {
      const res = await request(world.app)
        .patch('/api/v1/auth/me/preferences')
        .set('Authorization', `Bearer ${auditor.token}`)
        .send({ locale });
      expect(res.status, JSON.stringify(res.body)).toBe(200);
    };
    await speak('ar');
    try {
      const token = await world.login(auditor.email);
      const rows = await sheetOf(await exported(`rfqId=${from.rfq.id}&status=issued`, { token }));
      expect(rows[0]).toMatchObject({
        'رقم أمر الشراء': sent.number,
        الحالة: 'صادر',
        الفرع: 'فرع أ',
        المورد: palm.name.ar,
        الوحدة: 'رزمة',
      });
    } finally {
      await speak('en');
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
    const keys = [VIEW, EDIT, PRINT, CLOSE];
    const clerk = await signIn('department', keys, 'department', elsewhereInA);
    expect(actsOf(await read(inA, clerk))).toEqual([
      'edit:outOfReach',
      'print:outOfReach',
      'cancel:outOfReach',
    ]);
    refused(await print(clerk, inA), 403, 'FORBIDDEN');
    refused(await print(clerk, inB), 404, 'NOT_FOUND');
    refused(await as(clerk.token).get(`/purchase-orders/${inB.id}`), 404, 'NOT_FOUND');
    refused(await edit(clerk, inA, { notes: 'x' }), 403, 'FORBIDDEN');
    refused(await cancel(clerk, inA), 403, 'FORBIDDEN');
  });

  it('an act reaches what its own key does, however far `.view` beside it reads', async () => {
    const near = await signIn('acts-in-a', [EDIT, PRINT, ISSUE, CLOSE], 'branch', atA);
    await holdsEverywhere(near, VIEW);
    expect(actsOf(await read(inA, near))).toEqual(['edit:on', 'print:on', 'cancel:on']);
    const [ours, theirs] = [
      await submitted(await drafted(from, [lineOf(from, from.palms, 2)]), 'approved'),
      await submitted(
        await drafted(from, [lineOf(from, from.palms, 2)], {}, buyerB),
        'approved',
        buyerB,
      ),
    ];
    expect(actsOf(await read(theirs, near))).toEqual([
      'print:outOfReach',
      'issue:outOfReach',
      'cancel:outOfReach',
      'cancelRemainder:outOfReach',
    ]);
    for (const refusal of [
      edit(near, inB, { notes: 'x' }),
      print(near, theirs),
      issue(near, theirs),
      cancel(near, theirs, { reason: 'x' }),
      cancelRemainder(near, theirs, [[0, 1]]),
    ]) {
      refused(await refusal, 404, 'NOT_FOUND');
    }
    expect((await printed(ours, near)).printNumber).toBe(1);
    const sent = answered<AdministrationPurchaseOrderDetailDto>(await issue(near, ours));
    expect(sent.status).toBe('issued');
    answered(await cancelRemainder(near, sent, [[0, 1]]));
    expect(await stored(theirs.id)).toMatchObject({ status: 'approved', printCount: 0 });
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
    const both = await signIn('view-and-approve', [VIEW], 'branch', atA);
    await holdsEverywhere(both, APPROVE);
    expect((await read(inB, both)).id).toBe(inB.id);
    expect((await listed(both)).map(({ id }) => id)).not.toContain(inB.id);
  });

  it('each route asks for its own key, and each bundle holds what its work needs', async () => {
    const writes = (who: { token: string }) => [
      as(who.token).post('/purchase-orders', bodyOf(from, [])),
      as(who.token).patch(`/purchase-orders/${inA.id}`, { version: inA.version }),
      as(who.token).post(`/purchase-orders/${inA.id}/submit`, { version: inA.version }),
      as(who.token).post(`/purchase-orders/${inA.id}/cancel`, { version: inA.version }),
      cancelRemainder(who, inA, [[0, 1]]),
      as(who.token).get(`/purchase-orders/award?rfqId=${from.rfq.id}`),
      print(who, inA),
      issue(who, inA),
      fileCopy(who, inA),
      withdrawCopy(who, inA),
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
      readCopy(outsider, inA),
    ]) {
      refused(await answer, 403, 'FORBIDDEN');
    }
    expect((await request(world.app).get('/api/v1/administration/purchase-orders')).status).toBe(
      401,
    );
  });

  it('a writer who may not open the order is answered 204 to every act, and each write stands', async () => {
    const keys = [CREATE, EDIT, PRINT, ISSUE, CLOSE, RFQ_VIEW];
    const blind = await signIn('blind', keys, 'organization', atA);
    const done = (res: Answer): void => {
      expect(res.status, JSON.stringify(res.body)).toBe(204);
      expect(res.body).toEqual({});
    };
    done(await post(blind, bodyOf(from, [])));
    const order = await AdministrationPurchaseOrderModel.findOne({ createdBy: blind.id })
      .lean()
      .exec();
    const id = String(order?._id);
    const lines = [lineOf(from, from.palms, 2)];
    done(await edit(blind, { id, version: 0 }, { notes: 'دون عرض', lines }));
    done(await submit(blind, { id, version: 1 }));
    answered(await decide(affairs, { id, version: 2 }, 'approved'));
    // The paper is what the act answers, and not the record: its key alone opens it.
    expect(await printed({ id }, blind)).toMatchObject({ printNumber: 1, notes: 'دون عرض' });
    done(await issue(blind, { id, version: 3 }));
    done(await fileCopy(blind, { id, version: 4 }));
    refused(await readCopy(blind, { id }), 403, 'FORBIDDEN');
    done(await withdrawCopy(blind, { id, version: 5 }));
    const lineId = String((await stored(id))?.lines[0]?._id);
    done(
      await as(blind.token).post(`/purchase-orders/${id}/cancel-remainder`, {
        version: 6,
        reason: 'x',
        lines: [{ lineId, qty: 1 }],
      }),
    );
    done(await as(blind.token).post(`/purchase-orders/${id}/cancel`, { version: 7, reason: 'x' }));
    expect(await stored(id)).toMatchObject({ status: 'cancelled', notes: 'دون عرض', __v: 8 });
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
    refused(await close(), 422, DEACTIVATION_BLOCKED, ['isActive:openDocument']);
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
    // The request's say what has arrived of each too, which asks how far the request itself has come.
    expect((await requestFor(officer)).orders).toEqual(
      refs.map((order) => ({ ...order, receiptStatus: 'notReceived' })),
    );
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
    refused(await edit(officer, order, { notes: 'متأخر' }), 422, NOT_IN_STATUS, [
      'status:cancelled',
    ]);
    expect(await stored(order.id)).toMatchObject({ status: 'cancelled', __v: order.version + 1 });

    const other = await drafted(from);
    setAdministrationHookForTests('purchaseOrder.cancel.beforeWrite', async () => {
      await edited(other, { notes: 'أسبق' });
    });
    refused(await cancel(manager, other), 409, 'STALE_DOCUMENT');
    expect(await stored(other.id)).toMatchObject({ status: 'draft', notes: 'أسبق' });
    expect((await trail(other)).map(({ action }) => action)).toEqual(['create', 'update']);
  });

  it('a rejection against a cancel: one ends the order, and what it held comes back once', async () => {
    const from = await award();
    const [first, second] = [
      await submitted(await drafted(from, [lineOf(from, from.palms, 6)])),
      await submitted(await drafted(from, [lineOf(from, from.palms, 4)])),
    ];
    const reason = { reason: 'اعتذر المورد' };
    setAdministrationHookForTests('purchaseOrder.decide.beforeWrite', async () => {
      answered(await cancel(manager, first, reason));
    });
    refused(await decide(affairs, first, 'rejected', 'لا'), 422, NOT_PENDING, ['status:cancelled']);
    expect(await orderedOf(from.pr)).toEqual(['partiallyOrdered', 4, 0]);
    setAdministrationHookForTests('purchaseOrder.cancel.beforeWrite', async () => {
      answered(await decide(affairs, second, 'rejected', 'لا'));
    });
    refused(await cancel(manager, second, reason), 422, NOT_IN_STATUS, ['status:rejected']);
    expect(await orderedOf(from.pr)).toEqual(['notOrdered', 0, 0]);
    expect([eventsOf(first), eventsOf(second)].map((events) => events.length)).toEqual([1, 1]);
    // An approval that landed first leaves an order that may still be cancelled, once read again.
    const third = await submitted(await drafted(from, [lineOf(from, from.palms, 1)]));
    setAdministrationHookForTests('purchaseOrder.cancel.beforeWrite', async () => {
      answered(await decide(affairs, third, 'approved'));
    });
    refused(await cancel(manager, third, reason), 409, 'STALE_DOCUMENT');
    expect(await orderedOf(from.pr)).toEqual(['partiallyOrdered', 1, 0]);
  });

  it('a decision against a return: whichever lands first, the other is told, and nothing is given back twice', async () => {
    const from = await award();
    const [first, second] = [
      await submitted(await drafted(from, [lineOf(from, from.palms, 6)])),
      await submitted(await drafted(from, [lineOf(from, from.palms, 4)])),
    ];
    setAdministrationHookForTests('purchaseOrder.decide.beforeWrite', async () => {
      answered(await returned(affairs, first));
    });
    refused(await decide(firstApprover, first, 'approved'), 422, NOT_PENDING, ['status:draft']);
    setAdministrationHookForTests('purchaseOrder.return.beforeWrite', async () => {
      answered(await decide(firstApprover, second, 'approved'));
    });
    refused(await returned(affairs, second), 409, 'STALE_DOCUMENT');
    expect(await stored(second.id)).toMatchObject({
      status: 'pendingApproval',
      approvalRounds: [],
    });
    expect(await orderedOf(from.pr)).toEqual(['partiallyOrdered', 4, 0]);
  });

  it('two orders give back the last claims of one request at once: both land, and nothing is ordered of it', async () => {
    const from = await award();
    const [one, two] = [
      await submitted(await drafted(from, [lineOf(from, from.palms, 6)])),
      await submitted(await drafted(from, [lineOf(from, from.palms, 4)]), 'issued'),
    ];
    const both = await Promise.all([
      decide(affairs, one, 'rejected', 'لا'),
      cancel(manager, two, { reason: 'اعتذر المورد' }),
    ]);
    expect(both.map(({ status }) => status)).toEqual([200, 200]);
    expect(await orderedOf(from.pr)).toEqual(['notOrdered', 0, 0]);
  });

  it('an order whose quantities cannot be given back does not end', async () => {
    const from = await award();
    const order = await submitted(await drafted(from));
    const lost = () =>
      vi
        .spyOn(administrationPurchaseRequestRepository, 'storeOrderStatus')
        .mockRejectedValueOnce(new Error('the request could not be written'));
    for (const act of [
      () => decide(affairs, order, 'rejected', 'لا'),
      () => returned(affairs, order),
      () => cancel(manager, order, { reason: 'اعتذر المورد' }),
    ]) {
      lost();
      expect((await act()).status).toBe(500);
    }
    expect(await stored(order.id)).toMatchObject({ status: 'pendingApproval', __v: order.version });
    expect(await orderedOf(from.pr)).toEqual(['fullyOrdered', 10, 4]);
    expect((await trail(order)).map(({ action }) => action)).toEqual(['create', 'statusChange']);
  });

  it('nor is a part of one cancelled that cannot be given back', async () => {
    const from = await award();
    const order = await submitted(await drafted(from), 'approved');
    const told = await trail(order);
    vi.spyOn(administrationPurchaseRequestRepository, 'storeOrderStatus').mockRejectedValueOnce(
      new Error('the request could not be written'),
    );
    expect((await cancelRemainder(manager, order, [[0, 5]])).status).toBe(500);
    const kept = await stored(order.id);
    expect(kept).toMatchObject({ __v: order.version, remainderCancelledAt: null });
    expect(kept?.lines[0]).toMatchObject({ cancelledQty: 0 });
    expect(await orderedOf(from.pr)).toEqual(['fullyOrdered', 10, 4]);
    expect(await trail(order)).toEqual(told);
  });

  it('an act holds the order to its status as well as its version, for a write that counted none', async () => {
    const from = await award();
    const [edits, cancels] = [await drafted(from), await drafted(from)];
    landFirst(() => plant(edits, { status: 'rejected' }));
    refused(await edit(officer, edits, { notes: 'x' }), 422, NOT_IN_STATUS, ['status:rejected']);
    setAdministrationHookForTests('purchaseOrder.cancel.beforeWrite', () =>
      plant(cancels, { status: 'rejected' }),
    );
    refused(await cancel(manager, cancels), 422, NOT_IN_STATUS, ['status:rejected']);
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

describe('whom it tells (P4 plan §11.1, §11.2; P4.8)', () => {
  const DAY = 24 * 60 * 60 * 1000;
  const unit = { permissionKey: APPROVE, level: 'unit', label: null };
  /** Each notice of one template about one record: who, and under which key. */
  const notices = async (template: string, id: string) =>
    (
      await NotificationModel.find({ templateKey: template, 'entityRef.entityId': id })
        .lean()
        .exec()
    ).map(({ recipientUserId, idempotencyKey }) => ({
      to: String(recipientUserId),
      key: idempotencyKey,
    }));
  const told = async (template: string, id: string): Promise<string[]> =>
    (await notices(template, id)).map(({ to }) => to);
  const sweep = async (): Promise<void> => {
    const res = await request(world.app)
      .post('/api/v1/platform/scheduled-tasks/administration.purchaseOrderApprovals/run')
      .set('Authorization', `Bearer ${world.adminToken}`);
    expect(res.status, JSON.stringify(res.body)).toBe(204);
  };
  const orderLine = (from: Award) => [lineOf(from, from.palms, 1)];

  it('the award, whoever may write its order; the order, whom it waits on rung by rung, then its buyer and whoever may issue it', async () => {
    const from = await award();
    const writers = await told(AdministrationTemplates.RfqAwaitingOrder, from.rfq.id);
    // Whoever writes orders for the whole company, the one who awarded it among them.
    expect(writers).toEqual(expect.arrayContaining([officer.id, manager.id]));
    expect(writers).not.toContain(buyerB.id);

    const order = await submitted(await drafted(from, orderLine(from)));
    const waits = () => told(AdministrationTemplates.PurchaseOrderAwaitingDecision, order.id);
    expect(await waits()).toContain(firstApprover.id);
    expect(await waits()).not.toContain(affairs.id);
    const passed = answered<AdministrationPurchaseOrderDetailDto>(
      await decide(affairs, order, 'approved'),
    );
    expect(passed.status).toBe('approved');
    const approvedTold = await told(AdministrationTemplates.PurchaseOrderApproved, order.id);
    expect(approvedTold).toEqual(expect.arrayContaining([officer.id, manager.id]));
    // The buyer issues orders too, and hears once.
    expect(approvedTold.filter((id) => id === officer.id)).toHaveLength(1);

    const [notice] = await NotificationModel.find({
      templateKey: AdministrationTemplates.PurchaseOrderApproved,
      'entityRef.entityId': order.id,
    })
      .lean()
      .exec();
    expect(notice).toMatchObject({
      entityRef: { moduleId: 'administration', entityType: 'purchaseOrder', entityId: order.id },
      data: { number: order.number },
      title: { ar: 'تم اعتماد أمر شراء', en: 'Purchase order approved' },
      body: { ar: `تم اعتماد أمر الشراء ${order.number}، ويمكن الآن إصداره للمورد.` },
    });
  });

  it('its next rung once the first approves; its buyer when it is returned, and when it is rejected', async () => {
    const from = await award();
    const order = await submitted(await drafted(from, orderLine(from)));
    const passed = answered<AdministrationPurchaseOrderDetailDto>(
      await decide(overrider, order, 'approved'),
    );
    expect(passed.status).toBe('pendingApproval');
    expect(await told(AdministrationTemplates.PurchaseOrderAwaitingDecision, order.id)).toContain(
      affairs.id,
    );
    answered(await returned(affairs, passed));
    expect(await told(AdministrationTemplates.PurchaseOrderReturned, order.id)).toEqual([
      officer.id,
    ]);
    const again = await submitted(await read(order));
    answered(await decide(affairs, again, 'rejected', 'السعر مرتفع'));
    expect(await told(AdministrationTemplates.PurchaseOrderRejected, order.id)).toEqual([
      officer.id,
    ]);
    expect(await told(AdministrationTemplates.PurchaseOrderApproved, order.id)).toEqual([]);
  });

  it('those it waited on, when it is cancelled while it waits; nobody for a draft, nor for one approved and never sent', async () => {
    const from = await award();
    const cancelled = (id: string) => told(AdministrationTemplates.PurchaseOrderCancelled, id);
    const waiting = await submitted(await drafted(from, orderLine(from)));
    answered(await cancel(manager, waiting, { reason: 'اعتذر المورد' }));
    expect(await cancelled(waiting.id)).toContain(firstApprover.id);
    expect(await cancelled(waiting.id)).not.toContain(affairs.id);
    const draft = await drafted(from, orderLine(from));
    answered(await cancel(manager, draft));
    const ready = await submitted(await drafted(from, orderLine(from)), 'approved');
    answered(await cancel(manager, ready, { reason: 'اعتذر المورد' }));
    for (const { id } of [draft, ready]) expect(await cancelled(id)).toEqual([]);
    expect(
      await told(AdministrationTemplates.PurchaseRequestOrderCancelled, from.pr.id),
      'their requester was told of none of them',
    ).toEqual([]);
  });

  it('the requester of what it buys, once each: when it is sent, and when it is cancelled after that', async () => {
    const [mine, theirs] = [await approved(), await approved(undefined, focalB)];
    const from = await award({
      pr: mine,
      lines: [{ sources: [source(mine, 5), source(theirs, 5)] }, { sources: [source(mine, 4, 1)] }],
    });
    const sentTo = async () => [
      await told(AdministrationTemplates.PurchaseRequestOrdered, mine.id),
      await told(AdministrationTemplates.PurchaseRequestOrdered, theirs.id),
    ];
    const order = await submitted(
      await drafted(from, [
        lineOf(from, from.palms, 10, 0, { sources: [source(mine, 5), source(theirs, 5)] }),
        lineOf(from, from.palms, 4, 1),
      ]),
      'approved',
    );
    expect(await sentTo()).toEqual([[], []]);
    const sent = answered<AdministrationPurchaseOrderDetailDto>(await issue(officer, order));
    expect(await sentTo()).toEqual([[focalA.id], [focalB.id]]);
    // All of B's part is cut before the cancel, the newest need giving back first: it is no part of it.
    const left = answered<AdministrationPurchaseOrderDetailDto>(
      await cancelRemainder(manager, sent, [[0, 5]]),
    );
    expect(await orderedOf(theirs)).toEqual(['notOrdered', 0, 0]);
    answered(await cancel(manager, left, { reason: 'اعتذر المورد' }));
    expect(await told(AdministrationTemplates.PurchaseRequestOrderCancelled, mine.id)).toEqual([
      focalA.id,
    ]);
    expect(await told(AdministrationTemplates.PurchaseRequestOrderCancelled, theirs.id)).toEqual(
      [],
    );
    // The notice names their request, and opens it: never the order.
    const about = await NotificationModel.find({
      templateKey: AdministrationTemplates.PurchaseRequestOrdered,
      'entityRef.entityId': mine.id,
    })
      .lean()
      .exec();
    expect(JSON.stringify(about)).not.toContain(order.number);
  });

  it('the requester, of what was left of their request and is cancelled', async () => {
    const from = await award();
    const { pr } = from;
    await submitted(await drafted(from, orderLine(from)));
    const doc = await AdministrationPurchaseRequestModel.findById(pr.id).lean().exec();
    answered(
      await as(manager.token).post(`/purchase-requests/${pr.id}/cancel-remainder`, {
        version: doc?.__v,
        reason: 'قلّ الاحتياج',
        lines: [{ lineId: pr.lines[0]?.lineId, qty: 3 }],
      }),
    );
    expect(await told(AdministrationTemplates.PurchaseRequestRemainderCancelled, pr.id)).toEqual([
      focalA.id,
    ]);
  });

  it('whoever may step in, once nobody on its chain can decide it: after the decision that left it there, and once that day', async () => {
    const from = await award();
    const order = await submitted(await drafted(from, orderLine(from)));
    // The second rung asks a key that nobody holds.
    const unheld = { ...unit, permissionKey: 'administrationPurchaseOrder.nobody' };
    await plant(order, { approvalChainShape: [unit, unheld] });
    const stuck = () => told(AdministrationTemplates.PurchaseOrderStuck, order.id);
    const passed = answered<AdministrationPurchaseOrderDetailDto>(
      await decide(firstApprover, order, 'approved'),
    );
    expect(passed.status).toBe('pendingApproval');
    expect((await stuck()).filter((id) => id === overrider.id)).toHaveLength(1);
    expect(await stuck()).not.toContain(officer.id);
    await sweep();
    expect((await stuck()).filter((id) => id === overrider.id)).toHaveLength(1);
  });

  it('its approvers again each morning of a wait that began on an earlier day, and once a day', async () => {
    const from = await award();
    const [waiting, today, theirs] = [
      await submitted(await drafted(from, orderLine(from))),
      await submitted(await drafted(from, orderLine(from))),
      await submitted(await drafted(from, orderLine(from))),
    ];
    const submittedAt = new Date(Date.now() - 2 * DAY);
    await plant(waiting, { submittedAt });
    // The desk's holder chose this one's offer, so it does not wait on them (OD-21 B).
    await plant(theirs, { submittedAt, awardedByUserId: new Types.ObjectId(firstApprover.id) });
    await sweep();
    await sweep();
    const reminded = await notices(AdministrationTemplates.PurchaseOrderReminder, waiting.id);
    const day = cairoYmd(new Date());
    expect(reminded.filter(({ to }) => to === firstApprover.id)).toEqual([
      {
        to: firstApprover.id,
        key: `${AdministrationTemplates.PurchaseOrderReminder}:${waiting.id}:0:${day}`,
      },
    ]);
    expect(reminded.map(({ to }) => to)).not.toContain(officer.id);
    expect(await told(AdministrationTemplates.PurchaseOrderReminder, theirs.id)).not.toContain(
      firstApprover.id,
    );
    expect(await notices(AdministrationTemplates.PurchaseOrderReminder, today.id)).toEqual([]);
    // It only notifies.
    expect((await stored(waiting.id))?.__v).toBe(waiting.version);
  });
});

describe('on management’s own page (P4 plan §11.4; OD-73 A)', () => {
  const PAGE = 'executiveDecision.view';
  const executive = (who: Person) => ({
    get: (path: string) =>
      request(world.app)
        .get(`/api/v1/executive${path}`)
        .set('Authorization', `Bearer ${who.token}`),
    post: (path: string, body: object) =>
      request(world.app)
        .post(`/api/v1/executive${path}`)
        .set('Authorization', `Bearer ${who.token}`)
        .send(body),
  });
  const rowOf = async (who: Person, id: string): Promise<ExecutiveDecisionDto | undefined> => {
    const res = await executive(who).get('/decisions?pageSize=100');
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    return data<ExecutiveDecisionDto[]>(res).find((row) => row.id === id);
  };

  it('an order at the company’s rung is a row for whoever opens the page, its supplier and total for whoever may open it, and its decision for whoever holds the rung', async () => {
    const director = await signIn('director', [PAGE, APPROVE], 'organization', atA);
    const secretary = await signIn('secretary', [PAGE], 'organization', atA);
    const from = await award();
    const order = await submitted(await drafted(from));
    // The oldest wait there is, so that the page's hundred hold it whatever else waits.
    await plant(order, { submittedAt: new Date('2025-01-01T08:00:00.000Z') });
    expect(await rowOf(secretary, order.id), 'still with its own department').toBeUndefined();
    answered(await decide(overrider, order, 'approved'));

    const { version } = await read(order);
    const buyer = (await directoryProfileService.resolve([officer.id])).get(officer.id);
    const seen = {
      requestType: 'administration.purchaseOrder',
      number: order.number,
      requesterName: buyer?.displayName.ar || buyer?.displayName.en,
      departmentName: null,
      branchId: world.branchAId,
      waitingSince: '2025-01-01T08:00:00.000Z',
      path: `/administration/purchase-orders/${order.id}`,
      version,
    };
    expect(await rowOf(secretary, order.id)).toMatchObject({
      ...seen,
      mayDecide: false,
      detail: { kind: 'purchaseOrder', lineCount: 2, supplierName: null, finalTotal: null },
    });
    expect(await rowOf(director, order.id)).toMatchObject({
      ...seen,
      mayDecide: true,
      detail: {
        kind: 'purchaseOrder',
        lineCount: 2,
        supplierName: palm.name,
        finalTotal: order.finalTotal,
        currency: 'EGP',
      },
    });

    const act = `/decisions/administration.purchaseOrder/${order.id}/decide`;
    const refusedBy = await executive(secretary).post(act, { decision: 'approved', version });
    expect(refusedBy.status, 'as the order’s own route answers whoever does not hold its key').toBe(
      404,
    );
    const done = await executive(director).post(act, { decision: 'approved', version });
    expect(done.status, JSON.stringify(done.body)).toBe(204);
    expect(await read(order)).toMatchObject({ status: 'approved', approvedByUserId: director.id });
    expect(await rowOf(director, order.id)).toBeUndefined();
  });

  it('a note beside an order reaches whoever it waits on, and one no longer waiting takes none', async () => {
    const secretary = await signIn('noting', [PAGE, 'executiveDecision.note'], 'organization', atA);
    const order = await submitted(await drafted(await award()));
    const write = (note: string) =>
      executive(secretary).post(`/decisions/administration.purchaseOrder/${order.id}/notes`, {
        note,
      });
    const kept = async () =>
      (await ExecutiveDecisionNoteModel.find({ subjectId: order.id }).lean().exec()).map(
        ({ note }) => note,
      );
    const written = await write('المورد ينتظر الرد اليوم');
    expect(written.status, JSON.stringify(written.body)).toBe(201);
    const sent = await NotificationModel.find({
      templateKey: ExecutiveTemplates.DecisionNote,
      'entityRef.entityType': 'purchaseOrder',
      'entityRef.entityId': order.id,
    })
      .lean()
      .exec();
    const to = sent.map(({ recipientUserId }) => String(recipientUserId));
    expect(to).toContain(firstApprover.id);
    expect(to).not.toContain(officer.id);

    answered(await decide(affairs, order, 'approved'));
    refused(await write('وصلت متأخرة'), 422, 'BUSINESS_RULE_VIOLATION');
    expect(await kept()).toEqual(['المورد ينتظر الرد اليوم']);
  });

  it('the orders awaiting a decision are counted for the whole company and by branch, and never summed', async () => {
    await submitted(await drafted(await award()));
    const reads = await signIn('figures', ['executiveOverview.view'], 'organization', atA);
    const res = await executive(reads).get('/figures?department=administration');
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const figure = data<ExecutiveFiguresDto>(res).figures.find(
      ({ key }) => key === 'purchaseOrdersAwaiting',
    );
    const waiting = (branchId?: string) =>
      AdministrationPurchaseOrderModel.countDocuments({
        status: 'pendingApproval',
        isDeleted: false,
        ...(branchId === undefined ? {} : { branchId: new Types.ObjectId(branchId) }),
      });
    expect(figure).toMatchObject({ state: 'ready', total: { value: await waiting() }, money: [] });
    expect(await waiting(world.branchAId)).toBeGreaterThan(0);
    expect(figure?.byBranch?.find(({ branchId }) => branchId === world.branchAId)?.value).toBe(
      await waiting(world.branchAId),
    );
  });
});

describe('what the boot leaves (P4 plan §6.5, §6.6)', () => {
  it('raises this year’s counter, and the indexes the reads of an award and of a request need', async () => {
    expect(counterAtBoot).toMatchObject({ seq: 0 });
    const indexes = await AdministrationPurchaseOrderModel.collection.indexes();
    expect(indexes.map(({ name }) => name).sort()).toEqual([
      '_id_',
      'ix_branch_status_created',
      // What is still to come to a store (P5.2).
      'ix_delivery_receipt',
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
