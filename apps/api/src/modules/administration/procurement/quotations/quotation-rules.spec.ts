// A quotation's pure rules (P3 plan §4.4, §6.2, §12.1): each problem of a recording and of an edit,
// one case per code and every failed rule at once; the paper's total, with an adjustment of each
// sign and one nothing explains; a figure out of range, answered `tooLarge` and never thrown; an
// edit judged as it leaves the quotation; the file frozen by the close, or gone from Files; the
// withdrawal's reason; and what a quotation offers a reader, by its own status, its RFQ's and its file.
import {
  ADMINISTRATION_QUOTATION_STATUSES,
  ADMINISTRATION_RFQ_STATUSES,
  ErrorCodes,
  MONEY_MAX_AMOUNT,
  type AdministrationQuotationStatus,
  type AdministrationRfqStatus,
  type CreateAdministrationQuotation,
  type ScanStatus,
} from '@ecms/contracts';
import { Types } from 'mongoose';
import { describe, expect, it } from 'vitest';
import { type AppError } from '../../../../shared/errors';
import {
  editRefusal,
  fileReplaceProblem,
  fileReplaceRefusal,
  offerAfter,
  offerOf,
  quotationActions,
  quotationInvalidTransition,
  recordingRefusal,
  withdrawReasonRefusal,
  type QuotedRfq,
} from './quotation-rules';
import { type AdministrationQuotationDoc } from './quotation.model';

const SUPPLIER = '64a0000000000000000000a1';
const PAPER_LINE = '64a0000000000000000000b1';
const TONER_LINE = '64a0000000000000000000b2';
const FILE = '64a0000000000000000000e1';

/** An RFQ that asks one supplier for ten reams and four cartridges. */
const RFQ: QuotedRfq = {
  invitedSuppliers: [{ supplierId: new Types.ObjectId(SUPPLIER) }],
  lines: [
    { _id: new Types.ObjectId(PAPER_LINE), qty: 10 },
    { _id: new Types.ObjectId(TONER_LINE), qty: 4 },
  ],
};

/** The supplier's paper: ten reams at 100.50 and four cartridges at 250, and 14% on them. */
const paper = (
  over: Partial<CreateAdministrationQuotation> = {},
): CreateAdministrationQuotation => ({
  supplierId: SUPPLIER,
  validUntil: '2026-12-31',
  currency: 'EGP',
  tax: 280.7,
  total: 2285.7,
  fileId: FILE,
  lines: [
    { rfqLineId: PAPER_LINE, offeredQty: 10, unitPrice: 100.5 },
    { rfqLineId: TONER_LINE, offeredQty: 4, unitPrice: 250 },
  ],
  ...over,
});

/** The same offer as the database holds it. */
const stored = (over: Partial<AdministrationQuotationDoc> = {}): AdministrationQuotationDoc =>
  ({
    adjustmentMinor: 0,
    taxMinor: 28_070,
    totalMinor: 228_570,
    notes: null,
    lines: [
      {
        _id: new Types.ObjectId(),
        rfqLineId: new Types.ObjectId(PAPER_LINE),
        offeredQty: 10,
        unitPriceMinor: 10_050,
        lineTotalMinor: 100_500,
        leadTimeDays: null,
        notes: null,
      },
      {
        _id: new Types.ObjectId(),
        rfqLineId: new Types.ObjectId(TONER_LINE),
        offeredQty: 4,
        unitPriceMinor: 25_000,
        lineTotalMinor: 100_000,
        leadTimeDays: null,
        notes: null,
      },
    ],
    ...over,
  }) as unknown as AdministrationQuotationDoc;

const answer = (refusal: AppError | null) =>
  refusal === null
    ? null
    : {
        code: refusal.code,
        status: refusal.httpStatus,
        details: refusal.details?.map((detail) => `${detail.field ?? ''}:${detail.code}`),
      };
const blocked = (...details: string[]) => ({
  code: ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED,
  status: 422,
  details,
});
const recording = (
  over: Partial<CreateAdministrationQuotation> = {},
  file: Parameters<typeof recordingRefusal>[2] = null,
) => answer(recordingRefusal(RFQ, paper(over), file));

describe('a recording (P3 plan §4.4)', () => {
  it('takes what an invited supplier offers for what was asked, when it adds up', () => {
    expect(recording()).toBeNull();
  });

  it('takes a partial offer: less than was asked, or nothing for a line', () => {
    expect(
      recording({
        lines: [{ rfqLineId: PAPER_LINE, offeredQty: 6, unitPrice: 100.5 }],
        tax: 0,
        total: 603,
      }),
    ).toBeNull();
  });

  it('takes an id typed in capitals: ids compare as the database spells them', () => {
    expect(
      recording({
        supplierId: SUPPLIER.toUpperCase(),
        lines: [
          { rfqLineId: PAPER_LINE.toUpperCase(), offeredQty: 10, unitPrice: 100.5 },
          { rfqLineId: TONER_LINE, offeredQty: 4, unitPrice: 250 },
        ],
      }),
    ).toBeNull();
  });

  it('supplierId · notInvited: the RFQ did not ask them', () => {
    expect(recording({ supplierId: '64a0000000000000000000a2' })).toEqual(
      blocked('supplierId:notInvited'),
    );
  });

  it('lines.<i>.rfqLineId · unknownLine and duplicateLine, the second time a line is offered', () => {
    const line = { rfqLineId: PAPER_LINE, offeredQty: 1, unitPrice: 10 };
    expect(
      recording({
        lines: [line, { ...line, rfqLineId: '64a0000000000000000000b9' }, line],
        tax: 0,
        total: 30,
      }),
    ).toEqual(blocked('lines.1.rfqLineId:unknownLine', 'lines.2.rfqLineId:duplicateLine'));
  });

  it('lines.<i>.offeredQty · qtyTooLarge: more than was asked, by one', () => {
    const offered = (offeredQty: number) =>
      recording({
        lines: [{ rfqLineId: TONER_LINE, offeredQty, unitPrice: 1 }],
        tax: 0,
        total: offeredQty,
      });
    expect(offered(4)).toBeNull();
    expect(offered(5)).toEqual(blocked('lines.0.offeredQty:qtyTooLarge'));
  });

  it.each(['wrongFile', 'fileUnavailable', 'fileBlocked'] as const)(
    'fileId · %s: what the RFQ feature read of the file',
    (problem) => {
      expect(recording({}, problem)).toEqual(blocked(`fileId:${problem}`));
    },
  );

  it('reports every failed rule at once, the supplier first and the file last', () => {
    expect(
      recording(
        {
          supplierId: '64a0000000000000000000a2',
          lines: [
            { rfqLineId: PAPER_LINE, offeredQty: 11, unitPrice: 100 },
            { rfqLineId: '64a0000000000000000000b9', offeredQty: 1, unitPrice: 1 },
          ],
          adjustment: 5,
          total: 1,
        },
        'wrongFile',
      ),
    ).toEqual(
      blocked(
        'supplierId:notInvited',
        'lines.0.offeredQty:qtyTooLarge',
        'lines.1.rfqLineId:unknownLine',
        'total:mismatch',
        'notes:required',
        'fileId:wrongFile',
      ),
    );
  });
});

describe('the paper’s total (P3 plan §6.2)', () => {
  it('total · mismatch: a piaster off either way, and never a tolerance', () => {
    expect(recording({ total: 2285.71 })).toEqual(blocked('total:mismatch'));
    expect(recording({ total: 2285.69 })).toEqual(blocked('total:mismatch'));
  });

  it('counts an adjustment of each sign: a delivery charge added, a discount taken off', () => {
    expect(recording({ adjustment: 50, total: 2335.7, notes: 'مصاريف توصيل' })).toBeNull();
    expect(recording({ adjustment: -50.7, total: 2235, notes: 'خصم تقريب' })).toBeNull();
    // Written with the wrong sign, it does not add up.
    expect(recording({ adjustment: 50, total: 2235.7, notes: 'خصم' })).toEqual(
      blocked('total:mismatch'),
    );
  });

  it('notes · required: an adjustment nothing explains, for either sign; none at zero', () => {
    expect(recording({ adjustment: 50, total: 2335.7 })).toEqual(blocked('notes:required'));
    expect(recording({ adjustment: -50, total: 2235.7, notes: '' })).toEqual(
      blocked('notes:required'),
    );
    expect(recording({ adjustment: 0 })).toBeNull();
  });

  it('lines.<i>.unitPrice · tooLarge: a line’s total above the largest amount, and no word on a sum it hides', () => {
    expect(
      recording({
        lines: [
          { rfqLineId: PAPER_LINE, offeredQty: 10, unitPrice: MONEY_MAX_AMOUNT },
          { rfqLineId: TONER_LINE, offeredQty: 4, unitPrice: 250 },
        ],
      }),
    ).toEqual(blocked('lines.0.unitPrice:tooLarge'));
  });

  it('total · tooLarge: every line is within it and their sum is not', () => {
    expect(
      recording({
        lines: [
          { rfqLineId: PAPER_LINE, offeredQty: 1, unitPrice: MONEY_MAX_AMOUNT },
          { rfqLineId: TONER_LINE, offeredQty: 1, unitPrice: MONEY_MAX_AMOUNT },
        ],
      }),
    ).toEqual(blocked('total:tooLarge'));
  });

  it('the largest figures a body may hold are refused, and never throw', () => {
    // Past a safe integer, where the shared helpers throw (`scaleMinorUnits`, `sumMinorUnits`).
    const lines = Array.from({ length: 100 }, () => ({
      rfqLineId: PAPER_LINE,
      offeredQty: 100_000_000,
      unitPrice: MONEY_MAX_AMOUNT,
    }));
    const refused = recording({ lines, adjustment: MONEY_MAX_AMOUNT, tax: MONEY_MAX_AMOUNT });
    expect(refused?.details).toContain('lines.99.unitPrice:tooLarge');
    expect(refused?.status).toBe(422);
  });
});

describe('an edit (P3 plan §4.4): the quotation as it would stand', () => {
  const edit = (input: object, before = stored()) =>
    answer(editRefusal(RFQ, before, { version: 0, ...input }));

  it('keeps what the body leaves out, and judges the whole', () => {
    expect(edit({})).toBeNull();
    expect(edit({ tax: 0 })).toEqual(blocked('total:mismatch'));
    expect(edit({ tax: 0, total: 2005 })).toBeNull();
    expect(edit({ lines: [{ rfqLineId: TONER_LINE, offeredQty: 5, unitPrice: 250 }] })).toEqual(
      blocked('lines.0.offeredQty:qtyTooLarge', 'total:mismatch'),
    );
  });

  it('refuses to clear the note under a stored adjustment, and takes both cleared', () => {
    const before = stored({ adjustmentMinor: -570, totalMinor: 228_000, notes: 'خصم' });
    expect(edit({ notes: null }, before)).toEqual(blocked('notes:required'));
    expect(edit({ notes: '' }, before)).toEqual(blocked('notes:required'));
    expect(edit({ notes: null, adjustment: null, total: 2285.7 }, before)).toBeNull();
    // An adjustment added to an offer that has no note needs one as well.
    expect(edit({ adjustment: -5.7, total: 2280 })).toEqual(blocked('notes:required'));
  });

  it('reads the stored offer as it would be recorded: in piasters, its ids as strings', () => {
    const recorded = offerOf(paper());
    const kept = offerAfter(stored(), { version: 0 });
    expect(kept.lines.map((line) => line.rfqLineId)).toEqual([PAPER_LINE, TONER_LINE]);
    expect({ ...kept, lines: [] }).toEqual({ ...recorded, lines: [] });
    expect(recorded.lines).toEqual([
      {
        rfqLineId: PAPER_LINE,
        offeredQty: 10,
        unitPriceMinor: 10_050,
        leadTimeDays: null,
        notes: null,
      },
      {
        rfqLineId: TONER_LINE,
        offeredQty: 4,
        unitPriceMinor: 25_000,
        leadTimeDays: null,
        notes: null,
      },
    ]);
  });
});

describe('the other refusals', () => {
  it('an act from another status: 422 INVALID_TRANSITION, status · the quotation’s own', () => {
    expect(answer(quotationInvalidTransition('withdrawn'))).toEqual({
      code: ErrorCodes.ADMINISTRATION_INVALID_TRANSITION,
      status: 422,
      details: ['status:withdrawn'],
    });
    // The two machines share no word, so the code also names the document that refused.
    const rfqs: readonly string[] = ADMINISTRATION_RFQ_STATUSES;
    expect(ADMINISTRATION_QUOTATION_STATUSES.filter((status) => rfqs.includes(status))).toEqual([]);
  });

  it('a file’s replacement: quotationFile · frozen, or fileUnavailable', () => {
    for (const problem of ['frozen', 'fileUnavailable'] as const) {
      expect(answer(fileReplaceRefusal(problem))).toEqual(blocked(`quotationFile:${problem}`));
    }
  });

  it('a withdrawal without its reason: 422 REASON_REQUIRED, reason · required', () => {
    expect(answer(withdrawReasonRefusal(undefined))).toEqual({
      code: ErrorCodes.ADMINISTRATION_REASON_REQUIRED,
      status: 422,
      details: ['reason:required'],
    });
    expect(withdrawReasonRefusal('سحب المورد عرضه')).toBeNull();
  });
});

describe('what a quotation offers its reader (P3 plan §4.4)', () => {
  const EDIT = 'administrationRfq.edit';
  const said = (
    status: AdministrationQuotationStatus,
    rfqStatus: AdministrationRfqStatus,
    over: Partial<{ scanStatus: ScanStatus | null; holds: boolean; reaches: boolean }> = {},
  ): string[] =>
    quotationActions({
      status,
      rfqStatus,
      scanStatus: over.scanStatus === undefined ? 'clean' : over.scanStatus,
      holds: (key) => key === EDIT && (over.holds ?? true),
      reaches: (key) => key === EDIT && (over.reaches ?? true),
    }).map((act) => {
      expect(act.permission).toBe(EDIT);
      return `${act.key}:${act.enabled ? 'on' : (act.reason ?? '')}`;
    });

  it('while bidding is open: its edit, its file and its withdrawal', () => {
    expect(said('received', 'issued')).toEqual(['edit:on', 'replaceFile:on', 'withdraw:on']);
  });

  it('while the offers are compared: its withdrawal, and its file only when it was found infected', () => {
    expect(said('received', 'evaluating')).toEqual(['withdraw:on']);
    expect(said('received', 'evaluating', { scanStatus: 'blocked' })).toEqual([
      'replaceFile:on',
      'withdraw:on',
    ]);
  });

  it('its file archived or deleted: listed while bidding is open, disabled with fileUnavailable', () => {
    expect(said('received', 'issued', { scanStatus: null })).toEqual([
      'edit:on',
      'replaceFile:fileUnavailable',
      'withdraw:on',
    ]);
    expect(said('received', 'evaluating', { scanStatus: null })).toEqual(['withdraw:on']);
  });

  it('nothing on an RFQ that ended, nor on a quotation that did, whatever its file', () => {
    for (const rfqStatus of ['awarded', 'cancelled'] as const) {
      expect(said('received', rfqStatus, { scanStatus: 'blocked' }), rfqStatus).toEqual([]);
    }
    for (const status of ['selected', 'notSelected', 'withdrawn'] as const) {
      expect(said(status, 'issued', { scanStatus: 'blocked' }), status).toEqual([]);
    }
  });

  it('disabled with outOfReach for a key that does not write to the branch, and unseen without it', () => {
    for (const scanStatus of ['clean', null] as const) {
      expect(said('received', 'issued', { reaches: false, scanStatus })).toEqual([
        'edit:outOfReach',
        'replaceFile:outOfReach',
        'withdraw:outOfReach',
      ]);
    }
    expect(said('received', 'issued', { holds: false })).toEqual([]);
  });

  it('the file’s rule itself, over every status of the RFQ and every state of the file', () => {
    const open = (scan: ScanStatus | null): AdministrationRfqStatus[] =>
      ADMINISTRATION_RFQ_STATUSES.filter((status) => fileReplaceProblem(status, scan) === null);
    for (const scan of ['pending', 'clean', 'unscanned'] as const) {
      expect(open(scan), scan).toEqual(['issued']);
    }
    expect(open('blocked')).toEqual(['issued', 'evaluating']);
    // One Files no longer holds is frozen by the close like any other, and says why before it.
    expect(open(null)).toEqual([]);
    expect(
      ADMINISTRATION_RFQ_STATUSES.filter(
        (status) => fileReplaceProblem(status, null) === 'fileUnavailable',
      ),
    ).toEqual(['issued']);
  });
});
