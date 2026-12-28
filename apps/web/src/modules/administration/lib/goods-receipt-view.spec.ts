// How the goods receipts' screens read one (P5 plan §6.12, §9.4), proven by its rules: the acts drawn here,
// as the server listed them; whether the order takes no more; and what a draft's line is marked with.
import { describe, expect, it } from 'vitest';
import { ADMINISTRATION_PURCHASE_ORDER_STATUSES } from '@ecms/contracts';
import {
  receiptCancelled,
  receiptDraft,
  receiptLine,
  receiptPosted,
} from '../goods-receipt-fixtures';
import { act } from '../purchase-request-fixtures';
import { goodsReceiptActs, orderTakesNoMore, receiptLineMarks } from './goods-receipt-view';

const CREATE = 'administrationGoodsReceipt.create';
const L = 'administration.goodsReceipts.lines';

describe('the record’s buttons', () => {
  it('are the listed acts in the contracts’ order, a held one with its reason', () => {
    const [edit, held] = [act('edit', CREATE), act('cancel', CREATE, 'outOfReach')];
    expect(goodsReceiptActs(receiptDraft({ availableActions: [held, edit] }))).toEqual([
      edit,
      held,
    ]);
  });

  it('leave out an act this page has no button for, and are none once the receipt ended', () => {
    // The server lists a draft's posting, held or not, which has no screen before P5.W4b.
    for (const reason of [null, 'separationOfDuties', 'notReceivable', 'outOfReach']) {
      const listed = [act('post', CREATE, reason), act('reopen', CREATE)];
      expect(goodsReceiptActs(receiptDraft({ availableActions: listed })), reason ?? 'on').toEqual(
        [],
      );
    }
    // Nor has the return that it offers of a posted one.
    const returns = [act('return', 'administrationSupplierReturn.create')];
    expect(goodsReceiptActs(receiptPosted({ availableActions: returns }))).toEqual([]);
    expect(goodsReceiptActs(receiptPosted())).toEqual([]);
    expect(goodsReceiptActs(receiptCancelled())).toEqual([]);
  });
});

describe('whether the order takes no more goods', () => {
  it('is no while it is issued, and yes at every other status', () => {
    expect(
      ADMINISTRATION_PURCHASE_ORDER_STATUSES.filter((status) => !orderTakesNoMore(status)),
    ).toEqual(['issued']);
  });

  it('is no of an order that was not found', () => {
    expect(orderTakesNoMore(null)).toBe(false);
  });
});

describe('what a draft’s line is marked with', () => {
  const refused = { deliveredQty: 12, acceptedQty: 10, rejectedQty: 2 };

  it('is more accepted than is to come now, with what is', () => {
    const line = receiptLine({ acceptedQty: 50, toComeQty: 30 });
    expect(receiptLineMarks(line, 'issued')).toEqual([{ key: `${L}.overToCome`, qty: 30 }]);
    expect(receiptLineMarks({ ...line, toComeQty: 0 }, 'issued')).toEqual([
      { key: `${L}.overToCome`, qty: 0 },
    ]);
    // Up to the last of it, nothing is odd.
    expect(receiptLineMarks({ ...line, toComeQty: 50 }, 'issued')).toEqual([]);
  });

  it('is nothing about what is to come while that is unknown, or once the order takes no more', () => {
    const line = receiptLine({ acceptedQty: 50, toComeQty: 0 });
    expect(receiptLineMarks({ ...line, toComeQty: null }, 'issued')).toEqual([]);
    expect(receiptLineMarks(line, 'closed')).toEqual([]);
    expect(receiptLineMarks(line, 'cancelled')).toEqual([]);
    // An order that was not found is not one that ended.
    expect(receiptLineMarks(line, null)).toEqual([{ key: `${L}.overToCome`, qty: 0 }]);
  });

  it('is a refusal with no reason, whatever the order says', () => {
    const line = receiptLine({ ...refused, reasonCode: null });
    expect(receiptLineMarks(line, 'issued')).toEqual([{ key: `${L}.reasonMissing` }]);
    expect(receiptLineMarks(line, 'closed')).toEqual([{ key: `${L}.reasonMissing` }]);
  });

  it('is «other» with no words, and no other reason without them', () => {
    const line = receiptLine({ ...refused, reasonCode: 'other', reason: null });
    expect(receiptLineMarks(line, 'issued')).toEqual([{ key: `${L}.reasonWordsMissing` }]);
    expect(receiptLineMarks({ ...line, reason: 'لون غير مطلوب' }, 'issued')).toEqual([]);
    expect(receiptLineMarks({ ...line, reasonCode: 'damaged' }, 'issued')).toEqual([]);
  });

  it('is both, what is to come first', () => {
    const line = receiptLine({ ...refused, toComeQty: 4 });
    expect(receiptLineMarks(line, 'issued').map(({ key }) => key)).toEqual([
      `${L}.overToCome`,
      `${L}.reasonMissing`,
    ]);
  });
});
