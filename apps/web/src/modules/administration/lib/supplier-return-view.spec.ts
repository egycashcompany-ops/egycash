// How the supplier returns' screens read one (P5 plan §7.9, §9.4), proven by its rules: the acts drawn here,
// as the server listed them; which of the two a return is; what is said of the order; what a draft's line is
// marked with; and the reasons in words.
import { describe, expect, it } from 'vitest';
import { ADMINISTRATION_RETURN_OUTCOMES } from '@ecms/contracts';
import { translate } from '../../../platform/localization/i18n';
import { act } from '../purchase-request-fixtures';
import {
  returnableLines,
  returnBoxes,
  returnCancelled,
  returnDraft,
  returnLine,
  returnPosted,
} from '../supplier-return-fixtures';
import {
  returnEffectKey,
  returnKindOf,
  returnLineMarks,
  returnReasonWords,
  supplierReturnActs,
} from './supplier-return-view';

const CREATE = 'administrationSupplierReturn.create';
const P = 'administration.supplierReturns';
const correction = returnLine({ reasonCode: 'entryError' });

describe('the record’s buttons', () => {
  it('are the listed acts in the contracts’ order, a held one with its reason', () => {
    const [post, held] = [act('post', CREATE), act('cancel', CREATE, 'outOfReach')];
    expect(supplierReturnActs(returnDraft({ availableActions: [held, post] }))).toEqual([
      post,
      held,
    ]);
  });

  it('leave out an act this page has no button for, and are none once the return ended', () => {
    // The server lists a draft's edit, whose form comes with P5.W4b.
    const listed = [act('edit', CREATE), act('reopen', CREATE)];
    expect(supplierReturnActs(returnDraft({ availableActions: listed }))).toEqual([]);
    expect(supplierReturnActs(returnDraft()).map(({ key }) => key)).toEqual(['post', 'cancel']);
    expect(supplierReturnActs(returnPosted())).toEqual([]);
    expect(supplierReturnActs(returnCancelled())).toEqual([]);
  });
});

describe('which of the two a return is', () => {
  it('is a correction where every line says so, goods under any other reason, and neither with no line', () => {
    expect(returnKindOf([correction, correction])).toBe('correction');
    for (const reasonCode of ['damaged', 'offSpec', 'expired', 'other'] as const) {
      expect(returnKindOf([returnLine({ reasonCode })]), reasonCode).toBe('goods');
    }
    expect(returnKindOf([returnLine(), returnBoxes])).toBe('goods');
    expect(returnKindOf([correction, returnLine()])).toBe('goods');
    expect(returnKindOf([])).toBeNull();
  });
});

describe('what is said of the order', () => {
  const { outcome } = returnableLines();

  it('is what the posting did, by the server’s word and never by the kind', () => {
    for (const lines of [[returnLine()], [correction]]) {
      expect(returnEffectKey(returnPosted({ lines, gaveBack: true }), undefined)).toBe(
        `${P}.order.tookBack`,
      );
      // What the receipt's read answers now is of the next return, not of this one.
      expect(returnEffectKey(returnPosted({ lines, gaveBack: false }), outcome)).toBe(
        `${P}.order.unchanged`,
      );
    }
  });

  it('is, of a draft, what the receipt answers of its own kind', () => {
    for (const mine of ADMINISTRATION_RETURN_OUTCOMES) {
      const other = mine === 'comesAgain' ? 'orderUnchanged' : 'comesAgain';
      expect(returnEffectKey(returnDraft(), { goods: mine, correction: other }), mine).toBe(
        `${P}.effects.${mine}`,
      );
      expect(
        returnEffectKey(returnDraft({ lines: [correction] }), { goods: other, correction: mine }),
        mine,
      ).toBe(`${P}.effects.${mine}`);
    }
  });

  it('is nothing where it is not known, with no line yet, and of a cancelled return', () => {
    expect(returnEffectKey(returnDraft(), undefined)).toBeNull();
    expect(returnEffectKey(returnDraft({ lines: [] }), outcome)).toBeNull();
    expect(returnEffectKey(returnCancelled(), outcome)).toBeNull();
  });
});

describe('what a draft’s line is marked with', () => {
  it('is more than is left to return now, with what is, and never a line that has as much', () => {
    expect(returnLineMarks(returnLine({ qty: 5, returnableQty: 4 }))).toEqual([
      { key: `${P}.lines.overReturnable`, qty: 4 },
    ]);
    expect(returnLineMarks(returnLine({ qty: 5, returnableQty: 0 }))).toEqual([
      { key: `${P}.lines.overReturnable`, qty: 0 },
    ]);
    expect(returnLineMarks(returnLine({ qty: 5, returnableQty: 5 }))).toEqual([]);
    // Not said of a return that ended.
    expect(returnLineMarks(returnLine({ qty: 5, returnableQty: null }))).toEqual([]);
  });

  it('is «other» with no words of its own, beside that too', () => {
    const line = returnLine({ reasonCode: 'other', returnableQty: 4 });
    expect(returnLineMarks(line).map(({ key }) => key)).toEqual([
      `${P}.lines.overReturnable`,
      `${P}.lines.reasonWordsMissing`,
    ]);
    expect(returnLineMarks({ ...line, returnableQty: 50, reason: 'كرتونة مبللة' })).toEqual([]);
    expect(returnLineMarks(returnLine({ reason: null }))).toEqual([]);
  });
});

describe('the reasons', () => {
  it('stand in the server’s order, in the reader’s words, on one line', () => {
    const t = (key: string): string => translate('en', key);
    expect(returnReasonWords(['offSpec', 'damaged'], t)).toBe(
      `${t(`${P}.reasonCodes.offSpec`)} · ${t(`${P}.reasonCodes.damaged`)}`,
    );
    expect(returnReasonWords(['entryError'], t)).toBe(t(`${P}.reasonCodes.entryError`));
    expect(returnReasonWords([], t)).toBe('');
  });
});
