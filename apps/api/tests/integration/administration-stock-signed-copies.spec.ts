// The papers of the stores once they are signed, over real HTTP, real grants, a real database and the real
// Files service (P5 plan §4.3, §12.2; design §11.2, §11.4; P5.9b): the copy of a posted goods receipt's
// paper and that of a posted supplier return's form, by the cases that every signed paper of the stores is
// asked, and what another document's posting does to them. A stock adjustment's copy is
// `administration-stock-adjustment-decisions.spec.ts`'s, and what is printed before anybody signs it
// `administration-stock-papers.spec.ts`'s.
//
// What a mocked spec cannot see: what Files really keeps of a copy filed, refused, overtaken or withdrawn;
// the version that the next one follows, whichever of two Files calls the latest; the branch that the
// writer's key really reaches, and the answer of whoever may write and not read; the platform's own file
// routes asking these documents' rule; and a return that is posted under an upload.
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type * as SocketServer from '../../src/infrastructure/realtime/socket-server';
import { AdministrationGoodsReceiptModel } from '../../src/modules/administration/warehouses/goods-receipts/goods-receipt.model';
import { AdministrationSupplierReturnModel } from '../../src/modules/administration/warehouses/supplier-returns/supplier-return.model';
import { stopAdministration } from './helpers/administration-fixtures';
import { meanwhile } from './helpers/goods-receipt-races-world';
import * as receipts from './helpers/goods-receipt-world';
import {
  RECEIPTS,
  RECEIVE,
  STALE,
  actsOf,
  answered,
  arrives,
  as,
  heardSoFar,
  refused,
  signIn,
  type Answer,
  type Order,
} from './helpers/order-closing-world';
import {
  copiesStand,
  signedCopyCases,
  type CopyDoc,
  type CopyPeople,
} from './helpers/signed-copies-cases';
import * as returns from './helpers/supplier-return-world';
import {
  RETURN,
  RETURNS,
  alsoHolds,
  bootReturns,
  returnsHeldAfterEach,
  type Arrived,
  type ReturnWorld,
} from './helpers/supplier-return-world';

// The realtime publisher's one way out is watched; everything still reaches the real emitter.
vi.mock('../../src/infrastructure/realtime/socket-server', async (importOriginal) => {
  const actual = await importOriginal<typeof SocketServer>();
  return { ...actual, emitToRoom: vi.fn(actual.emitToRoom) };
});

let here: ReturnWorld;
let people: Record<'goodsReceipt' | 'supplierReturn', CopyPeople>;
/** An order that each receipt here brings one ream of, and a receipt that each return gives one back of. */
let order: Order;
let stock: Arrived;

beforeAll(async () => {
  here = await bootReturns('stock-copies');
  const { adel, amira, atA, atB, hala, karim, mona } = here;
  const both = [RECEIPTS, RECEIVE];
  people = {
    goodsReceipt: {
      ...{ keeper: karim, second: mona, elsewhere: hala, other: amira },
      reader: await signIn('copies-reader', [RECEIPTS], 'branch', atA),
      blind: await signIn('copies-blind', [RECEIVE], 'branch', atA),
      unit: await signIn('copies-unit', both, 'department', atA),
      company: await signIn('copies-company', both, 'organization', atB),
    },
    supplierReturn: {
      ...{ keeper: amira, elsewhere: adel, other: karim },
      second: await signIn('copies-second', [RETURNS, RETURN], 'branch', atA),
      ...{ reader: here.reader, blind: here.blind, unit: here.unit, company: here.company },
    },
  };
  order = await receipts.orderOf([[here.paper, 900]]);
  stock = await returns.received(order, [[0, 300]]);
}, 240_000);
afterEach(async () => {
  await returnsHeldAfterEach();
  await copiesStand('goodsReceipt', await AdministrationGoodsReceiptModel.find().lean());
  await copiesStand('supplierReturn', await AdministrationSupplierReturnModel.find().lean());
});
afterAll(stopAdministration);

const copyId = ({ signedCopy }: Pick<CopyDoc, 'signedCopy'>): string => signedCopy?.fileId ?? '';
const record = (res: Answer): CopyDoc => answered<CopyDoc>(res);

/** Each kind of document, by the names that its own world gives its acts. */
const kinds = [
  [
    'goods receipt',
    {
      kind: 'goodsReceipt',
      of: { ...receipts, plant: receipts.plantReceipt },
      draft: async (): Promise<CopyDoc> => receipts.begun(order, [receipts.came(order, 0, 1)]),
    },
  ],
  [
    'supplier return',
    {
      kind: 'supplierReturn',
      of: { ...returns, plant: returns.plantReturn },
      draft: async (): Promise<CopyDoc> => returns.begun(stock, [returns.back(stock, 0, 1)]),
    },
  ],
] as const;

describe.each(kinds)('the signed copy of a %s (P5 plan §4.3)', (_, one) => {
  signedCopyCases({
    ...one,
    world: () => here.world,
    people: () => people[one.kind],
    alsoHolds: (who, key) => alsoHolds(who, key, 'organization'),
    told: heardSoFar,
  });
});

describe('the signed copy of a goods receipt whose goods go back, or whose order has ended', () => {
  const { copyAt, fileCopy, filesOf, shown } = receipts;
  const copyHook = 'goodsReceipt.signedCopy.beforeWrite';

  it('is refused as stale if a return is posted under its upload, and is filed again as the receipt then stands', async () => {
    const { karim, mona } = here;
    const receipt = await returns.received(order, [[0, 5]]);
    const doc = await shown(receipt);
    const draft = await returns.begun(receipt, [returns.back(receipt, 0, 2)]);
    meanwhile(() => returns.posted(draft), copyHook);
    refused(await fileCopy(karim, doc), 409, STALE);
    expect((await filesOf(doc)).map(({ isDeleted }) => isDeleted)).toEqual([true]);
    const now = await shown(doc);
    expect(now).toMatchObject({
      ...{ version: doc.version + 1, signedCopy: null, lines: [{ returnedQty: 2 }] },
    });
    const filed = record(await fileCopy(mona, now));
    expect(filed.version).toBe(now.version + 1);
    expect((await filesOf(doc)).map(({ _id, isDeleted }) => [String(_id), isDeleted])).toEqual([
      [expect.any(String), true],
      [copyId(filed), false],
    ]);
  });

  it('is filed under a return that is being posted, and both stand', async () => {
    const { amira, karim, reader } = here;
    const receipt = await returns.received(order, [[0, 5]]);
    const doc = await shown(receipt);
    const draft = await returns.begun(receipt, [returns.back(receipt, 0, 3)]);
    let filed: CopyDoc = doc;
    meanwhile(async () => {
      filed = record(await fileCopy(karim, doc));
    }, 'supplierReturn.post.beforeWrite');
    const done = await returns.posted(draft);
    const now = await shown(doc);
    expect(now).toMatchObject({
      ...{ version: doc.version + 2, signedCopy: filed.signedCopy, lines: [{ returnedQty: 3 }] },
    });
    // Each has its own paper: the return's is not on the receipt, nor the receipt's on it.
    expect(done.signedCopy).toBeNull();
    refused(await as(reader).get(returns.copyAt(done)), 404, 'NOT_FOUND');
    const back = record(await returns.fileCopy(amira, done));
    expect(await shown(doc)).toMatchObject({ version: now.version, signedCopy: now.signedCopy });
    expect(copyId(back)).not.toBe(copyId(filed));
    expect(await filesOf(doc)).toHaveLength(1);
    expect(await returns.filesOf(done)).toHaveLength(1);
  });

  it('is held back neither by its order’s end, nor from whoever approved it, nor is that of what goes back afterwards', async () => {
    const { affairs, amira, paper } = here;
    const approver = await alsoHolds(affairs, RECEIVE, 'organization');
    const ended = await receipts.orderOf([[paper, 2]]);
    const doc = await arrives(ended, [[0, 2]]);
    expect(actsOf(await shown(doc, approver))).toContain('signedCopy:on');
    const filed = record(await fileCopy(approver, doc));
    expect((await as(approver).get(copyAt(doc))).status).toBe(200);
    expect(record(await receipts.withdrawCopy(approver, filed)).signedCopy).toBeNull();

    const receipt = await returns.arrived([[paper, 2]]);
    const back = await returns.posted(await returns.begun(receipt, [returns.back(receipt, 0, 1)]));
    // Goods found bad once the whole order came: it was over, so it takes nothing back.
    expect((await returns.rowOf(back)).gaveBack).toBe(false);
    expect(actsOf(back)).toContain('signedCopy:on');
    expect(record(await returns.fileCopy(amira, back)).signedCopy).not.toBeNull();
  });
});
