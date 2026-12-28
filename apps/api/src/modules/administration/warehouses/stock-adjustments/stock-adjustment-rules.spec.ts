// The adjustment's pure rules (P5 plan §4.2–§4.4): each refusal with its code, the field it stands at
// and its word, every failed line at once; what a draft lacks to be submitted, its evidence among it;
// when a cancel needs its reason; why one has no paper; which lines take stock out, and what the ledger is
// handed; when a signed copy is older than what is decided on; and what a record offers a reader, by the
// keys they hold, where those reach and their place on the chain.
import {
  ADMINISTRATION_STOCK_ADJUSTMENT_DRAFT_PROBLEMS,
  ADMINISTRATION_STOCK_ADJUSTMENT_KINDS,
  ADMINISTRATION_STOCK_ADJUSTMENT_STATUSES,
  ADMINISTRATION_STOCK_ADJUSTMENT_SUBMIT_PROBLEMS,
  ADMINISTRATION_STOCK_DOCUMENT_PRINT_PROBLEMS,
  type ScanStatus,
} from '@ecms/contracts';
import { Types } from 'mongoose';
import { describe, expect, it } from 'vitest';
import { InternalError, type AppError } from '../../../../shared/errors';
import type { AdministrationStockAdjustmentLineSub } from './stock-adjustment.model';
import {
  cancelReasonRefusal,
  draftRefusal,
  invalidTransition,
  printRefusal,
  retiredStoreRefusal,
  signedCopyIsStale,
  stockAdjustmentActions,
  stockLegsOf,
  stockSourceOf,
  submissionRefusal,
  takesStockOut,
  type SubmittedAdjustmentLine,
} from './stock-adjustment-rules';

/** A refusal as the screen reads it: its status and code, then each `field · code`. */
const told = (refusal: AppError | null): string[] | null =>
  refusal === null
    ? null
    : [
        `${String(refusal.httpStatus)} ${refusal.code}`,
        ...(refusal.details ?? []).map(({ field, code }) => `${field ?? ''} · ${code}`),
      ];

const CREATE = 'administrationStockAdjustment.create';
const APPROVE = 'administrationStockAdjustment.approve';
const VIEW = 'administrationStockAdjustment.view';
const OVERRIDE = 'approval.override';
const STORED = '64a000000000000000000011';
const OTHER = '64a000000000000000000012';

describe('the refusals', () => {
  it('names the status an act may not start from', () => {
    expect(told(invalidTransition('posted'))).toEqual([
      '422 ADMINISTRATION_INVALID_TRANSITION',
      'status · posted',
    ]);
  });

  it('prints none that neither waits nor is posted, by its status, in the contract’s word', () => {
    const [word] = ADMINISTRATION_STOCK_DOCUMENT_PRINT_PROBLEMS;
    expect(told(printRefusal())).toEqual([
      '422 ADMINISTRATION_TRANSITION_BLOCKED',
      `status · ${word}`,
    ]);
  });

  it('writes on no retired store', () => {
    expect(retiredStoreRefusal({ isActive: true })).toBeNull();
    expect(told(retiredStoreRefusal({ isActive: false }))).toEqual([
      '422 ADMINISTRATION_REFERENCE_INACTIVE',
      'warehouseId · inactive',
    ]);
  });
});

describe('the lines a draft sends', () => {
  const stored = new Set([STORED, OTHER]);

  it('stands with none, with new ones, and with its own', () => {
    expect(draftRefusal([], stored)).toBeNull();
    expect(
      draftRefusal(
        [
          { lineId: STORED, stockTracked: true },
          { stockTracked: true },
          { stockTracked: true },
          { lineId: OTHER, stockTracked: true },
        ],
        stored,
      ),
    ).toBeNull();
  });

  it('names every line that fails, at its place, and every rule it fails', () => {
    expect(
      told(
        draftRefusal(
          [
            { stockTracked: false },
            { lineId: STORED, stockTracked: true },
            { lineId: STORED, stockTracked: false },
            { lineId: '64a0000000000000000000ff', stockTracked: true },
          ],
          stored,
        ),
      ),
    ).toEqual([
      '422 ADMINISTRATION_TRANSITION_BLOCKED',
      'lines.0.itemId · notStocked',
      'lines.2.lineId · duplicateLine',
      'lines.2.itemId · notStocked',
      'lines.3.lineId · unknownLine',
    ]);
  });

  it('says a line of nobody’s twice as what it is, and speaks the contract’s words alone', () => {
    const stray = { lineId: STORED, stockTracked: true };
    const answer = told(draftRefusal([stray, stray], new Set())) ?? [];
    expect(answer.slice(1)).toEqual([
      'lines.0.lineId · unknownLine',
      'lines.1.lineId · unknownLine',
    ]);
    expect([...ADMINISTRATION_STOCK_ADJUSTMENT_DRAFT_PROBLEMS].sort()).toEqual([
      'duplicateLine',
      'notStocked',
      'unknownLine',
    ]);
  });
});

describe('what a draft lacks to be submitted (§4.2)', () => {
  const line = (over: Partial<SubmittedAdjustmentLine> = {}): SubmittedAdjustmentLine => ({
    kind: 'adjustmentOut',
    reasonCode: 'entryCorrection',
    reason: null,
    stockTracked: true,
    unitChanged: false,
    ...over,
  });
  const writeOff = line({ kind: 'writeOff', reasonCode: 'damaged' });
  const BLOCKED = '422 ADMINISTRATION_TRANSITION_BLOCKED';

  it('is nothing for a line that says why, and none of it is what the store holds', () => {
    expect(submissionRefusal([line()], [])).toBeNull();
    expect(submissionRefusal([line({ reasonCode: 'other', reason: 'فرق جرد' })], [])).toBeNull();
    expect(
      submissionRefusal([line({ kind: 'adjustmentIn', reasonCode: 'samples' })], []),
    ).toBeNull();
  });

  it('is told all at once, each at its place, in the contract’s words', () => {
    expect(told(submissionRefusal([], []))).toEqual([BLOCKED, 'lines · noLines']);
    const everything = told(
      submissionRefusal(
        [
          line(),
          line({ reasonCode: 'other' }),
          { ...writeOff, stockTracked: false },
          { ...writeOff, reasonCode: 'other', unitChanged: true },
        ],
        [],
      ),
    );
    expect(everything).toEqual([
      BLOCKED,
      'lines.1.reason · required',
      'lines.2.itemId · notStocked',
      'lines.3.itemId · unitChanged',
      'lines.3.reason · required',
      'attachments · evidenceMissing',
    ]);
    const words = new Set(
      [...(everything ?? []).slice(1), 'lines · noLines'].map((row) => row.split(' · ')[1]),
    );
    expect(words).toEqual(
      new Set(['notStocked', ...ADMINISTRATION_STOCK_ADJUSTMENT_SUBMIT_PROBLEMS]),
    );
  });

  it('asks what was written off for something to show (OD-76 A): a file, unless it is infected or gone', () => {
    const missing = [BLOCKED, 'attachments · evidenceMissing'];
    const cases: [string, (ScanStatus | null)[], string[] | null][] = [
      ['no file', [], missing],
      ['one that is clean', ['clean'], null],
      // An approver sees beside it that it waits for its scan.
      ['one that waits for its scan', ['pending'], null],
      ['an infected one', ['blocked'], missing],
      ['one that Files no longer gives', [null], missing],
      ['none that opens', ['blocked', null], missing],
      ['an infected one and a clean one', ['blocked', 'clean'], null],
    ];
    for (const [what, scans, answer] of cases) {
      expect(told(submissionRefusal([line(), writeOff], scans)), what).toEqual(answer);
    }
    // It is the write-off's alone: whatever else is put right needs no picture.
    for (const scans of [[], ['blocked'], [null]] as (ScanStatus | null)[][]) {
      expect(submissionRefusal([line(), line({ kind: 'adjustmentIn' })], scans)).toBeNull();
    }
  });
});

describe('the reason of a cancel', () => {
  const NUMBER = 'ADJ-2026-000001';

  it('is asked once the adjustment took a number, a draft that was returned among them', () => {
    expect(cancelReasonRefusal({ status: 'draft', number: null }, undefined)).toBeNull();
    for (const status of ['draft', 'pendingApproval'] as const) {
      expect(told(cancelReasonRefusal({ status, number: NUMBER }, undefined)), status).toEqual([
        '422 ADMINISTRATION_REASON_REQUIRED',
        'reason · required',
      ]);
      expect(cancelReasonRefusal({ status, number: NUMBER }, 'سُجّلت مرتين'), status).toBeNull();
    }
  });

  it('is asked of what waits on a decision by the table’s own row, whatever its number', () => {
    expect(
      told(cancelReasonRefusal({ status: 'pendingApproval', number: null }, undefined)),
    ).toEqual(['422 ADMINISTRATION_REASON_REQUIRED', 'reason · required']);
  });
});

it('a line takes stock out by the ledger’s own table: a decrease and a write-off', () => {
  expect(ADMINISTRATION_STOCK_ADJUSTMENT_KINDS.filter(takesStockOut)).toEqual([
    'adjustmentOut',
    'writeOff',
  ]);
});

describe('what the ledger is handed (P5 plan §7.6)', () => {
  const STORE = new Types.ObjectId();
  const stored = (over: Partial<AdministrationStockAdjustmentLineSub> = {}) =>
    ({
      _id: new Types.ObjectId(),
      kind: 'writeOff',
      itemId: new Types.ObjectId(),
      itemCode: 'ITM-00001',
      itemName: { ar: 'ورق تصوير', en: 'Copy paper' },
      unitId: new Types.ObjectId(),
      unitName: null,
      qty: 3,
      reasonCode: 'damaged',
      reason: null,
      notes: 'الرف الثاني',
      ...over,
    }) as AdministrationStockAdjustmentLineSub;

  it('is each line at its place, in the unit it was approved in, from the adjustment’s store, and no cost', () => {
    const lines = [
      stored(),
      stored({ kind: 'adjustmentIn', qty: 7, reasonCode: 'other', reason: 'وُجد في الجرد' }),
    ];
    expect(stockLegsOf({ warehouseId: STORE, lines })).toEqual(
      lines.map((line, index) => ({
        index,
        lineId: line._id,
        warehouseId: STORE,
        itemId: line.itemId,
        itemCode: line.itemCode,
        unitId: line.unitId,
        kind: line.kind,
        qty: line.qty,
        reasonCode: line.reasonCode,
        reason: line.reason,
        unitCostMinor: null,
        currency: null,
      })),
    );
  });

  it('names the adjustment by the number it was submitted under, and is refused as our own fault without one', () => {
    const _id = new Types.ObjectId();
    expect(stockSourceOf({ _id, number: 'ADJ-2026-000001' })).toEqual({
      docType: 'stockAdjustment',
      docId: _id,
      docNumber: 'ADJ-2026-000001',
    });
    expect(() => stockSourceOf({ _id, number: null })).toThrow(InternalError);
  });
});

describe('a signed copy older than what is decided on (P5 plan §4.3)', () => {
  const at = (minute: number) => new Date(Date.UTC(2026, 11, 24, 9, minute));
  const copy = (minute: number) => ({
    fileId: new Types.ObjectId(),
    fileName: 'تسوية موقعة.pdf',
    mime: 'application/pdf',
    size: 1,
    uploadedAt: at(minute),
  });

  it('is one filed before the latest submission, and no other', () => {
    expect(signedCopyIsStale({ signedCopy: copy(9), submittedAt: at(10) })).toBe(true);
    expect(signedCopyIsStale({ signedCopy: copy(10), submittedAt: at(10) })).toBe(false);
    expect(signedCopyIsStale({ signedCopy: copy(11), submittedAt: at(10) })).toBe(false);
    expect(signedCopyIsStale({ signedCopy: null, submittedAt: at(10) })).toBe(false);
  });
});

describe('what a record offers (P5 plan §4.4)', () => {
  const [WRITER, READER] = ['64a0000000000000000000a1', '64a0000000000000000000a2'].map(
    (id) => new Types.ObjectId(id),
  ) as [Types.ObjectId, Types.ObjectId];
  type Facts = Parameters<typeof stockAdjustmentActions>[1];
  /** The acts of an adjustment that WRITER wrote and submitted, as READER has them. */
  const offered = (
    status: (typeof ADMINISTRATION_STOCK_ADJUSTMENT_STATUSES)[number],
    held: string[],
    facts: Partial<Facts> = {},
  ) =>
    stockAdjustmentActions(
      { status, createdBy: WRITER, submittedBy: WRITER, approvalSteps: [] },
      {
        userId: String(READER),
        holds: (key) => held.includes(key),
        reaches: (key) => held.includes(key),
        loads: (key) => held.includes(key),
        place: null,
        ...facts,
      },
    );
  const deciding = { viewerMayDecide: true, viewerMayOverride: false };

  it('offers a writer of the branch what the status allows, and what has ended nothing', () => {
    const enabled = { permission: CREATE, enabled: true, reason: null };
    const answers = ADMINISTRATION_STOCK_ADJUSTMENT_STATUSES.map((status) => [
      status,
      offered(status, [CREATE]),
    ]);
    expect(Object.fromEntries(answers)).toEqual({
      draft: [
        { key: 'edit', ...enabled },
        { key: 'submit', ...enabled },
        { key: 'cancel', ...enabled },
      ],
      pendingApproval: [
        { key: 'signedCopy', ...enabled },
        { key: 'cancel', ...enabled },
      ],
      posted: [{ key: 'signedCopy', ...enabled }],
      rejected: [],
      cancelled: [],
    });
  });

  it('shows an act whose key does not reach the store’s branch, and says why it is held back', () => {
    const held = { permission: CREATE, enabled: false, reason: 'outOfReach' };
    expect(offered('draft', [CREATE], { reaches: () => false })).toEqual([
      { key: 'edit', ...held },
      { key: 'submit', ...held },
      { key: 'cancel', ...held },
    ]);
    // Finding the record is enough to print it, and to change nothing of it.
    expect(offered('pendingApproval', [CREATE], { reaches: () => false })).toEqual([
      { key: 'signedCopy', ...held },
      { key: 'cancel', ...held },
    ]);
  });

  it('offers whoever stands on the rung its decision and its return, while it waits and never after', () => {
    const enabled = { permission: APPROVE, enabled: true, reason: null };
    const answers = ADMINISTRATION_STOCK_ADJUSTMENT_STATUSES.map((status) => [
      status,
      offered(status, [APPROVE], { place: deciding }),
    ]);
    expect(Object.fromEntries(answers)).toEqual({
      draft: [],
      pendingApproval: [
        { key: 'decide', ...enabled },
        { key: 'return', ...enabled },
      ],
      posted: [],
      rejected: [],
      cancelled: [],
    });
    // The branch is not asked: a rung may be held below it.
    expect(
      offered('pendingApproval', [APPROVE], { place: deciding, reaches: () => false }).map(
        ({ enabled: open }) => open,
      ),
    ).toEqual([true, true]);
  });

  it('says why a decision is held back: out of the reader’s reach, their own document, or not their step', () => {
    const why = (facts: Partial<Facts>, held = [APPROVE]) =>
      offered('pendingApproval', held, facts).map(
        ({ key, permission, reason }) => `${key} ${permission} ${String(reason)}`,
      );
    expect(why({ place: deciding, loads: () => false })).toEqual([
      `decide ${APPROVE} outOfReach`,
      `return ${APPROVE} outOfReach`,
    ]);
    expect(why({ place: deciding, userId: String(WRITER) })).toEqual([
      `decide ${APPROVE} separationOfDuties`,
      `return ${APPROVE} separationOfDuties`,
    ]);
    // A later rung's holder, and one whose record opens with no trail.
    for (const place of [{ viewerMayDecide: false, viewerMayOverride: false }, null]) {
      expect(why({ place })).toEqual([
        `decide ${APPROVE} notYourStep`,
        `return ${APPROVE} notYourStep`,
      ]);
    }
    // The override stands in, under its own name.
    expect(why({ place: { viewerMayDecide: false, viewerMayOverride: true } }, [OVERRIDE])).toEqual(
      [`decide ${OVERRIDE} null`, `return ${OVERRIDE} null`],
    );
  });

  it('offers its form to whoever reads it, while it waits and once it is posted, though their key does not reach the branch', () => {
    const enabled = { permission: VIEW, enabled: true, reason: null };
    // A key held over a department opens the record and reaches no branch.
    const answers = ADMINISTRATION_STOCK_ADJUSTMENT_STATUSES.map((status) => [
      status,
      offered(status, [VIEW], { reaches: () => false }),
    ]);
    expect(Object.fromEntries(answers)).toEqual({
      draft: [],
      pendingApproval: [{ key: 'print', ...enabled }],
      posted: [{ key: 'print', ...enabled }],
      rejected: [],
      cancelled: [],
    });
    // Whoever opens the record by another key, and whose own `.view` does not find it, prints nothing.
    expect(offered('posted', [VIEW], { loads: () => false })).toEqual([
      { key: 'print', permission: VIEW, enabled: false, reason: 'outOfReach' },
    ]);
  });

  it('shows a reader without the key no act at all', () => {
    expect(offered('draft', [VIEW])).toEqual([]);
  });
});
