// The stock return's pure rules (P6 plan §4.2, §4.4, §7.7): each refusal of its own with its code and the field
// it stands at; what it keeps of its issue, and what its lines copy of the issue's; what its posting hands to
// that issue and to the ledger; why it has no paper yet; how it is told to its issue; and what a record offers
// a reader, by the key they hold and where it writes. What the issue refuses of the lines is the issues' own
// `returningProblems`, tested with them.
import {
  ADMINISTRATION_POSTING_STATUSES,
  ADMINISTRATION_STOCK_DOCUMENT_ACTION_REASONS,
  ADMINISTRATION_STOCK_DOCUMENT_PRINT_PROBLEMS,
  ADMINISTRATION_STOCK_RETURN_DRAFT_PROBLEMS,
  ADMINISTRATION_STOCK_RETURN_POST_PROBLEMS,
  ADMINISTRATION_STOCK_RETURN_REASONS,
  type AdministrationStockReturnReason,
} from '@ecms/contracts';
import { Types } from 'mongoose';
import { describe, expect, it } from 'vitest';
import { InternalError, type AppError } from '../../../../shared/errors';
import { STOCK_RETURN_ACTS } from './stock-return-lifecycle';
import {
  comingBack,
  draftRefusal,
  hasDamaged,
  invalidTransition,
  issueFactsOf,
  linesFrom,
  postingRefusal,
  printRefusal,
  returnLegsOf,
  returnRefOf,
  returnSourceOf,
  stockReturnActions,
} from './stock-return-rules';
import type { StockReturnRef } from './stock-return.repository';

const id = (hex: string) => new Types.ObjectId(hex);
/** A refusal as the screen reads it: its status and code, then each `field · code`. */
const said = (refusal: AppError | null) =>
  refusal === null
    ? null
    : [
        `${String(refusal.httpStatus)} ${refusal.code}`,
        ...(refusal.details ?? []).map(({ field, code }) => `${field ?? ''} · ${code}`),
      ];

describe('the refusals of its own', () => {
  it('an act its status does not define says which status it found', () => {
    for (const status of ADMINISTRATION_POSTING_STATUSES) {
      expect(said(invalidTransition(status))).toEqual([
        '422 ADMINISTRATION_INVALID_TRANSITION',
        `status · ${status}`,
      ]);
    }
  });

  it('what its issue refuses is told whole, in one answer, and nothing refused is no refusal', () => {
    expect(draftRefusal([])).toBeNull();
    const details = ADMINISTRATION_STOCK_RETURN_DRAFT_PROBLEMS.map((code, at) => ({
      field: `lines.${String(at)}`,
      code,
      message: '5',
    }));
    const refusal = draftRefusal(details);
    expect(said(refusal)?.[0]).toBe('422 ADMINISTRATION_TRANSITION_BLOCKED');
    expect(refusal?.details).toEqual(details);
  });
});

describe('what a posting is refused for (P6 plan §4.4, §7.7)', () => {
  const because = (reasonCode: AdministrationStockReturnReason, reason: string | null = null) => ({
    reasonCode,
    reason,
  });

  it('a return without a line, and another reason without its words; no other reason asks for words', () => {
    expect(said(postingRefusal([], []))).toEqual([
      '422 ADMINISTRATION_TRANSITION_BLOCKED',
      'lines · noLines',
    ]);
    const all = ADMINISTRATION_STOCK_RETURN_REASONS.map((code) => because(code));
    expect(said(postingRefusal(all, []))).toEqual([
      '422 ADMINISTRATION_TRANSITION_BLOCKED',
      `lines.${String(ADMINISTRATION_STOCK_RETURN_REASONS.indexOf('other'))}.reason · required`,
    ]);
    expect(postingRefusal([because('other', 'تغيّر الطلب'), because('surplus')], [])).toBeNull();
  });

  it('and all that its issue refuses, beside its own and in one answer', () => {
    const ofIssue = [
      { field: 'lines.0.qty', code: 'qtyTooLarge', message: '3' },
      { field: 'lines.2.issueLineId', code: 'unknownLine', message: 'no such line' },
    ];
    const lines = [because('surplus'), because('other'), because('defective'), because('other')];
    const refused = postingRefusal(lines, ofIssue);
    expect(said(refused)).toEqual([
      '422 ADMINISTRATION_TRANSITION_BLOCKED',
      'lines.1.reason · required',
      'lines.3.reason · required',
      'lines.0.qty · qtyTooLarge',
      'lines.2.issueLineId · unknownLine',
    ]);
    // What is left is told to the screen as the issue said it.
    expect(refused?.details?.slice(2)).toEqual(ofIssue);
    for (const { code } of refused?.details ?? []) {
      expect(ADMINISTRATION_STOCK_RETURN_POST_PROBLEMS).toContain(code);
    }
  });
});

const ISSUE = '64a0000000000000000000f3';
const DEPARTMENT = '64a0000000000000000000d1';
const [PENS, PAPER] = ['64a0000000000000000000a1', '64a0000000000000000000a2'];
const PIECE = '64a0000000000000000000e1';
const names = (ar: string) => ({ ar, en: ar });
const given = (line: string, over: object = {}) => ({
  _id: id(line),
  mrLineId: id('64a0000000000000000000ab'),
  itemId: id(`${line.slice(0, 22)}ff`),
  itemCode: 'ITM-00001',
  itemName: names('كما في الإذن'),
  unitId: id(PIECE),
  unitName: names('قطعة'),
  qty: 10,
  returnedQty: 2,
  notes: 'ما كتبه أمين المخزن',
  ...over,
});
const issue = (over: object = {}) =>
  ({
    _id: id(ISSUE),
    number: 'ISS-2027-000004',
    department: { departmentId: id(DEPARTMENT), departmentName: names('الحسابات') },
    lines: [given(PENS), given(PAPER, { unitName: undefined })],
    ...over,
  }) as unknown as Parameters<typeof issueFactsOf>[0] & Parameters<typeof linesFrom>[0];

describe('what it keeps of its issue', () => {
  it('which one, by its id and its number, and the department that had asked', () => {
    expect(issueFactsOf(issue())).toEqual({
      stockIssueId: id(ISSUE),
      stockIssueNumber: 'ISS-2027-000004',
      department: { departmentId: id(DEPARTMENT), departmentName: names('الحسابات') },
    });
    expect(
      issueFactsOf(issue({ department: { departmentId: id(DEPARTMENT) } })).department
        .departmentName,
      'a department the issue has no name of',
    ).toBeNull();
  });

  it('is our own fault of one that was posted without a number', () => {
    expect(() => issueFactsOf(issue({ number: null }))).toThrow(InternalError);
  });
});

describe('the lines a save stores', () => {
  const sent = (issueLineId: string, over: object = {}) => ({
    issueLineId,
    qty: 1,
    condition: 'good' as const,
    reasonCode: 'surplus' as const,
    ...over,
  });

  it('are in the order they were sent, each the issue’s line, its item and its unit, with what was said of it', () => {
    const lines = linesFrom(
      issue(),
      [
        sent(PAPER.toUpperCase()),
        sent(PENS, {
          qty: 3,
          condition: 'damaged',
          reasonCode: 'other',
          reason: 'ابتلّ',
          notes: 'الرف 2',
        }),
      ],
      [],
    );
    const copied = (line: string, over: object) => ({
      _id: expect.any(Types.ObjectId) as Types.ObjectId,
      issueLineId: id(line),
      itemId: id(`${line.slice(0, 22)}ff`),
      itemCode: 'ITM-00001',
      itemName: names('كما في الإذن'),
      unitId: id(PIECE),
      ...over,
    });
    expect(lines).toEqual([
      // What the keeper noted of the line stays on the issue.
      copied(PAPER, {
        unitName: null,
        qty: 1,
        condition: 'good',
        reasonCode: 'surplus',
        reason: null,
        notes: null,
      }),
      copied(PENS, {
        unitName: names('قطعة'),
        qty: 3,
        condition: 'damaged',
        reasonCode: 'other',
        reason: 'ابتلّ',
        notes: 'الرف 2',
      }),
    ]);
    expect(new Set(lines.map(({ _id }) => String(_id))).size).toBe(2);
    // One of its own, and never the issue's line's.
    expect(lines.some(({ _id, issueLineId }) => _id.equals(issueLineId))).toBe(false);
  });

  it('keep the id of a line of the issue that the draft already had', () => {
    const KEPT = id('64a0000000000000000000aa');
    const lines = linesFrom(
      issue(),
      [sent(PAPER), sent(PENS.toUpperCase())],
      [{ _id: KEPT, issueLineId: id(PENS) }],
    );
    expect(lines.map(({ _id }) => _id.equals(KEPT))).toEqual([false, true]);
  });

  it('are our own fault where the issue has no such line: it refuses one first', () => {
    expect(() => linesFrom(issue(), [sent('64a0000000000000000000a9')], [])).toThrow(InternalError);
  });
});

describe('what a posting hands over (P6 plan §7.7)', () => {
  const STORE = id('64a0000000000000000000d1');
  const line = (over: object = {}) =>
    ({
      _id: id('64a0000000000000000000aa'),
      issueLineId: id(PENS),
      itemId: id('64a0000000000000000000ff'),
      itemCode: 'ITM-00001',
      itemName: names('أقلام جاف'),
      unitId: id(PIECE),
      unitName: names('قطعة'),
      qty: 3,
      condition: 'good',
      reasonCode: 'surplus',
      reason: null,
      notes: 'الرف 9',
      ...over,
    }) as Parameters<typeof returnLegsOf>[0]['lines'][number];

  it('is every line to its issue, by the issue’s own', () => {
    const lines = [line(), line({ issueLineId: id(PAPER), qty: 1, condition: 'damaged' })];
    expect(comingBack(lines)).toEqual([
      { issueLineId: PENS, qty: 3 },
      { issueLineId: PAPER, qty: 1 },
    ]);
  });

  it('is every line to the ledger too, a damaged one among them, with its reason and no cost (OD-43 A)', () => {
    const [kept, words] = [id('64a0000000000000000000ab'), 'تغيّر الطلب'];
    const damaged = { _id: kept, qty: 2, condition: 'damaged', reasonCode: 'other', reason: words };
    const leg = {
      warehouseId: STORE,
      itemId: id('64a0000000000000000000ff'),
      itemCode: 'ITM-00001',
      unitId: id(PIECE),
      kind: 'issueReturn',
      unitCostMinor: null,
      currency: null,
    };
    expect(returnLegsOf({ warehouseId: STORE, lines: [line(), line(damaged)] })).toEqual([
      { ...leg, index: 0, lineId: line()._id, qty: 3, reasonCode: 'surplus', reason: null },
      // That it is damaged stays on the return: the ledger has one balance.
      { ...leg, index: 1, lineId: kept, qty: 2, reasonCode: 'other', reason: words },
    ]);
  });

  it('names itself by its number, and is our own fault without one', () => {
    const _id = id('64a0000000000000000000f5');
    expect(returnSourceOf({ _id, number: 'RTN-2027-000001' })).toEqual({
      docType: 'stockReturn',
      docId: _id,
      docNumber: 'RTN-2027-000001',
    });
    expect(() => returnSourceOf({ _id, number: null })).toThrow(InternalError);
  });
});

describe('how its issue is told of it (P6 plan §6.6)', () => {
  const ref = (over: object = {}) =>
    ({
      _id: id('64a0000000000000000000b9'),
      number: 'RTN-2027-000001',
      branchId: id('64a0000000000000000000b1'),
      postedAt: new Date('2027-01-03T10:00:00.000Z'),
      lines: [{ condition: 'good' }, { condition: 'damaged' }],
      ...over,
    }) as unknown as StockReturnRef;

  it('by its id, its number, when and where it was posted, and whether some of it is damaged', () => {
    expect(returnRefOf(ref())).toEqual({
      id: '64a0000000000000000000b9',
      number: 'RTN-2027-000001',
      postedAt: new Date('2027-01-03T10:00:00.000Z'),
      branchId: '64a0000000000000000000b1',
      hasDamaged: true,
    });
    expect(hasDamaged([{ condition: 'good' }])).toBe(false);
    expect(hasDamaged([])).toBe(false);
  });

  it('is our own fault of one posted without its number or its instant', () => {
    expect(() => returnRefOf(ref({ number: null }))).toThrow(InternalError);
    expect(() => returnRefOf(ref({ postedAt: null }))).toThrow(InternalError);
  });
});

it('has no paper but once it is posted, and says so as blocked, by the status, in the contract’s word', () => {
  const [word] = ADMINISTRATION_STOCK_DOCUMENT_PRINT_PROBLEMS;
  expect(said(printRefusal())).toEqual([
    '422 ADMINISTRATION_TRANSITION_BLOCKED',
    `status · ${word}`,
  ]);
  expect(STOCK_RETURN_ACTS.find(({ key }) => key === 'print')?.from).toEqual(['posted']);
});

describe('what its record offers (P6 plan §4.4)', () => {
  const KEY = 'administrationStockReturn.create';
  const READS = 'administrationStockReturn.view';
  const offered = (
    status: (typeof ADMINISTRATION_POSTING_STATUSES)[number],
    { holds = true, reaches = true, key: held = KEY } = {},
  ) =>
    stockReturnActions(status, {
      holds: (key) => holds && key === held,
      reaches: (key) => reaches && key === held,
    }).map(({ key, permission, enabled, reason }) =>
      enabled ? `${key}: ${permission}` : `${key}: ${String(reason)}`,
    );

  it('a draft’s writer edits it, posts it and lets it go, held back where their key does not write, and no key offers nothing', () => {
    expect(offered('draft')).toEqual([`edit: ${KEY}`, `post: ${KEY}`, `cancel: ${KEY}`]);
    expect(offered('draft', { reaches: false })).toEqual([
      'edit: outOfReach',
      'post: outOfReach',
      'cancel: outOfReach',
    ]);
    expect(offered('draft', { holds: false })).toEqual([]);
    expect(ADMINISTRATION_STOCK_DOCUMENT_ACTION_REASONS).toContain('outOfReach');
  });

  it('once it is posted its writer files the signed copy, and whoever reads it prints its form wherever their key writes', () => {
    expect(offered('posted')).toEqual([`signedCopy: ${KEY}`]);
    expect(offered('posted', { reaches: false })).toEqual(['signedCopy: outOfReach']);
    for (const reaches of [true, false]) {
      expect(offered('posted', { key: READS, reaches })).toEqual([`print: ${READS}`]);
      expect(offered('draft', { key: READS, reaches })).toEqual([]);
    }
  });

  it('nothing of a cancelled one', () => {
    expect(offered('cancelled')).toEqual([]);
    expect(offered('cancelled', { key: READS })).toEqual([]);
  });
});
