// How the RFQ screens read a request for quotation (P3 plan §7, §9.4): a pill for every status, the
// word of an RFQ with no number, the acts drawn — the server's, of those these screens can run —
// when a cancel asks its reason, what holds a create back, and when an open record reads itself
// again for a response time that no signal announces. And the quotations, their comparison and the
// award (P3.W2): who has quoted, what an offer is marked with, which one a line starts from, the band
// an award falls in, what each choice asks for, the body an award sends, and what is left of the choices
// once the offers are read again.
import { describe, expect, it } from 'vitest';
import {
  ADMINISTRATION_MAX_DOCUMENT_LINES,
  ADMINISTRATION_QUOTATION_STATUSES,
  ADMINISTRATION_RFQ_ACTIONS,
  ADMINISTRATION_RFQ_MAX_SOURCES,
  ADMINISTRATION_RFQ_STATUSES,
  AwardAdministrationRfqSchema,
} from '@ecms/contracts';
import { act } from '../purchase-request-fixtures';
import {
  comparedQuotation,
  comparisonLine,
  mixedComparison,
  quotation,
  quotationFile,
  quotationSupplier,
  rfqComparison,
  rfqDetail,
  rfqDraft,
  rfqOffer,
  secondSupplier,
} from '../rfq-fixtures';
import {
  OFFER_MARKS,
  OFFER_MARK_TONE,
  QUOTATION_STATUS_TONE,
  RFQ_RECORD_ACTS,
  RFQ_STATUS_TONE,
  awardBody,
  awardedTotalOf,
  bandOf,
  branchHoldsBackCreate,
  chosenOffer,
  defaultPick,
  dueCameUnread,
  dueRecheckDelay,
  invalidReasons,
  minimumsDiffer,
  needsJustification,
  needsShortfall,
  offerMarks,
  offersChanged,
  openingChoices,
  pickLost,
  quotationCounts,
  quotedSuppliers,
  rebaseChoices,
  rfqActs,
  rfqNeedsReason,
  rfqUnnumberedKey,
  scanAnswered,
  singleValid,
  smallestMinimum,
  tooManySources,
} from './rfq-view';

const CREATE = 'administrationRfq.create';
const EDIT = 'administrationRfq.edit';

describe('words and tones', () => {
  it('gives every status its pill, green for an award alone', () => {
    expect(Object.keys(RFQ_STATUS_TONE).sort()).toEqual([...ADMINISTRATION_RFQ_STATUSES].sort());
    expect(
      ADMINISTRATION_RFQ_STATUSES.filter((status) => RFQ_STATUS_TONE[status] === 'success'),
    ).toEqual(['awarded']);
    // What waits for prices and what is being compared are told apart.
    expect(RFQ_STATUS_TONE.issued).not.toBe(RFQ_STATUS_TONE.evaluating);
  });

  it('calls an RFQ with no number a draft while it is one, and numberless once cancelled as one', () => {
    expect(rfqUnnumberedKey('draft')).toBe('administration.rfqs.unnumbered');
    expect(rfqUnnumberedKey('cancelled')).toBe('administration.rfqs.noNumber');
  });

  it('asks a cancel’s reason from the issue on, by the status alone', () => {
    expect(ADMINISTRATION_RFQ_STATUSES.filter(rfqNeedsReason)).toEqual(['issued', 'evaluating']);
  });
});

describe('the record’s acts, from the server’s list alone', () => {
  it('draws what is listed, in its own order, each with its reason', () => {
    const acts = rfqActs(
      rfqDraft({
        availableActions: [act('cancel', EDIT), act('issue', CREATE), act('edit', EDIT)],
      }),
    );
    expect(acts.map((one) => one.key)).toEqual(['edit', 'issue', 'cancel']);
    const [close] = rfqActs(
      rfqDetail({ availableActions: [act('closeBidding', EDIT, 'beforeDue')] }),
    );
    expect(close).toMatchObject({ enabled: false, reason: 'beforeDue' });
    expect(rfqActs(rfqDetail({ availableActions: [] }))).toEqual([]);
  });

  it('draws a button for every act but the signed copy’s, which its own card runs', () => {
    // The signed copy's card runs that act; every other one the server lists has a button here, the
    // award (P3.W2) before the cancel.
    const listed = [
      act('cancel', EDIT),
      act('award', EDIT),
      act('closeBidding', EDIT),
      act('signedCopy', EDIT),
      act('recordQuotation', EDIT),
    ];
    expect(rfqActs(rfqDetail({ availableActions: listed })).map((one) => one.key)).toEqual([
      'recordQuotation',
      'closeBidding',
      'award',
      'cancel',
    ]);
    expect(ADMINISTRATION_RFQ_ACTIONS.filter((key) => key !== 'signedCopy')).toEqual(
      RFQ_RECORD_ACTS,
    );
  });
});

describe('what holds a create back', () => {
  it('is another branch than the account’s own, chosen in the top bar', () => {
    expect(branchHoldsBackCreate('b-2', 'b-1')).toBe(true);
    expect(branchHoldsBackCreate('b-1', 'b-1')).toBe(false);
    expect(branchHoldsBackCreate(null, 'b-1')).toBe(false);
    // An account with no home branch: the server answers it.
    expect(branchHoldsBackCreate('b-2', null)).toBe(false);
  });

  it('is more lines than one RFQ takes', () => {
    expect(tooManySources(ADMINISTRATION_RFQ_MAX_SOURCES)).toBe(false);
    expect(tooManySources(ADMINISTRATION_RFQ_MAX_SOURCES + 1)).toBe(true);
    // Every line has a source, so this one bound also keeps the lines within a document's.
    expect(ADMINISTRATION_RFQ_MAX_SOURCES).toBeLessThanOrEqual(ADMINISTRATION_MAX_DOCUMENT_LINES);
  });
});

describe('an open record and the response time', () => {
  const DUE = Date.parse('2026-12-20T10:00:00.000Z');
  const MINUTE = 60_000;
  const waiting = rfqDetail({ availableActions: [act('closeBidding', EDIT, 'beforeDue')] });

  it('waits for it, and asks no more often than each minute nor less than each hour', () => {
    expect(dueRecheckDelay(waiting, DUE - 10 * MINUTE)).toBe(10 * MINUTE);
    expect(dueRecheckDelay(waiting, DUE - 48 * 60 * MINUTE)).toBe(60 * MINUTE);
    expect(dueRecheckDelay(waiting, DUE - 1000)).toBe(MINUTE);
    // The reader's clock runs ahead: the act is still held back, so it is asked again, not at once.
    expect(dueRecheckDelay(waiting, DUE + 5 * MINUTE)).toBe(MINUTE);
  });

  it('asks nothing once the act is enabled, held back by something else, or gone', () => {
    const now = DUE - 10 * MINUTE;
    for (const rfq of [
      undefined,
      rfqDetail({ availableActions: [act('closeBidding', EDIT)] }),
      rfqDetail({ availableActions: [act('closeBidding', EDIT, 'outOfReach')] }),
      rfqDetail({ availableActions: [act('cancel', EDIT)] }),
      rfqDetail({
        availableActions: [act('closeBidding', EDIT, 'beforeDue')],
        responseDueAt: null,
      }),
    ]) {
      expect(dueRecheckDelay(rfq, now)).toBe(false);
      expect(dueCameUnread(rfq, DUE + MINUTE)).toBe(false);
    }
  });

  it('knows that it came while the tab was hidden', () => {
    expect(dueCameUnread(waiting, DUE - 1)).toBe(false);
    expect(dueCameUnread(waiting, DUE)).toBe(true);
  });
});

describe('the quotations of an RFQ (P3.W2)', () => {
  it('gives every status its pill, green for the one the award chose', () => {
    expect(Object.keys(QUOTATION_STATUS_TONE).sort()).toEqual(
      [...ADMINISTRATION_QUOTATION_STATUSES].sort(),
    );
    expect(
      ADMINISTRATION_QUOTATION_STATUSES.filter(
        (status) => QUOTATION_STATUS_TONE[status] === 'success',
      ),
    ).toEqual(['selected']);
  });

  it('counts the withdrawn apart, and frees their supplier for another quotation', () => {
    const list = [
      quotation(),
      quotation({
        id: 'q-2',
        status: 'withdrawn',
        supplier: quotationSupplier(secondSupplier),
      }),
      quotation({
        id: 'q-3',
        status: 'notSelected',
        supplier: quotationSupplier({ ...secondSupplier, supplierId: 'e-3' }),
      }),
    ];
    expect(quotationCounts(list)).toEqual({ recorded: 2, withdrawn: 1 });
    expect(quotationCounts([])).toEqual({ recorded: 0, withdrawn: 0 });
    expect([...quotedSuppliers(list)]).toEqual(['6500000000000000000000e1', 'e-3']);
  });

  it('knows a scan that answered from a file that was replaced', () => {
    const pending = [quotation({ quotationFile: quotationFile({ scanStatus: 'pending' }) })];
    const clean = [quotation()];
    expect(scanAnswered(pending, clean)).toBe(true);
    expect(scanAnswered(clean, clean)).toBe(false);
    // Another file, and a quotation not read before, are writes: their own signal says them.
    expect(
      scanAnswered(pending, [quotation({ quotationFile: quotationFile({ fileId: 'f-2' }) })]),
    ).toBe(false);
    expect(scanAnswered([], clean)).toBe(false);
    expect(scanAnswered(undefined, clean)).toBe(false);
  });
});

describe('the comparison (P3.W2)', () => {
  it('marks an offer with all it bears, in one order, each in a tone', () => {
    expect(offerMarks(rfqOffer())).toEqual([]);
    expect(offerMarks(rfqOffer({ fileUnavailable: true, lowest: true, partial: true }))).toEqual([
      'lowest',
      'partial',
      'fileUnavailable',
    ]);
    // A blocked file that was then archived bears both.
    expect(offerMarks(rfqOffer({ fileBlocked: true, fileUnavailable: true }))).toEqual([
      'fileBlocked',
      'fileUnavailable',
    ]);
    expect(Object.keys(OFFER_MARK_TONE)).toEqual([...OFFER_MARKS]);
    expect(OFFER_MARK_TONE.awarded).toBe('success');
    expect(OFFER_MARK_TONE.lowest).not.toBe(OFFER_MARK_TONE.awarded);
  });

  it('reads why a quotation is not valid from its offers, and guesses nothing', () => {
    const comparison = rfqComparison({
      lines: [
        comparisonLine({ offers: [rfqOffer()] }),
        comparisonLine({
          lineId: 'd-2',
          offers: [
            rfqOffer({ quotationId: 'q-2', expired: true, supplierInactive: true, partial: true }),
          ],
        }),
      ],
    });
    expect(invalidReasons({ quotationId: 'q-2' }, comparison)).toEqual([
      'expired',
      'supplierInactive',
    ]);
    // Counted out by an award that stored no reason, and one with no offer at all.
    expect(invalidReasons(comparedQuotation({ valid: false }), comparison)).toEqual([]);
    expect(invalidReasons({ quotationId: 'q-9' }, comparison)).toEqual([]);
  });

  it('knows the least any award needs, and whether its value changes it', () => {
    const one = [{ upTo: null, minimumQuotations: 3 }];
    expect(smallestMinimum(one)).toBe(3);
    expect(minimumsDiffer(one)).toBe(false);
    // The minimums need not rise with the value.
    const falling = [
      { upTo: 1000, minimumQuotations: 3 },
      { upTo: null, minimumQuotations: 1 },
    ];
    expect(smallestMinimum(falling)).toBe(1);
    expect(minimumsDiffer(falling)).toBe(true);
    expect(
      minimumsDiffer([
        { upTo: 1000, minimumQuotations: 2 },
        { upTo: null, minimumQuotations: 2 },
      ]),
    ).toBe(false);
  });
});

describe('the award (P3.W2)', () => {
  const comparison = rfqComparison();
  const [line] = comparison.lines;
  if (line === undefined) throw new Error('the comparison has a line');
  const LINE = line.lineId;
  const [first, second] = comparison.quotations;
  if (first === undefined || second === undefined) throw new Error('two suppliers quoted');

  it('starts a line from its lowest offer only while one valid quotation holds it', () => {
    expect(defaultPick(line, comparison.quotations)).toEqual({
      kind: 'lowest',
      quotationId: 'q-1',
    });
    // The lowest is marked whether its quotation is valid or not: nobody may choose this one.
    expect(defaultPick(line, [{ ...first, valid: false }, second])).toEqual({
      kind: 'lowestUnusable',
    });
    const tied = { offers: line.offers.map((offer) => ({ ...offer, lowest: true })) };
    expect(defaultPick(tied, comparison.quotations)).toEqual({ kind: 'tie' });
    // A tie with one that cannot be chosen is none.
    expect(defaultPick(tied, [first, { ...second, valid: false }])).toEqual({
      kind: 'lowest',
      quotationId: 'q-1',
    });
    expect(
      defaultPick(
        line,
        comparison.quotations.map((one) => ({ ...one, valid: false })),
      ),
    ).toEqual({ kind: 'noValid' });
    expect(defaultPick({ offers: [] }, comparison.quotations)).toEqual({ kind: 'noValid' });
  });

  it('knows a line with one valid offer alone', () => {
    expect(singleValid(line, comparison.quotations)).toBe(false);
    expect(singleValid(line, [first, { ...second, valid: false }])).toBe(true);
    // Null is the answer of an RFQ that was cancelled: nothing there is valid.
    expect(singleValid(line, [first, { ...second, valid: null }])).toBe(true);
    expect(singleValid({ offers: [] }, comparison.quotations)).toBe(false);
  });

  it('sums the chosen offers in piasters, and nothing while none is chosen', () => {
    const lines = [0.1, 0.2].map((lineTotal, i) =>
      comparisonLine({ lineId: `l-${String(i)}`, offers: [rfqOffer({ lineTotal })] }),
    );
    expect(awardedTotalOf(lines, { 'l-0': 'q-1', 'l-1': 'q-1' })).toBe(30);
    expect(awardedTotalOf(lines, { 'l-0': 'q-1', 'l-1': null })).toBe(10);
    expect(awardedTotalOf(lines, { 'l-0': null })).toBeNull();
    // An offer no longer there is no choice.
    expect(awardedTotalOf(lines, { 'l-0': 'q-9' })).toBeNull();
    expect(chosenOffer(line, { [LINE]: 'q-2' })?.unitPrice).toBe(130);
    expect(chosenOffer(line, {})).toBeUndefined();
  });

  it('finds the policy’s band with its limit included, in piasters against pounds', () => {
    const bands = comparison.quotationBands ?? [];
    expect(bandOf(bands, 120_000)?.minimumQuotations).toBe(1);
    expect(bandOf(bands, 120_001)?.minimumQuotations).toBe(3);
    // 1.15 pounds is 115 piasters, whatever a float makes of it.
    const cents = [
      { upTo: 1.15, minimumQuotations: 1 },
      { upTo: null, minimumQuotations: 2 },
    ];
    expect(bandOf(cents, 115)?.minimumQuotations).toBe(1);
    expect(bandOf(cents, 116)?.minimumQuotations).toBe(2);
  });

  it('asks a justification for any offer but the lowest, and a reason under the band’s minimum', () => {
    expect(line.offers.map(needsJustification)).toEqual([false, true]);
    expect(needsShortfall(2, { minimumQuotations: 3 })).toBe(true);
    expect(needsShortfall(3, { minimumQuotations: 3 })).toBe(false);
  });

  it('sends the comparison’s version, the chosen lines alone and the words their choices ask for', () => {
    const lines = [line, comparisonLine({ lineId: '6500000000000000000000d2' })];
    const quoted = '6500000000000000000000f7';
    const withIds = lines.map((one) => ({
      ...one,
      offers: one.offers.map((offer) =>
        offer.quotationId === 'q-2' ? { ...offer, quotationId: quoted } : offer,
      ),
    }));
    const body = awardBody(
      { version: 6, lines: withIds },
      { [LINE]: quoted, '6500000000000000000000d2': null },
      { justifications: { [LINE]: '  أسرع توريدًا ' }, shortfallReason: ' مورد وحيد ' },
    );
    expect(body).toEqual({
      version: 6,
      selections: [{ lineId: LINE, quotationId: quoted, justification: 'أسرع توريدًا' }],
      shortfallReason: 'مورد وحيد',
    });
    expect(AwardAdministrationRfqSchema.safeParse(body).success).toBe(true);
    // The lowest asks for no words, so what was typed for another choice is not sent with it; and a
    // reason whose box is closed goes with none.
    expect(
      awardBody(
        comparison,
        { [LINE]: 'q-1' },
        { justifications: { [LINE]: 'أسرع توريدًا' }, shortfallReason: null },
      ),
    ).toEqual({ version: 6, selections: [{ lineId: LINE, quotationId: 'q-1' }] });
  });

  it('sees which lines a comparison read again changed, and a choice nobody may keep', () => {
    const after = rfqComparison({
      lines: [comparisonLine({ offers: [rfqOffer({ lowest: true, expired: true })] })],
    });
    expect(offersChanged(comparison, rfqComparison(), LINE)).toBe(false);
    expect(offersChanged(comparison, after, LINE)).toBe(true);
    expect(offersChanged(comparison, after, 'd-9')).toBe(false);
    expect(pickLost(line, comparison.quotations, 'q-1')).toBe(false);
    expect(pickLost(line, [{ ...first, valid: false }, second], 'q-1')).toBe(true);
    expect(pickLost({ offers: [] }, comparison.quotations, 'q-1')).toBe(true);
  });

  it('opens on each line’s one lowest valid offer, on none where nobody may be chosen, and asks the rest', () => {
    expect(openingChoices(comparison)).toEqual({ [LINE]: 'q-1' });
    // A tie, a lowest on a blocked file, and a line nobody offered for.
    const mixed = mixedComparison();
    const [paper, pens, stapler] = mixed.lines.map(({ lineId }) => lineId);
    expect(openingChoices(mixed)).toEqual({
      [String(paper)]: undefined,
      [String(pens)]: undefined,
      [String(stapler)]: null,
    });
  });

  it('carries the choices to a comparison read again, and lets go only what can no longer be awarded', () => {
    const valid = (id: string, on: boolean) => ({
      ...comparison,
      quotations: comparison.quotations.map((one) =>
        one.quotationId === id ? { ...one, valid: on } : one,
      ),
      lines: comparison.lines.map((one) => ({
        ...one,
        offers: one.offers.map((offer) =>
          offer.quotationId === id ? { ...offer, fileBlocked: !on } : offer,
        ),
      })),
    });
    const again = (after: typeof comparison, pick: string | null | undefined) =>
      rebaseChoices(comparison, after, { [LINE]: pick });
    // The same offers: nothing is said of them.
    expect(again(rfqComparison(), 'q-2')).toEqual({ choices: { [LINE]: 'q-2' }, moved: {} });
    // The other offer moved: the choice stands, and the line says that its offers changed.
    expect(again(valid('q-1', false), 'q-2')).toEqual({
      choices: { [LINE]: 'q-2' },
      moved: { [LINE]: 'changed' },
    });
    // The chosen one did: it is let go and never replaced.
    expect(again(valid('q-1', false), 'q-1')).toEqual({
      choices: { [LINE]: undefined },
      moved: { [LINE]: 'lost' },
    });
    // A line left out by the reader stays out.
    expect(again(valid('q-1', false), null).choices).toEqual({ [LINE]: null });
    // One that was out because nobody could be chosen is asked about once somebody can.
    const none = {
      ...comparison,
      quotations: comparison.quotations.map((one) => ({ ...one, valid: false })),
    };
    expect(rebaseChoices(none, comparison, { [LINE]: null }).choices).toEqual({
      [LINE]: undefined,
    });
    // And one still unanswered goes without an award once nobody is left to choose.
    expect(again(none, undefined).choices).toEqual({ [LINE]: null });
  });

  it('lets a line go without an award once its one offer is gone, whichever read says so', () => {
    const lone = rfqComparison({
      lines: [comparisonLine({ offers: [rfqOffer({ lowest: true })] })],
    });
    const gone = rfqComparison({ lines: [comparisonLine({ offers: [] })] });
    // Nothing is left to choose, so an unanswered line would hold back every other.
    expect(rebaseChoices(lone, gone, { [LINE]: 'q-1' })).toEqual({
      choices: { [LINE]: null },
      moved: { [LINE]: 'lost' },
    });
    expect(rebaseChoices(gone, gone, { [LINE]: undefined }).choices).toEqual({ [LINE]: null });
  });
});
