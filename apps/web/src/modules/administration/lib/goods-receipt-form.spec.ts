// A goods receipt's editor state and what it sends (P5 plan §4.2, §6.12, §9.4; P5.W3b), against the
// contracts' own schemas: the order's lines as cards; an accepted count that follows what was delivered
// until somebody types in it; what is still to come, which may not be known; a reason that goes with what was
// refused; what holds Save; an edit that sends only what changed and never the order or the store; a stale
// save rebased on the draft as it now is, line by line; and a refusal found by the line that was sent.
import { describe, expect, it } from 'vitest';
import {
  AdministrationGoodsReceiptLineSchema,
  CreateAdministrationGoodsReceiptSchema,
  UpdateAdministrationGoodsReceiptSchema,
  type AdministrationGoodsReceiptDetailDto,
  type AdministrationPurchaseOrderStatus,
} from '@ecms/contracts';
import {
  receiptDraft,
  receiptLine,
  receivableLine,
  receivableOrder,
} from '../goods-receipt-fixtures';
import {
  DELIVERY_NOTE_MAX,
  acceptedOverToCome,
  acceptedShown,
  deliveredOverToCome,
  reasonMissing,
  rebaseReceipt,
  receiptAsShown,
  receiptCards,
  receiptChanges,
  receiptCreateBody,
  receiptErrors,
  receiptFormFrom,
  receiptLineTyped,
  receiptRefusalStands,
  receiptRefusalUnanswered,
  refusedQty,
  sentReceiptLines,
  toComeOf,
  withReceiptLine,
  type ReceiptForm,
  type ReceiptLineChange,
  type ReceiptLineForm,
  type ShownReceipt,
  type ShownReceiptLine,
  type ToCome,
} from './goods-receipt-form';

const G = 'administration.goodsReceipts';

/** An id as the contracts take one, told apart by its last two characters. */
const oid = (last: string): string => `65${'0'.repeat(20)}${last}`;

const AT = { purchaseOrderId: oid('f1'), warehouseId: oid('e1') };
const PAPER = { poLineId: oid('a1'), itemId: oid('b1') };
const PENS = {
  poLineId: oid('a2'),
  itemId: oid('b2'),
  itemCode: 'ITM-00002',
  itemName: { ar: 'أقلام جاف', en: 'Ballpoint pens' },
  unitName: { ar: 'علبة', en: 'Box' },
};
const TONER = {
  poLineId: oid('a3'),
  itemId: oid('b3'),
  itemCode: 'ITM-00003',
  itemName: { ar: 'حبر طابعة', en: 'Toner' },
  unitName: null,
};

/** What the order still brings to the store: 60 reams, 20 boxes and 5 toners. */
const DUE = receivableOrder({
  ...AT,
  lines: [
    receivableLine(PAPER),
    receivableLine({ ...PENS, toComeQty: 20 }),
    receivableLine({ ...TONER, toComeQty: 5 }),
  ],
});
/** Fifty reams taken in whole, and twelve boxes of which two were refused in words. */
const DRAFT = receiptDraft({
  ...AT,
  deliveryNoteNo: 'DN-77',
  notes: null,
  lines: [
    receiptLine(PAPER),
    receiptLine({
      ...PENS,
      lineId: 'gl-2',
      deliveredQty: 12,
      acceptedQty: 10,
      rejectedQty: 2,
      reasonCode: 'other',
      reason: 'لون غير مطلوب',
      notes: 'على دفعتين',
      toComeQty: 20,
    }),
  ],
});
const EMPTY = receiptFormFrom(null);
const opened = receiptFormFrom(DRAFT);

const lineOf = <L extends { poLineId: string }>(
  { lines }: { lines: readonly L[] },
  { poLineId }: { poLineId: string },
): L => {
  const found = lines.find((line) => line.poLineId === poLineId);
  if (found === undefined) throw new Error(`no line ${poLineId}`);
  return found;
};
/** What is to come by the group alone, as a new receipt reads it. */
const due: ToCome = toComeOf(DUE, null);
const unknown: ToCome = () => null;

/** A new receipt on the three cards, with these keys typed, as it stands on screen. */
const typing = (
  changes: readonly (readonly [{ poLineId: string }, ReceiptLineChange])[],
  toCome: ToCome = due,
  over: Partial<ReceiptForm> = {},
): ShownReceipt => edited(EMPTY, changes, toCome, null, over);
/** A form with these keys typed on its cards, as it stands on screen. */
const edited = (
  from: ReceiptForm,
  changes: readonly (readonly [{ poLineId: string }, ReceiptLineChange])[],
  toCome: ToCome = due,
  base: AdministrationGoodsReceiptDetailDto | null = DRAFT,
  over: Partial<ReceiptForm> = {},
): ShownReceipt => {
  const held = changes.reduce(
    (form, [at, change]) =>
      withReceiptLine(form, lineOf({ lines: receiptCards(form, DUE, base) }, at), change),
    { ...from, ...over },
  );
  return receiptAsShown({ ...held, lines: receiptCards(held, DUE, base) }, toCome);
};
/** One card of a new receipt, with these keys typed one after another. */
const typedLine = (...changes: ReceiptLineChange[]): ShownReceiptLine =>
  lineOf(typing(changes.map((change) => [PAPER, change] as const)), PAPER);
const counts = ({ delivered, accepted }: ReceiptLineForm): [string, string | null] => [
  delivered,
  accepted,
];
const createTaken = (body: unknown): boolean =>
  CreateAdministrationGoodsReceiptSchema.safeParse(body).success;
const editTaken = (changes: object): boolean =>
  UpdateAdministrationGoodsReceiptSchema.safeParse({ ...changes, version: 2 }).success;

describe('the form a receipt opens with', () => {
  it('is empty for a new one, and holds the draft as it is for an edit', () => {
    expect(EMPTY).toEqual({ deliveryNoteNo: '', notes: '', lines: [] });
    expect(opened).toMatchObject({ deliveryNoteNo: 'DN-77', notes: '' });
    expect(opened.lines).toEqual([
      {
        poLineId: PAPER.poLineId,
        itemId: PAPER.itemId,
        itemCode: 'ITM-00001',
        itemName: { ar: 'ورق تصوير', en: 'Copy paper' },
        unitName: { ar: 'رزمة', en: 'Ream' },
        delivered: '50',
        // Theirs once written: it follows nothing.
        accepted: '50',
        reasonCode: '',
        reason: '',
        notes: '',
      },
      {
        ...PENS,
        delivered: '12',
        accepted: '10',
        reasonCode: 'other',
        reason: 'لون غير مطلوب',
        notes: 'على دفعتين',
      },
    ]);
    // Opened and left alone, it is no change.
    expect(receiptChanges(opened, DRAFT)).toEqual({});
  });

  it('draws a card for each line due, in the order sent, with both counts empty', () => {
    const cards = receiptCards(EMPTY, DUE, null);
    expect(cards.map(({ poLineId }) => poLineId)).toEqual([
      PAPER.poLineId,
      PENS.poLineId,
      TONER.poLineId,
    ]);
    expect(cards.map(counts)).toEqual([
      ['', null],
      ['', null],
      ['', null],
    ]);
    expect(cards[2]).toEqual({
      ...TONER,
      delivered: '',
      accepted: null,
      reasonCode: '',
      reason: '',
      notes: '',
    });
    // What is still to come fills no box: 60 on the card's head is not 60 accepted.
    expect(
      receiptAsShown({ ...EMPTY, lines: cards }, due).lines.map(({ accepted }) => accepted),
    ).toEqual(['', '', '']);
  });

  it('adds what the draft holds of lines due no more, then what was typed on a line that went', () => {
    const others = { ...DUE, lines: DUE.lines.slice(2) };
    const ids = (
      form: ReceiptForm,
      group: typeof DUE | null,
      base: typeof DRAFT | null,
    ): string[] => receiptCards(form, group, base).map(({ poLineId }) => poLineId);
    expect(ids(opened, others, DRAFT)).toEqual([TONER.poLineId, PAPER.poLineId, PENS.poLineId]);
    expect(ids(opened, null, DRAFT)).toEqual([PAPER.poLineId, PENS.poLineId]);
    // One emptied here keeps its card, to be written again.
    const emptied = withReceiptLine(opened, lineOf(opened, PAPER), { delivered: '', accepted: '' });
    expect(ids(emptied, null, DRAFT)).toEqual([PAPER.poLineId, PENS.poLineId]);

    const typed = withReceiptLine(EMPTY, lineOf(opened, PENS), { notes: 'كرتونة مفتوحة' });
    const both = withReceiptLine(typed, lineOf(opened, PAPER), { delivered: '' });
    // The paper's card had nothing on it, so it goes with its line.
    expect(ids(both, others, null)).toEqual([TONER.poLineId, PENS.poLineId]);
    expect(ids(both, null, null)).toEqual([PENS.poLineId]);
    expect(receiptCards(both, others, null)[1]?.notes).toBe('كرتونة مفتوحة');
  });

  it('takes a supplier’s number as long as the contract does', () => {
    const body = (length: number): object => ({
      ...AT,
      deliveryNoteNo: '9'.repeat(length),
      lines: [],
    });
    expect(createTaken(body(DELIVERY_NOTE_MAX))).toBe(true);
    expect(createTaken(body(DELIVERY_NOTE_MAX + 1))).toBe(false);
  });
});

describe('what is still to come of a line', () => {
  const [group, record] = [DUE, DRAFT];
  const without = (at: { poLineId: string }): typeof DUE => ({
    ...DUE,
    lines: DUE.lines.filter(({ poLineId }) => poLineId !== at.poLineId),
  });

  it('is the group’s figure, else the record’s, else nothing where the group has no such line', () => {
    const newer = receiptDraft({ lines: [receiptLine({ ...PAPER, toComeQty: 7 })] });
    expect(toComeOf(group, newer)(PAPER)).toBe(60);
    expect(toComeOf(without(PAPER), newer)(PAPER)).toBe(7);
    // Its order's own line was not found: the group answers for it.
    const lost = receiptDraft({ lines: [receiptLine({ ...PAPER, toComeQty: null })] });
    expect(toComeOf(without(PAPER), lost)(PAPER)).toBe(0);
    expect(toComeOf(without(TONER), record)(TONER)).toBe(0);
    expect(toComeOf(without(TONER), null)(TONER)).toBe(0);
  });

  it('is not known where there is no group at all, and never 0', () => {
    expect(toComeOf(null, null)(PAPER)).toBeNull();
    expect(toComeOf(null, record)(TONER)).toBeNull();
    // The draft's own line still has the record's figure.
    expect(toComeOf(null, record)(PAPER)).toBe(60);
  });

  it('is not said of an order that takes no more; a status nobody could read is no ended order', () => {
    const at = (purchaseOrderStatus: AdministrationPurchaseOrderStatus | null): number | null =>
      toComeOf(group, { ...record, purchaseOrderStatus })(PAPER);
    expect(at('closed')).toBeNull();
    expect(at('issued')).toBe(60);
    expect(at(null)).toBe(60);
  });
});

describe('the two counts of a card', () => {
  it('accepted follows what was delivered, up to what is still to come', () => {
    expect(counts(typedLine({ delivered: '50' }))).toEqual(['50', '50']);
    expect(counts(typedLine({ delivered: '61' }))).toEqual(['61', '60']);
    expect(counts(typedLine({ delivered: '5' }, { delivered: '55' }))).toEqual(['55', '55']);
    const following = { delivered: '61', accepted: null };
    expect(acceptedShown(following, null)).toBe('61');
    expect(acceptedShown(following, 0)).toBe('0');
    // A newer reading of what is to come is followed too.
    expect(acceptedShown(following, 4)).toBe('4');
    for (const delivered of ['', '0', '1.5', '1000001', 'x']) {
      expect(acceptedShown({ delivered, accepted: null }, 60), delivered).toBe('');
    }
  });

  it('and no more once somebody types in it: 0 is an answer, and an emptied box stays empty', () => {
    const typed = typedLine({ delivered: '50' }, { accepted: '40' }, { delivered: '55' });
    expect(counts(typed)).toEqual(['55', '40']);
    const none = typedLine({ delivered: '50' }, { accepted: '0' }, { delivered: '55' });
    expect(counts(none)).toEqual(['55', '0']);
    expect(refusedQty(none)).toBe(55);
    const emptied = typedLine({ delivered: '50' }, { accepted: '' });
    expect(counts(emptied)).toEqual(['50', '']);
    // A stored line's is its writer's own.
    const stored = edited(opened, [[PAPER, { delivered: '55' }]]);
    expect(counts(lineOf(stored, PAPER))).toEqual(['55', '50']);
  });

  it('keeps a typed accepted when what was delivered is emptied, and follows again once both are', () => {
    const left = typedLine({ delivered: '50' }, { accepted: '40' }, { delivered: '' });
    expect(counts(left)).toEqual(['', '40']);
    const again = typedLine(
      { delivered: '50' },
      { accepted: '40' },
      { delivered: '' },
      { accepted: '' },
      { delivered: '8' },
    );
    expect(counts(again)).toEqual(['8', '8']);
    const otherWay = typedLine({ accepted: '4' }, { accepted: '' }, { delivered: '8' });
    expect(counts(otherWay)).toEqual(['8', '8']);
  });

  it('says what was refused once both are numbers, and what is above what was to come', () => {
    expect(refusedQty(typedLine({ delivered: '50' }))).toBe(0);
    expect(refusedQty(typedLine({ delivered: '61' }))).toBe(1);
    expect(refusedQty(typedLine({ delivered: '50' }, { accepted: '' }))).toBeNull();
    expect(refusedQty(typedLine({ delivered: '50' }, { accepted: '51' }))).toBeNull();
    expect(refusedQty(typedLine({ accepted: '4' }))).toBeNull();

    const more = typedLine({ delivered: '61' });
    expect([60, 61, null].map((toCome) => deliveredOverToCome(more, toCome))).toEqual([
      true,
      false,
      false,
    ]);
    expect([59, 60, null].map((toCome) => acceptedOverToCome(more, toCome))).toEqual([
      true,
      false,
      false,
    ]);
    // Nothing is filled in for the writer beside it.
    expect(more).toMatchObject({ reasonCode: '', reason: '' });
  });
});

describe('the reason of what was refused', () => {
  const part = { delivered: '12', accepted: '10' };

  it('is asked for by its own box, the words under «other» alone, and holds no save', () => {
    expect(reasonMissing(typedLine(part))).toBe('reasonCode');
    expect(reasonMissing(typedLine(part, { reasonCode: 'damaged' }))).toBeNull();
    expect(reasonMissing(typedLine(part, { reasonCode: 'other' }))).toBe('reason');
    expect(reasonMissing(typedLine(part, { reasonCode: 'other', reason: ' ' }))).toBe('reason');
    expect(reasonMissing(typedLine(part, { reasonCode: 'other', reason: 'مبتل' }))).toBeNull();
    expect(reasonMissing(typedLine({ delivered: '12' }))).toBeNull();
    expect(errorsOf(typing([[PAPER, part]]))).toEqual([]);
  });

  const sent = (...changes: ReceiptLineChange[]): unknown => {
    const [line] = receiptCreateBody(
      AT,
      typing(changes.map((change) => [PAPER, change] as const)),
    ).lines;
    // The contract takes it whole: a reason with nothing refused is a bare 400 there.
    expect(AdministrationGoodsReceiptLineSchema.safeParse(line).success).toBe(true);
    return line;
  };
  const body = { poLineId: PAPER.poLineId, deliveredQty: 12, acceptedQty: 10 };

  it('is sent while something is refused, and its words with «other» alone', () => {
    expect(sent(part)).toEqual(body);
    expect(sent(part, { reasonCode: 'damaged' })).toEqual({ ...body, reasonCode: 'damaged' });
    const words = { reasonCode: 'other', reason: ' مبتل ' } as const;
    expect(sent(part, words)).toEqual({ ...body, reasonCode: 'other', reason: 'مبتل' });
    expect(sent(part, words, { reasonCode: 'expired' })).toEqual({
      ...body,
      reasonCode: 'expired',
    });
  });

  it('keeps its text while nothing is refused, and sends none of it', () => {
    const words = { reasonCode: 'other', reason: 'مبتل' } as const;
    expect(sent(part, words, { accepted: '12' })).toEqual({ ...body, acceptedQty: 12 });
    expect(typedLine(part, words, { accepted: '12' })).toMatchObject(words);
    expect(sent(part, words, { accepted: '12' }, { accepted: '10' })).toEqual({
      ...body,
      ...words,
    });
  });
});

/** Every box that holds Save, with its words and the figure they name. */
const errorsOf = (
  shown: ShownReceipt,
  over: Partial<Parameters<typeof receiptErrors>[1]> = {},
): unknown[] =>
  [...receiptErrors(shown, { base: null, toCome: due, unread: false, ...over })].flatMap(
    ([poLineId, { delivered, accepted }]) =>
      Object.entries({ delivered, accepted }).flatMap(([box, word]) =>
        word === null
          ? []
          : [
              [
                poLineId.slice(-2),
                box,
                word.key.slice(G.length + 1),
                ...(word.left === undefined ? [] : [word.left]),
              ],
            ],
      ),
  );

describe('what holds Save', () => {
  const alone = (change: ReceiptLineChange, over?: Parameters<typeof errorsOf>[1]): unknown[] =>
    errorsOf(typing([[PAPER, change]]), over);

  it('is no empty card: a receipt with no line at all is saved', () => {
    expect(errorsOf(typing([]))).toEqual([]);
    expect(errorsOf(receiptAsShown(EMPTY, due))).toEqual([]);
    // A reason that its card hides, for nothing is refused, is nothing typed.
    const hidden = typing([
      [PAPER, { delivered: '12', accepted: '10', reasonCode: 'damaged' }],
      [PAPER, { delivered: '', accepted: '' }],
    ]);
    expect(receiptLineTyped(lineOf(hidden, PAPER))).toBe(false);
    expect(errorsOf(hidden)).toEqual([]);
    expect(receiptCreateBody(AT, hidden).lines).toEqual([]);
  });

  it('is a card typed on without a whole count of what came', () => {
    const missing = [['a1', 'delivered', 'errors.delivered']];
    expect(alone({ notes: 'مبتل' })).toEqual(missing);
    expect(alone({ accepted: '4' })).toEqual(missing);
    expect(alone({ accepted: '0' })).toEqual(missing);
    for (const delivered of ['0', '1.5', '-2', '1000001', 'x']) {
      expect(alone({ delivered }), delivered).toEqual(missing);
    }
    expect(alone({ delivered: '1000000' })).toEqual([]);
  });

  it('is an accepted count that was emptied, is no whole number, or is above what was delivered', () => {
    const wrong = (accepted: string, key: string): void =>
      expect(alone({ delivered: '50', accepted }), accepted).toEqual([['a1', 'accepted', key]]);
    for (const accepted of ['', ' ', '1.5', '1000001']) wrong(accepted, 'errors.accepted');
    wrong('51', 'errors.acceptedOverDelivered');
    // Above both, the delivered count is the one said first: it is on the same card.
    expect(alone({ delivered: '61', accepted: '62' })).toEqual([
      ['a1', 'accepted', 'errors.acceptedOverDelivered'],
    ]);
    for (const accepted of ['0', '50']) {
      expect(alone({ delivered: '50', accepted }), accepted).toEqual([]);
    }
  });

  it('is more accepted than is still to come, which one that follows never is', () => {
    const over = { delivered: '70', accepted: '61' };
    expect(alone(over)).toEqual([['a1', 'accepted', 'refusals.qtyTooLarge', 60]]);
    expect(alone({ delivered: '70' })).toEqual([]);
    const none: ToCome = () => 0;
    expect(alone(over, { toCome: none })).toEqual([['a1', 'accepted', 'refusals.qtyNone']]);
    // Unknown is never 0, and a figure that could not be read again may be old.
    expect(alone(over, { toCome: unknown })).toEqual([]);
    expect(alone(over, { unread: true })).toEqual([]);
    expect(alone({ delivered: '70', accepted: '71' }, { unread: true })).toHaveLength(1);
  });

  it('is not a line that an edit does not send, though it accepts more than is to come now', () => {
    const now: ToCome = () => 5;
    const at = { base: DRAFT, toCome: now };
    const over = [
      ['a1', 'accepted', 'refusals.qtyTooLarge', 5],
      ['a2', 'accepted', 'refusals.qtyTooLarge', 5],
    ];
    const noted = edited(opened, [], now, DRAFT, { deliveryNoteNo: 'DN-78' });
    expect(errorsOf(noted, at)).toEqual([]);
    expect(acceptedOverToCome(lineOf(noted, PAPER), now(PAPER))).toBe(true);
    // Any line changed sends them all, and each is judged again.
    expect(errorsOf(edited(opened, [[PAPER, { notes: 'مبتل' }]], now), at)).toEqual(over);
    expect(errorsOf(opened, { ...at, base: null })).toEqual(over);
  });
});

describe('what a save sends', () => {
  it('a new receipt: the order, the store, each text that says something, and the cards typed on', () => {
    const shown = typing(
      [
        [TONER, { delivered: '٣' }],
        [PAPER, { delivered: '50', notes: ' على دفعتين ' }],
      ],
      due,
      { deliveryNoteNo: ' DN-9 ', notes: ' ' },
    );
    const body = receiptCreateBody(AT, shown);
    expect(body).toEqual({
      ...AT,
      deliveryNoteNo: 'DN-9',
      lines: [
        { poLineId: PAPER.poLineId, deliveredQty: 50, acceptedQty: 50, notes: 'على دفعتين' },
        { poLineId: TONER.poLineId, deliveredQty: 3, acceptedQty: 3 },
      ],
    });
    expect(createTaken(body)).toBe(true);
    const bare = receiptCreateBody(AT, typing([]));
    expect(bare).toEqual({ ...AT, lines: [] });
    expect(createTaken(bare)).toBe(true);
  });

  it('an edit: each text that changed, null for one emptied, and never the order or the store', () => {
    const texts = (over: Partial<Omit<ReceiptForm, 'lines'>>): object => {
      const changes = receiptChanges({ ...opened, ...over }, DRAFT);
      expect(editTaken(changes)).toBe(true);
      return changes;
    };
    expect(texts({ deliveryNoteNo: ' DN-77 ' })).toEqual({});
    expect(texts({ deliveryNoteNo: 'DN-78' })).toEqual({ deliveryNoteNo: 'DN-78' });
    expect(texts({ deliveryNoteNo: ' ', notes: ' وصلت ' })).toEqual({
      deliveryNoteNo: null,
      notes: 'وصلت',
    });
  });

  it('an edit: every line once any differs, and none for their order or a figure typed again', () => {
    const pens = {
      poLineId: PENS.poLineId,
      deliveredQty: 12,
      acceptedQty: 10,
      reasonCode: 'other',
      reason: 'لون غير مطلوب',
      notes: 'على دفعتين',
    };
    const lines = (...changes: Parameters<typeof edited>[1]): unknown => {
      const sent = receiptChanges(edited(opened, changes), DRAFT);
      expect(editTaken(sent)).toBe(true);
      expect(Object.keys(sent).filter((key) => key !== 'lines')).toEqual([]);
      return sent.lines;
    };
    expect(lines()).toBeUndefined();
    expect(lines([PAPER, { delivered: '050', accepted: '٥٠' }])).toBeUndefined();
    expect(receiptChanges({ ...opened, lines: [...opened.lines].reverse() }, DRAFT)).toEqual({});

    expect(lines([PAPER, { accepted: '49' }])).toEqual([
      { poLineId: PAPER.poLineId, deliveredQty: 50, acceptedQty: 49 },
      pens,
    ]);
    expect(lines([PENS, { reasonCode: 'damaged' }])).toMatchObject([
      { poLineId: PAPER.poLineId },
      { poLineId: PENS.poLineId, reasonCode: 'damaged' },
    ]);
    // A card emptied takes its line off, and one written on for the first time adds its own.
    const emptied = { delivered: '', accepted: '', notes: '' };
    expect(lines([PAPER, emptied])).toEqual([pens]);
    expect(lines([PAPER, emptied], [PENS, emptied])).toEqual([]);
    expect(lines([TONER, { delivered: '2' }])).toMatchObject([
      { poLineId: PAPER.poLineId },
      { poLineId: PENS.poLineId },
      { poLineId: TONER.poLineId, deliveredQty: 2, acceptedQty: 2 },
    ]);
  });
});

describe('a stale save, laid over the draft as it now is', () => {
  /** The draft with another save on it. */
  const saved = (
    lines: readonly (readonly [{ poLineId: string }, ReceiptLineChange])[],
    over: Partial<ReceiptForm> = {},
  ): ShownReceipt => edited(opened, lines, due, DRAFT, over);
  /** The line of the merge, on its card. */
  const merged = (
    at: { poLineId: string },
    typed: ShownReceipt,
    now: ShownReceipt,
    unanswered: ShownReceipt[] = [],
  ): ReceiptLineForm => lineOf(rebaseReceipt(opened, typed, now, unanswered), at);
  const without = (form: ShownReceipt, at: { poLineId: string }): ShownReceipt => ({
    ...form,
    lines: form.lines.filter(({ poLineId }) => poLineId !== at.poLineId),
  });
  const EMPTIED = { delivered: '', accepted: '', notes: '' };

  it('keeps what was typed here, and takes what was changed there', () => {
    const typed = saved([[PENS, { notes: 'مبتلة' }]], { deliveryNoteNo: 'DN-78' });
    const now = saved(
      [
        [PENS, { reasonCode: 'damaged' }],
        [PAPER, { delivered: '40', accepted: '40' }],
        [TONER, { delivered: '2' }],
      ],
      { notes: 'وصلت مع السائق' },
    );
    const form = rebaseReceipt(opened, typed, now);
    expect(form).toMatchObject({ deliveryNoteNo: 'DN-78', notes: 'وصلت مع السائق' });
    expect(lineOf(form, PENS)).toMatchObject({
      delivered: '12',
      accepted: '10',
      reasonCode: 'damaged',
      notes: 'مبتلة',
    });
    expect(counts(lineOf(form, PAPER))).toEqual(['40', '40']);
    expect(counts(lineOf(form, TONER))).toEqual(['2', '2']);
    // With nothing typed here, it is the draft as it now is.
    expect(rebaseReceipt(opened, opened, now)).toEqual(now);
  });

  it('takes the two counts together: apart, more could end accepted than was delivered', () => {
    const typed = saved([[PAPER, { delivered: '80', accepted: '55' }]]);
    const now = saved([[PAPER, { delivered: '40', accepted: '40' }]]);
    expect(counts(merged(PAPER, typed, now))).toEqual(['80', '55']);
    expect(counts(merged(PAPER, saved([[PAPER, { accepted: '49' }]]), now))).toEqual(['50', '49']);
    expect(counts(merged(PAPER, opened, now))).toEqual(['40', '40']);
    // One that followed what was delivered is what it showed, as any other that is sent.
    const followed = typing([[TONER, { delivered: '9' }]]);
    expect(counts(lineOf(followed, TONER))).toEqual(['9', '5']);
    expect(counts(lineOf(rebaseReceipt(EMPTY, followed, EMPTY), TONER))).toEqual(['9', '5']);
  });

  it('leaves an accepted that nobody typed as nobody’s, but where the draft holds that figure now', () => {
    const held = withReceiptLine(EMPTY, TONER, { delivered: '9' });
    const followed = typing([[TONER, { delivered: '9' }]]);
    const after = (now: ShownReceipt, form = held, typed = followed): unknown =>
      counts(lineOf(rebaseReceipt(EMPTY, typed, now, [], form), TONER));
    expect(after(EMPTY)).toEqual(['9', null]);
    expect(after(typing([[TONER, { delivered: '2' }]]))).toEqual(['9', null]);
    // Stored, whoever's save it was, it is somebody's own.
    expect(after(followed)).toEqual(['9', '5']);
    // So is one typed here, and one that is the other save's beside notes typed here.
    const own = { delivered: '9', accepted: '5' };
    expect(after(EMPTY, withReceiptLine(EMPTY, TONER, own))).toEqual(['9', '5']);
    const noted = withReceiptLine(EMPTY, TONER, { notes: 'مبتلة' });
    expect(
      after(typing([[TONER, { delivered: '2' }]]), noted, typing([[TONER, { notes: 'مبتلة' }]])),
    ).toEqual(['2', '2']);
  });

  it('takes a reason with its words, and leaves hidden text where it stands', () => {
    const words = { reasonCode: 'other', reason: 'مبتلة' } as const;
    expect(
      merged(PENS, saved([[PENS, words]]), saved([[PENS, { reasonCode: 'expired' }]])),
    ).toMatchObject(words);
    // Made whole here, its reason counts for none, and no other's takes the place of what it holds.
    const whole = saved([[PENS, { accepted: '12' }]]);
    expect(merged(PENS, whole, saved([[PENS, { reasonCode: 'expired' }]]))).toMatchObject({
      accepted: '12',
      reasonCode: 'other',
      reason: 'لون غير مطلوب',
    });
    // A count emptied for a moment is no answer about the reason: the other's is taken.
    const open = saved([[PENS, { delivered: '' }]]);
    expect(merged(PENS, open, saved([[PENS, { reasonCode: 'expired' }]]))).toMatchObject({
      delivered: '',
      accepted: '10',
      reasonCode: 'expired',
    });
  });

  it('keeps the reason of what is refused here, where the other side refuses nothing of the line', () => {
    // The refused two were counted again as none there, so the draft holds no reason, and as one here.
    const whole = { accepted: '12', reasonCode: '', reason: '', notes: 'أُعيد عدّها' } as const;
    const now = saved([[PENS, whole]]);
    expect(merged(PENS, saved([[PENS, { accepted: '11' }]]), now)).toMatchObject({
      delivered: '12',
      accepted: '11',
      reasonCode: 'other',
      reason: 'لون غير مطلوب',
      // The line is there still, and its notes are as they were changed there.
      notes: 'أُعيد عدّها',
    });
    // One cleared here stays cleared.
    const cleared = saved([[PENS, { accepted: '11', reasonCode: '', reason: '' }]]);
    expect(merged(PENS, cleared, now)).toMatchObject({ reasonCode: '', reason: '' });
    // Not counted again here, the line is as it was saved there.
    expect(merged(PENS, opened, now)).toEqual(lineOf(now, PENS));
  });

  it('keeps off a line emptied here, which no stale save brings back', () => {
    const typed = saved([[PAPER, EMPTIED]]);
    const now = saved([[PENS, { notes: 'أخرى' }]]);
    const form = rebaseReceipt(opened, typed, now);
    expect(counts(lineOf(form, PAPER))).toEqual(['', null]);
    const shown = receiptAsShown({ ...form, lines: receiptCards(form, DUE, DRAFT) }, due);
    expect(sentReceiptLines(shown).map(({ poLineId }) => poLineId)).toEqual([PENS.poLineId]);
    // Its counts changed there too: emptied here, it is off all the same.
    expect(receiptLineTyped(merged(PAPER, typed, saved([[PAPER, { accepted: '49' }]])))).toBe(
      false,
    );
  });

  it('keeps the card for notes changed there, or here, on a line the other side took off', () => {
    const noted = saved([[PAPER, { notes: 'كرتونة مفتوحة' }]]);
    const emptied = saved([[PAPER, EMPTIED]]);
    const asks = [['a1', 'delivered', 'errors.delivered']];
    for (const [typed, now] of [
      [emptied, noted],
      [noted, without(opened, PAPER)],
    ] as const) {
      const form = rebaseReceipt(opened, typed, now);
      expect(lineOf(form, PAPER)).toMatchObject({
        delivered: '',
        accepted: null,
        notes: 'كرتونة مفتوحة',
      });
      const shown = receiptAsShown({ ...form, lines: receiptCards(form, DUE, DRAFT) }, due);
      expect(errorsOf(shown, { base: DRAFT })).toEqual(asks);
    }
  });

  it('keeps the card whole for a reason given here, on a line the other side took off', () => {
    const given = { reasonCode: 'damaged', reason: '' } as const;
    const typed = saved([[PENS, given]]);
    expect(merged(PENS, typed, without(opened, PENS))).toEqual(lineOf(typed, PENS));
    expect(merged(PENS, typed, without(opened, PENS))).toMatchObject({
      delivered: '12',
      accepted: '10',
      ...given,
    });
    // Its words alone are a change too; a reason only cleared here is nothing to keep the line for.
    const worded = saved([[PENS, { reason: 'مبتلة' }]]);
    expect(merged(PENS, worded, without(opened, PENS))).toEqual(lineOf(worded, PENS));
    const cleared = saved([[PENS, { reasonCode: '', reason: '' }]]);
    expect(receiptLineTyped(merged(PENS, cleared, without(opened, PENS)))).toBe(false);
    // Counted again there and not taken off, the line has their counts, with the reason given here.
    const counted = saved([[PENS, { delivered: '14', accepted: '11' }]]);
    expect(merged(PENS, typed, counted)).toMatchObject({
      delivered: '14',
      accepted: '11',
      ...given,
    });
    // One that this reader emptied stays off, whatever reason its card had been given.
    const off = saved([[PENS, { ...given, ...EMPTIED }]]);
    expect(receiptLineTyped(merged(PENS, off, without(opened, PENS)))).toBe(false);
  });

  it('lets a line go that was taken off there and not touched here', () => {
    const form = rebaseReceipt(opened, opened, without(opened, PAPER));
    expect(receiptLineTyped(lineOf(form, PAPER))).toBe(false);
    expect(counts(lineOf(form, PENS))).toEqual(['12', '10']);
    // Nothing of it is left on its card, its reason either.
    expect(merged(PENS, opened, without(opened, PENS))).toMatchObject({
      delivered: '',
      accepted: null,
      reasonCode: '',
      reason: '',
      notes: '',
    });
    // Typed on here since, it is a change and stays, with its reason and its notes.
    const typed = saved([[PENS, { delivered: '13' }]]);
    expect(merged(PENS, typed, without(opened, PENS))).toEqual(lineOf(typed, PENS));
    // One count emptied for a moment is typing on it too.
    const open = saved([[PENS, { delivered: '' }]]);
    expect(merged(PENS, open, without(opened, PENS))).toEqual(lineOf(open, PENS));
  });

  it('keeps a line put back since this reader’s own unanswered save took it off', () => {
    const off = saved([[PENS, EMPTIED]]);
    const back = saved([]);
    expect(merged(PENS, back, without(opened, PENS), [off])).toEqual(lineOf(opened, PENS));
    // With no such save, somebody else took it off.
    expect(receiptLineTyped(merged(PENS, back, without(opened, PENS)))).toBe(false);
  });

  it('knows what an unanswered save of this reader’s stored, and keeps what was typed since', () => {
    const sent = saved([[TONER, { delivered: '2' }]], { deliveryNoteNo: 'DN-78' });
    const since = edited(sent, [[TONER, { delivered: '3', accepted: '3' }]], due, DRAFT, {
      deliveryNoteNo: 'DN-77',
    });
    const form = rebaseReceipt(opened, since, sent, [sent]);
    expect(counts(lineOf(form, TONER))).toEqual(['3', '3']);
    // Put back to what the form was opened with, it is a change from what is stored.
    expect(form.deliveryNoteNo).toBe('DN-77');
    const emptied = edited(sent, [[TONER, EMPTIED]]);
    expect(receiptLineTyped(merged(TONER, emptied, sent, [sent]))).toBe(false);
  });

  it('asks nothing of an accepted that nobody typed, beside a count of what came that is unfinished', () => {
    const typed = typing([[TONER, { delivered: '0' }]]);
    const form = rebaseReceipt(EMPTY, typed, EMPTY);
    expect(counts(lineOf(form, TONER))).toEqual(['0', null]);
    const emptied = typing([[TONER, { delivered: '4', accepted: '' }]]);
    expect(counts(lineOf(rebaseReceipt(EMPTY, emptied, EMPTY), TONER))).toEqual(['4', '']);
  });
});

describe('whether a refusal still stands', () => {
  /** The paper's card is left empty, so the pens are the first line sent. */
  const shown = typing([
    [PENS, { delivered: '12' }],
    [TONER, { delivered: '4' }],
  ]);
  const sent = sentReceiptLines(shown);
  const at = (line: number, part: 'acceptedQty' | 'itemId' | 'poLineId') => ({
    place: { line, part },
  });
  const now = (...changes: Parameters<typeof edited>[1]): ReturnType<typeof receiptRefusalStands> =>
    receiptRefusalStands(sent, edited(shown, changes, due, null));

  it('is asked of the line that was sent there, not of the card with that number', () => {
    expect(sent.map(({ poLineId }) => poLineId)).toEqual([PENS.poLineId, TONER.poLineId]);
    const stands = now([PENS, { accepted: '10' }], [PAPER, { delivered: '1' }]);
    expect(stands(at(0, 'acceptedQty'))).toBe(false);
    expect(stands(at(1, 'acceptedQty'))).toBe(true);
    // An index nothing was sent at, as when an edit sent no lines.
    expect(stands(at(9, 'poLineId'))).toBe(false);
    expect(receiptRefusalStands([], shown)(at(0, 'acceptedQty'))).toBe(false);
  });

  it('of what was accepted, until that count changes; of the line itself, until its card is empty', () => {
    const more = now([PENS, { delivered: '13', accepted: '012', notes: 'أ' }]);
    for (const part of ['acceptedQty', 'itemId', 'poLineId'] as const) {
      expect(more(at(0, part)), part).toBe(true);
    }
    const fewer = now([PENS, { accepted: '0' }]);
    expect(fewer(at(0, 'acceptedQty'))).toBe(false);
    expect(fewer(at(0, 'itemId'))).toBe(false);
    expect(fewer(at(0, 'poLineId'))).toBe(true);
    expect(now([PENS, { delivered: '', accepted: '' }])(at(0, 'poLineId'))).toBe(false);
  });

  it('of what follows a newer reading of what is to come, once it shows another count', () => {
    const fewer: ToCome = () => 5;
    const shownNow = receiptAsShown(
      withReceiptLine(EMPTY, lineOf(shown, PENS), { delivered: '12' }),
      fewer,
    );
    expect(receiptRefusalStands(sent, shownNow)(at(0, 'acceptedQty'))).toBe(false);
  });

  it('of the order, the store or its branch, always', () => {
    expect(now([PENS, { delivered: '', accepted: '' }])({ place: null })).toBe(true);
  });
});

describe('whether a refusal is still said above the form', () => {
  const at = (part: 'acceptedQty' | 'itemId' | 'poLineId') => ({ place: { line: 0, part } });
  const twelve = withReceiptLine(EMPTY, PENS, { delivered: '12' });
  /** The pens' twelve were sent as taken in whole, and `left` of them is still to come since. */
  const unanswered = (
    form: ReceiptForm,
    left: number,
  ): ReturnType<typeof receiptRefusalUnanswered> =>
    receiptRefusalUnanswered(
      sentReceiptLines(receiptAsShown(twelve, () => 20)),
      receiptAsShown(form, () => left),
      form,
    );

  it('is while it stands, and once the count that nobody typed has put itself right', () => {
    expect(unanswered(twelve, 20)(at('acceptedQty'))).toBe(true);
    expect(unanswered(twelve, 5)(at('acceptedQty'))).toBe(true);
    expect(unanswered(twelve, 5)(at('itemId'))).toBe(true);
    // The other card is no answer to it.
    const other = withReceiptLine(twelve, TONER, { delivered: '1' });
    expect(unanswered(other, 5)(at('acceptedQty'))).toBe(true);
  });

  it('is no more once the reader has written either count of that line, or emptied its card', () => {
    for (const change of [{ accepted: '5' }, { delivered: '5' }, { delivered: '' }]) {
      const answered = withReceiptLine(twelve, PENS, change);
      expect(unanswered(answered, 5)(at('acceptedQty')), JSON.stringify(change)).toBe(false);
    }
    const emptied = withReceiptLine(twelve, PENS, { delivered: '' });
    expect(unanswered(emptied, 5)(at('poLineId'))).toBe(false);
  });
});
