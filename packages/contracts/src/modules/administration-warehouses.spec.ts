// The Administrative Affairs warehouse contracts, pinned (design §2.3.5, §19.4, §19.7): every write
// schema is strict, so an unknown key — a client-sent `nameKey`, a stock figure, a branch on an
// update — is refused instead of dropped; the types are OD-10's closed list; the code is typed in
// the org units' pattern; the branch is set once, at the create, and never sent again; the list's
// branch only narrows. And the refusal vocabulary the screens word is exactly §5.15's.
import { describe, expect, it } from 'vitest';
import { ErrorCodes } from '../errors/index.js';
import {
  ADMINISTRATION_PURCHASE_REQUEST_DECISION_PROBLEMS,
  DecideAdministrationPurchaseRequestSchema,
} from './administration-procurement.js';
import {
  ADJ_APPROVAL_PENDING,
  ADJ_CANCELLABLE,
  ADJ_CONTENT_EDITABLE,
  ADJ_IS_POSTED,
  ADJ_TAKES_SIGNED_COPY,
  ADMINISTRATION_DEACTIVATION_PROBLEMS,
  ADMINISTRATION_GOODS_RECEIPT_ACTIONS,
  ADMINISTRATION_GOODS_RECEIPT_DRAFT_PROBLEMS,
  ADMINISTRATION_GOODS_RECEIPT_POST_PROBLEMS,
  ADMINISTRATION_MATERIAL_REQUEST_ACTIONS,
  ADMINISTRATION_MATERIAL_REQUEST_ACTION_REASONS,
  ADMINISTRATION_MATERIAL_REQUEST_CANCEL_PROBLEMS,
  ADMINISTRATION_MATERIAL_REQUEST_DECISION_PROBLEMS,
  ADMINISTRATION_MATERIAL_REQUEST_DRAFT_PROBLEMS,
  ADMINISTRATION_MATERIAL_REQUEST_REMAINDER_DOORS,
  ADMINISTRATION_MATERIAL_REQUEST_REMAINDER_PROBLEMS,
  ADMINISTRATION_MATERIAL_REQUEST_ISSUE_STATUSES,
  ADMINISTRATION_MATERIAL_REQUEST_STATUSES,
  ADMINISTRATION_MATERIAL_REQUEST_SUBMIT_PROBLEMS,
  ADMINISTRATION_MOVEMENT_LEGS,
  ADMINISTRATION_OPENING_BALANCE_ACTIONS,
  ADMINISTRATION_OPENING_BALANCE_DRAFT_PROBLEMS,
  ADMINISTRATION_OPENING_BALANCE_POST_PROBLEMS,
  ADMINISTRATION_POSTING_STATUSES,
  ADMINISTRATION_REJECTION_REASONS,
  ADMINISTRATION_RETURN_OUTCOMES,
  ADMINISTRATION_STOCK_ADJUSTMENT_ACTIONS,
  ADMINISTRATION_STOCK_ADJUSTMENT_DRAFT_PROBLEMS,
  ADMINISTRATION_STOCK_ADJUSTMENT_KINDS,
  ADMINISTRATION_STOCK_ADJUSTMENT_REASONS,
  ADMINISTRATION_STOCK_ADJUSTMENT_REASON_CODES,
  ADMINISTRATION_STOCK_ADJUSTMENT_STATUSES,
  ADMINISTRATION_STOCK_ADJUSTMENT_SUBMIT_PROBLEMS,
  ADMINISTRATION_STOCK_BALANCE_LEVELS,
  ADMINISTRATION_STOCK_BUCKETS,
  ADMINISTRATION_STOCK_DIRECTIONS,
  ADMINISTRATION_STOCK_DOCUMENT_ACTION_REASONS,
  ADMINISTRATION_STOCK_DOCUMENT_KINDS,
  ADMINISTRATION_STOCK_DOCUMENT_PRINT_PROBLEMS,
  ADMINISTRATION_STOCK_INTEGRITY_CHECKS,
  ADMINISTRATION_STOCK_INTEGRITY_FIGURES,
  ADMINISTRATION_STOCK_INTEGRITY_LISTED_MAX,
  ADMINISTRATION_STOCK_ISSUE_ACTIONS,
  ADMINISTRATION_STOCK_ISSUE_DRAFT_PROBLEMS,
  ADMINISTRATION_STOCK_ISSUE_POST_PROBLEMS,
  ADMINISTRATION_STOCK_RETURN_ACTIONS,
  ADMINISTRATION_STOCK_RETURN_CONDITIONS,
  ADMINISTRATION_STOCK_RETURN_DRAFT_PROBLEMS,
  ADMINISTRATION_STOCK_RETURN_POST_PROBLEMS,
  ADMINISTRATION_STOCK_RETURN_REASONS,
  ADMINISTRATION_STOCK_LEG_PROBLEMS,
  ADMINISTRATION_STOCK_MOVEMENT_KINDS,
  ADMINISTRATION_STOCK_RANGE_MAX_DAYS,
  ADMINISTRATION_SUPPLIER_RETURN_ACTIONS,
  ADMINISTRATION_SUPPLIER_RETURN_DRAFT_PROBLEMS,
  ADMINISTRATION_SUPPLIER_RETURN_POST_PROBLEMS,
  ADMINISTRATION_SUPPLIER_RETURN_REASONS,
  ADMINISTRATION_WAREHOUSE_TYPES,
  ADMINISTRATION_WRITABLE_WAREHOUSE_DOCUMENTS,
  AddAdministrationStockDocumentFileSchema,
  AdministrationIssuableLinesQuerySchema,
  AdministrationIssueReturnableLinesQuerySchema,
  AdministrationItemCardQuerySchema,
  AdministrationReturnableLinesQuerySchema,
  AdministrationStockDocumentFileVersionSchema,
  AdministrationStockIntegrityQuerySchema,
  AdministrationWarehouseCardQuerySchema,
  CancelAdministrationMaterialRequestSchema,
  CancelAdministrationStockAdjustmentSchema,
  CancelAdministrationStockDocumentSchema,
  CreateAdministrationGoodsReceiptSchema,
  CreateAdministrationMaterialRequestSchema,
  CreateAdministrationOpeningBalanceSchema,
  CreateAdministrationStockAdjustmentSchema,
  CreateAdministrationStockIssueSchema,
  CreateAdministrationStockReturnSchema,
  CreateAdministrationSupplierReturnSchema,
  CreateAdministrationWarehouseSchema,
  DecideAdministrationMaterialRequestSchema,
  DecideAdministrationStockAdjustmentSchema,
  ExportAdministrationGoodsReceiptsQuerySchema,
  ExportAdministrationItemCardQuerySchema,
  ExportAdministrationStockBalancesQuerySchema,
  ExportAdministrationStockMovementsQuerySchema,
  ExportAdministrationWarehouseCardQuerySchema,
  ListAdministrationGoodsReceiptsQuerySchema,
  ListAdministrationMaterialRequestsAwaitingDecisionQuerySchema,
  ListAdministrationMaterialRequestsQuerySchema,
  ListAdministrationOpeningBalancesQuerySchema,
  ListAdministrationReceivableQuerySchema,
  ListAdministrationRequestableWarehousesQuerySchema,
  ListAdministrationStockAdjustmentsAwaitingDecisionQuerySchema,
  ListAdministrationStockAdjustmentsQuerySchema,
  ListAdministrationStockBalancesQuerySchema,
  ListAdministrationStockIssuesQuerySchema,
  ListAdministrationStockReturnsQuerySchema,
  ListAdministrationStockMovementsQuerySchema,
  ListAdministrationSupplierReturnsQuerySchema,
  ListAdministrationWarehousesQuerySchema,
  ListAdministrationWritableWarehousesQuerySchema,
  MR_APPROVAL_PENDING,
  MR_CANCELLABLE,
  MR_CONTENT_EDITABLE,
  MR_HOLDS_WAREHOUSE,
  MR_ISSUABLE,
  MR_SAYS_ISSUE,
  POSTING_CONTENT_EDITABLE,
  POSTING_HOLDS_WAREHOUSE,
  POSTING_IS_POSTED,
  POSTING_STANDS,
  PostAdministrationStockDocumentSchema,
  PrintAdministrationStockDocumentSchema,
  ReturnAdministrationMaterialRequestSchema,
  ReturnAdministrationStockAdjustmentSchema,
  SubmitAdministrationMaterialRequestSchema,
  SubmitAdministrationStockAdjustmentSchema,
  UpdateAdministrationGoodsReceiptSchema,
  UpdateAdministrationMaterialRequestSchema,
  UpdateAdministrationOpeningBalanceSchema,
  UpdateAdministrationStockAdjustmentSchema,
  UpdateAdministrationStockIssueSchema,
  UpdateAdministrationStockReturnSchema,
  UpdateAdministrationSupplierReturnSchema,
  UpdateAdministrationWarehouseSchema,
  adjustmentReasonFits,
  directionOf,
  isBelowMin,
} from './administration-warehouses.js';
import { ADMINISTRATION_REQUEST_REMAINDER_PROBLEMS } from './administration-requests.js';

const oid = (n: number): string => n.toString(16).padStart(24, '0');
const tools = { ar: 'مخزن الأدوات', en: 'Tools store' };
const warehouse = { code: 'CAI-01', name: tools, branchId: oid(1), type: 'main' };

describe('the warehouse types (OD-10 A)', () => {
  it('are main, branch and sub — quarantine waits for OD-34 B', () => {
    expect(ADMINISTRATION_WAREHOUSE_TYPES).toEqual(['main', 'branch', 'sub']);
  });

  it.each(['quarantine', 'MAIN', ''])('refuses the type %j', (type) => {
    expect(CreateAdministrationWarehouseSchema.safeParse({ ...warehouse, type }).success).toBe(
      false,
    );
  });
});

describe('creating a warehouse', () => {
  it('needs a code, a name, a branch and a type — nothing else', () => {
    expect(CreateAdministrationWarehouseSchema.parse(warehouse)).toEqual(warehouse);
  });

  it('takes a department, a keeper, a location and notes, trimmed; null names none', () => {
    const parsed = CreateAdministrationWarehouseSchema.parse({
      ...warehouse,
      code: ' MAIN ',
      departmentId: oid(2),
      responsibleEmployeeId: oid(3),
      location: ' الدور الأرضي ',
      notes: ' مفاتيح عند الأمن ',
    });
    expect(parsed).toMatchObject({
      code: 'MAIN',
      departmentId: oid(2),
      responsibleEmployeeId: oid(3),
      location: 'الدور الأرضي',
      notes: 'مفاتيح عند الأمن',
    });
    expect(
      CreateAdministrationWarehouseSchema.parse({
        ...warehouse,
        departmentId: null,
        responsibleEmployeeId: null,
      }),
    ).toMatchObject({ departmentId: null, responsibleEmployeeId: null });
  });

  it.each([
    ['no code', { name: tools, branchId: oid(1), type: 'main' }],
    ['no branch', { code: 'A1', name: tools, type: 'main' }],
    ['no type', { code: 'A1', name: tools, branchId: oid(1) }],
    ['a lower-case code', { ...warehouse, code: 'cai-01' }],
    ['a code that starts with a dash', { ...warehouse, code: '-CAI' }],
    ['a code past 20 characters', { ...warehouse, code: 'A'.repeat(21) }],
    ['a code with a space inside', { ...warehouse, code: 'CAI 01' }],
    ['a branch that is not an id', { ...warehouse, branchId: 'cairo' }],
    ['a keeper that is not an id', { ...warehouse, responsibleEmployeeId: 'ahmed' }],
    ['a location past 200 characters', { ...warehouse, location: 'x'.repeat(201) }],
    ['an Arabic name of tatweel alone', { ...warehouse, name: { ar: 'ـ', en: 'x' } }],
  ])('refuses %s', (_label, body) => {
    expect(CreateAdministrationWarehouseSchema.safeParse(body).success).toBe(false);
  });

  it.each([
    ['nameKey', { nameKey: 'مخزنالادوات' }],
    ['isActive', { isActive: false }],
    ['an on-hand figure (ADR-050)', { onHandQty: 5 }],
    ['a keeper’s name — it is read from HR, never stored', { keeperName: 'أحمد' }],
    ['canEdit — the server answers it', { canEdit: true }],
  ])('refuses %s on a create', (_label, extra) => {
    expect(CreateAdministrationWarehouseSchema.safeParse({ ...warehouse, ...extra }).success).toBe(
      false,
    );
  });
});

describe('editing a warehouse', () => {
  it('needs its version', () => {
    expect(UpdateAdministrationWarehouseSchema.safeParse({ name: tools }).success).toBe(false);
    expect(UpdateAdministrationWarehouseSchema.parse({ version: 0 })).toEqual({ version: 0 });
  });

  it('never moves the branch: a body that sends one is refused, not dropped', () => {
    expect(
      UpdateAdministrationWarehouseSchema.safeParse({ branchId: oid(1), version: 0 }).success,
    ).toBe(false);
  });

  it('clears the department, the keeper, the location and the notes with null, and retires', () => {
    expect(
      UpdateAdministrationWarehouseSchema.parse({
        departmentId: null,
        responsibleEmployeeId: null,
        location: null,
        notes: null,
        isActive: false,
        version: 3,
      }),
    ).toEqual({
      departmentId: null,
      responsibleEmployeeId: null,
      location: null,
      notes: null,
      isActive: false,
      version: 3,
    });
  });

  it.each([
    ['a null code — a warehouse always has one', { code: null }],
    ['a null name', { name: null }],
    ['a null type', { type: null }],
    ['nameKey', { nameKey: 'x' }],
    ['an on-hand figure', { onHandQty: 1 }],
  ])('refuses %s', (_label, extra) => {
    expect(UpdateAdministrationWarehouseSchema.safeParse({ version: 0, ...extra }).success).toBe(
      false,
    );
  });
});

describe('the register', () => {
  it('lists by search, branch, type and status, its page capped at 100', () => {
    expect(
      ListAdministrationWarehousesQuerySchema.parse({
        search: ' CAI ',
        branchId: oid(1),
        type: 'sub',
        isActive: 'false',
      }),
    ).toMatchObject({
      search: 'CAI',
      branchId: oid(1),
      type: 'sub',
      isActive: false,
      page: 1,
      pageSize: 25,
      sortDir: 'desc',
    });
    expect(ListAdministrationWarehousesQuerySchema.safeParse({ pageSize: 101 }).success).toBe(
      false,
    );
    expect(ListAdministrationWarehousesQuerySchema.safeParse({ branchId: 'x' }).success).toBe(
      false,
    );
    expect(
      ListAdministrationWarehousesQuerySchema.safeParse({ departmentId: oid(2) }).success,
      'the department is no filter: it is reference-only (OD-10 department (i))',
    ).toBe(false);
  });
});

describe('the refusals the screens word (§5.15)', () => {
  it('names the two holds that keep a warehouse from retiring (OD-70 B)', () => {
    expect(ADMINISTRATION_DEACTIVATION_PROBLEMS).toEqual(['holdsStock', 'openDocument']);
  });

  it('carries the warehouse codes in the catalog, module-prefixed', () => {
    for (const code of [
      'ADMINISTRATION_EMPLOYEE_EXITED',
      'ADMINISTRATION_DEACTIVATION_BLOCKED',
      'ADMINISTRATION_DUPLICATE',
    ] as const) {
      expect(ErrorCodes[code]).toBe(code);
    }
  });
});

// P5.1 — the ledger's words (administration-module-phase-5.md §5; design §5.16 spec 14's contract half).
describe('what moves stock (P5 plan §5, design §2.4.2)', () => {
  it('is eight kinds, each with one leg on hand: what comes in and what goes out', () => {
    const legs = ADMINISTRATION_STOCK_MOVEMENT_KINDS.map((kind) => [
      kind,
      ADMINISTRATION_MOVEMENT_LEGS[kind],
    ]);
    const onHand = (direction: 'in' | 'out') => [{ bucket: 'onHand', direction }];
    expect(legs).toEqual([
      ['openingBalance', onHand('in')],
      ['goodsReceipt', onHand('in')],
      ['supplierReturn', onHand('out')],
      ['issue', onHand('out')],
      ['issueReturn', onHand('in')],
      ['adjustmentIn', onHand('in')],
      ['adjustmentOut', onHand('out')],
      ['writeOff', onHand('out')],
    ]);
    expect(Object.keys(ADMINISTRATION_MOVEMENT_LEGS)).toEqual([
      ...ADMINISTRATION_STOCK_MOVEMENT_KINDS,
    ]);
  });

  it('takes its direction from the table, over every kind and bucket, and refuses a pair it lacks', () => {
    for (const kind of ADMINISTRATION_STOCK_MOVEMENT_KINDS) {
      for (const bucket of ADMINISTRATION_STOCK_BUCKETS) {
        const direction = directionOf(kind, bucket);
        expect(ADMINISTRATION_STOCK_DIRECTIONS, kind).toContain(direction);
        expect(ADMINISTRATION_MOVEMENT_LEGS[kind]).toContainEqual({ bucket, direction });
      }
    }
    expect(() => directionOf('writeOff', 'inTransit' as never)).toThrow(RangeError);
  });

  it('comes from six documents, named as their entity types', () => {
    expect(ADMINISTRATION_STOCK_DOCUMENT_KINDS).toEqual([
      'goodsReceipt',
      'supplierReturn',
      'openingBalance',
      'stockAdjustment',
      'stockIssue',
      'stockReturn',
    ]);
  });

  it('is refused for five reasons, by a code of the module’s for each but the item no store keeps', () => {
    expect(ADMINISTRATION_STOCK_LEG_PROBLEMS).toEqual([
      'insufficientStock',
      'alreadyMoved',
      'inactive',
      'unitChanged',
      'notStocked',
    ]);
    for (const code of [
      'ADMINISTRATION_INSUFFICIENT_STOCK',
      'ADMINISTRATION_OPENING_BALANCE_NOT_FIRST',
      'ADMINISTRATION_ITEM_INACTIVE',
      'ADMINISTRATION_WAREHOUSE_INACTIVE',
      'ADMINISTRATION_ITEM_UNIT_CHANGED',
      'ADMINISTRATION_STOCK_ROW_NOT_READY',
    ] as const) {
      expect(ErrorCodes[code]).toBe(code);
    }
  });
});

describe('reading the stock (P5 plan §4.1, §7.14)', () => {
  it('an item is low at its minimum or under it, and never without one', () => {
    expect(ADMINISTRATION_STOCK_BALANCE_LEVELS).toEqual(['low', 'out']);
    expect(isBelowMin(5, 5)).toBe(true);
    expect(isBelowMin(0, 5)).toBe(true);
    expect(isBelowMin(6, 5)).toBe(false);
    expect(isBelowMin(0, 0)).toBe(true);
    expect(isBelowMin(0, null)).toBe(false);
  });

  it('the balances take stores, an item, a category, a level and words, a page at a time', () => {
    const query = ListAdministrationStockBalancesQuerySchema;
    expect(query.parse({})).toEqual({ page: 1, pageSize: 25 });
    expect(
      query.parse({
        page: '2',
        pageSize: '100',
        warehouseId: `${oid(1)},${oid(2)}`,
        itemId: oid(3),
        categoryId: oid(4),
        level: 'low',
        search: '  قلم ',
      }),
    ).toEqual({
      page: 2,
      pageSize: 100,
      warehouseId: [oid(1), oid(2)],
      itemId: oid(3),
      categoryId: oid(4),
      level: 'low',
      search: 'قلم',
    });
    const many = Array.from({ length: 51 }, (_, n) => oid(n)).join(',');
    for (const refused of [
      { pageSize: '101' },
      { warehouseId: many },
      { warehouseId: 'x' },
      { itemId: `${oid(1)},${oid(2)}` },
      { level: 'high' },
      { search: 'x'.repeat(201) },
      // Always by the item's code and then the store's.
      { sortBy: 'onHandQty' },
      { branchId: oid(1) },
    ]) {
      expect(query.safeParse(refused).success, JSON.stringify(refused)).toBe(false);
    }
  });

  it('the movements need their days, both ends in, a year of them at most', () => {
    const query = ListAdministrationStockMovementsQuerySchema;
    const days = { from: '2026-03-01', to: '2026-03-01' };
    expect(query.parse(days)).toEqual({ page: 1, pageSize: 25, ...days });
    expect(
      query.parse({ ...days, kinds: 'writeOff,goodsReceipt', warehouseId: oid(1), itemId: oid(2) }),
    ).toMatchObject({ kinds: ['writeOff', 'goodsReceipt'], warehouseId: oid(1), itemId: oid(2) });

    // 366: a whole leap year, its first day to its last.
    expect(ADMINISTRATION_STOCK_RANGE_MAX_DAYS).toBe(366);
    expect(query.safeParse({ from: '2028-01-01', to: '2028-12-31' }).success).toBe(true);
    const problems = (range: Record<string, string>) =>
      query.safeParse(range).error?.issues.map(({ path, message }) => [path.join('.'), message]);
    expect(problems({ from: '2028-01-01', to: '2029-01-01' })).toEqual([
      ['to', 'at most 366 days are read at once'],
    ]);
    expect(problems({ from: '2026-03-02', to: '2026-03-01' })).toEqual([
      ['to', 'must not be before `from`'],
    ]);
    // A day that is not one is said of itself, and of nothing else.
    expect(problems({ from: '2026-02-30', to: '2026-03-01' })).toEqual([
      ['from', 'must be a real YYYY-MM-DD date'],
    ]);
    // The calendar's last has no day after it, up to whose start a period is read.
    expect(query.safeParse({ from: '9999-12-01', to: '9999-12-30' }).success).toBe(true);
    expect(problems({ from: '9999-12-01', to: '9999-12-31' })).toEqual([
      ['to', 'must be a real YYYY-MM-DD date'],
    ]);
    for (const refused of [
      {},
      { from: '2026-03-01' },
      { ...days, kinds: 'transfer' },
      { ...days, warehouseId: `${oid(1)},${oid(2)}` },
      { ...days, sortDir: 'asc' },
    ]) {
      expect(query.safeParse(refused).success, JSON.stringify(refused)).toBe(false);
    }
  });

  it('each file takes its list’s filters and no page: it holds every row they find (§8.3)', () => {
    const balances = ExportAdministrationStockBalancesQuerySchema;
    expect(balances.parse({})).toEqual({});
    const filters = { itemId: oid(3), categoryId: oid(4), level: 'low', search: 'قلم' };
    expect(balances.parse({ ...filters, warehouseId: `${oid(1)},${oid(2)}` })).toEqual({
      ...filters,
      warehouseId: [oid(1), oid(2)],
    });
    const movements = ExportAdministrationStockMovementsQuerySchema;
    const days = { from: '2026-03-01', to: '2026-03-01' };
    expect(movements.parse(days)).toEqual(days);
    const more = { warehouseId: oid(1), itemId: oid(2), search: 'GRN-2026' };
    expect(movements.parse({ ...days, ...more, kinds: 'writeOff,goodsReceipt' })).toEqual({
      ...days,
      ...more,
      kinds: ['writeOff', 'goodsReceipt'],
    });
    // A filter that a list gains is its file's too.
    for (const [file, list] of [
      [balances, ListAdministrationStockBalancesQuerySchema],
      [movements, ListAdministrationStockMovementsQuerySchema],
    ] as const) {
      expect([...Object.keys(file.shape), 'page', 'pageSize'].sort()).toEqual(
        Object.keys(list.shape).sort(),
      );
    }
    for (const refused of [{ page: '1' }, { pageSize: '25' }, { branchId: oid(1) }]) {
      const said = JSON.stringify(refused);
      expect(balances.safeParse(refused).success, said).toBe(false);
      expect(movements.safeParse({ ...days, ...refused }).success, said).toBe(false);
    }
  });

  it('the movements’ file needs its days as the list does, a year of them at most (§8.3)', () => {
    const problems = (range: Record<string, string>) =>
      ExportAdministrationStockMovementsQuerySchema.safeParse(range).error?.issues.map(
        ({ path, message }) => [path.join('.'), message],
      );
    expect(problems({ from: '2028-01-01', to: '2028-12-31' })).toBeUndefined();
    expect(problems({ from: '2028-01-01', to: '2029-01-01' })).toEqual([
      ['to', 'at most 366 days are read at once'],
    ]);
    expect(problems({ from: '2026-03-02', to: '2026-03-01' })).toEqual([
      ['to', 'must not be before `from`'],
    ]);
    expect(problems({})?.map(([field]) => field)).toEqual(['from', 'to']);
    expect(problems({ from: '2026-03-01' })?.map(([field]) => field)).toEqual(['to']);
  });
});

describe('the stock’s two cards (P5 plan §4.1, §7.13)', () => {
  const YEAR = { from: '2028-01-01', to: '2028-12-31' };
  const LONGER = { from: '2028-01-01', to: '2029-01-01' };
  const problems = (
    schema:
      typeof AdministrationItemCardQuerySchema | typeof AdministrationWarehouseCardQuerySchema,
    query: Record<string, string>,
  ) => schema.safeParse(query).error?.issues.map(({ path, message }) => [path.join('.'), message]);

  it('an item’s card in one store takes any days, one end of them, or none: its whole history', () => {
    const card = AdministrationItemCardQuerySchema;
    const store = { itemId: oid(1), warehouseId: oid(2) };
    expect(card.parse(store)).toEqual({ ...store, page: 1, pageSize: 25 });
    for (const days of [{ from: '2020-01-01' }, { to: '2026-03-01' }, YEAR, LONGER]) {
      expect(card.parse({ ...store, ...days }), JSON.stringify(days)).toMatchObject(days);
    }
    expect(card.parse({ ...store, from: '1990-01-01', to: '2030-01-01' })).toBeTruthy();
    expect(problems(card, { ...store, from: '2026-03-02', to: '2026-03-01' })).toEqual([
      ['to', 'must not be before `from`'],
    ]);
    expect(problems(card, { ...store, from: '2026-02-30' })).toEqual([
      ['from', 'must be a real YYYY-MM-DD date'],
    ]);
    // Its item is what it is a card of.
    expect(problems(card, { warehouseId: oid(2) })?.map(([field]) => field)).toContain('itemId');
  });

  it('…and over every store it needs both, a year of them at most, each asked for by its name', () => {
    const card = AdministrationItemCardQuerySchema;
    const item = { itemId: oid(1) };
    const needed = 'is required when no warehouse is named';
    expect(problems(card, item)).toEqual([
      ['from', needed],
      ['to', needed],
    ]);
    expect(problems(card, { ...item, from: '2026-03-01' })).toEqual([['to', needed]]);
    expect(problems(card, { ...item, to: '2026-03-01' })).toEqual([['from', needed]]);
    expect(problems(card, { ...item, ...YEAR })).toBeUndefined();
    expect(problems(card, { ...item, ...LONGER })).toEqual([
      ['to', 'at most 366 days are read at once'],
    ]);
  });

  it('a store’s card names one store and its days, a year of them at most', () => {
    const card = AdministrationWarehouseCardQuerySchema;
    const store = { warehouseId: oid(1) };
    expect(card.parse({ ...store, ...YEAR, categoryId: oid(2) })).toEqual({
      ...store,
      ...YEAR,
      categoryId: oid(2),
      page: 1,
      pageSize: 25,
    });
    expect(problems(card, store)?.map(([field]) => field)).toEqual(['from', 'to']);
    expect(problems(card, YEAR)?.map(([field]) => field)).toEqual(['warehouseId']);
    expect(problems(card, { ...store, ...LONGER })).toEqual([
      ['to', 'at most 366 days are read at once'],
    ]);
    expect(problems(card, { ...store, from: '2026-03-02', to: '2026-03-01' })).toEqual([
      ['to', 'must not be before `from`'],
    ]);
  });

  it('each file takes its card’s filters and no page, and is refused what its card is (§8.3)', () => {
    const [store, every] = [{ itemId: oid(1), warehouseId: oid(2) }, { itemId: oid(1) }];
    for (const [file, card, asked, refused] of [
      [
        ExportAdministrationItemCardQuerySchema,
        AdministrationItemCardQuerySchema,
        [store, { ...store, to: '2026-03-01' }, { ...every, ...YEAR }],
        [every, { ...every, ...LONGER }, { ...store, from: '2026-03-02', to: '2026-03-01' }],
      ],
      [
        ExportAdministrationWarehouseCardQuerySchema,
        AdministrationWarehouseCardQuerySchema,
        [{ warehouseId: oid(1), ...YEAR }],
        [{ warehouseId: oid(1) }, { warehouseId: oid(1), ...LONGER }],
      ],
    ] as const) {
      expect([...Object.keys(file.shape), 'page', 'pageSize'].sort()).toEqual(
        Object.keys(card.shape).sort(),
      );
      for (const query of asked) {
        expect(file.parse(query)).toEqual(query);
        for (const more of [{ page: '1' }, { pageSize: '25' }]) {
          expect(file.safeParse({ ...query, ...more }).success, JSON.stringify(more)).toBe(false);
        }
        // Neither is ordered by its reader, and each is of one store or of all.
        for (const more of [{ sortDir: 'asc' }, { branchId: oid(9) }]) {
          expect(card.safeParse({ ...query, ...more }).success, JSON.stringify(more)).toBe(false);
        }
      }
      for (const query of refused) {
        expect(file.safeParse(query).success, JSON.stringify(query)).toBe(false);
      }
    }
  });
});

describe('the integrity report, «مطابقة الأرصدة» (P5 plan §7.15)', () => {
  it('is of every store or of one, and of nothing else that a list is narrowed by', () => {
    const query = AdministrationStockIntegrityQuerySchema;
    expect(query.parse({})).toEqual({});
    expect(query.parse({ warehouseId: oid(1) })).toEqual({ warehouseId: oid(1) });
    for (const refused of [
      { warehouseId: 'x' },
      { warehouseId: '' },
      { itemId: oid(1) },
      { page: '1' },
      { branchId: oid(1) },
    ]) {
      expect(query.safeParse(refused).success, JSON.stringify(refused)).toBe(false);
    }
  });

  it('answers four checks in the design’s order, and lists a hundred differences of each', () => {
    expect(ADMINISTRATION_STOCK_INTEGRITY_CHECKS).toEqual([
      'balances',
      'documents',
      'counters',
      'requests',
    ]);
    expect(ADMINISTRATION_STOCK_INTEGRITY_FIGURES).toEqual([
      'onHandQty',
      'moveSeq',
      'movedQty',
      'receivedQty',
      'orderedQty',
      // P6.5.
      'issuedQty',
      'returnedQty',
      'status',
    ]);
    expect(ADMINISTRATION_STOCK_INTEGRITY_LISTED_MAX).toBe(100);
  });
});

describe('a document that posts once (P5 plan §7.2, §7.5)', () => {
  const answers = (set: Readonly<Record<string, boolean>>) =>
    ADMINISTRATION_POSTING_STATUSES.filter((status) => set[status]);

  it('is a draft, posted or cancelled, and each guard set answers for every one of them', () => {
    expect(ADMINISTRATION_POSTING_STATUSES).toEqual(['draft', 'posted', 'cancelled']);
    for (const set of [
      POSTING_CONTENT_EDITABLE,
      POSTING_IS_POSTED,
      POSTING_HOLDS_WAREHOUSE,
      POSTING_STANDS,
    ]) {
      expect(Object.keys(set)).toEqual([...ADMINISTRATION_POSTING_STATUSES]);
    }
  });

  it('changes as a draft alone, is of record once posted, and holds its store until then', () => {
    expect(answers(POSTING_CONTENT_EDITABLE)).toEqual(['draft']);
    expect(answers(POSTING_IS_POSTED)).toEqual(['posted']);
    expect(answers(POSTING_HOLDS_WAREHOUSE)).toEqual(['draft']);
  });

  it('counts for its order and its supplier until it is cancelled', () => {
    expect(answers(POSTING_STANDS)).toEqual(['draft', 'posted']);
  });

  it('is posted, and its draft cancelled, under a version and nothing else: the number, the instant and the end are the server’s', () => {
    for (const [act, schema] of [
      ['post', PostAdministrationStockDocumentSchema],
      ['cancel', CancelAdministrationStockDocumentSchema],
    ] as const) {
      expect(schema.parse({ version: 3 }), act).toEqual({ version: 3 });
      for (const refused of [
        {},
        { version: -1 },
        { version: 1.5 },
        { version: '3' },
        { version: 3, reason: 'أُدخلت مرتين' },
        { version: 3, postedAt: '2026-12-24' },
        // Nor whose it is, what it holds, or what that cost.
        { version: 3, branchId: oid(2) },
        { version: 3, lines: [] },
        { version: 3, unitPrice: 185.5 },
      ]) {
        expect(schema.safeParse(refused).success, `${act} ${JSON.stringify(refused)}`).toBe(false);
      }
    }
  });
});

describe('printing one of the three documents (P5 plan §8.1; P5.9)', () => {
  it('sends nothing: each has one paper, and which print it is, is the server’s to say', () => {
    expect(PrintAdministrationStockDocumentSchema.parse({})).toEqual({});
    for (const refused of [{ version: 0 }, { printNumber: 1 }, { paper: 'goodsReceipt' }]) {
      expect(
        PrintAdministrationStockDocumentSchema.safeParse(refused).success,
        JSON.stringify(refused),
      ).toBe(false);
    }
  });

  it('is refused for the one reason that there is no paper', () => {
    expect(ADMINISTRATION_STOCK_DOCUMENT_PRINT_PROBLEMS).toEqual(['notAvailable']);
  });
});

describe('the stock adjustment’s vocabulary (P5 plan §7.3; P5.3a)', () => {
  const answers = (set: Readonly<Record<string, boolean>>) =>
    ADMINISTRATION_STOCK_ADJUSTMENT_STATUSES.filter((status) => set[status]);

  it('is a draft, awaits a decision, then ends posted, rejected or cancelled: nothing is only approved', () => {
    expect(ADMINISTRATION_STOCK_ADJUSTMENT_STATUSES).toEqual([
      'draft',
      'pendingApproval',
      'posted',
      'rejected',
      'cancelled',
    ]);
  });

  it('has a guard set for each act, which answers for every status', () => {
    const sets = [
      ADJ_CONTENT_EDITABLE,
      ADJ_APPROVAL_PENDING,
      ADJ_CANCELLABLE,
      ADJ_TAKES_SIGNED_COPY,
      ADJ_IS_POSTED,
    ];
    for (const set of sets) {
      expect(Object.keys(set)).toEqual([...ADMINISTRATION_STOCK_ADJUSTMENT_STATUSES]);
    }
    expect(sets.map(answers)).toEqual([
      ['draft'],
      ['pendingApproval'],
      ['draft', 'pendingApproval'],
      ['pendingApproval', 'posted'],
      ['posted'],
    ]);
  });

  it('puts stock right three ways, each a movement’s kind with its own direction', () => {
    expect(
      ADMINISTRATION_STOCK_ADJUSTMENT_KINDS.map((kind) => [kind, directionOf(kind, 'onHand')]),
    ).toEqual([
      ['adjustmentIn', 'in'],
      ['adjustmentOut', 'out'],
      ['writeOff', 'out'],
    ]);
  });

  it('gives each way its closed list of reasons (P5Q-3), and fits no reason of another', () => {
    expect(ADMINISTRATION_STOCK_ADJUSTMENT_REASONS).toEqual({
      adjustmentIn: ['samples', 'lateOpening', 'replacement', 'entryCorrection', 'other'],
      adjustmentOut: ['entryCorrection', 'issuedOnPaper', 'other'],
      writeOff: ['damaged', 'expired', 'lost', 'other'],
    });
    expect([...ADMINISTRATION_STOCK_ADJUSTMENT_REASON_CODES].sort()).toEqual([
      'damaged',
      'entryCorrection',
      'expired',
      'issuedOnPaper',
      'lateOpening',
      'lost',
      'other',
      'replacement',
      'samples',
    ]);
    for (const kind of ADMINISTRATION_STOCK_ADJUSTMENT_KINDS) {
      expect(
        ADMINISTRATION_STOCK_ADJUSTMENT_REASON_CODES.filter((code) =>
          adjustmentReasonFits(kind, code),
        ).sort(),
        kind,
      ).toEqual([...ADMINISTRATION_STOCK_ADJUSTMENT_REASONS[kind]].sort());
    }
  });

  it('names the acts, why one is held back, and why a draft is refused', () => {
    expect(ADMINISTRATION_STOCK_ADJUSTMENT_ACTIONS).toEqual([
      'edit',
      'submit',
      'decide',
      'return',
      'print',
      'signedCopy',
      'cancel',
    ]);
    expect(ADMINISTRATION_STOCK_DOCUMENT_ACTION_REASONS).toEqual([
      'outOfReach',
      'separationOfDuties',
      'notYourStep',
      // Of a draft goods receipt alone, whose order takes no more goods (P5.8).
      'notReceivable',
      // Of a draft stock issue alone, whose request is not to be issued now (P6.3).
      'notIssuable',
    ]);
    expect(ADMINISTRATION_STOCK_ADJUSTMENT_DRAFT_PROBLEMS).toEqual([
      'notStocked',
      'unknownLine',
      'duplicateLine',
    ]);
    // What a submission says beside 'notStocked', in words of its own (P5.3b).
    expect(ADMINISTRATION_STOCK_ADJUSTMENT_SUBMIT_PROBLEMS).toEqual([
      'noLines',
      'required',
      'evidenceMissing',
      'unitChanged',
    ]);
  });
});

describe('writing a stock adjustment (P5 plan §4.1, §4.4)', () => {
  const line = {
    itemId: oid(5),
    unitId: oid(6),
    kind: 'writeOff',
    qty: 3,
    reasonCode: 'damaged',
  };
  const body = { warehouseId: oid(1), lines: [line] };
  const create = CreateAdministrationStockAdjustmentSchema;
  const update = UpdateAdministrationStockAdjustmentSchema;
  const problems = (parsed: { error?: { issues: { path: PropertyKey[] }[] } | undefined }) =>
    parsed.error?.issues.map(({ path }) => path.join('.'));

  it('takes a store, notes and lines, trimmed; a draft may hold no line yet, and null is no note', () => {
    expect(create.parse(body)).toEqual(body);
    expect(create.parse({ warehouseId: oid(1), notes: null, lines: [] })).toEqual({
      warehouseId: oid(1),
      notes: null,
      lines: [],
    });
    expect(
      create.parse({
        ...body,
        notes: ' جرد الرف ',
        lines: [{ ...line, reason: ' سقطت من الرف ', notes: ' ثلاث علب ' }],
      }),
    ).toEqual({
      ...body,
      notes: 'جرد الرف',
      lines: [{ ...line, reason: 'سقطت من الرف', notes: 'ثلاث علب' }],
    });
  });

  it('needs its lines, and is told where a reason does not fit its line (400)', () => {
    expect(create.safeParse({ warehouseId: oid(1) }).success).toBe(false);
    expect(create.safeParse({ lines: [line] }).success).toBe(false);
    const unfit = { ...line, kind: 'adjustmentIn' };
    expect(problems(create.safeParse({ ...body, lines: [line, unfit] }))).toEqual([
      'lines.1.reasonCode',
    ]);
    expect(problems(update.safeParse({ version: 0, lines: [unfit] }))).toEqual([
      'lines.0.reasonCode',
    ]);
    // An item may stand on two lines: two causes, one document.
    expect(
      create.safeParse({ ...body, lines: [line, { ...line, reasonCode: 'lost' }] }).success,
    ).toBe(true);
  });

  it('refuses what the server sets, and a quantity that is not a whole number from 1 to a million', () => {
    for (const extra of [
      { branchId: oid(2) },
      { departmentId: oid(2) },
      { number: 'ADJ-2026-000001' },
      { status: 'posted' },
    ]) {
      expect(create.safeParse({ ...body, ...extra }).success, JSON.stringify(extra)).toBe(false);
    }
    // A line says which unit its quantity was written in, always (P5.3b); the server judges it.
    for (const [extra, taken] of [
      [{ unitId: oid(3) }, true],
      [{ unitId: undefined }, false],
      [{ unitId: 'box' }, false],
      [{ unitId: null }, false],
      [{ unitName: { ar: 'علبة', en: 'Box' } }, false],
    ] as const) {
      const lines = [{ ...line, ...extra }];
      expect(create.safeParse({ ...body, lines }).success, JSON.stringify(extra)).toBe(taken);
      expect(update.safeParse({ version: 0, lines }).success, JSON.stringify(extra)).toBe(taken);
    }
    // A create keeps no line.
    expect(create.safeParse({ ...body, lines: [{ ...line, lineId: oid(9) }] }).success).toBe(false);
    for (const [qty, taken] of [
      [0, false],
      [-1, false],
      [1.5, false],
      ['3', false],
      [1, true],
      [1_000_000, true],
      [1_000_001, false],
    ] as const) {
      expect(create.safeParse({ ...body, lines: [{ ...line, qty }] }).success, String(qty)).toBe(
        taken,
      );
    }
  });

  it('bounds its words and its lines', () => {
    const lines = (count: number) => Array.from({ length: count }, () => line);
    expect(create.safeParse({ ...body, lines: lines(100) }).success).toBe(true);
    expect(create.safeParse({ ...body, lines: lines(101) }).success).toBe(false);
    expect(update.safeParse({ version: 0, lines: lines(101) }).success).toBe(false);
    const withLine = (extra: object) =>
      create.safeParse({ ...body, lines: [{ ...line, ...extra }] }).success;
    expect(withLine({ reason: 'أ'.repeat(1000) })).toBe(true);
    expect(withLine({ reason: 'أ'.repeat(1001) })).toBe(false);
    expect(withLine({ reason: '  ' })).toBe(false);
    expect(withLine({ notes: 'أ'.repeat(500) })).toBe(true);
    expect(withLine({ notes: 'أ'.repeat(501) })).toBe(false);
  });

  it('edits under a version: what is left out is kept, a line may keep its id, and the store never changes', () => {
    expect(update.parse({ version: 4 })).toEqual({ version: 4 });
    expect(
      update.parse({ version: 4, notes: null, lines: [{ ...line, lineId: oid(9) }, line] }),
    ).toEqual({ version: 4, notes: null, lines: [{ ...line, lineId: oid(9) }, line] });
    expect(update.safeParse({ lines: [] }).success).toBe(false);
    expect(update.safeParse({ version: -1 }).success).toBe(false);
    expect(update.safeParse({ version: 4, warehouseId: oid(1) }).success).toBe(false);
  });

  it('cancels under a version, with a reason that says something when it is given', () => {
    const cancel = CancelAdministrationStockAdjustmentSchema;
    expect(cancel.parse({ version: 0 })).toEqual({ version: 0 });
    expect(cancel.parse({ version: 0, reason: ' أُدخلت مرتين ' })).toEqual({
      version: 0,
      reason: 'أُدخلت مرتين',
    });
    for (const refused of [{}, { version: 0, reason: ' ' }, { version: 0, status: 'draft' }]) {
      expect(cancel.safeParse(refused).success, JSON.stringify(refused)).toBe(false);
    }
  });

  it('submits under a version, and says nothing else: the number and the chain are the server’s', () => {
    const submit = SubmitAdministrationStockAdjustmentSchema;
    expect(submit.parse({ version: 3 })).toEqual({ version: 3 });
    for (const refused of [{}, { version: -1 }, { version: '3' }, { version: 3, number: 'x' }]) {
      expect(submit.safeParse(refused).success, JSON.stringify(refused)).toBe(false);
    }
  });

  it('decides under a version, by the platform’s own word and comment', () => {
    const decide = DecideAdministrationStockAdjustmentSchema;
    expect(decide.parse({ version: 3, decision: 'approved' })).toEqual({
      version: 3,
      decision: 'approved',
      comment: null,
    });
    expect(
      decide.parse({ version: 3, decision: 'rejected', comment: 'الكمية غير صحيحة' }),
    ).toMatchObject({ decision: 'rejected', comment: 'الكمية غير صحيحة' });
    for (const refused of [
      { decision: 'approved' },
      { version: 3 },
      { version: 3, decision: 'posted' },
      { version: 3, decision: 'approved', postedAt: '2026-12-24' },
    ]) {
      expect(decide.safeParse(refused).success, JSON.stringify(refused)).toBe(false);
    }
  });

  it('returns for amendment under a version, with a reason that says something', () => {
    const send = ReturnAdministrationStockAdjustmentSchema;
    expect(send.parse({ version: 3, reason: ' أضف صورة التلف ' })).toEqual({
      version: 3,
      reason: 'أضف صورة التلف',
    });
    for (const refused of [{ version: 3 }, { version: 3, reason: ' ' }, { reason: 'أضف' }]) {
      expect(send.safeParse(refused).success, JSON.stringify(refused)).toBe(false);
    }
  });

  it('files a paper with its label and its document’s version, a string either way', () => {
    expect(
      AddAdministrationStockDocumentFileSchema.parse({ label: ' صورة ', version: '2' }),
    ).toEqual({ label: 'صورة', version: 2 });
    expect(AddAdministrationStockDocumentFileSchema.safeParse({ version: '2' }).success).toBe(
      false,
    );
    expect(AdministrationStockDocumentFileVersionSchema.parse({ version: '2' })).toEqual({
      version: 2,
    });
    expect(AdministrationStockDocumentFileVersionSchema.safeParse({}).success).toBe(false);
  });
});

describe('reading the stock adjustments (P5 plan §4.1)', () => {
  it('pages what awaits a decision, and filters it by nothing', () => {
    const query = ListAdministrationStockAdjustmentsAwaitingDecisionQuerySchema;
    expect(query.parse({})).toEqual({ page: 1, pageSize: 25 });
    expect(query.parse({ page: '2', pageSize: '10' })).toEqual({ page: 2, pageSize: 10 });
    for (const refused of [{ status: 'draft' }, { warehouseId: oid(1) }, { sortBy: 'number' }]) {
      expect(query.safeParse(refused).success, JSON.stringify(refused)).toBe(false);
    }
  });

  it('lists them by status, store, days of creation and number, newest first and in no other order', () => {
    const query = ListAdministrationStockAdjustmentsQuerySchema;
    expect(query.parse({})).toEqual({ page: 1, pageSize: 25 });
    expect(
      query.parse({
        status: 'draft,posted',
        warehouseId: oid(1),
        from: '2026-01-01',
        to: '2026-01-31',
        search: ' adj-2026 ',
      }),
    ).toEqual({
      status: ['draft', 'posted'],
      warehouseId: oid(1),
      from: '2026-01-01',
      to: '2026-01-31',
      search: 'adj-2026',
      page: 1,
      pageSize: 25,
    });
    for (const refused of [
      { status: 'approved' },
      { from: '2026-02-30' },
      { to: '9999-12-31' },
      { sortBy: 'number' },
      { branchId: oid(2) },
    ]) {
      expect(query.safeParse(refused).success, JSON.stringify(refused)).toBe(false);
    }
  });

  it('asks for the stores a document may be written on, by the document', () => {
    expect(ADMINISTRATION_WRITABLE_WAREHOUSE_DOCUMENTS).toEqual([
      'stockAdjustment',
      'openingBalance',
    ]);
    const query = ListAdministrationWritableWarehousesQuerySchema;
    for (const document of ADMINISTRATION_WRITABLE_WAREHOUSE_DOCUMENTS) {
      expect(query.parse({ for: document })).toEqual({ for: document });
    }
    for (const refused of [{}, { for: 'goodsReceipt' }, { for: 'stockAdjustment', page: 1 }]) {
      expect(query.safeParse(refused).success, JSON.stringify(refused)).toBe(false);
    }
  });
});

describe('an opening balance (P5 plan §4.1, §6.6; P5.4)', () => {
  const line = { itemId: oid(5), unitId: oid(6), qty: 40, unitCost: 185.5 };
  const body = { warehouseId: oid(1), asOfDate: '2026-12-24', lines: [line] };
  const create = CreateAdministrationOpeningBalanceSchema;
  const update = UpdateAdministrationOpeningBalanceSchema;
  const withLine = (extra: object) =>
    create.safeParse({ ...body, lines: [{ ...line, ...extra }] }).success;

  it('names its acts, and why its draft and its posting are refused', () => {
    expect(ADMINISTRATION_OPENING_BALANCE_ACTIONS).toEqual(['edit', 'post', 'cancel']);
    expect(ADMINISTRATION_OPENING_BALANCE_DRAFT_PROBLEMS).toEqual([
      'future',
      'notStocked',
      'duplicateItem',
    ]);
    // What its items and its store refuse is the ledger's, in the ledger's words.
    expect(ADMINISTRATION_OPENING_BALANCE_POST_PROBLEMS).toEqual(['noLines']);
  });

  it('takes a store, the day it was counted, notes and lines, trimmed; a draft may hold no line yet', () => {
    expect(create.parse(body)).toEqual(body);
    expect(create.parse({ ...body, notes: null, lines: [] })).toEqual({
      ...body,
      notes: null,
      lines: [],
    });
    expect(
      create.parse({ ...body, notes: ' جرد أول المدة ', lines: [{ ...line, notes: ' الرف 2 ' }] }),
    ).toEqual({ ...body, notes: 'جرد أول المدة', lines: [{ ...line, notes: 'الرف 2' }] });
    for (const missing of ['warehouseId', 'asOfDate', 'lines']) {
      const rest = Object.fromEntries(Object.entries(body).filter(([key]) => key !== missing));
      expect(create.safeParse(rest).success, missing).toBe(false);
    }
    for (const asOfDate of ['2026-02-30', '2026-12-24T00:00:00.000Z', '']) {
      expect(create.safeParse({ ...body, asOfDate }).success, asOfDate).toBe(false);
    }
  });

  it('takes a cost in pounds and piasters, nothing for one that nobody knows, and never less than nothing', () => {
    for (const [unitCost, taken] of [
      [0, true],
      [185.55, true],
      [null, true],
      [undefined, true],
      [-1, false],
      [1.005, false],
      ['185.50', false],
    ] as const) {
      expect(withLine({ unitCost }), String(unitCost)).toBe(taken);
    }
  });

  it('refuses what the server sets, and a quantity that is not a whole number from 1 to a million', () => {
    for (const extra of [
      { branchId: oid(2) },
      { currency: 'EGP' },
      { number: 'OB-2026-000001' },
      { status: 'posted' },
    ]) {
      expect(create.safeParse({ ...body, ...extra }).success, JSON.stringify(extra)).toBe(false);
    }
    // A line is known by its item. It says which unit it was counted in, always; the server judges it.
    expect(withLine({ lineId: oid(9) })).toBe(false);
    for (const [extra, taken] of [
      [{ unitId: oid(3) }, true],
      [{ unitId: undefined }, false],
      [{ unitId: 'box' }, false],
      [{ unitId: null }, false],
      [{ unitName: { ar: 'علبة', en: 'Box' } }, false],
    ] as const) {
      const lines = [{ ...line, ...extra }];
      expect(create.safeParse({ ...body, lines }).success, JSON.stringify(extra)).toBe(taken);
      expect(update.safeParse({ version: 0, lines }).success, JSON.stringify(extra)).toBe(taken);
    }
    for (const [qty, taken] of [
      [0, false],
      [1.5, false],
      ['3', false],
      [1, true],
      [1_000_000, true],
      [1_000_001, false],
    ] as const) {
      expect(withLine({ qty }), String(qty)).toBe(taken);
    }
  });

  it('holds a hundred lines, and leaves an item named twice to the server, which says which line', () => {
    const lines = (count: number) =>
      Array.from({ length: count }, (_, i) => ({ ...line, itemId: oid(i + 1) }));
    expect(create.safeParse({ ...body, lines: lines(100) }).success).toBe(true);
    expect(create.safeParse({ ...body, lines: lines(101) }).success).toBe(false);
    expect(update.safeParse({ version: 0, lines: lines(101) }).success).toBe(false);
    expect(create.safeParse({ ...body, lines: [line, line] }).success).toBe(true);
    expect(withLine({ notes: 'أ'.repeat(500) })).toBe(true);
    expect(withLine({ notes: 'أ'.repeat(501) })).toBe(false);
  });

  it('edits under a version: what is left out is kept, null clears the notes, and the store never changes', () => {
    expect(update.parse({ version: 4 })).toEqual({ version: 4 });
    expect(
      update.parse({ version: 4, asOfDate: '2026-12-23', notes: null, lines: [line] }),
    ).toEqual({ version: 4, asOfDate: '2026-12-23', notes: null, lines: [line] });
    for (const refused of [
      { lines: [] },
      { version: -1 },
      { version: 4, asOfDate: null },
      { version: 4, warehouseId: oid(1) },
      { version: 4, currency: 'EGP' },
      { version: 4, lines: [{ ...line, lineId: oid(9) }] },
    ]) {
      expect(update.safeParse(refused).success, JSON.stringify(refused)).toBe(false);
    }
  });

  it('is listed by status, store, days of posting and number, newest first and in no other order', () => {
    const query = ListAdministrationOpeningBalancesQuerySchema;
    expect(query.parse({})).toEqual({ page: 1, pageSize: 25 });
    expect(
      query.parse({
        status: 'draft,posted',
        warehouseId: oid(1),
        from: '2026-01-01',
        to: '2026-01-31',
        search: ' ob-2026 ',
      }),
    ).toEqual({
      status: ['draft', 'posted'],
      warehouseId: oid(1),
      from: '2026-01-01',
      to: '2026-01-31',
      search: 'ob-2026',
      page: 1,
      pageSize: 25,
    });
    for (const refused of [
      { status: 'pendingApproval' },
      { from: '2026-02-30' },
      { to: '9999-12-31' },
      { sortBy: 'number' },
      { branchId: oid(2) },
      { itemId: oid(5) },
    ]) {
      expect(query.safeParse(refused).success, JSON.stringify(refused)).toBe(false);
    }
  });
});

describe('a goods receipt (P5 plan §4.1, §6.4; P5.6)', () => {
  const line = { poLineId: oid(5), deliveredQty: 10, acceptedQty: 7, reasonCode: 'damaged' };
  const whole = { poLineId: oid(6), deliveredQty: 4, acceptedQty: 4 };
  const body = { purchaseOrderId: oid(1), warehouseId: oid(2), lines: [line, whole] };
  const create = CreateAdministrationGoodsReceiptSchema;
  const update = UpdateAdministrationGoodsReceiptSchema;
  /** Where a body of one such line is refused, on a create and on an edit alike. */
  const refusedAt = (sent: object) => {
    const lines = [sent];
    const [made, edited] = [
      create.safeParse({ ...body, lines }),
      update.safeParse({ version: 0, lines }),
    ].map((result) => (result.success ? [] : result.error.issues.map((i) => i.path.join('.'))));
    expect(edited).toEqual(made);
    return made;
  };

  it('names why goods are refused, its acts, and why it is not begun or not posted', () => {
    expect(ADMINISTRATION_REJECTION_REASONS).toEqual([
      'damaged',
      'offSpec',
      'expired',
      'surplus',
      'other',
    ]);
    expect(ADMINISTRATION_GOODS_RECEIPT_ACTIONS).toEqual([
      'edit',
      'post',
      'cancel',
      'print',
      'signedCopy',
      'return',
    ]);
    expect(ADMINISTRATION_GOODS_RECEIPT_DRAFT_PROBLEMS).toEqual(['otherWarehouse']);
    // What a posting asks of the draft itself, beside what its order says of it (P5.8).
    expect(ADMINISTRATION_GOODS_RECEIPT_POST_PROBLEMS).toEqual(['noLines', 'missing', 'required']);
  });

  it('takes an order, a store, the note’s number, notes and lines, trimmed; a draft may hold no line yet', () => {
    expect(create.parse(body)).toEqual(body);
    const bare = { ...body, deliveryNoteNo: null, notes: null, lines: [] };
    expect(create.parse(bare)).toEqual(bare);
    expect(
      create.parse({
        ...body,
        deliveryNoteNo: ' 4471/ب ',
        notes: ' وصلت على دفعتين ',
        lines: [{ ...line, reason: ' كرتونة مبللة ', notes: ' الرف 2 ' }],
      }),
    ).toEqual({
      ...body,
      deliveryNoteNo: '4471/ب',
      notes: 'وصلت على دفعتين',
      lines: [{ ...line, reason: 'كرتونة مبللة', notes: 'الرف 2' }],
    });
    for (const missing of ['purchaseOrderId', 'warehouseId', 'lines']) {
      const rest = Object.fromEntries(Object.entries(body).filter(([key]) => key !== missing));
      expect(create.safeParse(rest).success, missing).toBe(false);
    }
  });

  it('delivers from one to a million, and accepts from none to all of it', () => {
    for (const [deliveredQty, acceptedQty, refused] of [
      [1, 1, []],
      [1, 0, []],
      [1_000_000, 1_000_000, []],
      [1_000_000, 0, []],
      [0, 0, ['lines.0.deliveredQty']],
      [1_000_001, 1, ['lines.0.deliveredQty']],
      [5, -1, ['lines.0.acceptedQty']],
      [5, 1.5, ['lines.0.acceptedQty']],
      [5, '3', ['lines.0.acceptedQty']],
      [5, 6, ['lines.0.acceptedQty']],
    ] as const) {
      expect(
        refusedAt({ poLineId: oid(5), deliveredQty, acceptedQty }),
        `${String(deliveredQty)} · ${String(acceptedQty)}`,
      ).toEqual(refused);
    }
  });

  it('takes a reason for goods that were refused alone, and a draft that does not give one yet', () => {
    const refusedPart = { poLineId: oid(5), deliveredQty: 10, acceptedQty: 7 };
    for (const extra of [
      {},
      { reasonCode: 'surplus' },
      { reasonCode: 'other' },
      { reason: 'كرتونة مبللة' },
      { reasonCode: 'other', reason: 'كرتونة مبللة' },
    ]) {
      expect(refusedAt({ ...refusedPart, ...extra }), JSON.stringify(extra)).toEqual([]);
    }
    expect(refusedAt({ ...whole, reasonCode: 'damaged' })).toEqual(['lines.0.reasonCode']);
    expect(refusedAt({ ...whole, reason: 'كرتونة مبللة' })).toEqual(['lines.0.reason']);
    expect(refusedAt({ ...whole, reasonCode: 'other', reason: 'كرتونة مبللة' })).toEqual([
      'lines.0.reasonCode',
      'lines.0.reason',
    ]);
    // More accepted than delivered is the one fault there: nothing can be said yet of what was refused.
    expect(refusedAt({ ...line, acceptedQty: 11 })).toEqual(['lines.0.acceptedQty']);
    expect(refusedAt({ ...line, reasonCode: 'lost' })).toEqual(['lines.0.reasonCode']);
  });

  it('refuses what the server sets: the branch, the supplier, the item, its unit, its price, what was refused and whether a store keeps it', () => {
    for (const extra of [
      { branchId: oid(2) },
      { supplierId: oid(3) },
      { currency: 'EGP' },
      { number: 'GRN-2026-000001' },
      { status: 'posted' },
    ]) {
      expect(create.safeParse({ ...body, ...extra }).success, JSON.stringify(extra)).toBe(false);
    }
    for (const extra of [
      { lineId: oid(9) },
      { itemId: oid(9) },
      { unitId: oid(9) },
      // By the name it is stored under, too.
      { unitPrice: 100 },
      { unitPriceMinor: 100 },
      { rejectedQty: 3 },
      { stockTracked: true },
    ]) {
      expect(refusedAt({ ...line, ...extra }), JSON.stringify(extra)).toEqual(['lines.0']);
    }
  });

  it('holds a hundred lines, and leaves a line named twice to the server, which says which one', () => {
    const lines = (count: number) =>
      Array.from({ length: count }, (_, i) => ({ ...line, poLineId: oid(i + 1) }));
    expect(create.safeParse({ ...body, lines: lines(100) }).success).toBe(true);
    expect(create.safeParse({ ...body, lines: lines(101) }).success).toBe(false);
    expect(update.safeParse({ version: 0, lines: lines(101) }).success).toBe(false);
    expect(refusedAt(line)).toEqual([]);
    expect(create.safeParse({ ...body, lines: [line, line] }).success).toBe(true);
    for (const [field, max] of [
      ['reason', 1000],
      ['notes', 500],
    ] as const) {
      expect(refusedAt({ ...line, [field]: 'أ'.repeat(max) })).toEqual([]);
      expect(refusedAt({ ...line, [field]: 'أ'.repeat(max + 1) })).toEqual([`lines.0.${field}`]);
    }
    for (const [deliveryNoteNo, taken] of [
      ['أ'.repeat(100), true],
      ['أ'.repeat(101), false],
      ['  ', false],
    ] as const) {
      expect(create.safeParse({ ...body, deliveryNoteNo }).success).toBe(taken);
      expect(update.safeParse({ version: 0, deliveryNoteNo }).success).toBe(taken);
    }
  });

  it('edits under a version: what is left out is kept, null clears, and the order and the store never change', () => {
    expect(update.parse({ version: 4 })).toEqual({ version: 4 });
    const edit = { version: 4, deliveryNoteNo: null, notes: null, lines: [line] };
    expect(update.parse(edit)).toEqual(edit);
    for (const refused of [
      { lines: [] },
      { version: -1 },
      { version: 4, purchaseOrderId: oid(1) },
      { version: 4, warehouseId: oid(2) },
      { version: 4, supplierId: oid(3) },
      { version: 4, lines: null },
    ]) {
      expect(update.safeParse(refused).success, JSON.stringify(refused)).toBe(false);
    }
  });

  it('is listed by status, store, supplier, order, item, days of posting and number, newest first and in no other order', () => {
    const query = ListAdministrationGoodsReceiptsQuerySchema;
    expect(query.parse({})).toEqual({ page: 1, pageSize: 25 });
    const filters = {
      warehouseId: oid(2),
      supplierId: oid(3),
      purchaseOrderId: oid(1),
      itemId: oid(5),
      from: '2026-01-01',
      to: '2026-01-31',
    };
    expect(query.parse({ ...filters, status: 'draft,posted', search: ' po-2026 ' })).toEqual({
      ...filters,
      status: ['draft', 'posted'],
      search: 'po-2026',
      page: 1,
      pageSize: 25,
    });
    for (const refused of [
      { status: 'pendingApproval' },
      { from: '2026-02-30' },
      { supplierId: 'SUP-00001' },
      { sortBy: 'number' },
      { branchId: oid(2) },
      { search: 'x'.repeat(201) },
    ]) {
      expect(query.safeParse(refused).success, JSON.stringify(refused)).toBe(false);
    }
  });

  it('the register’s file takes the register’s filters, its days optional, and no page (§8.3)', () => {
    const file = ExportAdministrationGoodsReceiptsQuerySchema;
    expect(file.parse({})).toEqual({});
    const filters = { warehouseId: oid(2), supplierId: oid(3), itemId: oid(5), from: '2026-01-01' };
    expect(file.parse({ ...filters, status: 'draft,posted', search: ' po-2026 ' })).toEqual({
      ...filters,
      status: ['draft', 'posted'],
      search: 'po-2026',
    });
    expect([...Object.keys(file.shape), 'page', 'pageSize'].sort()).toEqual(
      Object.keys(ListAdministrationGoodsReceiptsQuerySchema.shape).sort(),
    );
    for (const refused of [
      { page: '1' },
      { pageSize: '25' },
      { status: 'approved' },
      { to: '9999-12-31' },
      { branchId: oid(2) },
    ]) {
      expect(file.safeParse(refused).success, JSON.stringify(refused)).toBe(false);
    }
  });

  it('what is due at a store is asked by the store, the supplier, the order, and a word, and by no status, day or branch', () => {
    const query = ListAdministrationReceivableQuerySchema;
    expect(query.parse({})).toEqual({ page: 1, pageSize: 25 });
    const filters = { warehouseId: oid(2), supplierId: oid(3), purchaseOrderId: oid(1) };
    expect(query.parse({ ...filters, search: ' قطعه ', page: '2', pageSize: '100' })).toEqual({
      ...filters,
      search: 'قطعه',
      page: 2,
      pageSize: 100,
    });
    expect(query.safeParse({ search: 'أ'.repeat(200) }).success).toBe(true);
    for (const refused of [
      { search: 'أ'.repeat(201) },
      { warehouseId: 'OC-ST-A' },
      { supplierId: 'SUP-00001' },
      { purchaseOrderId: 'PO-2026-000001' },
      { page: 0 },
      { pageSize: 101 },
      // An issued order alone is due, and in one order: neither is the reader's to ask.
      { status: 'issued' },
      { sortBy: 'number' },
      { from: '2026-01-01' },
      { itemId: oid(5) },
      // The top bar says the branch, and never the query.
      { branchId: oid(2) },
    ]) {
      expect(query.safeParse(refused).success, JSON.stringify(refused)).toBe(false);
    }
  });
});

describe('a supplier return (P5 plan §4.1, §6.5; P5.7)', () => {
  const line = { grnLineId: oid(5), qty: 3, reasonCode: 'damaged' };
  const body = { goodsReceiptId: oid(1), lines: [line, { ...line, grnLineId: oid(6) }] };
  const create = CreateAdministrationSupplierReturnSchema;
  const update = UpdateAdministrationSupplierReturnSchema;
  /** Where a body of one such line is refused, on a create and on an edit alike. */
  const refusedAt = (sent: object) => {
    const lines = [sent];
    const [made, edited] = [
      create.safeParse({ ...body, lines }),
      update.safeParse({ version: 0, lines }),
    ].map((result) => (result.success ? [] : result.error.issues.map((i) => i.path.join('.'))));
    expect(edited).toEqual(made);
    return made;
  };

  it('names why goods go back, its acts, why it is not saved or not posted, and what becomes of them on the order', () => {
    expect(ADMINISTRATION_SUPPLIER_RETURN_REASONS).toEqual([
      'damaged',
      'offSpec',
      'expired',
      'entryError',
      'other',
    ]);
    expect(ADMINISTRATION_SUPPLIER_RETURN_ACTIONS).toEqual([
      'edit',
      'post',
      'cancel',
      'print',
      'signedCopy',
    ]);
    expect(ADMINISTRATION_SUPPLIER_RETURN_DRAFT_PROBLEMS).toEqual([
      'notPosted',
      'unknownLine',
      'duplicateLine',
      'qtyTooLarge',
      'mixed',
    ]);
    // 'mixed' is a save's alone, so no stored draft is; and a posted receipt stays posted.
    expect(ADMINISTRATION_SUPPLIER_RETURN_POST_PROBLEMS).toEqual([
      'noLines',
      'required',
      'qtyTooLarge',
      'unknownLine',
      'duplicateLine',
    ]);
    expect(ADMINISTRATION_RETURN_OUTCOMES).toEqual([
      'comesAgain',
      'reopensOrder',
      'backToRequests',
      'orderUnchanged',
    ]);
  });

  it('takes a receipt, notes and lines, trimmed; a draft may hold no line yet', () => {
    expect(create.parse(body)).toEqual(body);
    const bare = { ...body, notes: null, lines: [] };
    expect(create.parse(bare)).toEqual(bare);
    expect(
      create.parse({
        ...body,
        notes: ' أُعيد مع مندوب المورد ',
        lines: [{ ...line, reason: ' كرتونة مبللة ', notes: ' الرف 2 ' }],
      }),
    ).toEqual({
      ...body,
      notes: 'أُعيد مع مندوب المورد',
      lines: [{ ...line, reason: 'كرتونة مبللة', notes: 'الرف 2' }],
    });
    for (const missing of ['goodsReceiptId', 'lines']) {
      const rest = Object.fromEntries(Object.entries(body).filter(([key]) => key !== missing));
      expect(create.safeParse(rest).success, missing).toBe(false);
    }
    expect(create.safeParse({ ...body, goodsReceiptId: 'GRN-2026-000001' }).success).toBe(false);
  });

  it('gives back from one to a million of a line, in whole units', () => {
    for (const [qty, refused] of [
      [1, []],
      [1_000_000, []],
      [0, ['lines.0.qty']],
      [-1, ['lines.0.qty']],
      [1.5, ['lines.0.qty']],
      ['3', ['lines.0.qty']],
      [1_000_001, ['lines.0.qty']],
    ] as const) {
      expect(refusedAt({ ...line, qty }), String(qty)).toEqual(refused);
    }
  });

  it('asks a reason of every line, and leaves the words of «other» to the posting', () => {
    for (const reasonCode of ADMINISTRATION_SUPPLIER_RETURN_REASONS) {
      expect(refusedAt({ ...line, reasonCode }), reasonCode).toEqual([]);
    }
    expect(refusedAt({ grnLineId: oid(5), qty: 3 })).toEqual(['lines.0.reasonCode']);
    expect(refusedAt({ ...line, reasonCode: null })).toEqual(['lines.0.reasonCode']);
    // More came than was ordered: a reason to refuse goods at the door, and none to return them.
    expect(refusedAt({ ...line, reasonCode: 'surplus' })).toEqual(['lines.0.reasonCode']);
  });

  it('refuses what the server sets: the store, the order, the supplier, and each line’s item, unit and price', () => {
    for (const extra of [
      { warehouseId: oid(2) },
      { branchId: oid(2) },
      { purchaseOrderId: oid(3) },
      { supplierId: oid(3) },
      { currency: 'EGP' },
      { number: 'SRN-2026-000001' },
      { status: 'posted' },
    ]) {
      expect(create.safeParse({ ...body, ...extra }).success, JSON.stringify(extra)).toBe(false);
    }
    for (const extra of [
      { lineId: oid(9) },
      { poLineId: oid(9) },
      { itemId: oid(9) },
      { unitId: oid(9) },
      // By the name it is stored under, too.
      { unitPrice: 100 },
      { unitPriceMinor: 100 },
      { movedStock: true },
    ]) {
      expect(refusedAt({ ...line, ...extra }), JSON.stringify(extra)).toEqual(['lines.0']);
    }
  });

  it('holds a hundred lines, and leaves a line named twice to the server, which says which one', () => {
    const lines = (count: number) =>
      Array.from({ length: count }, (_, i) => ({ ...line, grnLineId: oid(i + 1) }));
    expect(create.safeParse({ ...body, lines: lines(100) }).success).toBe(true);
    expect(create.safeParse({ ...body, lines: lines(101) }).success).toBe(false);
    expect(update.safeParse({ version: 0, lines: lines(100) }).success).toBe(true);
    expect(update.safeParse({ version: 0, lines: lines(101) }).success).toBe(false);
    expect(create.safeParse({ ...body, lines: [line, line] }).success).toBe(true);
    for (const [field, max] of [
      ['reason', 1000],
      ['notes', 500],
    ] as const) {
      expect(refusedAt({ ...line, [field]: 'أ'.repeat(max) })).toEqual([]);
      expect(refusedAt({ ...line, [field]: 'أ'.repeat(max + 1) })).toEqual([`lines.0.${field}`]);
    }
    for (const [notes, taken] of [
      ['أ'.repeat(2000), true],
      ['أ'.repeat(2001), false],
    ] as const) {
      expect(create.safeParse({ ...body, notes }).success).toBe(taken);
      expect(update.safeParse({ version: 0, notes }).success).toBe(taken);
    }
  });

  it('edits under a version: what is left out is kept, null clears, and the receipt never changes', () => {
    expect(update.parse({ version: 4 })).toEqual({ version: 4 });
    const edit = { version: 4, notes: null, lines: [line] };
    expect(update.parse(edit)).toEqual(edit);
    for (const refused of [
      { lines: [] },
      { version: -1 },
      { version: 1.5 },
      { version: 4, goodsReceiptId: oid(1) },
      { version: 4, warehouseId: oid(2) },
      { version: 4, unitPrice: 100 },
      { version: 4, lines: null },
    ]) {
      expect(update.safeParse(refused).success, JSON.stringify(refused)).toBe(false);
    }
  });

  it('is listed by status, store, supplier, receipt, days of posting and number, newest first and in no other order', () => {
    const query = ListAdministrationSupplierReturnsQuerySchema;
    expect(query.parse({})).toEqual({ page: 1, pageSize: 25 });
    const filters = {
      warehouseId: oid(2),
      supplierId: oid(3),
      goodsReceiptId: oid(1),
      from: '2026-01-01',
      to: '2026-01-31',
    };
    expect(query.parse({ ...filters, status: 'draft,posted', search: ' grn-2026 ' })).toEqual({
      ...filters,
      status: ['draft', 'posted'],
      search: 'grn-2026',
      page: 1,
      pageSize: 25,
    });
    for (const refused of [
      { status: 'pendingApproval' },
      { from: '2026-02-30' },
      { goodsReceiptId: 'GRN-2026-000001' },
      { sortBy: 'number' },
      { branchId: oid(2) },
      // Neither is on the register: a return is found by its receipt.
      { purchaseOrderId: oid(1) },
      { itemId: oid(5) },
      { search: 'x'.repeat(201) },
    ]) {
      expect(query.safeParse(refused).success, JSON.stringify(refused)).toBe(false);
    }
  });

  it('what is left to return is asked of one receipt, and by nothing else', () => {
    const query = AdministrationReturnableLinesQuerySchema;
    expect(query.parse({ goodsReceiptId: oid(1) })).toEqual({ goodsReceiptId: oid(1) });
    for (const refused of [
      {},
      { goodsReceiptId: 'GRN-2026-000001' },
      { goodsReceiptId: oid(1), page: 1 },
      { goodsReceiptId: oid(1), branchId: oid(2) },
    ]) {
      expect(query.safeParse(refused).success, JSON.stringify(refused)).toBe(false);
    }
  });
});

describe('a material request (P6 plan §4.1, §6.1, §7.2; P6.1)', () => {
  const line = { itemId: oid(5), unitId: oid(6), qty: 3 };
  const body = { warehouseId: oid(1), lines: [line] };
  const create = CreateAdministrationMaterialRequestSchema;
  const update = UpdateAdministrationMaterialRequestSchema;

  it('is a draft, awaits a decision, then is approved, and ends rejected, cancelled or closed', () => {
    expect(ADMINISTRATION_MATERIAL_REQUEST_STATUSES).toEqual([
      'draft',
      'pendingApproval',
      'approved',
      'rejected',
      'cancelled',
      'closed',
    ]);
    // What the store gave out of it, beside its status: a closed one may have been given all or some.
    expect(ADMINISTRATION_MATERIAL_REQUEST_ISSUE_STATUSES).toEqual([
      'notIssued',
      'partiallyIssued',
      'fullyIssued',
    ]);
  });

  it('has a guard set for each act, for its store and for its issue state, which answers for every status', () => {
    const sets = [
      MR_CONTENT_EDITABLE,
      MR_APPROVAL_PENDING,
      MR_CANCELLABLE,
      MR_ISSUABLE,
      MR_HOLDS_WAREHOUSE,
      MR_SAYS_ISSUE,
    ];
    for (const set of sets) {
      expect(Object.keys(set)).toEqual([...ADMINISTRATION_MATERIAL_REQUEST_STATUSES]);
    }
    expect(
      sets.map((set) => ADMINISTRATION_MATERIAL_REQUEST_STATUSES.filter((status) => set[status])),
    ).toEqual([
      ['draft'],
      ['pendingApproval'],
      ['draft', 'pendingApproval', 'approved'],
      ['approved'],
      ['draft', 'pendingApproval', 'approved'],
      ['approved', 'closed'],
    ]);
  });

  it('names its acts, why one is held back, and why its draft is refused', () => {
    expect(ADMINISTRATION_MATERIAL_REQUEST_ACTIONS).toEqual([
      'edit',
      // P6.2.
      'submit',
      'decide',
      'return',
      'cancel',
      // P6.5.
      'cancelRemainder',
      'withdraw',
      // P6.3.
      'issue',
    ]);
    expect(ADMINISTRATION_MATERIAL_REQUEST_ACTION_REASONS).toEqual([
      'outOfReach',
      'notRequester',
      'separationOfDuties',
      'notYourStep',
      'decided',
      'draftIssue',
      'nothingIssued',
    ]);
    expect(ADMINISTRATION_MATERIAL_REQUEST_DRAFT_PROBLEMS).toEqual([
      'otherBranch',
      'notStocked',
      'unknownLine',
      'duplicateLine',
    ]);
    // What its submission, its decision and its cancel say beside them (P6.2).
    expect(ADMINISTRATION_MATERIAL_REQUEST_SUBMIT_PROBLEMS).toEqual([
      'noLines',
      'itemMissing',
      'itemInactive',
      'notStocked',
      'copyMoved',
    ]);
    expect(ADMINISTRATION_MATERIAL_REQUEST_DECISION_PROBLEMS).toBe(
      ADMINISTRATION_PURCHASE_REQUEST_DECISION_PROBLEMS,
    );
    expect(ADMINISTRATION_MATERIAL_REQUEST_CANCEL_PROBLEMS).toEqual(['decided', 'issued', 'draft']);
    // And the cancel of what is left of it, by one of two (P6.5).
    expect(ADMINISTRATION_MATERIAL_REQUEST_REMAINDER_PROBLEMS).toEqual([
      'nothingIssued',
      ...ADMINISTRATION_REQUEST_REMAINDER_PROBLEMS,
      'draft',
    ]);
    expect(ADMINISTRATION_MATERIAL_REQUEST_REMAINDER_DOORS).toEqual(['department', 'keeper']);
  });

  it('takes a store, notes and lines, trimmed; a draft may hold no line yet, and null is no note', () => {
    expect(create.parse(body)).toEqual(body);
    expect(create.parse({ warehouseId: oid(1), notes: null, lines: [] })).toEqual({
      warehouseId: oid(1),
      notes: null,
      lines: [],
    });
    expect(
      create.parse({ ...body, notes: ' للوردية ', lines: [{ ...line, notes: ' مقاس كبير ' }] }),
    ).toEqual({ ...body, notes: 'للوردية', lines: [{ ...line, notes: 'مقاس كبير' }] });
    for (const refused of [{ warehouseId: oid(1) }, { lines: [line] }]) {
      expect(create.safeParse(refused).success, JSON.stringify(refused)).toBe(false);
    }
  });

  it('refuses what the server sets, and what a material request does not say', () => {
    for (const extra of [
      { branchId: oid(2) },
      { departmentId: oid(2) },
      { requesterUserId: oid(2) },
      { number: 'MR-2026-000001' },
      { status: 'approved' },
      { issueStatus: 'fullyIssued' },
      // Of a purchase request alone.
      { neededBy: '2026-12-31' },
      { justification: 'نفد المخزون' },
    ]) {
      expect(create.safeParse({ ...body, ...extra }).success, JSON.stringify(extra)).toBe(false);
      expect(
        update.safeParse({ version: 0, ...extra }).success,
        `edit ${JSON.stringify(extra)}`,
      ).toBe(false);
    }
    for (const extra of [{ issuedQty: 1 }, { cancelledQty: 1 }, { itemName: tools }]) {
      const lines = [{ ...line, ...extra }];
      expect(create.safeParse({ ...body, lines }).success, JSON.stringify(extra)).toBe(false);
      expect(update.safeParse({ version: 0, lines }).success, JSON.stringify(extra)).toBe(false);
    }
  });

  it('says of each line the unit its quantity was written in, and a whole number from 1 to a million', () => {
    for (const unitId of [undefined, null, 'box']) {
      const lines = [{ ...line, unitId }];
      expect(create.safeParse({ ...body, lines }).success, String(unitId)).toBe(false);
      expect(update.safeParse({ version: 0, lines }).success, String(unitId)).toBe(false);
    }
    for (const [qty, taken] of [
      [0, false],
      [-1, false],
      [1.5, false],
      ['3', false],
      [1, true],
      [1_000_000, true],
      [1_000_001, false],
    ] as const) {
      expect(create.safeParse({ ...body, lines: [{ ...line, qty }] }).success, String(qty)).toBe(
        taken,
      );
    }
    // A create keeps no line; an item may stand on two.
    expect(create.safeParse({ ...body, lines: [{ ...line, lineId: oid(9) }] }).success).toBe(false);
    expect(create.safeParse({ ...body, lines: [line, line] }).success).toBe(true);
  });

  it('holds a hundred lines, and leaves a line named twice to the server, which says which one', () => {
    const lines = (count: number) => Array.from({ length: count }, () => line);
    expect(create.safeParse({ ...body, lines: lines(100) }).success).toBe(true);
    expect(create.safeParse({ ...body, lines: lines(101) }).success).toBe(false);
    expect(update.safeParse({ version: 0, lines: lines(101) }).success).toBe(false);
    const kept = { ...line, lineId: oid(9) };
    expect(update.safeParse({ version: 0, lines: [kept, kept] }).success).toBe(true);
  });

  it('edits under a version: what is left out is kept, null clears the notes, and the store may change', () => {
    expect(update.parse({ version: 4 })).toEqual({ version: 4 });
    const edit = {
      version: 4,
      warehouseId: oid(2),
      notes: null,
      lines: [{ ...line, lineId: oid(9) }, line],
    };
    expect(update.parse(edit)).toEqual(edit);
    for (const refused of [
      { lines: [] },
      { version: -1 },
      { version: '4' },
      { version: 4, warehouseId: null },
    ]) {
      expect(update.safeParse(refused).success, JSON.stringify(refused)).toBe(false);
    }
  });

  it('cancels under a version, with a reason that says something when it is given', () => {
    const cancel = CancelAdministrationMaterialRequestSchema;
    expect(cancel.parse({ version: 0 })).toEqual({ version: 0 });
    expect(cancel.parse({ version: 0, reason: ' طُلب مرتين ' })).toEqual({
      version: 0,
      reason: 'طُلب مرتين',
    });
    for (const refused of [{}, { version: 0, reason: ' ' }, { version: 0, status: 'draft' }]) {
      expect(cancel.safeParse(refused).success, JSON.stringify(refused)).toBe(false);
    }
  });

  it('goes to its chain under a version, and says nothing else; comes back with a reason that says something', () => {
    const submit = SubmitAdministrationMaterialRequestSchema;
    expect(submit.parse({ version: 3 })).toEqual({ version: 3 });
    for (const refused of [{}, { version: -1 }, { version: '3' }, { version: 3, number: 'x' }]) {
      expect(submit.safeParse(refused).success, JSON.stringify(refused)).toBe(false);
    }
    const send = ReturnAdministrationMaterialRequestSchema;
    expect(send.parse({ version: 3, reason: ' راجع الكميات ' })).toEqual({
      version: 3,
      reason: 'راجع الكميات',
    });
    for (const refused of [{ version: 3 }, { version: 3, reason: ' ' }, { reason: 'راجع' }]) {
      expect(send.safeParse(refused).success, JSON.stringify(refused)).toBe(false);
    }
  });

  it('is decided as every request is, its approval’s cuts among it (P6.0), and paged while it awaits that by nothing else', () => {
    expect(DecideAdministrationMaterialRequestSchema).toBe(
      DecideAdministrationPurchaseRequestSchema,
    );
    const query = ListAdministrationMaterialRequestsAwaitingDecisionQuerySchema;
    expect(query.parse({ page: '2', pageSize: '10' })).toEqual({ page: 2, pageSize: 10 });
    for (const refused of [{ status: 'draft' }, { warehouseId: oid(1) }, { sortBy: 'number' }]) {
      expect(query.safeParse(refused).success, JSON.stringify(refused)).toBe(false);
    }
  });

  it('is listed by both its statuses, store, department, its reader’s own, days of creation and number, and in no other order', () => {
    const query = ListAdministrationMaterialRequestsQuerySchema;
    expect(query.parse({})).toEqual({ page: 1, pageSize: 25 });
    expect(
      query.parse({
        status: 'draft,approved',
        issueStatus: 'notIssued,partiallyIssued',
        warehouseId: oid(1),
        departmentIds: `${oid(2)},${oid(3)}`,
        mine: 'true',
        from: '2026-01-01',
        to: '2026-01-31',
        search: ' mr-2026 ',
        pageSize: '50',
      }),
    ).toEqual({
      status: ['draft', 'approved'],
      issueStatus: ['notIssued', 'partiallyIssued'],
      warehouseId: oid(1),
      departmentIds: [oid(2), oid(3)],
      mine: true,
      from: '2026-01-01',
      to: '2026-01-31',
      search: 'mr-2026',
      page: 1,
      pageSize: 50,
    });
    for (const refused of [
      { status: 'posted' },
      { issueStatus: 'issued' },
      { mine: 'perhaps' },
      { from: '2026-02-30' },
      { sortBy: 'number' },
      { branchId: oid(2) },
      { pageSize: '101' },
    ]) {
      expect(query.safeParse(refused).success, JSON.stringify(refused)).toBe(false);
    }
  });

  it('asks for the stores a request may name by the draft that is edited, or by nothing', () => {
    const query = ListAdministrationRequestableWarehousesQuerySchema;
    expect(query.parse({})).toEqual({});
    expect(query.parse({ materialRequestId: oid(3) })).toEqual({ materialRequestId: oid(3) });
    for (const refused of [{ materialRequestId: 'x' }, { branchId: oid(2) }, { page: 1 }]) {
      expect(query.safeParse(refused).success, JSON.stringify(refused)).toBe(false);
    }
  });
});

describe('a stock issue (P6 plan §4.1, §6.2; P6.3)', () => {
  const line = { mrLineId: oid(5), qty: 3 };
  const body = {
    materialRequestId: oid(1),
    recipientEmployeeId: oid(7),
    lines: [line, { ...line, mrLineId: oid(6) }],
  };
  const create = CreateAdministrationStockIssueSchema;
  const update = UpdateAdministrationStockIssueSchema;
  /** Where a body of one such line is refused, on a create and on an edit alike. */
  const refusedAt = (sent: object) => {
    const lines = [sent];
    const [made, edited] = [
      create.safeParse({ ...body, lines }),
      update.safeParse({ version: 0, lines }),
    ].map((result) => (result.success ? [] : result.error.issues.map((i) => i.path.join('.'))));
    expect(edited).toEqual(made);
    return made;
  };

  it('names its acts and why it is neither saved nor posted', () => {
    // Once it is posted, and a print of its draft too: its paper, the copy of it that was signed, and a return.
    expect(ADMINISTRATION_STOCK_ISSUE_ACTIONS).toEqual([
      'edit',
      'post',
      'cancel',
      'print',
      'signedCopy',
      'return',
    ]);
    expect(ADMINISTRATION_STOCK_ISSUE_DRAFT_PROBLEMS).toEqual([
      'notIssuable',
      'unknownLine',
      'duplicateLine',
      'qtyTooLarge',
    ]);
    // A draft may have no line: a posting takes one at least.
    expect(ADMINISTRATION_STOCK_ISSUE_POST_PROBLEMS).toEqual([
      'noLines',
      ...ADMINISTRATION_STOCK_ISSUE_DRAFT_PROBLEMS,
    ]);
  });

  it('takes a request, whoever takes the goods, notes and lines, trimmed; a draft may hold no line yet', () => {
    expect(create.parse(body)).toEqual(body);
    const bare = { ...body, notes: null, lines: [] };
    expect(create.parse(bare)).toEqual(bare);
    expect(
      create.parse({ ...body, notes: ' يستلم صباحًا ', lines: [{ ...line, notes: ' الرف 2 ' }] }),
    ).toEqual({ ...body, notes: 'يستلم صباحًا', lines: [{ ...line, notes: 'الرف 2' }] });
    for (const missing of Object.keys(body)) {
      const rest = Object.fromEntries(Object.entries(body).filter(([key]) => key !== missing));
      expect(create.safeParse(rest).success, missing).toBe(false);
    }
    expect(create.safeParse({ ...body, materialRequestId: 'MR-2026-000001' }).success).toBe(false);
    expect(create.safeParse({ ...body, recipientEmployeeId: null }).success).toBe(false);
  });

  it('gives out from one to a million of a line, in whole units', () => {
    for (const [qty, refused] of [
      [1, []],
      [1_000_000, []],
      [0, ['lines.0.qty']],
      [-1, ['lines.0.qty']],
      [1.5, ['lines.0.qty']],
      ['3', ['lines.0.qty']],
      [1_000_001, ['lines.0.qty']],
    ] as const) {
      expect(refusedAt({ ...line, qty }), String(qty)).toEqual(refused);
    }
  });

  it('refuses what the server sets: the store, the department, the recipient’s name, and each line’s item and unit', () => {
    for (const extra of [
      { warehouseId: oid(2) },
      { branchId: oid(2) },
      { departmentId: oid(3) },
      { recipientName: 'منى سمير' },
      { number: 'ISS-2026-000001' },
      { status: 'posted' },
    ]) {
      expect(create.safeParse({ ...body, ...extra }).success, JSON.stringify(extra)).toBe(false);
    }
    for (const extra of [
      { lineId: oid(9) },
      { itemId: oid(9) },
      { unitId: oid(9) },
      { returnedQty: 1 },
      { unitPrice: 100 },
    ]) {
      expect(refusedAt({ ...line, ...extra }), JSON.stringify(extra)).toEqual(['lines.0']);
    }
  });

  it('holds a hundred lines, and leaves a line named twice to the server, which says which one', () => {
    const lines = (count: number) =>
      Array.from({ length: count }, (_, i) => ({ ...line, mrLineId: oid(i + 1) }));
    for (const [count, taken] of [
      [100, true],
      [101, false],
    ] as const) {
      expect(create.safeParse({ ...body, lines: lines(count) }).success).toBe(taken);
      expect(update.safeParse({ version: 0, lines: lines(count) }).success).toBe(taken);
    }
    expect(create.safeParse({ ...body, lines: [line, line] }).success).toBe(true);
    expect(refusedAt({ ...line, notes: 'أ'.repeat(500) })).toEqual([]);
    expect(refusedAt({ ...line, notes: 'أ'.repeat(501) })).toEqual(['lines.0.notes']);
    for (const [notes, taken] of [
      ['أ'.repeat(2000), true],
      ['أ'.repeat(2001), false],
    ] as const) {
      expect(create.safeParse({ ...body, notes }).success).toBe(taken);
      expect(update.safeParse({ version: 0, notes }).success).toBe(taken);
    }
  });

  it('edits under a version: what is left out is kept, null clears the notes, and the request never changes', () => {
    expect(update.parse({ version: 4 })).toEqual({ version: 4 });
    const edit = { version: 4, recipientEmployeeId: oid(8), notes: null, lines: [line] };
    expect(update.parse(edit)).toEqual(edit);
    for (const refused of [
      { lines: [] },
      { version: -1 },
      { version: 1.5 },
      { version: 4, materialRequestId: oid(1) },
      { version: 4, warehouseId: oid(2) },
      { version: 4, recipientEmployeeId: null },
      { version: 4, lines: null },
    ]) {
      expect(update.safeParse(refused).success, JSON.stringify(refused)).toBe(false);
    }
  });

  it('is listed by status, store, request, departments, recipient, item, days of posting and number, newest first and in no other order', () => {
    const query = ListAdministrationStockIssuesQuerySchema;
    expect(query.parse({})).toEqual({ page: 1, pageSize: 25 });
    const filters = {
      warehouseId: oid(2),
      materialRequestId: oid(1),
      recipientEmployeeId: oid(7),
      itemId: oid(5),
      from: '2026-01-01',
      to: '2026-01-31',
    };
    expect(
      query.parse({
        ...filters,
        status: 'draft,posted',
        departmentIds: `${oid(3)},${oid(4)}`,
        search: ' mr-2026 ',
      }),
    ).toEqual({
      ...filters,
      status: ['draft', 'posted'],
      departmentIds: [oid(3), oid(4)],
      search: 'mr-2026',
      page: 1,
      pageSize: 25,
    });
    for (const refused of [
      { status: 'pendingApproval' },
      { from: '2026-02-30' },
      { materialRequestId: 'MR-2026-000001' },
      { departmentIds: 'hr' },
      // One of its name in each branch: a list, and never one alone.
      { departmentId: oid(3) },
      { sortBy: 'number' },
      { branchId: oid(2) },
      { search: 'x'.repeat(201) },
    ]) {
      expect(query.safeParse(refused).success, JSON.stringify(refused)).toBe(false);
    }
  });

  it('what is left to issue is asked of one request, and by nothing else', () => {
    const query = AdministrationIssuableLinesQuerySchema;
    expect(query.parse({ materialRequestId: oid(1) })).toEqual({ materialRequestId: oid(1) });
    for (const refused of [
      {},
      { materialRequestId: 'MR-2026-000001' },
      { materialRequestId: oid(1), page: 1 },
      { materialRequestId: oid(1), warehouseId: oid(2) },
    ]) {
      expect(query.safeParse(refused).success, JSON.stringify(refused)).toBe(false);
    }
  });
});

describe('a stock return (P6 plan §4.1, §6.3; P6.4a)', () => {
  const line = { issueLineId: oid(5), qty: 3, condition: 'good', reasonCode: 'surplus' };
  const body = {
    stockIssueId: oid(1),
    returnedByEmployeeId: oid(7),
    lines: [line, { ...line, issueLineId: oid(6), condition: 'damaged', reasonCode: 'defective' }],
  };
  const create = CreateAdministrationStockReturnSchema;
  const update = UpdateAdministrationStockReturnSchema;
  /** Where a body of one such line is refused, on a create and on an edit alike. */
  const refusedAt = (sent: object) => {
    const lines = [sent];
    const [made, edited] = [
      create.safeParse({ ...body, lines }),
      update.safeParse({ version: 0, lines }),
    ].map((result) => (result.success ? [] : result.error.issues.map((i) => i.path.join('.'))));
    expect(edited).toEqual(made);
    return made;
  };

  it('names its acts, in what condition goods come back and why, and why it is neither saved nor posted', () => {
    expect(ADMINISTRATION_STOCK_RETURN_ACTIONS).toEqual([
      'edit',
      'post',
      'cancel',
      'print',
      'signedCopy',
    ]);
    expect(ADMINISTRATION_STOCK_RETURN_CONDITIONS).toEqual(['good', 'damaged']);
    expect(ADMINISTRATION_STOCK_RETURN_REASONS).toEqual([
      'surplus',
      'issuedInError',
      'defective',
      'other',
    ]);
    expect(ADMINISTRATION_STOCK_RETURN_DRAFT_PROBLEMS).toEqual([
      'notPosted',
      'unknownLine',
      'duplicateLine',
      'qtyTooLarge',
    ]);
    // A draft may have no line, and a reason that waits for its words: a posting takes neither.
    expect(ADMINISTRATION_STOCK_RETURN_POST_PROBLEMS).toEqual([
      'noLines',
      'required',
      ...ADMINISTRATION_STOCK_RETURN_DRAFT_PROBLEMS,
    ]);
  });

  it('takes an issue, whoever brings the goods, notes and lines, trimmed; a draft may hold no line yet', () => {
    expect(create.parse(body)).toEqual(body);
    const bare = { ...body, notes: null, lines: [] };
    expect(create.parse(bare)).toEqual(bare);
    expect(
      create.parse({
        ...body,
        notes: ' سُلّم صباحًا ',
        lines: [{ ...line, reasonCode: 'other', reason: ' تغيّر الطلب ', notes: ' الرف 2 ' }],
      }),
    ).toEqual({
      ...body,
      notes: 'سُلّم صباحًا',
      lines: [{ ...line, reasonCode: 'other', reason: 'تغيّر الطلب', notes: 'الرف 2' }],
    });
    for (const missing of Object.keys(body)) {
      const rest = Object.fromEntries(Object.entries(body).filter(([key]) => key !== missing));
      expect(create.safeParse(rest).success, missing).toBe(false);
    }
    expect(create.safeParse({ ...body, stockIssueId: 'ISS-2026-000001' }).success).toBe(false);
    expect(create.safeParse({ ...body, returnedByEmployeeId: null }).success).toBe(false);
  });

  it('brings back from one to a million of a line, in whole units, and says how and why', () => {
    for (const [change, refused] of [
      [{ qty: 1 }, []],
      [{ qty: 1_000_000 }, []],
      [{ qty: 0 }, ['lines.0.qty']],
      [{ qty: -1 }, ['lines.0.qty']],
      [{ qty: 1.5 }, ['lines.0.qty']],
      [{ qty: '3' }, ['lines.0.qty']],
      [{ qty: 1_000_001 }, ['lines.0.qty']],
      [{ condition: 'lost' }, ['lines.0.condition']],
      [{ condition: undefined }, ['lines.0.condition']],
      [{ reasonCode: 'wrongItem' }, ['lines.0.reasonCode']],
      [{ reasonCode: undefined }, ['lines.0.reasonCode']],
    ] as const) {
      expect(refusedAt({ ...line, ...change }), JSON.stringify(change)).toEqual(refused);
    }
  });

  it('leaves «other» without its words to the posting: a draft may be saved unfinished', () => {
    expect(refusedAt({ ...line, reasonCode: 'other' })).toEqual([]);
    // Words that say nothing are no words.
    expect(refusedAt({ ...line, reasonCode: 'other', reason: '   ' })).toEqual(['lines.0.reason']);
    expect(refusedAt({ ...line, reason: 'أ'.repeat(1000) })).toEqual([]);
    expect(refusedAt({ ...line, reason: 'أ'.repeat(1001) })).toEqual(['lines.0.reason']);
  });

  it('refuses what the server sets: the store, the department, the returner’s name, and each line’s item and unit', () => {
    for (const extra of [
      { warehouseId: oid(2) },
      { branchId: oid(2) },
      { departmentId: oid(3) },
      { returnedByName: 'منى سمير' },
      { number: 'RTN-2026-000001' },
      { status: 'posted' },
    ]) {
      expect(create.safeParse({ ...body, ...extra }).success, JSON.stringify(extra)).toBe(false);
    }
    for (const extra of [
      { lineId: oid(9) },
      { mrLineId: oid(9) },
      { itemId: oid(9) },
      { unitId: oid(9) },
      { unitPrice: 100 },
    ]) {
      expect(refusedAt({ ...line, ...extra }), JSON.stringify(extra)).toEqual(['lines.0']);
    }
  });

  it('holds a hundred lines, and leaves a line named twice to the server, which says which one', () => {
    const lines = (count: number) =>
      Array.from({ length: count }, (_, i) => ({ ...line, issueLineId: oid(i + 1) }));
    for (const [count, taken] of [
      [100, true],
      [101, false],
    ] as const) {
      expect(create.safeParse({ ...body, lines: lines(count) }).success).toBe(taken);
      expect(update.safeParse({ version: 0, lines: lines(count) }).success).toBe(taken);
    }
    expect(create.safeParse({ ...body, lines: [line, line] }).success).toBe(true);
    expect(refusedAt({ ...line, notes: 'أ'.repeat(500) })).toEqual([]);
    expect(refusedAt({ ...line, notes: 'أ'.repeat(501) })).toEqual(['lines.0.notes']);
    for (const [notes, taken] of [
      ['أ'.repeat(2000), true],
      ['أ'.repeat(2001), false],
    ] as const) {
      expect(create.safeParse({ ...body, notes }).success).toBe(taken);
      expect(update.safeParse({ version: 0, notes }).success).toBe(taken);
    }
  });

  it('edits under a version: what is left out is kept, null clears the notes, and the issue never changes', () => {
    expect(update.parse({ version: 4 })).toEqual({ version: 4 });
    const edit = { version: 4, returnedByEmployeeId: oid(8), notes: null, lines: [line] };
    expect(update.parse(edit)).toEqual(edit);
    for (const refused of [
      { lines: [] },
      { version: -1 },
      { version: 1.5 },
      { version: 4, stockIssueId: oid(1) },
      { version: 4, warehouseId: oid(2) },
      { version: 4, returnedByEmployeeId: null },
      { version: 4, lines: null },
    ]) {
      expect(update.safeParse(refused).success, JSON.stringify(refused)).toBe(false);
    }
  });

  it('is listed by status, store, issue, departments, days of posting and number, newest first and in no other order', () => {
    const query = ListAdministrationStockReturnsQuerySchema;
    expect(query.parse({})).toEqual({ page: 1, pageSize: 25 });
    const filters = {
      warehouseId: oid(2),
      stockIssueId: oid(1),
      from: '2026-01-01',
      to: '2026-01-31',
    };
    expect(
      query.parse({
        ...filters,
        status: 'draft,posted',
        departmentIds: `${oid(3)},${oid(4)}`,
        search: ' iss-2026 ',
      }),
    ).toEqual({
      ...filters,
      status: ['draft', 'posted'],
      departmentIds: [oid(3), oid(4)],
      search: 'iss-2026',
      page: 1,
      pageSize: 25,
    });
    for (const refused of [
      { status: 'pendingApproval' },
      { from: '2026-02-30' },
      { stockIssueId: 'ISS-2026-000001' },
      { departmentIds: 'hr' },
      // One of its name in each branch: a list, and never one alone.
      { departmentId: oid(3) },
      // A return names whoever handed the goods back, and is not looked up by them.
      { returnedByEmployeeId: oid(7) },
      { sortBy: 'number' },
      { branchId: oid(2) },
      { search: 'x'.repeat(201) },
    ]) {
      expect(query.safeParse(refused).success, JSON.stringify(refused)).toBe(false);
    }
  });

  it('what may still come back is asked of one issue, and by nothing else', () => {
    const query = AdministrationIssueReturnableLinesQuerySchema;
    expect(query.parse({ stockIssueId: oid(1) })).toEqual({ stockIssueId: oid(1) });
    for (const refused of [
      {},
      { stockIssueId: 'ISS-2026-000001' },
      { stockIssueId: oid(1), page: 1 },
      { stockIssueId: oid(1), warehouseId: oid(2) },
    ]) {
      expect(query.safeParse(refused).success, JSON.stringify(refused)).toBe(false);
    }
  });
});
