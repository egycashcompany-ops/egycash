// A store started by the ready-made roles alone, over real HTTP, real grants and a real database (P5 plan
// §15, §12.2; P5.12): each person of the case holds one seeded role and no other key, and does what the
// plan's list says that they do, in its order. The keepers alone hold their role from the start, which the
// list gives them only once their stores are opened, so that the opening is seen refused to them. The owner
// starts the stores with no rehearsal (design §16.12, 2026-12-28), so this is as much of one as a test can
// run: the count less what is still to be received, its second person, goods that came first, a delivery in
// two parts, a receipt typed wrongly and put right, a real return, what left on paper, and the integrity
// report at the end.
//
// What each act does by itself, and whom it is refused, is its own spec's. This one holds that the roles, as
// they are given out, are enough for all of it, that the others are refused the opening and the receipt, and
// that the keeper is refused the decision of their own adjustment.
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import {
  type AdministrationOpeningBalanceDetailDto,
  type AdministrationReceivableOrderDto,
  type AdministrationStockAdjustmentDetailDto,
  type AdministrationStockIntegrityDto,
  type DataScope,
} from '@ecms/contracts';
import { rbacService } from '../../src/platform/rbac';
import { RoleModel } from '../../src/platform/rbac/role.model';
import { STOCK_ADJUSTMENT_APPROVAL_TYPE } from '../../src/modules/administration/shared/approvals';
import { cairoYmd } from '../../src/modules/administration/shared/cairo-day';
import { stopAdministration } from './helpers/administration-fixtures';
import { came, onHand, orderOf, type Receipt } from './helpers/goods-receipt-world';
import {
  answered,
  as,
  progress,
  refused,
  signIn,
  type Person,
  type Place,
} from './helpers/order-closing-world';
import {
  back,
  bootReturns,
  returnsHeldAfterEach,
  storeOf,
  type Return,
  type ReturnWorld,
} from './helpers/supplier-return-world';

type Opening = AdministrationOpeningBalanceDetailDto;
type Adjustment = AdministrationStockAdjustmentDetailDto;

let here: ReturnWorld;
/** Who keeps A's stores, and B's; and who looks after the master data. The others are the world's. */
let keeper: Person;
let keeperOfB: Person;
let masterData: Person;

/** Somebody who holds one seeded role, over the reach that it is given at, and no other key. */
const holder = async (
  who: string,
  role: string,
  scope: DataScope,
  place: Place,
): Promise<Person> => {
  const signed = await signIn(who, [], 'own', place);
  const bundle = await RoleModel.findOne({ key: role }).lean().exec();
  await rbacService.ensureAssignment(signed.id, String(bundle?._id), scope);
  return { ...signed, token: await here.world.login(signed.email) };
};

beforeAll(async () => {
  here = await bootReturns('store-start');
  const { atA, atB, world } = here;
  keeper = await holder('start-keeper', 'administration-storekeeper', 'branch', atA);
  keeperOfB = await holder('start-keeper-b', 'administration-storekeeper', 'branch', atB);
  masterData = await holder('start-masters', 'administration-master-data', 'organization', atA);
  // Step 4 of the list: the adjustments' chain, its one rung at the company's level.
  const chain = await request(world.app)
    .put('/api/v1/platform/approvals')
    .set('Authorization', `Bearer ${world.adminToken}`)
    .send({
      requestType: STOCK_ADJUSTMENT_APPROVAL_TYPE,
      ...{ departmentCatalogId: null, branchId: atA.branchId, isActive: true, basedOn: null },
      steps: [
        {
          permissionKey: 'administrationStockAdjustment.approve',
          ...{ level: 'organization', label: null },
        },
      ],
    });
  expect(chain.status, JSON.stringify(chain.body)).toBe(200);
}, 240_000);
afterEach(returnsHeldAfterEach);
afterAll(stopAdministration);

const PAIR = 'ADMINISTRATION_SEPARATION_OF_DUTIES';
const postOf = (who: Person, path: string, { id, version }: { id: string; version: number }) =>
  as(who).post(`${path}/${id}/post`, { version });

describe('a store started by the ready-made roles alone (P5 plan §15; P5.12)', () => {
  it('from the count to a clean report: each of them does their own part, and is refused the opening or the receipt where it is another’s', async () => {
    const { affairs, auditor, manager, officer, paper, toner } = here;
    const store = await storeOf();
    // Bought and approved by their own roles; four of its ten reams came before the count.
    const order = await orderOf([
      [paper, 10, store],
      [toner, 3, store],
    ]);
    const counted = {
      ...{ warehouseId: store.id, asOfDate: cairoYmd(new Date()) },
      lines: [
        // Nine reams are on the shelf. The four of the order are left to its receipt.
        { itemId: paper.id, unitId: paper.unitId, qty: 9 - 4, notes: 'خُصم ما وصل على أمر الشراء' },
        { itemId: toner.id, unitId: toner.unitId, qty: 2 },
      ],
    };

    // Step 7. The opening: written by one of its two roles and posted by the other.
    for (const who of [keeper, officer, manager, auditor]) {
      refused(await as(who).post('/opening-balances', counted), 403, 'FORBIDDEN');
    }
    const written = answered<Opening>(await as(masterData).post('/opening-balances', counted), 201);
    refused(await postOf(masterData, '/opening-balances', written), 403, PAIR, ['actor:OB1']);
    refused(await postOf(keeper, '/opening-balances', written), 403, 'FORBIDDEN');
    const opened = answered<Opening>(await postOf(affairs, '/opening-balances', written));
    expect(opened.status).toBe('posted');
    expect([await onHand(store, paper), await onHand(store, toner)]).toEqual([5, 2]);

    // Step 8. What came before the count is received, and the balance is what was counted.
    const receipt = (lines: Record<string, unknown>[]) => ({
      ...{ purchaseOrderId: order.id, warehouseId: store.id, lines },
    });
    const first = receipt([came(order, 0, 4)]);
    for (const who of [masterData, affairs, officer, manager, auditor]) {
      refused(await as(who).post('/goods-receipts', first), 403, 'FORBIDDEN');
    }
    // The same role in another branch: an order that brings theirs nothing is, to them, one that does not
    // exist.
    refused(await as(keeperOfB).post('/goods-receipts', first), 404, 'NOT_FOUND');
    const receive = async (lines: Record<string, unknown>[]): Promise<Receipt> => {
      const draft = answered<Receipt>(
        await as(keeper).post('/goods-receipts', receipt(lines)),
        201,
      );
      const done = answered<Receipt>(await postOf(keeper, '/goods-receipts', draft));
      expect(done.status).toBe('posted');
      return done;
    };
    await receive([came(order, 0, 4)]);
    expect(await onHand(store, paper)).toBe(9);
    expect(await progress(order)).toEqual(['issued', 'partiallyReceived', [4, 0], [0, 0]]);
    const [due] = answered<AdministrationReceivableOrderDto[]>(
      await as(keeper).get(`/goods-receipts/receivable?page=1&pageSize=20&warehouseId=${store.id}`),
    );
    expect(due?.lines.map(({ toComeQty }) => toComeQty)).toEqual([6, 3]);

    // The second delivery: five reams came and six were typed, which closed the order.
    const giveBack = async ({ id }: Receipt, lines: Record<string, unknown>[]): Promise<void> => {
      const draft = answered<Return>(
        await as(keeper).post('/supplier-returns', { goodsReceiptId: id, lines }),
        201,
      );
      const done = answered<Return>(await postOf(keeper, '/supplier-returns', draft));
      expect(done.status).toBe('posted');
    };
    const wrong = await receive([came(order, 0, 6), came(order, 1, 3)]);
    expect(await progress(order)).toEqual(['closed', 'fullyReceived', [10, 0], [3, 0]]);
    await giveBack(wrong, [back(wrong, 0, 1, { reasonCode: 'entryError' })]);
    expect(await progress(order)).toEqual(['issued', 'partiallyReceived', [9, 0], [3, 0]]);
    // The last ream comes; and one of the toners, being damaged, really goes back.
    await receive([came(order, 0, 1)]);
    expect(await progress(order)).toEqual(['closed', 'fullyReceived', [10, 0], [3, 0]]);
    await giveBack(wrong, [back(wrong, 1, 1)]);
    expect(await progress(order), 'closed for good').toEqual([
      ...['closed', 'fullyReceived', [10, 0], [3, 0]],
    ]);
    expect([await onHand(store, paper), await onHand(store, toner)]).toEqual([15, 4]);

    // Two reams left on paper: the keeper says so, and only the Affairs manager's approval takes them
    // off.
    const drafted = answered<Adjustment>(
      await as(keeper).post('/stock-adjustments', {
        warehouseId: store.id,
        lines: [
          {
            ...{ itemId: paper.id, unitId: paper.unitId, kind: 'adjustmentOut', qty: 2 },
            ...{ reasonCode: 'issuedOnPaper', reason: 'صرف بإذن ورقي قبل المرحلة السادسة' },
          },
        ],
      }),
      201,
    );
    const sent = answered<Adjustment>(
      await as(keeper).post(`/stock-adjustments/${drafted.id}/submit`, {
        version: drafted.version,
      }),
    );
    const approval = { version: sent.version, decision: 'approved' };
    const decide = (who: Person) =>
      as(who).post(`/stock-adjustments/${drafted.id}/decide`, approval);
    refused(await decide(keeper), 403, 'FORBIDDEN');
    expect(await onHand(store, paper)).toBe(15);
    expect([200, 204]).toContain((await decide(affairs)).status);
    expect(await onHand(store, paper)).toBe(13);

    // Step 9. The report, by a role that reads the stock of the whole company.
    for (const who of [affairs, auditor]) {
      const { checks } = answered<AdministrationStockIntegrityDto>(
        await as(who).get('/reports/stock-integrity'),
      );
      expect(checks.map(({ check, ran, found }) => [check, ran, found])).toEqual(
        checks.map(({ check }) => [check, true, 0]),
      );
      expect(checks.length).toBeGreaterThan(0);
    }
  });

  it('a keeper who receives before their store is opened spoils the opening of what came, for good: hence the list gives them the role last', async () => {
    const { affairs, paper } = here;
    const store = await storeOf();
    const order = await orderOf([[paper, 5, store]]);
    const draft = answered<Receipt>(
      await as(keeper).post('/goods-receipts', {
        ...{ purchaseOrderId: order.id, warehouseId: store.id, lines: [came(order, 0, 5)] },
      }),
      201,
    );
    answered(await postOf(keeper, '/goods-receipts', draft));
    refused(
      await as(affairs).post('/opening-balances', {
        ...{ warehouseId: store.id, asOfDate: cairoYmd(new Date()) },
        lines: [{ itemId: paper.id, unitId: paper.unitId, qty: 7 }],
      }),
      422,
      'ADMINISTRATION_OPENING_BALANCE_NOT_FIRST',
      ['lines.0.itemId:alreadyMoved'],
    );
  });
});
