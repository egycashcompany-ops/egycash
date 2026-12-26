// The Administrative Affairs warehouse contracts, pinned (design §2.3.5, §19.4, §19.7): every write
// schema is strict, so an unknown key — a client-sent `nameKey`, a stock figure, a branch on an
// update — is refused instead of dropped; the types are OD-10's closed list; the code is typed in
// the org units' pattern; the branch is set once, at the create, and never sent again; the list's
// branch only narrows. And the refusal vocabulary the screens word is exactly §5.15's.
import { describe, expect, it } from 'vitest';
import { ErrorCodes } from '../errors/index.js';
import {
  ADMINISTRATION_DEACTIVATION_PROBLEMS,
  ADMINISTRATION_MOVEMENT_LEGS,
  ADMINISTRATION_POSTING_STATUSES,
  ADMINISTRATION_STOCK_BALANCE_LEVELS,
  ADMINISTRATION_STOCK_BUCKETS,
  ADMINISTRATION_STOCK_DIRECTIONS,
  ADMINISTRATION_STOCK_DOCUMENT_KINDS,
  ADMINISTRATION_STOCK_LEG_PROBLEMS,
  ADMINISTRATION_STOCK_MOVEMENT_KINDS,
  ADMINISTRATION_STOCK_RANGE_MAX_DAYS,
  ADMINISTRATION_WAREHOUSE_TYPES,
  CreateAdministrationWarehouseSchema,
  ListAdministrationStockBalancesQuerySchema,
  ListAdministrationStockMovementsQuerySchema,
  ListAdministrationWarehousesQuerySchema,
  POSTING_CONTENT_EDITABLE,
  POSTING_HOLDS_WAREHOUSE,
  POSTING_IS_POSTED,
  UpdateAdministrationWarehouseSchema,
  directionOf,
  isBelowMin,
} from './administration-warehouses.js';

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
  it('is six kinds, each with one leg on hand: what comes in and what goes out', () => {
    const legs = ADMINISTRATION_STOCK_MOVEMENT_KINDS.map((kind) => [
      kind,
      ADMINISTRATION_MOVEMENT_LEGS[kind],
    ]);
    const onHand = (direction: 'in' | 'out') => [{ bucket: 'onHand', direction }];
    expect(legs).toEqual([
      ['openingBalance', onHand('in')],
      ['goodsReceipt', onHand('in')],
      ['supplierReturn', onHand('out')],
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

  it('comes from four documents, named as their entity types', () => {
    expect(ADMINISTRATION_STOCK_DOCUMENT_KINDS).toEqual([
      'goodsReceipt',
      'supplierReturn',
      'openingBalance',
      'stockAdjustment',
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
    for (const refused of [
      {},
      { from: '2026-03-01' },
      { ...days, kinds: 'issue' },
      { ...days, warehouseId: `${oid(1)},${oid(2)}` },
      { ...days, sortDir: 'asc' },
    ]) {
      expect(query.safeParse(refused).success, JSON.stringify(refused)).toBe(false);
    }
  });
});

describe('a document that posts once (P5 plan §7.2, §7.5)', () => {
  const answers = (set: Readonly<Record<string, boolean>>) =>
    ADMINISTRATION_POSTING_STATUSES.filter((status) => set[status]);

  it('is a draft, posted or cancelled, and each guard set answers for every one of them', () => {
    expect(ADMINISTRATION_POSTING_STATUSES).toEqual(['draft', 'posted', 'cancelled']);
    for (const set of [POSTING_CONTENT_EDITABLE, POSTING_IS_POSTED, POSTING_HOLDS_WAREHOUSE]) {
      expect(Object.keys(set)).toEqual([...ADMINISTRATION_POSTING_STATUSES]);
    }
  });

  it('changes as a draft alone, is of record once posted, and holds its store until then', () => {
    expect(answers(POSTING_CONTENT_EDITABLE)).toEqual(['draft']);
    expect(answers(POSTING_IS_POSTED)).toEqual(['posted']);
    expect(answers(POSTING_HOLDS_WAREHOUSE)).toEqual(['draft']);
  });
});
