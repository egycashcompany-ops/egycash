// An RFQ's pure rules (P3 plan §4.2, §4.4, §12.1): what stops its creator, each source problem and
// every one of them at once, the retired items and suppliers (P3.2); what an issue, a close, a
// cancel and a print are refused for, one case per code and every failed rule at once (P3.3); the
// award's rules (P3.6) — each code, a band at, below and above its limit, the reasons it asks and what
// it stores, at the largest amounts too; and what the record offers a reader at each status.
import {
  ADMINISTRATION_RFQ_AWARD_PROBLEMS,
  ADMINISTRATION_RFQ_STATUSES,
  ErrorCodes,
  type AdministrationRfqStatus,
  type AwardAdministrationRfq,
} from '@ecms/contracts';
import { Types } from 'mongoose';
import { describe, expect, it } from 'vitest';
import { type AppError } from '../../../../shared/errors';
import type { ComparedOffer, ComparedQuotation } from './rfq-comparison';
import {
  biddingDue,
  cancelReasonRefusal,
  closeRefusal,
  creatorRefusal,
  inactiveReferencesRefusal,
  invalidTransition,
  issueRefusal,
  judgeAward,
  printRefusal,
  rfqActions,
  sourcesRefusal,
  stillToBuy,
  type SourceFacts,
} from './rfq-rules';

const ITEM = '64a0000000000000000000c1';
const OTHER_ITEM = '64a0000000000000000000c2';

const answer = (refusal: AppError | null) =>
  refusal === null
    ? null
    : {
        code: refusal.code,
        status: refusal.httpStatus,
        details: refusal.details?.map((detail) => `${detail.field ?? ''}:${detail.code}`),
      };

describe('who may draft an RFQ (P3 plan §4.2)', () => {
  it.each(['noEmployee', 'unplaced', 'placementMismatch'] as const)(
    '%s: 422 TRANSITION_BLOCKED on the requester, as a purchase request answers',
    (problem) => {
      expect(answer(creatorRefusal(problem))).toEqual({
        code: ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED,
        status: 422,
        details: [`requester:${problem}`],
      });
    },
  );

  it('an employee who has left: 422 ADMINISTRATION_EMPLOYEE_EXITED, requester · exited', () => {
    expect(answer(creatorRefusal('exited'))).toEqual({
      code: ErrorCodes.ADMINISTRATION_EMPLOYEE_EXITED,
      status: 422,
      details: ['requester:exited'],
    });
  });
});

describe('the sources of a line (P3 plan §4.4)', () => {
  let named = 0;
  const source = (
    over: Partial<{
      key: string;
      qty: number;
      itemId: string;
      left: number;
      buyable: boolean;
    }> = {},
  ): SourceFacts => {
    named += 1;
    return {
      key: over.key ?? `request:line-${String(named)}`,
      qty: over.qty ?? 1,
      found: {
        number: 'PR-2026-000001',
        itemId: over.itemId ?? ITEM,
        unitId: '64a0000000000000000000d1',
        sourceableQty: over.left ?? 5,
        sourceable: over.buyable ?? true,
        approvedAt: new Date('2026-12-01T08:00:00.000Z'),
        requesterName: 'مقدم طلب تجريبي',
        branchName: { ar: 'فرع القاهرة', en: 'Cairo branch' },
      },
    };
  };
  const missing = (key = 'request:nowhere'): SourceFacts => ({ key, qty: 1, found: null });
  const refused = (lines: SourceFacts[][]) => answer(sourcesRefusal(lines))?.details ?? null;

  it('takes lines still to buy, up to all that is left of each, one item to a line', () => {
    expect(sourcesRefusal([])).toBeNull();
    expect(
      sourcesRefusal([
        [source({ qty: 5, left: 5 }), source({ qty: 1 })],
        [source({ itemId: OTHER_ITEM })],
      ]),
    ).toBeNull();
  });

  it('notSourceable: a line the caller does not reach, or one no longer to buy', () => {
    expect(answer(sourcesRefusal([[missing()]]))).toEqual({
      code: ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED,
      status: 422,
      details: ['lines.0.sources.0:notSourceable'],
    });
    // Nothing is left of it, so its quantity is not a second problem.
    expect(refused([[source({ buyable: false, qty: 9, left: 0 })]])).toEqual([
      'lines.0.sources.0:notSourceable',
    ]);
  });

  it('qtyTooLarge: more than is still to buy, on the quantity', () => {
    expect(refused([[source({ qty: 6, left: 5 })]])).toEqual(['lines.0.sources.0.qty:qtyTooLarge']);
  });

  it('duplicateSource: one line cited twice, in one RFQ line or in two, named at its second place', () => {
    expect(refused([[source({ key: 'a' }), source({ key: 'a' })]])).toEqual([
      'lines.0.sources.1:duplicateSource',
    ]);
    expect(refused([[source({ key: 'a' })], [source(), source({ key: 'a' })]])).toEqual([
      'lines.1.sources.1:duplicateSource',
    ]);
  });

  it('mixedItems: two items in one RFQ line, on its sources; a source not found has no item to mix', () => {
    expect(refused([[source(), source({ itemId: OTHER_ITEM })]])).toEqual([
      'lines.0.sources:mixedItems',
    ]);
    expect(refused([[source(), missing()]])).toEqual(['lines.0.sources.1:notSourceable']);
  });

  it('reports every failed rule at once, by line and source', () => {
    expect(
      refused([
        [source({ key: 'a', qty: 9 }), source({ itemId: OTHER_ITEM })],
        [missing('b'), source({ key: 'a' })],
      ]),
    ).toEqual([
      'lines.0.sources.0.qty:qtyTooLarge',
      'lines.0.sources:mixedItems',
      'lines.1.sources.0:notSourceable',
      'lines.1.sources.1:duplicateSource',
    ]);
  });

  it('come to what is still to buy of them all, a request no longer approved counting nothing (P4.4)', () => {
    expect(stillToBuy([])).toBe(0);
    expect(
      stillToBuy([source({ left: 4 }), source({ left: 3 }), source({ left: 5, buyable: false })]),
    ).toBe(7);
    expect(stillToBuy([{ key: 'gone', qty: 5, found: null }])).toBe(0);
  });
});

describe('what an issue is refused for (P3 plan §4.4)', () => {
  const NOW = new Date('2026-12-22T10:00:00.000Z');
  const LATER = new Date('2026-12-22T10:00:00.001Z');
  const cited = (over: Partial<SourceFacts> = {}): SourceFacts => ({
    key: 'request:line',
    qty: 2,
    found: {
      number: 'PR-2026-000001',
      itemId: ITEM,
      unitId: '64a0000000000000000000d1',
      sourceableQty: 5,
      sourceable: true,
      approvedAt: new Date('2026-12-01T08:00:00.000Z'),
      requesterName: 'مقدم طلب تجريبي',
      branchName: { ar: 'فرع القاهرة', en: 'Cairo branch' },
    },
    ...over,
  });
  const complete = {
    lines: [[cited()]],
    supplierCount: 1,
    subject: 'ورق تصوير',
    responseDueAt: LATER,
  };
  const refused = (over: Partial<Parameters<typeof issueRefusal>[0]>) =>
    answer(issueRefusal({ ...complete, ...over }, NOW));

  it('a complete draft, its lines still to buy and its response time a moment away, is issued', () => {
    expect(issueRefusal(complete, NOW)).toBeNull();
  });

  it.each<[string, Partial<Parameters<typeof issueRefusal>[0]>, string]>([
    ['no line', { lines: [] }, 'lines:noLines'],
    ['no supplier', { supplierCount: 0 }, 'supplierIds:noSuppliers'],
    ['no subject', { subject: null }, 'subject:missing'],
    ['no response time', { responseDueAt: null }, 'responseDueAt:missing'],
    // The instant itself is not to come: an offer would already be late.
    ['a response time that is now', { responseDueAt: NOW }, 'responseDueAt:notFuture'],
    [
      'a line no longer to buy',
      { lines: [[cited({ found: null })]] },
      'lines.0.sources.0:notSourceable',
    ],
    [
      'more than is still to buy',
      { lines: [[cited({ qty: 6 })]] },
      'lines.0.sources.0.qty:qtyTooLarge',
    ],
  ])('%s: 422 TRANSITION_BLOCKED, %s → %s', (_name, over, detail) => {
    expect(refused(over)).toEqual({
      code: ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED,
      status: 422,
      details: [detail],
    });
  });

  it('says every one of them at once, what the draft lacks first', () => {
    expect(
      refused({
        lines: [[cited()], [cited({ key: 'request:gone', found: null })]],
        supplierCount: 0,
        subject: null,
        responseDueAt: new Date('2026-12-21T10:00:00.000Z'),
      })?.details,
    ).toEqual([
      'supplierIds:noSuppliers',
      'subject:missing',
      'responseDueAt:notFuture',
      'lines.1.sources.0:notSourceable',
    ]);
    expect(
      refused({ lines: [], supplierCount: 0, subject: null, responseDueAt: null })?.details,
    ).toEqual([
      'lines:noLines',
      'supplierIds:noSuppliers',
      'subject:missing',
      'responseDueAt:missing',
    ]);
  });
});

describe('when bidding may close (RF3)', () => {
  const responseDueAt = new Date('2026-12-22T10:00:00.000Z');
  const before = new Date('2026-12-22T09:59:59.999Z');

  it('from the response time itself, and not a moment before it: responseDueAt · notReached', () => {
    expect(closeRefusal({ responseDueAt }, responseDueAt)).toBeNull();
    expect(answer(closeRefusal({ responseDueAt }, before))).toEqual({
      code: ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED,
      status: 422,
      details: ['responseDueAt:notReached'],
    });
    expect([
      biddingDue({ responseDueAt }, responseDueAt),
      biddingDue({ responseDueAt }, before),
    ]).toEqual([true, false]);
    expect(biddingDue({ responseDueAt: null }, responseDueAt)).toBe(false);
  });
});

describe('what an award is refused for, and what it stores (P3 plan §7.5)', () => {
  const PAPER = new Types.ObjectId();
  const TONER = new Types.ObjectId();
  const LIMIT = 1_000_00;
  const bands = [
    { upToMinor: LIMIT, minimumQuotations: 1 },
    { upToMinor: null, minimumQuotations: 2 },
  ];

  /** A quotation in hand and valid, unless the case says otherwise. */
  const compared = (over: Partial<Omit<ComparedQuotation, 'quotation'>> = {}) => {
    const flags = {
      expired: false,
      fileUnavailable: false,
      fileBlocked: false,
      supplierInactive: false,
      ...over,
    };
    return {
      quotation: {
        _id: new Types.ObjectId(),
        supplierId: new Types.ObjectId(),
        status: 'received',
      },
      ...flags,
      valid: !Object.values(flags).includes(true),
    } as unknown as ComparedQuotation;
  };
  const offer = (by: ComparedQuotation, lineTotalMinor: number, lowest: boolean): ComparedOffer =>
    ({
      by,
      offer: { _id: new Types.ObjectId(), lineTotalMinor },
      partial: false,
      lowest,
      awarded: false,
    }) as unknown as ComparedOffer;
  const cited = (sourceable = true): SourceFacts => ({
    key: 'request:line',
    qty: 2,
    found: {
      number: 'PR-2026-000001',
      itemId: ITEM,
      unitId: '64a0000000000000000000d1',
      sourceableQty: 5,
      sourceable,
      approvedAt: new Date('2026-12-01T08:00:00.000Z'),
      requesterName: 'مقدم طلب تجريبي',
      branchName: { ar: 'فرع القاهرة', en: 'Cairo branch' },
    },
  });

  /** Two lines and two quotations: the first is the lowest for both, the second offers one. */
  const facts = (
    over: {
      cheap?: ComparedQuotation;
      dear?: ComparedQuotation;
      totals?: [cheapPaper: number, dearPaper: number, cheapToner: number];
      sources?: SourceFacts[][];
    } = {},
  ) => {
    const cheap = over.cheap ?? compared();
    const dear = over.dear ?? compared();
    const [cheapPaper, dearPaper, cheapToner] = over.totals ?? [100_00, 200_00, 300_00];
    const paper = [offer(cheap, cheapPaper, !cheap.expired), offer(dear, dearPaper, cheap.expired)];
    const lines = [
      { line: { _id: PAPER }, offers: paper },
      { line: { _id: TONER }, offers: [offer(cheap, cheapToner, !cheap.expired)] },
    ] as unknown as Parameters<typeof judgeAward>[1]['comparison']['lines'];
    return {
      comparison: { quotations: [cheap, dear], lines },
      sources: over.sources ?? [[cited()], [cited()]],
      bands,
    };
  };
  type Facts = ReturnType<typeof facts>;
  const idOf = (given: Facts, at: 0 | 1): string =>
    String(given.comparison.quotations[at]?.quotation._id);
  const choice = (line: Types.ObjectId, quotationId: string, justification?: string) => ({
    lineId: String(line),
    quotationId,
    ...(justification === undefined ? {} : { justification }),
  });
  const judged = (
    selections: AwardAdministrationRfq['selections'],
    given: Facts,
    shortfallReason?: string,
  ) => {
    const reason = shortfallReason === undefined ? {} : { shortfallReason };
    return judgeAward({ version: 1, selections, ...reason }, given);
  };
  const refused = (...args: Parameters<typeof judged>) => answer(judged(...args).refusal);
  const details = (...args: Parameters<typeof judged>) => refused(...args)?.details ?? null;

  it('stores each line’s offer whole, the total, the minimum it met and the valid quotations', () => {
    const given = facts();
    const [cheap, dear] = given.comparison.quotations;
    const [paper, toner] = given.comparison.lines;
    const { refusal, award } = judged(
      [choice(TONER, idOf(given, 0)), choice(PAPER, idOf(given, 1), 'مدة توريد أقصر')],
      given,
    );
    expect(refusal).toBeNull();
    expect(award).toEqual({
      awards: [
        {
          rfqLineId: TONER,
          quotationId: cheap?.quotation._id,
          quotationLineId: toner?.offers[0]?.offer._id,
          supplierId: cheap?.quotation.supplierId,
          justification: null,
        },
        {
          rfqLineId: PAPER,
          quotationId: dear?.quotation._id,
          quotationLineId: paper?.offers[1]?.offer._id,
          supplierId: dear?.quotation.supplierId,
          justification: 'مدة توريد أقصر',
        },
      ],
      awardedTotalMinor: 500_00,
      currency: 'EGP',
      requiredQuotations: 1,
      validQuotationIds: [cheap?.quotation._id, dear?.quotation._id],
      invalidQuotations: [],
      shortfallReason: null,
    });
  });

  it('stores why each quotation that did not count did not, every reason that held (P3 plan §7.6)', () => {
    const dear = compared({ supplierInactive: true, fileBlocked: true });
    const given = facts({ dear });
    const { award } = judged([choice(PAPER, idOf(given, 0))], given);
    expect(award).toMatchObject({
      validQuotationIds: [given.comparison.quotations[0]?.quotation._id],
      // The comparison's order, whatever order they were found in.
      invalidQuotations: [
        { quotationId: dear.quotation._id, reasons: ['fileBlocked', 'supplierInactive'] },
      ],
    });
  });

  it('one line may be awarded and the other left to nobody (OD-24 A); a reason not needed is kept as given', () => {
    const given = facts();
    const { award } = judged([choice(PAPER, idOf(given, 0), 'الأفضل')], given, 'لا حاجة إليه');
    expect(award).toMatchObject({
      awards: [{ rfqLineId: PAPER, justification: 'الأفضل' }],
      awardedTotalMinor: 100_00,
      shortfallReason: 'لا حاجة إليه',
    });
  });

  it('empty: no line chosen is 422 TRANSITION_BLOCKED, and the one thing said', () => {
    // No quotation is valid either, but nothing chosen has no total to ask a reason for.
    const [cheap, dear] = [compared({ expired: true }), compared({ expired: true })];
    expect(refused([], facts({ cheap, dear }))).toEqual({
      code: ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED,
      status: 422,
      details: ['selections:empty'],
    });
  });

  it('unknownLine and duplicateLine: a line of another RFQ, and one chosen twice, named at its second place', () => {
    const given = facts();
    const cheap = idOf(given, 0);
    expect(details([choice(new Types.ObjectId(), cheap)], given)).toEqual([
      'selections.0.lineId:unknownLine',
    ]);
    // Of another quotation, and not the lowest: the repeated line is what is wrong with it.
    expect(details([choice(PAPER, cheap), choice(PAPER, idOf(given, 1))], given)).toEqual([
      'selections.1.lineId:duplicateLine',
    ]);
  });

  it('notSourceable: a source since ordered, cancelled or out of sight; a line not chosen is not asked', () => {
    const gone: SourceFacts = { key: 'request:gone', qty: 2, found: null };
    for (const source of [cited(false), gone]) {
      const given = facts({ sources: [[cited(), source], [cited()]] });
      expect(details([choice(PAPER, idOf(given, 0))], given)).toEqual([
        'selections.0.lineId:notSourceable',
      ]);
      expect(details([choice(TONER, idOf(given, 0))], given)).toBeNull();
    }
    // Less left than the RFQ asks for is the order's to judge (P4), not the award's.
    const short = { ...cited(), qty: 9 };
    const given = facts({ sources: [[short], [cited()]] });
    expect(details([choice(PAPER, idOf(given, 0))], given)).toBeNull();
  });

  it('notReceived: a quotation of another RFQ, or one no longer in hand', () => {
    const given = facts();
    expect(details([choice(PAPER, String(new Types.ObjectId()))], given)).toEqual([
      'selections.0.quotationId:notReceived',
    ]);
    const settled = compared();
    const moved = facts({
      cheap: { ...settled, quotation: { ...settled.quotation, status: 'notSelected' } },
    });
    expect(details([choice(PAPER, idOf(moved, 0))], moved)).toEqual([
      'selections.0.quotationId:notReceived',
    ]);
  });

  it('noOffer: a quotation that says nothing of the line', () => {
    const given = facts();
    expect(details([choice(TONER, idOf(given, 1))], given)).toEqual([
      'selections.0.quotationId:noOffer',
    ]);
  });

  it.each([
    ['expired', 'expired'],
    ['fileUnavailable', 'fileUnavailable'],
    ['fileBlocked', 'fileBlocked'],
    ['supplierInactive', 'supplierInactive'],
  ] as const)('%s: an offer that is not valid is not chosen', (flag, code) => {
    const given = facts({ cheap: compared({ [flag]: true }) });
    expect(details([choice(PAPER, idOf(given, 0))], given)).toEqual([
      `selections.0.quotationId:${code}`,
    ]);
  });

  it('justification · required: any offer but the lowest, and one of several lowest needs none', () => {
    const given = facts();
    expect(details([choice(PAPER, idOf(given, 1))], given)).toEqual([
      'selections.0.justification:required',
    ]);
    // The lowest may not be chosen, and the price is still the one to beat.
    const blocked = facts({ cheap: compared({ fileBlocked: true }) });
    expect(details([choice(PAPER, idOf(blocked, 1))], blocked)).toEqual([
      'selections.0.justification:required',
    ]);
    const tied = facts();
    for (const one of tied.comparison.lines[0]?.offers ?? []) one.lowest = true;
    expect(details([choice(PAPER, idOf(tied, 1))], tied)).toBeNull();
  });

  it('shortfallReason · required: fewer valid quotations than the band of the total asks, and only then', () => {
    const one = (total: number) =>
      facts({ dear: compared({ supplierInactive: true }), totals: [total, 1, 1] });
    const at = one(LIMIT);
    const above = one(LIMIT + 1);
    expect(details([choice(PAPER, idOf(at, 0))], at), 'the limit is inside its band').toBeNull();
    expect(details([choice(PAPER, idOf(above, 0))], above)).toEqual(['shortfallReason:required']);
    expect(judged([choice(PAPER, idOf(above, 0))], above, 'مورد وحيد').award).toMatchObject({
      awardedTotalMinor: LIMIT + 1,
      requiredQuotations: 2,
      shortfallReason: 'مورد وحيد',
      validQuotationIds: [above.comparison.quotations[0]?.quotation._id],
    });
    // The total is the chosen lines' together: neither alone reaches the second band.
    const both = facts({
      dear: compared({ supplierInactive: true }),
      totals: [LIMIT - 1, 1, 2],
    });
    const chosen = [choice(PAPER, idOf(both, 0)), choice(TONER, idOf(both, 0))];
    expect(details(chosen, both)).toEqual(['shortfallReason:required']);
    expect(details(chosen.slice(0, 1), both)).toBeNull();
  });

  it('asks no reason for a total it cannot know: not until each choice names an offer', () => {
    const given = facts({
      dear: compared({ supplierInactive: true }),
      totals: [LIMIT + 1, 1, LIMIT + 1],
    });
    expect(details([choice(PAPER, idOf(given, 0)), choice(TONER, idOf(given, 1))], given)).toEqual([
      'selections.1.quotationId:supplierInactive',
      'selections.1.quotationId:noOffer',
    ]);
  });

  it('says every failed rule at once, by choice, in the contract’s words', () => {
    const given = facts({
      dear: compared({ expired: true, supplierInactive: true }),
      totals: [LIMIT + 1, 1, LIMIT + 1],
      sources: [[cited(false)], [cited()]],
    });
    const said = details(
      [choice(PAPER, idOf(given, 1)), choice(TONER, idOf(given, 0)), choice(TONER, 'f'.repeat(24))],
      given,
    );
    expect(said).toEqual([
      'selections.0.lineId:notSourceable',
      'selections.0.quotationId:expired',
      'selections.0.quotationId:supplierInactive',
      'selections.2.lineId:duplicateLine',
      'selections.2.quotationId:notReceived',
    ]);
    for (const detail of said ?? []) {
      expect(ADMINISTRATION_RFQ_AWARD_PROBLEMS).toContain(detail.split(':')[1]);
    }
    // Each choice names an offer, so the total is known and its reason is asked beside the rest.
    expect(details([choice(PAPER, idOf(given, 1)), choice(TONER, idOf(given, 0))], given)).toEqual([
      'selections.0.lineId:notSourceable',
      'selections.0.quotationId:expired',
      'selections.0.quotationId:supplierInactive',
      'shortfallReason:required',
    ]);
  });

  it('adds up the largest amounts a quotation can say to the piaster', () => {
    const LARGEST = 1e14;
    const given = facts({ totals: [LARGEST - 1, LARGEST, LARGEST] });
    const { award } = judged([choice(PAPER, idOf(given, 0)), choice(TONER, idOf(given, 0))], given);
    expect(award).toMatchObject({ awardedTotalMinor: 199_999_999_999_999, requiredQuotations: 2 });
  });
});

describe('when a cancel needs its reason (RF5 to RF7)', () => {
  it.each<[AdministrationRfqStatus, boolean]>([
    ['draft', false],
    ['issued', true],
    ['evaluating', true],
  ])('%s: %s', (status, needed) => {
    expect(cancelReasonRefusal(status, 'ألغي الاحتياج')).toBeNull();
    expect(answer(cancelReasonRefusal(status, undefined))).toEqual(
      needed
        ? {
            code: ErrorCodes.ADMINISTRATION_REASON_REQUIRED,
            status: 422,
            details: ['reason:required'],
          }
        : null,
    );
  });
});

describe('a paper that does not print', () => {
  it.each([
    ['notAvailable', 'kind:notAvailable'],
    ['notInvited', 'supplierId:notInvited'],
  ] as const)('%s: 422 TRANSITION_BLOCKED, %s', (code, detail) => {
    expect(answer(printRefusal(code))).toEqual({
      code: ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED,
      status: 422,
      details: [detail],
    });
  });
});

describe('retired items and suppliers', () => {
  it('names each by its index in its list: 422 REFERENCE_INACTIVE, the lines first', () => {
    expect(inactiveReferencesRefusal({ lines: [], suppliers: [] })).toBeNull();
    expect(answer(inactiveReferencesRefusal({ lines: [1], suppliers: [0, 2] }))).toEqual({
      code: ErrorCodes.ADMINISTRATION_REFERENCE_INACTIVE,
      status: 422,
      details: ['lines.1.itemId:inactive', 'supplierIds.0:inactive', 'supplierIds.2:inactive'],
    });
  });
});

describe('a status that does not allow the act', () => {
  it('422 INVALID_TRANSITION, status · the status', () => {
    expect(answer(invalidTransition('cancelled'))).toEqual({
      code: ErrorCodes.ADMINISTRATION_INVALID_TRANSITION,
      status: 422,
      details: ['status:cancelled'],
    });
  });
});

describe('what the record offers its reader (P3 plan §4.4)', () => {
  const EDIT = 'administrationRfq.edit';
  const CREATE = 'administrationRfq.create';
  const AWARD = 'administrationRfq.award';
  const offered = (
    status: AdministrationRfqStatus,
    over: Partial<{ due: boolean; holds: string[]; reaches: string[] }> = {},
  ) =>
    rfqActions({
      status,
      due: over.due ?? true,
      holds: (key) => (over.holds ?? [EDIT, CREATE]).includes(key),
      reaches: (key) => (over.reaches ?? [EDIT, CREATE]).includes(key),
    });
  const said = (...args: Parameters<typeof offered>): string[] =>
    offered(...args).map((a) => `${a.key}:${a.enabled ? 'on' : (a.reason ?? '')}`);

  it('a draft offers its edit, its issue under the create key, and its cancel', () => {
    expect(offered('draft')).toEqual([
      { key: 'edit', permission: EDIT, enabled: true, reason: null },
      { key: 'issue', permission: CREATE, enabled: true, reason: null },
      { key: 'cancel', permission: EDIT, enabled: true, reason: null },
    ]);
  });

  it('an issued RFQ offers a quotation’s recording until bidding closes, its close, disabled with beforeDue until the response time, and its cancel', () => {
    expect(said('issued', { due: false })).toEqual([
      'recordQuotation:on',
      'closeBidding:beforeDue',
      'cancel:on',
    ]);
    // A late quotation is recorded all the same: the close is what ends the bidding, not the clock.
    expect(said('issued')).toEqual(['recordQuotation:on', 'closeBidding:on', 'cancel:on']);
    expect(said('evaluating')).toEqual(['cancel:on']);
  });

  it('a holder whose key does not write to the branch sees each act disabled with outOfReach', () => {
    expect(said('draft', { reaches: [] })).toEqual([
      'edit:outOfReach',
      'issue:outOfReach',
      'cancel:outOfReach',
    ]);
    // Each act asks its own key; the reach is said before the clock.
    expect(said('draft', { reaches: [CREATE] })).toEqual([
      'edit:outOfReach',
      'issue:on',
      'cancel:outOfReach',
    ]);
    expect(said('issued', { due: false, reaches: [] })).toEqual([
      'recordQuotation:outOfReach',
      'closeBidding:outOfReach',
      'cancel:outOfReach',
    ]);
  });

  it('the award and the signed copy are the award key’s: a buyer without it sees neither (P3.6)', () => {
    const awarder = { holds: [EDIT, CREATE, AWARD], reaches: [EDIT, CREATE, AWARD] };
    expect(said('evaluating', awarder)).toEqual(['award:on', 'cancel:on']);
    expect(said('awarded', awarder)).toEqual(['signedCopy:on']);
    expect(offered('awarded', awarder)).toEqual([
      { key: 'signedCopy', permission: AWARD, enabled: true, reason: null },
    ]);
    expect(said('evaluating', { holds: [AWARD], reaches: [] })).toEqual(['award:outOfReach']);
    expect(said('cancelled', awarder)).toEqual([]);
  });

  it('offers each act to a holder of its key alone, and nothing of an RFQ that ended', () => {
    expect(said('draft', { holds: [] })).toEqual([]);
    expect(said('draft', { holds: [CREATE] })).toEqual(['issue:on']);
    expect(said('draft', { holds: [EDIT] })).toEqual(['edit:on', 'cancel:on']);
    const ended: AdministrationRfqStatus[] = ['awarded', 'cancelled'];
    expect(ADMINISTRATION_RFQ_STATUSES).toEqual(expect.arrayContaining(ended));
    for (const status of ended) expect(offered(status), status).toEqual([]);
  });
});
