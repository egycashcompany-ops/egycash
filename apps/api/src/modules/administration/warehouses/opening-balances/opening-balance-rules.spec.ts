// The opening balance's pure rules (P5 plan §4.2, §4.4): each refusal with its code, the field it stands
// at and its word, every failed line at once; what a draft lacks to be posted; who has prepared it once
// somebody edits it; what the ledger is handed, a cost nobody knows among it; and what a record offers a
// reader, by the key they hold, where it writes, and whether they prepared it (OB1).
import {
  ADMINISTRATION_OPENING_BALANCE_DRAFT_PROBLEMS,
  ADMINISTRATION_OPENING_BALANCE_POST_PROBLEMS,
  ADMINISTRATION_POSTING_STATUSES,
} from '@ecms/contracts';
import { Types } from 'mongoose';
import { describe, expect, it } from 'vitest';
import { InternalError, type AppError } from '../../../../shared/errors';
import type { AdministrationOpeningBalanceLineSub } from './opening-balance.model';
import {
  draftRefusal,
  invalidTransition,
  openingBalanceActions,
  openingLegsOf,
  openingSourceOf,
  postingRefusal,
  preparersWith,
  retiredItemsRefusal,
  retiredStoreRefusal,
  type SentOpeningLine,
} from './opening-balance-rules';

/** A refusal as the screen reads it: its status and code, then each `field · code`. */
const told = (refusal: AppError | null): string[] | null =>
  refusal === null
    ? null
    : [
        `${String(refusal.httpStatus)} ${refusal.code}`,
        ...(refusal.details ?? []).map(({ field, code }) => `${field ?? ''} · ${code}`),
      ];

const OPEN = 'administrationStock.openBalance';
const [PEN, PAPER, TONER] = [
  '64a000000000000000000011',
  '64a000000000000000000012',
  '64a000000000000000000013',
];
const [WRITER, EDITOR, POSTER] = [
  '64a0000000000000000000a1',
  '64a0000000000000000000a2',
  '64a0000000000000000000a3',
];

describe('the refusals', () => {
  it('names the status an act may not start from', () => {
    expect(told(invalidTransition('posted'))).toEqual([
      '422 ADMINISTRATION_INVALID_TRANSITION',
      'status · posted',
    ]);
  });

  it('writes on no retired store (OD-70 B)', () => {
    expect(retiredStoreRefusal({ isActive: true })).toBeNull();
    expect(told(retiredStoreRefusal({ isActive: false }))).toEqual([
      '422 ADMINISTRATION_REFERENCE_INACTIVE',
      'warehouseId · inactive',
    ]);
  });

  it('takes no retired item in, and names every line of one (OD-70 A)', () => {
    expect(retiredItemsRefusal([])).toBeNull();
    expect(retiredItemsRefusal([{ isActive: true }, { isActive: true }])).toBeNull();
    expect(
      told(retiredItemsRefusal([{ isActive: false }, { isActive: true }, { isActive: false }])),
    ).toEqual([
      '422 ADMINISTRATION_REFERENCE_INACTIVE',
      'lines.0.itemId · inactive',
      'lines.2.itemId · inactive',
    ]);
  });
});

describe('what a draft sends (§4.4)', () => {
  const TODAY = '2026-12-31';
  const line = (itemId: string, over: Partial<SentOpeningLine> = {}): SentOpeningLine => ({
    itemId,
    isActive: true,
    stockTracked: true,
    ...over,
  });

  it('stands with no line yet, and with each item once', () => {
    expect(draftRefusal({ asOfDate: TODAY, lines: [] }, TODAY)).toBeNull();
    expect(
      draftRefusal({ asOfDate: TODAY, lines: [PEN, PAPER, TONER].map((id) => line(id)) }, TODAY),
    ).toBeNull();
  });

  it('is a count already taken: of today or before, never of tomorrow', () => {
    const dated = (asOfDate: string) => told(draftRefusal({ asOfDate, lines: [] }, TODAY));
    expect(dated('2026-12-30')).toBeNull();
    expect(dated(TODAY)).toBeNull();
    expect(dated('2027-01-01')).toEqual([
      '422 ADMINISTRATION_TRANSITION_BLOCKED',
      'asOfDate · future',
    ]);
    // An edit that sends no day has none to judge.
    expect(draftRefusal({ lines: [] }, TODAY)).toBeNull();
  });

  it('names the later lines of an item, not the first', () => {
    const lines = [line(PEN), line(PAPER), line(PEN), line(PEN)];
    expect(told(draftRefusal({ lines }, TODAY))).toEqual([
      '422 ADMINISTRATION_TRANSITION_BLOCKED',
      'lines.2.itemId · duplicateItem',
      'lines.3.itemId · duplicateItem',
    ]);
  });

  it('says every failed rule at once, each at its place, in the contract’s words', () => {
    const service = line(TONER, { stockTracked: false });
    const answer = told(
      draftRefusal({ asOfDate: '2027-01-01', lines: [service, line(PEN), service] }, TODAY),
    );
    expect(answer).toEqual([
      '422 ADMINISTRATION_TRANSITION_BLOCKED',
      'asOfDate · future',
      'lines.0.itemId · notStocked',
      'lines.2.itemId · notStocked',
      'lines.2.itemId · duplicateItem',
    ]);
    const words = new Set((answer ?? []).slice(1).map((row) => row.split(' · ')[1]));
    expect(words).toEqual(new Set(ADMINISTRATION_OPENING_BALANCE_DRAFT_PROBLEMS));
  });
});

it('a draft that counts nothing has nothing to post', () => {
  expect(postingRefusal([{}])).toBeNull();
  const [reason] = ADMINISTRATION_OPENING_BALANCE_POST_PROBLEMS;
  expect(told(postingRefusal([]))).toEqual([
    '422 ADMINISTRATION_TRANSITION_BLOCKED',
    `lines · ${reason}`,
  ]);
});

describe('who has prepared it (P5 plan §6.6)', () => {
  const ids = (...people: string[]) => people.map((id) => new Types.ObjectId(id));
  const after = (people: Types.ObjectId[], userId: string) =>
    preparersWith({ preparedByUserIds: people }, userId).map(String);

  it('is its writer, then whoever edits it, in the order they first did', () => {
    expect(after(ids(WRITER), EDITOR)).toEqual([WRITER, EDITOR]);
    expect(after(ids(WRITER, EDITOR), POSTER)).toEqual([WRITER, EDITOR, POSTER]);
  });

  it('names nobody twice, and forgets nobody', () => {
    expect(after(ids(WRITER, EDITOR), WRITER)).toEqual([WRITER, EDITOR]);
    expect(after(ids(WRITER, EDITOR), EDITOR)).toEqual([WRITER, EDITOR]);
  });
});

describe('what the ledger is handed (P5 plan §7.6)', () => {
  const STORE = new Types.ObjectId();
  const stored = (over: Partial<AdministrationOpeningBalanceLineSub> = {}) =>
    ({
      _id: new Types.ObjectId(),
      itemId: new Types.ObjectId(),
      itemCode: 'ITM-00001',
      itemName: { ar: 'ورق تصوير', en: 'Copy paper' },
      unitId: new Types.ObjectId(),
      unitName: null,
      qty: 40,
      unitCostMinor: 18_550,
      notes: 'الرف الثاني',
      ...over,
    }) as AdministrationOpeningBalanceLineSub;

  it('is each line at its place, in the unit it was counted in, into the opening’s store, and no reason', () => {
    const lines = [stored(), stored({ qty: 7 })];
    expect(openingLegsOf({ warehouseId: STORE, currency: 'EGP', lines })).toEqual(
      lines.map((line, index) => ({
        index,
        lineId: line._id,
        warehouseId: STORE,
        itemId: line.itemId,
        itemCode: line.itemCode,
        unitId: line.unitId,
        kind: 'openingBalance',
        qty: line.qty,
        reasonCode: null,
        reason: null,
        unitCostMinor: 18_550,
        currency: 'EGP',
      })),
    );
  });

  it('names a currency beside a cost, one of nothing too, and none beside a cost nobody knows', () => {
    const lines = [stored({ unitCostMinor: 0 }), stored({ unitCostMinor: null })];
    expect(
      openingLegsOf({ warehouseId: STORE, currency: 'EGP', lines }).map(
        ({ unitCostMinor, currency }) => [unitCostMinor, currency],
      ),
    ).toEqual([
      [0, 'EGP'],
      [null, null],
    ]);
  });

  it('names the opening by the number its posting took, and is refused as our own fault without one', () => {
    const _id = new Types.ObjectId();
    expect(openingSourceOf({ _id, number: 'OB-2026-000001' })).toEqual({
      docType: 'openingBalance',
      docId: _id,
      docNumber: 'OB-2026-000001',
    });
    expect(() => openingSourceOf({ _id, number: null })).toThrow(InternalError);
  });
});

describe('what a record offers (P5 plan §4.4)', () => {
  /** The acts of an opening that WRITER wrote and EDITOR changed, as a holder of the key has them. */
  const offered = (
    status: (typeof ADMINISTRATION_POSTING_STATUSES)[number],
    facts: Partial<Parameters<typeof openingBalanceActions>[1]> = {},
  ) =>
    openingBalanceActions(
      { status, preparedByUserIds: [WRITER, EDITOR].map((id) => new Types.ObjectId(id)) },
      { userId: POSTER, holds: true, writes: true, ...facts },
    );
  const why = (facts: Partial<Parameters<typeof openingBalanceActions>[1]>) =>
    offered('draft', facts).map(({ key, enabled, reason }) => [key, enabled, reason]);

  it('offers whoever did not prepare it a draft’s three acts, and what has ended nothing', () => {
    const enabled = { permission: OPEN, enabled: true, reason: null };
    const answers = ADMINISTRATION_POSTING_STATUSES.map((status) => [status, offered(status)]);
    expect(Object.fromEntries(answers)).toEqual({
      draft: [
        { key: 'edit', ...enabled },
        { key: 'post', ...enabled },
        { key: 'cancel', ...enabled },
      ],
      posted: [],
      cancelled: [],
    });
  });

  it('holds the posting back from whoever wrote it, and from whoever edited it, and nothing else', () => {
    for (const userId of [WRITER, EDITOR]) {
      expect(why({ userId }), userId).toEqual([
        ['edit', true, null],
        ['post', false, 'separationOfDuties'],
        ['cancel', true, null],
      ]);
    }
  });

  it('says that a key which does not write here is out of reach, before anything else', () => {
    expect(why({ writes: false, userId: WRITER })).toEqual([
      ['edit', false, 'outOfReach'],
      ['post', false, 'outOfReach'],
      ['cancel', false, 'outOfReach'],
    ]);
  });

  it('shows a reader without the key no act at all', () => {
    expect(why({ holds: false })).toEqual([]);
  });
});
