// The stock issue's pure rules (P6 plan §4.2, §4.4, §7.3, §7.6, §7.7): each refusal of its own with its code,
// the field it stands at and its word; what it keeps of its request, and what its lines copy of the request's;
// what its posting hands to the request and to the ledger, and how its movements name it; what prints of it;
// what may still come back of it, why it refuses a return, and how it names one; how it is told to whoever
// reads its request, whether or not they may open it; and what a record offers a reader, by the key they
// hold, where it writes, what the request says and what is left to come back. What the request refuses of the
// lines is the requests' own `issuingProblems`, tested with them.
import {
  ADMINISTRATION_POSTING_STATUSES,
  ADMINISTRATION_STOCK_DOCUMENT_ACTION_REASONS,
  ADMINISTRATION_STOCK_DOCUMENT_PRINT_PROBLEMS,
  ADMINISTRATION_STOCK_ISSUE_DRAFT_PROBLEMS,
  ADMINISTRATION_STOCK_ISSUE_POST_PROBLEMS,
  ADMINISTRATION_STOCK_RETURN_DRAFT_PROBLEMS,
  type LocalizedString,
} from '@ecms/contracts';
import { Types } from 'mongoose';
import { describe, expect, it } from 'vitest';
import { InternalError, type AppError } from '../../../../shared/errors';
import { STOCK_ISSUE_ACTS } from './stock-issue-lifecycle';
import {
  draftRefusal,
  goingOut,
  invalidTransition,
  issueLegsOf,
  issueOnRequestOf,
  issueSourceOf,
  linesFrom,
  postingRefusal,
  printRefusal,
  printsAs,
  recipientRefusal,
  requestFactsOf,
  returnOf,
  returnableOf,
  returningProblems,
  stockIssueActions,
} from './stock-issue-rules';
import type { StockIssueRef } from './stock-issue.repository';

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

  it('goods are handed to whoever works here, whoever is away included, and to nobody who has left', () => {
    for (const status of ['probation', 'active', 'onLeave', 'suspended'] as const) {
      expect(recipientRefusal({ status }), status).toBeNull();
    }
    expect(said(recipientRefusal({ status: 'exited' }))).toEqual([
      '422 ADMINISTRATION_EMPLOYEE_EXITED',
      'recipientEmployeeId · exited',
    ]);
  });

  it('what its request refuses is told whole, in one answer, and nothing refused is no refusal', () => {
    expect(draftRefusal([])).toBeNull();
    const details = ADMINISTRATION_STOCK_ISSUE_DRAFT_PROBLEMS.map((code, at) => ({
      field: `lines.${String(at)}`,
      code,
      message: '5',
    }));
    const refusal = draftRefusal(details);
    expect(said(refusal)?.[0]).toBe('422 ADMINISTRATION_TRANSITION_BLOCKED');
    expect(refusal?.details).toEqual(details);
  });

  it('a posting is refused of an issue with no line, and with it all that its request refuses', () => {
    const details = ADMINISTRATION_STOCK_ISSUE_POST_PROBLEMS.filter(
      (code) => code !== 'noLines',
    ).map((code, at) => ({ field: `lines.${String(at)}`, code, message: '5' }));
    expect(postingRefusal([{}], [])).toBeNull();
    expect(postingRefusal([{}], details)?.details).toEqual(details);
    const empty = postingRefusal([], details);
    expect(said(empty)?.slice(0, 2)).toEqual([
      '422 ADMINISTRATION_TRANSITION_BLOCKED',
      'lines · noLines',
    ]);
    expect(empty?.details?.slice(1)).toEqual(details);
  });
});

const REQUEST = '64a0000000000000000000f1';
const DEPARTMENT = '64a0000000000000000000d1';
const [PENS, PAPER] = ['64a0000000000000000000a1', '64a0000000000000000000a2'];
const PIECE = '64a0000000000000000000e1';
const names = (ar: string) => ({ ar, en: ar });
const asked = (line: string, over: object = {}) => ({
  _id: id(line),
  itemId: id(`${line.slice(0, 22)}ff`),
  itemCode: 'ITM-00001',
  itemName: names('كما في الطلب'),
  unitId: id(PIECE),
  unitName: names('قطعة'),
  qty: 10,
  issuedQty: 2,
  cancelledQty: 0,
  notes: 'ما كتبه الطالب',
  ...over,
});
const request = (over: object = {}) =>
  ({
    _id: id(REQUEST),
    number: 'MR-2026-000004',
    departmentId: id(DEPARTMENT),
    requester: { employeeCode: 'E-1', jobTitle: null, departmentName: names('الحسابات') },
    lines: [asked(PENS), asked(PAPER, { unitName: undefined })],
    ...over,
  }) as unknown as Parameters<typeof requestFactsOf>[0] & Parameters<typeof linesFrom>[0];

describe('what it keeps of its request', () => {
  it('which one, by its id and its number, and the department it was asked for, and nothing of who asked', () => {
    expect(requestFactsOf(request())).toEqual({
      materialRequestId: id(REQUEST),
      materialRequestNumber: 'MR-2026-000004',
      department: { departmentId: id(DEPARTMENT), departmentName: names('الحسابات') },
    });
    expect(
      requestFactsOf(request({ requester: {} })).department.departmentName,
      'an old copy that has no name',
    ).toBeNull();
  });

  it('is our own fault of one that was approved without a number', () => {
    expect(() => requestFactsOf(request({ number: null }))).toThrow(InternalError);
  });
});

describe('the lines a save stores', () => {
  it('are in the order they were sent, each the request’s line, its item and its unit, with nothing brought back', () => {
    const lines = linesFrom(
      request(),
      [
        { mrLineId: PAPER.toUpperCase(), qty: 1 },
        { mrLineId: PENS, qty: 3, notes: 'الرف 2' },
      ],
      [],
    );
    const copied = (line: string, over: object) => ({
      _id: expect.any(Types.ObjectId) as Types.ObjectId,
      mrLineId: id(line),
      itemId: id(`${line.slice(0, 22)}ff`),
      itemCode: 'ITM-00001',
      itemName: names('كما في الطلب'),
      unitId: id(PIECE),
      unitName: names('قطعة'),
      returnedQty: 0,
      ...over,
    });
    expect(lines).toEqual([
      // What the requester noted stays on the request.
      copied(PAPER, { qty: 1, notes: null, unitName: null }),
      copied(PENS, { qty: 3, notes: 'الرف 2' }),
    ]);
    expect(new Set(lines.map(({ _id }) => String(_id))).size).toBe(2);
  });

  it('keep the id of a line of the request that the draft already had', () => {
    const KEPT = id('64a0000000000000000000aa');
    const lines = linesFrom(
      request(),
      [
        { mrLineId: PAPER, qty: 1 },
        { mrLineId: PENS, qty: 2 },
      ],
      [{ _id: KEPT, mrLineId: id(PENS) }],
    );
    expect(lines.map(({ _id }) => _id.equals(KEPT))).toEqual([false, true]);
  });

  it('are our own fault where the request has no such line: it refuses one first', () => {
    expect(() =>
      linesFrom(request(), [{ mrLineId: '64a0000000000000000000a9', qty: 1 }], []),
    ).toThrow(InternalError);
  });
});

describe('what its posting moves (P6 plan §7.6)', () => {
  const [STORE, ITEM, LINE] = [
    '64a0000000000000000000c0',
    '64a0000000000000000000b1',
    '64a0000000000000000000b2',
  ];
  const line = (mrLineId: string, qty: number) => ({
    _id: id(LINE),
    mrLineId: id(mrLineId),
    itemId: id(ITEM),
    itemCode: 'ITM-00001',
    itemName: names('قلم'),
    unitId: id(PIECE),
    unitName: null,
    qty,
    returnedQty: 0,
    notes: 'الرف 2',
  });

  it('is asked of the request by its own lines, each with what goes out of it', () => {
    expect(goingOut([line(PAPER, 2), line(PENS, 7)])).toEqual([
      { mrLineId: PAPER, qty: 2 },
      { mrLineId: PENS, qty: 7 },
    ]);
    expect(goingOut([])).toEqual([]);
  });

  it('is a leg out of its store for each line, at its place, with neither a reason nor a cost', () => {
    const [first, second, ...more] = issueLegsOf({
      warehouseId: id(STORE),
      lines: [line(PAPER, 2), line(PENS, 7)],
    });
    expect(more).toEqual([]);
    expect(first).toEqual({
      index: 0,
      lineId: id(LINE),
      warehouseId: id(STORE),
      itemId: id(ITEM),
      itemCode: 'ITM-00001',
      unitId: id(PIECE),
      kind: 'issue',
      qty: 2,
      reasonCode: null,
      reason: null,
      unitCostMinor: null,
      currency: null,
    });
    expect(second).toMatchObject({ index: 1, kind: 'issue', qty: 7 });
  });

  it('names the issue by the number that its posting gave it, and one without a number is our own fault', () => {
    expect(issueSourceOf({ _id: id(LINE), number: 'ISS-2027-000001' })).toEqual({
      docType: 'stockIssue',
      docId: id(LINE),
      docNumber: 'ISS-2027-000001',
    });
    expect(() => issueSourceOf({ _id: id(LINE), number: null })).toThrow(InternalError);
  });
});

describe('what comes back of it (P6 plan §4.4, §7.7)', () => {
  const given = (line: string, qty: number, returnedQty: number) => ({
    _id: id(line),
    qty,
    returnedQty,
  });
  const issue = (over: object = {}) => ({
    status: 'posted' as const,
    lines: [given(PENS, 9, 2), given(PAPER, 4, 4)],
    ...over,
  });
  const told = (...lines: [string, number][]) =>
    returningProblems(
      issue(),
      lines.map(([issueLineId, qty]) => ({ issueLineId, qty })),
    ).map(({ field, code, message }) => [field, code, message]);

  it('is what each line gave out, less what came back of it', () => {
    expect(returnableOf(issue())).toEqual(
      new Map([
        [PENS, 7],
        [PAPER, 0],
      ]),
    );
  });

  it('is refused whole of an issue that is not posted, whatever the lines are', () => {
    for (const status of ADMINISTRATION_POSTING_STATUSES) {
      for (const lines of [[], [{ issueLineId: PAPER, qty: 9 }]]) {
        expect(
          returningProblems(issue({ status }), lines).map(({ field, code }) => [field, code]),
          status,
        ).toEqual(
          status === 'posted'
            ? lines.map(() => ['lines.0.qty', 'qtyTooLarge'])
            : [['stockIssueId', 'notPosted']],
        );
      }
    }
  });

  it('is told of every line at once, each at its place and by its own word', () => {
    const STRANGER = '64a0000000000000000000a9';
    expect(told([PENS, 7])).toEqual([]);
    expect(told([PAPER, 1], [STRANGER, 99], [PENS.toUpperCase(), 8], [PENS, 99])).toEqual([
      // What may still come of it, for the screen to say.
      ['lines.0.qty', 'qtyTooLarge', '0'],
      ['lines.1.issueLineId', 'unknownLine', expect.any(String)],
      ['lines.2.qty', 'qtyTooLarge', '7'],
      // Named again, it is not asked its quantity.
      ['lines.3.issueLineId', 'duplicateLine', expect.any(String)],
    ]);
    expect(
      new Set(
        [
          ...returningProblems(issue({ status: 'draft' }), []),
          ...returningProblems(issue(), [
            { issueLineId: STRANGER, qty: 1 },
            { issueLineId: PENS, qty: 99 },
            { issueLineId: PENS, qty: 1 },
          ]),
        ].map(({ code }) => code),
      ),
    ).toEqual(new Set(ADMINISTRATION_STOCK_RETURN_DRAFT_PROBLEMS));
  });

  it('a posted return is named by its number, its Cairo day and whether some of it is damaged; its id to whoever may open it', () => {
    const ref = {
      id: '64a0000000000000000000b9',
      number: 'RTN-2027-000001',
      // Half past midnight in Cairo, of the day after.
      postedAt: new Date('2026-12-31T22:30:00.000Z'),
      branchId: '64a0000000000000000000b1',
      hasDamaged: true,
    };
    const named = { number: 'RTN-2027-000001', day: '2027-01-01', hasDamaged: true };
    expect(returnOf(ref, true)).toEqual({ opens: true, id: ref.id, ...named });
    expect(returnOf(ref, false)).toEqual({ opens: false, id: null, ...named });
  });
});

describe('how whoever reads its request is told of it (P6 plan §4.1)', () => {
  const MONA = '64a0000000000000000000c1';
  const writers = new Map<string, { displayName: LocalizedString }>([
    [MONA, { displayName: { ar: 'منى سمير', en: 'Mona Samir' } }],
  ]);
  const ref = (over: Partial<StockIssueRef> = {}): StockIssueRef =>
    ({
      _id: id('64a0000000000000000000b9'),
      number: null,
      status: 'draft',
      branchId: id('64a0000000000000000000b1'),
      recipientName: 'هالة عادل',
      postedAt: null,
      createdBy: id(MONA),
      // Half past midnight in Cairo, of the day after.
      createdAt: new Date('2026-12-31T22:30:00.000Z'),
      // What the read does not ask for.
      recipientEmployeeId: id('64a0000000000000000000c7'),
      lines: [
        { mrLineId: id(PENS), qty: 3, returnedQty: 2, itemCode: 'ITM-00001' },
        { mrLineId: id(PAPER), qty: 1, returnedQty: 0, itemCode: 'ITM-00002' },
      ],
      ...over,
    }) as unknown as StockIssueRef;
  const draft = {
    number: null,
    status: 'draft',
    writtenBy: { ar: 'منى سمير', en: 'Mona Samir' },
    day: '2027-01-01',
    recipientName: 'هالة عادل',
    lines: [
      { mrLineId: PENS, qty: 3, returnedQty: 2 },
      { mrLineId: PAPER, qty: 1, returnedQty: 0 },
    ],
  };

  it('a draft, by whoever began it and when, for whom, and what of each line; its id to whoever may open it', () => {
    expect(issueOnRequestOf(ref(), writers, true)).toEqual({
      opens: true,
      id: '64a0000000000000000000b9',
      ...draft,
    });
    expect(issueOnRequestOf(ref(), writers, false)).toEqual({ opens: false, id: null, ...draft });
  });

  it('one that was posted, by its number and the day it was posted', () => {
    const posted = ref({
      number: 'ISS-2027-000001',
      status: 'posted',
      postedAt: new Date('2027-01-03T10:00:00.000Z'),
      createdBy: id('64a0000000000000000000c9'),
    });
    expect(issueOnRequestOf(posted, writers, false)).toEqual({
      opens: false,
      id: null,
      ...draft,
      number: 'ISS-2027-000001',
      status: 'posted',
      day: '2027-01-03',
      writtenBy: null,
    });
  });
});

describe('what prints of it (P6 plan §8)', () => {
  it('is a preview of a draft, the paper of record once it is posted, and nothing of a cancelled one', () => {
    expect(
      Object.fromEntries(
        ADMINISTRATION_POSTING_STATUSES.map((status) => [status, printsAs(status)]),
      ),
    ).toEqual({ draft: 'preview', posted: 'record', cancelled: null });
    // The record offers the act where there is something to print, and nowhere else.
    expect(STOCK_ISSUE_ACTS.find(({ key }) => key === 'print')?.from).toEqual(
      ADMINISTRATION_POSTING_STATUSES.filter((status) => printsAs(status) !== null),
    );
  });

  it('refuses the rest as blocked, by the status, in the contract’s word', () => {
    const [word] = ADMINISTRATION_STOCK_DOCUMENT_PRINT_PROBLEMS;
    expect(said(printRefusal())).toEqual([
      '422 ADMINISTRATION_TRANSITION_BLOCKED',
      `status · ${word}`,
    ]);
  });
});

describe('what its record offers (P6 plan §4.4)', () => {
  const KEY = 'administrationStockIssue.create';
  const RETURNS = 'administrationStockReturn.create';
  const offered = (
    status: (typeof ADMINISTRATION_POSTING_STATUSES)[number],
    issuable: boolean | null,
    { holds = [KEY], reaches = true, left = 1 } = {},
  ) =>
    stockIssueActions(
      {
        status,
        lines: [
          { _id: id(PENS), qty: 3, returnedQty: 3 },
          { _id: id(PAPER), qty: 5, returnedQty: 5 - left },
        ],
      },
      issuable,
      { holds: (key) => holds.includes(key), reaches: (key) => reaches && holds.includes(key) },
    ).map(({ key, permission, enabled, reason }) =>
      enabled ? `${key}: ${permission}` : `${key}: ${String(reason)}`,
    );

  it('a draft’s writer edits it and posts it while its request gives out, and lets it go whatever became of that', () => {
    expect(offered('draft', true)).toEqual([`edit: ${KEY}`, `post: ${KEY}`, `cancel: ${KEY}`]);
    const held = ['edit: notIssuable', 'post: notIssuable', `cancel: ${KEY}`];
    expect(offered('draft', false)).toEqual(held);
    expect(offered('draft', null)).toEqual(held);
  });

  it('a key that does not write in its branch says that first, and no key offers nothing', () => {
    expect(offered('draft', false, { reaches: false })).toEqual([
      'edit: outOfReach',
      'post: outOfReach',
      'cancel: outOfReach',
    ]);
    expect(offered('draft', true, { holds: [] })).toEqual([]);
  });

  it('a return of a posted one is offered under the returns’ own key, while something may still come back', () => {
    const returns = { holds: [RETURNS] };
    expect(offered('posted', null, returns)).toEqual([`return: ${RETURNS}`]);
    expect(offered('posted', null, { ...returns, reaches: false })).toEqual(['return: outOfReach']);
    expect(offered('posted', null, { ...returns, left: 0 })).toEqual([]);
    // Whoever writes returns alone is offered nothing of a draft, and of one cancelled nobody is.
    expect(offered('draft', true, returns)).toEqual([]);
    expect(offered('cancelled', null, returns)).toEqual([]);
  });

  it('its paper is offered under its own key while it stands, whatever its request gives out', () => {
    const PAPER_KEY = 'administrationStockIssue.print';
    const prints = { holds: [PAPER_KEY] };
    for (const status of ['draft', 'posted'] as const) {
      expect(offered(status, false, prints), status).toEqual([`print: ${PAPER_KEY}`]);
      expect(offered(status, null, { ...prints, reaches: false }), status).toEqual([
        'print: outOfReach',
      ]);
    }
    expect(offered('cancelled', null, prints)).toEqual([]);
  });

  it('once it is posted its writer files the signed copy, whether or not anything may still come back; a cancelled one offers nothing, and no reason is outside the contract’s', () => {
    for (const left of [0, 1]) {
      expect(offered('posted', null, { left })).toEqual([`signedCopy: ${KEY}`]);
    }
    expect(offered('posted', null, { reaches: false })).toEqual(['signedCopy: outOfReach']);
    expect(offered('cancelled', null)).toEqual([]);
    expect(ADMINISTRATION_STOCK_DOCUMENT_ACTION_REASONS).toEqual(
      expect.arrayContaining(['outOfReach', 'notIssuable']),
    );
  });
});
