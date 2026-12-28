#!/usr/bin/env node
// Criterion 8's measured run (P2 plan §16; RK-33): ten purchase requests of 100 lines each, raised by
// ten focal points and submitted at the same moment into the one company-wide series of the year
// (OD-58 A). Every submission is a transaction whose first write is the series' counter, so the ten
// meet on one document and the driver retries the losers; the run shows whether that holds up.
//
// The threshold is design §18.3.2's, borrowed for the first numbered write: all ten commit, none
// exhausts the driver's 120 s retry, and the slowest commits within 5 s. A miss goes to the owner
// with OD-58 B, a series per branch, before P2 closes; the figures are recorded in design §22.
//
// It WRITES to the environment it is pointed at: ten drafts, then ten submitted requests, each
// numbered for good. Point it at a place that the owner names for it, never at production: there is no
// staging (their decision of 2026-12-02; P5 plan §1), and the address's variable below keeps its older name.
// Nothing here cancels them — a cancel is P2.5's act, and a submitted request is cancelled by a holder of
// its key, from the register.
//
// DRY RUN IS THE DEFAULT, as in the CLIs that write for good: it checks what it was given, says where it
// would write and what, and stops. `--write` does it. A shell that runs as production is refused, as the
// demo seed refuses it; but an API says to nobody which environment it is, so the address it prints is
// the operator's to read.
//
// THE CLAIM (P4 plan P4-R4). An order's submission takes its number the same way, then writes its RFQ
// and every request it buys for, twice each. Given one buyer and an RFQ awarded there, the run goes
// on to draft ten orders from that award, each one unit of every line it still has ten of, and submits
// them at once: ten transactions that meet on one counter, one RFQ and the same requests. The threshold
// is the same. Without those two, the first half alone is run and the claim is said to be unmeasured;
// given them, the award is read before anything is written, so that one it cannot order from ends the run.
//
// It leaves ten orders waiting on their chain, each holding what it claimed until it is returned,
// rejected or cancelled. One whose submission is refused stays a draft, which keeps its warehouse open
// and its items' units as they are until a holder of the cancel's key ends it. The award needs a chain on the band its orders fall in, staffed by somebody
// other than the buyer and whoever made the award (P4 plan §6.4), and one active warehouse.
//
// Each focal point must already be set up as P2 plan §2 says: the department requester bundle over
// their own department copy, an employee record HR links to their login, and an approval chain
// with somebody other than them on its first staffed rung. Ten focal points, because a draft is its
// requester's alone (P2 plan §1.2 item 22). The tokens and the URL come from the environment, and no
// token is ever printed.
//
// THE GOODS (P5 plan §12.4; RK-33). A goods receipt's posting writes a leg, a balance and a cost for every
// line, its order and a number of its own series, in one transaction. Given five keepers and an issued order
// for each, the run goes on to draft five receipts of a hundred lines, one unit of each, and posts them at
// once. The threshold is the same. Without those, this half is said to be unmeasured; given them, each order
// is read before anything is written, so that one that cannot be received whole ends the run.
//
// THE RECEIPTS ARE FOR GOOD: a posted one is never cancelled, and an item it moved can never take an opening
// balance in that store. So never in production, and never for the stores or the items of the rehearsal.
// One that is refused stays a draft, and its order cannot be ended until its keeper cancels it. A run that
// breaks off while it drafts, here or in the halves before, says how many drafts it leaves.
// Made by hand first: five issued orders, each of a hundred lines of items kept in stock, all to one store
// (each its own store, or all five the same); and five keepers who approved none of them, holding
// `administrationGoodsReceipt.create` and `.view` over that store's branch, and `administrationItem.view`,
// through a role made for it, since no ready-made one holds the first.
//
//   ECMS_STAGING_URL=https://ecms.example \
//   ECMS_FOCAL_TOKENS=<token1>,<token2>,…,<token10> \
//   ECMS_BUYER_TOKEN=<token> ECMS_AWARDED_RFQ_ID=<id> \
//   ECMS_KEEPER_TOKENS=<token1>,…,<token5> ECMS_ISSUED_ORDER_IDS=<id1>,…,<id5> \
//   node scripts/measure-purchase-request-contention.mjs [--write]
//
// Exit code 0 = in each half that ran, all ten, or all five receipts, committed and the slowest within
// 5 s, or a dry run that found nothing wrong; 1 = a miss, with every figure printed, or a check that failed.
import { performance } from 'node:perf_hooks';

const baseUrl = (process.env.ECMS_STAGING_URL ?? '').replace(/\/+$/, '');
const listOf = (value) =>
  (value ?? '')
    .split(',')
    .map((one) => one.trim())
    .filter((one) => one !== '');
const tokens = listOf(process.env.ECMS_FOCAL_TOKENS);
const buyerToken = (process.env.ECMS_BUYER_TOKEN ?? '').trim();
const awardedRfqId = (process.env.ECMS_AWARDED_RFQ_ID ?? '').trim();
const keeperTokens = listOf(process.env.ECMS_KEEPER_TOKENS);
const issuedOrderIds = listOf(process.env.ECMS_ISSUED_ORDER_IDS);
const timeoutMs = Number(process.env.ECMS_TIMEOUT_MS ?? 180_000);

const REQUESTS = 10;
const RECEIPTS = 5;
const LINES = 100;
const THRESHOLD_MS = 5_000;

if (process.env.NODE_ENV === 'production') {
  process.stderr.write('The contention measurement never runs against production.\n');
  process.exit(1);
}
const args = process.argv.slice(2);
if (args.some((arg) => arg !== '--write')) {
  // A mistyped `--wirte` would run a dry run that its operator takes for a write.
  process.stderr.write('It takes --write and nothing else.\n');
  process.exit(1);
}
const write = args.includes('--write');

if (baseUrl === '' || tokens.length !== REQUESTS) {
  process.stderr.write(
    `ECMS_STAGING_URL and exactly ${String(REQUESTS)} comma-separated ECMS_FOCAL_TOKENS are required.\n`,
  );
  process.exit(1);
}
if ((buyerToken === '') !== (awardedRfqId === '')) {
  process.stderr.write(
    'ECMS_BUYER_TOKEN and ECMS_AWARDED_RFQ_ID are given together, or neither.\n',
  );
  process.exit(1);
}
if (
  keeperTokens.length + issuedOrderIds.length > 0 &&
  (keeperTokens.length !== RECEIPTS ||
    issuedOrderIds.length !== RECEIPTS ||
    new Set(issuedOrderIds).size !== RECEIPTS)
) {
  process.stderr.write(
    `ECMS_KEEPER_TOKENS and ECMS_ISSUED_ORDER_IDS are given together, ${String(RECEIPTS)} of each and ` +
      'every order another one, or neither.\n',
  );
  process.exit(1);
}

// A token with a line break in it, as one copied from a narrow terminal has, is refused here by its place
// alone: `fetch` would refuse it too, in an error that quotes it whole.
const [broken] = [
  ...tokens.map((token, i) => [`focal point ${String(i + 1)}`, token]),
  ['the buyer', buyerToken],
  ...keeperTokens.map((token, i) => [`keeper ${String(i + 1)}`, token]),
].filter(([, token]) => !/^[\x21-\x7e]*$/.test(token));
if (broken !== undefined) {
  process.stderr.write(
    `${broken[0]}: the token has a space, a line break or another character in it that no token has.\n`,
  );
  process.exit(1);
}

const call = async (token, method, path, body) => {
  let response;
  let text;
  try {
    response = await fetch(`${baseUrl}/api/v1/administration${path}`, {
      method,
      headers: {
        'content-type': 'application/json',
        accept: 'application/json',
        authorization: `Bearer ${token}`,
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    text = await response.text();
  } catch (error) {
    // Status 0: no answer came, and what was asked may have been done all the same.
    return {
      status: 0,
      body: { error: { code: `no answer (${String(error?.message ?? error)})` } },
    };
  }
  let parsed = null;
  try {
    parsed = text === '' ? null : JSON.parse(text);
  } catch {
    parsed = null;
  }
  return { status: response.status, body: parsed };
};

/** A refusal as one line: its status, its code and its details' codes, never the server's whole answer. */
const refusalOf = ({ status, body }) => {
  const error = body?.error;
  if (error === undefined || error === null) return `${String(status)} no error body`;
  const details = (error.details ?? []).map((d) => `${d.field ?? ''}:${d.code}`).join(', ');
  const code = details === '' ? String(error.code) : `${String(error.code)} (${details})`;
  return status === 0 ? code : `${String(status)} ${code}`;
};

/** What a run that stops while it drafts leaves there, for each draft holds what it names until it ends. */
const draftsLeft = (count, { status }) =>
  `drafts left behind until they are cancelled: ${String(count)}${status === 0 ? ', and perhaps this one' : ''}`;

process.stdout.write(`purchase-request contention — ${new URL(baseUrl).origin}\n`);

/** What each of the ten orders will buy — one unit of every line the award still has ten of — or why none can. */
const offerToOrder = async () => {
  // A draft is answered with no record, so with no id to submit, to a buyer who may not read orders.
  const readable = await call(buyerToken, 'GET', '/purchase-orders?pageSize=1');
  if (readable.status !== 200) return `the buyer may read no orders: ${refusalOf(readable)}`;
  const award = await call(buyerToken, 'GET', `/purchase-orders/award?rfqId=${awardedRfqId}`);
  if (award.status !== 200) return `the award: ${refusalOf(award)}`;
  const warehouses = await call(buyerToken, 'GET', '/warehouses?isActive=true&pageSize=1');
  if (warehouses.status !== 200) return `the warehouses: ${refusalOf(warehouses)}`;
  const deliveryWarehouseId = warehouses.body?.data?.[0]?.id;
  if (deliveryWarehouseId === undefined) return 'no active warehouse to deliver to';
  // One source per line, with ten of it still to buy, so that the ten orders do not run it out.
  const [offer] = award.body.data.offers
    .map(({ quotationId, expired, lines }) => ({
      quotationId,
      expired,
      lines: lines.flatMap(({ quotationLineId, orderableQty, sources }) => {
        const source = sources.find(({ openQty }) => openQty >= REQUESTS);
        if (source === undefined || orderableQty < REQUESTS) return [];
        const { purchaseRequestId, prLineId } = source;
        const sold = { quotationLineId, deliveryWarehouseId };
        return [{ ...sold, sources: [{ purchaseRequestId, prLineId, qty: 1 }] }];
      }),
    }))
    .sort((a, b) => b.lines.length - a.lines.length);
  return offer === undefined || offer.lines.length === 0
    ? `the award has no line with ${String(REQUESTS)} still to order of one request`
    : offer;
};

/**
 * What the keepers will receive: a unit of each of a hundred lines of each order, all to one store, posted by
 * a keeper who may; or why one cannot be. An item that is not kept in stock moves nothing, and a retired one
 * refuses its receipt, so with either the postings measured would be shorter than a hundred lines.
 */
const receiptsToPost = async () => {
  const receipts = [];
  const seen = new Set();
  for (const [index, token] of keeperTokens.entries()) {
    const who = `keeper ${String(index + 1)}`;
    // A draft is answered with no record, so with no id to post, to a keeper who may not read receipts.
    const readable = await call(token, 'GET', '/goods-receipts?pageSize=1');
    if (readable.status !== 200) return `${who} may read no receipts: ${refusalOf(readable)}`;
    const purchaseOrderId = issuedOrderIds[index];
    const due = await call(
      token,
      'GET',
      `/goods-receipts/receivable?purchaseOrderId=${purchaseOrderId}&pageSize=100`,
    );
    if (due.status !== 200) return `${who}, what is due of the order: ${refusalOf(due)}`;
    const store = due.body.data.find(
      (one) => one.lines.filter(({ toComeQty }) => toComeQty >= 1).length >= LINES,
    );
    if (store === undefined) {
      return `${who}: the order has no ${String(LINES)} lines to come at one store they receive in`;
    }
    if (!store.mayPost) return `${who} approved the order, and may not post a receipt of it`;
    const lines = store.lines.filter(({ toComeQty }) => toComeQty >= 1).slice(0, LINES);
    for (const { itemId, itemCode } of lines) {
      if (seen.has(itemId)) continue;
      const item = await call(token, 'GET', `/items/${itemId}`);
      if (item.status !== 200) return `${who}, item ${itemCode}: ${refusalOf(item)}`;
      const { stockTracked, isActive } = item.body.data;
      if (!stockTracked || !isActive) {
        return `${who}: item ${itemCode} is ${isActive ? 'not kept in stock' : 'retired'}`;
      }
      seen.add(itemId);
    }
    receipts.push({
      token,
      purchaseOrderId,
      warehouseId: store.warehouse.warehouseId,
      lines: lines.map(({ poLineId }) => ({ poLineId, deliveredQty: 1, acceptedQty: 1 })),
    });
  }
  return receipts;
};

/**
 * What the requests will name: the active items that the first focal point's picker offers. Each of the ten
 * is asked, so that a login that has run out ends the run here, and not with the drafts of those before it.
 */
const itemsToName = async () => {
  let offered = null;
  for (const [index, token] of tokens.entries()) {
    const items = await call(token, 'GET', '/items?isActive=true&pageSize=100');
    if (items.status !== 200) return `focal point ${String(index + 1)}: ${refusalOf(items)}`;
    offered ??= (items.body?.data ?? []).map((item) => item.id);
  }
  return offered.length === 0 ? 'no active item to name' : offered;
};

const offer = buyerToken === '' ? null : await offerToOrder();
const receipts = keeperTokens.length === 0 ? null : await receiptsToPost();
const itemIds = await itemsToName();
for (const found of [offer, receipts, itemIds]) {
  if (typeof found !== 'string') continue;
  process.stdout.write(`  ✗ ${found}; nothing was written\n`);
  process.exit(1);
}

// The lines: those items, cycled to 100. Two lines may name one item (P2.2 adds no rule against it), so a
// catalog of fewer than 100 items still serves.
const lines = Array.from({ length: LINES }, (_, i) => ({
  itemId: itemIds[i % itemIds.length],
  qty: 1,
}));

const stores = new Set((receipts ?? []).map(({ warehouseId }) => warehouseId)).size;
process.stdout.write(
  [
    `  ${write ? 'writes' : 'would write'} there for good:`,
    `    ${String(REQUESTS)} purchase requests of ${String(LINES)} lines, submitted`,
    ...(offer === null
      ? []
      : [
          `    ${String(REQUESTS)} purchase orders of ${String(offer.lines.length)} lines on that award, submitted`,
        ]),
    ...(receipts === null
      ? []
      : [
          `    ${String(RECEIPTS)} goods receipts of ${String(LINES)} lines, posted into ` +
            `${stores === 1 ? 'one store' : `${String(stores)} stores`}: they can never be cancelled`,
        ]),
    '',
  ].join('\n'),
);
if (!write) {
  process.stdout.write('  DRY RUN — nothing was written. Re-run with --write to do it.\n');
  process.exit(0);
}

// One draft per focal point, made one after another: only the submissions are measured.
const drafts = [];
for (const [index, token] of tokens.entries()) {
  const created = await call(token, 'POST', '/purchase-requests', {
    justification: 'contention measurement (P2 criterion 8)',
    lines,
  });
  if (created.status !== 201) {
    process.stdout.write(
      `  ✗ focal point ${String(index + 1)}: not drafted, ${refusalOf(created)}; ${draftsLeft(index, created)}\n`,
    );
    process.exit(1);
  }
  drafts.push({ token, id: created.body.data.id, version: created.body.data.version });
}
process.stdout.write(
  `  ${String(REQUESTS)} drafts of ${String(LINES)} lines made; submitting at once\n`,
);

/**
 * Sends the act that numbers each document, `act` on the route and `noun` in what is said of it, for all of
 * them at the same moment, and says what became of each; true when all committed, their numbers follow one
 * another and the slowest came within the threshold.
 */
const numberAtOnce = async (path, { act, noun }, submissions) => {
  const started = performance.now();
  const results = await Promise.all(
    submissions.map(async ({ token, id, version }) => {
      const from = performance.now();
      const answer = await call(token, 'POST', `${path}/${id}/${act}`, { version });
      const ms = performance.now() - from;
      const number = answer.status === 200 ? (answer.body?.data?.number ?? null) : null;
      return { ms, number, refusal: refusalOf(answer) };
    }),
  );
  const wall = performance.now() - started;

  for (const [index, { ms, number, refusal }] of results.entries()) {
    process.stdout.write(
      `  ${noun} ${String(index + 1).padStart(2, ' ')}: ${ms.toFixed(0).padStart(6, ' ')} ms  ${
        number ?? `failed, ${refusal}`
      }\n`,
    );
  }

  const committed = results.filter(({ number }) => number !== null);
  const slowest = Math.max(...results.map(({ ms }) => ms));
  const seqs = committed
    .map(({ number }) => Number(String(number).split('-').at(-1)))
    .sort((a, b) => a - b);
  const consecutive = seqs.every((seq, i) => i === 0 || seq === (seqs[i - 1] ?? 0) + 1);

  process.stdout.write(
    `  committed ${String(committed.length)}/${String(submissions.length)}; slowest ${slowest.toFixed(0)} ms ` +
      `(threshold ${String(THRESHOLD_MS)} ms); all of them in ${wall.toFixed(0)} ms; ` +
      `numbers ${consecutive ? 'consecutive' : 'NOT consecutive'}\n`,
  );
  return committed.length === submissions.length && slowest <= THRESHOLD_MS && consecutive;
};

const SUBMISSION = { act: 'submit', noun: 'submission' };
const met = await numberAtOnce('/purchase-requests', SUBMISSION, drafts);
process.stdout.write(met ? '  ✓ criterion 8 met\n' : '  ✗ criterion 8 missed\n');

/** Ten drafts of that offer, or why one was not made. */
const orderDrafts = async ({ quotationId, expired, lines: bought }) => {
  const inAMonth = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const made = [];
  while (made.length < REQUESTS) {
    const created = await call(buyerToken, 'POST', '/purchase-orders', {
      rfqId: awardedRfqId,
      quotationId,
      expectedDeliveryAt: inAMonth,
      tax: 0,
      ...(expired ? { expiredOfferNote: 'contention measurement (P4-R4)' } : {}),
      lines: bought,
    });
    const which = `order ${String(made.length + 1)}`;
    if (created.status === 204) {
      return `${which}: drafted, but its buyer may not read it; ${draftsLeft(made.length + 1, created)}`;
    }
    if (created.status !== 201) {
      return `${which}: not drafted, ${refusalOf(created)}; ${draftsLeft(made.length, created)}`;
    }
    const { id, version } = created.body.data;
    made.push({ token: buyerToken, id, version });
  }
  const requests = new Set(
    bought.flatMap(({ sources }) => sources.map((source) => source.purchaseRequestId)),
  );
  process.stdout.write(
    `  ${String(REQUESTS)} orders drafted, each claiming ${String(bought.length)} lines of ` +
      `${String(requests.size)} requests; submitting at once\n`,
  );
  return made;
};

let claimsMet = true;
if (offer === null) {
  process.stdout.write('  – the claim was not measured: no buyer and no awarded RFQ were given\n');
} else {
  const orders = await orderDrafts(offer);
  if (typeof orders === 'string') {
    process.stdout.write(`  ✗ ${orders}\n`);
    claimsMet = false;
  } else {
    claimsMet = await numberAtOnce('/purchase-orders', SUBMISSION, orders);
    process.stdout.write(claimsMet ? '  ✓ P4-R4 held\n' : '  ✗ P4-R4 missed\n');
  }
}

/** Those five as drafts, each its keeper's, or why one was not made. */
const receiptDrafts = async () => {
  const made = [];
  for (const { token, ...body } of receipts) {
    const created = await call(token, 'POST', '/goods-receipts', body);
    const which = `receipt ${String(made.length + 1)}`;
    if (created.status === 204) {
      return `${which}: drafted, but its keeper may not read it; ${draftsLeft(made.length + 1, created)}`;
    }
    if (created.status !== 201) {
      return `${which}: not drafted, ${refusalOf(created)}; ${draftsLeft(made.length, created)}`;
    }
    const { id, version } = created.body.data;
    made.push({ token, id, version });
  }
  process.stdout.write(
    `  ${String(RECEIPTS)} receipts of ${String(LINES)} lines drafted for ` +
      `${stores === 1 ? 'one store' : `${String(stores)} stores`}; posting at once\n`,
  );
  return made;
};

let goodsMet = true;
if (receipts === null) {
  process.stdout.write(
    '  – the goods receipts were not measured: no keepers and no issued orders were given\n',
  );
} else {
  const made = await receiptDrafts();
  if (typeof made === 'string') {
    process.stdout.write(`  ✗ ${made}\n`);
    goodsMet = false;
  } else {
    goodsMet = await numberAtOnce('/goods-receipts', { act: 'post', noun: 'posting' }, made);
    process.stdout.write(
      goodsMet
        ? '  ✓ RK-33 held\n'
        : '  ✗ RK-33 missed: first the legs of a posting in one bulkWrite; and only if that is not ' +
            'enough, a series per branch before the first store starts (P5 plan §7.16)\n',
    );
  }
}
process.exit(met && claimsMet && goodsMet ? 0 : 1);
