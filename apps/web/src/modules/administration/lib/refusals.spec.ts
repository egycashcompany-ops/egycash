// The server's refusals, worded beside the field each one names (design §13.6 E, §5.15) — the
// dialogs' server-error mapping. Each refusal is built as the API sends it (its code and its
// `details`, the shapes `packages/contracts/src/errors/index.ts` documents), and each detail lands
// on the form's own box for that field, in words the catalog holds in both languages.
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ADMINISTRATION_APPROVAL_CHAIN_PROBLEMS,
  ADMINISTRATION_GOODS_RECEIPT_DRAFT_PROBLEMS,
  ADMINISTRATION_GOODS_RECEIPT_POST_PROBLEMS,
  ADMINISTRATION_ITEM_UNIT_LOCKS,
  ADMINISTRATION_MATERIAL_REQUEST_REMAINDER_PROBLEMS,
  ADMINISTRATION_OPENING_BALANCE_DRAFT_PROBLEMS,
  ADMINISTRATION_OPENING_BALANCE_POST_PROBLEMS,
  ADMINISTRATION_PURCHASE_ORDER_CANCEL_PROBLEMS,
  ADMINISTRATION_PURCHASE_ORDER_DRAFT_PROBLEMS,
  ADMINISTRATION_PURCHASE_ORDER_PRINT_PROBLEMS,
  ADMINISTRATION_PURCHASE_ORDER_RECEIVE_PROBLEMS,
  ADMINISTRATION_PURCHASE_ORDER_REMAINDER_PROBLEMS,
  ADMINISTRATION_PURCHASE_ORDER_SUBMIT_PROBLEMS,
  ADMINISTRATION_PURCHASE_REQUEST_REMAINDER_PROBLEMS,
  ADMINISTRATION_QUOTATION_DUPLICATE_FIELDS,
  ADMINISTRATION_QUOTATION_FILE_PROBLEMS,
  ADMINISTRATION_QUOTATION_PROBLEMS,
  ADMINISTRATION_RFQ_AWARD_PROBLEMS,
  ADMINISTRATION_RFQ_CLOSE_PROBLEMS,
  ADMINISTRATION_RFQ_ISSUE_PROBLEMS,
  ADMINISTRATION_RFQ_PRINT_PROBLEMS,
  ADMINISTRATION_RFQ_SOURCE_PROBLEMS,
  ADMINISTRATION_STOCK_ADJUSTMENT_DRAFT_PROBLEMS,
  ADMINISTRATION_STOCK_ADJUSTMENT_SUBMIT_PROBLEMS,
  ADMINISTRATION_STOCK_DOCUMENT_PRINT_PROBLEMS,
  ADMINISTRATION_SUPPLIER_RETURN_DRAFT_PROBLEMS,
  ADMINISTRATION_SUPPLIER_RETURN_POST_PROBLEMS,
  ErrorCodes,
  type Locale,
} from '@ecms/contracts';
import { ApiError, patch } from '../../../shared/lib/api-client';
import { errorMessage } from '../../../shared/lib/errors';
import { formatNumber } from '../../../shared/lib/format';
import { translate } from '../../../platform/localization/i18n';
import {
  ADJUSTMENT_REFUSAL_KEYS,
  AWARD_REFUSAL_KEYS,
  OPENING_REFUSAL_KEYS,
  ORDER_REFUSAL_KEYS,
  QUOTATION_REFUSAL_KEYS,
  RECEIPT_REFUSAL_KEYS,
  REFUSAL_FIELD_KEYS,
  REMAINDER_REFUSAL_KEYS,
  REQUEST_REFUSAL_KEYS,
  RETURN_REFUSAL_KEYS,
  adjustmentNeedsAmendment,
  adjustmentRefusalAlert,
  adjustmentRefusalAt,
  adjustmentRefusalSentence,
  adjustmentRefusalWords,
  awardRefusalAlert,
  awardRefusalWords,
  awardRefusalsAt,
  carryEdits,
  draftMoved,
  fieldRefusal,
  fileMissingKey,
  maybeStored,
  openingNeedsAmendment,
  openingRefusalAlert,
  openingRefusalAt,
  openingRefusalWords,
  orderRefusalAlert,
  orderRefusalAt,
  orderRefusalSentence,
  orderRefusalWords,
  orderedNumbers,
  overReturnableWord,
  overToComeWord,
  quotationRefusalAlert,
  quotationRefusalAt,
  quotationRefusalWords,
  receiptRefusalAlert,
  receiptRefusalAt,
  receiptRefusalSentence,
  receiptRefusalWords,
  refusalFieldKeys,
  remainderLeftWord,
  remainderRefusalSentence,
  remainderRefusalSentences,
  remainderRefusalWords,
  requestRefusalAlert,
  requestRefusalAt,
  requestRefusalSentences,
  requestRefusalWords,
  returnRefusalAlert,
  returnRefusalAt,
  returnRefusalSentence,
  returnRefusalWords,
  RFQ_REFUSAL_KEYS,
  rfqRefusalAlert,
  rfqRefusalAt,
  rfqRefusalWords,
  shortLineWord,
  wasNotFound,
} from './refusals';

const refused = (
  code: string,
  details: { field?: string; code: string; message?: string }[],
  status = 422,
) =>
  new ApiError(
    code,
    'server english',
    status,
    details.map((detail) => ({ message: 'server english', ...detail })),
  );

describe('a refusal lands on the box it names', () => {
  it('a duplicate on the name, the code or the barcode', () => {
    expect(
      refusalFieldKeys(
        refused(ErrorCodes.ADMINISTRATION_DUPLICATE, [{ field: 'name', code: 'duplicate' }], 409),
      ),
    ).toEqual({ nameAr: 'administration.refusals.duplicate.name' });
    expect(
      refusalFieldKeys(
        refused(ErrorCodes.ADMINISTRATION_DUPLICATE, [{ field: 'code', code: 'duplicate' }], 409),
      ),
    ).toEqual({ code: 'administration.refusals.duplicate.code' });
    expect(
      refusalFieldKeys(
        refused(
          ErrorCodes.ADMINISTRATION_DUPLICATE,
          [{ field: 'barcode', code: 'duplicate' }],
          409,
        ),
      ),
    ).toEqual({ barcode: 'administration.refusals.duplicate.barcode' });
  });

  it('a refused parent, in the words of its problem', () => {
    for (const problem of ['self', 'cycle', 'tooDeep', 'inactive', 'hasChildren']) {
      expect(
        refusalFieldKeys(
          refused(ErrorCodes.ADMINISTRATION_CATEGORY_PARENT_INVALID, [
            { field: 'parentId', code: problem },
          ]),
        ),
      ).toEqual({ parentId: `administration.refusals.parent.${problem}` });
    }
  });

  it('levels out of order on every level the server names', () => {
    expect(
      refusalFieldKeys(
        refused(ErrorCodes.ADMINISTRATION_STOCK_LEVELS_ORDER, [
          { field: 'minQty', code: 'outOfOrder' },
          { field: 'maxQty', code: 'outOfOrder' },
        ]),
      ),
    ).toEqual({
      minQty: 'administration.refusals.levelsOutOfOrder',
      maxQty: 'administration.refusals.levelsOutOfOrder',
    });
  });

  it('a retired unit or category, and a category that wants its subcategory named', () => {
    expect(
      refusalFieldKeys(
        refused(ErrorCodes.ADMINISTRATION_REFERENCE_INACTIVE, [
          { field: 'unitId', code: 'inactive' },
          { field: 'categoryId', code: 'inactive' },
        ]),
      ),
    ).toEqual({
      unitId: 'administration.refusals.inactive.unitId',
      categoryId: 'administration.refusals.inactive.categoryId',
    });
    expect(
      refusalFieldKeys(
        refused(ErrorCodes.ADMINISTRATION_SUBCATEGORY_REQUIRED, [
          { field: 'categoryId', code: 'subcategoryRequired' },
        ]),
      ),
    ).toEqual({ categoryId: 'administration.refusals.subcategoryRequired' });
  });

  it('a keeper who left, a store that may not retire, and a branch outside the top bar’s choice', () => {
    expect(
      refusalFieldKeys(
        refused(ErrorCodes.ADMINISTRATION_EMPLOYEE_EXITED, [
          { field: 'responsibleEmployeeId', code: 'exited' },
        ]),
      ),
    ).toEqual({ responsibleEmployeeId: 'administration.refusals.keeperExited' });
    expect(
      refusalFieldKeys(
        refused(ErrorCodes.ADMINISTRATION_DEACTIVATION_BLOCKED, [
          { field: 'isActive', code: 'holdsStock' },
          { field: 'isActive', code: 'openDocument' },
        ]),
      ),
    ).toEqual({ isActive: 'administration.refusals.deactivation.holdsStock' });
    expect(
      refusalFieldKeys(
        refused(
          ErrorCodes.VALIDATION_FAILED,
          [{ field: 'body.branchId', code: 'OUT_OF_REACH' }],
          400,
        ),
      ),
    ).toEqual({ branchId: 'administration.refusals.branchOutOfReach' });
  });

  it('an item’s unit that a purchase request, an RFQ, a purchase order or a material request already names in it, or that stock has moved in', () => {
    for (const code of ADMINISTRATION_ITEM_UNIT_LOCKS) {
      expect(
        refusalFieldKeys(
          refused(ErrorCodes.ADMINISTRATION_ITEM_UNIT_LOCKED, [{ field: 'unitId', code }]),
        ),
      ).toEqual({ unitId: 'administration.refusals.unitLocked' });
    }
    // Beside the box and in the alert, in either language: all four documents hold the unit (P3.W1,
    // P4.4, P6.1), and a movement does (P5.2).
    const locked = new ApiError(ErrorCodes.ADMINISTRATION_ITEM_UNIT_LOCKED, 'x', 422);
    const box = (locale: Locale): string => translate(locale, 'administration.refusals.unitLocked');
    for (const words of [box('ar'), errorMessage(locked, 'ar')]) {
      expect(words).toContain('طلب شراء أو طلب عروض أسعار أو أمر شراء أو طلب صرف');
      expect(words).toContain('حركة في المخزون');
    }
    for (const words of [box('en'), errorMessage(locked, 'en')]) {
      expect(words).toMatch(
        /a purchase request, a request for quotation, a purchase order or a material request/iu,
      );
      expect(words).toContain('stock of it has moved');
    }
    // A lock the contracts do not name is left to the alert's sentence.
    expect(
      refusalFieldKeys(
        refused(ErrorCodes.ADMINISTRATION_ITEM_UNIT_LOCKED, [
          { field: 'unitId', code: 'receiptLine' },
        ]),
      ),
    ).toEqual({});
  });

  it('whether an item is a stock item, once stock of it has moved, beside that box alone', () => {
    const kindLock = (field: string, code: string): ReturnType<typeof refusalFieldKeys> =>
      refusalFieldKeys(refused(ErrorCodes.ADMINISTRATION_ITEM_KIND_LOCKED, [{ field, code }]));
    expect(kindLock('stockTracked', 'stockMovement')).toEqual({
      stockTracked: 'administration.refusals.kindLocked',
    });
    // A document's line holds the unit and never the kind, so its lock is not worded as a movement.
    expect(kindLock('stockTracked', 'purchaseRequestLine')).toEqual({});
    expect(kindLock('unitId', 'stockMovement')).toEqual({});
    // Listed, so its words are checked with every other refusal's.
    expect(REFUSAL_FIELD_KEYS).toContain('administration.refusals.kindLocked');
    expect(translate('ar', 'administration.refusals.kindLocked')).toContain('حركة في المخزون');
    expect(translate('en', 'administration.refusals.kindLocked')).toMatch(/stock .* has moved/iu);
  });

  it('names no field for a refusal that names none — the alert box says those', () => {
    expect(refusalFieldKeys(new ApiError(ErrorCodes.FORBIDDEN, 'no', 403))).toEqual({});
    expect(refusalFieldKeys(new ApiError(ErrorCodes.STALE_DOCUMENT, 'moved', 409))).toEqual({});
    expect(refusalFieldKeys(new Error('network'))).toEqual({});
    expect(refusalFieldKeys(null)).toEqual({});
    // A detail it does not know is left to the alert box, never guessed onto a box.
    expect(
      refusalFieldKeys(
        refused(ErrorCodes.ADMINISTRATION_DUPLICATE, [{ field: 'nickname', code: 'duplicate' }]),
      ),
    ).toEqual({});
  });

  it('words a field through the reader’s catalog, and nothing for a field not named', () => {
    const keys = { nameAr: 'administration.refusals.duplicate.name' };
    const ar = (key: string): string => translate('ar', key);
    expect(fieldRefusal(keys, 'nameAr', ar)).toBe(
      translate('ar', 'administration.refusals.duplicate.name'),
    );
    expect(fieldRefusal(keys, 'code', ar)).toBeUndefined();
  });
});

describe('every word a refusal can take exists in both languages', () => {
  it.each(REFUSAL_FIELD_KEYS.map((key) => ({ key })))('$key', ({ key }) => {
    for (const locale of ['ar', 'en'] as const) {
      expect(translate(locale, key), `${locale}: ${key}`).not.toBe(key);
    }
  });
});

describe('a stale save keeps what the reader changed', () => {
  const opened = { nameAr: 'قطعة', nameEn: 'Piece', notes: '', isActive: true };

  it('lays the reader’s changes over the record as it now is', () => {
    const typed = { ...opened, notes: 'ملاحظتي' };
    const fresh = { ...opened, nameEn: 'Unit piece', version: 2 } as typeof opened;
    expect(carryEdits(opened, typed, fresh)).toEqual({
      nameAr: 'قطعة',
      nameEn: 'Unit piece',
      notes: 'ملاحظتي',
      isActive: true,
      version: 2,
    });
  });

  it('takes the other person’s value for every box the reader left alone', () => {
    const fresh = { nameAr: 'قطع', nameEn: 'Pieces', notes: 'من غيري', isActive: false };
    expect(carryEdits(opened, { ...opened }, fresh)).toEqual(fresh);
  });

  it('compares a list by what it holds, so an untouched list takes the other person’s', () => {
    const openedLists = { categoryIds: ['c-1'], contacts: [{ name: 'أحمد' }], notes: '' };
    const typed = { categoryIds: ['c-1'], contacts: [{ name: 'أحمد' }], notes: 'ملاحظتي' };
    const fresh = { categoryIds: ['c-1', 'c-2'], contacts: [{ name: 'منى' }], notes: '' };
    expect(carryEdits(openedLists, typed, fresh)).toEqual({
      categoryIds: ['c-1', 'c-2'],
      contacts: [{ name: 'منى' }],
      notes: 'ملاحظتي',
    });
    const mine = { ...typed, categoryIds: ['c-3'] };
    expect(carryEdits(openedLists, mine, fresh).categoryIds).toEqual(['c-3']);
  });

  it('keeps the reader’s typing where both changed the same box', () => {
    const typed = { ...opened, nameEn: 'Mine' };
    const fresh = { ...opened, nameEn: 'Theirs' };
    expect(carryEdits(opened, typed, fresh).nameEn).toBe('Mine');
  });
});

// P2.W1 — a purchase request's refusals (P2 plan §4.4), each built as the API sends it: a detail
// that names a line or a cut by its index in the body is worded beside that line or cut; one that
// names no box is worded in the alert, in place of the code's general sentence.
describe('a purchase request’s refusal, each detail in its place', () => {
  const R = 'administration.purchaseRequests.refusals';
  const t = (key: string, params?: Record<string, string | number>): string =>
    translate('ar', key, params);

  it('words who may raise one, the top bar’s branch and a person who left in the alert', () => {
    for (const code of ['noEmployee', 'unplaced', 'placementMismatch']) {
      expect(
        requestRefusalWords(
          refused(ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED, [{ field: 'requester', code }]),
        ),
      ).toEqual([{ key: `${R}.requester.${code}`, place: null }]);
    }
    expect(
      requestRefusalWords(
        refused(ErrorCodes.ADMINISTRATION_EMPLOYEE_EXITED, [
          { field: 'requester', code: 'exited' },
        ]),
      ),
    ).toEqual([{ key: `${R}.requester.exited`, place: null }]);
    // The request's field is `branchId`, not the warehouse's `body.branchId`, and its words are
    // the request's own.
    expect(
      requestRefusalWords(
        refused(ErrorCodes.VALIDATION_FAILED, [{ field: 'branchId', code: 'OUT_OF_REACH' }], 400),
      ),
    ).toEqual([{ key: `${R}.branchOutOfReach`, place: null }]);
  });

  it('words a line’s problem beside that line, by its index in the body sent', () => {
    expect(
      requestRefusalWords(
        refused(ErrorCodes.ADMINISTRATION_REFERENCE_INACTIVE, [
          { field: 'lines.2.itemId', code: 'inactive' },
        ]),
      ),
    ).toEqual([{ key: `${R}.itemInactive`, place: { line: 2, part: 'itemId' } }]);
    expect(
      requestRefusalWords(
        refused(ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED, [
          { field: 'lines.0.lineId', code: 'unknownLine' },
          { field: 'lines.1.qty', code: 'notPositive' },
          { field: 'lines.3.itemId', code: 'itemMissing' },
          { field: 'lines.4.itemId', code: 'itemInactive' },
        ]),
      ),
    ).toEqual([
      { key: `${R}.unknownLine`, place: { line: 0, part: 'lineId' } },
      { key: `${R}.notPositive`, place: { line: 1, part: 'qty' } },
      { key: `${R}.itemMissing`, place: { line: 3, part: 'itemId' } },
      { key: `${R}.itemInactive`, place: { line: 4, part: 'itemId' } },
    ]);
  });

  it('words the submission’s chain problems with their remedies, and its other rules', () => {
    for (const code of ['noChain', 'unstaffed', 'noEligibleApprover']) {
      expect(
        requestRefusalWords(
          refused(ErrorCodes.ADMINISTRATION_APPROVAL_CHAIN_MISSING, [{ field: 'approval', code }]),
        ),
      ).toEqual([{ key: `${R}.chain.${code}`, place: null }]);
    }
    // `noEligibleApprover` names its three remedies (P2 plan §8.2 step 4).
    const remedies = translate('en', `${R}.chain.noEligibleApprover`);
    expect(remedies).toMatch(/second person/u);
    expect(remedies).toMatch(/remove it/u);
    expect(remedies).toMatch(/another focal point/u);
    expect(
      requestRefusalWords(
        refused(ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED, [
          { field: 'lines', code: 'noLines' },
          { field: 'departmentId', code: 'copyMoved' },
        ]),
      ),
    ).toEqual([
      { key: `${R}.noLines`, place: null },
      { key: `${R}.copyMoved`, place: null },
    ]);
  });

  it('words a decision’s cuts beside each cut, and cuts that leave nothing in the alert', () => {
    const words = requestRefusalWords(
      refused(ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED, [
        { field: 'cuts.1.qty', code: 'cutTooLarge' },
        { field: 'cuts.0.lineId', code: 'unknownLine' },
      ]),
    );
    expect(requestRefusalAt(words, { cut: 1 })).toBe(`${R}.cutTooLarge`);
    expect(requestRefusalAt(words, { cut: 0 })).toBe(`${R}.unknownLine`);
    expect(requestRefusalAt(words, { cut: 2 })).toBeUndefined();
    // A cut's place is never a line's, though both are numbered.
    expect(requestRefusalAt(words, { line: 1 })).toBeUndefined();
    expect(
      requestRefusalWords(
        refused(ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED, [
          { field: 'cuts', code: 'nothingLeft' },
        ]),
      ),
    ).toEqual([{ key: `${R}.nothingLeft`, place: null }]);
  });

  it('words a withdrawal after the round’s first decision with the record’s own reason', () => {
    expect(
      requestRefusalWords(
        refused(ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED, [
          { field: 'approvalSteps', code: 'decided' },
        ]),
      ),
    ).toEqual([{ key: 'administration.purchaseRequests.reasons.decided', place: null }]);
  });

  it('says once that part of the request is ordered, however many of its lines are (P4.3)', () => {
    const ordered = refused(ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED, [
      { field: 'lines.0.orderedQty', code: 'ordered' },
      { field: 'lines.12.orderedQty', code: 'ordered' },
    ]);
    const said = { key: `${R}.ordered`, place: null };
    expect(requestRefusalWords(ordered)).toEqual([said, said]);
    // Of the request, not of a line: the dialog numbers no line, and a form that does marks none.
    expect(requestRefusalAlert(ordered, 'ar', t)).toBe(t(`${R}.ordered`));
    expect(requestRefusalAlert(ordered, 'ar', t, () => true)).toBe(t(`${R}.ordered`));
  });

  it('names the orders that hold it, each once, however many of its lines they hold (P4.W1)', () => {
    const ordered = refused(ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED, [
      { field: 'lines.0.orderedQty', code: 'ordered', message: 'PO-2026-000004, PO-2026-000009' },
      { field: 'lines.12.orderedQty', code: 'ordered', message: 'PO-2026-000009' },
      // What the server writes for its log where it knew of no order is no number.
      { field: 'lines.13.orderedQty', code: 'ordered' },
      // Nor is a number under another detail an order that holds the request.
      { field: 'lines', code: 'ordered', message: 'PO-2026-000011' },
      { field: 'lines.14.orderedQty', code: 'conflict', message: 'PO-2026-000012' },
    ]);
    expect(orderedNumbers(ordered)).toEqual(['PO-2026-000004', 'PO-2026-000009']);
    expect(orderedNumbers(new Error('offline'))).toEqual([]);
    expect(orderedNumbers(new ApiError('X', 'no details', 422))).toEqual([]);
    const one = refused(ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED, [
      { field: 'lines.0.orderedQty', code: 'ordered', message: 'PO-2026-000004, PO-2026-000009' },
      { field: 'lines.12.orderedQty', code: 'ordered', message: 'PO-2026-000009' },
    ]);
    for (const [locale, numbers] of [
      ['ar', 'PO-2026-000004، PO-2026-000009'],
      ['en', 'PO-2026-000004, PO-2026-000009'],
    ] as const) {
      const say = (key: string, params?: Record<string, string | number>): string =>
        translate(locale, key, params);
      expect(requestRefusalSentences(one, locale, say)).toEqual([
        {
          text: say(`${R}.orderedBy`, { numbers }),
          orders: ['PO-2026-000004', 'PO-2026-000009'],
        },
      ]);
    }
  });

  it('names each RFQ that still holds the request, by its number or as a draft (P3.2)', () => {
    const rfq = (n: number) => `rfqs.${String(n).padStart(24, '0')}`;
    const cited = refused(ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED, [
      { field: rfq(1), code: 'cited', message: 'RFQ-2026-000004' },
      { field: rfq(2), code: 'cited', message: 'draft' },
      { field: rfq(3), code: 'cited', message: 'draft' },
    ]);
    expect(requestRefusalWords(cited)).toEqual([
      {
        key: `${R}.cited`,
        place: null,
        params: { number: 'RFQ-2026-000004' },
        rfqId: '0'.repeat(23) + '1',
      },
      { key: `${R}.citedDrafts.one`, place: null },
      { key: `${R}.citedDrafts.one`, place: null },
    ]);
    // The cancel's dialog draws no box for it: the alert says each number, then the drafts in one
    // sentence that counts them — cancelling one of two must not bring the same words back.
    const alert = requestRefusalAlert(cited, 'ar', t);
    expect(alert).toBe(
      `${t(`${R}.cited`, { number: 'RFQ-2026-000004' })} ${t(`${R}.citedDrafts.two`)}`,
    );
    // Sentence by sentence for the dialog that opens an RFQ from its number (P3.W1): a draft, which
    // has none, names no RFQ to open.
    expect(requestRefusalSentences(cited, 'ar', t)).toEqual([
      {
        text: t(`${R}.cited`, { number: 'RFQ-2026-000004' }),
        rfq: { id: '0'.repeat(23) + '1', number: 'RFQ-2026-000004' },
      },
      { text: t(`${R}.citedDrafts.two`) },
    ]);
    const drafts = (count: number, locale: 'ar' | 'en'): string =>
      requestRefusalAlert(
        refused(
          ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED,
          Array.from({ length: count }, (_, i) => ({
            field: rfq(i + 1),
            code: 'cited',
            message: 'draft',
          })),
        ),
        locale,
        (key, params) => translate(locale, key, params),
      );
    expect(drafts(1, 'en')).toContain('is on a draft request for quotation');
    expect(drafts(3, 'en')).toContain('is on 3 draft requests for quotation');
    expect(drafts(3, 'ar')).toContain('3 مسودات');
    expect(drafts(3, 'ar')).not.toContain('{{');
    expect(alert).toContain('RFQ-2026-000004');
    expect(alert).not.toContain('{{');
  });

  it('leaves the code’s own sentence to a detail it does not word — a status, a pair, a blank reason', () => {
    for (const error of [
      refused(ErrorCodes.ADMINISTRATION_INVALID_TRANSITION, [
        { field: 'status', code: 'approved' },
      ]),
      refused(
        ErrorCodes.ADMINISTRATION_SEPARATION_OF_DUTIES,
        [{ field: 'actor', code: 'A1' }],
        403,
      ),
      refused(ErrorCodes.ADMINISTRATION_REASON_REQUIRED, [{ field: 'reason', code: 'required' }]),
      // The warehouse's branch field is the warehouse dialog's, never the request's.
      refused(
        ErrorCodes.VALIDATION_FAILED,
        [{ field: 'body.branchId', code: 'OUT_OF_REACH' }],
        400,
      ),
    ]) {
      expect(requestRefusalWords(error)).toEqual([]);
      expect(requestRefusalAlert(error, 'ar', t)).toBe(errorMessage(error, 'ar'));
    }
    expect(requestRefusalWords(new Error('offline'))).toEqual([]);
  });

  it('says in the alert what no box shows: the detail’s words in place of the code’s, a line’s with its number', () => {
    const chain = refused(ErrorCodes.ADMINISTRATION_APPROVAL_CHAIN_MISSING, [
      { field: 'approval', code: 'noEligibleApprover' },
    ]);
    expect(requestRefusalAlert(chain, 'ar', t)).toBe(t(`${R}.chain.noEligibleApprover`));
    expect(requestRefusalAlert(chain, 'ar', t)).not.toBe(errorMessage(chain, 'ar'));
    const lines = refused(ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED, [
      { field: 'lines.1.itemId', code: 'itemInactive' },
    ]);
    // The submission's dialog shows no line: the line's words go to the alert, with its number.
    expect(requestRefusalAlert(lines, 'ar', t)).toBe(
      t(`${R}.onLine`, { n: '2', words: t(`${R}.itemInactive`) }),
    );
    // The editor shows the line: the alert keeps the code's sentence, and the line its words.
    expect(requestRefusalAlert(lines, 'ar', t, (place) => 'line' in place)).toBe(
      errorMessage(lines, 'ar'),
    );
    // Once the editor is gone no line is numbered: its item says which, where it is known.
    const items = [undefined, 'أقلام'];
    const itemOf = (line: number): string | undefined => items[line];
    expect(requestRefusalAlert(lines, 'ar', t, undefined, itemOf)).toBe(
      t('administration.rfqs.refusals.onItem', {
        item: 'أقلام',
        words: t(`${R}.itemInactive`),
      }),
    );
    const first = refused(ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED, [
      { field: 'lines.0.itemId', code: 'itemInactive' },
    ]);
    expect(requestRefusalAlert(first, 'ar', t, undefined, itemOf)).toBe(
      t(`${R}.onLine`, { n: '1', words: t(`${R}.itemInactive`) }),
    );
  });
});

describe('every word a request’s refusal can take exists in both languages', () => {
  it.each(REQUEST_REFUSAL_KEYS.map((key) => ({ key })))('$key', ({ key }) => {
    for (const locale of ['ar', 'en'] as const) {
      expect(translate(locale, key), `${locale}: ${key}`).not.toBe(key);
    }
  });
});

// ── An RFQ's refusals (P3.W1) ───────────────────────────────────────────────

describe('an RFQ’s refusal, worded where the screen can say it', () => {
  const Q = 'administration.rfqs.refusals';
  const R = 'administration.purchaseRequests.refusals';
  const BLOCKED = ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED;
  const INACTIVE = ErrorCodes.ADMINISTRATION_REFERENCE_INACTIVE;
  const t = (key: string, params?: Record<string, string | number>): string =>
    translate('ar', key, params);

  const ROWS = [
    // The create, in the queue.
    [BLOCKED, 'requester', 'noEmployee', `${Q}.requester.noEmployee`, null],
    [BLOCKED, 'requester', 'unplaced', `${R}.requester.unplaced`, null],
    [BLOCKED, 'requester', 'placementMismatch', `${R}.requester.placementMismatch`, null],
    [
      ErrorCodes.ADMINISTRATION_EMPLOYEE_EXITED,
      'requester',
      'exited',
      `${Q}.requester.exited`,
      null,
    ],
    [ErrorCodes.VALIDATION_FAILED, 'branchId', 'OUT_OF_REACH', `${Q}.branchOutOfReach`, null],
    // The lines and their sources, by a create, an edit and the issue.
    [BLOCKED, 'lines.2.sources.1', 'notSourceable', `${Q}.notSourceable`, { line: 2, source: 1 }],
    [
      BLOCKED,
      'lines.0.sources.3',
      'duplicateSource',
      `${Q}.duplicateSource`,
      { line: 0, source: 3 },
    ],
    [
      BLOCKED,
      'lines.0.sources.1.qty',
      'qtyTooLarge',
      `${Q}.qtyTooLarge`,
      { line: 0, source: 1, qty: true },
    ],
    [BLOCKED, 'lines.1.sources', 'mixedItems', `${Q}.mixedItems`, { line: 1 }],
    [INACTIVE, 'lines.1.itemId', 'inactive', `${Q}.itemInactive`, { line: 1 }],
    [INACTIVE, 'supplierIds.4', 'inactive', `${Q}.supplierInactive`, { supplier: 4 }],
    // What a draft lacks when it is issued.
    [BLOCKED, 'lines', 'noLines', `${Q}.noLines`, null],
    [BLOCKED, 'supplierIds', 'noSuppliers', `${Q}.noSuppliers`, null],
    [BLOCKED, 'subject', 'missing', `${Q}.subjectMissing`, null],
    [BLOCKED, 'responseDueAt', 'missing', `${Q}.responseDueMissing`, null],
    [BLOCKED, 'responseDueAt', 'notFuture', `${Q}.responseDuePassed`, null],
    // The close, and a paper.
    [BLOCKED, 'responseDueAt', 'notReached', 'administration.rfqs.reasons.beforeDue', null],
    [BLOCKED, 'kind', 'notAvailable', `${Q}.paperNotAvailable`, null],
    [BLOCKED, 'supplierId', 'notInvited', `${Q}.notInvited`, null],
  ] as const;

  it.each(ROWS.map(([code, field, detail, key, place]) => ({ code, field, detail, key, place })))(
    '$field · $detail',
    ({ code, field, detail, key, place }) => {
      const error = refused(code, [{ field, code: detail }]);
      expect(rfqRefusalWords(error)).toEqual([{ key, place }]);
      expect(RFQ_REFUSAL_KEYS).toContain(key);
      if (place !== null) expect(rfqRefusalAt(rfqRefusalWords(error), place)).toBe(key);
    },
  );

  it('words every problem the contracts name for a source, an issue, a close and a print', () => {
    const worded = ROWS.map(([, , detail]): string => detail);
    for (const problem of [
      ...ADMINISTRATION_RFQ_SOURCE_PROBLEMS,
      ...ADMINISTRATION_RFQ_ISSUE_PROBLEMS,
      ...ADMINISTRATION_RFQ_CLOSE_PROBLEMS,
      ...ADMINISTRATION_RFQ_PRINT_PROBLEMS,
    ]) {
      expect(worded, problem).toContain(problem);
    }
  });

  it('says everything one issue lacks in one alert, in the order sent', () => {
    const issue = refused(BLOCKED, [
      { field: 'subject', code: 'missing' },
      { field: 'responseDueAt', code: 'notFuture' },
      { field: 'supplierIds', code: 'noSuppliers' },
      { field: 'lines.0.sources.1.qty', code: 'qtyTooLarge' },
    ]);
    expect(rfqRefusalAlert(issue, 'ar', t)).toBe(
      [
        t(`${Q}.subjectMissing`),
        t(`${Q}.responseDuePassed`),
        t(`${Q}.noSuppliers`),
        t(`${R}.onLine`, { n: '1', words: t(`${Q}.qtyTooLarge`) }),
      ].join(' '),
    );
  });

  it('names a line by its number, or by its item where the lines were never numbered', () => {
    const two = refused(BLOCKED, [
      { field: 'lines.1.sources.0', code: 'notSourceable' },
      { field: 'lines.1.sources.2', code: 'notSourceable' },
    ]);
    // Two bad sources of one line read alike: said once.
    expect(rfqRefusalAlert(two, 'ar', t)).toBe(
      t(`${R}.onLine`, { n: '2', words: t(`${Q}.notSourceable`) }),
    );
    const byItem = rfqRefusalAlert(two, 'ar', t, {
      itemName: (line) => (line === 1 ? 'ورق تصوير' : undefined),
    });
    expect(byItem).toBe(t(`${Q}.onItem`, { item: 'ورق تصوير', words: t(`${Q}.notSourceable`) }));
    expect(byItem).not.toContain('{{');
    // With each source's request named too, the two are two again.
    const bySource = rfqRefusalAlert(two, 'ar', t, {
      itemName: () => 'ورق تصوير',
      requestNumber: (line, source) => (line === 1 ? ['PR-1', 'PR-2', 'PR-3'][source] : undefined),
    });
    const said = (number: string): string =>
      t(`${Q}.onSource`, { item: 'ورق تصوير', number, words: t(`${Q}.notSourceable`) });
    expect(bySource).toBe(`${said('PR-1')} ${said('PR-3')}`);
    expect(bySource).not.toContain('{{');
  });

  it('names a retired supplier, and falls back when nobody can say which', () => {
    const retired = refused(INACTIVE, [{ field: 'supplierIds.1', code: 'inactive' }]);
    const named = rfqRefusalAlert(retired, 'ar', t, {
      supplierName: (index) => ['المورد الأول', 'المورد الثاني'][index],
    });
    expect(named).toBe(t(`${Q}.supplierInactive`, { name: 'المورد الثاني' }));
    expect(named).toContain('المورد الثاني');
    expect(rfqRefusalAlert(retired, 'ar', t)).toBe(errorMessage(retired, 'ar'));
  });

  it('leaves to the box what a box shows, and says in the alert what lost its box', () => {
    const error = refused(BLOCKED, [
      { field: 'lines.0.sources.0', code: 'notSourceable' },
      { field: 'lines.1.sources.0', code: 'duplicateSource' },
    ]);
    // The second line was removed since the save.
    expect(rfqRefusalAlert(error, 'ar', t, { shown: (place) => place.line === 0 })).toBe(
      t(`${R}.onLine`, { n: '2', words: t(`${Q}.duplicateSource`) }),
    );
    // Every detail stands beside its box: the alert keeps the code's own sentence.
    expect(rfqRefusalAlert(error, 'ar', t, { shown: () => true })).toBe(errorMessage(error, 'ar'));
  });

  it('leaves the code’s own sentence to a detail it does not word', () => {
    for (const error of [
      refused(ErrorCodes.ADMINISTRATION_INVALID_TRANSITION, [{ field: 'status', code: 'awarded' }]),
      refused(ErrorCodes.ADMINISTRATION_REASON_REQUIRED, [{ field: 'reason', code: 'required' }]),
      refused(ErrorCodes.FORBIDDEN, [], 403),
      refused(BLOCKED, [{ field: 'lines.0.sources.0.qty', code: 'somethingNew' }]),
      refused(BLOCKED, [{ field: 'lines.0.sources.0', code: 'somethingNew' }]),
      refused(BLOCKED, [{ field: 'award', code: 'noQuotation' }]),
      refused(INACTIVE, [{ field: 'categoryIds.0', code: 'inactive' }]),
      refused(ErrorCodes.VALIDATION_FAILED, [{ field: 'branchId', code: 'invalid_type' }], 400),
    ]) {
      expect(rfqRefusalWords(error)).toEqual([]);
      expect(rfqRefusalAlert(error, 'ar', t)).toBe(errorMessage(error, 'ar'));
    }
    expect(rfqRefusalWords(new Error('offline'))).toEqual([]);
  });
});

describe('whether a save that failed may have been stored', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });
  /** What a save meets when the network drops, sent with the browser online or not. */
  const dropped = (onLine: boolean): Promise<unknown> => {
    vi.stubGlobal('navigator', { onLine });
    vi.stubGlobal('fetch', () => Promise.reject(new TypeError('Failed to fetch')));
    return patch('/x', {}).catch((error: unknown) => error);
  };

  it('is so when it left and no answer came, or the server broke; a refusal stored nothing', async () => {
    expect(maybeStored(await dropped(true))).toBe(true);
    expect(maybeStored(await dropped(false))).toBe(false);
    expect(maybeStored(refused(ErrorCodes.INTERNAL, [], 500))).toBe(true);
    expect(maybeStored(refused(ErrorCodes.STALE_DOCUMENT, [], 409))).toBe(false);
    expect(maybeStored(refused(ErrorCodes.ADMINISTRATION_REFERENCE_INACTIVE, []))).toBe(false);
  });
});

describe('a quotation’s refusal, and where its words belong (P3.W2)', () => {
  const t = (key: string, params?: Record<string, string | number>): string =>
    translate('ar', key, params);
  const Q = 'administration.rfqs.quotations.refusals';
  const BLOCKED = ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED;
  const TAKEN = ErrorCodes.ADMINISTRATION_DUPLICATE;

  const ROWS = [
    [TAKEN, 'supplierId', 'duplicate', `${Q}.supplierTaken`, { supplier: true }],
    [TAKEN, 'fileId', 'duplicate', `${Q}.fileTaken`, { file: true }],
    [
      BLOCKED,
      'supplierId',
      'notInvited',
      'administration.rfqs.refusals.notInvited',
      { supplier: true },
    ],
    [BLOCKED, 'lines.2.rfqLineId', 'unknownLine', `${Q}.unknownLine`, { line: 2 }],
    [BLOCKED, 'lines.0.rfqLineId', 'duplicateLine', `${Q}.duplicateLine`, { line: 0 }],
    [
      BLOCKED,
      'lines.1.offeredQty',
      'qtyTooLarge',
      `${Q}.qtyTooLarge`,
      { line: 1, part: 'qty' as const },
    ],
    [
      BLOCKED,
      'lines.1.unitPrice',
      'tooLarge',
      `${Q}.lineTooLarge`,
      { line: 1, part: 'price' as const },
    ],
    [BLOCKED, 'total', 'mismatch', `${Q}.mismatch`, { total: true }],
    [BLOCKED, 'total', 'tooLarge', `${Q}.totalTooLarge`, { total: true }],
    [BLOCKED, 'notes', 'required', `${Q}.notesRequired`, { notes: true }],
    [BLOCKED, 'fileId', 'fileUnavailable', `${Q}.fileUnavailable`, { file: true }],
    [BLOCKED, 'fileId', 'fileBlocked', `${Q}.fileBlocked`, { file: true }],
    [BLOCKED, 'fileId', 'wrongFile', `${Q}.wrongFile`, { file: true }],
    // The replacement of a stored file, which its dialog says.
    [BLOCKED, 'quotationFile', 'frozen', `${Q}.frozen`, null],
    [
      BLOCKED,
      'quotationFile',
      'fileUnavailable',
      'administration.rfqs.quotations.reasons.fileUnavailable',
      null,
    ],
  ] as const;

  it.each(ROWS.map(([code, field, detail, key, place]) => ({ code, field, detail, key, place })))(
    '$field · $detail',
    ({ code, field, detail, key, place }) => {
      const error = refused(code, [{ field, code: detail }]);
      const words = quotationRefusalWords(error);
      expect(words).toEqual([{ key, place }]);
      expect(QUOTATION_REFUSAL_KEYS).toContain(key);
      // At its own place, and at no other: not another line, nor another box of its own.
      const own = JSON.stringify(place);
      for (const at of [
        ...ROWS.flatMap(([, , , , other]) => (other === null ? [] : [other])),
        { line: 7 },
      ]) {
        const here = JSON.stringify(at) === own;
        expect(quotationRefusalAt(words, at), JSON.stringify(at)).toBe(here ? key : undefined);
      }
    },
  );

  it('words every problem the contracts name for a quotation, its file and what is taken', () => {
    const worded = ROWS.map(([, field, detail]) => `${field}·${detail}`);
    for (const problem of ADMINISTRATION_QUOTATION_PROBLEMS) {
      expect(
        ROWS.some(([, , detail]) => detail === problem),
        problem,
      ).toBe(true);
    }
    for (const problem of ADMINISTRATION_QUOTATION_FILE_PROBLEMS) {
      expect(worded).toContain(`fileId·${problem}`);
    }
    for (const field of ADMINISTRATION_QUOTATION_DUPLICATE_FIELDS) {
      expect(worded).toContain(`${field}·duplicate`);
    }
  });

  it('says a file that could not be read, on every route that takes one', () => {
    for (const code of ['REQUIRED', 'INVALID']) {
      const error = refused(ErrorCodes.VALIDATION_FAILED, [{ field: 'file', code }], 400);
      expect(fileMissingKey(error)).toBe('administration.rfqs.refusals.fileMissing');
      expect(quotationRefusalAt(quotationRefusalWords(error), { file: true })).toBe(
        'administration.rfqs.refusals.fileMissing',
      );
    }
    for (const other of [
      refused(ErrorCodes.VALIDATION_FAILED, [{ field: 'version', code: 'REQUIRED' }], 400),
      refused(ErrorCodes.VALIDATION_FAILED, [{ field: 'file', code: 'somethingNew' }], 400),
      refused(BLOCKED, [{ field: 'file', code: 'REQUIRED' }]),
    ]) {
      expect(fileMissingKey(other)).toBeUndefined();
      expect(quotationRefusalWords(other)).toEqual([]);
    }
    expect(fileMissingKey(new Error('offline'))).toBeUndefined();
  });

  it('says what was taken above the form too: the code’s own sentence is about names and codes', () => {
    const taken = refused(TAKEN, [{ field: 'supplierId', code: 'duplicate' }], 409);
    expect(quotationRefusalAlert(taken, 'ar', t, { shown: () => true })).toBe(
      t(`${Q}.supplierTaken`),
    );
    expect(quotationRefusalAlert(taken, 'ar', t)).not.toBe(errorMessage(taken, 'ar'));
  });

  it('leaves to the box what a box shows, and numbers a line by the number its reader sees', () => {
    const error = refused(BLOCKED, [
      { field: 'lines.0.offeredQty', code: 'qtyTooLarge' },
      { field: 'notes', code: 'required' },
    ]);
    expect(quotationRefusalAlert(error, 'ar', t, { shown: () => true })).toBe(
      errorMessage(error, 'ar'),
    );
    // The first line sent is the reader's third: two before it were not offered.
    const said = quotationRefusalAlert(error, 'ar', t, { lineNumber: (index) => index + 3 });
    expect(said).toBe(
      `${t('administration.purchaseRequests.refusals.onLine', { n: '3', words: t(`${Q}.qtyTooLarge`) })} ${t(`${Q}.notesRequired`)}`,
    );
    expect(said).not.toContain('{{');
    // What has no box is in the alert, whatever the screen draws.
    const frozen = refused(BLOCKED, [{ field: 'quotationFile', code: 'frozen' }]);
    expect(quotationRefusalAlert(frozen, 'ar', t, { shown: () => true })).toBe(t(`${Q}.frozen`));
  });

  it('leaves the code’s own sentence to a detail it does not word', () => {
    for (const error of [
      refused(ErrorCodes.ADMINISTRATION_INVALID_TRANSITION, [{ field: 'status', code: 'awarded' }]),
      refused(ErrorCodes.ADMINISTRATION_INVALID_TRANSITION, [{ field: 'notes', code: 'required' }]),
      refused(BLOCKED, [{ field: 'lines.0.notes', code: 'required' }]),
      // A rule the server gains later is no other rule's words.
      ...[
        'lines.0.rfqLineId',
        'lines.0.offeredQty',
        'lines.0.unitPrice',
        'supplierId',
        'total',
        'notes',
        'fileId',
        'quotationFile',
      ].map((field) => refused(BLOCKED, [{ field, code: 'somethingNew' }])),
      refused(TAKEN, [{ field: 'name', code: 'duplicate' }], 409),
      // The RFQ's own family is not this one's.
      refused(BLOCKED, [{ field: 'supplierIds', code: 'noSuppliers' }]),
    ]) {
      expect(quotationRefusalWords(error)).toEqual([]);
      expect(quotationRefusalAlert(error, 'ar', t)).toBe(errorMessage(error, 'ar'));
    }
    expect(quotationRefusalWords(new Error('offline'))).toEqual([]);
  });
});

describe('an award’s refusal, and where its words belong (P3.W2)', () => {
  const t = (key: string, params?: Record<string, string | number>): string =>
    translate('ar', key, params);
  const Q = 'administration.rfqs.refusals';
  const AWARD = `${Q}.award`;
  const BLOCKED = ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED;
  const offer = { line: 1, part: 'offer' } as const;

  const ROWS = [
    ['selections', 'empty', 'administration.rfqs.dialogs.award.nothing', null],
    [
      'selections.0.lineId',
      'unknownLine',
      'administration.rfqs.quotations.refusals.unknownLine',
      { line: 0 },
    ],
    ['selections.0.lineId', 'duplicateLine', `${AWARD}.duplicateLine`, { line: 0 }],
    ['selections.2.lineId', 'notSourceable', `${AWARD}.notSourceable`, { line: 2 }],
    ...(
      [
        'notReceived',
        'noOffer',
        'expired',
        'fileUnavailable',
        'fileBlocked',
        'supplierInactive',
      ] as const
    ).map((code) => ['selections.1.quotationId', code, `${AWARD}.${code}`, offer] as const),
    [
      'selections.1.justification',
      'required',
      `${AWARD}.justification`,
      { line: 1, part: 'justification' as const },
    ],
    ['shortfallReason', 'required', `${AWARD}.shortfall`, { shortfall: true }],
  ] as const;

  it.each(ROWS.map(([field, detail, key, place]) => ({ field, detail, key, place })))(
    '$field · $detail',
    ({ field, detail, key, place }) => {
      const words = awardRefusalWords(refused(BLOCKED, [{ field, code: detail }]));
      expect(words).toEqual([{ key, place }]);
      expect(AWARD_REFUSAL_KEYS).toContain(key);
      const own = JSON.stringify(place);
      for (const at of [
        ...ROWS.flatMap(([, , , other]) => (other === null ? [] : [other])),
        { line: 7, part: 'offer' as const },
      ]) {
        const here = JSON.stringify(at) === own;
        expect(awardRefusalsAt(words, at), JSON.stringify(at)).toEqual(here ? [key] : []);
      }
    },
  );

  it('words every problem the contracts name for an award', () => {
    const worded = ROWS.map(([, detail]): string => detail);
    for (const problem of ADMINISTRATION_RFQ_AWARD_PROBLEMS) {
      expect(worded, problem).toContain(problem);
    }
  });

  it('says every reason one offer is refused for, and names its line by its item', () => {
    const error = refused(BLOCKED, [
      { field: 'selections.1.quotationId', code: 'expired' },
      { field: 'selections.1.quotationId', code: 'supplierInactive' },
      { field: 'shortfallReason', code: 'required' },
    ]);
    expect(awardRefusalsAt(awardRefusalWords(error), offer)).toEqual([
      `${AWARD}.expired`,
      `${AWARD}.supplierInactive`,
    ]);
    const said = awardRefusalAlert(error, 'ar', t, {
      shown: (place) => place.shortfall === true,
      itemName: (index) => (index === 1 ? 'ورق تصوير' : undefined),
    });
    expect(said).toBe(
      [`${AWARD}.expired`, `${AWARD}.supplierInactive`]
        .map((key) => t(`${Q}.onItem`, { item: 'ورق تصوير', words: t(key) }))
        .join(' '),
    );
    expect(awardRefusalAlert(error, 'ar', t, { shown: () => true })).toBe(
      errorMessage(error, 'ar'),
    );
    // A line that is gone is named by nobody, and what has no place is said whatever is drawn.
    const none = { shown: () => true, itemName: () => undefined };
    const empty = refused(BLOCKED, [{ field: 'selections', code: 'empty' }]);
    expect(awardRefusalAlert(empty, 'ar', t, none)).toBe(
      t('administration.rfqs.dialogs.award.nothing'),
    );
    expect(awardRefusalAlert(error, 'ar', t, { itemName: () => undefined })).toBe(
      [`${AWARD}.expired`, `${AWARD}.supplierInactive`, `${AWARD}.shortfall`]
        .map((key) => t(key))
        .join(' '),
    );
  });

  it('leaves the code’s own sentence to a detail it does not word', () => {
    for (const error of [
      refused(ErrorCodes.STALE_DOCUMENT, [{ field: 'selections', code: 'empty' }], 409),
      refused(BLOCKED, [{ field: 'award', code: 'noQuotation' }]),
      ...[
        'selections',
        'selections.0.lineId',
        'selections.0.quotationId',
        'selections.0.justification',
        'shortfallReason',
      ].map((field) => refused(BLOCKED, [{ field, code: 'somethingNew' }])),
      // A code of one place says nothing at another.
      refused(BLOCKED, [{ field: 'award', code: 'required' }]),
      refused(BLOCKED, [{ field: 'award', code: 'empty' }]),
    ]) {
      expect(awardRefusalWords(error)).toEqual([]);
      expect(awardRefusalAlert(error, 'ar', t)).toBe(errorMessage(error, 'ar'));
    }
  });
});

describe('a purchase order’s refusal, and where its words belong (P4.W2)', () => {
  const P = 'administration.purchaseOrders.refusals';
  const L = 'administration.purchaseOrders.lines';
  const Q = 'administration.rfqs.quotations';
  const R = 'administration.purchaseRequests.refusals';
  const BLOCKED = ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED;
  const INACTIVE = ErrorCodes.ADMINISTRATION_REFERENCE_INACTIVE;
  const CHAIN = ErrorCodes.ADMINISTRATION_APPROVAL_CHAIN_MISSING;
  const t = (key: string, params?: Record<string, string | number>): string =>
    translate('ar', key, params);

  /** Each detail as the API sends it, its message where it carries a number, and what it becomes. */
  const ROWS = [
    // Who writes one, and for what award: the create.
    [ErrorCodes.VALIDATION_FAILED, 'branchId', 'OUT_OF_REACH', `${P}.branchOutOfReach`, null],
    [BLOCKED, 'requester', 'noEmployee', `${P}.requester.noEmployee`, null],
    [BLOCKED, 'requester', 'unplaced', `${R}.requester.unplaced`, null],
    [BLOCKED, 'requester', 'placementMismatch', `${R}.requester.placementMismatch`, null],
    [
      ErrorCodes.ADMINISTRATION_EMPLOYEE_EXITED,
      'requester',
      'exited',
      `${P}.requester.exited`,
      null,
    ],
    [BLOCKED, 'rfqId', 'notAwarded', 'administration.purchaseOrders.editor.notAwarded', null],
    [BLOCKED, 'quotationId', 'notSelected', `${P}.notOfAward`, null],
    // Its lines and what they take of each request, at every save and at the submission.
    [BLOCKED, 'lines.2.quotationLineId', 'notSelected', `${P}.notOfAward`, { line: 2 }],
    [BLOCKED, 'lines.0.lineId', 'unknownLine', `${P}.unknownLine`, { line: 0 }],
    [BLOCKED, 'lines.1.lineId', 'duplicateLine', `${P}.duplicateLine`, { line: 1 }],
    [BLOCKED, 'lines.0.sources.1', 'notSource', `${P}.notOfAward`, { line: 0, source: 1 }],
    [
      BLOCKED,
      'lines.0.sources.2',
      'duplicateSource',
      `${P}.duplicateSource`,
      { line: 0, source: 2 },
    ],
    [BLOCKED, 'lines.1.sources.0', 'notSourceable', `${L}.takenSourceNone`, { line: 1, source: 0 }],
    [BLOCKED, 'adjustmentNote', 'required', `${Q}.fields.notesHint`, { adjustmentNote: true }],
    [BLOCKED, 'finalTotal', 'negative', `${P}.totalNegative`, { finalTotal: true }],
    [BLOCKED, 'finalTotal', 'tooLarge', `${Q}.refusals.totalTooLarge`, { finalTotal: true }],
    [
      INACTIVE,
      'lines.3.deliveryWarehouseId',
      'inactive',
      `${P}.warehouseInactive`,
      { line: 3, part: 'warehouse' },
    ],
    [INACTIVE, 'lines.1.itemId', 'inactive', `${P}.itemInactive`, { line: 1 }],
    [INACTIVE, 'supplierId', 'inactive', `${P}.supplierInactive`, null],
    // What a draft lacks when it is submitted.
    [BLOCKED, 'lines', 'noLines', `${P}.noLines`, null],
    [
      BLOCKED,
      'lines.0.deliveryWarehouseId',
      'missing',
      `${P}.warehouseMissing`,
      { line: 0, part: 'warehouse' },
    ],
    [BLOCKED, 'expectedDeliveryAt', 'missing', `${P}.deliveryMissing`, null],
    [BLOCKED, 'expectedDeliveryAt', 'past', `${P}.deliveryPast`, null],
    [BLOCKED, 'expiredOfferNote', 'required', `${P}.expiredNote`, null],
    [BLOCKED, 'departmentId', 'copyMoved', `${P}.copyMoved`, null],
    // An order rejected, or cancelled before it was approved, has no paper (P4.W4).
    [BLOCKED, 'status', 'notAvailable', `${P}.paperNotAvailable`, null],
    // An issued order that a goods receipt was posted on is ended, and no more cancelled (P5.5).
    [BLOCKED, 'receipts', 'posted', `${P}.receiptPosted`, null],
    // And one that none was posted on is cancelled, not ended short (P5.W5b).
    [BLOCKED, 'receipts', 'none', `${P}.receiptNone`, null],
  ] as const;

  it.each(ROWS.map(([code, field, detail, key, place]) => ({ code, field, detail, key, place })))(
    '$field · $detail',
    ({ code, field, detail, key, place }) => {
      const words = orderRefusalWords(refused(code, [{ field, code: detail }]));
      expect(words).toEqual([{ key, place }]);
      expect(ORDER_REFUSAL_KEYS).toContain(key);
      if (place !== null) expect(orderRefusalAt(words, place)).toEqual(words[0]);
    },
  );

  /** Those that carry a number as their message, and what they become without a whole one. */
  const NUMBERED = [
    [
      BLOCKED,
      'lines.0.qty',
      'overOffered',
      { line: 0, part: 'qty' },
      [`${L}.takenOffer`, `${L}.takenOfferNone`],
    ],
    [
      BLOCKED,
      'lines.2.sources.1.qty',
      'qtyTooLarge',
      { line: 2, source: 1, part: 'qty' },
      [`${L}.takenSource`, `${L}.takenSourceNone`],
    ],
  ] as const;

  it.each(
    NUMBERED.map(([code, field, detail, place, keys]) => ({ code, field, detail, place, keys })),
  )(
    '$field · $detail: what is left, in the words the record marks a line with',
    ({ code, field, detail, place, keys: [some, none] }) => {
      const of = (message: string): unknown[] =>
        orderRefusalWords(refused(code, [{ field, code: detail, message }]));
      expect(of('12')).toEqual([{ key: some, place, left: 12 }]);
      expect(of('0')).toEqual([{ key: none, place }]);
      for (const key of [some, none]) expect(ORDER_REFUSAL_KEYS).toContain(key);
      // A quantity with no number has nothing to say of it: the code's own sentence stands.
      for (const message of ['server english', '1.5', '-1', '']) expect(of(message)).toEqual([]);
      const [word] = orderRefusalWords(refused(code, [{ field, code: detail, message: '12' }]));
      expect(word && orderRefusalSentence(word, 'ar', t)).toBe(
        t(some, { qty: formatNumber(12, 'ar') }),
      );
    },
  );

  it.each([...ADMINISTRATION_APPROVAL_CHAIN_PROBLEMS])(
    'approval · %s: the chain, by the number its page has it under',
    (problem) => {
      const of = (message: string): unknown[] =>
        orderRefusalWords(refused(CHAIN, [{ field: 'approval', code: problem, message }]));
      const key = `${P}.chain.${problem}`;
      expect(of('4')).toEqual([{ key, place: null, chain: 4 }]);
      expect(ORDER_REFUSAL_KEYS).toContain(key);
      expect(of('server english')).toEqual([]);
      const error = refused(CHAIN, [{ field: 'approval', code: problem, message: '4' }]);
      const said = orderRefusalAlert(error, 'ar', t);
      expect(said).toBe(t(key, { n: formatNumber(4, 'ar') }));
      expect(said).not.toContain('{{');
    },
  );

  it('says of a cancel which drafts of a goods receipt hold it, each as the server names it, set apart from the sentence', () => {
    const key = `${P}.receiptDraft`;
    const [one, two] = ['CAI-01 · منى سمير · 2026-12-26', 'ALX-02 · كريم عادل · 2026-12-27'];
    const error = refused(
      BLOCKED,
      [one, two].map((message) => ({ field: 'receipts', code: 'draft', message })),
    );
    expect(orderRefusalWords(error)).toEqual([
      { key, place: null, said: one },
      { key, place: null, said: two },
    ]);
    expect(ORDER_REFUSAL_KEYS).toContain(key);
    // A code, a name and a day: without the isolate, the line's direction would reorder them.
    const said = orderRefusalAlert(error, 'ar', t);
    expect(said).toBe(
      [one, two].map((draft) => t(key, { receipt: `\u2068${draft}\u2069` })).join('\n'),
    );
    expect(said).toContain(`\u2068${one}\u2069`);
    expect(said).not.toContain('{{');
  });

  it('words every problem the contracts name for a draft, a submission, a print and a cancel', () => {
    const worded = [
      ...[...ROWS, ...NUMBERED].map(([, , detail]): string => detail),
      // Worded above, with what the server says of it.
      'draft',
    ];
    for (const problem of [
      ...ADMINISTRATION_PURCHASE_ORDER_DRAFT_PROBLEMS,
      ...ADMINISTRATION_PURCHASE_ORDER_SUBMIT_PROBLEMS,
      ...ADMINISTRATION_PURCHASE_ORDER_PRINT_PROBLEMS,
      ...ADMINISTRATION_PURCHASE_ORDER_CANCEL_PROBLEMS,
    ]) {
      expect(worded, problem).toContain(problem);
    }
  });

  it('leaves to the box what a box shows, and names a line in the alert by its item, else by its number', () => {
    const error = refused(BLOCKED, [
      { field: 'quotationId', code: 'notSelected' },
      { field: 'lines.1.deliveryWarehouseId', code: 'missing' },
      { field: 'lines.0.sources.1.qty', code: 'qtyTooLarge', message: '3' },
      { field: 'lines.0.sources.2.qty', code: 'qtyTooLarge', message: '3' },
      { field: 'finalTotal', code: 'negative' },
    ]);
    const taken = t(`${L}.takenSource`, { qty: formatNumber(3, 'ar') });
    const of = 'administration.rfqs.refusals';
    expect(
      orderRefusalAlert(error, 'ar', t, {
        shown: (place) => place.finalTotal === true,
        itemName: (index) => (index === 0 ? 'ورق تصوير' : undefined),
        requestNumber: (_line, source) => (source === 1 ? 'PR-2026-000014' : undefined),
      }),
    ).toBe(
      [
        t(`${P}.notOfAward`),
        t(`${R}.onLine`, { n: formatNumber(2, 'ar'), words: t(`${P}.warehouseMissing`) }),
        t(`${of}.onSource`, { item: 'ورق تصوير', number: 'PR-2026-000014', words: taken }),
        t(`${of}.onItem`, { item: 'ورق تصوير', words: taken }),
      ].join('\n'),
    );
    // Everything beside its box: the alert says that the save was refused, in the code's own words.
    const placed = refused(BLOCKED, [{ field: 'finalTotal', code: 'negative' }]);
    expect(orderRefusalAlert(placed, 'ar', t, { shown: () => true })).toBe(
      errorMessage(placed, 'ar'),
    );
    // What reads alike is said once.
    const twice = refused(BLOCKED, [
      { field: 'lines.0.lineId', code: 'unknownLine' },
      { field: 'lines.1.lineId', code: 'unknownLine' },
    ]);
    expect(orderRefusalAlert(twice, 'ar', t, { itemName: () => 'ورق' })).toBe(
      t(`${of}.onItem`, { item: 'ورق', words: t(`${P}.unknownLine`) }),
    );
  });

  it('leaves the code’s own sentence to a detail it does not word', () => {
    for (const error of [
      // Another code's words, or another place's.
      refused(ErrorCodes.STALE_DOCUMENT, [{ field: 'lines', code: 'noLines' }], 409),
      refused(ErrorCodes.VALIDATION_FAILED, [{ field: 'tax', code: 'OUT_OF_REACH' }]),
      refused(CHAIN, [{ field: 'lines', code: 'noChain', message: '1' }]),
      refused(BLOCKED, [{ field: 'status', code: 'draft' }]),
      ...[
        'lines',
        'lines.0.lineId',
        'lines.0.qty',
        'lines.0.quotationLineId',
        'lines.0.deliveryWarehouseId',
        'lines.0.sources.0',
        'lines.0.sources.0.qty',
        'requester',
        'finalTotal',
        'departmentId',
        'receipts',
      ].map((field) => refused(BLOCKED, [{ field, code: 'somethingNew', message: '1' }])),
      refused(INACTIVE, [{ field: 'lines.0.qty', code: 'inactive' }]),
      refused(INACTIVE, [{ field: 'departmentId', code: 'inactive' }]),
    ]) {
      expect(orderRefusalWords(error)).toEqual([]);
      expect(orderRefusalAlert(error, 'ar', t)).toBe(errorMessage(error, 'ar'));
    }
    expect(orderRefusalWords(new TypeError('offline'))).toEqual([]);
  });
});

describe('a refused cancel of a part, and where its words belong (P4.W3)', () => {
  const ORDER = 'administration.purchaseOrders.refusals';
  const REQUEST = 'administration.purchaseRequests.refusals';
  const BLOCKED = ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED;
  const RFQ_ID = '6500000000000000000000d1';
  const t = (key: string, params?: Record<string, number | string>): string =>
    translate('ar', key, params);
  const at = (line: number, part: 'lineId' | 'qty') => ({ line, part });

  it('says of each line what is wrong with it, in the words of its document', () => {
    const lines = refused(BLOCKED, [
      { field: 'lines.0.qty', code: 'qtyTooLarge', message: '4' },
      { field: 'lines.1.qty', code: 'qtyTooLarge', message: '0' },
      { field: 'lines.2.lineId', code: 'unknownLine' },
    ]);
    expect(remainderRefusalWords(lines, 'order')).toEqual([
      { key: `${ORDER}.leftOnLine`, place: at(0, 'qty'), left: 4 },
      { key: `${ORDER}.leftOnLineNone`, place: at(1, 'qty') },
      { key: `${ORDER}.unknownLine`, place: at(2, 'lineId') },
    ]);
    // Of a request, what is left is what no order took: another order may have.
    expect(remainderRefusalWords(lines, 'request')).toEqual([
      { key: `administration.purchaseOrders.lines.takenSource`, place: at(0, 'qty'), left: 4 },
      { key: `administration.purchaseOrders.lines.takenSourceNone`, place: at(1, 'qty') },
      { key: `${REQUEST}.unknownLine`, place: at(2, 'lineId') },
    ]);
    const [word] = remainderRefusalWords(lines, 'order');
    expect(word && remainderRefusalSentence(word, 'ar', t)).toBe(
      t(`${ORDER}.leftOnLine`, { qty: formatNumber(4, 'ar') }),
    );
    // What a box says by itself is what the server would say of it.
    expect(remainderLeftWord('order', 4)).toEqual({
      key: `${ORDER}.leftOnLine`,
      place: null,
      left: 4,
    });
    expect(remainderLeftWord('request', 0).key).toBe(
      `administration.purchaseOrders.lines.takenSourceNone`,
    );
  });

  it('says of a material request’s line what is left of it, and names neither buying nor an order (P6.W5a)', () => {
    const MATERIAL = 'administration.materialRequests.refusals';
    const lines = refused(BLOCKED, [
      { field: 'lines.0.qty', code: 'qtyTooLarge', message: '4' },
      { field: 'lines.1.qty', code: 'qtyTooLarge', message: '0' },
      { field: 'lines.2.lineId', code: 'unknownLine' },
    ]);
    expect(remainderRefusalWords(lines, 'material')).toEqual([
      { key: `${ORDER}.leftOnLine`, place: at(0, 'qty'), left: 4 },
      { key: `${ORDER}.leftOnLineNone`, place: at(1, 'qty') },
      { key: `${REQUEST}.unknownLine`, place: at(2, 'lineId') },
    ]);
    expect(remainderLeftWord('material', 4).key).toBe(`${ORDER}.leftOnLine`);
    // Of its lines together, in its own words.
    for (const code of ['nothingIssued', 'nothingOpen']) {
      expect(
        remainderRefusalWords(refused(BLOCKED, [{ field: 'lines', code }]), 'material'),
      ).toEqual([{ key: `${MATERIAL}.${code}`, place: null }]);
    }
  });

  it('names the stock issue in draft that holds a material request by who wrote it and the day (P6.W5a)', () => {
    const nowhere = { shown: () => true, itemName: () => undefined };
    const held = refused(BLOCKED, [
      { field: 'issues', code: 'draft', message: 'Nader Hosny, 2027-01-10' },
    ]);
    // In its own direction, whatever stands around it.
    expect(remainderRefusalSentences(held, 'material', 'ar', t, nowhere)).toEqual([
      {
        text: t('administration.materialRequests.refusals.remainderDraftIssue', {
          issue: '\u2068Nader Hosny, 2027-01-10\u2069',
        }),
      },
    ]);
  });

  it('words every problem the contracts name for any of the documents', () => {
    const sent = (code: string) => {
      if (code === 'qtyTooLarge') return { field: 'lines.0.qty', code, message: '1' };
      if (code.endsWith('Line')) return { field: 'lines.0.lineId', code };
      if (code === 'cited') return { field: `rfqs.${RFQ_ID}`, code, message: 'RFQ-2026-000003' };
      if (code === 'draft') return { field: 'issues', code, message: 'Nader Hosny, 2027-01-10' };
      return { field: 'lines', code };
    };
    for (const code of ADMINISTRATION_PURCHASE_ORDER_REMAINDER_PROBLEMS) {
      expect(remainderRefusalWords(refused(BLOCKED, [sent(code)]), 'order'), code).toHaveLength(1);
    }
    for (const code of ADMINISTRATION_PURCHASE_REQUEST_REMAINDER_PROBLEMS) {
      const words = remainderRefusalWords(refused(BLOCKED, [sent(code)]), 'request');
      // The dialog names each line once, so nothing it sends meets this one.
      expect(words, code).toHaveLength(code === 'duplicateLine' ? 0 : 1);
      for (const { key } of words) expect(REMAINDER_REFUSAL_KEYS).toContain(key);
    }
    for (const code of ADMINISTRATION_MATERIAL_REQUEST_REMAINDER_PROBLEMS) {
      const words = remainderRefusalWords(refused(BLOCKED, [sent(code)]), 'material');
      expect(words, code).toHaveLength(code === 'duplicateLine' ? 0 : 1);
      for (const { key } of words) expect(REMAINDER_REFUSAL_KEYS).toContain(key);
    }
  });

  it('points to the act the server names, where the cut would leave nothing to come (P5.W5b)', () => {
    const left = (of: 'order' | 'request', message?: string) =>
      remainderRefusalWords(
        refused(BLOCKED, [
          {
            field: 'lines',
            code: of === 'order' ? 'nothingLeft' : 'nothingOpen',
            ...(message === undefined ? {} : { message }),
          },
        ]),
        of,
      );
    expect(left('order', 'cancel')).toEqual([{ key: `${ORDER}.nothingLeft`, place: null }]);
    expect(left('order', 'close')).toEqual([{ key: `${ORDER}.nothingLeftClose`, place: null }]);
    // With no message, or one the module does not know, the order's cancel, as it always was.
    for (const message of [undefined, 'somethingNew']) {
      expect(left('order', message)).toEqual([{ key: `${ORDER}.nothingLeft`, place: null }]);
    }
    for (const key of ['nothingLeft', 'nothingLeftClose']) {
      expect(REMAINDER_REFUSAL_KEYS).toContain(`${ORDER}.${key}`);
    }
    // A request has no such act, whatever the message.
    expect(left('request', 'close')).toEqual([{ key: `${REQUEST}.nothingOpen`, place: null }]);
  });

  it('names the RFQ that holds a chosen line by its number, for a link to it, and a draft as one', () => {
    const cited = refused(BLOCKED, [
      { field: `rfqs.${RFQ_ID}`, code: 'cited', message: 'RFQ-2026-000003' },
      { field: 'rfqs.6500000000000000000000d2', code: 'cited', message: 'draft' },
      { field: 'rfqs.6500000000000000000000d3', code: 'cited', message: 'draft' },
    ]);
    const nowhere = { shown: () => true, itemName: () => undefined };
    expect(remainderRefusalSentences(cited, 'request', 'ar', t, nowhere)).toEqual([
      {
        text: t(`${REQUEST}.remainderCited`, { number: 'RFQ-2026-000003' }),
        rfq: { id: RFQ_ID, number: 'RFQ-2026-000003' },
      },
      // Two drafts read alike, and are said once.
      { text: t(`${REQUEST}.remainderCitedDraft`) },
    ]);
  });

  it('leaves to the box what a box shows, and names by its item a line that has none', () => {
    const lines = refused(BLOCKED, [
      { field: 'lines.0.qty', code: 'qtyTooLarge', message: '4' },
      { field: 'lines.1.qty', code: 'qtyTooLarge', message: '0' },
      { field: 'lines.2.lineId', code: 'unknownLine' },
    ]);
    const items = ['ورق تصوير', 'أقلام جاف', 'دباسة'];
    const itemName = (line: number): string | undefined => items[line];
    const on = (item: string, words: string): string =>
      t('administration.rfqs.refusals.onItem', { item, words });
    expect(
      remainderRefusalSentences(lines, 'order', 'ar', t, { shown: (line) => line !== 1, itemName }),
    ).toEqual([
      { text: on('أقلام جاف', t(`${ORDER}.leftOnLineNone`)) },
      // Beside no box ever: what is wrong is the line, not its quantity.
      { text: on('دباسة', t(`${ORDER}.unknownLine`)) },
    ]);
    // All of it beside its box: the alert says that it was refused, in the code's own words.
    const placed = refused(BLOCKED, [{ field: 'lines.0.qty', code: 'qtyTooLarge', message: '4' }]);
    expect(
      remainderRefusalSentences(placed, 'order', 'ar', t, { shown: () => true, itemName }),
    ).toEqual([{ text: errorMessage(placed, 'ar') }]);
  });

  it('leaves the code’s own sentence to a detail it does not word', () => {
    const nowhere = { shown: () => true, itemName: () => undefined };
    for (const [of, error] of [
      ['order', refused(ErrorCodes.STALE_DOCUMENT, [{ field: 'lines', code: 'nothingLeft' }], 409)],
      ['order', refused(BLOCKED, [{ field: 'lines', code: 'nothingOpen' }])],
      ['request', refused(BLOCKED, [{ field: 'lines', code: 'nothingLeft' }])],
      ['order', refused(BLOCKED, [{ field: `rfqs.${RFQ_ID}`, code: 'cited', message: 'RFQ-1' }])],
      ['request', refused(BLOCKED, [{ field: `rfqs.${RFQ_ID}`, code: 'other', message: 'x' }])],
      ['order', refused(BLOCKED, [{ field: 'lines.0.qty', code: 'qtyTooLarge' }])],
      ['order', refused(BLOCKED, [{ field: 'lines.0.qty', code: 'somethingNew', message: '1' }])],
      ['order', refused(BLOCKED, [{ field: 'status', code: 'issued' }])],
      // Each document's own: what another is held by says nothing of this one.
      ['material', refused(BLOCKED, [{ field: 'lines', code: 'nothingLeft' }])],
      ['material', refused(BLOCKED, [{ field: `rfqs.${RFQ_ID}`, code: 'cited', message: 'x' }])],
      ['material', refused(BLOCKED, [{ field: 'issues', code: 'posted', message: 'x' }])],
      ['request', refused(BLOCKED, [{ field: 'issues', code: 'draft', message: 'x' }])],
    ] as const) {
      expect(remainderRefusalWords(error, of)).toEqual([]);
      expect(remainderRefusalSentences(error, of, 'ar', t, nowhere)).toEqual([
        { text: errorMessage(error, 'ar') },
      ]);
    }
    expect(remainderRefusalWords(new TypeError('offline'), 'order')).toEqual([]);
  });
});

describe('a draft order’s award refused because the draft moved (P4.W1)', () => {
  it('is out of the reader’s reach, or a draft no more; never a read that failed', () => {
    const of = (code: string, status: number): boolean =>
      draftMoved(new ApiError(code, 'server english', status));
    expect(of(ErrorCodes.NOT_FOUND, 404)).toBe(true);
    expect(of(ErrorCodes.FORBIDDEN, 403)).toBe(true);
    expect(of(ErrorCodes.ADMINISTRATION_INVALID_TRANSITION, 422)).toBe(true);
    expect(of(ErrorCodes.VALIDATION_FAILED, 422)).toBe(false);
    expect(of(ErrorCodes.INTERNAL, 503)).toBe(false);
    expect(draftMoved(new TypeError('offline'))).toBe(false);
    expect(draftMoved(null)).toBe(false);
  });
});

describe('what was not found (P5.W6b)', () => {
  it('is what the server says is not there, and no other failure', () => {
    const of = (code: string, status: number): boolean =>
      wasNotFound(new ApiError(code, 'server english', status));
    expect(of(ErrorCodes.NOT_FOUND, 404)).toBe(true);
    expect(of(ErrorCodes.FORBIDDEN, 403)).toBe(false);
    expect(of(ErrorCodes.INTERNAL, 503)).toBe(false);
    expect(wasNotFound(new TypeError('offline'))).toBe(false);
    expect(wasNotFound(null)).toBe(false);
  });
});

describe('a stock adjustment’s refusal, and where its words belong (P5.W1b, P5.W1c)', () => {
  const P = 'administration.stockAdjustments.refusals';
  const L = 'administration.stockAdjustments.lines';
  const BLOCKED = ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED;
  const INACTIVE = ErrorCodes.ADMINISTRATION_REFERENCE_INACTIVE;
  const SHORT = ErrorCodes.ADMINISTRATION_INSUFFICIENT_STOCK;
  const UNIT = ErrorCodes.ADMINISTRATION_ITEM_UNIT_CHANGED;
  const INVALID = ErrorCodes.VALIDATION_FAILED;
  const CHAIN = ErrorCodes.ADMINISTRATION_APPROVAL_CHAIN_MISSING;
  const t = (key: string, params?: Record<string, number | string>): string =>
    translate('ar', key, params);
  const onItem = (item: string, words: string): string =>
    t('administration.rfqs.refusals.onItem', { item, words });

  /** Each detail as the API sends it, and what it becomes. */
  const ROWS = [
    // What a draft lacks when it is submitted.
    [BLOCKED, 'lines', 'noLines', `${P}.noLines`, null],
    [BLOCKED, 'lines.1.itemId', 'notStocked', `${P}.notStocked`, { line: 1, part: 'itemId' }],
    [BLOCKED, 'lines.0.reason', 'required', `${P}.reasonMissing`, { line: 0, part: 'reason' }],
    [BLOCKED, 'attachments', 'evidenceMissing', `${P}.evidenceMissing`, null],
    [BLOCKED, 'departmentId', 'copyMoved', `${P}.copyMoved`, null],
    [INACTIVE, 'warehouseId', 'inactive', `${P}.warehouseInactive`, { warehouse: true }],
    [BLOCKED, 'lines.2.itemId', 'unitChanged', `${P}.unitChanged`, { line: 2, part: 'itemId' }],
    // What the posting finds changed since its lines were written.
    [UNIT, 'lines.2.itemId', 'unitChanged', `${P}.unitChanged`, { line: 2, part: 'itemId' }],
    // What saving a draft answers: a line gone or sent twice, and a store the top bar's branch leaves out.
    [BLOCKED, 'lines.0.lineId', 'unknownLine', `${P}.unknownLine`, { line: 0, part: 'lineId' }],
    [BLOCKED, 'lines.1.lineId', 'duplicateLine', `${P}.duplicateLine`, { line: 1, part: 'lineId' }],
    [INVALID, 'branchId', 'OUT_OF_REACH', `${P}.branchOutOfReach`, { warehouse: true }],
    // What its print answers of one that has no paper now.
    [BLOCKED, 'status', 'notAvailable', `${P}.paperNotAvailable`, null],
  ] as const;

  it.each(ROWS.map(([code, field, detail, key, place]) => ({ code, field, detail, key, place })))(
    '$field · $detail',
    ({ code, field, detail, key, place }) => {
      const words = adjustmentRefusalWords(refused(code, [{ field, code: detail }]));
      expect(words).toEqual([{ key, place }]);
      expect(ADJUSTMENT_REFUSAL_KEYS).toContain(key);
      if (place !== null) expect(adjustmentRefusalAt(words, place)).toEqual(words[0]);
    },
  );

  it('words every problem the contracts name for a draft’s save, its submission and its print', () => {
    const worded = ROWS.map(([, , detail]): string => detail);
    for (const problem of [
      ...ADMINISTRATION_STOCK_ADJUSTMENT_DRAFT_PROBLEMS,
      ...ADMINISTRATION_STOCK_ADJUSTMENT_SUBMIT_PROBLEMS,
      ...ADMINISTRATION_STOCK_DOCUMENT_PRINT_PROBLEMS,
    ]) {
      expect(worded, problem).toContain(problem);
    }
  });

  it('draws a detail in its own box alone, a line’s, a part’s or the store’s', () => {
    const words = adjustmentRefusalWords(
      refused(BLOCKED, [
        { field: 'lines.1.itemId', code: 'notStocked' },
        { field: 'lines.1.reason', code: 'required' },
      ]),
    );
    expect(adjustmentRefusalAt(words, { line: 1, part: 'reason' })?.key).toBe(`${P}.reasonMissing`);
    expect(adjustmentRefusalAt(words, { line: 1, part: 'qty' })).toBeUndefined();
    expect(adjustmentRefusalAt(words, { line: 0, part: 'itemId' })).toBeUndefined();
    expect(adjustmentRefusalAt(words, { warehouse: true })).toBeUndefined();
  });

  it('says of a short line what there is of its item, in the words that mark it on the record', () => {
    const of = (message: string): unknown[] =>
      adjustmentRefusalWords(
        refused(SHORT, [{ field: 'lines.0.qty', code: 'insufficientStock', message }]),
      );
    const place = { line: 0, part: 'qty' } as const;
    expect(of('12')).toEqual([shortLineWord(12, place)]);
    expect(of('0')).toEqual([shortLineWord(0, place)]);
    // With no number there is nothing to say of it: the code's own sentence stands.
    for (const message of ['server english', '1.5', '-1', '']) expect(of(message)).toEqual([]);
    expect(adjustmentRefusalSentence(shortLineWord(12), 'ar', t)).toBe(
      t(`${L}.short`, { qty: formatNumber(12, 'ar') }),
    );
    expect(adjustmentRefusalSentence(shortLineWord(0), 'ar', t)).toBe(t(`${L}.shortNone`));
    for (const key of [`${L}.short`, `${L}.shortNone`]) {
      expect(ADJUSTMENT_REFUSAL_KEYS).toContain(key);
    }
  });

  it.each([...ADMINISTRATION_APPROVAL_CHAIN_PROBLEMS])(
    'approval · %s: the one chain an adjustment has, and none of the server’s English',
    (problem) => {
      const error = refused(CHAIN, [{ field: 'approval', code: problem }]);
      const key = `${P}.chain.${problem}`;
      expect(adjustmentRefusalWords(error)).toEqual([{ key, place: null }]);
      expect(ADJUSTMENT_REFUSAL_KEYS).toContain(key);
      expect(adjustmentRefusalAlert(error, 'ar', t)).toBe(t(key));
    },
  );

  it('gives a department that left its branch another way out once the adjustment waits for its approval', () => {
    const error = refused(BLOCKED, [{ field: 'departmentId', code: 'copyMoved' }]);
    expect(adjustmentRefusalAlert(error, 'ar', t)).toBe(t(`${P}.copyMoved`));
    expect(adjustmentRefusalAlert(error, 'ar', t, { pending: true })).toBe(
      t(`${P}.copyMovedPending`),
    );
    expect(ADJUSTMENT_REFUSAL_KEYS).toContain(`${P}.copyMovedPending`);
  });

  it('says each detail once and on a line of its own, a line’s by its item, else by its number', () => {
    const error = refused(BLOCKED, [
      { field: 'lines.0.itemId', code: 'notStocked' },
      { field: 'lines.1.itemId', code: 'notStocked' },
      { field: 'lines.2.reason', code: 'required' },
      { field: 'attachments', code: 'evidenceMissing' },
    ]);
    const itemName = (line: number): string | undefined => (line < 2 ? 'ورق تصوير' : undefined);
    expect(adjustmentRefusalAlert(error, 'ar', t, { itemName })).toBe(
      [
        onItem('ورق تصوير', t(`${P}.notStocked`)),
        t('administration.purchaseRequests.refusals.onLine', {
          n: formatNumber(3, 'ar'),
          words: t(`${P}.reasonMissing`),
        }),
        t(`${P}.evidenceMissing`),
      ].join('\n'),
    );
    const short = refused(SHORT, [
      { field: 'lines.0.qty', code: 'insufficientStock', message: '3' },
      { field: 'lines.1.qty', code: 'insufficientStock', message: '0' },
    ]);
    expect(adjustmentRefusalAlert(short, 'ar', t, { itemName })).toBe(
      [
        onItem('ورق تصوير', t(`${L}.short`, { qty: formatNumber(3, 'ar') })),
        onItem('ورق تصوير', t(`${L}.shortNone`)),
      ].join('\n'),
    );
  });

  it('leaves to the box what a box shows, and says the code’s own once every detail has one', () => {
    const error = refused(INACTIVE, [{ field: 'warehouseId', code: 'inactive' }]);
    expect(adjustmentRefusalAlert(error, 'ar', t)).toBe(t(`${P}.warehouseInactive`));
    const shown = (place: object): boolean => 'warehouse' in place;
    expect(adjustmentRefusalAlert(error, 'ar', t, { shown })).toBe(errorMessage(error, 'ar'));
  });

  it('sends whoever decides to a return or a rejection only where an edit is what it needs', () => {
    const blockedBy = (field: string, code: string): unknown => refused(BLOCKED, [{ field, code }]);
    expect(adjustmentNeedsAmendment(refused(SHORT, []))).toBe(true);
    expect(adjustmentNeedsAmendment(refused(UNIT, [], 409))).toBe(true);
    expect(adjustmentNeedsAmendment(blockedBy('lines.0.itemId', 'notStocked'))).toBe(true);
    // Neither act mends a department or a store, and a version moved is read again.
    for (const error of [
      blockedBy('departmentId', 'copyMoved'),
      refused(ErrorCodes.ADMINISTRATION_WAREHOUSE_INACTIVE, [
        { field: 'warehouseId', code: 'inactive' },
      ]),
      refused(ErrorCodes.ADMINISTRATION_STOCK_ROW_NOT_READY, [], 409),
      refused(ErrorCodes.STALE_DOCUMENT, [], 409),
      new TypeError('offline'),
    ]) {
      expect(adjustmentNeedsAmendment(error)).toBe(false);
    }
  });

  it('leaves the code’s own sentence to a detail it does not word', () => {
    for (const error of [
      // Another code's words, or another place's.
      refused(ErrorCodes.STALE_DOCUMENT, [{ field: 'lines', code: 'noLines' }], 409),
      refused(ErrorCodes.ADMINISTRATION_WAREHOUSE_INACTIVE, [
        { field: 'warehouseId', code: 'inactive' },
      ]),
      refused(CHAIN, [{ field: 'lines', code: 'noChain' }]),
      refused(SHORT, [{ field: 'lines.0.itemId', code: 'insufficientStock', message: '1' }]),
      refused(UNIT, [{ field: 'lines.0.qty', code: 'unitChanged' }]),
      refused(INACTIVE, [{ field: 'lines.0.itemId', code: 'inactive' }]),
      refused(BLOCKED, [{ field: 'lines.0.itemId', code: 'unknownLine' }]),
      refused(BLOCKED, [{ field: 'branchId', code: 'OUT_OF_REACH' }]),
      refused(INVALID, [{ field: 'body.warehouseId', code: 'OUT_OF_REACH' }]),
      refused(INVALID, [{ field: 'branchId', code: 'invalid_type' }]),
      ...[
        'lines',
        'lines.0.itemId',
        'lines.0.lineId',
        'lines.0.reason',
        'attachments',
        'departmentId',
        'status',
      ].map((field) => refused(BLOCKED, [{ field, code: 'somethingNew' }])),
      refused(ErrorCodes.ADMINISTRATION_SEPARATION_OF_DUTIES, [], 403),
    ]) {
      expect(adjustmentRefusalWords(error)).toEqual([]);
      expect(adjustmentRefusalAlert(error, 'ar', t)).toBe(errorMessage(error, 'ar'));
    }
    expect(adjustmentRefusalWords(new TypeError('offline'))).toEqual([]);
  });
});

describe('an opening balance’s refusal, and where its words belong (P5.W2)', () => {
  const O = 'administration.openingBalances';
  const A = 'administration.stockAdjustments.refusals';
  const R = 'administration.purchaseRequests.refusals';
  const {
    ADMINISTRATION_ITEM_INACTIVE: RETIRED,
    ADMINISTRATION_ITEM_UNIT_CHANGED: UNIT,
    ADMINISTRATION_OPENING_BALANCE_NOT_FIRST: NOT_FIRST,
    ADMINISTRATION_REFERENCE_INACTIVE: INACTIVE,
    ADMINISTRATION_SEPARATION_OF_DUTIES: DUTIES,
    ADMINISTRATION_TRANSITION_BLOCKED: BLOCKED,
    ADMINISTRATION_WAREHOUSE_INACTIVE: STORE_RETIRED,
    VALIDATION_FAILED: INVALID,
  } = ErrorCodes;
  const t = (key: string, params?: Record<string, number | string>): string =>
    translate('ar', key, params);
  const onItem = (item: string, words: string): string =>
    t('administration.rfqs.refusals.onItem', { item, words });
  const ofLine = (line: number) => ({ line, part: 'itemId' }) as const;

  /** Each detail as the API sends it, and what it becomes. */
  const ROWS = [
    // What saving a draft answers.
    [INVALID, 'branchId', 'OUT_OF_REACH', `${A}.branchOutOfReach`, { warehouse: true }],
    [INACTIVE, 'warehouseId', 'inactive', `${O}.refusals.warehouseInactive`, { warehouse: true }],
    [INACTIVE, 'lines.0.itemId', 'inactive', `${R}.itemInactive`, ofLine(0)],
    [BLOCKED, 'asOfDate', 'future', `${O}.refusals.future`, { date: true }],
    [BLOCKED, 'lines.1.itemId', 'notStocked', `${A}.notStocked`, ofLine(1)],
    [BLOCKED, 'lines.2.itemId', 'duplicateItem', `${O}.refusals.duplicateItem`, ofLine(2)],
    [NOT_FIRST, 'lines.0.itemId', 'alreadyMoved', `${O}.refusals.alreadyMoved`, ofLine(0)],
    [UNIT, 'lines.3.itemId', 'unitChanged', `${O}.refusals.unitChanged`, ofLine(3)],
    // What the posting answers beside them.
    [BLOCKED, 'lines', 'noLines', `${O}.refusals.noLines`, null],
    [RETIRED, 'lines.1.itemId', 'inactive', `${R}.itemInactive`, ofLine(1)],
    [DUTIES, 'actor', 'OB1', `${O}.reasons.separationOfDuties`, null],
  ] as const;

  it.each(ROWS.map(([code, field, detail, key, place]) => ({ code, field, detail, key, place })))(
    '$code · $field · $detail',
    ({ code, field, detail, key, place }) => {
      const words = openingRefusalWords(refused(code, [{ field, code: detail }]));
      expect(words).toEqual([{ key, place }]);
      expect(OPENING_REFUSAL_KEYS).toContain(key);
      if (place !== null) expect(openingRefusalAt(words, place)).toEqual(words[0]);
    },
  );

  it('words every problem the contracts name for a draft’s save and for its posting', () => {
    const worded = ROWS.map(([, , detail]): string => detail);
    for (const problem of [
      ...ADMINISTRATION_OPENING_BALANCE_DRAFT_PROBLEMS,
      ...ADMINISTRATION_OPENING_BALANCE_POST_PROBLEMS,
    ]) {
      expect(worded, problem).toContain(problem);
    }
  });

  it('draws a detail in its own box alone: its line’s, the store’s or the date’s', () => {
    const words = openingRefusalWords(
      refused(BLOCKED, [
        { field: 'asOfDate', code: 'future' },
        { field: 'lines.1.itemId', code: 'notStocked' },
      ]),
    );
    expect(openingRefusalAt(words, { date: true })?.key).toBe(`${O}.refusals.future`);
    expect(openingRefusalAt(words, ofLine(1))?.key).toBe(`${A}.notStocked`);
    expect(openingRefusalAt(words, ofLine(0))).toBeUndefined();
    expect(openingRefusalAt(words, { warehouse: true })).toBeUndefined();
  });

  it('says each detail once and on a line of its own, a line’s by its item, else by its number', () => {
    const error = refused(NOT_FIRST, [
      { field: 'lines.0.itemId', code: 'alreadyMoved' },
      { field: 'lines.2.itemId', code: 'alreadyMoved' },
    ]);
    const words = t(`${O}.refusals.alreadyMoved`);
    const itemName = (line: number): string | undefined => (line === 0 ? 'ورق تصوير' : undefined);
    expect(openingRefusalAlert(error, 'ar', t, { itemName })).toBe(
      [onItem('ورق تصوير', words), t(`${R}.onLine`, { n: formatNumber(3, 'ar'), words })].join(
        '\n',
      ),
    );
  });

  it('leaves to the box what a box shows, and says the code’s own once every detail has one', () => {
    const error = refused(INACTIVE, [{ field: 'warehouseId', code: 'inactive' }]);
    expect(openingRefusalAlert(error, 'ar', t)).toBe(t(`${O}.refusals.warehouseInactive`));
    const shown = (place: object): boolean => 'warehouse' in place;
    expect(openingRefusalAlert(error, 'ar', t, { shown })).toBe(errorMessage(error, 'ar'));
  });

  it('sends whoever posts to its writer only where an edit is what it needs', () => {
    for (const [code, field, detail] of [
      [UNIT, 'lines.0.itemId', 'unitChanged'],
      [NOT_FIRST, 'lines.0.itemId', 'alreadyMoved'],
      [RETIRED, 'lines.0.itemId', 'inactive'],
      [BLOCKED, 'lines.0.itemId', 'notStocked'],
      [BLOCKED, 'lines', 'noLines'],
    ] as const) {
      expect(openingNeedsAmendment(refused(code, [{ field, code: detail }])), detail).toBe(true);
    }
    // No edit changes who prepared it, or its store; a version moved is read again.
    for (const error of [
      refused(DUTIES, [{ field: 'actor', code: 'OB1' }], 403),
      refused(STORE_RETIRED, [{ field: 'warehouseId', code: 'inactive' }]),
      refused(ErrorCodes.ADMINISTRATION_STOCK_ROW_NOT_READY, [], 409),
      refused(ErrorCodes.STALE_DOCUMENT, [], 409),
      new TypeError('offline'),
    ]) {
      expect(openingNeedsAmendment(error)).toBe(false);
    }
  });

  it('leaves the code’s own sentence to a detail it does not word', () => {
    for (const error of [
      // Another code's words, or another place's.
      refused(STORE_RETIRED, [{ field: 'warehouseId', code: 'inactive' }]),
      refused(ErrorCodes.STALE_DOCUMENT, [{ field: 'lines', code: 'noLines' }], 409),
      refused(INVALID, [{ field: 'body.warehouseId', code: 'OUT_OF_REACH' }]),
      refused(INVALID, [{ field: 'asOfDate', code: 'future' }]),
      refused(NOT_FIRST, [{ field: 'lines.0.qty', code: 'alreadyMoved' }]),
      refused(NOT_FIRST, [{ field: 'lines.0.itemId', code: 'unitChanged' }]),
      refused(UNIT, [{ field: 'lines.0.itemId', code: 'alreadyMoved' }]),
      refused(RETIRED, [{ field: 'itemId', code: 'inactive' }]),
      refused(DUTIES, [{ field: 'actor', code: 'A1' }], 403),
      ...['asOfDate', 'lines', 'lines.0.itemId'].map((field) =>
        refused(BLOCKED, [{ field, code: 'somethingNew' }]),
      ),
      refused(BLOCKED, []),
    ]) {
      expect(openingRefusalWords(error)).toEqual([]);
      expect(openingRefusalAlert(error, 'ar', t)).toBe(errorMessage(error, 'ar'));
    }
    expect(openingRefusalWords(new TypeError('offline'))).toEqual([]);
  });
});

describe('a goods receipt’s refusal, and where its words belong (P5.W3b, P5.W4b)', () => {
  const RECEIPT = 'administration.goodsReceipts';
  const G = `${RECEIPT}.refusals`;
  const A = 'administration.stockAdjustments.refusals';
  const {
    ADMINISTRATION_ITEM_INACTIVE: RETIRED,
    ADMINISTRATION_ITEM_UNIT_CHANGED: UNIT,
    ADMINISTRATION_REFERENCE_INACTIVE: INACTIVE,
    ADMINISTRATION_SEPARATION_OF_DUTIES: DUTIES,
    ADMINISTRATION_TRANSITION_BLOCKED: BLOCKED,
    VALIDATION_FAILED: INVALID,
  } = ErrorCodes;
  const t = (key: string, params?: Record<string, number | string>): string =>
    translate('ar', key, params);
  const onItem = (item: string, words: string): string =>
    t('administration.rfqs.refusals.onItem', { item, words });
  type Part = 'acceptedQty' | 'itemId' | 'poLineId' | 'reason' | 'reasonCode';
  const at = (line: number, part: Part) => ({ line, part });

  /** Each detail as the API sends it, and what it becomes. */
  const ROWS = [
    // What saving a draft answers, and the posting too, which asks the order the same again.
    [INVALID, 'branchId', 'OUT_OF_REACH', `${A}.branchOutOfReach`, null],
    [BLOCKED, 'purchaseOrderId', 'notReceivable', `${G}.notReceivable`, null],
    [BLOCKED, 'warehouseId', 'otherWarehouse', `${G}.otherWarehouse`, null],
    [BLOCKED, 'lines.0.poLineId', 'unknownLine', `${G}.unknownLine`, at(0, 'poLineId')],
    [BLOCKED, 'lines.1.poLineId', 'duplicateLine', `${G}.duplicateLine`, at(1, 'poLineId')],
    [BLOCKED, 'lines.2.poLineId', 'otherWarehouse', `${G}.lineOtherWarehouse`, at(2, 'poLineId')],
    [INACTIVE, 'lines.1.itemId', 'inactive', `${G}.itemInactive`, at(1, 'itemId')],
    // What the posting answers beside them.
    [BLOCKED, 'lines', 'noLines', `${G}.noLines`, null],
    [
      BLOCKED,
      'lines.0.reasonCode',
      'missing',
      `${RECEIPT}.lines.reasonMissing`,
      at(0, 'reasonCode'),
    ],
    [BLOCKED, 'lines.2.reason', 'required', `${RECEIPT}.lines.reasonWordsMissing`, at(2, 'reason')],
    [RETIRED, 'lines.1.itemId', 'inactive', `${G}.itemInactive`, at(1, 'itemId')],
    [UNIT, 'lines.3.itemId', 'unitChanged', `${G}.unitChanged`, at(3, 'itemId')],
    [DUTIES, 'actor', 'A2', `${RECEIPT}.reasons.separationOfDuties`, null],
    // What its print answers of one that has no paper now.
    [BLOCKED, 'status', 'notAvailable', `${G}.paperNotAvailable`, null],
  ] as const;

  /** More accepted than is left, whose message is what is left, and no more. */
  const tooLarge = (message: string, line = 0): ApiError =>
    refused(BLOCKED, [{ field: `lines.${line}.acceptedQty`, code: 'qtyTooLarge', message }]);

  it.each(ROWS.map(([code, field, detail, key, place]) => ({ code, field, detail, key, place })))(
    '$code · $field · $detail',
    ({ code, field, detail, key, place }) => {
      const words = receiptRefusalWords(refused(code, [{ field, code: detail }]));
      expect(words).toEqual([{ key, place }]);
      expect(RECEIPT_REFUSAL_KEYS).toContain(key);
      if (place !== null) expect(receiptRefusalAt(words, place)).toEqual(words[0]);
    },
  );

  it('says how much is left to accept, and in other words that nothing is', () => {
    const words = receiptRefusalWords(tooLarge('1500', 3));
    expect(words).toEqual([{ key: `${G}.qtyTooLarge`, place: at(3, 'acceptedQty'), left: 1500 }]);
    expect(words.map((word) => receiptRefusalSentence(word, 'ar', t))).toEqual([
      t(`${G}.qtyTooLarge`, { qty: formatNumber(1500, 'ar') }),
    ]);
    const none = receiptRefusalWords(tooLarge('0'));
    expect(none).toEqual([{ key: `${G}.qtyNone`, place: at(0, 'acceptedQty') }]);
    expect(none.map((word) => receiptRefusalSentence(word, 'ar', t))).toEqual([t(`${G}.qtyNone`)]);
    expect(RECEIPT_REFUSAL_KEYS).toEqual(
      expect.arrayContaining([...words, ...none].map(({ key }) => key)),
    );
    // The form says the same of a line before it asks, with no place of its own.
    expect(overToComeWord(1500)).toEqual({ key: `${G}.qtyTooLarge`, place: null, left: 1500 });
  });

  it('words every problem the contracts name for a draft’s save, its posting and its print', () => {
    const worded = [...ROWS.map(([, , detail]): string => detail), 'qtyTooLarge'];
    for (const problem of [
      ...ADMINISTRATION_GOODS_RECEIPT_DRAFT_PROBLEMS,
      ...ADMINISTRATION_GOODS_RECEIPT_POST_PROBLEMS,
      ...ADMINISTRATION_PURCHASE_ORDER_RECEIVE_PROBLEMS,
      ...ADMINISTRATION_STOCK_DOCUMENT_PRINT_PROBLEMS,
    ]) {
      expect(worded, problem).toContain(problem);
    }
  });

  it('draws a detail in its own box alone: its line’s, and the part of it that it names', () => {
    const words = receiptRefusalWords(
      refused(BLOCKED, [
        { field: 'purchaseOrderId', code: 'notReceivable' },
        { field: 'lines.1.poLineId', code: 'unknownLine' },
        { field: 'lines.1.acceptedQty', code: 'qtyTooLarge', message: '4' },
      ]),
    );
    expect(receiptRefusalAt(words, at(1, 'poLineId'))?.key).toBe(`${G}.unknownLine`);
    expect(receiptRefusalAt(words, at(1, 'acceptedQty'))?.key).toBe(`${G}.qtyTooLarge`);
    expect(receiptRefusalAt(words, at(1, 'itemId'))).toBeUndefined();
    expect(receiptRefusalAt(words, at(0, 'acceptedQty'))).toBeUndefined();
  });

  it('says each detail once and on a line of its own, a line’s by its item, else by its number', () => {
    const error = refused(BLOCKED, [
      { field: 'lines.0.acceptedQty', code: 'qtyTooLarge', message: '4' },
      { field: 'lines.2.acceptedQty', code: 'qtyTooLarge', message: '0' },
    ]);
    const itemName = (line: number): string | undefined => (line === 0 ? 'ورق تصوير' : undefined);
    const onLine = t('administration.purchaseRequests.refusals.onLine', {
      n: formatNumber(3, 'ar'),
      words: t(`${G}.qtyNone`),
    });
    expect(receiptRefusalAlert(error, 'ar', t, { itemName })).toBe(
      [onItem('ورق تصوير', t(`${G}.qtyTooLarge`, { qty: formatNumber(4, 'ar') })), onLine].join(
        '\n',
      ),
    );
    // A changed unit is not said in the code's own words, which ask for the quantity to be written again.
    const changed = refused(UNIT, [{ field: 'lines.0.itemId', code: 'unitChanged' }], 409);
    expect(receiptRefusalAlert(changed, 'ar', t, { itemName })).toBe(
      onItem('ورق تصوير', t(`${G}.unitChanged`)),
    );
  });

  it('leaves to the box what a box shows, and says the code’s own once every detail has one', () => {
    const error = refused(BLOCKED, [
      { field: 'purchaseOrderId', code: 'notReceivable' },
      { field: 'lines.0.poLineId', code: 'unknownLine' },
    ]);
    const shown = (): boolean => true;
    expect(receiptRefusalAlert(error, 'ar', t, { shown })).toBe(t(`${G}.notReceivable`));
    expect(receiptRefusalAlert(tooLarge('4'), 'ar', t, { shown })).toBe(
      errorMessage(tooLarge('4'), 'ar'),
    );
  });

  it('leaves the code’s own sentence to a detail it does not word', () => {
    for (const error of [
      // What is left is a number, or it is not said at all.
      ...['server english', '', '-1', '4.5'].map((message) => tooLarge(message)),
      // Another code's words, or another place's.
      refused(ErrorCodes.STALE_DOCUMENT, [{ field: 'lines', code: 'unknownLine' }], 409),
      refused(ErrorCodes.NOT_FOUND, [], 404),
      refused(INVALID, [{ field: 'warehouseId', code: 'OUT_OF_REACH' }]),
      refused(INVALID, [{ field: 'lines.0.acceptedQty', code: 'qtyTooLarge', message: '4' }]),
      refused(INACTIVE, [{ field: 'warehouseId', code: 'inactive' }]),
      refused(INACTIVE, [{ field: 'lines.0.poLineId', code: 'inactive' }]),
      refused(BLOCKED, [{ field: 'warehouseId', code: 'notReceivable' }]),
      refused(BLOCKED, [{ field: 'lines.0.itemId', code: 'unknownLine' }]),
      refused(BLOCKED, [{ field: 'lines.0.acceptedQty', code: 'duplicateLine' }]),
      refused(BLOCKED, [{ field: 'lines.0.poLineId', code: 'qtyTooLarge', message: '4' }]),
      refused(BLOCKED, [{ field: 'lines.0.itemId', code: 'unitChanged' }]),
      refused(BLOCKED, [{ field: 'lines.0.reasonCode', code: 'required' }]),
      refused(BLOCKED, [{ field: 'lines.0.reason', code: 'missing' }]),
      refused(BLOCKED, [{ field: 'purchaseOrderId', code: 'noLines' }]),
      refused(RETIRED, [{ field: 'lines.0.acceptedQty', code: 'inactive' }]),
      refused(UNIT, [{ field: 'lines.0.itemId', code: 'inactive' }]),
      refused(DUTIES, [{ field: 'actor', code: 'OB1' }], 403),
      refused(ErrorCodes.ADMINISTRATION_WAREHOUSE_INACTIVE, [
        { field: 'warehouseId', code: 'inactive' },
      ]),
      ...[
        'purchaseOrderId',
        'warehouseId',
        'lines.0.poLineId',
        'lines.0.acceptedQty',
        'status',
      ].map((field) => refused(BLOCKED, [{ field, code: 'somethingNew' }])),
      refused(BLOCKED, []),
    ]) {
      expect(receiptRefusalWords(error)).toEqual([]);
      expect(receiptRefusalAlert(error, 'ar', t)).toBe(errorMessage(error, 'ar'));
    }
    expect(receiptRefusalWords(new TypeError('offline'))).toEqual([]);
  });
});

describe('a supplier return’s refusal, and where its words belong (P5.W4a, P5.W4b)', () => {
  const V = 'administration.supplierReturns.refusals';
  const L = 'administration.stockAdjustments.lines';
  const WORDS_MISSING = 'administration.supplierReturns.lines.reasonWordsMissing';
  const {
    ADMINISTRATION_INSUFFICIENT_STOCK: SHORT,
    ADMINISTRATION_ITEM_UNIT_CHANGED: UNIT,
    ADMINISTRATION_TRANSITION_BLOCKED: BLOCKED,
  } = ErrorCodes;
  const t = (key: string, params?: Record<string, number | string>): string =>
    translate('ar', key, params);
  const onItem = (item: string, words: string): string =>
    t('administration.rfqs.refusals.onItem', { item, words });
  type Part = 'grnLineId' | 'itemId' | 'qty' | 'reason';
  const at = (line: number, part: Part) => ({ line, part });

  /** Each detail as the API sends it, and what it becomes. */
  const ROWS = [
    // What the save alone answers.
    [BLOCKED, 'goodsReceiptId', 'notPosted', `${V}.notPosted`, null],
    [BLOCKED, 'lines.1.reasonCode', 'mixed', `${V}.mixed`, { kind: true }],
    // What both do, or the posting alone.
    [BLOCKED, 'lines', 'noLines', `${V}.noLines`, null],
    [BLOCKED, 'lines.0.reason', 'required', WORDS_MISSING, at(0, 'reason')],
    [BLOCKED, 'lines.1.grnLineId', 'unknownLine', `${V}.unknownLine`, at(1, 'grnLineId')],
    [BLOCKED, 'lines.2.grnLineId', 'duplicateLine', `${V}.duplicateLine`, at(2, 'grnLineId')],
    [UNIT, 'lines.1.itemId', 'unitChanged', `${V}.unitChanged`, at(1, 'itemId')],
    // What its print answers of one that has no paper now.
    [BLOCKED, 'status', 'notAvailable', `${V}.paperNotAvailable`, null],
  ] as const;

  /** More than is left to return, or than the store holds: its message is the figure, and no more. */
  const tooLarge = (message: string, line = 0): ApiError =>
    refused(BLOCKED, [{ field: `lines.${line}.qty`, code: 'qtyTooLarge', message }]);
  const short = (message: string, line = 0): ApiError =>
    refused(SHORT, [{ field: `lines.${line}.qty`, code: 'insufficientStock', message }]);

  it.each(ROWS.map(([code, field, detail, key, place]) => ({ code, field, detail, key, place })))(
    '$code · $field · $detail',
    ({ code, field, detail, key, place }) => {
      const words = returnRefusalWords(refused(code, [{ field, code: detail }]));
      expect(words).toEqual([{ key, place }]);
      expect(RETURN_REFUSAL_KEYS).toContain(key);
      if (place !== null) expect(returnRefusalAt(words, place)).toEqual(words[0]);
    },
  );

  it('says how much is left to return, or on hand, and in other words that nothing is', () => {
    for (const [refusal, some, none] of [
      [tooLarge, `${V}.qtyTooLarge`, `${V}.qtyNone`],
      [short, `${L}.short`, `${L}.shortNone`],
    ] as const) {
      const words = returnRefusalWords(refusal('1500', 3));
      expect(words).toMatchObject([{ key: some, place: at(3, 'qty') }]);
      expect(words.map((word) => returnRefusalSentence(word, 'ar', t))).toEqual([
        t(some, { qty: formatNumber(1500, 'ar') }),
      ]);
      const nothing = returnRefusalWords(refusal('0'));
      expect(nothing).toMatchObject([{ key: none, place: at(0, 'qty') }]);
      expect(nothing.map((word) => returnRefusalSentence(word, 'ar', t))).toEqual([t(none)]);
      expect(RETURN_REFUSAL_KEYS).toEqual(expect.arrayContaining([some, none]));
    }
    // The form says the same of a line before it asks, with no place of its own.
    expect(overReturnableWord(1500)).toEqual({ key: `${V}.qtyTooLarge`, place: null, left: 1500 });
    expect(overReturnableWord(0)).toEqual({ key: `${V}.qtyNone`, place: null });
  });

  it('words every problem the contracts name for a draft’s save, its posting and its print', () => {
    const worded = [...ROWS.map(([, , detail]): string => detail), 'qtyTooLarge'];
    for (const problem of [
      ...ADMINISTRATION_SUPPLIER_RETURN_DRAFT_PROBLEMS,
      ...ADMINISTRATION_SUPPLIER_RETURN_POST_PROBLEMS,
      ...ADMINISTRATION_STOCK_DOCUMENT_PRINT_PROBLEMS,
    ]) {
      expect(worded, problem).toContain(problem);
    }
  });

  it('draws a detail in its own box alone: its line’s, and the part of it that it names', () => {
    const words = returnRefusalWords(
      refused(BLOCKED, [
        { field: 'goodsReceiptId', code: 'notPosted' },
        { field: 'lines.1.grnLineId', code: 'unknownLine' },
        { field: 'lines.1.qty', code: 'qtyTooLarge', message: '4' },
      ]),
    );
    expect(returnRefusalAt(words, at(1, 'grnLineId'))?.key).toBe(`${V}.unknownLine`);
    expect(returnRefusalAt(words, at(1, 'qty'))?.key).toBe(`${V}.qtyTooLarge`);
    expect(returnRefusalAt(words, at(1, 'reason'))).toBeUndefined();
    expect(returnRefusalAt(words, at(0, 'qty'))).toBeUndefined();
    expect(returnRefusalAt(words, { kind: true })).toBeUndefined();
  });

  it('says once that two kinds do not stand on one return, however many lines it is said of', () => {
    const mixed = refused(
      BLOCKED,
      [0, 2, 5].map((line) => ({ field: `lines.${line}.reasonCode`, code: 'mixed' })),
    );
    const itemName = (): string => 'ورق تصوير';
    // It is of the whole return's answer: no item is named, and the question shows it where there is one.
    expect(returnRefusalAlert(mixed, 'ar', t, { itemName })).toBe(t(`${V}.mixed`));
    const shown = (): boolean => true;
    expect(returnRefusalAlert(mixed, 'ar', t, { itemName, shown })).toBe(errorMessage(mixed, 'ar'));
  });

  it('says each detail once and on a line of its own, a line’s by its item, else by its number', () => {
    const error = refused(BLOCKED, [
      { field: 'lines.0.qty', code: 'qtyTooLarge', message: '4' },
      { field: 'lines.2.qty', code: 'qtyTooLarge', message: '0' },
    ]);
    const itemName = (line: number): string | undefined => (line === 0 ? 'ورق تصوير' : undefined);
    const onLine = t('administration.purchaseRequests.refusals.onLine', {
      n: formatNumber(3, 'ar'),
      words: t(`${V}.qtyNone`),
    });
    expect(returnRefusalAlert(error, 'ar', t, { itemName })).toBe(
      [onItem('ورق تصوير', t(`${V}.qtyTooLarge`, { qty: formatNumber(4, 'ar') })), onLine].join(
        '\n',
      ),
    );
    // A changed unit is not said in the code's own words, which ask for the quantity to be written again.
    const changed = refused(UNIT, [{ field: 'lines.0.itemId', code: 'unitChanged' }], 409);
    expect(returnRefusalAlert(changed, 'ar', t, { itemName })).toBe(
      onItem('ورق تصوير', t(`${V}.unitChanged`)),
    );
  });

  it('leaves the code’s own sentence to a detail it does not word', () => {
    for (const error of [
      // The figure is a number, or it is not said at all.
      ...['server english', '', '-1', '4.5'].flatMap((message) => [
        tooLarge(message),
        short(message),
      ]),
      refused(ErrorCodes.ADMINISTRATION_WAREHOUSE_INACTIVE, [
        { field: 'warehouseId', code: 'inactive' },
      ]),
      refused(ErrorCodes.ADMINISTRATION_STOCK_ROW_NOT_READY, [], 409),
      // Another code's words, or another place's.
      refused(ErrorCodes.STALE_DOCUMENT, [{ field: 'lines', code: 'noLines' }], 409),
      refused(SHORT, [{ field: 'lines.0.qty', code: 'qtyTooLarge', message: '4' }]),
      refused(SHORT, [{ field: 'lines.0.itemId', code: 'insufficientStock', message: '4' }]),
      refused(BLOCKED, [{ field: 'lines.0.qty', code: 'insufficientStock', message: '4' }]),
      refused(BLOCKED, [{ field: 'lines.0.grnLineId', code: 'required' }]),
      refused(BLOCKED, [{ field: 'lines.0.reason', code: 'unknownLine' }]),
      refused(BLOCKED, [{ field: 'lines.0.itemId', code: 'unitChanged' }]),
      refused(BLOCKED, [{ field: 'goodsReceiptId', code: 'noLines' }]),
      refused(BLOCKED, [{ field: 'lines', code: 'notPosted' }]),
      refused(BLOCKED, [{ field: 'lines.0.reasonCode', code: 'missing' }]),
      refused(BLOCKED, [{ field: 'lines.0.reason', code: 'mixed' }]),
      refused(UNIT, [{ field: 'lines.0.itemId', code: 'inactive' }]),
      refused(UNIT, [{ field: 'lines.0.qty', code: 'unitChanged' }]),
      ...['lines', 'lines.0.grnLineId', 'lines.0.qty', 'lines.0.reason', 'status'].map((field) =>
        refused(BLOCKED, [{ field, code: 'somethingNew' }]),
      ),
      refused(BLOCKED, []),
    ]) {
      expect(returnRefusalWords(error)).toEqual([]);
      expect(returnRefusalAlert(error, 'ar', t)).toBe(errorMessage(error, 'ar'));
    }
    expect(returnRefusalWords(new TypeError('offline'))).toEqual([]);
  });
});
