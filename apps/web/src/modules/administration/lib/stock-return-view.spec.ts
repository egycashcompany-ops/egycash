// How the stock returns' screens read one (P6 plan §6.6, §9.4; P6.W4a), rule by rule: the acts its record draws
// of those the server lists, where a return starts from, and what a draft's line is marked with.
import { describe, expect, it } from 'vitest';
import { ADMINISTRATION_STOCK_RETURN_ACTIONS } from '@ecms/contracts';
import { translate } from '../../../platform/localization/i18n';
import { act } from '../purchase-request-fixtures';
import { stockReturnLine } from '../stock-return-fixtures';
import {
  STOCK_RETURN_RECORD_ACTS,
  overReturnableMark,
  postedIssuesPath,
  stockReturnActs,
  stockReturnLineMarks,
} from './stock-return-view';

const CREATE = 'administrationStockReturn.create';
const P = 'administration.stockReturns';
const BACK = 'administration.supplierReturns';

describe('the acts of its record', () => {
  it('are a draft’s edit, its posting and its cancel, and the server lists others that no button is drawn for yet', () => {
    const listed = ADMINISTRATION_STOCK_RETURN_ACTIONS.map((key) => act(key, CREATE));
    for (const sent of [listed, [...listed].reverse()])
      expect(stockReturnActs({ availableActions: sent }).map(({ key }) => key)).toEqual([
        'edit',
        'post',
        'cancel',
      ]);
    expect(stockReturnActs({ availableActions: [] })).toEqual([]);
  });

  it('are as the server listed them, held or not, each with its word', () => {
    const held = act('post', CREATE, 'outOfReach');
    expect(stockReturnActs({ availableActions: [held] })).toEqual([held]);
    for (const key of STOCK_RETURN_RECORD_ACTS)
      expect(translate('ar', `${P}.acts.${key}`), key).not.toContain(P);
  });
});

describe('where a return starts', () => {
  it('is the posted issues, of one store where one is chosen', () => {
    expect(postedIssuesPath()).toBe('/administration/stock-issues?status=posted');
    expect(postedIssuesPath('w-1')).toBe(
      '/administration/stock-issues?status=posted&warehouse=w-1',
    );
  });
});

describe('what a draft’s line is marked with', () => {
  it('is more than may still come back, with what may, and never a line that is within it', () => {
    expect(stockReturnLineMarks(stockReturnLine({ qty: 5, returnableQty: 4 }))).toEqual([
      { key: `${BACK}.lines.overReturnable`, qty: 4 },
    ]);
    // Of a line that came back whole, a figure of 0 would say nothing of why.
    expect(stockReturnLineMarks(stockReturnLine({ qty: 1, returnableQty: 0 }))).toEqual([
      { key: `${BACK}.refusals.qtyNone` },
    ]);
    expect(stockReturnLineMarks(stockReturnLine({ qty: 5, returnableQty: 5 }))).toEqual([]);
    // Not said of a return that ended.
    expect(stockReturnLineMarks(stockReturnLine({ qty: 5, returnableQty: null }))).toEqual([]);
  });

  it('is «other» with no words of its own, beside that too', () => {
    const line = stockReturnLine({ qty: 5, reasonCode: 'other', returnableQty: 4 });
    expect(stockReturnLineMarks(line).map(({ key }) => key)).toEqual([
      `${BACK}.lines.overReturnable`,
      `${BACK}.lines.reasonWordsMissing`,
    ]);
    expect(stockReturnLineMarks({ ...line, returnableQty: 5, reason: 'جفّ الحبر' })).toEqual([]);
    expect(stockReturnLineMarks(stockReturnLine({ reason: null }))).toEqual([]);
  });

  it('says one thing in one pair of words, on the record and in a refusal', () => {
    expect(overReturnableMark(0)).toEqual({ key: `${BACK}.refusals.qtyNone` });
    expect(overReturnableMark(3)).toEqual({ key: `${BACK}.lines.overReturnable`, qty: 3 });
  });
});
