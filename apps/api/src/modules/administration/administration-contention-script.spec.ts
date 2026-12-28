// `scripts/measure-purchase-request-contention.mjs`, its goods receipts (P5 plan §12.4; RK-33; P5.11b), run
// as an operator runs it, in a process of its own, against an API that this file plays: what it posts it
// posts for good, so nothing may be written before all of it was checked, nor without `--write`, nor from a
// shell that runs as production. What a hundred lines take is for a real database to say, not for this file.
import { execFile } from 'node:child_process';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

const SCRIPT = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../../../../../scripts/measure-purchase-request-contention.mjs',
);
const ROOT = '/api/v1/administration';
const each = (count: number, what: string) =>
  Array.from({ length: count }, (_, i) => `${what}-${String(i + 1)}`);
const FOCALS = each(10, 'focal');
const KEEPERS = each(5, 'keeper');
const ORDERS = each(5, 'order');
const STORE = 'store-1';
/** What has the run order from an award too, between the requests and the receipts. */
const AWARD = { ECMS_BUYER_TOKEN: 'buyer-1', ECMS_AWARDED_RFQ_ID: 'rfq-1' };

interface Asked {
  method: string;
  path: string;
  /** Whose token it came with. */
  who: string;
  body: Record<string, unknown>;
}
interface Answer {
  /** None: the connection is cut, and no answer comes. */
  status: number | null;
  data?: unknown;
  /** How long it is held back. */
  lateMs?: number;
}

let server: Server;
/** Everything the script asked, in the order it came. */
let asked: Asked[];
/** What a case has the API answer otherwise than it does here. */
let otherwise: (ask: Asked) => Answer | undefined;
/** The postings that wait for the others, and the most of them there were at once. */
let posting: { waiting: (() => void)[]; most: number };

/** An order's lines due at one store: a hundred and one, of which one has nothing to come. */
const due = (purchaseOrderId: string, over: object = {}, item = 'item') => ({
  purchaseOrderId,
  warehouse: { warehouseId: STORE },
  mayPost: true,
  lines: Array.from({ length: 101 }, (_, i) => ({
    poLineId: `${purchaseOrderId}-line-${String(i)}`,
    itemId: `${item}-${String(i)}`,
    itemCode: `${item.toUpperCase()}-${String(i)}`,
    toComeQty: i === 0 ? 0 : 3,
  })),
  ...over,
});

/** How many times this was sent to `path` so far, the one being answered included. */
const sentTo = (path: string) =>
  asked.filter((ask) => ask.method === 'POST' && ask.path === path).length;

const answer = ({ method, path }: Asked): Answer => {
  const { pathname, searchParams } = new URL(path, 'http://api');
  const [, group = '', id = '', act = ''] = pathname.split('/');
  if (method === 'GET') {
    if (group === 'items') {
      const item = { id: 'item-1', stockTracked: true, isActive: true };
      return { status: 200, data: id === '' ? [item] : item };
    }
    if (id === 'receivable') {
      return { status: 200, data: [due(searchParams.get('purchaseOrderId') ?? '')] };
    }
    if (group === 'warehouses') return { status: 200, data: [{ id: STORE }] };
    if (id === 'award') {
      const sources = [{ purchaseRequestId: 'request-1', prLineId: 'request-line-1', openQty: 10 }];
      const lines = [{ quotationLineId: 'offer-line-1', orderableQty: 10, sources }];
      const offers = [{ quotationId: 'quotation-1', expired: false, lines }];
      return { status: 200, data: { offers } };
    }
    return { status: 200, data: [] };
  }
  if (act === '') {
    return { status: 201, data: { id: `${group}-${String(sentTo(path))}`, version: 4 } };
  }
  return { status: 200, data: { number: `GRN-2026-00000${id.split('-').at(-1) ?? ''}` } };
};

const bodyOf = async (req: IncomingMessage): Promise<Record<string, unknown>> => {
  let text = '';
  for await (const chunk of req) text += String(chunk);
  return text === '' ? {} : (JSON.parse(text) as Record<string, unknown>);
};

/** Holds a posting until all five are here, or for long enough to show that they never are. */
const together = (): Promise<void> =>
  new Promise((go) => {
    posting.waiting.push(go);
    posting.most = Math.max(posting.most, posting.waiting.length);
    if (posting.waiting.length === KEEPERS.length) {
      for (const one of posting.waiting.splice(0)) one();
      return;
    }
    setTimeout(() => {
      posting.waiting = posting.waiting.filter((one) => one !== go);
      go();
    }, 2_000).unref();
  });

beforeAll(async () => {
  server = createServer((req, res) => {
    void (async () => {
      const ask: Asked = {
        method: req.method ?? '',
        path: (req.url ?? '').slice(ROOT.length),
        who: (req.headers.authorization ?? '').replace('Bearer ', ''),
        body: await bodyOf(req),
      };
      asked.push(ask);
      const { status, data, lateMs } = otherwise(ask) ?? answer(ask);
      if (ask.path.endsWith('/post')) await together();
      if (lateMs !== undefined) await new Promise((go) => setTimeout(go, lateMs));
      if (status === null) {
        req.socket.destroy();
        return;
      }
      const error = { code: 'REFUSED', details: [] };
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(status < 300 ? { data } : { error }));
    })();
  });
  await new Promise<void>((listening) => server.listen(0, '127.0.0.1', listening));
});
afterAll(async () => {
  await new Promise((closed) => server.close(closed));
});
beforeEach(() => {
  asked = [];
  otherwise = () => undefined;
  posting = { waiting: [], most: 0 };
});

/** One run, in an environment of its own: this process's says that it is a test. */
const run = (args: string[], over: Record<string, string> = {}) =>
  new Promise<{ code: number; out: string }>((done) => {
    const env = {
      PATH: process.env.PATH ?? '',
      ECMS_STAGING_URL: `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`,
      ECMS_FOCAL_TOKENS: FOCALS.join(','),
      ECMS_KEEPER_TOKENS: KEEPERS.join(','),
      ECMS_ISSUED_ORDER_IDS: ORDERS.join(','),
      ...over,
    };
    execFile(process.execPath, [SCRIPT, ...args], { env }, (error, stdout, stderr) => {
      const code = error === null ? 0 : Number(error.code);
      done({ code, out: `${stdout}${stderr}` });
    });
  });
const writes = () => asked.filter(({ method }) => method !== 'GET');
const receipts = () => writes().filter(({ path }) => path.startsWith('/goods-receipts'));

/** The last order has its hundred lines at its second store, and of items that no other order names. */
const lastElsewhere = ({ who, path }: Asked): Answer | undefined =>
  who === 'keeper-5' && path.startsWith('/goods-receipts/receivable')
    ? {
        status: 200,
        data: [
          due('order-5', { lines: due('order-5-first').lines.slice(0, 2) }),
          due('order-5', { warehouse: { warehouseId: 'store-2' } }, 'own'),
        ],
      }
    : undefined;

describe('a run that writes', () => {
  it('reads every order, and every item of it once, before its first write; then posts five receipts of a hundred lines at once, each its own keeper’s', async () => {
    const { code, out } = await run(['--write']);
    expect(code, out).toBe(0);

    const first = asked.findIndex(({ method }) => method !== 'GET');
    const reads = asked.slice(0, first).map(({ who, path }) => `${who} ${path}`);
    KEEPERS.forEach((keeper, i) => {
      const order = ORDERS[i] ?? '';
      expect(reads).toContain(
        `${keeper} /goods-receipts/receivable?purchaseOrderId=${order}&pageSize=100`,
      );
    });
    expect(reads.filter((read) => /\/items\/item-\d+$/.test(read))).toHaveLength(100);
    // Nothing is read once it writes: there is nothing left to find wrong.
    expect(asked.slice(first).filter(({ method }) => method === 'GET')).toEqual([]);

    const [drafts, posts] = [receipts().slice(0, 5), receipts().slice(5)];
    expect(drafts.map(({ who, path, body }) => ({ who, path, body }))).toEqual(
      KEEPERS.map((who, i) => ({
        who,
        path: '/goods-receipts',
        body: {
          purchaseOrderId: ORDERS[i],
          warehouseId: STORE,
          lines: Array.from({ length: 100 }, (_, line) => ({
            poLineId: `${ORDERS[i] ?? ''}-line-${String(line + 1)}`,
            deliveredQty: 1,
            acceptedQty: 1,
          })),
        },
      })),
    );
    expect(new Set(posts.map(({ who, path }) => `${who} ${path}`))).toEqual(
      new Set(
        KEEPERS.map((who, i) => `${who} /goods-receipts/goods-receipts-${String(i + 1)}/post`),
      ),
    );
    expect(posts.map(({ body }) => body)).toEqual(KEEPERS.map(() => ({ version: 4 })));
    expect(posting.most).toBe(5);

    // It said where, and what for good, before it wrote anything; and at no time a token.
    const said = [
      `127.0.0.1:${String((server.address() as AddressInfo).port)}`,
      'writes there for good:',
      '5 goods receipts of 100 lines, posted into one store',
      '10 drafts of 100 lines made',
    ].map((words) => out.indexOf(words));
    expect(said).not.toContain(-1);
    expect(said).toEqual([...said].sort((a, b) => a - b));
    expect(out).toContain('committed 5/5');
    for (const token of [...FOCALS, ...KEEPERS]) expect(out).not.toContain(token);
  });

  it('submits ten orders of the award too, where it is given one, between the requests and the receipts', async () => {
    const { code, out } = await run(['--write'], AWARD);
    expect(code, out).toBe(0);
    const acts = writes().filter(({ path }) => path.split('/').length === 4);
    expect(new Set(acts.slice(10, 20).map(({ who, path }) => `${who} ${path}`))).toEqual(
      new Set(each(10, 'purchase-orders').map((id) => `buyer-1 /purchase-orders/${id}/submit`)),
    );
    expect(out.match(/✓ .*/g)).toEqual(['✓ criterion 8 met', '✓ P4-R4 held', '✓ RK-33 held']);
  });

  it('receives an order at the one of its stores that a hundred of its lines are to come to, and says how many stores that makes', async () => {
    otherwise = lastElsewhere;
    const { code, out } = await run(['--write']);
    expect(code, out).toBe(0);
    expect(receipts()[4]?.body.warehouseId).toBe('store-2');
    expect(out).toContain('5 goods receipts of 100 lines, posted into 2 stores');
  });

  const missed = {
    number: { status: 200, data: { number: 'GRN-2026-000009' } },
    late: { status: 200, data: { number: 'GRN-2026-000005' }, lateMs: 5_100 },
  };
  it.each<[string, string, Answer, string]>([
    ['a request is refused', 'purchase-requests-10/submit', { status: 409 }, 'criterion 8 missed'],
    ['an order is refused', 'purchase-orders-10/submit', { status: 409 }, 'P4-R4 missed'],
    ['a receipt is refused', 'goods-receipts-5/post', { status: 409 }, 'RK-33 missed'],
    ['a posting gets no answer', 'goods-receipts-5/post', { status: null }, 'RK-33 missed'],
    [
      'the receipts’ numbers do not follow one another',
      'goods-receipts-5/post',
      missed.number,
      'RK-33 missed',
    ],
    [
      'a posting takes longer than five seconds',
      'goods-receipts-5/post',
      missed.late,
      'RK-33 missed',
    ],
  ])('fails when %s, though all else went well', async (_, at, of, says) => {
    otherwise = ({ path }) => (path.endsWith(at) ? of : undefined);
    const { code, out } = await run(['--write'], AWARD);
    expect(code, out).toBe(1);
    expect(out).toContain(says);
    expect(out.match(/✓/g)).toHaveLength(2);
  });

  const left = 'drafts left behind until they are cancelled:';
  it.each<[string, Answer, string]>([
    ['/purchase-requests', { status: 422 }, `focal point 3: not drafted, 422 REFUSED; ${left} 2\n`],
    ['/purchase-orders', { status: 422 }, `order 3: not drafted, 422 REFUSED; ${left} 2\n`],
    ['/goods-receipts', { status: 422 }, `receipt 3: not drafted, 422 REFUSED; ${left} 2\n`],
    [
      '/goods-receipts',
      { status: null },
      `receipt 3: not drafted, no answer (fetch failed); ${left} 2, and perhaps this one\n`,
    ],
    [
      '/goods-receipts',
      { status: 204 },
      `receipt 3: drafted, but its keeper may not read it; ${left} 3\n`,
    ],
    [
      '/purchase-orders',
      { status: 204 },
      `order 3: drafted, but its buyer may not read it; ${left} 3\n`,
    ],
  ])(
    'whose third draft at %s is answered %o: it says so and what it leaves, and goes no further with them',
    async (at, of, says) => {
      otherwise = ({ method, path }) =>
        method === 'POST' && path === at && sentTo(at) === 3 ? of : undefined;
      const { code, out } = await run(['--write'], AWARD);
      expect(code, out).toBe(1);
      expect(out).toContain(says);
      expect(writes().filter(({ path }) => path.startsWith(`${at}/`))).toEqual([]);
    },
  );

  it('leaves the receipts out when it is given neither keepers nor orders, and says so', async () => {
    const none = { ECMS_KEEPER_TOKENS: '', ECMS_ISSUED_ORDER_IDS: '' };
    const { code, out } = await run(['--write'], none);
    expect(code, out).toBe(0);
    expect(receipts()).toEqual([]);
    expect(out).toContain('the goods receipts were not measured');
  });
});

describe('what writes nothing', () => {
  it('a run without `--write`: it checks, says what it would write, and stops', async () => {
    const { code, out } = await run([]);
    expect(code, out).toBe(0);
    expect(asked.length).toBeGreaterThan(100);
    expect(writes()).toEqual([]);
    expect(out).toContain('would write there for good:');
    expect(out).toContain('5 goods receipts of 100 lines');
    expect(out).toContain('DRY RUN');
  });

  it.each<[string, string[], Record<string, string>]>([
    ['from a shell that runs as production', ['--write'], { NODE_ENV: 'production' }],
    ['with an argument it does not know', ['--write', '--wirte'], {}],
    ['with four keepers', ['--write'], { ECMS_KEEPER_TOKENS: KEEPERS.slice(1).join(',') }],
    ['with keepers and no orders', ['--write'], { ECMS_ISSUED_ORDER_IDS: '' }],
    ['with orders and no keepers', ['--write'], { ECMS_KEEPER_TOKENS: '' }],
    [
      'with one order twice',
      ['--write'],
      { ECMS_ISSUED_ORDER_IDS: [...ORDERS.slice(1), 'order-2'].join(',') },
    ],
    [
      'with one order twice, and a sixth to make up for it',
      ['--write'],
      { ECMS_ISSUED_ORDER_IDS: ['order-1', ...ORDERS].join(',') },
    ],
  ])('a run %s: it does not even ask the API', async (_, args, over) => {
    const { code } = await run(args, over);
    expect(code).toBe(1);
    expect(asked).toEqual([]);
  });

  const BROKEN = 'its-head\nits-rest';
  it.each<[string, Record<string, string>]>([
    ['focal point 10', { ECMS_FOCAL_TOKENS: [...FOCALS.slice(1), BROKEN].join(',') }],
    ['the buyer', { ...AWARD, ECMS_BUYER_TOKEN: BROKEN }],
    ['keeper 5', { ECMS_KEEPER_TOKENS: [...KEEPERS.slice(1), BROKEN].join(',') }],
  ])(
    'a token with a line break in it, of %s: it says whose, and no part of it',
    async (who, over) => {
      const { code, out } = await run([], over);
      expect(code).toBe(1);
      expect(out).toContain(`${who}: `);
      expect(out).not.toMatch(/its-head|its-rest/);
      expect(asked).toEqual([]);
    },
  );

  it.each<[string, string[]]>([
    ['a dry run', []],
    ['a run that would write', ['--write']],
  ])(
    'a focal point whose login has run out: %s finds it before the first draft',
    async (_, args) => {
      otherwise = ({ who }) => (who === 'focal-7' ? { status: 401 } : undefined);
      const { code, out } = await run(args);
      expect(code).toBe(1);
      expect(out).toMatch(/focal point 7: 401 REFUSED; nothing was written\n$/);
      expect(writes()).toEqual([]);
    },
  );

  /** The last keeper's, so that all before it was found right. */
  const last = (at: string, of: Answer) => (ask: Asked) =>
    ask.who === 'keeper-5' && ask.path.startsWith(at) ? of : undefined;
  const lines = due('order-5').lines;
  it.each<[string, (ask: Asked) => Answer | undefined, string]>([
    [
      'may read no receipts, so could not post the draft they are given',
      last('/goods-receipts?', { status: 403 }),
      'keeper 5 may read no receipts',
    ],
    [
      'is due nothing of the order',
      last('/goods-receipts/receivable', { status: 200, data: [] }),
      'keeper 5: the order has no 100 lines to come at one store',
    ],
    [
      'is due ninety-nine lines of it at one store, and the rest at another',
      last('/goods-receipts/receivable', {
        status: 200,
        data: [
          due('order-5', { lines: lines.slice(0, 100) }),
          due('order-5', { lines: lines.slice(100) }),
        ],
      }),
      'keeper 5: the order has no 100 lines to come at one store',
    ],
    [
      'approved the order',
      last('/goods-receipts/receivable', {
        status: 200,
        data: [due('order-5', { mayPost: false })],
      }),
      'keeper 5 approved the order',
    ],
  ])('a keeper who %s: nothing was written for the others either', async (_, of, says) => {
    otherwise = of;
    const { code, out } = await run(['--write']);
    expect(code).toBe(1);
    expect(out).toContain(says);
    // Its last word: it stops there of its own accord, and does not fall over further on.
    expect(out).toMatch(/nothing was written\n$/);
    expect(writes()).toEqual([]);
  });

  it.each<[string, string, number, RegExp]>([
    [
      'an award that cannot be ordered from',
      '/purchase-orders/award?',
      404,
      /the award: 404 .*nothing was written\n$/,
    ],
    [
      'a buyer who may read no orders, so could not submit the drafts they are given',
      '/purchase-orders?',
      403,
      /the buyer may read no orders: 403 .*nothing was written\n$/,
    ],
  ])('%s, with every receipt found right', async (_, at, status, says) => {
    otherwise = ({ path }) => (path.startsWith(at) ? { status } : undefined);
    const { code, out } = await run(['--write'], AWARD);
    expect(code).toBe(1);
    expect(out).toMatch(says);
    expect(writes()).toEqual([]);
  });

  it.each([
    ['is not kept in stock', { stockTracked: false, isActive: true }, 'not kept in stock'],
    ['is retired', { stockTracked: true, isActive: false }, 'retired'],
  ])(
    'an item of the last order alone that %s, so that its posting would be of fewer lines or none',
    async (_, data, says) => {
      otherwise = (ask) =>
        ask.path === '/items/own-100' ? { status: 200, data } : lastElsewhere(ask);
      const { code, out } = await run(['--write']);
      expect(code).toBe(1);
      expect(out).toContain(`keeper 5: item OWN-100 is ${says}`);
      expect(writes()).toEqual([]);
    },
  );
});
