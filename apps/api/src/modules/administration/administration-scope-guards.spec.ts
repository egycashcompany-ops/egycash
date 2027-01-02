// Every repository declares its scope, with its reason (design §7.1; the payroll
// `department-scope-guards.spec.ts` shape).
//
// The defect this guards is invisible: `BaseRepository.scopeFilter` answers a scope whose field is
// undeclared with an EMPTY filter, so a branch record whose repository forgets `branchField` does
// not fail — it serves the whole organization to a branch-scoped reader. Nothing in the type system
// catches it, because the options are optional by design. So each repository of this module is
// listed here with the options §7.1 gives its collection, and must declare exactly those, on the
// `super(...)` line, followed by a comment that says why. A repository added without a line here
// fails the first test.
//
// Branch records (warehouses, P1a.3) go further: declaring `branchField` is not enough, because the
// base repository then WIDENS a department- or section-scoped grant to the whole company and reads
// `own` as its holder's rows. Their repositories answer every scoped read with the shared
// fail-closed rule instead (PC-12), which has no precedent inside a repository — so it is pinned
// here, with the service that must read through it and the department the row names but never
// narrows by (§7.7).
//
// Documents filed on a department copy (the purchase request, P2.2; the material request, P6.1) are
// read by the base repository over three fields — the branch, the department copy and the requester (§7.1) — with
// one override: a `section` grant reads as `own`, since a request carries no section and the base
// would answer that grant with the whole organization (§7.3, RK-15).
//
// A branch's documents (the RFQ, P3.2; the purchase order, P4.4; the stock adjustment, P5.3a; the opening
// balance, P5.4; the goods receipt, P5.6; the supplier return, P5.7) are read with the warehouses'
// fail-closed rule: no department and no owner narrows them, so a department grant reads its branch's and
// `own` nothing (P3 plan §6.7).
// The order names its creator's department copy and the adjustment its store's, for whom a chain's unit
// rung asks, and neither narrows a read by it. The opening is written by a key that counts at the
// company's level alone (OD-69 A), and is still read by its store's branch. The receipt and its return
// name their order's branch too, and neither is read by that one: it says who sees a return's prices.
//
// A document's children (the quotation, P3.4) have no reach of their own. Their branch is their
// parent's, copied, and the parent's feature loads the parent under the caller's key before it asks
// for one. So their reads name the parent and take no selector, and no other feature calls them. The
// fail-closed rule still stands in the repository, for the day somebody hands it one.
//
// The ledger (P5.1) carries its store's branch and nobody's key: no service writes through its
// repository and no act loads one of its rows. The same fail-closed rule stands in it, for the lists
// and cards that read it (P5 plan §7.1).
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const HERE = dirname(fileURLToPath(import.meta.url));

/**
 * §7.1, one row per repository as each slice ships it. `master`, options `{}`: read whole;
 * `branch`, options `{ branchField: 'branchId' }`: a branch record, read fail-closed (§7.2);
 * `document`: a document of a department copy, read over its branch, its copy and its requester;
 * `branchDocument`: a document of a branch alone, read fail-closed as a branch record is (§7.2);
 * `child`: a document read only under its parent, whose branch it copies (P3 plan §6.7);
 * `ledger`: the stock movements, read fail-closed by their stores' branch and never written again
 * (P5 plan §6.1).
 */
const REPOSITORIES = [
  {
    file: 'catalog/catalog-items/catalog-item.repository.ts',
    collection: 'administration_catalog_items',
    model: 'AdministrationCatalogItemModel',
    kind: 'master',
    options: '{}',
  },
  {
    file: 'catalog/item-categories/item-category.repository.ts',
    collection: 'administration_item_categories',
    model: 'AdministrationItemCategoryModel',
    kind: 'master',
    options: '{}',
  },
  {
    file: 'catalog/items/item.repository.ts',
    collection: 'administration_items',
    model: 'AdministrationItemModel',
    kind: 'master',
    options: '{}',
  },
  {
    file: 'procurement/suppliers/supplier.repository.ts',
    collection: 'administration_suppliers',
    model: 'AdministrationSupplierModel',
    kind: 'master',
    options: '{}',
  },
  {
    file: 'procurement/procurement-policy/procurement-policy.repository.ts',
    collection: 'administration_procurement_policies',
    model: 'AdministrationProcurementPolicyModel',
    kind: 'master',
    options: '{}',
  },
  {
    file: 'procurement/purchase-requests/purchase-request.repository.ts',
    collection: 'administration_purchase_requests',
    model: 'AdministrationPurchaseRequestModel',
    kind: 'document',
    options:
      "{ branchField: 'branchId', departmentField: 'departmentId', ownerUserField: 'requesterUserId', }",
  },
  {
    file: 'procurement/rfqs/rfq.repository.ts',
    collection: 'administration_rfqs',
    model: 'AdministrationRfqModel',
    kind: 'branchDocument',
    options: "{ branchField: 'branchId' }",
  },
  {
    file: 'procurement/quotations/quotation.repository.ts',
    collection: 'administration_quotations',
    model: 'AdministrationQuotationModel',
    kind: 'child',
    options: "{ branchField: 'branchId' }",
  },
  {
    file: 'procurement/purchase-orders/purchase-order.repository.ts',
    collection: 'administration_purchase_orders',
    model: 'AdministrationPurchaseOrderModel',
    kind: 'branchDocument',
    options: "{ branchField: 'branchId' }",
  },
  {
    file: 'warehouses/goods-receipts/goods-receipt.repository.ts',
    collection: 'administration_goods_receipts',
    model: 'AdministrationGoodsReceiptModel',
    kind: 'branchDocument',
    options: "{ branchField: 'branchId' }",
  },
  {
    file: 'warehouses/opening-balances/opening-balance.repository.ts',
    collection: 'administration_opening_balances',
    model: 'AdministrationOpeningBalanceModel',
    kind: 'branchDocument',
    options: "{ branchField: 'branchId' }",
  },
  {
    file: 'warehouses/stock-adjustments/stock-adjustment.repository.ts',
    collection: 'administration_stock_adjustments',
    model: 'AdministrationStockAdjustmentModel',
    kind: 'branchDocument',
    options: "{ branchField: 'branchId' }",
  },
  {
    file: 'warehouses/stock/stock-movement.repository.ts',
    collection: 'administration_stock_movements',
    model: 'AdministrationStockMovementModel',
    kind: 'ledger',
    options: "{ branchField: 'branchId' }",
  },
  {
    file: 'warehouses/supplier-returns/supplier-return.repository.ts',
    collection: 'administration_supplier_returns',
    model: 'AdministrationSupplierReturnModel',
    kind: 'branchDocument',
    options: "{ branchField: 'branchId' }",
  },
  {
    file: 'warehouses/material-requests/material-request.repository.ts',
    collection: 'administration_material_requests',
    model: 'AdministrationMaterialRequestModel',
    kind: 'document',
    options:
      "{ branchField: 'branchId', departmentField: 'departmentId', ownerUserField: 'requesterUserId', }",
  },
  {
    file: 'warehouses/stock-issues/stock-issue.repository.ts',
    collection: 'administration_stock_issues',
    model: 'AdministrationStockIssueModel',
    kind: 'branchDocument',
    options: "{ branchField: 'branchId' }",
  },
  {
    file: 'warehouses/stock-returns/stock-return.repository.ts',
    collection: 'administration_stock_returns',
    model: 'AdministrationStockReturnModel',
    kind: 'branchDocument',
    options: "{ branchField: 'branchId' }",
  },
  {
    file: 'warehouses/warehouses/warehouse.repository.ts',
    collection: 'administration_warehouses',
    model: 'AdministrationWarehouseModel',
    kind: 'branch',
    options: "{ branchField: 'branchId' }",
  },
] as const;

/**
 * §7.7: every model that stamps `departmentId` either declares it as a scope axis or is listed
 * here as reference-only, with its reason. None declared it in Phase 1; the purchase request does
 * (P2.2) and so does the material request (P6.1), and their requester's snapshot carries one more,
 * reference-only.
 */
const REFERENCE_ONLY_DEPARTMENTS = [
  {
    model: 'warehouses/warehouses/warehouse.model.ts',
    why: 'the owning department of a store grants nothing while OD-10 keeps it reference-only (i)',
  },
  {
    model: 'procurement/purchase-orders/purchase-order.model.ts',
    why: 'the unit of its approval chain, never of a read: one department buys for all (P3Q-2)',
  },
  {
    model: 'warehouses/stock-adjustments/stock-adjustment.model.ts',
    why: 'the unit of its approval chain, its store’s own, never of a read (OD-10 A)',
  },
  {
    model: 'warehouses/stock-issues/stock-issue.model.ts',
    why: 'the department that asked, by which its register is filtered: its readers are its store’s (P6 plan §9.3)',
  },
  {
    model: 'warehouses/stock-returns/stock-return.model.ts',
    why: 'the department its issue was for, copied from it: its readers are its store’s (P6 plan §9.3)',
  },
] as const;

/** §7.1: the models whose `departmentId` is a scope axis, with its reason. */
const DEPARTMENT_AXES = [
  {
    model: 'procurement/purchase-requests/purchase-request.model.ts',
    why: 'a request is filed on its requester’s department copy, and a department reader reads that copy',
  },
  {
    model: 'warehouses/material-requests/material-request.model.ts',
    why: 'filed as a purchase request is, for it walks the same road (P6 plan §9.3)',
  },
] as const;

/** Every non-spec source file of the module, relative to its folder. */
const sources = (dir = HERE, out: string[] = []): string[] => {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) sources(full, out);
    else if (entry.name.endsWith('.ts') && !entry.name.endsWith('.spec.ts')) {
      out.push(relative(HERE, full));
    }
  }
  return out;
};

const repositories = (): string[] => sources().filter((file) => file.endsWith('.repository.ts'));

const read = (file: string): string => readFileSync(join(HERE, file), 'utf8');

/** Whether a model stores a department: spelled in it, or in a request's requester (P6.0). */
const stampsDepartment = (model: string): boolean =>
  /departmentId:|\brequesterSnap\(/.test(read(model));

/** The `super(Model, options); // reason` line of a repository, its parts named. */
const superCall = (source: string) => {
  const match = /super\((\w+),\s*(\{[^}]*\})\);[ \t]*\/\/[ \t]*(\S[^\n]*)/.exec(source);
  return match === null
    ? null
    : {
        model: match[1] ?? '',
        options: (match[2] ?? '').replace(/\s+/g, ' '),
        reason: match[3] ?? '',
      };
};

describe('every repository of the module is listed here, with its scope', () => {
  it('finds the repositories at all — a scan that matched nothing would pass', () => {
    expect(repositories().length).toBeGreaterThan(0);
  });

  it('lists exactly the repositories the module has', () => {
    expect(repositories().sort()).toEqual(REPOSITORIES.map((row) => row.file).sort());
  });

  it.each(REPOSITORIES)('$file declares §7.1’s options, with a reason', (row) => {
    const declared = superCall(read(row.file));
    expect(declared, 'super(Model, options); // reason — all on one line').not.toBeNull();
    expect(declared?.model).toBe(row.model);
    expect(declared?.options).toBe(row.options);
    expect(declared?.reason.length ?? 0, 'the comment says why').toBeGreaterThan(10);
  });

  it.each(REPOSITORIES)('$file wraps the model that writes $collection', (row) => {
    const modelFile = row.file.replace('.repository.ts', '.model.ts');
    expect(read(modelFile)).toMatch(new RegExp(`'${row.collection}',?\\s*\\)`));
  });
});

describe('master data is read whole (§7.1)', () => {
  const master = REPOSITORIES.filter((row) => row.kind === 'master');

  it('declares no scope at all', () => {
    for (const row of master) expect(row.options, row.file).toBe('{}');
  });

  it.each(master)('$file narrows by no scope field', (row) => {
    const source = read(row.file);
    for (const option of [
      'branchField',
      'departmentField',
      'sectionField',
      'ownerUserField',
      'hasAssignees',
    ]) {
      expect(source, option).not.toContain(option);
    }
  });

  it.each(master)('$file is never read under a caller’s scope selector', (row) => {
    // A selector on an unscoped repository narrows nothing for branch scope, and for `own` it
    // would read only the rows the caller created — not "the register".
    const service = read(row.file.replace('.repository.ts', '.service.ts'));
    expect(service).not.toContain('scopeSelector(');
  });
});

describe('branch records are read fail-closed (§7.2)', () => {
  const branch = REPOSITORIES.filter((row) => row.kind === 'branch');

  it('there is one in Phase 1 — the warehouses', () => {
    expect(branch.map((row) => row.collection)).toEqual(['administration_warehouses']);
  });

  it.each(branch)('$file answers every scoped read with the shared rule', (row) => {
    const source = read(row.file);
    expect(source).toContain('protected override scopeFilter(');
    expect(source).toContain('return branchScopeMatch(selector)');
    // The rule is the shared one (PC-12), never ATM's copy or one of the module's own.
    expect(source).toContain(
      "import { branchScopeMatch } from '../../../../shared/base/branch-scope';",
    );
    expect(source).not.toMatch(/modules\/atm|orgScopeMatch\(/);
  });

  it.each(branch)('$file narrows by nothing but the branch', (row) => {
    const source = read(row.file);
    for (const option of ['departmentField', 'sectionField', 'ownerUserField', 'hasAssignees']) {
      expect(source, option).not.toContain(option);
    }
  });

  it.each(branch)('$file is read only under a selector for the key the act needs', (row) => {
    const service = read(row.file.replace('.repository.ts', '.service.ts'));
    // Every scoped read and the edit's write name the key's own selector, never a widest one.
    expect(service).not.toContain('widestScopeSelector');
    expect(service).toMatch(/repository\.findById\(id, scopeSelector\(ctx, VIEW\)\)/);
    expect(service).toMatch(
      /const scope = scopeSelector\(ctx, EDIT\);\s*const before = await repository\.findById\(id, scope\);/,
    );
    expect(service).toMatch(/version: input\.version,\s*scope,/);
    // The list's browser branch only narrows, inside that reach.
    expect(service).toContain('narrowToBranch(scope, branchId)');
    // Writes ask the key's reach over the branch: the body's on a create, the row's on an edit.
    expect(service).toContain('keyReachesBranch(ctx, CREATE, branchId)');
    expect(service).toContain('keyReachesBranch(ctx, EDIT, branchId)');
  });

  it.each(branch)('$file writes its branch once, at the create, and never on an edit', (row) => {
    const service = read(row.file.replace('.repository.ts', '.service.ts'));
    const update = service.slice(service.indexOf('  async update('));
    expect(update.length, 'the scan found the edit').toBeGreaterThan(100);
    expect(update.slice(0, update.indexOf('\n  }\n'))).not.toMatch(/set\.branchId|branchId: new/);
    expect(service.match(/branchId: new Types\.ObjectId\(branchId\)/g)).toHaveLength(1);
  });
});

describe('the stock ledger (P5 plan §6.1, §7.1)', () => {
  const [ledger, ...others] = REPOSITORIES.filter((row) => row.kind === 'ledger');

  it('is one, and no key writes it: its service only reads, each list, each file and each card under the key its route asks', () => {
    expect(others).toEqual([]);
    // The posting alone writes it (`stock-guards.spec.ts`), called by the documents.
    const service = read('warehouses/stock/stock.service.ts');
    expect(service).toContain("const VIEW = 'administrationStock.view';");
    expect(service).toContain("const EXPORT = 'administrationStock.export';");
    expect([...service.matchAll(/scopeSelector\(([^)]*)\)/g)].map(([, asked]) => asked)).toEqual([
      'ctx, VIEW',
      'ctx, EXPORT',
      'ctx, VIEW',
      'ctx, EXPORT',
      // A card is one read for the screen and for its file, so the route hands it the key it asked.
      'ctx, key',
      'ctx, key',
    ]);
    // The store that a card is asked of is judged by that key too, before anything of it is read.
    expect(service).toContain('!findsBranchOf(ctx, key)(store.branchId)');
    expect(service.match(/key: typeof VIEW \| typeof EXPORT,/g)).toHaveLength(3);
  });

  it('is read for a person in two files, each read of the lists under the scope it is handed (P5.2)', () => {
    // The balances have no repository to answer a scope for them, so each read says it itself.
    const reads = read('warehouses/stock/stock-reads.ts');
    const exported = [
      ...reads.matchAll(
        /export const (\w+) = [\s\S]*?\n(?:\};| {2}[^\n]*;| {2}\}\);|\): [^\n]*;)\n/g,
      ),
    ];
    expect(exported.map(([, name]) => name)).toEqual([
      'listStockBalances',
      'stockBalancesToExport',
      'listStockMovements',
      'stockMovementsToExport',
      'stockMovementTotals',
    ]);
    for (const [body, name] of exported) expect(body, name).toContain('scope: ScopeSelector');
    // First of the balances' stages, before any join, for the list, its file and what the file names; and
    // the ledger's own rule for its three reads.
    expect(reads).toMatch(/return \[\s*\{\s*\$match: \{\s*\$and: \[\s*branchScopeMatch\(scope\),/);
    expect(reads.match(/\.aggregate</g)).toHaveLength(3);
    expect(reads.match(/^ +\.\.\.balanceStages\(filters, scope\),$/gm)).toHaveLength(1);
    expect(reads).toContain('const found = balanceStages(filters, scope);');
    expect(reads.match(/\.aggregate<\w+>\(\[\s*\.\.\.found,/g)).toHaveLength(2);
    expect(reads.match(/movements\.(\w+)\(/g)).toEqual([
      'movements.list(',
      'movements.toExport(',
      'movements.totalsByKind(',
    ]);
    expect(reads).toMatch(/sortableFields: \['at'\],\s*scope,\s*\}\)/);
    expect(reads).toContain('movements.toExport(movementFilter(filters), scope)');
    expect(reads).toContain('movements.totalsByKind(movementFilter(filters), scope)');
  });

  it('…and each read of the cards too, through the ledger’s own rule (P5.10)', () => {
    const cards = read('warehouses/stock/stock-cards.ts');
    // Whatever it exports that answers later is a read; the fold and the page are not.
    const reading = cards
      .split('\nexport const ')
      .slice(1)
      .filter((one) => one.slice(0, one.indexOf('=>')).includes('): Promise<'));
    expect(reading.map((one) => one.slice(0, one.indexOf(' =')))).toEqual([
      'itemCardOpening',
      'itemCardRows',
      'listWarehouseCard',
    ]);
    for (const one of reading) {
      expect(one.slice(0, one.indexOf('): Promise<')), one).toContain('scope: ScopeSelector');
    }
    expect(cards.match(/movements\.(\w+)\(/g)).toEqual([
      'movements.netQty(',
      'movements.forCard(',
      'movements.sumsByItem(',
    ]);
    const repository = read(ledger?.file ?? '');
    const methods = repository.slice(
      repository.indexOf('  async netQty('),
      repository.indexOf('  async insertLegs('),
    );
    // Two sums and one list, and nothing of the ledger is met before the reader's reach is.
    expect(methods.match(/this\.model\s*\./g)).toHaveLength(4);
    expect(methods.match(/\{ \$match: this\.baseFilter\(scope, filter\) \}/g)).toHaveLength(2);
    expect(methods.match(/\.find\(this\.baseFilter\(scope, filter\)\)/g)).toHaveLength(1);
    expect(methods.match(/\[\s*\.\.\.found,/g)).toHaveLength(2);
  });

  it('answers every scoped read with the shared fail-closed rule, and narrows by nothing else', () => {
    const source = read(ledger?.file ?? '');
    expect(source).toContain('protected override scopeFilter(');
    expect(source).toContain('return branchScopeMatch(selector)');
    expect(source).toContain(
      "import { branchScopeMatch } from '../../../../shared/base/branch-scope';",
    );
    for (const option of ['departmentField', 'sectionField', 'ownerUserField', 'hasAssignees']) {
      expect(source, option).not.toContain(option);
    }
  });
});

describe('the integrity report is of the whole company (P5 plan §7.15)', () => {
  const REPORT = 'reports/stock-integrity.ts';
  /** What the ledger and the documents answer it, each with no reader's scope: its door, then its names. */
  const ANSWERS = [
    ['warehouses/stock', ['booksOfBalances', 'booksOfMovements', 'documentsThatMoved', 'legsOf']],
    ['warehouses/goods-receipts', ['acceptedOfOrders', 'postedReceiptLines', 'returnedCounters']],
    [
      'warehouses/supplier-returns',
      ['givenBackOfOrders', 'postedReturnLines', 'returnedOfReceipts'],
    ],
    ['warehouses/opening-balances', ['postedOpeningLines']],
    ['warehouses/stock-adjustments', ['postedAdjustmentLines']],
    [
      'warehouses/stock-issues',
      ['issuedOfRequests', 'postedStockIssueLines', 'returnedOfIssueCounters'],
    ],
    ['warehouses/stock-returns', ['postedStockReturnLines', 'returnedOfIssues']],
    [
      'warehouses/material-requests',
      ['approvedMaterialRequests', 'issuedCounters', 'materialRequestsLeftOpen'],
    ],
    ['procurement/purchase-orders', ['heldOfRequests', 'receivedCounters']],
    ['procurement/purchase-requests', ['approvedRequests', 'orderedCounters', 'requestsLeftOpen']],
  ] as const;

  it('what each feature answers it with no scope is asked by the report alone', () => {
    const files = sources().map((file) => ({ file, source: read(file) }));
    for (const [feature, names] of ANSWERS) {
      for (const name of names) {
        const named = new RegExp(`\\b${name}`);
        const naming = files.flatMap(({ file, source }) => (named.test(source) ? [file] : []));
        expect(
          naming.filter((file) => !file.startsWith(`${feature}/`)),
          name,
        ).toEqual([REPORT]);
        expect(naming, name).toContain(`${feature}/index.ts`);
      }
    }
    // Nor does a repository's own read for it serve anything else of its feature.
    const reading = files.flatMap(({ file, source }) =>
      source.includes('.forReport(') ? [file] : [],
    );
    expect(reading.sort()).toEqual([
      'procurement/purchase-orders/purchase-order-reports.ts',
      'procurement/purchase-requests/purchase-request-reports.ts',
      'warehouses/goods-receipts/goods-receipt-reports.ts',
      'warehouses/material-requests/material-request-reports.ts',
      'warehouses/opening-balances/opening-balance-reports.ts',
      'warehouses/stock-adjustments/stock-adjustment-reports.ts',
      'warehouses/stock-issues/stock-issue-reports.ts',
      'warehouses/stock-returns/stock-return-reports.ts',
      'warehouses/supplier-returns/supplier-return-reports.ts',
    ]);
  });

  it('a person reaches it by one door, which asks for the key at the company’s level before it reads', () => {
    const report = read(REPORT);
    const door = report.slice(report.indexOf('export const stockIntegrityFor = '));
    expect(door).toMatch(
      /=> \{\s*assertOrganizationScope\(ctx, 'administrationStock\.view', '[^']+'\);\s*return administrationStockIntegrity\(query\);\s*\};\s*$/,
    );
    const callers = (name: string) =>
      sources().filter((file) => file !== REPORT && read(file).includes(name));
    expect(callers('stockIntegrityFor')).toEqual(['reports/report.controller.ts']);
    // The one with no caller is for the integration files, by the index, and no route takes it.
    expect(callers('administrationStockIntegrity')).toEqual(['reports/index.ts']);
  });

  it('it writes nothing, not even that it was read', () => {
    for (const file of [REPORT, 'reports/stock-integrity-rules.ts', 'shared/report-read.ts']) {
      expect(read(file), file).not.toMatch(
        /auditService|publish|\.create\(|\.save\(|\.(update|insert|delete|replace)\w*\(|findOneAnd|bulkWrite|\$(merge|out)\b/,
      );
    }
  });
});

describe('documents of a department copy (§7.1, §7.3; P2.2)', () => {
  const documents = REPOSITORIES.filter((row) => row.kind === 'document');
  /**
   * How each finds a requester's own draft for its edit and its submission: under that act's key, which must
   * then cover its department. A purchase request asks it in each act, a material request in one place.
   */
  const OWN_DRAFT: Record<string, { finds: RegExp; covers: string[] }> = {
    administration_purchase_requests: {
      finds:
        /const scope = scopeSelector\(ctx, EDIT\);\s*const before = await repository\.findById\(id, scope\);/,
      covers: [
        'keyCoversUnit(ctx, EDIT, String(before.branchId), String(before.departmentId))',
        'keyCoversUnit(ctx, CREATE, String(before.branchId), String(before.departmentId))',
      ],
    },
    administration_material_requests: {
      finds:
        /const scope = scopeSelector\(ctx, key\);\s*const before = await repository\.findById\(id, scope\);/,
      covers: [
        'keyCoversUnit(ctx, key, String(before.branchId), String(before.departmentId))',
        'this.ownDraft(EDIT, id, input, ctx)',
        'this.ownDraft(CREATE, id, input, ctx)',
      ],
    },
  };
  /** Where each asks its `.create` key of the place it files in: a material request beside its stores. */
  const FILED_BY: Record<string, string> = {
    administration_purchase_requests: 'procurement/purchase-requests/purchase-request.service.ts',
    administration_material_requests: 'warehouses/material-requests/material-request-warehouses.ts',
  };

  it('there are two — what a department asks to buy, and what it asks a store for', () => {
    expect(documents.map((row) => row.collection)).toEqual([
      'administration_purchase_requests',
      'administration_material_requests',
    ]);
  });

  it.each(documents)(
    '$file reads a section grant as own, and every other scope as the base does',
    (row) => {
      const source = read(row.file);
      expect(source).toContain('protected override scopeFilter(');
      expect(source).toMatch(
        /if \(selector\?\.scope === 'section'\) return super\.scopeFilter\(\{ \.\.\.selector, scope: 'own' \}\);\s*return super\.scopeFilter\(selector\);/,
      );
      // Not the branch rule: a department copy reads its copy, not its whole branch, and `own` reads
      // the caller's own requests (§7.3).
      expect(source).not.toContain('branchScopeMatch');
    },
  );

  it.each(documents)('$file is read only under a selector for the key the act needs', (row) => {
    const service = read(row.file.replace('.repository.ts', '.service.ts'));
    expect(service).not.toContain('widestScopeSelector');
    // The register under `.view`; the record under each held key in turn; the edit under `.edit`.
    expect(service).toMatch(/const scope = scopeSelector\(ctx, VIEW\);/);
    expect(service).toMatch(
      /for \(const key of \[VIEW, APPROVE\]\) \{\s*if \(!hasPermission\(ctx, key\)\) continue;\s*const doc = await repository\.findById\(id, scopeSelector\(ctx, key\)\);/,
    );
    const { finds, covers } = OWN_DRAFT[row.collection] ?? { finds: /^$/, covers: [] };
    expect(service).toMatch(finds);
    expect(service).toMatch(/version: input\.version,\s*scope,/);
    // Writes ask the key's coverage of the request's Unit — its branch AND its department copy.
    expect(read(FILED_BY[row.collection] ?? '')).toContain(
      'keyCoversUnit(ctx, CREATE, branchId, copyId)',
    );
    for (const asked of covers) expect(service).toContain(asked);
  });

  it.each(documents)('$file writes its branch and department once, at the create', (row) => {
    const service = read(row.file.replace('.repository.ts', '.service.ts'));
    const update = service.slice(service.indexOf('  async update('));
    const body = update.slice(0, update.indexOf('\n  }\n'));
    expect(body.length, 'the scan found the edit').toBeGreaterThan(100);
    expect(body).not.toMatch(
      /set\.(branchId|departmentId|requesterUserId)|branchId: new|departmentId: new Types/,
    );
  });
});

describe('a branch’s documents (P3 plan §6.7; design §7.2)', () => {
  const RFQ = 'procurement/rfqs/rfq.repository.ts';
  const ORDER = 'procurement/purchase-orders/purchase-order.repository.ts';
  const ADJUSTMENT = 'warehouses/stock-adjustments/stock-adjustment.repository.ts';
  const OPENING = 'warehouses/opening-balances/opening-balance.repository.ts';
  const RECEIPT = 'warehouses/goods-receipts/goods-receipt.repository.ts';
  const RETURN = 'warehouses/supplier-returns/supplier-return.repository.ts';
  const ISSUE = 'warehouses/stock-issues/stock-issue.repository.ts';
  const HANDED_BACK = 'warehouses/stock-returns/stock-return.repository.ts';
  /**
   * How a document's create and its acts are authorized (P5 plan §12.3): by their key's reach over the
   * branch, or by a key that counts at the company's level alone, where it reaches every branch.
   */
  const REACH = {
    createKey: 'CREATE',
    create: 'if (!keyReachesBranch(ctx, CREATE, branchId)) {',
    act: 'if (!keyReachesBranch(ctx, key, String(before.branchId))) {',
  } as const;
  const COMPANY = {
    createKey: 'OPEN',
    create: 'assertAdministrationOrgAuthority(ctx, OPEN);',
    act: 'assertAdministrationOrgAuthority(ctx, key);',
  } as const;
  /**
   * What each document's service does, in its order: how it is authorized, its loads by id with the
   * selector of each, the key of each act that writes one it loaded, how many of its writes move a
   * status, and, of a document on a chain, how many acts load it through the shared door (P6.0).
   */
  const ACTS = {
    // The reads' under `.view`, the comparison's file under the export key (P3.7); then what an act
    // loads, and what a missed write reads again, under the key the act names — the edit key's, from
    // P3.3 the create key's too, for the issue, and from P3.6 the award's.
    [RFQ]: {
      authorized: REACH,
      loads: [
        'id, scopeSelector(ctx, VIEW)',
        'id, scopeSelector(ctx, EXPORT)',
        'id, scope',
        'id, scope',
      ],
      acts: ['EDIT', 'CREATE', 'EDIT', 'AWARD', 'EDIT'],
      // The award's and the cancel's run in the transaction that settles the quotations too (P3.4,
      // P3.6).
      moves: 3,
    },
    // The record under each key that reads one, and the draft whose award its editor reads (P4.4);
    // from P4.5a what a decision or a return is asked of, under `.approve`, then the override's. The one
    // read by its id alone tells management's page whom to send a note to, and its answer never reaches
    // the caller (P4.8).
    [ORDER]: {
      authorized: REACH,
      loads: [
        'id, scopeSelector(ctx, key)',
        'id',
        'purchaseOrderId, scopeSelector(ctx, EDIT)',
        'id, scope',
        'id, scope',
        'id, scope',
      ],
      decided: 2,
      // A submission reads its order again when it lost to another act (P4.5b); after the cancel, the
      // short-close (P5.5) and the cancel of what is left (P4.7).
      acts: ['EDIT', 'CREATE', 'CREATE', 'ISSUE', 'CLOSE', 'CLOSE', 'CLOSE'],
      moves: 3,
    },
    // The record under `.view`, then `.approve`; its form under `.view` alone (P5.9); what a decision or a
    // return is asked of under `.approve`, then the override's; and its edit, its submission and its cancel
    // under the one key that wrote it (P5 plan §7.3). The one read by its id alone tells management's page
    // whom to send a note to, and its answer never reaches the caller (P5.11a).
    [ADJUSTMENT]: {
      authorized: REACH,
      loads: [
        'id, scopeSelector(ctx, key)',
        'id',
        'id, scopeSelector(ctx, VIEW)',
        'id, scope',
        'id, scope',
      ],
      // Its decision asks a second time when its posting was refused (P5.3b).
      decided: 3,
      acts: ['CREATE', 'CREATE', 'CREATE'],
      // The submission's runs in the transaction that takes its number (P5.3b).
      moves: 2,
    },
    // The record under `.view` alone; its edit, its posting and its cancel under the one key that wrote
    // it (P5 plan §7.2).
    [OPENING]: {
      authorized: COMPANY,
      loads: ['id, scopeSelector(ctx, VIEW)', 'id, scope', 'id, scope'],
      acts: ['OPEN', 'OPEN', 'OPEN'],
      // The posting's runs in the transaction that moves its stock.
      moves: 2,
    },
    // The record under `.view` alone; its edit, its posting and its cancel under the one key that wrote it,
    // in its store's branch (P5 plan §7.2; OD-10 A).
    [RECEIPT]: {
      authorized: REACH,
      loads: ['id, scopeSelector(ctx, VIEW)', 'id, scope', 'id, scope'],
      acts: ['CREATE', 'CREATE', 'CREATE'],
      // The posting's runs in the transaction that moves its order and its stock (P5.8).
      moves: 2,
    },
    // A return's, the same, and its posting: its receipt it loads through the receipts' index (P5.7). A
    // posting that its lines or its receipt refuse loads it again first, to tell its own status before.
    [RETURN]: {
      authorized: REACH,
      loads: ['id, scopeSelector(ctx, VIEW)', 'id, scope', 'id, scope'],
      acts: ['CREATE', 'CREATE', 'CREATE', 'CREATE'],
      // The posting's runs in the transaction that moves its receipt, its order and its stock (P5.7b).
      moves: 2,
    },
    // An issue's, the same: its request it loads through the requests' index (P6.3). An edit that its request
    // refuses, and a posting that its request, its recipient or its store does, load the draft again, to say
    // first that it has ended.
    [ISSUE]: {
      authorized: REACH,
      loads: ['id, scopeSelector(ctx, VIEW)', 'id, scope', 'id, scope'],
      acts: ['CREATE', 'CREATE', 'CREATE'],
      // The posting's runs in the transaction that moves its request and its stock (P6.5a).
      moves: 2,
    },
    // A stock return's: its issue it loads through the issues' index (P6.4a). An edit or a posting that its
    // lines or its issue refuse loads the draft again, to say first that it no longer stands.
    [HANDED_BACK]: {
      authorized: REACH,
      loads: ['id, scopeSelector(ctx, VIEW)', 'id, scope', 'id, scope'],
      acts: ['CREATE', 'CREATE', 'CREATE'],
      // The posting's runs in the transaction that moves its issue and its stock (P6.4b).
      moves: 2,
    },
  } as const;
  const documents = REPOSITORIES.filter((row) => row.kind === 'branchDocument');

  it('there are eight — the purchase order, the stock adjustment, the stock issue and the stock return, and the RFQ, the opening balance, the goods receipt and the supplier return, which store no department', () => {
    expect(documents.map((row) => row.collection)).toEqual([
      'administration_rfqs',
      'administration_purchase_orders',
      'administration_goods_receipts',
      'administration_opening_balances',
      'administration_stock_adjustments',
      'administration_supplier_returns',
      'administration_stock_issues',
      'administration_stock_returns',
    ]);
    for (const file of [RFQ, OPENING, RECEIPT, RETURN]) {
      expect(stampsDepartment(file.replace('.repository.ts', '.model.ts')), file).toBe(false);
    }
  });

  it.each(documents)('$file answers every scoped read with the shared fail-closed rule', (row) => {
    const source = read(row.file);
    expect(source).toContain('protected override scopeFilter(');
    expect(source).toContain('return branchScopeMatch(selector)');
    expect(source).toContain(
      "import { branchScopeMatch } from '../../../../shared/base/branch-scope';",
    );
    for (const option of ['departmentField', 'sectionField', 'ownerUserField', 'hasAssignees']) {
      expect(source, option).not.toContain(option);
    }
  });

  it.each(documents)(
    '$file is loaded under the act’s own key, and written within its reach',
    (row) => {
      const service = read(row.file.replace('.repository.ts', '.service.ts'));
      const expected = ACTS[row.file];
      expect(service).not.toContain('widestScopeSelector');
      const loads = [...service.matchAll(/repository\.findById\(([^;]*)\);/g)].map((m) => m[1]);
      expect(loads).toEqual(expected.loads);
      // What a decision or a return is asked of, under `.approve`, then the override's.
      const decided = 'decided' in expected ? expected.decided : 0;
      const doors =
        service.match(/find: \(id, scope\) => repository\.findById\(id, scope\),/g) ?? [];
      expect(service.match(/loadOnChain\(ON_CHAIN, id, input, ctx\)/g) ?? []).toHaveLength(decided);
      expect(doors).toHaveLength(decided === 0 ? 0 : 1);
      expect(service).toMatch(
        /const scope = scopeSelector\(ctx, key\);\s*const before = await repository\.findById\(id, scope\);/,
      );
      const acts = [...service.matchAll(/this\.loadFor\((\w+), /g)].map((m) => m[1]);
      expect(acts).toEqual(expected.acts);
      expect(service).toContain('scope: scopeSelector(ctx, VIEW),');
      // Every write asks what its key reaches, and carries its version and its scope.
      const { createKey, create, act } = expected.authorized;
      expect(service).toContain(create);
      expect(service).toContain(act);
      const writes = [...service.matchAll(/repository\.updateById\([\s\S]*?\);/g)].map((m) => m[0]);
      expect(writes.length).toBeGreaterThan(0);
      for (const write of writes) expect(write).toMatch(/version: input\.version,\s*scope\b/);
      const moves = [...service.matchAll(/repository\.moveStatus\([\s\S]*?\n {4,8}\)[;,]/g)].map(
        (m) => m[0],
      );
      expect(moves).toHaveLength(expected.moves);
      for (const move of moves) {
        expect(move).toMatch(
          /version: input\.version[\s\S]*ctx\.userId,\s*scope,\s*(session,\s*)?\)[;,]$/,
        );
      }
      // The create files under the top bar's choice, or not at all.
      expect(service).toContain(
        `narrowToBranch(scopeSelector(ctx, ${createKey}), branchId, 'branchId');`,
      );
    },
  );

  it('an RFQ’s signed copy and its touch-writes are held to the act’s scope too', () => {
    // The signed copy's link is the files' own, loaded under the award's key (P3.6).
    const files = read(RFQ.replace('.repository.ts', '-files.ts'));
    expect(files).toContain('const { rfq, scope } = await rfqUnder(ctx, AWARD, id);');
    expect(files).toContain('repository.linkSignedCopy(String(rfq._id), read, link, by, scope)');
    // The touch-write of a quotation's act (P3 plan §4.2).
    const service = read(RFQ.replace('.repository.ts', '.service.ts'));
    const touches = [...service.matchAll(/repository\.touch\(([^;]*?)\)\)/g)].map((m) => m[1]);
    expect(touches).toHaveLength(3);
    for (const touch of touches) expect(touch).toMatch(/^id, .+, scope, session$/);
    // Of what an order cites, the one without a scope (P4 plan §7.8).
    const reader = read('procurement/rfqs/rfq-award-reader.ts');
    expect(reader).toContain('repository.touch(rfqId, [AWARDED], undefined, session)');
  });

  it('an order’s print and its signed copy are held to the act’s scope too (P4.6)', () => {
    const service = read(ORDER.replace('.repository.ts', '.service.ts'));
    expect(service).toContain('const { before, scope } = await this.reached(PRINT, id, ctx);');
    expect(service).toContain('await repository.recordPrint(id, new Date(), scope);');
    expect(read(ORDER)).toMatch(/async recordPrint\([\s\S]*?this\.baseFilter\(scope, \{/);
    const files = read(ORDER.replace('.repository.ts', '-files.ts'));
    expect(files).toContain('await service.loadFor(ISSUE, STARTS_FROM[act], id, input, ctx);');
    expect(files).toContain('repository.linkSignedCopy(String(order._id), read, link, by, scope)');
    // What Files asks: a read is the record's own, and a write the key's over the branch.
    expect(files).toContain('(await service.readable(entityId, ctx)) !== null');
    expect(files).toContain('repository.findById(entityId, scopeSelector(ctx, ISSUE))');
    expect(files).toContain('keyReachesBranch(ctx, ISSUE, String(order.branchId))');
  });

  it('an adjustment’s evidence is held to the act’s scope too (P5.3a)', () => {
    const files = read(ADJUSTMENT.replace('.repository.ts', '-files.ts'));
    expect(files).toContain('await service.loadFor(CREATE, ADJ_CONTENT_EDITABLE, id, {}, ctx);');
    for (const link of [
      'pushAttachment(id, version, entry',
      'pullAttachment(id, version, attachmentId',
    ]) {
      expect(files).toContain(`repository.${link}, by, scope)`);
    }
    expect(files).toContain('repository.findById(id, scope)');
    // What Files asks: a read is the record's own, and a write the key's over the branch.
    expect(files).toContain('(await service.readable(entityId, ctx)) !== null');
    expect(files).toContain('repository.findById(entityId, scopeSelector(ctx, CREATE))');
    expect(files).toContain('keyReachesBranch(ctx, CREATE, String(doc.branchId))');
    // The edit keeps the store, its branch and its department for good.
    const service = read(ADJUSTMENT.replace('.repository.ts', '.service.ts'));
    const update = service.slice(service.indexOf('  async update('));
    const body = update.slice(0, update.indexOf('\n  }\n'));
    expect(body.length, 'the scan found the edit').toBeGreaterThan(100);
    expect(body).not.toMatch(
      /\b(?:warehouseId|branchId|departmentId):|set\.(?:warehouse|branch|dep)/,
    );
  });

  it('an opening’s evidence is held to the act’s scope too, and its key to the company’s level (P5.4)', () => {
    const files = read(OPENING.replace('.repository.ts', '-files.ts'));
    expect(files).toContain('await service.loadFor(OPEN, POSTING_CONTENT_EDITABLE, id, {}, ctx);');
    for (const link of [
      'pushAttachment(id, version, entry',
      'pullAttachment(id, version, attachmentId',
    ]) {
      expect(files).toContain(`repository.${link}, by, scope)`);
    }
    expect(files).toContain('repository.findById(id, scope)');
    // What Files asks: a read is the record's own, and a write the key's for the whole company.
    expect(files).toContain('(await service.readable(entityId, ctx)) !== null');
    expect(files).toMatch(
      /if \(scopeOf\(ctx, OPEN\) !== 'organization'\) return false;\s*const doc = await repository\.findById\(entityId, scopeSelector\(ctx, OPEN\)\);/,
    );
  });

  it('a receipt’s papers are held to the act’s scope too, and an edit keeps its order, its store and its branch (P5.6)', () => {
    const files = read(RECEIPT.replace('.repository.ts', '-files.ts'));
    expect(files).toMatch(
      /await service\.loadFor\(\s*CREATE,\s*POSTING_CONTENT_EDITABLE,\s*id,\s*\{\},\s*ctx,\s*\)/,
    );
    for (const link of [
      'pushAttachment(id, version, entry',
      'pullAttachment(id, version, attachmentId',
    ]) {
      expect(files).toContain(`repository.${link}, by, scope)`);
    }
    expect(files).toContain('repository.findById(id, scope)');
    // What Files asks: a read is the record's own, and a write the key's over the branch.
    expect(files).toContain('(await service.readable(entityId, ctx)) !== null');
    expect(files).toContain('repository.findById(entityId, scopeSelector(ctx, CREATE))');
    expect(files).toContain('keyReachesBranch(ctx, CREATE, String(doc.branchId))');
    const service = read(RECEIPT.replace('.repository.ts', '.service.ts'));
    const update = service.slice(service.indexOf('  async update('));
    const body = update.slice(0, update.indexOf('\n  }\n'));
    expect(body.length, 'the scan found the edit').toBeGreaterThan(100);
    expect(body).not.toMatch(
      /\b(?:warehouseId|branchId|purchaseOrder\w*):|set\.(?:warehouse|branch|purchase)/,
    );
    // The buyer's branch is where their order is signalled (P5 plan §10.1), and where the key of orders
    // must read for a price to be shown (§9.3), on the record and in the file: no reach of the receipt's
    // own asks it.
    const uses = sources()
      .filter((name) => name.startsWith('warehouses/goods-receipts/'))
      .flatMap((file) =>
        [...read(file).matchAll(/^.*\.purchaseOrderBranchId\b.*$/gm)].map(
          ([line]) => `${file}: ${line.trim()}`,
        ),
      );
    expect(uses).toEqual([
      'warehouses/goods-receipts/goods-receipt-audit.ts: signalPurchaseOrder(String(doc.purchaseOrderId), String(doc.purchaseOrderBranchId));',
      'warehouses/goods-receipts/goods-receipt-export.ts: seesPricesOf(receipt.purchaseOrderBranchId)',
      'warehouses/goods-receipts/goods-receipt.service.ts: showsPrices: seesOrderPrices(ctx)(doc.purchaseOrderBranchId),',
    ]);
  });

  it('the print of a receipt and of a stock issue is held to the act’s scope too, and the forms to their readers’ (P5.9, P6.6)', () => {
    for (const file of [RECEIPT, ISSUE]) {
      const service = read(file.replace('.repository.ts', '.service.ts'));
      expect(service).toContain('const { before, scope } = await this.reached(PRINT, id, ctx);');
      expect(service).toContain('await repository.recordPrint(id, new Date(), scope);');
      expect(read(file)).toMatch(/async recordPrint\([\s\S]*?this\.baseFilter\(scope, \{/);
    }
    const form = (file: string): string => {
      const source = read(file.replace('.repository.ts', '.service.ts'));
      const from = source.slice(source.indexOf('  async print('));
      const body = from.slice(0, from.indexOf('\n  }\n'));
      expect(body.length, `the scan found the print of ${file}`).toBeGreaterThan(100);
      return body;
    };
    // A return's own read is under `.view`; the adjustment's opens to whoever decides it too.
    expect(form(RETURN)).toContain('const doc = await this.get(id, ctx);');
    expect(form(HANDED_BACK)).toContain('const doc = await this.get(id, ctx);');
    expect(form(ADJUSTMENT)).toContain('repository.findById(id, scopeSelector(ctx, VIEW))');
    for (const file of [RETURN, ADJUSTMENT, HANDED_BACK]) {
      expect(form(file), file).not.toMatch(/keyReachesBranch|this\.loadFor/);
    }
    // Each route asks its one key, so whoever only decides an adjustment prints nothing of it; and its
    // handler answers the paper alone, never the record, which may say a price, and tells nobody.
    for (const [file, key] of [
      [RECEIPT, 'administrationGoodsReceipt.print'],
      [RETURN, 'administrationSupplierReturn.view'],
      [ADJUSTMENT, 'administrationStockAdjustment.view'],
      [ISSUE, 'administrationStockIssue.print'],
      [HANDED_BACK, 'administrationStockReturn.view'],
    ] as const) {
      const [, gate, name = 'none'] =
        /'\/:id\/print',\s*authenticate,\s*(.*),\n(?:(?!router\.)[\s\S])*?asyncHandler\((\w+)\)/.exec(
          read(file.replace('.repository.ts', '.routes.ts')),
        ) ?? [];
      expect(gate, file).toBe(`authorize('${key}')`);
      const controller = read(file.replace('.repository.ts', '.controller.ts'));
      const from = controller.slice(controller.indexOf(`export const ${name} = `));
      const handler = from.slice(0, from.indexOf('\n};\n'));
      expect(handler, file).toContain('ok(res, await service.print(params.id, authContext(req)));');
      expect(
        handler.match(/\bservice\.|\bok\(|\bres\.|\bdetail\(|\bsignal\w*\(|\bpublish\w*\(/g),
        file,
      ).toHaveLength(2);
    }
  });

  it('a return’s evidence is held to the act’s scope too, its create finds its receipt under its own key, and an edit keeps that receipt and what it says (P5.7)', () => {
    const files = read(RETURN.replace('.repository.ts', '-files.ts'));
    expect(files).toMatch(
      /await service\.loadFor\(\s*CREATE,\s*POSTING_CONTENT_EDITABLE,\s*id,\s*\{\},\s*ctx,\s*\)/,
    );
    for (const link of [
      'pushAttachment(id, version, entry',
      'pullAttachment(id, version, attachmentId',
    ]) {
      expect(files).toContain(`repository.${link}, by, scope)`);
    }
    expect(files).toContain('repository.findById(id, scope)');
    // What Files asks: a read is the record's own, and a write the key's over the branch.
    expect(files).toContain('(await service.readable(entityId, ctx)) !== null');
    expect(files).toContain('repository.findById(entityId, scopeSelector(ctx, CREATE))');
    expect(files).toContain('keyReachesBranch(ctx, CREATE, String(doc.branchId))');
    const service = read(RETURN.replace('.repository.ts', '.service.ts'));
    const act = (name: string): string => {
      const from = service.slice(service.indexOf(`  async ${name}(`));
      const body = from.slice(0, from.indexOf('\n  }\n'));
      expect(body.length, `the scan found \`${name}\``).toBeGreaterThan(100);
      return body;
    };
    // The receipt, found under the returns' key, says the branch that the key is asked over.
    expect(act('create')).toMatch(
      /const receipt = await goodsReceiptWithin\(input\.goodsReceiptId, scopeSelector\(ctx, CREATE\)\);[\s\S]*const branchId = String\(receipt\.branchId\);\s*if \(!keyReachesBranch\(ctx, CREATE, branchId\)\) \{/,
    );
    expect(act('update')).not.toMatch(
      /\b(?:warehouseId|branchId|purchaseOrder\w*|goodsReceipt\w*|supplier\w*|currency):|set\.(?:warehouse|branch|purchase|goods|supplier|currency)/,
    );
    // The buyer's branch says who sees its prices (P5 plan §9.3), and no reach asks it.
    const uses = sources()
      .filter((name) => name.startsWith('warehouses/supplier-returns/'))
      .flatMap((file) =>
        [...read(file).matchAll(/^.*\.purchaseOrderBranchId\b.*$/gm)].map(
          ([line]) => `${file}: ${line.trim()}`,
        ),
      );
    expect(uses).toEqual([
      'warehouses/supplier-returns/supplier-return.service.ts: showsPrices: POSTING_IS_POSTED[doc.status] && seesOrderPrices(ctx)(doc.purchaseOrderBranchId),',
    ]);
  });

  it('an adjustment’s decision, its return and its signed copy are held to the act’s scope too (P5.3b)', () => {
    const service = read(ADJUSTMENT.replace('.repository.ts', '.service.ts'));
    for (const write of ['appendDecision', 'archiveRound']) {
      const sent = [
        ...service.matchAll(new RegExp(`repository\\.${write}\\(([\\s\\S]*?)\\);`, 'g')),
      ];
      expect(sent, write).toHaveLength(1);
      expect(sent[0]?.[1], write).toMatch(/version: input\.version[\s\S]*|^\s*id,\s*read,/);
      expect(sent[0]?.[1], write).toMatch(/ctx\.userId,\s*scope,\s*(session,\s*)?$/);
    }
    expect(service).toContain(
      'const read = { version: input.version, entries: before.approvalSteps.length };',
    );
    // A rung may be held below the branch: the engine says whose it is, and neither key is asked to
    // write to the branch.
    const onChain = read('shared/decision-steps.ts');
    expect(onChain).toContain('for (const key of [door.approve, APPROVAL_OVERRIDE]) {');
    expect(onChain).not.toContain('keyReachesBranch');
    const files = read(ADJUSTMENT.replace('.repository.ts', '-files.ts'));
    expect(files).toMatch(
      /await service\.loadFor\(\s*CREATE,\s*ADJ_TAKES_SIGNED_COPY,\s*id,\s*input,\s*ctx,\s*\)/,
    );
    expect(files).toContain('repository.linkSignedCopy(String(doc._id), read, link, by, scope)');
  });

  it.each([
    ['a receipt', RECEIPT],
    ['a return', RETURN],
    ['a stock issue', ISSUE],
    ['a stock return', HANDED_BACK],
  ])('the signed copy of %s is held to the act’s scope too (P5.9, P6.6)', (_, file) => {
    const files = read(file.replace('.repository.ts', '-files.ts'));
    expect(files).toContain(
      'const { before, scope } = await service.loadFor(CREATE, POSTING_IS_POSTED, id, input, ctx);',
    );
    expect(files).toContain('repository.linkSignedCopy(String(doc._id), read, link, by, scope)');
  });

  it.each([
    ['a receipt', RECEIPT, 'GoodsReceipt', 'scanStates, signedCopyScan'],
    ['a return', RETURN, 'SupplierReturn', 'scanStates, signedCopyScan'],
    // It has no list of files, so its record says the copy's scan alone.
    ['a stock issue', ISSUE, 'StockIssue', 'signedCopyScan'],
    ['a stock return', HANDED_BACK, 'StockReturn', 'scanStates, signedCopyScan'],
  ])(
    'the signed copy of %s is opened by whoever opens the record, which says its scan state, and its writes answer a caller who may not with no body (P5.9, P6.6)',
    (_, file, name, scans) => {
      const routes = read(file.replace('.repository.ts', '.routes.ts'));
      const controller = read(file.replace('.repository.ts', '.controller.ts'));
      const named = (text: string): string => {
        const from = controller.slice(controller.indexOf(`const ${text} = async (`));
        const body = from.slice(0, from.indexOf('\n};\n'));
        expect(body.length, `the scan found \`${text}\``).toBeGreaterThan(100);
        return body;
      };
      const answers = {
        get: 'sendFile(res, await signedCopy.content(ctx, await service.get(params.id, ctx)));',
        file: 'await answerWrite(res, ctx, await signedCopy.file(ctx, params.id, body, uploadedFile(req)));',
        withdraw: 'await answerWrite(res, ctx, await signedCopy.withdraw(ctx, params.id, query));',
      };
      for (const [method, act, asks] of [
        ['get', 'get', ['signedCopy.', 'service.']],
        ['post', 'file', ['signedCopy.']],
        ['delete', 'withdraw', ['signedCopy.']],
      ] as const) {
        const handler = `${act}Administration${name}SignedCopy`;
        expect(routes, method).toMatch(
          new RegExp(
            `router\\.${method}\\(\\s*'/:id/signed-copy',(?:(?!router\\.)[\\s\\S])*asyncHandler\\(${handler}\\)`,
          ),
        );
        const body = named(handler);
        expect(body, act).toContain(answers[act]);
        expect(body.match(/\bservice\.|\bsignedCopy\.|\bdetail\(|\bok\(|\bres\./g), act).toEqual(
          asks,
        );
      }
      expect(named('detail')).toContain('signedCopy.scan(doc),');
      expect(named('detail')).toContain(`{ ...record, ${scans} },`);
      expect(named('answerWrite')).toMatch(
        /if \(\(await service\.readable\(String\(doc\._id\), ctx\)\) === null\) \{\s*noContent\(res\);\s*return;\s*\}/,
      );
    },
  );

  it('an order’s cancel of what is left is held to the act’s scope, and its file to the export’s own (P4.7)', () => {
    const service = read(ORDER.replace('.repository.ts', '.service.ts'));
    expect(service).toMatch(
      /repository\.cancelRemainderWrite\(\s*id,[\s\S]*?\{ set, cuts \},\s*ctx\.userId,\s*scope,\s*session,\s*\)/,
    );
    expect(service).toContain(
      'return repository.toExport(this.registerFilter(query), scopeSelector(ctx, EXPORT));',
    );
    const repository = read(ORDER);
    expect(repository).toMatch(/async cancelRemainderWrite\([\s\S]*?this\.baseFilter\(scope, \{/);
    // The orders and their buyers are both found through the one filter.
    expect(repository).toMatch(
      /toExport\([\s\S]*?const found = this\.baseFilter\(scope, filter\);[\s\S]*?\.find\(found\)[\s\S]*?\.distinct\('createdBy', found\)/,
    );
  });

  it('a receipt’s file is held to the export’s own key too (P5.10)', () => {
    const service = read(RECEIPT.replace('.repository.ts', '.service.ts'));
    expect(service).toContain(
      'cursor: () => repository.toExport(filter, scopeSelector(ctx, EXPORT)),',
    );
    // The register and its file, and nothing else, ask by the register's filters.
    expect(service.match(/this\.registerFilter\(query\)/g)).toHaveLength(2);
    expect(service.match(/repository\.toExport\(/g)).toHaveLength(1);
    expect(read(RECEIPT)).toMatch(/toExport\([\s\S]*?\.find\(this\.baseFilter\(scope, filter\)\)/);
  });

  it('an order counts every order of its award, whoever may open them, and shows the reader theirs (P4 plan §6.2, §6.7)', () => {
    const service = read(ORDER.replace('.repository.ts', '.service.ts'));
    // `ofRfq` reads without a scope: what is left of an offer binds the company. The submission's
    // counts them again in its own transaction (P4.5b).
    expect(service.match(/repository\.ofRfq\(/g)).toHaveLength(4);
    expect(service).toContain('repository.ofRfq(rfqId, session)');
    expect(service).toMatch(/const opens = opensOrdersOf\(ctx\);[\s\S]*?&& opens\(branchId\)/);
  });

  it.each(documents)('$file writes its branch once, at the create', (row) => {
    const service = read(row.file.replace('.repository.ts', '.service.ts'));
    expect(service.match(/\bbranchId: new Types\.ObjectId\(/g)).toHaveLength(1);
    expect(service).not.toMatch(/set\.branchId/);
  });
});

describe('a document’s children are read under their parent (P3 plan §6.7)', () => {
  const children = REPOSITORIES.filter((row) => row.kind === 'child');

  it('there is one — the quotation, an RFQ’s, which stores no department', () => {
    expect(children.map((row) => row.collection)).toEqual(['administration_quotations']);
    for (const row of children) {
      expect(stampsDepartment(row.file.replace('.repository.ts', '.model.ts'))).toBe(false);
    }
  });

  it.each(children)('$file reads by the RFQ alone, and answers a selector fail-closed', (row) => {
    const source = read(row.file);
    expect(source).toContain('protected override scopeFilter(');
    expect(source).toContain('return branchScopeMatch(selector)');
    // Each read of its own names the RFQ: `ofRfq`'s and `inRfq`'s, and what `settle` reads.
    const reads = source.split(/\n {2}async /).slice(1);
    expect(reads.map((method) => method.slice(0, method.indexOf('(')))).toEqual([
      'ofRfq',
      'inRfq',
      'settle',
    ]);
    for (const method of reads) {
      expect(method).toMatch(/^\w+\(\s*rfqId: string[,)]/);
      expect(method).toContain('rfqId: new Types.ObjectId(rfqId)');
    }
    // Its service adds none: a read by the quotation's id alone would find another RFQ's.
    const service = read(row.file.replace('.repository.ts', '.service.ts'));
    expect(service).not.toMatch(/scopeSelector\(|repository\.(findById|findOne|list|exists)\(/);
    const asked = [...service.matchAll(/repository\.(ofRfq|inRfq)\((\w+)/g)].map((m) => m[2]);
    expect(asked.length).toBeGreaterThan(0);
    expect(new Set(asked)).toEqual(new Set(['rfqId']));
  });

  it('the RFQ’s feature alone reads it, after its own load', () => {
    const callers = sources().filter((file) => read(file).includes("'../quotations/index'"));
    expect(callers.sort()).toEqual([
      // What an order reads of an award (P4.4), of the RFQ it has just loaded.
      'procurement/rfqs/rfq-award-reader.ts',
      // Pure: it is handed the quotations, and reads none (P3.6).
      'procurement/rfqs/rfq-comparison.ts',
      'procurement/rfqs/rfq-files.ts',
      // Of the RFQ its close has just written, for whether an offer waits for the award (P3.8).
      'procurement/rfqs/rfq-notices.ts',
      'procurement/rfqs/rfq.controller.ts',
      'procurement/rfqs/rfq.service.ts',
    ]);
    // Each file asks for the RFQ under the act's key first, and hands its quotations the id it read.
    for (const file of callers) {
      for (const [, asked] of read(file).matchAll(
        /quotations\.(?:ofRfq|inRfq|taken)\(([^),]*\)?)/g,
      )) {
        expect(asked, file).toBe('String(rfq._id)');
      }
    }
  });
});

describe('a department a row names is reference-only unless it is a scope axis (§7.7; OD-10 department (i))', () => {
  it('lists every model of the module that stamps `departmentId`', () => {
    const models = REPOSITORIES.map((row) => row.file.replace('.repository.ts', '.model.ts'));
    const stamping = models.filter(stampsDepartment);
    expect(stamping.sort()).toEqual(
      [...REFERENCE_ONLY_DEPARTMENTS, ...DEPARTMENT_AXES].map((row) => row.model).sort(),
    );
  });

  it.each(DEPARTMENT_AXES)('$model is a declared scope axis, with its reason', (row) => {
    expect(read(row.model.replace('.model.ts', '.repository.ts'))).toContain(
      "departmentField: 'departmentId'",
    );
    expect(row.why.length).toBeGreaterThan(20);
    // A scalar the org merge sweeps by name (§7.7), and the snapshot's copy is reference-only.
    expect(read(row.model)).toContain(
      'departmentId: { type: Schema.Types.ObjectId, required: true }',
    );
    // Every request's requester, in one sub-document (P6.0).
    expect(read(row.model)).toContain('requester: requesterSnap(),');
    expect(read('shared/snapshot-schemas.ts')).toContain(
      'departmentId: { type: Schema.Types.ObjectId, default: null }',
    );
  });

  it.each(REFERENCE_ONLY_DEPARTMENTS)('$model is no scope axis, with its reason', (row) => {
    expect(read(row.model.replace('.model.ts', '.repository.ts'))).not.toContain('departmentField');
    expect(row.why.length).toBeGreaterThan(20);
  });

  it.each(REFERENCE_ONLY_DEPARTMENTS)('$model holds it as a scalar the org merge sweeps', (row) => {
    // Named exactly `departmentId`, an ObjectId outside any array or `Mixed` (§15.3.4): null where the
    // document may have none, and required of an issue and of its return, whose request always has one.
    expect(read(row.model)).toMatch(
      /^ {4,6}departmentId: \{ type: Schema\.Types\.ObjectId, (?:default: null|required: true) \},$/m,
    );
  });
});
