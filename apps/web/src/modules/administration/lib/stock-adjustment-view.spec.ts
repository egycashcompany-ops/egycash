// How the stock adjustments' screens read one (P5 plan §6.7, §9.4), proven by its rules: the pill each
// status wears, the words of one without a number and whose cancel asks a reason; the acts drawn here, as
// the server listed them, and which of them stand in the approval panel; which lines the store cannot
// meet, by the posting's own rule; what a write-off lacks to show for it; which submission or decision on the
// record is this reader's; and when it has a card for its signed copy.
import { describe, expect, it } from 'vitest';
import {
  ADJ_TAKES_SIGNED_COPY,
  ADMINISTRATION_STOCK_ADJUSTMENT_ACTIONS,
  ADMINISTRATION_STOCK_ADJUSTMENT_STATUSES,
  type AdministrationStockAdjustmentKind,
  type AdministrationStockAdjustmentLineDto,
  type AdministrationStockAdjustmentStatus,
  type AdministrationStockDocumentFileDto,
  type ApprovalTrailDto,
} from '@ecms/contracts';
import { act } from '../purchase-request-fixtures';
import { signedCopy } from '../rfq-fixtures';
import {
  adjustmentDetail,
  adjustmentDraft,
  adjustmentPending,
  adjustmentReturned,
  adjustmentTrail,
  evidenceFile,
  lineIn,
  lineOut,
  lineWriteOff,
} from '../stock-fixtures';
import {
  STOCK_ADJUSTMENT_RECORD_ACTS,
  STOCK_ADJUSTMENT_STATUS_TONE,
  decidedByReader,
  evidenceNeed,
  shortNow,
  shortOnHand,
  showsAdjustmentSignedCopy,
  stockAdjustmentActs,
  stockAdjustmentCancelNeedsReason,
  stockAdjustmentUnnumberedKey,
  submittedSince,
  type ShortLineAsk,
} from './stock-adjustment-view';

const CREATE = 'administrationStockAdjustment.create';
const APPROVE = 'administrationStockAdjustment.approve';
const VIEW = 'administrationStockAdjustment.view';

describe('words and tones', () => {
  it('give each status its pill: one posted is the green of what is settled, one refused is red', () => {
    expect(STOCK_ADJUSTMENT_STATUS_TONE).toEqual({
      draft: 'neutral',
      pendingApproval: 'warning',
      posted: 'success',
      rejected: 'danger',
      cancelled: 'neutral',
    } satisfies Record<AdministrationStockAdjustmentStatus, string>);
  });

  it('call one without a number a draft while it is one, and «بلا رقم» once it ended', () => {
    const S = 'administration.stockAdjustments';
    expect(stockAdjustmentUnnumberedKey('draft')).toBe(`${S}.unnumbered`);
    expect(stockAdjustmentUnnumberedKey('cancelled')).toBe(`${S}.noNumber`);
  });

  it('ask a reason of one that took a number, whatever its status is now', () => {
    expect(stockAdjustmentCancelNeedsReason(adjustmentDraft())).toBe(false);
    expect(stockAdjustmentCancelNeedsReason(adjustmentReturned())).toBe(true);
  });
});

describe('the acts the record draws', () => {
  const listed = [
    act('edit', CREATE),
    act('submit', CREATE),
    act('decide', APPROVE, 'separationOfDuties'),
    act('return', APPROVE),
    act('print', VIEW),
    act('cancel', CREATE, 'outOfReach'),
  ];
  const acts = (
    approvalTrail: ApprovalTrailDto | null,
    availableActions = listed,
  ): ReturnType<typeof stockAdjustmentActs> =>
    stockAdjustmentActs({ approvalTrail, availableActions });

  it('are those the server listed, in its order, each with its reason, and no other', () => {
    expect(acts(null)).toEqual({ header: listed, panel: [] });
    expect(acts(null, [...listed].reverse())).toEqual({ header: listed, panel: [] });
    expect(acts(null, [])).toEqual({ header: [], panel: [] });
    // The server's order is the contracts'.
    const drawn: readonly string[] = STOCK_ADJUSTMENT_RECORD_ACTS;
    expect(ADMINISTRATION_STOCK_ADJUSTMENT_ACTIONS.filter((key) => drawn.includes(key))).toEqual(
      drawn,
    );
  });

  it('leave out the signed copy, which is its card’s, and no other', () => {
    const print = act('print', VIEW);
    expect(acts(null, [act('signedCopy', CREATE), print])).toEqual({ header: [print], panel: [] });
    expect(stockAdjustmentActs(adjustmentDraft()).header.map(({ key }) => key)).toEqual([
      'edit',
      'submit',
      'cancel',
    ]);
    // Posted, it has its paper and the signed copy of it.
    expect(stockAdjustmentActs(adjustmentDetail())).toEqual({ header: [print], panel: [] });
  });

  it('stand in the approval panel for the decision and the return, while it offers them', () => {
    const [edit, submit, decide, back, print, cancel] = listed;
    for (const trail of [
      adjustmentTrail(),
      adjustmentTrail({ viewerMayDecide: false, viewerMayOverride: true }),
    ]) {
      expect(acts(trail)).toEqual({ header: [edit, submit, print, cancel], panel: [decide, back] });
    }
    // Offering none, the panel draws no button, and neither act is lost.
    expect(acts(adjustmentTrail({ viewerMayDecide: false }))).toEqual({
      header: listed,
      panel: [],
    });
  });
});

// The cases of `shortLines` in the API (`warehouses/stock/stock-posting.spec.ts`), which refuses the
// posting by the same rule. There a missing row holds nothing; here it is a figure not known.
describe('the lines the store cannot meet', () => {
  const ask = (
    key: number,
    kind: AdministrationStockAdjustmentKind,
    qty: number,
    itemId = 'pen',
  ): ShortLineAsk => ({ key: String(key), itemId, kind, qty });
  const short = (lines: ShortLineAsk[], onHand: number | undefined): [string, number][] => [
    ...shortOnHand(lines, () => onHand),
  ];

  it('are asked each from what the ones before it left, in and out', () => {
    const document = [
      ask(0, 'adjustmentOut', 3),
      ask(1, 'adjustmentIn', 2),
      ask(2, 'writeOff', 4),
      ask(3, 'adjustmentOut', 1),
    ];
    expect(short(document, 5)).toEqual([['3', 0]]);
    // A line that is short is left out, and the ones after it go on without it.
    expect(short(document, 2)).toEqual([
      ['0', 2],
      ['3', 0],
    ]);
    expect(short(document, 6)).toEqual([]);
  });

  it('take from what a line before them brought in, and from nothing where there is none', () => {
    expect(short([ask(0, 'adjustmentIn', 2), ask(1, 'writeOff', 2)], 0)).toEqual([]);
    expect(short([ask(0, 'writeOff', 2)], 0)).toEqual([['0', 0]]);
  });

  it('are told apart by their item, and named in their order in the document', () => {
    const both = [ask(0, 'writeOff', 9, 'paper'), ask(1, 'writeOff', 9)];
    expect(short(both, 0).map(([key]) => key)).toEqual(['0', '1']);
    const there = new Map([
      ['paper', 9],
      ['pen', 4],
    ]);
    expect([...shortOnHand(both, (itemId) => there.get(itemId))]).toEqual([['1', 4]]);
  });

  it('are none of an item whose figure is not known, whatever its lines bring in', () => {
    expect(short([ask(0, 'writeOff', 2)], undefined)).toEqual([]);
    expect(short([ask(0, 'adjustmentIn', 1), ask(1, 'writeOff', 2)], undefined)).toEqual([]);
  });

  const at = (
    base: AdministrationStockAdjustmentLineDto,
    over: Partial<AdministrationStockAdjustmentLineDto>,
  ): AdministrationStockAdjustmentLineDto => ({ ...base, ...over });

  it('are marked on the record by the line, from what its lines that take out say is there', () => {
    expect(shortNow(adjustmentPending())).toEqual(new Map());
    // One item over three lines: the first brings in, and says nothing of what is there.
    const lines = [
      at(lineIn, { itemId: 'i-2', qty: 1 }),
      at(lineOut, { qty: 4 }),
      at(lineWriteOff, { itemId: 'i-2', qty: 1, onHandQty: 3 }),
    ];
    expect([...shortNow({ lines })]).toEqual([['ln-3', 0]]);
    expect([...shortNow({ lines: [at(lineOut, { qty: 4 })] })]).toEqual([['ln-2', 3]]);
  });

  it('are none once the document has ended, whose lines say nothing of the store', () => {
    expect(shortNow(adjustmentDetail())).toEqual(new Map());
    expect(shortNow({ lines: [at(lineOut, { qty: 4, onHandQty: null })] })).toEqual(new Map());
  });
});

describe('what a write-off has to show for it', () => {
  const need = (
    ...states: AdministrationStockDocumentFileDto['scanStatus'][]
  ): ReturnType<typeof evidenceNeed> =>
    evidenceNeed({
      lines: [lineIn, lineWriteOff],
      attachments: states.map((scanStatus) => evidenceFile({ scanStatus })),
    });

  it('is a file, and one that waits for its scan is one', () => {
    expect(need()).toBe('needed');
    expect(need('pending')).toBeNull();
    expect(need('clean')).toBeNull();
  });

  it('is another one where none can be opened: each found infected, or gone', () => {
    expect(need('blocked')).toBe('neededOther');
    expect(need(null)).toBe('neededOther');
    expect(need('blocked', null)).toBe('neededOther');
    expect(need('blocked', 'pending')).toBeNull();
  });

  it('is asked of nothing else', () => {
    expect(evidenceNeed({ lines: [lineIn, lineOut], attachments: [] })).toBeNull();
    expect(evidenceNeed({ lines: [], attachments: [] })).toBeNull();
  });
});

describe('an act no answer came to', () => {
  it('is a submission since the press once its day moved: a returned draft keeps the one before', () => {
    const now = adjustmentPending();
    expect(submittedSince(now, adjustmentDraft())).toBe(true);
    expect(submittedSince(adjustmentDraft(), adjustmentDraft())).toBe(false);
    const returned = adjustmentReturned();
    expect(submittedSince(returned, returned)).toBe(false);
    expect(submittedSince({ submittedAt: '2026-12-20T09:00:00.000Z' }, returned)).toBe(true);
  });

  it('is this reader’s decision once a step of the round is in their name', () => {
    const step = (id: string | null): ApprovalTrailDto => {
      const trail = adjustmentTrail();
      return {
        ...trail,
        steps: trail.steps.map((one, index) =>
          index === 0 && id !== null ? { ...one, decidedBy: { id, name: 'سارة نبيل' } } : one,
        ),
      };
    };
    const of = (approvalTrail: ApprovalTrailDto | null, readerId?: string): boolean =>
      decidedByReader(adjustmentPending({ approvalTrail }), readerId);
    expect(of(step('u-1'), 'u-1')).toBe(true);
    expect(of(step('u-2'), 'u-1')).toBe(false);
    expect(of(step(null), 'u-1')).toBe(false);
    expect(of(null, 'u-1')).toBe(false);
    expect(of(step(null))).toBe(false);
  });

  it('or once they settled it, though there is no trail left to ask', () => {
    const posted = adjustmentDetail({ approvalTrail: null, postedByUserId: 'u-1' });
    expect(decidedByReader(posted, 'u-1')).toBe(true);
    expect(decidedByReader(posted, 'u-2')).toBe(false);
    const rejected = adjustmentDetail({ postedByUserId: null, rejectedByUserId: 'u-1' });
    expect(decidedByReader(rejected, 'u-1')).toBe(true);
    expect(decidedByReader(rejected, undefined)).toBe(false);
  });
});

describe('the card of its signed copy (P5.W6a)', () => {
  it('stands while the adjustment takes one, filed or not, and after that for the one it kept', () => {
    for (const status of ADMINISTRATION_STOCK_ADJUSTMENT_STATUSES) {
      expect(showsAdjustmentSignedCopy({ status, signedCopy: null }), status).toBe(
        ADJ_TAKES_SIGNED_COPY[status],
      );
      expect(showsAdjustmentSignedCopy({ status, signedCopy: signedCopy() }), status).toBe(true);
    }
    // One returned for correction keeps what was signed of it, though a draft takes none.
    expect(showsAdjustmentSignedCopy({ status: 'draft', signedCopy: signedCopy() })).toBe(true);
    expect(showsAdjustmentSignedCopy({ status: 'draft', signedCopy: null })).toBe(false);
  });
});
