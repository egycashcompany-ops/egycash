// The module's index step, at the level that needs no database (design §15.3.2; the
// `fleet-indexes.spec.ts` shape), and the per-collection guard behind it (RK-03).
//
// Three things can be wrong without any query being wrong: a model left off the list the seed
// syncs (its indexes would never be built where `autoIndex` is off), a seed that stops building
// first, and a write that does not wait for its collection's unique indexes — the one guard two
// simultaneous creates of «قطعه» and «قطعة» cannot both pass. All three are silent; this file is
// what says so.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { QUOTATION_LIVE } from '@ecms/contracts';
import { Types } from 'mongoose';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { type AuthContext } from '../../shared/types';
// The manifest first: it loads the platform as a boot does, before the model list reaches the
// approvals engine through the purchase request's pin fields.
import { administrationModule } from './administration.module';
import { administrationModels } from './administration-indexes';
import { statusesWhere } from './shared/lifecycle';

const mocks = vi.hoisted(() => ({
  audit: vi.fn(),
  units: { ready: vi.fn(), create: vi.fn(), byNameKey: vi.fn(), byCode: vi.fn() },
  categories: { ready: vi.fn(), create: vi.fn(), byNameKey: vi.fn(), byCode: vi.fn() },
  items: { ready: vi.fn(), create: vi.fn(), byNameKey: vi.fn(), highest: vi.fn() },
  warehouses: { ready: vi.fn(), create: vi.fn(), byNameKey: vi.fn(), byCode: vi.fn() },
  activeBranchIds: vi.fn(),
  signal: vi.fn(),
  suppliers: { ready: vi.fn(), create: vi.fn(), byNameKey: vi.fn(), highest: vi.fn() },
  counter: { ensure: vi.fn(), next: vi.fn() },
  references: { unit: vi.fn(), category: vi.fn(), subcategories: vi.fn() },
}));

vi.mock('../../platform/audit', () => ({ auditService: { record: mocks.audit } }));
// The warehouse's branch signal: the realtime layer's own guards are not what is pinned here.
vi.mock('../../platform/realtime', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  publishAuditedChange: mocks.signal,
}));
// The company's active branches, which a warehouse create is filed in one of.
vi.mock('./shared/branch-scope', () => ({ activeBranchIds: mocks.activeBranchIds }));
vi.mock('./warehouses/warehouses/warehouse.repository', () => ({
  administrationWarehouseRepository: {
    ensureCollection: mocks.warehouses.ready,
    create: mocks.warehouses.create,
    findLiveByBranchAndNameKey: mocks.warehouses.byNameKey,
    findLiveByCode: mocks.warehouses.byCode,
  },
}));
// The item create's transaction, run once with a stand-in session: what is pinned here is the
// order of the guards before it, not the database's transaction.
vi.mock('../../platform/kernel/unit-of-work', () => ({
  unitOfWork: async (fn: (session: unknown) => Promise<unknown>) => fn({}),
}));
vi.mock('./catalog/items/item.repository', () => ({
  administrationItemRepository: {
    ensureCollection: mocks.items.ready,
    create: mocks.items.create,
    findLiveByNameKey: mocks.items.byNameKey,
    highestCodeNumber: mocks.items.highest,
  },
}));
vi.mock('./procurement/suppliers/supplier.repository', () => ({
  administrationSupplierRepository: {
    ensureCollection: mocks.suppliers.ready,
    create: mocks.suppliers.create,
    findLiveByNameKey: mocks.suppliers.byNameKey,
    highestCodeNumber: mocks.suppliers.highest,
  },
}));
// Partial mocks: the manifest and the model list still need the real routers and models.
vi.mock('./shared/counter.model', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  ensureCounter: mocks.counter.ensure,
  nextNumber: mocks.counter.next,
}));
vi.mock('./catalog/catalog-items/index', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  administrationCatalogItemService: { findUnit: mocks.references.unit },
  unitActiveFor: () => true,
}));
vi.mock('./catalog/item-categories/index', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  administrationItemCategoryService: {
    findCategory: mocks.references.category,
    hasActiveSubcategories: mocks.references.subcategories,
  },
  categoryActiveFor: () => true,
}));

vi.mock('./catalog/catalog-items/catalog-item.repository', () => ({
  administrationCatalogItemRepository: {
    ensureCollection: mocks.units.ready,
    create: mocks.units.create,
    findLiveByNameKey: mocks.units.byNameKey,
    findLiveByCode: mocks.units.byCode,
  },
}));
vi.mock('./catalog/item-categories/item-category.repository', () => ({
  administrationItemCategoryRepository: {
    ensureCollection: mocks.categories.ready,
    create: mocks.categories.create,
    findLiveByParentAndNameKey: mocks.categories.byNameKey,
    findLiveByCode: mocks.categories.byCode,
  },
}));

const { administrationCatalogItemService } =
  await import('./catalog/catalog-items/catalog-item.service');
const { administrationItemCategoryService } =
  await import('./catalog/item-categories/item-category.service');
const { administrationItemService } = await import('./catalog/items/item.service');
const { administrationWarehouseService } =
  await import('./warehouses/warehouses/warehouse.service');
const { administrationSupplierService } = await import('./procurement/suppliers/supplier.service');

const HERE = dirname(fileURLToPath(import.meta.url));
const read = (file: string): string => readFileSync(join(HERE, file), 'utf8');

const files = (suffix: string, dir = HERE, out: string[] = []): string[] => {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) files(suffix, full, out);
    else if (entry.name.endsWith(suffix)) out.push(relative(HERE, full));
  }
  return out;
};

/**
 * The collections the module's model files declare — read from the FILES, not from the list: a
 * Mongoose `model<…>(name, schema, collection)`, or the shared counter factory's
 * `defineCounter(name, collection)`.
 */
const declaredCollections = (): Set<string> => {
  const declared = new Set<string>();
  for (const file of files('.model.ts')) {
    const source = read(file);
    for (const match of source.matchAll(/model<[^>]+>\(\s*'[^']+',\s*\w+,\s*'([^']+)'/g)) {
      declared.add(match[1] as string);
    }
    for (const match of source.matchAll(/defineCounter\(\s*'[^']+',\s*'([^']+)'/g)) {
      declared.add(match[1] as string);
    }
  }
  return declared;
};

/**
 * The unique indexes that are NOT partial: a generated code is never reused, so not even a deleted
 * row frees it (§2.1), the counter's key is bookkeeping, never soft-deleted, there is only ever one
 * procurement policy (P3 plan §6.4), and a balance is one row per store and item, for good (P5 plan
 * §6.2).
 */
const WHOLE_COLLECTION_UNIQUES = new Set([
  'AdministrationItem.ux_code',
  'AdministrationSupplier.ux_code',
  'AdministrationCounter.ux_counter_key',
  'AdministrationProcurementPolicy.ux_key',
  'AdministrationStockBalance.ux_warehouse_item',
]);

/**
 * The unique indexes on a number a document takes after its draft (§2.1, Indexes): partial on the
 * field's type, so drafts never collide, and never on live rows, since a number is never reused.
 */
const NUMBER_UNIQUES = new Set([
  'AdministrationPurchaseRequest.ux_number',
  'AdministrationRfq.ux_number',
  'AdministrationPurchaseOrder.ux_number',
  'AdministrationGoodsReceipt.ux_number',
  'AdministrationOpeningBalance.ux_number',
  'AdministrationStockAdjustment.ux_number',
  'AdministrationSupplierReturn.ux_number',
  'AdministrationMaterialRequest.ux_number',
  'AdministrationStockIssue.ux_number',
  'AdministrationStockReturn.ux_number',
]);

/**
 * The unique indexes that hold only while a document stands, by its status, and never on live rows:
 * nothing deletes a quotation, so `isDeleted` would let no row go (P3 plan §6.4).
 */
const STATUS_UNIQUES = {
  // A withdrawn offer makes room for its supplier's next one on the RFQ.
  'AdministrationQuotation.ux_rfq_supplier': { rfqId: 1, supplierId: 1 },
  // …and for its file, which the next offer may name again.
  'AdministrationQuotation.ux_quotation_file': { 'quotationFile.fileId': 1 },
} as const;

describe('the model list the seed syncs covers the whole module', () => {
  const covered = administrationModels.map((model) => model.collection.collectionName);

  it('covers every collection a `*.model.ts` here declares', () => {
    // A list that checked itself would pass the day somebody adds a model and forgets it here.
    const declared = declaredCollections();
    expect(declared.size, 'the scan found collections at all').toBeGreaterThan(0);
    expect(declared.has('administration_counters'), 'the scan reads the counter factory').toBe(
      true,
    );
    expect([...declared].filter((name) => !covered.includes(name))).toEqual([]);
  });

  it('covers only this module, and is the manifest’s collection list', () => {
    for (const name of covered) expect(name).toMatch(/^administration_/);
    expect([...covered].sort()).toEqual([...administrationModule.collections].sort());
  });

  it('every model declares indexes, named ux_ when unique and ix_ when not', () => {
    for (const model of administrationModels) {
      const indexes = model.schema.indexes();
      expect(indexes.length, model.modelName).toBeGreaterThan(0);
      for (const [, options] of indexes) {
        const name = String(options?.name ?? '');
        expect(name, `${model.modelName} ${name}`).toMatch(
          options?.unique === true ? /^ux_/ : /^ix_/,
        );
      }
    }
  });

  it('every unique index is partial on live rows — a retired row keeps its name and code', () => {
    for (const model of administrationModels) {
      for (const [, options] of model.schema.indexes()) {
        if (options?.unique !== true) continue;
        const id = `${model.modelName}.${String(options.name)}`;
        if (WHOLE_COLLECTION_UNIQUES.has(id) || NUMBER_UNIQUES.has(id) || id in STATUS_UNIQUES) {
          continue;
        }
        expect(options.partialFilterExpression, String(options.name)).toMatchObject({
          isDeleted: false,
        });
      }
    }
  });

  it('…but a generated code, the counter’s key, the one policy and a balance’s pair are unique across every row ever written', () => {
    const found: string[] = [];
    for (const model of administrationModels) {
      for (const [, options] of model.schema.indexes()) {
        const id = `${model.modelName}.${String(options?.name)}`;
        if (!WHOLE_COLLECTION_UNIQUES.has(id)) continue;
        found.push(id);
        expect(options?.unique, id).toBe(true);
        expect(options?.partialFilterExpression, id).toBeUndefined();
      }
    }
    expect(found.sort()).toEqual([...WHOLE_COLLECTION_UNIQUES].sort());
  });

  it('…and a document’s number only where one is taken, across every row ever written (P2.2)', () => {
    const found: string[] = [];
    for (const model of administrationModels) {
      for (const [fields, options] of model.schema.indexes()) {
        const id = `${model.modelName}.${String(options?.name)}`;
        if (!NUMBER_UNIQUES.has(id)) continue;
        found.push(id);
        expect(fields, id).toEqual({ number: 1 });
        expect(options?.unique, id).toBe(true);
        expect(options?.partialFilterExpression, id).toEqual({ number: { $type: 'string' } });
      }
    }
    expect(found.sort()).toEqual([...NUMBER_UNIQUES].sort());
  });

  it('…and a quotation’s supplier and file only while it stands (P3.4)', () => {
    const found: Record<string, unknown> = {};
    for (const model of administrationModels) {
      for (const [fields, options] of model.schema.indexes()) {
        const id = `${model.modelName}.${String(options?.name)}`;
        if (!(id in STATUS_UNIQUES)) continue;
        found[id] = fields;
        expect(options?.unique, id).toBe(true);
        // `received`, `selected` and `notSelected`: from the guard set, so the two cannot drift.
        expect(options?.partialFilterExpression, id).toMatchObject({
          status: { $in: statusesWhere(QUOTATION_LIVE) },
        });
      }
    }
    expect(found).toEqual(STATUS_UNIQUES);
    expect(statusesWhere(QUOTATION_LIVE)).not.toContain('withdrawn');
  });

  it('the stores have theirs, and the one of their keepers holds no store that names none (P6 plan §7.9)', () => {
    const indexes =
      administrationModels
        .find((model) => model.modelName === 'AdministrationWarehouse')
        ?.schema.indexes() ?? [];
    expect(
      Object.fromEntries(indexes.map(([fields, options]) => [String(options?.name), fields])),
    ).toEqual({
      ux_code: { code: 1 },
      ux_branch_name_key: { branchId: 1, nameKey: 1 },
      ix_branch_active: { branchId: 1, isActive: 1 },
      ix_responsible: { responsibleEmployeeId: 1 },
    });
    const keepers = indexes.find(([, options]) => options?.name === 'ix_responsible');
    expect(keepers?.[1].partialFilterExpression).toEqual({
      responsibleEmployeeId: { $type: 'objectId' },
    });
  });

  it('a purchase request’s register and queues have their indexes (P2 plan §6.1)', () => {
    const indexes = Object.fromEntries(
      (
        administrationModels
          .find((model) => model.modelName === 'AdministrationPurchaseRequest')
          ?.schema.indexes() ?? []
      ).map(([fields, options]) => [String(options?.name), fields]),
    );
    expect(indexes).toEqual({
      ux_number: { number: 1 },
      ix_branch_status_created: { branchId: 1, status: 1, createdAt: -1 },
      ix_department_status: { departmentId: 1, status: 1 },
      ix_requester_created: { requesterUserId: 1, createdAt: -1 },
      ix_sourcing: { status: 1, orderStatus: 1 },
    });
  });

  it('a material request’s register and the stores’ queues have their indexes (P6 plan §6.4)', () => {
    const indexes =
      administrationModels
        .find((model) => model.modelName === 'AdministrationMaterialRequest')
        ?.schema.indexes() ?? [];
    expect(
      Object.fromEntries(indexes.map(([fields, options]) => [String(options?.name), fields])),
    ).toEqual({
      ux_number: { number: 1 },
      ix_branch_status_created: { branchId: 1, status: 1, createdAt: -1 },
      ix_department_status: { departmentId: 1, status: 1 },
      ix_requester_created: { requesterUserId: 1, createdAt: -1 },
      ix_warehouse_issue: { warehouseId: 1, status: 1, issueStatus: 1 },
      ix_status_issue: { status: 1, issueStatus: 1 },
    });
  });

  it('a stock issue’s register, its store’s postings, its request’s issues, and what a person and a department were given have their indexes (P6 plan §6.4)', () => {
    const indexes =
      administrationModels
        .find((model) => model.modelName === 'AdministrationStockIssue')
        ?.schema.indexes() ?? [];
    expect(
      Object.fromEntries(indexes.map(([fields, options]) => [String(options?.name), fields])),
    ).toEqual({
      ux_number: { number: 1 },
      ix_branch_status_created: { branchId: 1, status: 1, createdAt: -1 },
      ix_warehouse_posted: { warehouseId: 1, postedAt: -1 },
      ix_mr: { materialRequestId: 1 },
      ix_recipient: { recipientEmployeeId: 1, postedAt: -1 },
      ix_department: { 'department.departmentId': 1, postedAt: -1 },
    });
    // Whole, but for the number's: a partial one would leave a cancel of its request to scan.
    expect(
      indexes
        .filter(([, options]) => options?.partialFilterExpression !== undefined)
        .map(([, options]) => options?.name),
    ).toEqual(['ux_number']);
  });

  it('a stock return’s register, its store’s postings and its issue’s returns have their indexes (P6 plan §6.4)', () => {
    const indexes =
      administrationModels
        .find((model) => model.modelName === 'AdministrationStockReturn')
        ?.schema.indexes() ?? [];
    expect(
      Object.fromEntries(indexes.map(([fields, options]) => [String(options?.name), fields])),
    ).toEqual({
      ux_number: { number: 1 },
      ix_branch_status_created: { branchId: 1, status: 1, createdAt: -1 },
      ix_warehouse_posted: { warehouseId: 1, postedAt: -1 },
      ix_issue: { stockIssueId: 1 },
    });
  });

  it('an RFQ’s register and its citations have their indexes (P3 plan §6.4)', () => {
    const indexes = Object.fromEntries(
      (
        administrationModels
          .find((model) => model.modelName === 'AdministrationRfq')
          ?.schema.indexes() ?? []
      ).map(([fields, options]) => [String(options?.name), fields]),
    );
    expect(indexes).toEqual({
      ux_number: { number: 1 },
      ix_branch_status_created: { branchId: 1, status: 1, createdAt: -1 },
      ix_pr: { 'lines.sources.purchaseRequestId': 1 },
    });
  });

  it('an order’s register, its RFQ’s orders and its citations have their indexes (P4 plan §6.5)', () => {
    const indexes = Object.fromEntries(
      (
        administrationModels
          .find((model) => model.modelName === 'AdministrationPurchaseOrder')
          ?.schema.indexes() ?? []
      ).map(([fields, options]) => [String(options?.name), fields]),
    );
    expect(indexes).toEqual({
      ux_number: { number: 1 },
      ix_branch_status_created: { branchId: 1, status: 1, createdAt: -1 },
      ix_supplier_status: { supplierId: 1, status: 1 },
      ix_rfq: { rfqId: 1 },
      ix_pr: { 'lines.sources.purchaseRequestId': 1 },
      // What is on its way to a branch's stores (P5.2).
      ix_delivery_receipt: { 'lines.deliveryBranchId': 1, status: 1, receiptStatus: 1 },
    });
  });

  it('an adjustment’s register, its decisions and its store’s postings have their indexes (P5 plan §6.7)', () => {
    const indexes = Object.fromEntries(
      (
        administrationModels
          .find((model) => model.modelName === 'AdministrationStockAdjustment')
          ?.schema.indexes() ?? []
      ).map(([fields, options]) => [String(options?.name), fields]),
    );
    expect(indexes).toEqual({
      ux_number: { number: 1 },
      ix_branch_status_created: { branchId: 1, status: 1, createdAt: -1 },
      ix_warehouse_posted: { warehouseId: 1, postedAt: -1 },
    });
  });

  it('an opening’s register and its store’s postings have their indexes, and a store may take several (P5 plan §6.6, §6.10)', () => {
    const indexes = Object.fromEntries(
      (
        administrationModels
          .find((model) => model.modelName === 'AdministrationOpeningBalance')
          ?.schema.indexes() ?? []
      ).map(([fields, options]) => [String(options?.name), fields]),
    );
    // None unique over its store: each opening of one is of other items (OD-63 A).
    expect(indexes).toEqual({
      ux_number: { number: 1 },
      ix_branch_status_created: { branchId: 1, status: 1, createdAt: -1 },
      ix_warehouse_posted: { warehouseId: 1, postedAt: -1 },
    });
  });

  it('a goods receipt’s register, its store’s postings, its order’s receipts and its supplier’s have their indexes (P5 plan §6.4)', () => {
    const indexes =
      administrationModels
        .find((model) => model.modelName === 'AdministrationGoodsReceipt')
        ?.schema.indexes() ?? [];
    expect(
      Object.fromEntries(indexes.map(([fields, options]) => [String(options?.name), fields])),
    ).toEqual({
      ux_number: { number: 1 },
      ix_branch_status_created: { branchId: 1, status: 1, createdAt: -1 },
      ix_warehouse_posted: { warehouseId: 1, postedAt: -1 },
      ix_po: { purchaseOrderId: 1 },
      ix_supplier_posted: { supplierId: 1, postedAt: -1 },
    });
    // Whole, but for the number's: a partial one would leave a cancel of the order to scan.
    expect(
      indexes
        .filter(([, options]) => options?.partialFilterExpression !== undefined)
        .map(([, options]) => options?.name),
    ).toEqual(['ux_number']);
  });

  it('a supplier return’s register, its store’s postings, its receipt’s returns and its order’s have their indexes (P5 plan §6.5)', () => {
    const indexes =
      administrationModels
        .find((model) => model.modelName === 'AdministrationSupplierReturn')
        ?.schema.indexes() ?? [];
    expect(
      Object.fromEntries(indexes.map(([fields, options]) => [String(options?.name), fields])),
    ).toEqual({
      ux_number: { number: 1 },
      ix_branch_status_created: { branchId: 1, status: 1, createdAt: -1 },
      ix_warehouse_posted: { warehouseId: 1, postedAt: -1 },
      ix_receipt: { goodsReceiptId: 1 },
      ix_po: { purchaseOrderId: 1 },
    });
    // Whole, but for the number's, as the receipts'.
    expect(
      indexes
        .filter(([, options]) => options?.partialFilterExpression !== undefined)
        .map(([, options]) => options?.name),
    ).toEqual(['ux_number']);
  });

  it('an RFQ’s quotations are indexed by their status, and a supplier’s are not (P3 plan §6.4)', () => {
    const indexes = Object.fromEntries(
      (
        administrationModels
          .find((model) => model.modelName === 'AdministrationQuotation')
          ?.schema.indexes() ?? []
      ).map(([fields, options]) => [String(options?.name), fields]),
    );
    // No `ix_supplier_received`: only the suppliers' evaluation will read it (§1.4 item 16).
    expect(indexes).toEqual({
      ux_rfq_supplier: { rfqId: 1, supplierId: 1 },
      ux_quotation_file: { 'quotationFile.fileId': 1 },
      ix_rfq_status: { rfqId: 1, status: 1 },
    });
  });

  it('the ledger’s cards and lists, and its balances, have their indexes (P5 plan §6.1, §6.2)', () => {
    const indexesOf = (modelName: string) =>
      Object.fromEntries(
        (
          administrationModels.find((model) => model.modelName === modelName)?.schema.indexes() ??
          []
        ).map(([fields, options]) => [String(options?.name), fields]),
      );
    expect(indexesOf('AdministrationStockMovement')).toEqual({
      ix_warehouse_item_seq: { warehouseId: 1, itemId: 1, moveSeq: 1 },
      ix_warehouse_item_at: { warehouseId: 1, itemId: 1, at: 1, _id: 1 },
      ix_item_at: { itemId: 1, at: 1 },
      ix_branch_at: { branchId: 1, at: -1 },
      ix_at: { at: -1, _id: -1 },
      ix_source: { 'source.docType': 1, 'source.docId': 1 },
    });
    expect(indexesOf('AdministrationStockBalance')).toEqual({
      ux_warehouse_item: { warehouseId: 1, itemId: 1 },
      ix_item: { itemId: 1 },
      ix_branch_item: { branchId: 1, itemId: 1 },
    });
  });

  it('the procurement policy’s one index holds it to one row (P3 plan §6.4)', () => {
    const policy = administrationModels.find(
      (model) => model.modelName === 'AdministrationProcurementPolicy',
    );
    expect(
      policy?.schema.indexes().map(([fields, options]) => [String(options?.name), fields]),
    ).toEqual([['ux_key', { key: 1 }]]);
  });

  it('the item’s barcode is unique only where one is set, among live rows (OD-05 (i))', () => {
    const barcode = administrationModels
      .find((model) => model.modelName === 'AdministrationItem')
      ?.schema.indexes()
      .find(([, options]) => options?.name === 'ux_barcode');
    expect(barcode?.[0]).toEqual({ barcode: 1 });
    expect(barcode?.[1]?.partialFilterExpression).toEqual({
      barcode: { $type: 'string' },
      isDeleted: false,
    });
  });
});

describe('the supplier’s tax number is indexed, never unique (OD-11 (i))', () => {
  const index = (name: string) =>
    administrationModels
      .find((model) => model.modelName === 'AdministrationSupplier')
      ?.schema.indexes()
      .find(([, options]) => options?.name === name);

  it('ix_tax_number serves the warning, among live rows that hold one, and refuses nothing', () => {
    const taxNumber = index('ix_tax_number');
    expect(taxNumber?.[0]).toEqual({ taxNumber: 1 });
    expect(taxNumber?.[1]?.unique).toBeUndefined();
    expect(taxNumber?.[1]?.partialFilterExpression).toEqual({
      taxNumber: { $type: 'string' },
      isDeleted: false,
    });
  });

  it('the name is the supplier’s one uniqueness among live rows, beside its permanent code', () => {
    const uniques = administrationModels
      .find((model) => model.modelName === 'AdministrationSupplier')
      ?.schema.indexes()
      .filter(([, options]) => options?.unique === true)
      .map(([, options]) => options?.name);
    expect(uniques?.sort()).toEqual(['ux_code', 'ux_name_key']);
    expect(index('ix_category')?.[0], 'multikey over the list').toEqual({ categoryIds: 1 });
    expect(index('ix_active')?.[0]).toEqual({ isActive: 1 });
  });
});

describe('the seed builds the indexes first, and holds no state', () => {
  const seed = read('administration.seed.ts');
  const body = seed.slice(seed.indexOf('export const seedAdministration'));

  it('its first step is the shared sync, in apply mode, over the module’s list', () => {
    const firstAwait = body.indexOf('await ');
    expect(body.slice(firstAwait)).toMatch(
      /^await syncDeclaredIndexes\('apply', administrationModels\)/,
    );
    expect(seed).toContain("from '../../shared/base/index-sync'");
  });

  it('logs the report the sync returns, through the shared lines', () => {
    expect(body).toContain('reportLines(report)');
    expect(body).toContain('reportSummary(report)');
  });

  it('copies no builder and refuses nothing', () => {
    expect(seed).not.toMatch(/createIndex|duplicateGroups|indexBuildPlan/);
    expect(body).not.toMatch(/throw |process\.exit/);
  });

  it('raises the counters, then ensures the papers’, the requests’, the quotations’, the signed papers’, the evidence’s and the deliveries’ file categories, the requests’, the RFQs’, the orders’ and the stock adjustments’ templates and the procurement policy, after the indexes and before the roles', () => {
    const sync = body.indexOf('await syncDeclaredIndexes(');
    const items = body.indexOf('await ensureItemCodeCounter();');
    const suppliers = body.indexOf('await ensureSupplierCodeCounter();');
    // The year's purchase-request series (P2.2): each submission raises it again first (P2.3).
    const requests = body.indexOf('await ensurePurchaseRequestNumberCounter();');
    // The year's RFQ series (P3.3): each issue raises it again first.
    const rfqs = body.indexOf('await ensureRfqNumberCounter();');
    // The year's order series (P4.4): each submission raises it again first.
    const orders = body.indexOf('await ensurePurchaseOrderNumberCounter();');
    // The year's stock-adjustment series (P5.3a): each submission raises it again first (P5.3b).
    const adjustments = body.indexOf('await ensureStockAdjustmentNumberCounter();');
    // The year's opening-balance series (P5.4): each posting raises it again first.
    const openings = body.indexOf('await ensureOpeningBalanceNumberCounter();');
    // The year's goods-receipt series (P5.6a): each posting raises it again first (P5.8).
    const receipts = body.indexOf('await ensureGoodsReceiptNumberCounter();');
    // The year's supplier-return series (P5.7a): each posting raises it again first (P5.7b).
    const returns = body.indexOf('await ensureSupplierReturnNumberCounter();');
    // The year's material-request series (P6.1): each submission raises it again first (P6.2).
    const materials = body.indexOf('await ensureMaterialRequestNumberCounter();');
    // The year's stock-issue series (P6.3): each posting raises it again first (P6.5a).
    const issues = body.indexOf('await ensureStockIssueNumberCounter();');
    // The year's stock-return series (P6.4a): each posting raises it again first (P6.4b).
    const handedBack = body.indexOf('await ensureStockReturnNumberCounter();');
    const category = body.indexOf('await ensureSupplierDocumentsCategory();');
    // The requests' files (P2.6): the first upload ensures the category again.
    const requestFiles = body.indexOf('await ensureRequestAttachmentsCategory();');
    // The suppliers' quotations (P3.4), ensured again by a first upload as well.
    const quotationFiles = body.indexOf('await ensureQuotationsCategory();');
    // The signed award sheets (P3.6), ensured again by a first upload too.
    const signedPapers = body.indexOf('await ensureSignedPapersCategory();');
    // What a document that puts stock right rests on (P5.3a), ensured again by a first upload too.
    const evidence = body.indexOf('await ensureEvidenceCategory();');
    // What comes with a delivery (P5.6a), ensured again by a first upload too.
    const deliveries = body.indexOf('await ensureDeliveryDocumentsCategory();');
    // The requests' notices (P2.3): before any act sends one (P2 plan §11.1; RK-22).
    const templates = body.indexOf('await ensurePurchaseRequestTemplates();');
    // The RFQs' two (P3.8; P3 plan §11): a step of its own, so neither feature's failure is the other's.
    const rfqTemplates = body.indexOf('await ensureRfqTemplates();');
    // The orders' (P4.8; P4 plan §11.1), and the stock adjustments' (P5.11a; P5 plan §11.1).
    const orderTemplates = body.indexOf('await ensurePurchaseOrderTemplates();');
    const adjustmentTemplates = body.indexOf('await ensureStockAdjustmentTemplates();');
    // The one policy (P3.5): its first read writes it again when this step failed.
    const policy = body.indexOf('await administrationProcurementPolicyService.ensure();');
    const roles = body.indexOf('rbacService.ensureManagedRole(');
    expect(sync).toBeGreaterThanOrEqual(0);
    expect(items).toBeGreaterThan(sync);
    expect(suppliers).toBeGreaterThan(items);
    expect(requests).toBeGreaterThan(suppliers);
    expect(rfqs).toBeGreaterThan(requests);
    expect(orders).toBeGreaterThan(rfqs);
    expect(adjustments).toBeGreaterThan(orders);
    expect(openings).toBeGreaterThan(adjustments);
    expect(receipts).toBeGreaterThan(openings);
    expect(returns).toBeGreaterThan(receipts);
    expect(materials).toBeGreaterThan(returns);
    expect(issues).toBeGreaterThan(materials);
    expect(handedBack).toBeGreaterThan(issues);
    expect(category).toBeGreaterThan(handedBack);
    expect(requestFiles).toBeGreaterThan(category);
    expect(quotationFiles).toBeGreaterThan(requestFiles);
    expect(signedPapers).toBeGreaterThan(quotationFiles);
    expect(evidence).toBeGreaterThan(signedPapers);
    expect(deliveries).toBeGreaterThan(evidence);
    expect(templates).toBeGreaterThan(deliveries);
    expect(rfqTemplates).toBeGreaterThan(templates);
    expect(orderTemplates).toBeGreaterThan(rfqTemplates);
    expect(adjustmentTemplates).toBeGreaterThan(orderTemplates);
    expect(policy).toBeGreaterThan(adjustmentTemplates);
    expect(roles).toBeGreaterThan(policy);
    // Each step logs its own failure and the boot goes on: the write that needs it repeats it.
    for (const [from, to] of [
      [items, suppliers],
      [suppliers, requests],
      [requests, rfqs],
      [rfqs, orders],
      [orders, adjustments],
      [adjustments, openings],
      [openings, receipts],
      [receipts, returns],
      [returns, materials],
      [materials, issues],
      [issues, handedBack],
      [handedBack, category],
      [category, requestFiles],
      [requestFiles, quotationFiles],
      [quotationFiles, signedPapers],
      [signedPapers, evidence],
      [evidence, deliveries],
      [deliveries, templates],
      [templates, rfqTemplates],
      [rfqTemplates, orderTemplates],
      [orderTemplates, adjustmentTemplates],
      [adjustmentTemplates, policy],
      [policy, roles],
    ] as const) {
      expect(body.slice(from, to)).toMatch(/catch \(err\)[\s\S]*logger\.warn\(/);
    }
  });
});

describe('a repository’s first write waits for its collection (RK-03)', () => {
  /** Which repository holds each model — every one with a ux_ index must hold a guard. */
  const guarded = (): { repository: string; model: string }[] =>
    files('.repository.ts').map((repository) => ({
      repository,
      model: /super\((\w+),/.exec(read(repository))?.[1] ?? '',
    }));

  it.each(guarded())('$repository holds `collectionReady($model)`', ({ repository, model }) => {
    expect(read(repository)).toContain(`readonly ensureCollection = collectionReady(${model});`);
  });

  /** The ledger's: no service writes through it. Its wait is asked below. */
  const LEDGER = join('warehouses', 'stock', 'stock-movement.repository.ts');

  /** Each service over one of the module's repositories — a read-only service (people) has none. */
  const writingServices = (): string[] =>
    files('.repository.ts')
      .filter((repository) => repository !== LEDGER)
      .map((repository) => repository.replace('.repository.ts', '.service.ts'));

  it('finds the read-only services and only them outside that list', () => {
    const others = files('.service.ts').filter((service) => !writingServices().includes(service));
    expect(others).toEqual([
      'people/people.service.ts',
      join('warehouses', 'stock', 'stock.service.ts'),
    ]);
    // The people read the directory, and the organization's job titles and departments by id for
    // a document's snapshot (P2.2) — none of the module's own repositories, and nothing written.
    expect(read('people/people.service.ts')).not.toMatch(
      /administration\w*Repository|\brepository\.|ensureCollection|\.create\(|updateById|findOneAndUpdate/,
    );
    // The stock's lists and files are read through `stock-reads.ts`, its cards through `stock-cards.ts`
    // and the integrity report's side of it through `stock-ledger-sums.ts`: what a store holds changes
    // only as a document is posted (P5 plan §7.6).
    for (const file of [
      'stock.service.ts',
      'stock-reads.ts',
      'stock-cards.ts',
      'stock-ledger-sums.ts',
      'stock-export.ts',
    ]) {
      expect(read(join('warehouses', 'stock', file)), file).not.toMatch(
        /postStockLegs|ensureStockRows|moveBalance|insertLegs|\.create\(|\.update\w*\(|\.insert\w*\(|findOneAndUpdate|\$(merge|out)\b/,
      );
    }
  });

  // Those services, and the files' links, which write a supplier or an RFQ outside its service. The files of
  // an order and of a stock issue write its signed copy alone, and a draft's list is written by its shared
  // flow: the wait of both is asked below.
  const copyAlone = [
    join('procurement', 'purchase-orders', 'purchase-order-files.ts'),
    join('warehouses', 'stock-issues', 'stock-issue-files.ts'),
  ];
  const draftLists = files('.ts').filter(
    (file) => !file.endsWith('.spec.ts') && read(file).includes('new DraftAttachments<'),
  );
  const writers = [
    ...writingServices(),
    ...files('-files.ts').filter((file) => !copyAlone.includes(file) && !draftLists.includes(file)),
  ];

  it.each(writers)('%s awaits it inside every method that writes', (service) => {
    const source = read(service);
    const writes = [
      ...source.matchAll(
        /repository\.(?:create|updateById|pushAttachment|pullAttachment|appendDecision|archiveRound|cancelWrite|cancelRemainderWrite|moveStatus|recordPrint|touch|settle)\(/g,
      ),
    ];
    expect(writes.length, 'the scan found writes at all').toBeGreaterThan(0);
    for (const write of writes) {
      const before = source.slice(0, write.index);
      const methodStart = before.lastIndexOf('\n  async ');
      expect(
        before.slice(methodStart).includes('await repository.ensureCollection();'),
        `${service}: ${write[0]}`,
      ).toBe(true);
    }
  });

  it('what orders move of a purchase request waits in the order, through the service’s `ready` (P4.3; P4 plan §7.8)', () => {
    // The one writer that waits for nothing itself: it runs inside its caller's transaction, where a
    // first write may build no collection. So the caller waits before it opens one.
    const feature = join('procurement', 'purchase-requests');
    const progress = read(join(feature, 'purchase-request-progress.ts'));
    expect([
      ...new Set([...progress.matchAll(/\brepository\.(\w+)\(/g)].map(([, write]) => write)),
    ]).toEqual(['storeOrderStatus', 'moveOrdered']);
    expect(progress).not.toContain('ensureCollection');
    expect(read(join(feature, 'purchase-request.service.ts'))).toContain(
      '\n  readonly ready = repository.ensureCollection;\n',
    );
    // Each act of an order that may give back waits in its own body, before the shared write opens one.
    const orders = read(join('procurement', 'purchase-orders', 'purchase-order.service.ts'));
    const acts = orders
      .split('\n  async ')
      .filter((body) => body.includes('this.writeAndGiveBack('));
    expect(acts.map((body) => body.slice(0, body.indexOf('(')))).toEqual([
      'decide',
      'returnForAmendment',
      'cancel',
      'cancelRemainder',
    ]);
    // The short-close settles its requests instead, in a transaction of its own (P5 plan §7.10).
    const settling = orders
      .split('\n  async ')
      .filter((body) => body.includes('await settlePurchaseRequests('));
    expect(settling.map((body) => body.slice(0, body.indexOf('(')))).toEqual(['close']);
    for (const body of [...acts, ...settling]) {
      const waits = body.indexOf('await administrationPurchaseRequestService.ready();');
      expect(waits).toBeGreaterThan(0);
      expect(waits).toBeLessThan(body.search(/this\.writeAndGiveBack\(|unitOfWork\(/));
    }
  });

  it('what a goods receipt moves of an order waits in the receipt: the order’s share of it opens no transaction and builds no index (P5 plan §7.8)', () => {
    const receiving = read(join('procurement', 'purchase-orders', 'purchase-order-receiving.ts'));
    expect(receiving).toMatch(/\brepository\.moveReceived\(/);
    expect(receiving).not.toMatch(/ensureCollection|\.ready\(|unitOfWork\(|startSession/);
  });

  it('…and says what to wait for: the orders and the requests through `purchaseOrdersReady`, and a receipt that goods go back of through `goodsReceiptsReady` (P5 plan §7.7, §7.9)', () => {
    const readers = read(join('procurement', 'purchase-orders', 'purchase-order-readers.ts'));
    const orders = /export const purchaseOrdersReady = async[\s\S]*?\n};/.exec(readers)?.[0] ?? '';
    expect(orders).toContain('await repository.ensureCollection();');
    expect(orders).toContain('await administrationPurchaseRequestService.ready();');
    const returning = read(join('warehouses', 'goods-receipts', 'goods-receipt-returning.ts'));
    expect(returning).toContain(
      '\nexport const goodsReceiptsReady = repository.ensureCollection;\n',
    );
    // What a return takes back is written in its own transaction, where no index can be built.
    const take = returning.slice(returning.indexOf('export const takeBackReturned'));
    expect(take).toContain('repository.moveReturned(');
    expect(take).not.toMatch(/ensureCollection|Ready\(|unitOfWork\(|startSession/);
  });

  it('the ledger’s two collections are waited for before a posting’s transaction, through `stockReady` (P5 plan §7.6)', () => {
    const stock = join('warehouses', 'stock');
    const posting = read(join(stock, 'stock-posting.ts'));
    const ready = /export const stockReady = async[\s\S]*?\n};/.exec(posting)?.[0] ?? '';
    expect(ready).toContain('await balancesReady();');
    expect(ready).toContain('await movements.ensureCollection();');
    // The posting itself waits for nothing: inside its caller's transaction no index can be built.
    const post = posting.slice(posting.indexOf('export const postStockLegs'));
    expect(post.length, 'the scan found the posting').toBeGreaterThan(100);
    expect(post).not.toMatch(/Ready\(|ensureCollection/);
    // The balances have a data file and no repository. The one that makes a row waits on its own too.
    const data = read(join(stock, 'stock-balance.data.ts'));
    expect(data).toContain(
      'export const balancesReady = collectionReady(AdministrationStockBalanceModel);',
    );
    const ensure = data.slice(data.indexOf('export const ensureStockRows'));
    const wait = ensure.indexOf('await balancesReady();');
    expect(wait).toBeGreaterThan(0);
    expect(ensure.indexOf('AdministrationStockBalanceModel.')).toBeGreaterThan(wait);
  });

  it('a signed copy waits for its document’s collection before a byte is stored (P3.6; P4.1)', () => {
    const flow = read(join('shared', 'signed-papers.ts'));
    for (const [act, write] of [
      ['async file(', 'storedOrJudgedAgain('],
      ['async withdraw(', 'this.link('],
    ] as const) {
      const body = flow.slice(flow.indexOf(`\n  ${act}`));
      const wait = body.indexOf('await this.host.ready();');
      expect(wait, `the wait is in \`${act}\``).toBeGreaterThan(0);
      expect(body.indexOf(write), `${act} writes after it`).toBeGreaterThan(wait);
    }
    // Each document's own collection.
    const hosts = files('.ts').filter(
      (file) => !file.endsWith('.spec.ts') && read(file).includes('new SignedPapers<'),
    );
    expect(hosts).toEqual([
      'procurement/purchase-orders/purchase-order-files.ts',
      'procurement/rfqs/rfq-files.ts',
      'warehouses/goods-receipts/goods-receipt-files.ts',
      'warehouses/stock-adjustments/stock-adjustment-files.ts',
      'warehouses/stock-issues/stock-issue-files.ts',
      'warehouses/stock-returns/stock-return-files.ts',
      'warehouses/supplier-returns/supplier-return-files.ts',
    ]);
    for (const host of hosts) {
      expect(read(host)).toContain('ready: () => repository.ensureCollection(),');
    }
    // Those that have no list read their document, wait for it and link the copy, and write nothing else.
    for (const file of copyAlone) {
      expect(
        [...read(file).matchAll(/\brepository\.(\w+)\(/g)].map(([, call]) => call),
        file,
      ).toEqual(['findById', 'ensureCollection', 'linkSignedCopy']);
    }
  });

  it('a draft’s list of files waits for its document’s collection before a byte is stored (P5.3a)', () => {
    const flow = read(join('shared', 'attachments.ts'));
    for (const [act, writes] of [
      ['async add(', ['this.upload(', 'this.host.push(']],
      ['async remove(', ['this.host.pull(']],
    ] as const) {
      const from = flow.indexOf(`\n  ${act}`);
      const body = flow.slice(from, flow.indexOf('\n  }\n', from));
      const wait = body.indexOf('await this.host.ready();');
      expect(wait, `the wait is in \`${act}\``).toBeGreaterThan(0);
      for (const write of writes) {
        expect(body.indexOf(write), `${act} ${write} comes after it`).toBeGreaterThan(wait);
      }
    }
    // Each document's own collection. Its two links are the host's own, and it writes nothing else but
    // the signed copy of a document that has a paper, whose own host waits too (P5.3b, P5.9, P6.6).
    const list = ['ensureCollection', 'pushAttachment', 'pullAttachment'];
    const listAndCopy = [...list, 'ensureCollection', 'linkSignedCopy'];
    const calls = {
      'procurement/purchase-requests/purchase-request-files.ts': list,
      'warehouses/goods-receipts/goods-receipt-files.ts': listAndCopy,
      'warehouses/material-requests/material-request-files.ts': list,
      'warehouses/opening-balances/opening-balance-files.ts': list,
      'warehouses/stock-adjustments/stock-adjustment-files.ts': listAndCopy,
      'warehouses/stock-returns/stock-return-files.ts': listAndCopy,
      'warehouses/supplier-returns/supplier-return-files.ts': listAndCopy,
    };
    expect(draftLists).toEqual(Object.keys(calls));
    for (const [host, expected] of Object.entries(calls)) {
      expect(read(host), host).toContain('ready: () => repository.ensureCollection(),');
      expect(
        [...read(host).matchAll(/\brepository\.(\w+)\(/g)]
          .map(([, call]) => call)
          .filter((call) => call !== 'findById'),
        host,
      ).toEqual(expected);
    }
  });

  it('a supplier paper waits for its collection before a byte is stored', () => {
    const source = read(join('procurement', 'suppliers', 'supplier-files.ts'));
    const add = source.slice(source.indexOf('\n  async add('), source.indexOf('\n  async remove('));
    const guard = add.indexOf('await repository.ensureCollection();');
    expect(guard, 'the guard is in `add`').toBeGreaterThanOrEqual(0);
    expect(add.indexOf('this.upload('), 'the upload comes after it').toBeGreaterThan(guard);
  });

  const ctx = {
    userId: String(new Types.ObjectId()),
    permissions: { 'administrationCatalog.manage': 'organization' },
  } as unknown as AuthContext;
  const piece = { ar: 'قطعة', en: 'Piece' };
  const failedBuild = new Error('index build failed');

  beforeEach(() => {
    vi.resetAllMocks();
    for (const repository of [
      mocks.units,
      mocks.categories,
      mocks.items,
      mocks.warehouses,
      mocks.suppliers,
    ]) {
      repository.byNameKey.mockResolvedValue(null);
      repository.create.mockImplementation(async (row: object) => ({
        _id: new Types.ObjectId(),
        ...row,
      }));
      repository.ready.mockRejectedValueOnce(failedBuild).mockResolvedValue(undefined);
    }
    mocks.units.byCode.mockResolvedValue(null);
    mocks.categories.byCode.mockResolvedValue(null);
    mocks.warehouses.byCode.mockResolvedValue(null);
    mocks.items.highest.mockResolvedValue(0);
    mocks.suppliers.highest.mockResolvedValue(0);
    mocks.counter.ensure.mockResolvedValue(undefined);
    mocks.counter.next.mockResolvedValue(1);
    mocks.references.unit.mockResolvedValue({ isActive: true, kind: 'unit' });
    mocks.references.category.mockResolvedValue({ isActive: true, parentId: null });
    mocks.references.subcategories.mockResolvedValue(false);
    mocks.audit.mockResolvedValue(undefined);
  });

  it('a unit: a failed build refuses the write, and the next write builds and goes in', async () => {
    const input = { kind: 'unit' as const, name: piece, sortOrder: 0 };
    await expect(administrationCatalogItemService.create(input, ctx)).rejects.toBe(failedBuild);
    expect(mocks.units.create, 'nothing written without the index').not.toHaveBeenCalled();
    expect(mocks.audit).not.toHaveBeenCalled();

    await administrationCatalogItemService.create(input, ctx);
    expect(mocks.units.ready).toHaveBeenCalledTimes(2);
    expect(mocks.units.create).toHaveBeenCalledTimes(1);
  });

  it('a category: the same', async () => {
    const input = { name: { ar: 'أدوات', en: 'Tools' }, sortOrder: 0 };
    await expect(administrationItemCategoryService.create(input, ctx)).rejects.toBe(failedBuild);
    expect(mocks.categories.create).not.toHaveBeenCalled();

    await administrationItemCategoryService.create(input, ctx);
    expect(mocks.categories.ready).toHaveBeenCalledTimes(2);
    expect(mocks.categories.create).toHaveBeenCalledTimes(1);
  });

  it('a warehouse: the same — `ux_code` and `ux_branch_name_key` before its first row', async () => {
    const branchId = String(new Types.ObjectId());
    mocks.activeBranchIds.mockResolvedValue([branchId]);
    const warehouseCtx = {
      userId: String(new Types.ObjectId()),
      permissions: { 'administrationWarehouse.create': 'organization' },
      // The fields the create reads; the rest of a session's context is not what is pinned here.
    } as unknown as AuthContext;
    const input = {
      code: 'MAIN',
      name: { ar: 'المخزن الرئيسي', en: 'Main store' },
      branchId,
      type: 'main' as const,
    };
    await expect(administrationWarehouseService.create(input, warehouseCtx)).rejects.toBe(
      failedBuild,
    );
    expect(mocks.warehouses.create).not.toHaveBeenCalled();
    expect(mocks.audit).not.toHaveBeenCalled();
    expect(mocks.signal).not.toHaveBeenCalled();

    await administrationWarehouseService.create(input, warehouseCtx);
    expect(mocks.warehouses.ready).toHaveBeenCalledTimes(2);
    expect(mocks.warehouses.create).toHaveBeenCalledTimes(1);
    expect(mocks.signal).toHaveBeenCalledWith(expect.objectContaining({ branchId }));
  });

  describe('an item: its collection AND the counter, before the transaction', () => {
    const itemCtx = {
      userId: String(new Types.ObjectId()),
      permissions: { 'administrationItem.create': 'organization' },
    } as unknown as AuthContext;
    // The body as the route hands it over, its schema's default applied.
    const input = {
      name: { ar: 'ورق تصوير', en: 'Copy paper' },
      categoryId: String(new Types.ObjectId()),
      unitId: String(new Types.ObjectId()),
      stockTracked: true,
    };

    it('a failed item build refuses the write before a number is taken; the next goes in', async () => {
      await expect(administrationItemService.create(input, itemCtx)).rejects.toBe(failedBuild);
      expect(mocks.counter.ensure, 'the counter untouched').not.toHaveBeenCalled();
      expect(mocks.counter.next).not.toHaveBeenCalled();
      expect(mocks.items.create).not.toHaveBeenCalled();

      const doc = await administrationItemService.create(input, itemCtx);
      expect(mocks.items.ready).toHaveBeenCalledTimes(2);
      expect(mocks.items.create).toHaveBeenCalledTimes(1);
      expect(doc).toMatchObject({ code: 'ITM-00001' });
    });

    it('a counter that could not be readied refuses the write too; the next goes in', async () => {
      mocks.items.ready.mockReset().mockResolvedValue(undefined);
      const counterDown = new Error('counter index build failed');
      mocks.counter.ensure
        .mockReset()
        .mockRejectedValueOnce(counterDown)
        .mockResolvedValue(undefined);
      await expect(administrationItemService.create(input, itemCtx)).rejects.toBe(counterDown);
      expect(mocks.counter.next).not.toHaveBeenCalled();
      expect(mocks.items.create).not.toHaveBeenCalled();

      await administrationItemService.create(input, itemCtx);
      expect(mocks.counter.ensure).toHaveBeenCalledTimes(2);
      expect(mocks.counter.ensure).toHaveBeenLastCalledWith('item:global', 0);
      expect(mocks.items.create).toHaveBeenCalledTimes(1);
    });

    it('raises the counter to the highest code already given, every create', async () => {
      mocks.items.ready.mockReset().mockResolvedValue(undefined);
      mocks.items.highest.mockResolvedValue(41);
      mocks.counter.next.mockResolvedValue(42);
      const doc = await administrationItemService.create(input, itemCtx);
      expect(mocks.counter.ensure).toHaveBeenCalledWith('item:global', 41);
      expect(doc).toMatchObject({ code: 'ITM-00042' });
    });
  });

  describe('a supplier: its collection AND its own counter, before the transaction', () => {
    // Only the two fields the service reads; the rest of a request's context plays no part here.
    const supplierCtx = {
      userId: String(new Types.ObjectId()),
      permissions: { 'administrationSupplier.create': 'organization' },
    } as unknown as AuthContext;
    const input = {
      name: { ar: 'مؤسسة النور', en: 'Al Nour' },
      contacts: [],
      categoryIds: [],
    };

    it('a failed supplier build refuses the write before a number is taken; the next goes in', async () => {
      await expect(administrationSupplierService.create(input, supplierCtx)).rejects.toBe(
        failedBuild,
      );
      expect(mocks.counter.ensure, 'the counter untouched').not.toHaveBeenCalled();
      expect(mocks.counter.next).not.toHaveBeenCalled();
      expect(mocks.suppliers.create).not.toHaveBeenCalled();

      const doc = await administrationSupplierService.create(input, supplierCtx);
      expect(mocks.suppliers.ready).toHaveBeenCalledTimes(2);
      expect(mocks.suppliers.create).toHaveBeenCalledTimes(1);
      expect(doc).toMatchObject({ code: 'SUP-00001' });
    });

    it('raises `supplier:global` to the highest supplier code — never the item’s series', async () => {
      mocks.suppliers.ready.mockReset().mockResolvedValue(undefined);
      mocks.suppliers.highest.mockResolvedValue(6);
      mocks.items.highest.mockResolvedValue(900);
      mocks.counter.next.mockResolvedValue(7);
      const doc = await administrationSupplierService.create(input, supplierCtx);
      expect(mocks.counter.ensure).toHaveBeenCalledWith('supplier:global', 6);
      expect(mocks.counter.ensure).not.toHaveBeenCalledWith('item:global', expect.anything());
      expect(mocks.counter.next).toHaveBeenCalledWith('supplier:global', expect.anything());
      expect(doc).toMatchObject({ code: 'SUP-00007' });
    });
  });
});
