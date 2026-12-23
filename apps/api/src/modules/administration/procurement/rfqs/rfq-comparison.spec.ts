// The comparison of an RFQ's offers (P3 plan §7.6, §12.1), pure: every line with what it was
// offered; a partial offer, the lowest and its ties, and the lowest that may not be chosen; each flag
// a file, a supplier or a date raises, and the valid quotations that are left; expiry on the Cairo
// day, to the minute; and an ended RFQ that reads as it ended, whatever today says.
import type { AdministrationQuotationStatus, FileStatus, ScanStatus } from '@ecms/contracts';
import { Types } from 'mongoose';
import { describe, expect, it } from 'vitest';
import type { AdministrationQuotationDoc } from '../quotations/index';
import { INVALIDITIES, compareOffers, type ComparisonFacts } from './rfq-comparison';
import type { AdministrationRfqDoc } from './rfq.model';

const id = () => new Types.ObjectId();
const PAPER = id();
const TONER = id();
const NOW = new Date('2026-12-22T10:00:00.000Z');

/** An RFQ whose bidding is closed, asking for 10 of one line and 4 of another. */
const rfq = (over: Partial<AdministrationRfqDoc> = {}): AdministrationRfqDoc =>
  ({
    _id: id(),
    status: 'evaluating',
    lines: [
      { _id: PAPER, qty: 10 },
      { _id: TONER, qty: 4 },
    ],
    awards: [],
    validQuotationIds: [],
    awardedAt: null,
    cancelledAt: null,
    ...over,
  }) as unknown as AdministrationRfqDoc;

/** A quotation, offering each line named at a unit price in piasters. */
const quotation = (
  prices: (readonly [line: Types.ObjectId, unitPriceMinor: number, offeredQty?: number])[],
  over: Partial<{ status: AdministrationQuotationStatus; validUntil: Date }> = {},
): AdministrationQuotationDoc =>
  ({
    _id: id(),
    supplierId: id(),
    status: 'received',
    validUntil: new Date('2026-12-31T00:00:00.000Z'),
    quotationFile: { fileId: id() },
    lines: prices.map(([rfqLineId, unitPriceMinor, offeredQty = 4]) => ({
      _id: id(),
      rfqLineId,
      offeredQty,
      unitPriceMinor,
    })),
    ...over,
  }) as unknown as AdministrationQuotationDoc;

/** A file's state in Files. */
const file = (scanStatus: ScanStatus, status: FileStatus = 'active') => ({ status, scanStatus });

/** Everything as it should be: each file clean, each supplier active. */
const healthy = (
  quotations: AdministrationQuotationDoc[],
  over: Partial<ComparisonFacts> = {},
): ComparisonFacts => ({
  quotations,
  files: new Map(quotations.map((one) => [String(one.quotationFile.fileId), file('clean')])),
  activeSuppliers: new Set(quotations.map((one) => String(one.supplierId))),
  now: NOW,
  ...over,
});
/** No flag raised. */
const NONE = {
  expired: false,
  fileUnavailable: false,
  fileBlocked: false,
  supplierInactive: false,
};
/** A line's offers, as `[the quotation's place, its unit price, whether it is the lowest]`. */
const offersOf = (
  line: number,
  quotations: AdministrationQuotationDoc[],
  over: Partial<ComparisonFacts> = {},
) =>
  compareOffers(rfq(), healthy(quotations, over)).lines[line]?.offers.map(
    ({ by, offer, lowest }) => [quotations.indexOf(by.quotation), offer.unitPriceMinor, lowest],
  );

describe('the lines and what each was offered', () => {
  it('keeps every line in the RFQ’s order, offered or not, and leaves a withdrawn quotation out', () => {
    const first = quotation([[PAPER, 500, 10]]);
    const withdrawn = quotation([[TONER, 100]], { status: 'withdrawn' });
    const { lines, quotations } = compareOffers(rfq(), healthy([first, withdrawn]));
    expect(lines.map(({ line, offers }) => [line._id, offers.length])).toEqual([
      [PAPER, 1],
      [TONER, 0],
    ]);
    expect(quotations.map((one) => one.quotation)).toEqual([first]);
    // Nothing recorded yet: the lines alone.
    expect(compareOffers(rfq(), healthy([]))).toMatchObject({
      quotations: [],
      lines: [{ offers: [] }, { offers: [] }],
    });
  });

  it('marks an offer of less than the line asks for as partial, and one of all of it not', () => {
    const offers = [quotation([[PAPER, 500, 10]]), quotation([[PAPER, 500, 9.5]])];
    const [paper] = compareOffers(rfq(), healthy(offers)).lines;
    expect(paper?.offers.map(({ partial }) => partial)).toEqual([false, true]);
  });
});

describe('the lowest offer (Terms)', () => {
  it('is the smallest unit price of the line, line by line, a partial offer included', () => {
    const quotations = [
      quotation([
        [PAPER, 500, 10],
        [TONER, 9_000],
      ]),
      quotation([
        [PAPER, 499, 1],
        [TONER, 9_001],
      ]),
    ];
    expect(offersOf(0, quotations)).toEqual([
      [0, 500, false],
      [1, 499, true],
    ]);
    expect(offersOf(1, quotations)).toEqual([
      [0, 9_000, true],
      [1, 9_001, false],
    ]);
  });

  it('equal prices are all the lowest', () => {
    const quotations = [500, 500, 501].map((price) => quotation([[PAPER, price]]));
    expect(offersOf(0, quotations)?.map(([, , lowest]) => lowest)).toEqual([true, true, false]);
  });

  it('stays the lowest though it may not be chosen: a price is never removed by a file or a supplier', () => {
    const quotations = [quotation([[PAPER, 400]]), quotation([[PAPER, 500]])];
    const [cheap, dear] = quotations as [AdministrationQuotationDoc, AdministrationQuotationDoc];
    const files = (state: ReturnType<typeof file>) =>
      new Map([
        [String(cheap.quotationFile.fileId), state],
        [String(dear.quotationFile.fileId), file('clean')],
      ]);
    for (const over of [
      { files: files(file('clean', 'archived')) },
      { files: files(file('blocked')) },
      { activeSuppliers: new Set([String(dear.supplierId)]) },
    ]) {
      expect(offersOf(0, quotations, over)).toEqual([
        [0, 400, true],
        [1, 500, false],
      ]);
    }
  });

  it('an expired offer is in no ranking: the smallest of the others is the lowest, or none is', () => {
    const expired = { validUntil: new Date('2026-12-21T00:00:00.000Z') };
    const quotations = [quotation([[PAPER, 400]], expired), quotation([[PAPER, 500]])];
    expect(offersOf(0, quotations)).toEqual([
      [0, 400, false],
      [1, 500, true],
    ]);
    expect(offersOf(0, [quotation([[PAPER, 400]], expired)])).toEqual([[0, 400, false]]);
    // At the very price that is the lowest, it is no tie.
    expect(offersOf(0, [quotation([[PAPER, 500]], expired), quotation([[PAPER, 500]])])).toEqual([
      [0, 500, false],
      [1, 500, true],
    ]);
  });
});

describe('a valid quotation (Terms)', () => {
  const only = (over: Partial<ComparisonFacts>, one = quotation([[PAPER, 500]])) => {
    const [judged] = compareOffers(rfq(), healthy([one], over)).quotations;
    return {
      expired: judged?.expired,
      fileUnavailable: judged?.fileUnavailable,
      fileBlocked: judged?.fileBlocked,
      supplierInactive: judged?.supplierInactive,
      valid: judged?.valid,
    };
  };
  it('is in date, its file active and not infected, its supplier active; one still scanned passes', () => {
    const one = quotation([[PAPER, 500]]);
    const filed = (state: ReturnType<typeof file>) =>
      only({ files: new Map([[String(one.quotationFile.fileId), state]]) }, one);
    for (const state of ['clean', 'pending'] as const) {
      expect(filed(file(state))).toEqual({ ...NONE, valid: true });
    }
    expect(filed(file('blocked'))).toEqual({ ...NONE, fileBlocked: true, valid: false });
    const unavailable = { ...NONE, fileUnavailable: true, valid: false };
    expect(filed(file('clean', 'archived'))).toEqual(unavailable);
    // Deleted, or never there: Files does not answer it.
    expect(only({ files: new Map() }, one)).toEqual(unavailable);
    // Found infected, then archived: one does not hide the other, for an award stores both.
    expect(filed(file('blocked', 'archived'))).toEqual({ ...unavailable, fileBlocked: true });
    expect(only({ activeSuppliers: new Set() })).toEqual({
      ...NONE,
      supplierInactive: true,
      valid: false,
    });
  });

  it('is valid through its last Cairo day, and expires at Cairo’s midnight between two reads', () => {
    const one = quotation([[PAPER, 500]], { validUntil: new Date('2026-12-22T00:00:00.000Z') });
    // 23:59 in Cairo on the 22nd, then 00:00 on the 23rd: the same UTC day.
    expect(only({ now: new Date('2026-12-22T21:59:59.999Z') }, one)).toEqual({
      ...NONE,
      valid: true,
    });
    expect(only({ now: new Date('2026-12-22T22:00:00.000Z') }, one)).toEqual({
      ...NONE,
      expired: true,
      valid: false,
    });
  });
});

describe('an ended RFQ reads as it ended (P3 plan §7.6)', () => {
  const LAST_DAY = new Date('2026-12-22T00:00:00.000Z');
  const LATER = new Date('2027-06-01T10:00:00.000Z');
  const offers = () => [
    quotation([[PAPER, 400]], { status: 'selected', validUntil: LAST_DAY }),
    quotation([[PAPER, 500]], { status: 'notSelected', validUntil: LAST_DAY }),
    quotation([[PAPER, 300]], { status: 'notSelected', validUntil: LAST_DAY }),
  ];

  /** Awarded to the first of three offers, the third found infected, with `over` as it is stored. */
  const awardedTo = (
    quotations: AdministrationQuotationDoc[],
    over: Partial<AdministrationRfqDoc> = {},
  ): AdministrationRfqDoc => {
    const [chosen, other, infected] = quotations as [
      AdministrationQuotationDoc,
      AdministrationQuotationDoc,
      AdministrationQuotationDoc,
    ];
    return rfq({
      status: 'awarded',
      awardedAt: NOW,
      awards: [
        {
          rfqLineId: PAPER,
          quotationId: chosen._id,
          quotationLineId: chosen.lines[0]?._id ?? id(),
          supplierId: chosen.supplierId,
          justification: 'الأرخص ملفه مصاب',
        },
      ],
      validQuotationIds: [chosen._id, other._id],
      invalidQuotations: [{ quotationId: infected._id, reasons: ['fileBlocked'] }],
      ...over,
    });
  };
  /** Since: the chosen one's supplier retired, the other's file archived, the infected one replaced. */
  const since = (quotations: AdministrationQuotationDoc[]): ComparisonFacts => {
    const facts = healthy(quotations, { now: LATER });
    const [chosen, other] = quotations;
    return {
      ...facts,
      files: new Map([
        ...facts.files,
        [String(other?.quotationFile.fileId), file('clean', 'archived')],
      ]),
      activeSuppliers: new Set(
        [...facts.activeSuppliers].filter((one) => one !== String(chosen?.supplierId)),
      ),
    };
  };

  it('awarded: the choice, the lowest, the valid ones and why each other was not, as the award left them', () => {
    const quotations = offers();
    const compared = compareOffers(awardedTo(quotations), since(quotations));
    expect(compared.lines[0]?.offers.map(({ lowest, awarded: chose }) => [lowest, chose])).toEqual([
      [false, true],
      [false, false],
      [true, false],
    ]);
    expect(compared.quotations.map(({ quotation: _, ...judged }) => judged)).toEqual([
      { ...NONE, valid: true },
      { ...NONE, valid: true },
      { ...NONE, fileBlocked: true, valid: false },
    ]);
  });

  it.each(INVALIDITIES)('awarded: a quotation that did not count for %s says so', (reason) => {
    const quotations = offers();
    const [chosen, other, third] = quotations.map(({ _id }) => _id);
    const awarded = awardedTo(quotations, {
      validQuotationIds: [chosen, other].filter((one) => one !== undefined),
      invalidQuotations: [{ quotationId: third ?? id(), reasons: [reason] }],
    });
    const [, , judged] = compareOffers(awarded, healthy(quotations, { now: LATER })).quotations;
    expect(judged).toMatchObject({ ...NONE, [reason]: true, valid: false });
    // Expired on that day is out of the ranking for good; anything else leaves the price to beat.
    const [paper] = compareOffers(awarded, healthy(quotations, { now: LATER })).lines;
    expect(paper?.offers.map(({ lowest }) => lowest)).toEqual(
      reason === 'expired' ? [true, false, false] : [false, false, true],
    );
  });

  it('awarded before the reasons were stored: expired on the award’s day or not, and no reason but that', () => {
    const quotations = offers();
    const awarded = awardedTo(quotations);
    // As a lean read answers the row: the field is not there, whatever the schema's default.
    delete awarded.invalidQuotations;
    // Every file infected and archived since, and every supplier retired: none of it is why the
    // third did not count, so none of it is said.
    const spoiled: ComparisonFacts = {
      ...healthy(quotations, { now: LATER, activeSuppliers: new Set() }),
      files: new Map(
        quotations.map((one) => [String(one.quotationFile.fileId), file('blocked', 'archived')]),
      ),
    };
    for (const facts of [since(quotations), spoiled]) {
      const judged = compareOffers(awarded, facts).quotations;
      expect(judged.map(({ quotation: _, ...one }) => one)).toEqual([
        { ...NONE, valid: true },
        { ...NONE, valid: true },
        { ...NONE, valid: false },
      ]);
    }
    const early = quotation([[PAPER, 300]], {
      status: 'notSelected',
      validUntil: new Date('2026-12-21T00:00:00.000Z'),
    });
    const [chosen, other] = quotations as [AdministrationQuotationDoc, AdministrationQuotationDoc];
    const three = [chosen, other, early];
    expect(compareOffers(awarded, healthy(three, { now: LATER })).quotations[2]).toMatchObject({
      ...NONE,
      expired: true,
      valid: false,
    });
  });

  it('cancelled: expiry on the day of the cancel, the same lowest, and no count of valid ones', () => {
    const cancelled = rfq({ status: 'cancelled', cancelledAt: NOW });
    const compared = compareOffers(cancelled, healthy(offers(), { now: LATER }));
    expect(compared.quotations.map(({ quotation: _, ...judged }) => judged)).toEqual([
      { ...NONE, valid: null },
      { ...NONE, valid: null },
      { ...NONE, valid: null },
    ]);
    expect(compared.lines[0]?.offers.map(({ lowest }) => lowest)).toEqual([false, false, true]);
  });

  it('cancelled: the file and the supplier are today’s, as information, and still nothing is judged', () => {
    const quotations = offers();
    const [infected, archived, retired] = quotations.map((one) => ({
      fileId: String(one.quotationFile.fileId),
      supplierId: String(one.supplierId),
    }));
    const today: ComparisonFacts = {
      ...healthy(quotations, { now: LATER }),
      files: new Map([
        [infected?.fileId ?? '', file('blocked')],
        [archived?.fileId ?? '', file('clean', 'archived')],
        [retired?.fileId ?? '', file('clean')],
      ]),
      activeSuppliers: new Set([infected?.supplierId ?? '', archived?.supplierId ?? '']),
    };
    const cancelled = rfq({ status: 'cancelled', cancelledAt: NOW });
    const judged = compareOffers(cancelled, today).quotations;
    expect(judged.map(({ quotation: _, ...one }) => one)).toEqual([
      { ...NONE, fileBlocked: true, valid: null },
      { ...NONE, fileUnavailable: true, valid: null },
      { ...NONE, supplierInactive: true, valid: null },
    ]);
  });
});
