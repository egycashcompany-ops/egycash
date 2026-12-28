// What `administration-stock-exports.spec.ts` reads (P5 plan §12.2), over the stores, the people and the
// orders of `supplier-return-world.ts`: whoever takes a file, by each reach that decides what is in theirs;
// and stores in which one of each document moved something, every one posted by its own routes: an opening
// balance, a goods receipt, a supplier return and a stock adjustment. Beside them, a file as it is asked for
// and read, and the row that it leaves in the trail.
import request from 'supertest';
import { expect, vi } from 'vitest';
import {
  type AdministrationItemCategoryDto,
  type AdministrationItemDto,
  type AdministrationWarehouseDto,
} from '@ecms/contracts';
import { STOCK_ADJUSTMENT_APPROVAL_TYPE } from '../../../src/modules/administration/shared/approvals';
import { addDaysYmd, cairoYmd } from '../../../src/modules/administration/shared/cairo-day';
import { sheetOf, tableOf } from './csv-sheet';
import { begun, came, letGo, made, orderOf, posted, type Receipt } from './goods-receipt-world';
import {
  APPROVE,
  VIEW as ORDERS,
  answered,
  as,
  called,
  cut,
  read,
  signIn,
  trail,
  type Answer,
  type Named,
  type Order,
  type Person,
} from './order-closing-world';
import {
  back,
  begun as returnBegun,
  bootReturns,
  changeItem,
  posted as returnPosted,
  type Return,
  type ReturnWorld,
} from './supplier-return-world';

export const LISTS = 'administrationStock.view';
const FILES = ['administrationStock.export', 'administrationGoodsReceipt.export'];

export const BALANCES = '/stock-balances';
export const MOVEMENTS = '/stock-movements';
export const REGISTER = '/goods-receipts';
/** The days of all that is posted by today's clock, whichever side of a midnight it is. */
export const RANGE = `from=${addDaysYmd(cairoYmd(new Date()), -1)}&to=${addDaysYmd(cairoYmd(new Date()), 1)}`;

/** A document that moved something, as its posting answered it. */
export interface Moved {
  id: string;
  number: string;
  postedAt: string;
}

export interface StockExportWorld extends ReturnWorld {
  /** Two who count what a store began with, each posting what the other wrote. */
  ola: Named;
  tarek: Named;
  /** Whoever holds the files' keys and reads no order: over A, over B, and over the company. */
  near: Person;
  far: Person;
  whole: Person;
  /** The same with the orders of a branch, A's or B's, and with those of the company, in Arabic. */
  buyerA: Person;
  buyerB: Person;
  arab: Person;
  /** The files' keys over the company, beside the one that decides an order; and over their own things. */
  decider: Person;
  own: Person;
  /** «نظافة», which nothing is filed under but by its two subcategories: soap in one, the rest in the other. */
  cleaning: AdministrationItemCategoryDto;
  soap: AdministrationItemDto;
  mop: AdministrationItemDto;
  /** Named as a spreadsheet would run a formula, and as it would read a day; in a store named by digits. */
  odd: AdministrationItemDto;
  /** What moved, the oldest first: what three stores began with, what came to A and to B, what went back. */
  opened: readonly [ofA: Moved, ofB: Moved, ofKiosk: Moved];
  order: Order;
  inA: Receipt;
  inB: Receipt;
  gone: Return;
  put: Moved;
}

let here: StockExportWorld;

export type Counted = readonly (readonly [
  item: Pick<AdministrationItemDto, 'id' | 'unitId'>,
  qty: number,
  unitCost?: number,
])[];
/** What a store began with: posted by one of the two, and written by the other. */
export const openedWith = async (
  store: { id: string },
  counted: Counted,
  by: 'ola' | 'tarek' = 'tarek',
): Promise<Moved> => {
  const { id, version } = answered<{ id: string; version: number }>(
    await as(by === 'tarek' ? here.ola : here.tarek).post('/opening-balances', {
      ...{ warehouseId: store.id, asOfDate: cairoYmd(new Date()) },
      lines: counted.map(([{ id: itemId, unitId }, qty, unitCost = null]) => ({
        ...{ itemId, unitId, qty, unitCost },
      })),
    }),
    201,
  );
  return answered(await as(here[by]).post(`/opening-balances/${id}/post`, { version }));
};

/** Stock put right in a store: written with its evidence, and approved by the manager, which posts it. */
const putRight = async (
  salma: Person,
  store: { id: string },
  lines: readonly Record<string, unknown>[],
): Promise<Moved> => {
  type Read = { id: string; version: number };
  const act = async ({ id, version }: Read, who: Person, name: string, body = {}) =>
    answered<Read & Moved>(
      await as(who).post(`/stock-adjustments/${id}/${name}`, { version, ...body }),
    );
  const { id, version } = answered<Read>(
    await as(salma).post('/stock-adjustments', { warehouseId: store.id, lines }),
    201,
  );
  const shown = answered<Read>(
    await as(salma).upload(
      `/stock-adjustments/${id}/attachments`,
      { label: 'محضر التلف', version: String(version) },
      { buffer: Buffer.from('%PDF-1.4 x'), filename: 'x.pdf', contentType: 'application/pdf' },
    ),
    201,
  );
  return act(await act(shown, salma, 'submit'), here.affairs, 'decide', { decision: 'approved' });
};

/** Who takes a file, beside whoever this world has already. */
const people = async ({ atA, atB, world }: ReturnWorld) => {
  const opens = [LISTS, 'administrationStock.openBalance'];
  const arab = await signIn('files-arabic', [...FILES, ORDERS], 'organization', atA);
  answered(
    await request(world.app)
      .patch('/api/v1/auth/me/preferences')
      .set('Authorization', `Bearer ${arab.token}`)
      .send({ locale: 'ar' }),
  );
  return {
    ola: await called(await signIn('ola', opens, 'organization', atA), ['علا', 'Ola']),
    tarek: await called(await signIn('tarek', opens, 'organization', atA), ['طارق', 'Tarek']),
    near: await signIn('files-a', FILES, 'branch', atA),
    far: await signIn('files-b', FILES, 'branch', atB),
    whole: await signIn('files-company', FILES, 'organization', atB),
    buyerA: await signIn('files-buyer-a', [...FILES, ORDERS], 'branch', atA),
    buyerB: await signIn('files-buyer-b', [...FILES, ORDERS], 'branch', atB),
    // The language is the login's, so it is asked for again.
    arab: { ...arab, token: await world.login(arab.email) },
    decider: await signIn('files-decider', [...FILES, APPROVE], 'organization', atA),
    own: await signIn('files-own', [...FILES, ORDERS], 'own', atA),
  };
};

/** The items that no other world has, and the least that a store should have of three that they have. */
const items = async ({ paper, pen, toner }: ReturnWorld) => {
  const category = (ar: string, en: string, parentId: string | null = null) =>
    made<AdministrationItemCategoryDto>('/item-categories', { name: { ar, en }, parentId });
  const item = (ar: string, en: string, under: { id: string }) =>
    made<AdministrationItemDto>('/items', {
      ...{ name: { ar, en }, categoryId: under.id, unitId: paper.unitId },
    });
  const cleaning = await category('نظافة', 'Cleaning');
  const soaps = await category('صابون', 'Soaps', cleaning.id);
  const tools = await category('أدوات', 'Tools', cleaning.id);
  for (const [one, minQty] of [
    [paper, 5],
    [pen, 10],
    [toner, 5],
  ] as const) {
    await changeItem(one, { minQty });
  }
  return {
    cleaning,
    soap: await item('صابون سائل', 'Liquid soap', soaps),
    mop: await item('ممسحة', 'Mop', tools),
    odd: await item('=1+1', '1/2', tools),
  };
};

export const bootStockExports = async (label: string): Promise<StockExportWorld> => {
  const world = await bootReturns(label);
  here = { ...world, ...(await people(world)), ...(await items(world)) } as StockExportWorld;
  const { affairs, atA, mona, mop, odd, paper, pen, soap, storeA, storeB, toner, visit } = here;
  await called(affairs, ['سلوى', 'Salwa']);
  const rights = ['administrationStockAdjustment.view', 'administrationStockAdjustment.create'];
  const salma = await signIn('salma', rights, 'branch', atA);
  // One rung over the company, for whatever store is put right.
  answered(
    await request(world.world.app)
      .put('/api/v1/platform/approvals')
      .set('Authorization', `Bearer ${world.world.adminToken}`)
      .send({
        ...{ requestType: STOCK_ADJUSTMENT_APPROVAL_TYPE, isActive: true, basedOn: null },
        ...{ departmentCatalogId: null, branchId: null },
        steps: [
          {
            permissionKey: 'administrationStockAdjustment.approve',
            ...{ level: 'organization', label: null },
          },
        ],
      }),
  );
  const kiosk = await made<AdministrationWarehouseDto>('/warehouses', {
    ...{ code: '007', name: { ar: 'كشك', en: 'Kiosk' }, branchId: atA.branchId, type: 'main' },
  });

  const opened = [
    await openedWith(storeA, [
      [soap, 2],
      [mop, 5, 12.5],
    ]),
    await openedWith(storeB, [[soap, 7]]),
    await openedWith(kiosk, [[odd, 3]]),
  ] as const;
  const order = await orderOf([
    [paper, 10],
    [toner, 4, storeB],
    [pen, 40],
    [visit, 2],
  ]);
  // Of one line so many came, were taken in, refused and given back that no two of the four are one.
  const wet = { reasonCode: 'damaged', reason: '=2+2 مبلل' };
  const inA = await posted(
    await begun(order, [came(order, 0, 9, 6, wet), came(order, 2, 10), came(order, 3, 2)], {
      deliveryNoteNo: '0012',
    }),
  );
  const inB = await posted(
    await begun(order, [came(order, 1, 3)], { deliveryNoteNo: 'B-7' }, storeB),
  );
  const receipt = { ...inA, number: inA.number ?? '', order, storeId: storeA.id };
  const gone = await returnPosted(await returnBegun(receipt, [back(receipt, 0, 2)]));
  const put = await putRight(salma, storeA, [
    {
      ...{ itemId: soap.id, unitId: soap.unitId, kind: 'writeOff', qty: 2 },
      ...{ reasonCode: 'damaged', reason: '-1 عبوة' },
    },
    {
      ...{ itemId: mop.id, unitId: mop.unitId, kind: 'adjustmentIn', qty: 1 },
      ...{ reasonCode: 'entryCorrection' },
    },
  ]);
  answered(await cut(await read(order), [[2, 5]]));
  // And in the register: a draft with no line, another with one, and one that was let go of.
  await begun(order);
  await begun(order, [came(order, 2, 5)]);
  answered(await letGo(mona, await begun(order, [came(order, 0, 1)])));
  here = { ...here, opened, order, inA, inB, gone, put };
  return here;
};

// ── A file ──────────────────────────────────────────────────────────────────

export const exported = (
  path: string,
  who: { token: string },
  query = '',
  activeBranchId?: string,
): Promise<Answer> => as(who, activeBranchId).get(`${path}/export?${query}`);
/** Each row as one line, its cells apart by a bar: the headings first. */
export const linesOf = async (res: Answer): Promise<string[]> =>
  (await tableOf(res)).map((row) => row.join(' | '));
export const headingsOf = async (res: Answer): Promise<string[]> => (await tableOf(res))[0] ?? [];
/** Of each row, the cells under these headings. */
export const cellsOf = async (res: Answer, ...headings: string[]): Promise<string[]> =>
  (await sheetOf(res)).map((row) => headings.map((name) => row[name] ?? '(no column)').join(' | '));

/** The trail's rows of the files asked with `filter`, once `n` landed: each does after its file. */
export const takenOf = async (
  entity: 'stock' | 'goodsReceipt',
  filter: Record<string, unknown>,
  n: number,
): ReturnType<typeof trail> => {
  const rows = async () =>
    (await trail(entity, { id: 'export' })).filter(({ changes }) =>
      changes.some(({ field, new: said }) => field === 'filter' && said === JSON.stringify(filter)),
    );
  await vi.waitFor(async () => expect(await rows()).toHaveLength(n), {
    timeout: 10_000,
    interval: 20,
  });
  return rows();
};

/** The day and the hour in Cairo that a document's movements say. */
export const whenOf = ({ postedAt }: { postedAt: string | null }): string => {
  const at = new Date(postedAt ?? Number.NaN);
  const clock = { timeZone: 'Africa/Cairo', hour: '2-digit', minute: '2-digit' } as const;
  return `${cairoYmd(at)} | ${at.toLocaleTimeString('en-GB', clock)}`;
};
export const dayOf = (doc: { postedAt: string | null }): string => whenOf(doc).slice(0, 10);
