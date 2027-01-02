// How the stock issues' screens read one (P6 plan §6.6, §9.4; P6.W3a to P6.W5a), rule by rule: the acts its
// record draws of those the server lists, and what a draft's line is marked with: more than is left of it, and
// more than its store holds, each line in its turn.
import { describe, expect, it } from 'vitest';
import { ADMINISTRATION_STOCK_ISSUE_ACTIONS } from '@ecms/contracts';
import { translate } from '../../../platform/localization/i18n';
import { act } from '../purchase-request-fixtures';
import { issueLine } from '../stock-issue-fixtures';
import {
  STOCK_ISSUE_RECORD_ACTS,
  overLeftMark,
  shortMarks,
  stockIssueActs,
} from './stock-issue-view';

const CREATE = 'administrationStockIssue.create';
const P = 'administration.stockIssues';
const STOCK = 'administration.stockAdjustments';

describe('the acts of its record', () => {
  it('are a draft’s edit, its posting and its cancel, and a posted one’s return, and the server lists others that no button is drawn for yet', () => {
    const listed = ADMINISTRATION_STOCK_ISSUE_ACTIONS.map((key) => act(key, CREATE));
    expect(stockIssueActs({ availableActions: listed }).map(({ key }) => key)).toEqual([
      'edit',
      'post',
      'cancel',
      'return',
    ]);
    expect(stockIssueActs({ availableActions: [] })).toEqual([]);
  });

  it('are as the server listed them, held or not, each with its word', () => {
    const held = act('cancel', CREATE, 'outOfReach');
    expect(stockIssueActs({ availableActions: [held] })).toEqual([held]);
    for (const key of STOCK_ISSUE_RECORD_ACTS)
      expect(translate('ar', `${P}.acts.${key}`), key).not.toContain(P);
  });
});

describe('a draft’s line over what is left of it', () => {
  const mark = (qty: number, leftQty: number | null, issuable: boolean | null = true) =>
    overLeftMark({ qty, leftQty }, issuable);

  it('is marked with what is left, from the first piece over it', () => {
    expect([mark(4, 5), mark(5, 5)]).toEqual([null, null]);
    expect(mark(6, 5)).toEqual({ key: `${P}.lines.overLeft`, qty: 5 });
    // Of a line others took whole, a figure of 0 would say nothing of why.
    expect(mark(1, 0)).toEqual({ key: `${P}.lines.leftNone` });
  });

  it('is not marked once its request takes no issue, whose note says it, nor on an issue that ended', () => {
    expect([mark(6, 0, false), mark(6, 0, null), mark(6, null)]).toEqual([null, null, null]);
  });
});

describe('a draft’s lines over what the store holds', () => {
  const said = (...lines: Parameters<typeof issueLine>[0][]) =>
    Object.fromEntries(shortMarks(lines.map((line) => issueLine(line))));

  it('are marked with what there is, and are not while the store can meet them', () => {
    expect(said({ qty: 40, onHandQty: 40 })).toEqual({});
    expect(said({ qty: 41, onHandQty: 40 })).toEqual({
      'il-1': { key: `${STOCK}.lines.short`, qty: 40 },
    });
    expect(said({ qty: 1, onHandQty: 0 })).toEqual({ 'il-1': { key: `${STOCK}.lines.shortNone` } });
  });

  it('are asked in turn, where two of them give out one item', () => {
    const one = { itemId: 'i-9', onHandQty: 5 };
    expect(said({ ...one, lineId: 'a', qty: 3 }, { ...one, lineId: 'b', qty: 3 })).toEqual({
      b: { key: `${STOCK}.lines.short`, qty: 2 },
    });
  });

  it('are never marked for whoever is not told what the store holds', () => {
    expect(said({ qty: 999, onHandQty: null })).toEqual({});
  });
});
