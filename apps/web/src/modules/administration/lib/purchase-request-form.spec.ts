// A purchase request's editor state and what it sends (P2 plan §4.2, §5, §9.5), against the
// contracts' own schemas: a create sends what is set and every line in the order entered; an edit
// sends only what changed, `lines` whole once any line differs, each kept line with its `lineId` —
// also when its item is changed; a quantity is a whole number from 1 to 1,000,000; a decision's
// cuts lower a line by 0 to what is left of it, are sent only above 0, and never leave nothing; a
// stale save rebases on the request as it now is, its lines merged one by one; and each act on the
// record sends what its contract takes, at the version the dialog holds.
import { describe, expect, it } from 'vitest';
import {
  CancelAdministrationPurchaseRequestSchema,
  CreateAdministrationPurchaseRequestSchema,
  DecideAdministrationPurchaseRequestSchema,
  ReturnAdministrationPurchaseRequestSchema,
  SubmitAdministrationPurchaseRequestSchema,
  UpdateAdministrationPurchaseRequestSchema,
  type AdministrationPurchaseRequestDetailDto,
  type AdministrationPurchaseRequestLineDto,
} from '@ecms/contracts';
import { purchaseRequestDetail, requestLine } from '../purchase-request-fixtures';
import {
  MAX_LINES,
  cancelBody,
  cutProblem,
  cutsLeaveNothing,
  decisionBody,
  decisionCuts,
  leftAfterCut,
  lineRequired,
  newLine,
  qtyOk,
  rebaseAfterStale,
  refusalStands,
  requestChanges,
  requestCreateBody,
  requestFormFrom,
  returnBody,
  submitBody,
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
    // The snapshot names the item and its kind as the line copied it, so a kept line keeps its
    // mark (G1; the owner's answer of 2026-11-29); a line saved before that copy stays unknown.
    expect(form.lines[0]).toMatchObject({ itemCode: 'ITM-00001', stockTracked: true });
    const kinds = requestFormFrom(
      purchaseRequestDetail({
        lines: [
          requestLine({ stockTracked: false }),
          requestLine({ lineId: '6500000000000000000000a3', stockTracked: null }),
        ],
      }),
    ).lines.map((line) => line.stockTracked);
    expect(kinds).toEqual([false, null]);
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

  it('ask nothing-left of cuts within bounds only: a cut too large is its line’s own error', () => {
    // Above what is left on each line — the box beside each says so, not «reject instead».
    expect(cutsLeaveNothing([PAPER, PENS], { [PAPER.lineId]: '12', [PENS.lineId]: '9' })).toBe(
      false,
    );
    // One exact, one too large: still not «nothing left» until the second is corrected.
    expect(cutsLeaveNothing([PAPER, PENS], { [PAPER.lineId]: '10', [PENS.lineId]: '9' })).toBe(
      false,
    );
  });
});

describe('a stale save’s rebase', () => {
  it('judges the next Save against the request as it now is, keeping the reader’s changes over the other save’s', () => {
    // The reader changed the justification; meanwhile another save changed the notes and the date.
    const typed = { ...requestFormFrom(DRAFT), justification: 'نفاد المخزون قبل الجرد' };
    const fresh = purchaseRequestDetail({
      ...DRAFT,
      version: DRAFT.version + 1,
      neededBy: '2026-12-20',
      notes: 'يُسلَّم للمخزن الرئيسي',
    });
    const rebased = rebaseAfterStale(DRAFT, typed, fresh);
    expect(rebased.base).toBe(fresh);
    expect(rebased.form).toMatchObject({
      justification: 'نفاد المخزون قبل الجرد',
      notes: 'يُسلَّم للمخزن الرئيسي',
      neededBy: '2026-12-20',
    });
    // The next Save: the fresh version, and only the reader's own change — never undoing the other.
    const next = { ...requestChanges(rebased.form, rebased.base), version: rebased.base.version };
    expect(next).toEqual({ justification: 'نفاد المخزون قبل الجرد', version: DRAFT.version + 1 });
    expect(UpdateAdministrationPurchaseRequestSchema.safeParse(next).success).toBe(true);
  });

  describe('over the lines', () => {
    const TONER = requestLine({
      lineId: '6500000000000000000000a3',
      itemId: '6500000000000000000000b3',
      itemCode: 'ITM-00003',
      qty: 2,
    });
    const opened = requestFormFrom(DRAFT);
    const [paper, pens] = [opened.lines[0]!, opened.lines[1]!];
    const mine = { ...newLine(1), itemId: '6500000000000000000000b8', qty: '4' };
    /** What the form holds once the other save left `theirs` and this reader had typed `typed`. */
    const merged = (typed: typeof opened.lines, theirs: AdministrationPurchaseRequestLineDto[]) =>
      rebaseAfterStale(
        DRAFT,
        { ...opened, lines: typed },
        purchaseRequestDetail({ ...DRAFT, version: DRAFT.version + 1, lines: theirs }),
      ).form.lines;
    const held = (lines: typeof opened.lines) =>
      lines.map(({ key, itemId, qty, notes }) => [key, itemId, qty, notes]);

    it('lays each box the reader changed on the line as the other save left it', () => {
      // A note typed on the pens; meanwhile the paper's quantity went up, and the pens' too.
      const lines = merged(
        [paper, { ...pens, notes: 'أزرق' }],
        [
          { ...PAPER, qty: 50 },
          { ...PENS, qty: 8 },
        ],
      );
      expect(held(lines)).toEqual([
        [PAPER.lineId, PAPER.itemId, '50', 'A4'],
        [PENS.lineId, PENS.itemId, '8', 'أزرق'],
      ]);
      // A box both changed keeps the reader's, and one they emptied stays empty.
      const both = merged(
        [{ ...paper, qty: '12', notes: '' }, pens],
        [{ ...PAPER, qty: 50 }, PENS],
      );
      expect(held(both)[0]).toEqual([PAPER.lineId, PAPER.itemId, '12', '']);
    });

    it('takes an item whole from one side: its name, its unit and its kind with it', () => {
      const other = {
        itemId: '6500000000000000000000b9',
        itemCode: 'ITM-00009',
        itemName: { ar: 'كرسي مكتب', en: 'Office chair' },
        unitName: { ar: 'قطعة', en: 'Piece' },
      };
      const theirs = {
        ...PAPER,
        itemId: '6500000000000000000000b7',
        itemCode: 'ITM-00007',
        unitName: { ar: 'علبة', en: 'Box' },
        stockTracked: false,
        qty: 3,
      };
      // Of the same kind as the item before it, so the kind alone does not say it was changed.
      const picked = { ...paper, ...other, stockTracked: PAPER.stockTracked };
      expect(merged([picked, pens], [theirs, PENS])[0]).toEqual({ ...picked, qty: '3' });
      expect(merged([{ ...paper, qty: '12' }, pens], [theirs, PENS])[0]).toEqual({
        ...requestFormFrom(purchaseRequestDetail({ lines: [theirs] })).lines[0],
        qty: '12',
      });
    });

    it('keeps off a line either side took off, and keeps on what each added, the reader’s last', () => {
      // The other save took the paper off and added toner; a note was typed on the paper here.
      const theirs = merged([{ ...paper, notes: 'A3' }, pens, mine], [PENS, TONER]);
      expect(theirs.map((line) => line.key)).toEqual([PENS.lineId, TONER.lineId, mine.key]);
      expect(theirs[2]).toBe(mine);
      // The reader took the paper off; the other save changed it.
      const ours = merged([pens], [{ ...PAPER, qty: 50 }, PENS]);
      expect(ours.map((line) => line.key)).toEqual([PENS.lineId]);
    });

    describe('after a save of this reader’s whose answer never came', () => {
      const chairs = {
        ...newLine(2),
        itemId: '6500000000000000000000b9',
        qty: ' 6 ',
        notes: 'أسود ',
      };
      /** The request as that save left it: `mine` and the chairs under ids the form never learned. */
      const [asMine, asChairs] = [
        requestLine({ lineId: 'c1', itemId: mine.itemId, qty: 4, notes: null }),
        requestLine({ lineId: 'c2', itemId: chairs.itemId, qty: 6, notes: 'أسود' }),
      ];
      const after = (
        typed: typeof opened.lines,
        theirs: AdministrationPurchaseRequestLineDto[],
        unanswered = [mine, chairs],
      ) =>
        rebaseAfterStale(
          DRAFT,
          { ...opened, lines: typed },
          purchaseRequestDetail({ ...DRAFT, version: DRAFT.version + 1, lines: theirs }),
          [{ ...opened, lines: unanswered }],
        ).form.lines.map(({ lineId, qty }) => [lineId, qty.trim()]);

      it('takes its new lines for the ones it stored, and never asks for them twice', () => {
        const all = [PAPER, PENS, asMine, asChairs];
        const once = [
          [PAPER.lineId, '10'],
          [PENS.lineId, '5'],
          ['c1', '4'],
          ['c2', '6'],
        ];
        expect(after([paper, pens, mine, chairs], all)).toEqual(once);
        // Told nothing of such a save, it takes them for another window's, and keeps both.
        expect(after([paper, pens, mine, chairs], all, [])).toHaveLength(6);
      });

      it('lays on the stored line what was changed on it since, and takes it off if it was taken off', () => {
        const all = [PAPER, PENS, asMine, asChairs];
        expect(after([paper, pens, { ...mine, qty: '9' }, chairs], all).slice(2)).toEqual([
          ['c1', '9'],
          ['c2', '6'],
        ]);
        expect(after([paper, pens, chairs], all).slice(2)).toEqual([['c2', '6']]);
        const other = { ...mine, itemId: '6500000000000000000000b7' };
        expect(after([paper, pens, other, chairs], all)[2]).toEqual(['c1', '4']);
      });

      it('answers for one stored line each: another like it, or one that says otherwise, is not its own', () => {
        const twin = { ...mine, key: 'new-3' };
        const alike = { ...asMine, lineId: 'c3' };
        // Two alike were sent and two stored; of one sent, the second is another window's.
        expect(after([paper, pens, mine, twin], [asMine, alike], [mine, twin])).toHaveLength(2);
        expect(after([mine, twin], [asMine], [mine])).toEqual([
          ['c1', '4'],
          [null, '4'],
        ]);
        expect(after([mine], [{ ...asMine, qty: 5 }], [mine])).toEqual([
          ['c1', '5'],
          [null, '4'],
        ]);
      });

      it('keeps a value put back since, on a line and in the request’s own fields', () => {
        const [own, line] = [
          { neededBy: '2026-12-20', justification: 'لجرد آخر العام', notes: 'عاجل' },
          { qty: 6, notes: 'أزرق' },
        ];
        const sent = {
          ...opened,
          ...own,
          notes: ' عاجل',
          lines: [{ ...paper, ...line, qty: '6' }, pens, mine],
        };
        const stored = { ...DRAFT, ...own, lines: [{ ...PAPER, ...line }, PENS, asMine] };
        const [fresh, typed] = [
          purchaseRequestDetail(stored),
          { ...opened, lines: [paper, pens, mine] },
        ];
        const next = rebaseAfterStale(DRAFT, typed, fresh, [sent]).form;
        expect({ ...next, lines: [] }).toEqual({ ...opened, lines: [] });
        expect(next.lines[0]).toEqual(paper);
        expect(next.lines.map(({ lineId, qty }) => [lineId, qty])).toEqual([
          [PAPER.lineId, '10'],
          [PENS.lineId, '5'],
          ['c1', '4'],
        ]);
        // Changed again in another window since, a value left as it was opened is theirs.
        const raised = { ...stored, notes: 'لاحقًا', lines: [{ ...PAPER, qty: 7 }, PENS, asMine] };
        const later = rebaseAfterStale(DRAFT, typed, purchaseRequestDetail(raised), [sent]).form;
        expect([later.notes, later.lines[0]?.qty]).toEqual(['لاحقًا', '7']);
        // A box of the line that window changed says nothing of the line's other boxes.
        const other = { ...mine, itemId: '6500000000000000000000b7' };
        const both = {
          ...sent,
          lines: [
            { ...paper, qty: '06' },
            { ...pens, itemId: other.itemId },
          ],
        };
        const noted = purchaseRequestDetail({
          ...stored,
          lines: [
            { ...PAPER, qty: 6, notes: 'مستعجل' },
            { ...PENS, itemId: other.itemId, qty: 8 },
          ],
        });
        const back = { ...opened, lines: [paper, pens] };
        expect(rebaseAfterStale(DRAFT, back, noted, [both]).form.lines).toMatchObject([
          { qty: '10', notes: 'مستعجل' },
          { itemId: PENS.itemId, itemCode: PENS.itemCode, qty: '8' },
        ]);
        // Nor does what was sent on another line.
        const fives = [{ ...PAPER, qty: PENS.qty }, PENS];
        expect(after([paper, pens], fives, [paper, pens])[0]).toEqual([PAPER.lineId, '5']);
      });

      it('never takes a stored line for a new one that says the same as it', () => {
        const like = { ...paper, key: 'new-1', lineId: null };
        const all = [PAPER, { ...PAPER, lineId: 'c1' }];
        expect(after([paper, like], all, [paper, like])).toEqual([
          [PAPER.lineId, '10'],
          ['c1', '10'],
        ]);
        // The stored one taken off since: it goes, and the new one stays under its own id.
        expect(after([like], all, [like, paper])).toEqual([['c1', '10']]);
        // The stored one changed by both, a line like it from another window is not it either.
        const theirs = [
          { ...PAPER, qty: 12 },
          { ...PAPER, lineId: 'c1' },
        ];
        expect(after([{ ...paper, qty: '11' }], theirs, [paper])).toEqual([
          [PAPER.lineId, '11'],
          ['c1', '10'],
        ]);
        // Stored without it, the new one is still to be sent.
        expect(after([paper, like], [PAPER], [paper, like])).toEqual([
          [PAPER.lineId, '10'],
          [null, '10'],
        ]);
      });

      it('keeps the card of a line it finds stored, and finds it by its id the next time', () => {
        const fresh = purchaseRequestDetail({ ...DRAFT, lines: [asMine] });
        const form = { ...opened, lines: [mine] };
        const once = rebaseAfterStale(DRAFT, form, fresh, [form]);
        expect(once.form.lines).toMatchObject([{ key: mine.key, lineId: 'c1' }]);
        const raised = { ...fresh, lines: [{ ...asMine, qty: 30 }] };
        const twice = rebaseAfterStale(once.base, once.form, raised).form.lines;
        expect(twice).toMatchObject([{ key: mine.key, lineId: 'c1', qty: '30' }]);
        // Its own next save, unanswered too, names it by both.
        const sent = { ...once.form, lines: twice };
        const again = rebaseAfterStale(once.base, sent, raised, [sent]).form.lines;
        expect(again).toEqual(twice);
      });
    });

    it('is sent as the contract takes it, naming only lines the request still has', () => {
      const fresh = purchaseRequestDetail({
        ...DRAFT,
        version: DRAFT.version + 1,
        lines: [PENS, TONER],
      });
      const typed = { ...opened, lines: [{ ...paper, notes: 'A3' }, { ...pens, qty: '6' }, mine] };
      const next = requestChanges(rebaseAfterStale(DRAFT, typed, fresh).form, fresh);
      expect(next.lines).toMatchObject([
        { lineId: PENS.lineId, qty: 6 },
        { lineId: TONER.lineId, qty: 2 },
        { itemId: mine.itemId, qty: 4 },
      ]);
      expect(
        UpdateAdministrationPurchaseRequestSchema.safeParse({ ...next, version: 4 }).success,
      ).toBe(true);
    });
  });
});

describe('whether a refused line’s words still stand', () => {
  const form = requestFormFrom(DRAFT);
  const [paper, pens] = form.lines;
  const asSent = refusalStands(form.lines, form);
  /** The rule once line 0 — the paper — holds something else. */
  const withPaper = (over: Partial<(typeof form.lines)[number]>) =>
    refusalStands(form.lines, {
      ...form,
      lines: form.lines.map((line) => (line === paper ? { ...line, ...over } : line)),
    });

  it('finds the line by what was sent, wherever it stands now, and gives it up once it is taken off', () => {
    const moved = refusalStands(form.lines, { ...form, lines: [...form.lines].reverse() });
    for (const part of ['itemId', 'lineId', 'qty'] as const) {
      expect(asSent({ line: 0, part }), part).toBe(true);
      expect(moved({ line: 0, part }), part).toBe(true);
      const removed = refusalStands(form.lines, { ...form, lines: form.lines.slice(1) });
      expect(removed({ line: 0, part }), part).toBe(false);
      expect(removed({ line: 1, part }), part).toBe(true);
    }
    expect(pens?.key).toBe(PENS.lineId);
    // An index nothing was sent at.
    expect(asSent({ line: 9, part: 'itemId' })).toBe(false);
  });

  it('is answered by a change to what was refused, and by no other', () => {
    const item = withPaper({ itemId: 'b-9' });
    expect(item({ line: 0, part: 'itemId' })).toBe(false);
    expect(item({ line: 0, part: 'qty' })).toBe(true);
    const qty = withPaper({ qty: '7' });
    expect(qty({ line: 0, part: 'qty' })).toBe(false);
    expect(qty({ line: 0, part: 'itemId' })).toBe(true);
    // A line the request no longer has is answered by taking it off alone.
    expect(withPaper({ itemId: 'b-9', qty: '7' })({ line: 0, part: 'lineId' })).toBe(true);
    // Typed back, the refused value is refused again.
    expect(withPaper({ qty: '10' })({ line: 0, part: 'qty' })).toBe(true);
  });

  it('is never answered on this form where it names none of its lines', () => {
    expect(asSent(null)).toBe(true);
    expect(asSent({ cut: 0 })).toBe(true);
  });
});

describe('what each act on the record sends', () => {
  const LIVE = purchaseRequestDetail({
    status: 'pendingApproval',
    version: 7,
    lines: [PAPER, PENS],
  });

  it('submits at the draft’s version', () => {
    const body = submitBody({ ...DRAFT, version: 3 });
    expect(body).toEqual({ version: 3 });
    expect(SubmitAdministrationPurchaseRequestSchema.safeParse(body).success).toBe(true);
  });

  it('decides at the live version; a rejection keeps its comment and sends no cut', () => {
    const rejected = decisionBody('rejected', 'لا توجد ميزانية', LIVE, { [PAPER.lineId]: '2' });
    expect(rejected).toEqual({ decision: 'rejected', comment: 'لا توجد ميزانية', version: 7 });
    expect(DecideAdministrationPurchaseRequestSchema.safeParse(rejected).success).toBe(true);
    const approved = decisionBody('approved', '  ', LIVE, { [PENS.lineId]: '2' });
    expect(approved).toEqual({
      decision: 'approved',
      comment: null,
      version: 7,
      cuts: [{ lineId: PENS.lineId, qty: 2 }],
    });
    expect(DecideAdministrationPurchaseRequestSchema.safeParse(approved).success).toBe(true);
    // No cut typed: none is sent.
    expect(decisionBody('approved', '', LIVE, {})).not.toHaveProperty('cuts');
  });

  it('sends no decision while a cut is out of its line’s bounds', () => {
    expect(decisionBody('approved', '', LIVE, { [PAPER.lineId]: '11' })).toBeNull();
    expect(decisionBody('approved', '', LIVE, { [PAPER.lineId]: '1.5' })).toBeNull();
    // A rejection sends no cut, so a stray one typed before switching does not hold it.
    expect(decisionBody('rejected', 'لا', LIVE, { [PAPER.lineId]: '11' })).not.toBeNull();
  });

  it('returns at the live version with its reason, trimmed', () => {
    const body = returnBody(LIVE, '  خفّضوا الكمية ');
    expect(body).toEqual({ version: 7, reason: 'خفّضوا الكمية' });
    expect(ReturnAdministrationPurchaseRequestSchema.safeParse(body).success).toBe(true);
  });

  it('cancels with a reason wherever one is asked, and with none on a draft that never took a number', () => {
    for (const request of [
      LIVE,
      { ...DRAFT, status: 'draft' as const, number: 'PR-2026-000014' },
      { ...LIVE, status: 'approved' as const },
    ]) {
      const body = cancelBody(request, ' اشتُري من خارج النظام ');
      expect(body).toEqual({ version: request.version, reason: 'اشتُري من خارج النظام' });
      expect(CancelAdministrationPurchaseRequestSchema.safeParse(body).success).toBe(true);
    }
    const fresh = cancelBody({ ...DRAFT, status: 'draft', number: null }, 'لا يُرسل');
    expect(fresh).toEqual({ version: DRAFT.version });
    expect(CancelAdministrationPurchaseRequestSchema.safeParse(fresh).success).toBe(true);
  });
});
