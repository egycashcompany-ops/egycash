// What the Administrative Affairs suites share (design §19.8): a real mongo booted with every
// module, as production boots; two branches; and signed-in people with exactly the grants a case
// needs — the master-data desk at organization scope, the same keys held only in branch A (which
// OD-04 A turns away from every master-data write), a catalog manager and an item reader each with
// nothing else, the supplier desk and its branch twin, a supplier reader, and someone holding no
// key of this module — and, for the one case that needs a grant no one above holds, a person made
// on the spot. Written once, so each suite states its cases and not its plumbing; the warehouse
// suite's people (P1a.3) are in `bootWarehouseWorld`: one person per row of §7.2's table, a
// department and its copies, and employees planted as HR stores them, one at work and one who left.
// `approvedRequest` (P3.2) is a purchase request past its chain, for whoever cites one; `awardedRfq`
// (P4.4) an RFQ with its award made, for whoever orders from it; and `orderedClaims` what the orders
// and the purchase requests each say was ordered, which a suite that moves either holds equal; so
// does `stockBooks` (P5.1) for what the ledger and the balances each say a store holds. And
// `stockIntegrityHeld` (P5.10) asks the shipped integrity report the same, and more, of whatever a case left.
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { type Express } from 'express';
import { Types } from 'mongoose';
import { expect } from 'vitest';
import {
  PO_COUNTS_AS_ORDERED,
  SettingKeys,
  platformPermissions,
  type AdministrationPurchaseRequestDetailDto,
  type AdministrationQuotationDto,
  type AdministrationQuotationUploadDto,
  type AdministrationRfqDetailDto,
  type AdministrationStockDifferenceDto,
  type AdministrationStockIntegrityCheck,
  type DataScope,
} from '@ecms/contracts';
import { bootPlatform } from '../../../src/platform/kernel/bootstrap';
import { buildApp } from '../../../src/app';
import { moduleManifests } from '../../../src/modules';
import { administrationPermissions } from '../../../src/modules/administration/administration.module';
import { heldBySource } from '../../../src/modules/administration/procurement/purchase-orders/purchase-order-progress';
import { AdministrationPurchaseOrderModel } from '../../../src/modules/administration/procurement/purchase-orders/purchase-order.model';
import { orderStatusOf } from '../../../src/modules/administration/procurement/purchase-requests/purchase-request-lifecycle';
import { AdministrationPurchaseRequestModel } from '../../../src/modules/administration/procurement/purchase-requests/purchase-request.model';
import { AdministrationRfqModel } from '../../../src/modules/administration/procurement/rfqs/rfq.model';
import { administrationStockIntegrity } from '../../../src/modules/administration/reports';
import { AdministrationOpeningBalanceModel } from '../../../src/modules/administration/warehouses/opening-balances/opening-balance.model';
import { AdministrationStockBalanceModel } from '../../../src/modules/administration/warehouses/stock/stock-balance.model';
import { AdministrationStockMovementModel } from '../../../src/modules/administration/warehouses/stock/stock-movement.model';
import { AdministrationStockAdjustmentModel } from '../../../src/modules/administration/warehouses/stock-adjustments/stock-adjustment.model';
import { rbacService } from '../../../src/platform/rbac';
import { userService } from '../../../src/platform/users';
import { settingsService } from '../../../src/platform/settings';
import { disconnectMongo } from '../../../src/infrastructure/database/mongo';
import { EmployeeModel } from '../../../src/modules/hr/employee-management/employees/employee.model';
import { BranchModel } from '../../../src/platform/organization/branches/branch.model';
import { type AuthContext } from '../../../src/shared/types';

const PASSWORD = 'Str0ng#Pass!';

/** Where a person sits, as their account says. */
export interface Placement {
  branchId?: string | null;
  departmentId?: string | null;
}

/**
 * A role assignment's reach beyond its holder's home (ADR-032 copies, by role). One that adds nothing
 * still has the assignment name that home, as an administrator's does, and an approval chain's branch
 * rung stands on it.
 */
export interface Reach {
  departmentCatalogId?: string;
  branchIds: string[];
}

export interface AdministrationWorld {
  app: Express;
  adminId: string;
  branchAId: string;
  branchBId: string;
  /** Super-admin: every key, organization-wide. */
  adminToken: string;
  /** The catalog key and the item keys at organization scope — the master-data desk. */
  managerToken: string;
  /** The same keys at BRANCH scope, placed in branch A. */
  branchManagerToken: string;
  /** `administrationCatalog.manage` alone, at organization scope: the catalogs screen's own key. */
  catalogManagerToken: string;
  /** `administrationItem.view` alone, at organization scope. */
  itemViewerToken: string;
  /** The supplier keys alone — view, create, edit — at organization scope: no item or catalog key. */
  supplierManagerToken: string;
  /** The same supplier keys at BRANCH scope, placed in branch A. */
  branchSupplierManagerToken: string;
  /** `administrationSupplier.view` alone, at organization scope. */
  supplierViewerToken: string;
  /** Signed in, with a key of another module only. */
  outsiderToken: string;
  /** One more signed-in person, holding exactly `keys` at `scope` — for a suite's own people. */
  person: (
    who: string,
    keys: string[],
    scope: DataScope,
    placement?: Placement,
    reach?: Reach,
  ) => Promise<{ id: string; email: string; token: string }>;
  /** A fresh session — after a grant changed under the last one. */
  login: (email: string) => Promise<string>;
  /**
   * Someone signed in now with exactly `permissionKeys` at `scope`, placed in `branchId`, for the
   * one case that needs that grant. `who` names the role, so each is used once per suite.
   */
  personWith: (
    who: string,
    permissionKeys: string[],
    scope: 'organization' | 'branch',
    branchId: string | null,
  ) => Promise<SignedInPerson>;
}

/** A person made for one case: their token, and their id to read the trail by. */
export interface SignedInPerson {
  token: string;
  userId: string;
}

let replSet: MongoMemoryReplSet | null = null;

const resolveMongoUri = async (label: string): Promise<string> => {
  const external = process.env.MONGO_TEST_URI;
  const dbName = `ecms-administration-${label}-test-${Date.now()}`;
  if (external !== undefined && external !== '') {
    const url = new URL(external);
    url.pathname = `/${dbName}`;
    return url.toString();
  }
  replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  return replSet.getUri(dbName);
};

/** One response's `data`. */
export const data = <T>(res: request.Response): T => (res.body as { data: T }).data;

/** One refusal's code and details, as the error handler sends them. */
export const refusal = (
  res: request.Response,
): { code: string; details?: { field?: string; code: string }[] } =>
  (res.body as { error: { code: string; details?: { field?: string; code: string }[] } }).error;

/**
 * The module's routes, as one person calls them — with the top bar's branch when `activeBranchId`
 * is given (the `X-Active-Branch` header, ADR-028).
 */
export const administrationApi = (app: Express, token: string, activeBranchId?: string) => {
  const as = (req: request.Test): request.Test => {
    const signed = req.set('Authorization', `Bearer ${token}`);
    return activeBranchId === undefined ? signed : signed.set('X-Active-Branch', activeBranchId);
  };
  return {
    get: (path: string) => as(request(app).get(`/api/v1/administration${path}`)),
    post: (path: string, body: Record<string, unknown>) =>
      as(request(app).post(`/api/v1/administration${path}`)).send(body),
    patch: (path: string, body: Record<string, unknown>) =>
      as(request(app).patch(`/api/v1/administration${path}`)).send(body),
    delete: (path: string) => as(request(app).delete(`/api/v1/administration${path}`)),
    /** One file under `file`, with the multipart text fields beside it. */
    upload: (
      path: string,
      fields: Record<string, string>,
      file: { buffer: Buffer; filename: string; contentType: string },
    ) => {
      let req = as(request(app).post(`/api/v1/administration${path}`));
      for (const [name, value] of Object.entries(fields)) req = req.field(name, value);
      return req.attach('file', file.buffer, {
        filename: file.filename,
        contentType: file.contentType,
      });
    },
  };
};

export const bootAdministration = async (label: string): Promise<AdministrationWorld> => {
  await bootPlatform({ mongoUri: await resolveMongoUri(label), modules: moduleManifests });
  const app = buildApp();

  const mkUser = async (email: string, placement: Placement = {}): Promise<string> => {
    const { user } = await userService.create(
      {
        email,
        firstName: { ar: 'م', en: 'T' },
        lastName: { ar: 'م', en: 'T' },
        locale: 'en',
        organization: {
          branchId: placement.branchId ?? null,
          departmentId: placement.departmentId ?? null,
          sectionId: null,
          jobTitleId: null,
        },
      },
      null,
    );
    await userService.setPassword(String(user._id), PASSWORD, 'passwordReset');
    await userService.forceActivate(String(user._id));
    return String(user._id);
  };
  const login = async (email: string): Promise<string> => {
    const res = await request(app).post('/api/v1/auth/login').send({ email, password: PASSWORD });
    expect(res.status).toBe(200);
    return (res.body as { data: { accessToken: string } }).data.accessToken;
  };

  const superAdmin = await rbacService.ensureSystemRole(
    'super-admin',
    { en: 'Super Admin', ar: 'مدير النظام الأعلى' },
    [...platformPermissions, ...administrationPermissions].map((p) => p.key),
  );
  const adminId = await mkUser(`administration-${label}-admin@ecms.local`);
  await rbacService.ensureAssignment(adminId, String(superAdmin._id), 'organization');

  // The seeded admin is privileged; a second factor is not what these suites test.
  const ctx: AuthContext = {
    userId: adminId,
    sessionId: 'seed',
    branchId: null,
    departmentId: null,
    sectionId: null,
    locale: 'en',
    permissions: { 'setting.edit': 'organization' },
    permissionVersion: 1,
    isPrivileged: true,
  };
  await settingsService.set(ctx, {
    key: SettingKeys.TotpEnforcedForPrivileged,
    scope: 'organization',
    value: false,
  });
  const adminToken = await login(`administration-${label}-admin@ecms.local`);

  const mkBranch = async (code: string, ar: string, en: string): Promise<string> => {
    const res = await request(app)
      .post('/api/v1/platform/branches')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ code, name: { ar, en } });
    expect(res.status).toBe(201);
    return (res.body as { data: { id: string } }).data.id;
  };
  const branchAId = await mkBranch('80', 'فرع أ', 'Branch A');
  const branchBId = await mkBranch('81', 'فرع ب', 'Branch B');

  const signIn: AdministrationWorld['person'] = async (
    who,
    permissionKeys,
    scope,
    placement = {},
    reach,
  ) => {
    const role = await rbacService.createRole(
      { name: { en: `Administration ${who}`, ar: `الشئون الإدارية ${who}` }, permissionKeys },
      adminId,
    );
    const email = `administration-${label}-${who}@ecms.local`;
    const id = await mkUser(email, placement);
    if (reach === undefined) {
      await rbacService.ensureAssignment(id, String(role._id), scope);
    } else {
      await rbacService.assignRole(
        { userId: id, roleId: String(role._id), scope, ...reach },
        adminId,
      );
    }
    return { id, email, token: await login(email) };
  };
  const personWith: AdministrationWorld['personWith'] = async (
    who,
    permissionKeys,
    scope,
    branchId,
  ) => {
    const { id, token } = await signIn(who, permissionKeys, scope, { branchId });
    return { token, userId: id };
  };
  const person = async (...args: Parameters<typeof personWith>): Promise<string> =>
    (await personWith(...args)).token;

  const masterDataKeys = [
    'administrationCatalog.manage',
    'administrationItem.view',
    'administrationItem.create',
    'administrationItem.edit',
  ];
  const supplierKeys = [
    'administrationSupplier.view',
    'administrationSupplier.create',
    'administrationSupplier.edit',
  ];
  return {
    app,
    adminId,
    branchAId,
    branchBId,
    adminToken,
    managerToken: await person('manager', masterDataKeys, 'organization', null),
    branchManagerToken: await person('branch-manager', masterDataKeys, 'branch', branchAId),
    catalogManagerToken: await person(
      'catalog-manager',
      ['administrationCatalog.manage'],
      'organization',
      null,
    ),
    itemViewerToken: await person('item-viewer', ['administrationItem.view'], 'organization', null),
    supplierManagerToken: await person('supplier-manager', supplierKeys, 'organization', null),
    branchSupplierManagerToken: await person(
      'branch-supplier-manager',
      supplierKeys,
      'branch',
      branchAId,
    ),
    supplierViewerToken: await person(
      'supplier-viewer',
      ['administrationSupplier.view'],
      'organization',
      null,
    ),
    outsiderToken: await person('outsider', ['itVendor.view'], 'organization', null),
    person: signIn,
    login,
    personWith,
  };
};

// ── Purchase requests (P3.2) ────────────────────────────────────────────────

/**
 * An approved purchase request: drafted by `requesterToken` over the module's own route, then put
 * past its chain as an approval leaves it, with `set` for what orders and cuts would write. The
 * chain itself is the purchase-request suite's.
 */
export const approvedRequest = async (
  app: Express,
  requesterToken: string,
  lines: { itemId: string; qty: number; notes?: string }[],
  set: { number: string; [field: string]: unknown },
): Promise<AdministrationPurchaseRequestDetailDto> => {
  const res = await administrationApi(app, requesterToken).post('/purchase-requests', { lines });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  const drafted = data<AdministrationPurchaseRequestDetailDto>(res);
  await AdministrationPurchaseRequestModel.collection.updateOne(
    { _id: new Types.ObjectId(drafted.id) },
    { $set: { status: 'approved', approvedAt: new Date(), ...set } },
  );
  return { ...drafted, status: 'approved', number: set.number };
};

// ── An award to order from (P4.4) ───────────────────────────────────────────

/** What one supplier answers an RFQ with. */
export interface OfferedQuotation {
  supplierId: string;
  /** By the RFQ's lines, in their order: how many, and at what price; null for one left out. */
  offers: readonly (readonly [qty: number, unitPrice: number] | null)[];
  adjustment?: number;
  tax?: number;
  /** The rest of what the paper says: its terms, its notes, its last day. */
  said?: Record<string, unknown>;
}

/**
 * An RFQ with its award made, over the module's own routes: drafted, sent and closed by `buyer` with
 * one quotation per entry of `quotations`, then awarded by `awarder`. `winners` gives, by the RFQ's
 * lines, the quotation each goes to, with a reason where the award needs one; null for no offer.
 */
export const awardedRfq = async (
  app: Express,
  { buyer, awarder }: { buyer: string; awarder: string },
  {
    lines,
    quotations,
    winners,
  }: {
    lines: { sources: { purchaseRequestId: string; prLineId: string; qty: number }[] }[];
    quotations: readonly OfferedQuotation[];
    winners: readonly (readonly [quotation: number, justification?: string] | null)[];
  },
): Promise<{ rfq: AdministrationRfqDetailDto; quotations: AdministrationQuotationDto[] }> => {
  const buys = administrationApi(app, buyer);
  const made = <T>(res: request.Response, status = 200): T => {
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return data<T>(res);
  };
  const now = async (id: string) => made<AdministrationRfqDetailDto>(await buys.get(`/rfqs/${id}`));
  const { id, version } = made<AdministrationRfqDetailDto>(
    await buys.post('/rfqs', { subject: 'توريدات', lines }),
    201,
  );
  made(
    await buys.patch(`/rfqs/${id}`, {
      version,
      responseDueAt: '2099-06-30T12:00:00.000Z',
      supplierIds: quotations.map(({ supplierId }) => supplierId),
    }),
  );
  const { version: drafted } = await now(id);
  const sent = made<AdministrationRfqDetailDto>(
    await buys.post(`/rfqs/${id}/issue`, { version: drafted }),
  );
  const recorded: AdministrationQuotationDto[] = [];
  for (const [i, { supplierId, offers, adjustment = 0, tax = 0, said }] of quotations.entries()) {
    const { fileId } = made<AdministrationQuotationUploadDto>(
      await buys.upload(
        `/rfqs/${id}/quotations/file`,
        {},
        {
          buffer: Buffer.from(`%PDF-1.4 quotation ${id} ${String(i)}`),
          filename: `quotation-${String(i)}.pdf`,
          contentType: 'application/pdf',
        },
      ),
      201,
    );
    const offered = offers.flatMap((one, at) =>
      one === null
        ? []
        : [{ rfqLineId: sent.lines[at]?.lineId, offeredQty: one[0], unitPrice: one[1] }],
    );
    const linesTotal = offered.reduce((sum, one) => sum + one.offeredQty * one.unitPrice, 0);
    recorded.push(
      made(
        await buys.post(`/rfqs/${id}/quotations`, {
          supplierId,
          validUntil: '2099-06-30',
          currency: 'EGP',
          adjustment,
          tax,
          total: linesTotal + adjustment + tax,
          fileId,
          lines: offered,
          ...said,
        }),
        201,
      ),
    );
  }
  // Its response time come, so that its bidding may close.
  await AdministrationRfqModel.collection.updateOne(
    { _id: new Types.ObjectId(id) },
    { $set: { responseDueAt: new Date(Date.now() - 1_000) } },
  );
  const { version: quoted } = await now(id);
  made(await buys.post(`/rfqs/${id}/close-bidding`, { version: quoted }));
  const { version: closed } = await now(id);
  const rfq = made<AdministrationRfqDetailDto>(
    await administrationApi(app, awarder).post(`/rfqs/${id}/award`, {
      version: closed,
      shortfallReason: 'لا يوجد موردون آخرون',
      selections: winners.flatMap((winner, at) =>
        winner === null
          ? []
          : [
              {
                lineId: sent.lines[at]?.lineId,
                quotationId: recorded[winner[0]]?.id,
                ...(winner[1] === undefined ? {} : { justification: winner[1] }),
              },
            ],
      ),
    }),
  );
  return { rfq, quotations: recorded };
};

/**
 * By purchase-request line, what the live orders hold of it and what its request says was ordered;
 * and by request, how far its lines say it went and how far it says so itself (P4 plan §12.2). Each
 * pair is equal after every act, whatever the case was about.
 */
export const orderedClaims = async (): Promise<{
  held: Record<string, number>;
  said: Record<string, number>;
  reached: Record<string, string>;
  told: Record<string, string>;
}> => {
  const [orders, requests] = await Promise.all([
    AdministrationPurchaseOrderModel.find().lean().exec(),
    AdministrationPurchaseRequestModel.find().lean().exec(),
  ]);
  const held: Record<string, number> = {};
  for (const line of orders
    .filter(({ status }) => PO_COUNTS_AS_ORDERED[status])
    .flatMap(({ lines }) => lines)) {
    const quantities = heldBySource(line);
    line.sources.forEach(({ prLineId }, i) => {
      const qty = quantities[i] ?? 0;
      if (qty > 0) held[String(prLineId)] = (held[String(prLineId)] ?? 0) + qty;
    });
  }
  const said = Object.fromEntries(
    requests
      .flatMap(({ lines }) => lines)
      .filter(({ orderedQty }) => orderedQty !== 0)
      .map(({ _id, orderedQty }) => [String(_id), orderedQty]),
  );
  // Of the approved alone: a request's lines start their progress once it is.
  const approved = requests.filter(({ approvedAt }) => approvedAt !== null);
  const by = (statusOf: (request: (typeof approved)[number]) => string) =>
    Object.fromEntries(approved.map((one) => [String(one._id), statusOf(one)]));
  return {
    held,
    said,
    reached: by(({ lines }) => orderStatusOf(lines)),
    told: by(({ orderStatus }) => orderStatus),
  };
};

/** One row of stock as its movements or its balance tell it. */
interface StockRow {
  onHandQty: number;
  /** The place of every movement, in order: 1, 2, 3… with none missing and none twice. */
  sequence: number[];
  lastMovementAt: string | null;
  branchId: string;
}

/**
 * By store and item, what the ledger's movements add up to and what the balance says is there (P5
 * plan §7.15, check 1). Equal after every case, whatever it was about. A row made before its first
 * use and never moved is in neither.
 */
export const stockBooks = async (): Promise<{
  moved: Record<string, StockRow>;
  stands: Record<string, StockRow>;
}> => {
  const [movements, balances] = await Promise.all([
    AdministrationStockMovementModel.find().sort({ moveSeq: 1 }).lean().exec(),
    AdministrationStockBalanceModel.find().lean().exec(),
  ]);
  const moved: Record<string, StockRow> = {};
  for (const { warehouseId, itemId, branchId, direction, qty, moveSeq, at } of movements) {
    const key = `${String(warehouseId)}:${String(itemId)}`;
    const row = (moved[key] ??= {
      onHandQty: 0,
      sequence: [],
      lastMovementAt: null,
      branchId: String(branchId),
    });
    row.onHandQty += direction === 'in' ? qty : -qty;
    row.sequence.push(moveSeq);
    if (row.lastMovementAt === null || at.toISOString() > row.lastMovementAt) {
      row.lastMovementAt = at.toISOString();
    }
  }
  const stands = Object.fromEntries(
    balances
      .filter((row) => row.moveSeq !== 0 || row.onHandQty !== 0 || row.lastMovementAt !== null)
      .map((row): [string, StockRow] => [
        `${String(row.warehouseId)}:${String(row.itemId)}`,
        {
          onHandQty: row.onHandQty,
          sequence: Array.from({ length: row.moveSeq }, (_, i) => i + 1),
          lastMovementAt: row.lastMovementAt?.toISOString() ?? null,
          branchId: String(row.branchId),
        },
      ]),
  );
  return { moved, stands };
};

/** A difference that a world planted on purpose, as the integrity report tells it. */
export interface KnownDifference extends Pick<
  AdministrationStockDifferenceDto,
  'figure' | 'expected' | 'actual'
> {
  check: AdministrationStockIntegrityCheck;
  /** Null of what the check is not of. */
  documentId: string | null;
  warehouseId: string | null;
  itemId: string | null;
}

/**
 * That the integrity report (P5 plan §7.15), the shipped one and over the whole database, ran its four
 * checks and found what `known` says, each of them, and nothing else. A world that plants a difference
 * tells it, and leaves no check out: one left out would hide the lost stock that this is for.
 */
export const stockIntegrityHeld = async (known: readonly KnownDifference[] = []): Promise<void> => {
  const { checks } = await administrationStockIntegrity({});
  const row = (one: KnownDifference): string =>
    [one.check, one.figure, one.documentId, one.warehouseId, one.itemId, one.expected, one.actual]
      .map(String)
      .join(' ');
  const planted = new Set(known.map(row));
  // It lists the first hundred of a check, and counts them all.
  const others = checks.flatMap(({ check, differences }) =>
    differences.filter(
      ({ document, warehouse, item, ...sides }) =>
        !planted.has(
          row({
            ...{ ...sides, check, documentId: document?.id ?? null },
            ...{ warehouseId: warehouse?.id ?? null, itemId: item?.id ?? null },
          }),
        ),
    ),
  );
  expect(others, 'the integrity report finds nothing that no world planted').toEqual([]);
  const told = (check: AdministrationStockIntegrityCheck): number =>
    known.filter((one) => one.check === check).length;
  expect(
    Object.fromEntries(checks.map(({ check, ran, found }) => [check, ran ? found : 'not run'])),
    'and all that one did, in each of its checks',
  ).toEqual({
    balances: told('balances'),
    documents: told('documents'),
    counters: told('counters'),
    requests: told('requests'),
  });
};

/**
 * What the worlds of the stock write past every route, as the report tells it: stock that moved for a
 * document that is not on file, `ADJ-TEST`; and a posted opening or adjustment of 2024, a year that no
 * series gives numbers in, which moved nothing.
 */
export const plantedStock = async (): Promise<KnownDifference[]> => {
  const ofPast = { status: 'posted', number: /^(ADJ|OB)-2024-/ } as const;
  const [movements, openings, adjustments] = await Promise.all([
    AdministrationStockMovementModel.find({ 'source.docNumber': /^ADJ-TEST/ })
      .lean()
      .exec(),
    AdministrationOpeningBalanceModel.find(ofPast).lean().exec(),
    AdministrationStockAdjustmentModel.find(ofPast).lean().exec(),
  ]);
  const of = (
    documentId: Types.ObjectId,
    { warehouseId, itemId }: { warehouseId: Types.ObjectId; itemId: Types.ObjectId },
    expected: number,
    actual: number,
  ): KnownDifference => ({
    check: 'documents',
    figure: 'movedQty',
    documentId: String(documentId),
    warehouseId: String(warehouseId),
    itemId: String(itemId),
    expected,
    actual,
  });
  return [
    ...movements.map((one) => of(one.source.docId, one, 0, one.qty)),
    ...[...openings, ...adjustments].flatMap(({ _id, warehouseId, lines }) =>
      lines.map(({ itemId, qty }) => of(_id, { warehouseId, itemId }, qty, 0)),
    ),
  ];
};

// ── Warehouses (P1a.3) ──────────────────────────────────────────────────────

export const WAREHOUSE_KEYS = [
  'administrationWarehouse.view',
  'administrationWarehouse.create',
  'administrationWarehouse.edit',
];

export interface WarehouseWorld {
  /** A third branch, closed: never offered, never a warehouse's. */
  closedBranchId: string;
  /** «المخازن والمشتريات», the company-wide department: what an approval chain names. */
  departmentCatalogId: string;
  /** Its copy in A; the other is in B. */
  departmentAId: string;
  departmentBId: string;
  /** Employees HR places in A — one at work, one who left — and one at work in B. */
  keeperAId: string;
  leaverAId: string;
  keeperBId: string;
  /** One person per row of §7.2's table, each holding the three warehouse keys at that scope. */
  orgToken: string;
  branchAToken: string;
  /** Home-only, placed in A's department: reads A, writes nothing. */
  departmentToken: string;
  /** The department's copies in A and B, by role reach: read both, write nothing. */
  copiesToken: string;
  /** B's department copy, delegated (ADR-032) to somebody placed in A: reads B, writes nothing. */
  delegateToken: string;
  ownToken: string;
  /** The `own` holder's user id, so a case can make them a store's author. */
  ownId: string;
  /** `administrationWarehouse.view` alone, organization-wide: reads, and names no keeper. */
  viewerToken: string;
  /** View organization-wide, create in branch A only: the branch options tell the two apart. */
  creatorAToken: string;
}

/**
 * An HR employee placed in `branchId`, written as HR stores one; the employee's id. `userId` links
 * a login to them (P2.2), so the directory's self lookup finds the person a purchase request's
 * caller is — the login's own placement is the account's, set when it is made.
 */
export const plantEmployee = async (
  code: string,
  fullNameAr: string,
  branchId: string,
  departmentId: string,
  status: 'active' | 'exited',
  userId?: string,
): Promise<string> => {
  const _id = new Types.ObjectId();
  const branch = new Types.ObjectId(branchId);
  const department = new Types.ObjectId(departmentId);
  await EmployeeModel.collection.insertOne({
    _id,
    employeeNumber: code.slice(-4),
    code,
    status,
    // The name only: the directory reads no identity fact, and a suite plants none.
    personal: { fullNameAr },
    employment: {
      jobTitleId: new Types.ObjectId(),
      departmentId: department,
      sectionId: null,
      branchId: branch,
    },
    branchId: branch,
    departmentId: department,
    sectionId: null,
    userId: userId === undefined ? null : new Types.ObjectId(userId),
    exit: null,
    hiredAt: new Date('2024-01-01T00:00:00.000Z'),
    isDeleted: false,
    deletedAt: null,
    __v: 0,
  });
  return String(_id);
};

export const bootWarehouseWorld = async (world: AdministrationWorld): Promise<WarehouseWorld> => {
  const post = async (path: string, body: Record<string, unknown>): Promise<string> => {
    const res = await request(world.app)
      .post(`/api/v1${path}`)
      .set('Authorization', `Bearer ${world.adminToken}`)
      .send(body);
    expect(res.status, `${path}: ${JSON.stringify(res.body)}`).toBe(201);
    return data<{ id: string }>(res).id;
  };
  const closedBranchId = await post('/platform/branches', {
    code: '89',
    name: { ar: 'فرع مغلق', en: 'Closed branch' },
  });
  // Closed as an administrator would close it — the branch screen's status — without its UI.
  await BranchModel.updateOne({ _id: closedBranchId }, { $set: { status: 'inactive' } }).exec();

  const catalogId = await post('/platform/department-catalog', {
    code: 'ADM-STORES',
    name: { ar: 'المخازن والمشتريات', en: 'Stores and purchasing' },
  });
  const departmentAId = await post('/platform/departments', {
    code: 'ADM-ST-A',
    branchId: world.branchAId,
    catalogId,
  });
  const departmentBId = await post('/platform/departments', {
    code: 'ADM-ST-B',
    branchId: world.branchBId,
    catalogId,
  });

  const keeperAId = await plantEmployee(
    'ADM-K-01',
    'أمين مخزن الفرع',
    world.branchAId,
    departmentAId,
    'active',
  );
  const leaverAId = await plantEmployee(
    'ADM-K-02',
    'أمين مخزن سابق',
    world.branchAId,
    departmentAId,
    'exited',
  );
  const keeperBId = await plantEmployee(
    'ADM-K-03',
    'أمين مخزن ب',
    world.branchBId,
    departmentBId,
    'active',
  );

  const signIn = async (
    who: string,
    scope: DataScope,
    placement: Placement = {},
    reach?: Reach,
  ): Promise<string> => (await world.person(who, WAREHOUSE_KEYS, scope, placement, reach)).token;

  // The delegate holds no role: the grant is the delegation alone, over B's department copy. They
  // sign in again once it is written, so their session carries it.
  const delegate = await world.person('wh-delegate', [], 'own', { branchId: world.branchAId });
  const delegated = await request(world.app)
    .put(`/api/v1/platform/delegations/users/${delegate.id}/grants`)
    .set('Authorization', `Bearer ${world.adminToken}`)
    .send({
      branchId: world.branchBId,
      departmentId: departmentBId,
      permissionKeys: WAREHOUSE_KEYS,
    });
  expect(delegated.status, JSON.stringify(delegated.body)).toBe(200);

  // Two grants, two scopes: the register read company-wide, the create in A alone.
  const creatorA = await world.person(
    'wh-creator-a',
    ['administrationWarehouse.view'],
    'organization',
    {
      branchId: world.branchAId,
    },
  );
  const createRole = await rbacService.createRole(
    {
      name: { en: 'Warehouse creator A', ar: 'منشئ المخازن أ' },
      permissionKeys: ['administrationWarehouse.create'],
    },
    world.adminId,
  );
  await rbacService.ensureAssignment(creatorA.id, String(createRole._id), 'branch');
  const own = await world.person('wh-own', WAREHOUSE_KEYS, 'own', { branchId: world.branchAId });

  return {
    closedBranchId,
    departmentCatalogId: catalogId,
    departmentAId,
    departmentBId,
    keeperAId,
    leaverAId,
    keeperBId,
    orgToken: await signIn('wh-org', 'organization'),
    branchAToken: await signIn('wh-branch-a', 'branch', { branchId: world.branchAId }),
    departmentToken: await signIn('wh-department', 'department', {
      branchId: world.branchAId,
      departmentId: departmentAId,
    }),
    copiesToken: await signIn(
      'wh-copies',
      'department',
      { branchId: world.branchAId, departmentId: departmentAId },
      { departmentCatalogId: catalogId, branchIds: [world.branchBId] },
    ),
    delegateToken: await world.login(delegate.email),
    ownToken: own.token,
    ownId: own.id,
    viewerToken: (await world.person('wh-viewer', ['administrationWarehouse.view'], 'organization'))
      .token,
    creatorAToken: await world.login(creatorA.email),
  };
};

export const stopAdministration = async (): Promise<void> => {
  await disconnectMongo();
  if (replSet !== null) await replSet.stop();
  replSet = null;
};
