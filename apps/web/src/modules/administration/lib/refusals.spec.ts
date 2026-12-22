// The server's refusals, worded beside the field each one names (design §13.6 E, §5.15) — the
// dialogs' server-error mapping. Each refusal is built as the API sends it (its code and its
// `details`, the shapes `packages/contracts/src/errors/index.ts` documents), and each detail lands
// on the form's own box for that field, in words the catalog holds in both languages.
import { describe, expect, it } from 'vitest';
import { ErrorCodes } from '@ecms/contracts';
import { ApiError } from '../../../shared/lib/api-client';
import { errorMessage } from '../../../shared/lib/errors';
import { translate } from '../../../platform/localization/i18n';
import {
  REFUSAL_FIELD_KEYS,
  REQUEST_REFUSAL_KEYS,
  carryEdits,
  fieldRefusal,
  linesShownOnForm,
  refusalFieldKeys,
  requestRefusalAlert,
  requestRefusalAt,
  requestRefusalWords,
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

  it('an item’s unit that a purchase request line already names in it', () => {
    expect(
      refusalFieldKeys(
        refused(ErrorCodes.ADMINISTRATION_ITEM_UNIT_LOCKED, [
          { field: 'unitId', code: 'purchaseRequestLine' },
        ]),
      ),
    ).toEqual({ unitId: 'administration.refusals.unitLocked' });
    // A lock the contracts do not name is left to the alert's sentence.
    expect(
      refusalFieldKeys(
        refused(ErrorCodes.ADMINISTRATION_ITEM_UNIT_LOCKED, [
          { field: 'unitId', code: 'receiptLine' },
        ]),
      ),
    ).toEqual({});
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
    ).toEqual([{ key: `${R}.itemInactive`, place: { line: 2 } }]);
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
      { key: `${R}.unknownLine`, place: { line: 0 } },
      { key: `${R}.notPositive`, place: { line: 1 } },
      { key: `${R}.itemMissing`, place: { line: 3 } },
      { key: `${R}.itemInactive`, place: { line: 4 } },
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

  it('names each RFQ that still holds the request, by its number or as a draft (P3.2)', () => {
    const rfq = (n: number) => `rfqs.${String(n).padStart(24, '0')}`;
    const cited = refused(ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED, [
      { field: rfq(1), code: 'cited', message: 'RFQ-2026-000004' },
      { field: rfq(2), code: 'cited', message: 'draft' },
      { field: rfq(3), code: 'cited', message: 'draft' },
    ]);
    expect(requestRefusalWords(cited)).toEqual([
      { key: `${R}.cited`, place: null, params: { number: 'RFQ-2026-000004' } },
      { key: `${R}.citedDrafts.one`, place: null },
      { key: `${R}.citedDrafts.one`, place: null },
    ]);
    // The cancel's dialog draws no box for it: the alert says each number, then the drafts in one
    // sentence that counts them — cancelling one of two must not bring the same words back.
    const alert = requestRefusalAlert(cited, 'ar', t);
    expect(alert).toBe(
      `${t(`${R}.cited`, { number: 'RFQ-2026-000004' })} ${t(`${R}.citedDrafts.two`)}`,
    );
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
  });

  it('keeps a line’s refusal beside its line in the editor, and out of the alert', () => {
    const retired = refused(ErrorCodes.ADMINISTRATION_REFERENCE_INACTIVE, [
      { field: 'lines.0.itemId', code: 'inactive' },
    ]);
    // The line the save sent at 0 is still on the form: the alert says the code's own sentence,
    // never the line's words, which stand beside the line.
    const onForm = linesShownOnForm(['new-1', 'a2'], [{ key: 'new-1' }, { key: 'a2' }]);
    const alert = requestRefusalAlert(retired, 'ar', t, onForm);
    expect(alert).toBe(errorMessage(retired, 'ar'));
    expect(alert).not.toContain(t(`${R}.itemInactive`));
    // Removed since the save: no box left beside it, so the alert says it with its number.
    const removed = linesShownOnForm(['new-1', 'a2'], [{ key: 'a2' }]);
    expect(requestRefusalAlert(retired, 'ar', t, removed)).toBe(
      t(`${R}.onLine`, { n: '1', words: t(`${R}.itemInactive`) }),
    );
    // A cut is never a line of the editor's.
    expect(onForm({ cut: 0 })).toBe(false);
  });
});

describe('every word a request’s refusal can take exists in both languages', () => {
  it.each(REQUEST_REFUSAL_KEYS.map((key) => ({ key })))('$key', ({ key }) => {
    for (const locale of ['ar', 'en'] as const) {
      expect(translate(locale, key), `${locale}: ${key}`).not.toBe(key);
    }
  });
});
