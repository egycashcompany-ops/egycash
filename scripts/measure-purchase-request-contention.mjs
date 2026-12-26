#!/usr/bin/env node
// Criterion 8's staging run (P2 plan §16; RK-33): ten purchase requests of 100 lines each, raised by
// ten focal points and submitted at the same moment into the one company-wide series of the year
// (OD-58 A). Every submission is a transaction whose first write is the series' counter, so the ten
// meet on one document and the driver retries the losers; the run shows whether that holds up.
//
// The threshold is design §18.3.2's, borrowed for the first numbered write: all ten commit, none
// exhausts the driver's 120 s retry, and the slowest commits within 5 s. A miss goes to the owner
// with OD-58 B, a series per branch, before P2 closes; the figures are recorded in design §22.
//
// It WRITES to the environment it is pointed at: ten drafts, then ten submitted requests, each
// numbered for good. Point it at staging, never at production. Nothing here cancels them — a cancel
// is P2.5's act, and a submitted request is cancelled by a holder of its key, from the register.
//
// THE CLAIM (P4 plan P4-R4). An order's submission takes its number the same way, then writes its RFQ
// and every request it buys for, twice each. Given one buyer and an RFQ awarded on staging, the run goes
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
// requester's alone (P2 plan §1.2 item 22). Their tokens and the URL come from the environment and
// are never printed.
//
//   ECMS_STAGING_URL=https://ecms-staging.example \
//   ECMS_FOCAL_TOKENS=<token1>,<token2>,…,<token10> \
//   ECMS_BUYER_TOKEN=<token> ECMS_AWARDED_RFQ_ID=<id> \
//   node scripts/measure-purchase-request-contention.mjs
//
// Exit code 0 = in each half that ran, all ten committed and the slowest within 5 s; 1 = a miss, with
// every figure printed.
import { performance } from 'node:perf_hooks';

const baseUrl = (process.env.ECMS_STAGING_URL ?? '').replace(/\/+$/, '');
const tokens = (process.env.ECMS_FOCAL_TOKENS ?? '')
  .split(',')
  .map((token) => token.trim())
  .filter((token) => token !== '');
const buyerToken = (process.env.ECMS_BUYER_TOKEN ?? '').trim();
const awardedRfqId = (process.env.ECMS_AWARDED_RFQ_ID ?? '').trim();
const timeoutMs = Number(process.env.ECMS_TIMEOUT_MS ?? 180_000);

const REQUESTS = 10;
const LINES = 100;
const THRESHOLD_MS = 5_000;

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

const call = async (token, method, path, body) => {
  const response = await fetch(`${baseUrl}/api/v1/administration${path}`, {
    method,
    headers: {
      'content-type': 'application/json',
      accept: 'application/json',
      authorization: `Bearer ${token}`,
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const text = await response.text();
  let parsed = null;
  try {
    parsed = text === '' ? null : JSON.parse(text);
  } catch {
    parsed = null;
  }
  return { status: response.status, body: parsed };
};

/** A refusal as one line: its code and its details' codes, never the server's whole answer. */
const refusalOf = (body) => {
  const error = body?.error;
  if (error === undefined || error === null) return 'no error body';
  const details = (error.details ?? []).map((d) => `${d.field ?? ''}:${d.code}`).join(', ');
  return details === '' ? String(error.code) : `${String(error.code)} (${details})`;
};

process.stdout.write('purchase-request contention — staging\n');

/** What each of the ten orders will buy — one unit of every line the award still has ten of — or why none can. */
const offerToOrder = async () => {
  const award = await call(buyerToken, 'GET', `/purchase-orders/award?rfqId=${awardedRfqId}`);
  if (award.status !== 200) {
    return `the award: ${String(award.status)} ${refusalOf(award.body)}`;
  }
  const warehouses = await call(buyerToken, 'GET', '/warehouses?isActive=true&pageSize=1');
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

const offer = buyerToken === '' ? null : await offerToOrder();
if (typeof offer === 'string') {
  process.stdout.write(`  ✗ ${offer}; nothing was written\n`);
  process.exit(1);
}

// The lines: the active items the first focal point's picker offers, cycled to 100. Two lines may
// name one item (P2.2 adds no rule against it), so a catalog of fewer than 100 items still serves.
const items = await call(tokens[0], 'GET', '/items?isActive=true&pageSize=100');
const itemIds = (items.body?.data ?? []).map((item) => item.id);
if (items.status !== 200 || itemIds.length === 0) {
  process.stdout.write(
    `  ✗ no active item to name: ${String(items.status)} ${refusalOf(items.body)}\n`,
  );
  process.exit(1);
}
const lines = Array.from({ length: LINES }, (_, i) => ({
  itemId: itemIds[i % itemIds.length],
  qty: 1,
}));

// One draft per focal point, made one after another: only the submissions are measured.
const drafts = [];
for (const [index, token] of tokens.entries()) {
  const created = await call(token, 'POST', '/purchase-requests', {
    justification: 'contention measurement (P2 criterion 8)',
    lines,
  });
  if (created.status !== 201) {
    process.stdout.write(
      `  ✗ focal point ${String(index + 1)}: draft refused, ${String(created.status)} ${refusalOf(created.body)}\n`,
    );
    process.exit(1);
  }
  drafts.push({ token, id: created.body.data.id, version: created.body.data.version });
}
process.stdout.write(
  `  ${String(REQUESTS)} drafts of ${String(LINES)} lines made; submitting at once\n`,
);

/**
 * Submits ten documents at the same moment and says what became of each; true when all ten committed,
 * their numbers follow one another and the slowest came within the threshold.
 */
const submitAtOnce = async (path, submissions) => {
  const started = performance.now();
  const results = await Promise.all(
    submissions.map(async ({ token, id, version }) => {
      const from = performance.now();
      const took = () => performance.now() - from;
      try {
        const { status, body } = await call(token, 'POST', `${path}/${id}/submit`, { version });
        return status === 200
          ? { ms: took(), number: body.data.number, refusal: null }
          : { ms: took(), number: null, refusal: `${String(status)} ${refusalOf(body)}` };
      } catch (error) {
        return { ms: took(), number: null, refusal: String(error?.message ?? error) };
      }
    }),
  );
  const wall = performance.now() - started;

  for (const [index, { ms, number, refusal }] of results.entries()) {
    process.stdout.write(
      `  submission ${String(index + 1).padStart(2, ' ')}: ${ms.toFixed(0).padStart(6, ' ')} ms  ${
        number ?? `refused ${refusal}`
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

const met = await submitAtOnce('/purchase-requests', drafts);
process.stdout.write(met ? '  ✓ criterion 8 met\n' : '  ✗ criterion 8 missed\n');

/** Ten drafts of that offer, or why one was refused. */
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
    if (created.status !== 201) {
      return `a draft was refused, ${String(created.status)} ${refusalOf(created.body)}`;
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
    claimsMet = await submitAtOnce('/purchase-orders', orders);
    process.stdout.write(claimsMet ? '  ✓ P4-R4 held\n' : '  ✗ P4-R4 missed\n');
  }
}
process.exit(met && claimsMet ? 0 : 1);
