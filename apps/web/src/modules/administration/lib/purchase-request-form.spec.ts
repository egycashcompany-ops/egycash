// A purchase request's editor state and what it sends (P2 plan §4.2, §5, §9.5), against the
// contracts' own schemas: a create sends what is set and every line in the order entered; an edit
// sends only what changed, `lines` whole once any line differs, each kept line with its `lineId` —
// also when its item is changed; a quantity is a whole number from 1 to 1,000,000; and a decision's
// cuts lower a line by 0 to what is left of it, are sent only above 0, and never leave nothing.
import { describe, expect, it } from 'vitest';
import {
  CreateAdministrationPurchaseRequestSchema,
  DecideAdministrationPurchaseRequestSchema,
  UpdateAdministrationPurchaseRequestSchema,
  type AdministrationPurchaseRequestDetailDto,
  type AdministrationPurchaseRequestLineDto,
} from '@ecms/contracts';
import { purchaseRequestDetail, requestLine } from '../purchase-request-fixtures';
import {
  MAX_LINES,
  cutProblem,
  cutsLeaveNothing,
  decisionCuts,
  leftAfterCut,
  lineRequired,
  newLine,
  qtyOk,
  requestChanges,
  requestCreateBody,
  requestFormFrom,
} from './purchase-request-form';

const PAPER = requestLine({ lineId: '6500000000000000000000a1', qty: 10, notes: 'A4' });
const PENS = requestLine({
  lineId: '6500000000000000000000a2',
  itemId: '6500000000000000000000b2',
  itemCode: 'ITM-00002',
  itemName: { ar: 'أقلام جاف', en: 'Ballpoint pens' },
  qty: 5,
  cancelledQty: 0,
});
const DRAFT: AdministrationPurchaseRequestDetailDto = purchaseRequestDetail({
  neededBy: '2026-12-10',
  justification: 'نفاد المخزون',
  notes: null,
  lines: [PAPER, PENS],
});

describe('the form a request opens with', () => {
  it('is empty for a new request, and holds the draft as it is for an edit — each line by its id', () => {
    expect(requestFormFrom(null)).toEqual({
      neededBy: '',
      justification: '',
      notes: '',
      lines: [],
    });
    const form = requestFormFrom(DRAFT);
    expect(form).toMatchObject({
      neededBy: '2026-12-10',
      justification: 'نفاد المخزون',
      notes: '',
    });
    expect(form.lines.map((line) => [line.key, line.lineId, line.qty, line.notes])).toEqual([
      [PAPER.lineId, PAPER.lineId, '10', 'A4'],
      [PENS.lineId, PENS.lineId, '5', ''],
    ]);
    // The snapshot names the item; its kind is known only for an item picked here.
    expect(form.lines[0]).toMatchObject({ itemCode: 'ITM-00001', stockTracked: null });
  });

  it('opens the same form twice from one request, so an untouched form is no change', () => {
    expect(JSON.stringify(requestFormFrom(DRAFT))).toBe(JSON.stringify(requestFormFrom(DRAFT)));
    expect(requestChanges(requestFormFrom(DRAFT), DRAFT)).toEqual({});
  });

  it('keys each added line apart, with no id, so the server makes it new', () => {
    expect(newLine(1).key).not.toBe(newLine(2).key);
    expect(newLine(1)).toMatchObject({ lineId: null, itemId: '', qty: '' });
  });
});

describe('a line’s required values', () => {
  it('takes a whole number from 1 to 1,000,000 — nothing else', () => {
    for (const ok of ['1', '12', '1000000', ' 7 ']) expect(qtyOk(ok), ok).toBe(true);
    for (const bad of ['', '0', '1000001', '1.5', '-2', 'ب', '٣'])
      expect(qtyOk(bad), bad).toBe(false);
  });

  it('asks for the item and the quantity', () => {
    expect(lineRequired(newLine(1))).toEqual({ item: false, qty: false });
    expect(lineRequired({ ...newLine(1), itemId: 'i-1', qty: '3' })).toEqual({
      item: true,
      qty: true,
    });
  });

  it('holds a request to the contracts’ hundred lines', () => {
    expect(MAX_LINES).toBe(100);
  });
});

describe('a create', () => {
  it('sends what is set and every line in the order entered, as the contract takes it', () => {
    const form = {
      neededBy: '',
      justification: '  ',
      notes: 'للفرع الرئيسي',
      lines: [
        { ...newLine(1), itemId: '6500000000000000000000b2', qty: '3', notes: '' },
        { ...newLine(2), itemId: '6500000000000000000000b1', qty: '20', notes: ' أبيض ' },
      ],
    };
    const body = requestCreateBody(form);
    expect(body).toEqual({
      notes: 'للفرع الرئيسي',
      lines: [
        { itemId: '6500000000000000000000b2', qty: 3 },
        { itemId: '6500000000000000000000b1', qty: 20, notes: 'أبيض' },
      ],
    });
    expect(CreateAdministrationPurchaseRequestSchema.safeParse(body).success).toBe(true);
    // A draft may hold no line yet: the submission asks for one.
    expect(requestCreateBody(requestFormFrom(null))).toEqual({ lines: [] });
  });
});

describe('an edit', () => {
  it('sends only what changed, an emptied field as null', () => {
    const form = { ...requestFormFrom(DRAFT), justification: '', notes: 'جديد' };
    const changes = requestChanges(form, DRAFT);
    expect(changes).toEqual({ justification: null, notes: 'جديد' });
    expect(
      UpdateAdministrationPurchaseRequestSchema.safeParse({ ...changes, version: 3 }).success,
    ).toBe(true);
    expect(requestChanges({ ...requestFormFrom(DRAFT), neededBy: '' }, DRAFT)).toEqual({
      neededBy: null,
    });
  });

  it('sends the lines whole once any differs, each kept line with its id — also when its item changed', () => {
    const opened = requestFormFrom(DRAFT);
    const form = {
      ...opened,
      lines: [
        { ...opened.lines[0]!, itemId: '6500000000000000000000b9', itemCode: 'ITM-00009' },
        { ...newLine(1), itemId: '6500000000000000000000b3', qty: '1' },
      ],
    };
    const changes = requestChanges(form, DRAFT);
    expect(changes).toEqual({
      lines: [
        { lineId: PAPER.lineId, itemId: '6500000000000000000000b9', qty: 10, notes: 'A4' },
        { itemId: '6500000000000000000000b3', qty: 1 },
      ],
    });
    expect(
      UpdateAdministrationPurchaseRequestSchema.safeParse({ ...changes, version: 3 }).success,
    ).toBe(true);
  });

  it('counts a removed line as a change, and the lines left keep their ids', () => {
    const opened = requestFormFrom(DRAFT);
    expect(requestChanges({ ...opened, lines: [opened.lines[1]!] }, DRAFT)).toEqual({
      lines: [{ lineId: PENS.lineId, itemId: PENS.itemId, qty: 5 }],
    });
  });
});

describe('a decision’s cuts (OD-17 (ii))', () => {
  const CUT: AdministrationPurchaseRequestLineDto = { ...PAPER, qty: 10, cancelledQty: 4 };

  it('lower a line by 0 to what is left of it, read as 0 when empty', () => {
    expect(cutProblem(CUT, '')).toBeNull();
    expect(cutProblem(CUT, '6')).toBeNull();
    expect(cutProblem(CUT, '7')).toBe('tooLarge');
    expect(cutProblem(CUT, '1.5')).toBe('wholeNumber');
    expect(leftAfterCut(CUT, '')).toBe(6);
    expect(leftAfterCut(CUT, '2')).toBe(4);
  });

  it('are sent only above 0, in the lines’ order, as the contract takes them', () => {
    const cuts = decisionCuts([PAPER, PENS], { [PENS.lineId]: '2', [PAPER.lineId]: '0' });
    expect(cuts).toEqual([{ lineId: PENS.lineId, qty: 2 }]);
    expect(
      DecideAdministrationPurchaseRequestSchema.safeParse({
        decision: 'approved',
        comment: null,
        version: 1,
        cuts,
      }).success,
    ).toBe(true);
    expect(decisionCuts([PAPER, PENS], {})).toEqual([]);
  });

  it('say when they would leave nothing on any line — the approver rejects instead', () => {
    expect(cutsLeaveNothing([PAPER, PENS], { [PAPER.lineId]: '10', [PENS.lineId]: '5' })).toBe(
      true,
    );
    expect(cutsLeaveNothing([PAPER, PENS], { [PAPER.lineId]: '10', [PENS.lineId]: '4' })).toBe(
      false,
    );
    expect(cutsLeaveNothing([PAPER, PENS], {})).toBe(false);
    expect(cutsLeaveNothing([], {})).toBe(false);
  });
});
