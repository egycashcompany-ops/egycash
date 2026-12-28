// What `administration-stock-reports.spec.ts` reads (P5 plan §12.2), over the stores and the people of
// `stock-export-world.ts`: paper that came into three stores and went back out of two of them, each movement
// posted by its document's own route at an instant that the server's clock was set to, on either side of the
// midnights that a card is cut by; and whoever reads a card by each reach that decides what is on theirs.
import { once } from 'node:events';
import http from 'node:http';
import { type AddressInfo } from 'node:net';
import { type Express } from 'express';
import { expect, vi } from 'vitest';
import {
  type AdministrationItemCardDto,
  type AdministrationItemCardRowDto,
  type AdministrationWarehouseCardDto,
  type AdministrationWarehouseDto,
} from '@ecms/contracts';
import { begun, came, orderOf, posted, type Receipt } from './goods-receipt-world';
import { answered, as, signIn, type Answer, type Order, type Person } from './order-closing-world';
import {
  LISTS,
  bootStockExports,
  openedWith,
  type Moved,
  type StockExportWorld,
} from './stock-export-world';
import {
  back,
  begun as returnBegun,
  posted as returnPosted,
  storeOf,
  type Return,
} from './supplier-return-world';

export const FILES = 'administrationStock.export';
export const ITEM_CARD = '/reports/item-card';
export const STORE_CARD = '/reports/warehouse-card';
/** A day in winter time, which begins at ten at night by UTC, and one in summer time, an hour before it. */
export const [WINTER, SUMMER] = ['2026-01-20', '2026-07-01'];

export interface StockCardWorld extends StockExportWorld {
  /** Whoever reads the stock and none of its documents: A's stores by three reaches, B's, and their own. */
  ofA: Person;
  ofUnit: Person;
  ofSection: Person;
  ofB: Person;
  ofNone: Person;
  /** A's two stores, the second named as a spreadsheet would read a formula, and a day; and what moved, the oldest first. */
  first: AdministrationWarehouseDto;
  second: AdministrationWarehouseDto;
  inFirst: readonly Moved[];
  inSecond: readonly Moved[];
  /** The same of B's store. */
  inFar: readonly Moved[];
  /** The store that holds the oddly named item, and nothing else. */
  kiosk: { id: string };
  /** The order that the paper was bought on. */
  bought: Order;
}

/** What `act` does while the server's clock stands at an instant, to the millisecond. */
export const standingAt = async <T>(at: string, act: () => Promise<T>): Promise<T> => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(at) });
  try {
    return await act();
  } finally {
    vi.useRealTimers();
  }
};
/** The same document, whose number and hour are there now. */
const moved = <T extends { id: string; number: string | null; postedAt: string | null }>(
  doc: T,
): T & Moved => {
  const { number, postedAt } = doc;
  if (number === null || postedAt === null) throw new Error('it was posted');
  return { ...doc, number, postedAt };
};
/** So many of an order's line, taken into its store as the server's clock stands at `at`. */
export const cameAt = async (
  at: string,
  order: Order,
  place: number,
  qty: number,
  store: { id: string },
): Promise<Receipt & Moved> => {
  const draft = await begun(order, [came(order, place, qty)], {}, store);
  return moved(await standingAt(at, () => posted(draft)));
};
/** So many of what came on a receipt, given back as the server's clock stands at `at`. */
export const wentAt = async (
  at: string,
  order: Order,
  receipt: Receipt & Moved,
  qty: number,
): Promise<Return & Moved> => {
  const of = { ...receipt, order, storeId: receipt.warehouse.warehouseId };
  const draft = await returnBegun(of, [back(of, 0, qty)]);
  return moved(await standingAt(at, () => returnPosted(draft)));
};

export const bootStockCards = async (label: string): Promise<StockCardWorld> => {
  const world = await bootStockExports(label);
  const { atA, atB, paper, storeB } = world;
  const first = await storeOf();
  const second = await storeOf({ name: { ar: '-مخزن الحي', en: '3/4' } });
  const bought = await orderOf([
    [paper, 40, first],
    [paper, 60, second],
    [paper, 50, storeB],
  ]);

  // On the last instant of the day before, on the first of the day and on its last, and on the first after it.
  const opened = await standingAt('2026-01-19T21:59:59.999Z', () =>
    openedWith(first, [[paper, 10]]),
  );
  const one = await cameAt('2026-01-19T22:00:00.000Z', bought, 0, 5, first);
  const two = await wentAt('2026-01-20T21:59:59.999Z', bought, one, 3);
  const three = await cameAt('2026-01-20T22:00:00.000Z', bought, 0, 4, first);
  const four = await cameAt('2026-06-30T20:59:59.999Z', bought, 0, 1, first);
  const five = await wentAt('2026-06-30T21:00:00.000Z', bought, one, 2);
  const six = await cameAt('2026-07-01T20:59:59.999Z', bought, 0, 6, first);
  const seven = await wentAt('2026-07-01T21:00:00.000Z', bought, six, 5);

  const more = await cameAt('2026-06-30T09:00:00.000Z', bought, 1, 40, second);
  const less = await wentAt('2026-07-01T10:00:00.000Z', bought, more, 20);
  const far = [
    await cameAt('2026-06-30T09:30:00.000Z', bought, 2, 30, storeB),
    await cameAt('2026-07-01T09:30:00.000Z', bought, 2, 7, storeB),
  ];
  const [held] = answered<{ warehouseId: string }[]>(
    await as(world.auditor).get(`/stock-balances?itemId=${world.odd.id}`),
  );
  return {
    ...world,
    kiosk: { id: held?.warehouseId ?? '' },
    ofA: await signIn('cards-a', [LISTS], 'branch', atA),
    ofUnit: await signIn('cards-unit', [LISTS, FILES], 'department', atA),
    ofSection: await signIn('cards-section', [LISTS, FILES], 'section', atA),
    ofB: await signIn('cards-b', [LISTS], 'branch', atB),
    ofNone: await signIn('cards-own', [LISTS, FILES], 'own', atA),
    ...{ first, second, bought },
    inFirst: [opened, one, two, three, four, five, six, seven],
    inSecond: [more, less],
    inFar: far,
  };
};

// ── A card ──────────────────────────────────────────────────────────────────

/** A card's answer as it is read: the card, and its page. */
export interface Card<T> {
  data: T;
  meta: { page: number; pageSize: number; totalItems: number; totalPages: number };
}
export const asked = (
  path: string,
  who: { token: string },
  query: string,
  activeBranchId?: string,
): Promise<Answer> => as(who, activeBranchId).get(`${path}?${query}`);
export const cardOf = async <T>(...of: Parameters<typeof asked>): Promise<Card<T>> => {
  const res = await asked(...of);
  expect(answered(res)).toBeDefined();
  return res.body as Card<T>;
};

type Asked = [who: { token: string }, query: string, activeBranchId?: string];
export const itemCard = (...of: Asked): Promise<Card<AdministrationItemCardDto>> =>
  cardOf(ITEM_CARD, ...of);
export const storeCard = (...of: Asked): Promise<Card<AdministrationWarehouseCardDto>> =>
  cardOf(STORE_CARD, ...of);

/** What a movement did to the balance: below nought where it took. */
export const signed = ({ direction, qty }: AdministrationItemCardRowDto): number =>
  direction === 'in' ? qty : -qty;
/** A card in figures: what it opens with, what each movement did, and what it closes with. */
export const figures = ({ data }: Card<AdministrationItemCardDto>): [number, number[], number] => [
  data.openingQty,
  data.rows.map(signed),
  data.closingQty,
];
export const after = ({ data }: Card<AdministrationItemCardDto>): number[] =>
  data.rows.map(({ balanceAfter }) => balanceAfter);

/**
 * A file asked over a wire by a reader slower than it, who leaves once `pieces` of it came: the last of them
 * filled the response, which waits for them to make room and is told that they went. How many lines they had.
 */
export const leftAfter = async (
  app: Express,
  who: { token: string },
  path: string,
  pieces: number,
): Promise<number> => {
  const server = http.createServer((req, res) => {
    const write = res.write.bind(res) as (chunk: string) => boolean;
    let sent = 0;
    res.write = ((chunk: string) => {
      write(chunk);
      sent += 1;
      return sent < pieces;
    }) as typeof res.write;
    app(req, res);
  });
  await once(server.listen(0), 'listening');
  try {
    const { port } = server.address() as AddressInfo;
    const asks = http.get({
      ...{ port, path: `/api/v1/administration${path}` },
      headers: { Authorization: `Bearer ${who.token}` },
    });
    const [res] = (await once(asks, 'response')) as [http.IncomingMessage];
    // What is broken off is an error of its reader's.
    for (const one of [asks, res]) one.on('error', () => undefined);
    let lines = 0;
    await new Promise<void>((done) => {
      res.once('close', done);
      res.setEncoding('utf8').on('data', (chunk: string) => {
        lines += chunk.split('\n').length - 1;
        if (lines >= pieces) asks.destroy();
      });
    });
    return lines;
  } finally {
    server.closeAllConnections();
    server.close();
  }
};
