// `scripts/measure-purchase-request-contention.mjs`, its goods receipts (P5 plan §12.4; RK-33; P5.11b), run
// as an operator runs it, in a process of its own, against an API that this file plays: what it posts it
// posts for good, so nothing may be written before all of it was checked, nor without `--write`, nor from a
// shell that runs as production. What a hundred lines take is staging's to say, not this file's.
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

interface Asked {
  method: string;
  path: string;
  /** Whose token it came with. */
  who: string;
  body: Record<string, unknown>;
}
interface Answer {
  status: number;
  data?: unknown;
}

let server: Server;
/** Everything the script asked, in the order it came. */
let asked: Asked[];
/** What a case has the API answer otherwise than it does here. */
let otherwise: (ask: Asked) => Answer | undefined;
/** The postings that wait for the others, and the most of them there were at once. */
let posting: { waiting: (() => void)[]; most: number };

/** An order's lines due at one store: a hundred and one, of which one has nothing to come. */
const due = (purchaseOrderId: string, over: object = {}) => ({
  purchaseOrderId,
  warehouse: { warehouseId: STORE },
  mayPost: true,
  lines: Array.from({ length: 101 }, (_, i) => ({
    poLineId: `${purchaseOrderId}-line-${String(i)}`,
    itemId: `item-${String(i)}`,
    itemCode: `ITM-${String(i)}`,
    toComeQty: i === 0 ? 0 : 3,
  })),
  ...over,
});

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
    return { status: 200, data: [] };
  }
  if (act === '') {
    const serial = asked.filter((ask) => ask.method === 'POST' && ask.path === path).length;
    return { status: 201, data: { id: `${group}-${String(serial)}`, version: 4 } };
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
      const { status, data } = otherwise(ask) ?? answer(ask);
      if (ask.path.endsWith('/post')) await together();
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

  it.each([
    ['one of the receipts is refused', { status: 409 }],
    [
      'their numbers do not follow one another',
      { status: 200, data: { number: 'GRN-2026-000009' } },
    ],
  ])('fails when %s', async (_, of) => {
    otherwise = ({ path }) => (path.endsWith('goods-receipts-5/post') ? of : undefined);
    const { code, out } = await run(['--write']);
    expect(code).toBe(1);
    expect(out).toContain('RK-33 missed');
  });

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

  it('an award that cannot be ordered from, with every receipt found right', async () => {
    otherwise = ({ path }) =>
      path.startsWith('/purchase-orders/award') ? { status: 404 } : undefined;
    const { code, out } = await run(['--write'], {
      ECMS_BUYER_TOKEN: 'buyer-1',
      ECMS_AWARDED_RFQ_ID: 'rfq-1',
    });
    expect(code).toBe(1);
    expect(out).toMatch(/the award: 404 .*nothing was written\n$/);
    expect(writes()).toEqual([]);
  });

  it.each([
    ['is not kept in stock', { stockTracked: false, isActive: true }, 'not kept in stock'],
    ['is retired', { stockTracked: true, isActive: false }, 'retired'],
  ])(
    'an item that %s, so that a posting would be of fewer lines or none',
    async (_, data, says) => {
      otherwise = ({ path }) => (path === '/items/item-100' ? { status: 200, data } : undefined);
      const { code, out } = await run(['--write']);
      expect(code).toBe(1);
      expect(out).toContain(`item ITM-100 is ${says}`);
      expect(writes()).toEqual([]);
    },
  );
});
