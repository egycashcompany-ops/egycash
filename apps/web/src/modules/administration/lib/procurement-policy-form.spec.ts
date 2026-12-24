// The procurement policy's two forms (P3 plan §4.1, §9.4). The bands: what a box holds as a number,
// each wrong limit and minimum where the contract itself finds it, a row added before the open one and
// taken off without the next one becoming it, a newer policy taken, or not, over what the reader
// typed, and a save whose answer was lost, which any later read settles and only the last press's is
// found. The signatures: only what changed is sent, a name nobody touched follows, what is typed
// while a save is out is kept, and each read is taken once, as it is.
import { describe, expect, it } from 'vitest';
import {
  ADMINISTRATION_POLICY_MAX_BANDS,
  DEFAULT_QUOTATION_BANDS,
  MONEY_MAX_AMOUNT,
  UpdateAdministrationProcurementPolicySchema,
  UpdateAdministrationSignatoriesSchema,
  type AdministrationPolicyBand,
  type AdministrationQuotationBand,
  type AdministrationSignatoryDto,
} from '@ecms/contracts';
import {
  SIGNATORY_TEXT_MAX,
  bandsBody,
  bandsChanged,
  bandsFull,
  editBands,
  failedBands,
  followBands,
  holdBands,
  holdSignatories,
  isOwnSave,
  landedSignatories,
  leftSignatories,
  leftBands,
  limitBefore,
  limitProblem,
  minimumProblem,
  pressedBands,
  pressedSignatories,
  readBands,
  readSignatories,
  savedBands,
  settledBands,
  showStoredBands,
  signatoryChanges,
  withBand,
  withBandText,
  withSignatoryText,
  withoutBand,
  type BandRow,
  type HeldBands,
  type HeldSignatories,
  type SignatoryForm,
  type StoredBands,
} from './procurement-policy-form';

/** A band as it is sent, with its approval number: 1 for the open one, 2 below 10,000, 3 above. */
const band = (upTo: number | null, minimumQuotations: number) => ({
  upTo,
  minimumQuotations,
  approvalBand: upTo === null ? 1 : upTo < 10_000 ? 2 : 3,
});
/** One that says it is new: the server gives it a number of its own. */
const newBand = (upTo: number, minimumQuotations: number): AdministrationPolicyBand => ({
  upTo,
  minimumQuotations,
  approvalBand: null,
});

const THREE = [band(5000, 1), band(50_000, 2), band(null, 3)];
const stored = (
  version = 1,
  quotationBands: readonly (AdministrationQuotationBand & { approvalBand?: number })[] = THREE,
): StoredBands => ({
  version,
  quotationBands: quotationBands.map((one) => ({
    ...band(one.upTo, one.minimumQuotations),
    chains: [],
    ...one,
  })),
});

/** Rows as typed: a limit and a minimum each, the last limit null. */
const typed = (...texts: [string | null, string][]): BandRow[] =>
  texts.map(([upTo, minimum], index) => ({
    key: `row-${index}`,
    upTo,
    minimum,
    approvalBand: null,
  }));

const texts = ({ rows }: HeldBands): [string | null, string][] =>
  rows.map(({ upTo, minimum }) => [upTo, minimum]);
const keys = ({ rows }: HeldBands): string[] => rows.map(({ key }) => key);

/** The bands of a card just opened on them. */
const opened = (base = stored()): HeldBands => holdBands(base, 1);
/** A Save that was pressed, and whose answer never came. */
const losing = (held: HeldBands): HeldBands => failedBands(pressedBands(held));
/** The bands drawn under a read of their own, with no save out. */
const following = (held: HeldBands, read = stored(), refused = false): HeldBands =>
  followBands(held, read, held.readAt + 1, { busy: false, refused });

/** A held form with the row at `index` typed in. */
const typing = (
  held: HeldBands,
  index: number,
  text: { upTo: string } | { minimum: string },
): HeldBands => withBandText(held, held.rows[index]?.key ?? 'none', text);

describe('what a band’s boxes hold', () => {
  it('reads an amount as the number it is, and nothing as missing', () => {
    const cases: [string, ReturnType<typeof limitProblem>][] = [
      ['', 'missing'],
      ['  ', 'missing'],
      ['.', 'missing'],
      ['1000.', null],
      ['1000.25', null],
      ['0', null],
      [String(MONEY_MAX_AMOUNT), null],
      [String(MONEY_MAX_AMOUNT + 1), 'tooLarge'],
      ['9'.repeat(400), 'tooLarge'],
    ];
    for (const [text, problem] of cases) {
      expect(limitProblem(typed([text, '1'], [null, '3']), 0), `"${text}"`).toBe(problem);
    }
  });

  it('takes a minimum of 1 to 20, whole', () => {
    const cases: [string, ReturnType<typeof minimumProblem>][] = [
      ['', 'missing'],
      [' ', 'missing'],
      ['0', 'notWhole'],
      ['1', null],
      ['03', null],
      ['20', null],
      ['21', 'notWhole'],
      ['1.5', 'notWhole'],
      ['3.0', 'notWhole'],
      ['-1', 'notWhole'],
    ];
    for (const [text, problem] of cases) {
      expect(
        minimumProblem({ key: 'a', upTo: null, minimum: text, approvalBand: 1 }),
        `"${text}"`,
      ).toBe(problem);
    }
  });

  it('puts a limit that does not rise on the later row, compared as numbers', () => {
    const equal = typed(['5000', '1'], ['5000.', '2'], [null, '3']);
    expect(equal.map((_row, index) => limitProblem(equal, index))).toEqual([
      null,
      'notAbove',
      null,
    ]);
    expect(limitBefore(equal, 1)).toBe(5000);
    // «900» is above «5000» as text.
    const falling = typed(['5000', '1'], ['900', '2'], ['6000', '2'], [null, '3']);
    expect(falling.map((_row, index) => limitProblem(falling, index))).toEqual([
      null,
      'notAbove',
      null,
      null,
    ]);
  });

  it('judges no limit against a row before it that holds none, or one that is refused itself', () => {
    const blank = typed(['5000', '1'], ['', '2'], ['100', '2'], [null, '3']);
    expect(blank.map((_row, index) => limitProblem(blank, index))).toEqual([
      null,
      'missing',
      null,
      null,
    ]);
    const huge = typed([String(MONEY_MAX_AMOUNT * 2), '1'], ['100', '2'], [null, '3']);
    expect(huge.map((_row, index) => limitProblem(huge, index))).toEqual(['tooLarge', null, null]);
    expect(limitBefore(huge, 1)).toBeNull();
    expect(limitBefore(huge, 0)).toBeNull();
  });
});

describe('the same rule on both sides', () => {
  it.each<[string, BandRow[]]>([
    ['the default', typed([null, '3'])],
    ['three rising', typed(['5000', '1'], ['50000.5', '2'], [null, '3'])],
    ['two equal', typed(['5000', '1'], ['5000', '2'], [null, '3'])],
    ['one falling', typed(['5000', '1'], ['900', '2'], [null, '3'])],
    ['two falling', typed(['5000', '1'], ['900', '2'], ['800', '2'], [null, '3'])],
    ['a minimum of none', typed(['5000', '0'], [null, '3'])],
    ['a minimum of too many', typed(['5000', '1'], [null, '21'])],
    ['a limit past the ceiling', typed([String(MONEY_MAX_AMOUNT + 1), '1'], [null, '3'])],
  ])('%s: the rows marked here are the rows the contract names', (_name, rows) => {
    const marked = rows.flatMap((row, index) => [
      ...(limitProblem(rows, index) === null ? [] : [`${index}.upTo`]),
      ...(minimumProblem(row) === null ? [] : [`${index}.minimumQuotations`]),
    ]);
    const body = bandsBody({ ...opened(), rows });
    const parsed = UpdateAdministrationProcurementPolicySchema.safeParse(body);
    const named = parsed.success
      ? []
      : parsed.error.issues.map((issue) => issue.path.slice(1).join('.'));
    // One box may break two of the contract's rules, and is one box still.
    expect([...new Set(named)].sort()).toEqual(marked.sort());
    expect(parsed.success).toBe(marked.length === 0);
  });
});

describe('a band added and taken off', () => {
  it('goes empty just before the open band, which stays last', () => {
    const one = withBand(opened(stored(1, [...DEFAULT_QUOTATION_BANDS])));
    expect(texts(one)).toEqual([
      ['', ''],
      [null, '3'],
    ]);
    expect(texts(withBand(typing(one, 0, { upTo: '5000' })))).toEqual([
      ['5000', ''],
      ['', ''],
      [null, '3'],
    ]);
  });

  it('stops at the most a policy takes', () => {
    let held = opened(stored(1, [...DEFAULT_QUOTATION_BANDS]));
    for (let n = 1; n < ADMINISTRATION_POLICY_MAX_BANDS; n += 1) {
      expect(bandsFull(held.rows)).toBe(false);
      held = withBand(held);
    }
    expect(held.rows).toHaveLength(ADMINISTRATION_POLICY_MAX_BANDS);
    expect(bandsFull(held.rows)).toBe(true);
    expect(withBand(held)).toBe(held);
  });

  it('comes off by its key, and the open band never does', () => {
    const held = opened();
    const [first, second, open] = keys(held) as [string, string, string];
    expect(texts(withoutBand(held, first))).toEqual([
      ['50000', '2'],
      [null, '3'],
    ]);
    // The row after it keeps its own key: only its number moves.
    expect(keys(withoutBand(held, first))).toEqual([second, open]);
    expect(withoutBand(held, open).rows).toHaveLength(3);
    expect(texts(withoutBand(withoutBand(held, first), second))).toEqual([[null, '3']]);
  });

  it('never gives a new row the key of one that was there', () => {
    const held = opened();
    const again = withBand(withoutBand(withBand(held), 'band-3'));
    expect(new Set([...keys(held), 'band-3', ...keys(again)]).size).toBe(5);
    expect(new Set(keys(again)).size).toBe(4);
  });
});

describe('what a Save would change', () => {
  it('is a number, never the way it is typed', () => {
    const held = opened();
    expect(bandsChanged(held)).toBe(false);
    expect(bandsChanged(typing(held, 0, { upTo: '5000.' }))).toBe(false);
    expect(bandsChanged(typing(held, 1, { minimum: '02' }))).toBe(false);
    expect(bandsChanged(typing(held, 0, { upTo: '5001' }))).toBe(true);
    expect(bandsChanged(typing(held, 2, { minimum: '4' }))).toBe(true);
    // An emptied box is a change, so that Save says what is missing rather than sleep.
    expect(bandsChanged(typing(held, 0, { upTo: '' }))).toBe(true);
    expect(bandsChanged(typing(held, 0, { minimum: '' }))).toBe(true);
    expect(bandsChanged(withBand(held))).toBe(true);
    expect(bandsChanged(withoutBand(held, keys(held)[0] ?? ''))).toBe(true);
  });

  it('sends every band in order, with the version it was typed over', () => {
    const held = typing(opened(stored(7)), 0, { upTo: '6000.5' });
    expect(bandsBody(held)).toEqual({
      version: 7,
      quotationBands: [band(6000.5, 1), band(50_000, 2), band(null, 3)],
    });
    expect(UpdateAdministrationProcurementPolicySchema.safeParse(bandsBody(held)).success).toBe(
      true,
    );
  });
});

describe('a band’s approval number', () => {
  const numbers = (held: HeldBands) =>
    bandsBody(held).quotationBands.map(({ approvalBand }) => approvalBand);

  it('goes back with its band, whatever its limit becomes and wherever it moves', () => {
    const held = opened();
    expect(numbers(held)).toEqual([2, 3, 1]);
    expect(numbers(typing(held, 0, { upTo: '49000' }))).toEqual([2, 3, 1]);
    expect(numbers(withoutBand(held, keys(held)[0] ?? ''))).toEqual([3, 1]);
    // A change of it alone is nobody's edit.
    expect(bandsChanged(readBands(held, stored(2)))).toBe(false);
  });

  it('is none for a band added, unless its limit is one that is stored and no other row’s', () => {
    const added = typing(withBand(opened()), 2, { upTo: '90000' });
    expect(numbers(added)).toEqual([2, 3, null, 1]);
    // Its own band's limit, typed beside it: the row that holds the number keeps it.
    expect(numbers(typing(added, 2, { upTo: '50000' }))).toEqual([2, 3, null, 1]);
    // Taken out by mistake and typed again: it is that band, with its chains.
    const held = opened();
    const again = withBand(withoutBand(held, keys(held)[1] ?? ''));
    expect(numbers(typing(again, 1, { upTo: '50000.' }))).toEqual([2, 3, 1]);
    // Two rows of one limit are refused, and never both take its number.
    const twice = typing(withBand(typing(again, 1, { upTo: '50000' })), 2, { upTo: '50000' });
    expect(numbers(twice)).toEqual([2, 3, null, 1]);
  });

  it('is the one the server gave, from the save’s answer on, also once its limit is typed over', () => {
    const added = typing(withBand(opened()), 2, { upTo: '90000' });
    const pressed = pressedBands(typing(added, 2, { minimum: '2' }));
    const sent = [band(5000, 1), band(50_000, 2), newBand(90_000, 2), band(null, 3)];
    expect(bandsBody(pressed).quotationBands).toEqual(sent);
    const four = stored(
      2,
      sent.map((one) => ({ ...one, approvalBand: one.approvalBand ?? 4 })),
    );
    const saved = savedBands(pressed, four);
    expect(keys(saved)).toEqual(keys(added));
    expect(bandsChanged(saved)).toBe(false);
    expect(numbers(typing(saved, 2, { upTo: '95000' }))).toEqual([2, 3, 4, 1]);
    // Typed over while the save was out, and while its lost answer was: still that band.
    const over = typing(pressed, 2, { upTo: '95000' });
    expect(numbers(savedBands(over, four))).toEqual([2, 3, 4, 1]);
    const lost = failedBands(pressed);
    expect(numbers(readBands(typing(lost, 2, { upTo: '95000' }), four))).toEqual([2, 3, 4, 1]);
    // Found by a read that an earlier press sent it in, though a later one sent something else.
    const again = failedBands(pressedBands(typing(lost, 0, { minimum: '4' })));
    expect(numbers(readBands(typing(again, 2, { upTo: '95000' }), four))).toEqual([2, 3, 4, 1]);
    // Also where the later press sent that band with another limit.
    const other = failedBands(pressedBands(typing(lost, 2, { upTo: '95000' })));
    expect(numbers(readBands(other, four))).toEqual([2, 3, 4, 1]);
  });

  it('goes back to each stored band once the bands are typed back by other rows', () => {
    const held = opened();
    // The first band out, the next typed as it was, and that one typed again in a new row.
    const moved = typing(withoutBand(held, keys(held)[0] ?? ''), 0, { upTo: '5000' });
    const back = editBands(withBand(moved), (current) =>
      typing(typing(current, 0, { minimum: '1' }), 1, { upTo: '50000', minimum: '2' }),
    );
    expect(bandsChanged(back)).toBe(false);
    expect(numbers(back)).toEqual([2, 3, 1]);
    expect(numbers(typing(back, 2, { minimum: '9' }))).toEqual([2, 3, 1]);
  });

  it('is the stored band’s of its limit where that one’s row was taken out, whichever row it is typed over', () => {
    const held = opened();
    // Meant to take out the second band, took out the first, and typed the first over what was left.
    const slip = [{ upTo: '5000' }, { minimum: '1' }].reduce<HeldBands>(
      (current, text) => typing(current, 0, text),
      withoutBand(held, keys(held)[0] ?? ''),
    );
    expect(numbers(slip)).toEqual([2, 1]);
    expect(numbers(typing(withBand(slip), 1, { upTo: '60000' }))).toEqual([2, null, 1]);
    // The first typed up to the second's limit, and the second taken out: the second is what is left.
    const up = typing(withoutBand(held, keys(held)[1] ?? ''), 0, { upTo: '50000' });
    expect(numbers(up)).toEqual([3, 1]);
    // A band taken off by typing the ones after it over: each keeps its chain, down to the last.
    const four = opened(
      stored(1, [...THREE.slice(0, 2), { ...band(100_000, 2), approvalBand: 4 }, band(null, 3)]),
    );
    const down = withoutBand(
      typing(typing(four, 0, { upTo: '50000' }), 1, { upTo: '100000' }),
      keys(four)[2] ?? '',
    );
    expect(numbers(down)).toEqual([3, 4, 1]);
    // A limit that no band is stored with leaves the row its number.
    expect(numbers(typing(slip, 0, { upTo: '5500' }))).toEqual([3, 1]);
  });

  it('stays with its limit when a band is put in the middle by typing over the limits after it', () => {
    // 20,000 over the 50,000 there was, and 50,000 again in the new row.
    const over = typing(withBand(opened()), 1, { upTo: '20000' });
    expect(numbers(over)).toEqual([2, 3, null, 1]);
    expect(numbers(typing(over, 2, { upTo: '50000' }))).toEqual([2, null, 3, 1]);
    // Below two bands: each keeps its chain, and none is handed to the next one down.
    const four = opened(
      stored(1, [...THREE.slice(0, 2), { ...band(100_000, 2), approvalBand: 4 }, band(null, 3)]),
    );
    const inserted = [
      { index: 1, upTo: '20000' },
      { index: 2, upTo: '50000' },
      { index: 3, upTo: '100000' },
    ].reduce((held, { index, upTo }) => typing(held, index, { upTo }), withBand(four));
    expect(numbers(inserted)).toEqual([2, null, 3, 4, 1]);
    // Limits that only rise, with no row added, are the same bands.
    const raised = typing(typing(four, 1, { upTo: '100000' }), 2, { upTo: '200000' });
    expect(numbers(raised)).toEqual([2, 3, 4, 1]);
  });

  it('is kept by a band whose save was stored late and then met as a stale one', () => {
    const added = typing(typing(withBand(opened()), 2, { upTo: '90000' }), 2, { minimum: '2' });
    const sent = [band(5000, 1), band(50_000, 2), { ...band(90_000, 2), approvalBand: 4 }];
    const late = stored(2, [...sent, band(null, 3)]);
    // The read after the lost answer still said nothing was stored, so Save was pressed again.
    const again = pressedBands(settledBands(losing(added), stored()));
    const shown = readBands(again, late, true);
    expect(bandsChanged(shown)).toBe(false);
    expect(numbers(typing(shown, 2, { upTo: '95000' }))).toEqual([2, 3, 4, 1]);
    // Typed over before that read came, it is the band that was sent all the same.
    const over = typing(again, 2, { upTo: '95000' });
    expect(numbers(readBands(over, late, true))).toEqual([2, 3, 4, 1]);
    // A row added since was in no save, and its half-typed limit is nobody's band.
    const since = typing(withBand(typing(again, 2, { upTo: '7000' })), 3, { upTo: '90000' });
    expect(readBands(since, late, true).rows.map(({ approvalBand }) => approvalBand)).toEqual([
      2,
      3,
      4,
      null,
      1,
    ]);
  });

  it('stays with the row it was sent with, where the policy a stale save met gives its band another limit', () => {
    // 20,000 put in the middle, as the case above does, with 2 offers from 50,000 on.
    const inserted = (held: HeldBands) =>
      pressedBands(
        [
          { index: 1, text: { upTo: '20000' } },
          { index: 2, text: { upTo: '50000' } },
          { index: 2, text: { minimum: '2' } },
        ].reduce((current, { index, text }) => typing(current, index, text), withBand(held)),
      );
    const moved = stored(2, [band(5000, 1), band(55_000, 2), band(null, 3)]);
    const theirs = inserted(opened());
    expect(numbers(theirs)).toEqual([2, null, 3, 1]);
    expect(numbers(readBands(theirs, moved, true))).toEqual([2, null, 3, 1]);
    // The same where it is a save of the reader's own, whose answer was lost: they had raised the
    // 50,000 to 55,000, and then put 20,000 in its box and 50,000 in the new row.
    const own = inserted(losing(typing(opened(), 1, { upTo: '55000' })));
    expect(isOwnSave(own, moved)).toBe(true);
    expect(numbers(readBands(own, moved, true))).toEqual([2, null, 3, 1]);
  });

  it('stays with the row a lost save stored it for, though another row was typed over with its limit since', () => {
    // 70,000 added and saved, and the answer lost; then each limit is raised by one step.
    const added = losing(
      typing(typing(withBand(opened()), 2, { upTo: '70000' }), 2, { minimum: '2' }),
    );
    const raised = pressedBands(typing(typing(added, 1, { upTo: '70000' }), 2, { upTo: '100000' }));
    expect(numbers(raised)).toEqual([2, 3, null, 1]);
    const theirs = stored(2, [
      ...THREE.slice(0, 2),
      { ...band(70_000, 2), approvalBand: 4 },
      band(null, 3),
    ]);
    expect(isOwnSave(raised, theirs)).toBe(true);
    expect(numbers(readBands(raised, theirs, true))).toEqual([2, 3, 4, 1]);

    // The same where that save took the 50,000 out, and the new row now says 50,000: the number the
    // page shows it with is of a band the save removed.
    const base = opened();
    const swapped = losing(
      typing(typing(withBand(withoutBand(base, keys(base)[1] ?? '')), 1, { upTo: '20000' }), 1, {
        minimum: '2',
      }),
    );
    const again = pressedBands(typing(typing(swapped, 0, { upTo: '20000' }), 1, { upTo: '50000' }));
    expect(numbers(again)).toEqual([2, 3, 1]);
    const left = stored(2, [band(5000, 1), { ...band(20_000, 2), approvalBand: 4 }, band(null, 3)]);
    expect(isOwnSave(again, left)).toBe(true);
    expect(numbers(readBands(again, left, true))).toEqual([2, 4, 1]);
  });

  it('is not taken by a limit on its way through a stored one', () => {
    const base = opened(stored(1, [band(5000, 1), band(null, 3)]));
    const fresh = withBand(withoutBand(base, keys(base)[0] ?? ''));
    const through = ['5', '50', '500', '5000'].reduce(
      (held, upTo) => editBands(held, (current) => typing(current, 0, { upTo })),
      editBands(fresh, (current) => typing(current, 0, { minimum: '1' })),
    );
    expect(bandsChanged(through)).toBe(false);
    expect(numbers(editBands(through, (current) => typing(current, 0, { upTo: '50000' })))).toEqual(
      [null, 1],
    );
    // Left there, it is that band, and stays it whatever is typed in it next.
    const left = typing(leftBands(through), 0, { upTo: '50000' });
    expect(numbers(left)).toEqual([2, 1]);
  });

  it('is never sent for two bands, though rows changed places while a save was out', () => {
    const held = opened();
    const pressed = pressedBands(
      typing(typing(withBand(withoutBand(held, keys(held)[0] ?? '')), 1, { upTo: '90000' }), 1, {
        minimum: '2',
      }),
    );
    const answer = stored(2, [
      band(50_000, 2),
      { ...band(90_000, 2), approvalBand: 4 },
      band(null, 3),
    ]);
    const typedBack = [{ upTo: '5000' }, { minimum: '1' }].reduce<HeldBands>(
      (current, text) => editBands(current, (now) => typing(now, 0, text)),
      editBands(pressed, (current) => leftBands(withoutBand(current, keys(pressed)[1] ?? ''))),
    );
    const since = [{ upTo: '50000' }, { minimum: '2' }].reduce<HeldBands>(
      (current, text) => editBands(current, (now) => typing(now, 1, text)),
      editBands(leftBands(typedBack), withBand),
    );
    expect(numbers(savedBands(leftBands(since), answer))).toEqual([null, 3, 1]);
    // Whichever of the two is at the band's own limit is the band.
    const [, second, open] = opened().rows;
    if (second === undefined || open === undefined) throw new Error('three bands were opened');
    const two = [second, { ...second, key: 'other', upTo: '60000' }, open];
    expect(numbers({ ...opened(), rows: two })).toEqual([3, null, 1]);
  });

  it('is a new one for a band that someone else removed under what is typed', () => {
    const held = typing(opened(), 2, { minimum: '9' });
    // They took out the 5,000 band, and the open one is another number now.
    const theirs = stored(2, [band(50_000, 2), { ...band(null, 3), approvalBand: 6 }]);
    const under = readBands(held, theirs, true);
    expect(texts(under)[0]).toEqual(['5000', '1']);
    expect(numbers(under)).toEqual([null, 3, 6]);
  });
});

describe('a policy read under the bands', () => {
  const theirs = stored(2, [band(5000, 2), band(80_000, 2), band(null, 4)]);

  it('is taken while nothing is typed, and never over what is', () => {
    const held = opened();
    const followed = readBands(held, theirs);
    expect(followed.base).toBe(theirs);
    // Taken once: the card is drawn again over the same policy.
    expect(readBands(followed, theirs)).toBe(followed);
    expect(texts(followed)).toEqual([
      ['5000', '2'],
      ['80000', '2'],
      [null, '4'],
    ]);
    const mine = typing(held, 0, { upTo: '7000' });
    expect(readBands(mine, theirs)).toBe(mine);
    expect(readBands(leftBands(mine), theirs)).toEqual(leftBands(mine));
  });

  it('is not taken in the middle of a word that passes through the number it was read as', () => {
    // `20` over a 2, and 50,000 over 5,000: each holds the old number on its way.
    const held = opened();
    for (const on of [typing(held, 1, { minimum: '2' }), typing(held, 0, { upTo: '5000' })]) {
      expect(bandsChanged(on)).toBe(false);
      expect(readBands(on, theirs)).toBe(on);
      // Nor by the re-read of a stale save, which judges what is there as the reader's.
      expect(readBands(on, theirs, true)).toMatchObject({ base: theirs, rows: on.rows });
      // Once the box is left, nothing was typed after all.
      expect(texts(readBands(leftBands(on), theirs))).toEqual(texts(opened(theirs)));
    }
  });

  it('is only a higher version: not the signatures’ signal, nor the copy from before one’s own save', () => {
    const held = opened(stored(2));
    expect(readBands(held, stored(2, [band(null, 9)]))).toBe(held);
    expect(readBands(held, stored(1, [band(null, 9)]))).toBe(held);
    expect(readBands(held, stored(1, [band(null, 9)]), true)).toBe(held);
  });

  it('keeps the row, and the text, of each limit that is still there', () => {
    const held = leftBands(typing(opened(), 0, { upTo: '5000.' }));
    const followed = readBands(held, theirs);
    // 5,000 is still a limit: half typed as it was, for the next digit to follow.
    expect(texts(followed)[0]).toEqual(['5000.', '2']);
    expect(keys(followed)[0]).toBe(keys(held)[0]);
    expect(keys(followed)[2]).toBe(keys(held)[2]);
    expect(keys(held)).not.toContain(keys(followed)[1]);
    // A minimum stands as it was typed too, while it is the number stored.
    const padded = leftBands(typing(opened(), 0, { minimum: '01' }));
    const again = readBands(padded, stored(2, [band(5000, 1), band(null, 4)]));
    expect(texts(again)).toEqual([
      ['5000', '01'],
      [null, '4'],
    ]);
  });

  it('never takes a band added and left empty for the open one', () => {
    const held = withBand(opened(stored(1, [...DEFAULT_QUOTATION_BANDS])));
    const [added, open] = keys(held);
    const shown = showStoredBands(held);
    expect(texts(shown)).toEqual([[null, '3']]);
    expect(keys(shown)).toEqual([open]);
    expect(keys(shown)).not.toContain(added);
  });

  it('after a stale save is what the reader’s bands are judged against, and they stay whole', () => {
    const mine = typing(opened(), 0, { upTo: '7000' });
    const rebased = readBands(mine, theirs, true);
    expect(rebased.rows).toEqual(mine.rows);
    expect(bandsChanged(rebased)).toBe(true);
    expect(bandsBody(rebased)).toEqual({
      version: 2,
      quotationBands: [band(7000, 1), band(50_000, 2), band(null, 3)],
    });
    // Both saved the same: nothing of the reader's is left to save, and no box is rebuilt.
    const same = readBands(mine, stored(2, [band(7000, 1), ...THREE.slice(1)]), true);
    expect(bandsChanged(same)).toBe(false);
    expect(same.rows).toEqual(mine.rows);
    // What was typed is gone since the press: the bands on the page are the stored ones.
    expect(texts(readBands(opened(), theirs, true))).toEqual(texts(opened(theirs)));
  });

  it('is shown in place of the reader’s on their word', () => {
    const mine = typing(readBands(typing(opened(), 0, { upTo: '7000' }), theirs, true), 1, {
      upTo: '80000',
    });
    const shown = showStoredBands(mine);
    expect(texts(shown)).toEqual([
      ['5000', '2'],
      ['80000', '2'],
      [null, '4'],
    ]);
    expect(bandsChanged(shown)).toBe(false);
    // 80,000 was in the reader's rows, so its row is kept; no two rows share a key.
    expect(keys(shown)[1]).toBe(keys(mine)[1]);
    expect(new Set(keys(shown)).size).toBe(3);
  });

  it('starts the marks again each time the form starts clean, and only then', () => {
    const held = opened();
    const mine = typing(held, 0, { upTo: '7000' });
    expect(readBands(held, theirs).round).toBe(1);
    expect(readBands(mine, theirs, true).round).toBe(1);
    expect(savedBands(mine, theirs).round).toBe(1);
    expect(showStoredBands(mine).round).toBe(1);
    for (const same of [mine, withBand(held), withoutBand(held, 'band-1')]) {
      expect(same.round).toBe(0);
    }
    // An edit that leaves nothing to save is a clean start too, and no other edit is.
    const undo = (current: HeldBands): HeldBands => typing(current, 0, { upTo: '5000' });
    expect(editBands(mine, undo).round).toBe(1);
    expect(editBands(held, undo).round).toBe(0);
    expect(editBands(held, withBand).round).toBe(0);
    expect(editBands(mine, withBand).round).toBe(0);
    const failed = losing(mine);
    expect(editBands(failed, undo).round).toBe(0);
    // So is a read after which nothing is: what was typed back is all there is.
    expect(settledBands(undo(failed), stored()).round).toBe(1);
    expect(settledBands(failed, stored()).round).toBe(0);
  });
});

describe('the bands once a Save was answered', () => {
  const mine = typing(opened(), 0, { upTo: '7000.' });
  const answer = stored(2, [band(7000, 1), ...THREE.slice(1)]);

  it('are judged against the answer, with nothing left to save and no box touched', () => {
    const saved = savedBands(mine, answer);
    expect(saved.rows).toEqual(mine.rows);
    expect(bandsChanged(saved)).toBe(false);
    // The screen still holds the policy from before the save: it is not taken back.
    expect(readBands(saved, stored(1))).toBe(saved);
  });

  it('keep what was typed while it was out, also what was typed back', () => {
    const since = savedBands(typing(mine, 1, { minimum: '5' }), answer);
    expect(texts(since)[1]).toEqual(['50000', '5']);
    expect(bandsChanged(since)).toBe(true);
    const undone = savedBands(typing(mine, 0, { upTo: '5000' }), answer);
    expect(texts(undone)[0]).toEqual(['5000', '1']);
    expect(bandsBody(undone)).toEqual({ version: 2, quotationBands: THREE });
    expect(bandsChanged(undone)).toBe(true);
  });
});

describe('the bands once a Save failed, which may have stored them', () => {
  const mine = typing(opened(), 0, { upTo: '7000' });
  const failed = losing(mine);
  const own = stored(2, [band(7000, 1), ...THREE.slice(1)]);
  /** The reader's next press, whose answer was lost too. */
  const twice = losing(typing(failed, 1, { minimum: '5' }));

  it('are still to save, and so is the number from before typed back', () => {
    expect(bandsChanged(failed)).toBe(true);
    const undone = typing(failed, 0, { upTo: '5000' });
    expect(bandsChanged(undone)).toBe(true);
    expect(bandsBody(undone)).toEqual({ version: 1, quotationBands: THREE });
  });

  it('are the reader’s own where a newer policy holds what was sent, whatever was typed since', () => {
    expect(isOwnSave(failed, own)).toBe(true);
    const found = readBands(failed, own);
    expect(found.rows).toEqual(mine.rows);
    expect(bandsChanged(found)).toBe(false);
    expect(found).toMatchObject({ base: own, own: true, found: 1, round: 1 });
    // Found once.
    expect(readBands(found, own)).toBe(found);
    const since = readBands(typing(failed, 1, { minimum: '5' }), own);
    expect(since.found).toBe(1);
    expect(bandsBody(since)).toEqual({
      version: 2,
      quotationBands: [band(7000, 1), band(50_000, 5), band(null, 3)],
    });
    const undone = readBands(typing(failed, 0, { upTo: '5000' }), own);
    expect(bandsBody(undone)).toEqual({ version: 2, quotationBands: THREE });
    expect(bandsChanged(undone)).toBe(true);
  });

  it('are the reader’s own, but not found, where that is what an earlier press sent', () => {
    expect(isOwnSave(twice, own)).toBe(true);
    const under = readBands(twice, own);
    expect(under).toMatchObject({ base: own, own: true, unsure: [], found: 0 });
    // The last press is all there is to save, over the one found.
    expect(bandsBody(under)).toEqual({
      version: 2,
      quotationBands: [band(7000, 1), band(50_000, 5), band(null, 3)],
    });
    expect(bandsChanged(under)).toBe(true);
    // The same where the last press was refused, which sent nothing that may be stored.
    const refused = pressedBands(typing(failed, 1, { minimum: '5' }));
    expect(readBands(refused, own, true)).toMatchObject({ base: own, own: true, found: 0 });
    // And the last one is found where both sent the same, or where it is the one stored.
    expect(readBands(losing(failed), own).found).toBe(1);
    expect(readBands(pressedBands(failed), own, true).found).toBe(1);
    const last = stored(2, [band(7000, 1), band(50_000, 5), band(null, 3)]);
    expect(readBands(twice, last).found).toBe(1);
  });

  it('are nobody’s own where the policy is another, or the one they were typed over', () => {
    const theirs = stored(2, [band(5000, 2), band(null, 4)]);
    expect(isOwnSave(failed, theirs)).toBe(false);
    // Typed back and sent, the bands from before are what the old version holds, and no news.
    const undone = leftBands(typing(failed, 0, { upTo: '5000' }));
    expect(isOwnSave(losing(undone), stored(1))).toBe(false);
    expect(isOwnSave(mine, own)).toBe(false);
    // Someone else's over a number typed back: nothing is typed, so it shows.
    const shown = readBands(undone, theirs);
    expect(texts(shown)).toEqual(texts(opened(theirs)));
    expect(bandsChanged(shown)).toBe(false);
    expect(shown.found).toBe(0);
    // Judged against theirs, what is typed is all there is to save: the failed one is over.
    expect(readBands(failed, theirs, true).unsure).toEqual([]);
    // Nor is theirs called the reader's own for the one saved before it.
    expect(readBands(savedBands(mine, own), stored(3), true).own).toBe(false);
  });

  it('are what they were once the read it asked for says that nothing was stored', () => {
    const read = settledBands(failed, stored(1));
    expect(read).toEqual({ ...failed, unsure: [] });
    expect(bandsChanged(typing(read, 0, { upTo: '5000' }))).toBe(false);
    expect(settledBands(failed, own)).toEqual(readBands(failed, own));
  });

  it('are sure again once a later Save landed', () => {
    const saved = savedBands(failed, own);
    expect(saved).toMatchObject({ own: true, unsure: [], found: 0 });
  });

  it('are settled by any later read, the same policy read again too', () => {
    const undone = typing(failed, 0, { upTo: '5000' });
    // Drawn again over the copy from before the press, nothing is known yet.
    expect(followBands(undone, stored(), 1, { busy: false, refused: false })).toBe(undone);
    const read = following(undone);
    expect(read).toMatchObject({ readAt: 2, unsure: [] });
    expect(bandsChanged(read)).toBe(false);
    expect(followBands(read, stored(), 2, { busy: false, refused: false })).toBe(read);
    expect(following(failed, own)).toMatchObject({ base: own, readAt: 2, found: 1 });
    // Someone else's over what is typed: it waits for the press, and nothing of the lost one is left.
    const theirs = stored(3, [band(null, 9)]);
    expect(following(failed, theirs)).toMatchObject({
      base: stored(),
      rows: failed.rows,
      unsure: [],
    });
    // Taken over it once Save asked: what is typed stays, but the numbers of the bands they removed.
    expect(following(failed, theirs, true)).toMatchObject({
      base: theirs,
      rows: failed.rows.map((row) => (row.upTo === null ? row : { ...row, approvalBand: null })),
    });
    const later = following(failed);
    expect(followBands(later, theirs, 2, { busy: false, refused: true }).base).toBe(theirs);
  });

  it('are not settled by a read that came while a save was out, for it may be from before it', () => {
    const out = { busy: true, refused: false };
    const pressed = pressedBands(mine);
    expect(followBands(pressed, stored(), 1, out)).toBe(pressed);
    const passed = followBands(pressed, stored(), 2, out);
    expect(passed).toEqual({ ...pressed, readAt: 2 });
    const lost = failedBands(passed);
    expect(followBands(lost, stored(), 2, { ...out, busy: false })).toBe(lost);
    // A newer policy in it moves nothing meanwhile, and is met once the save was answered.
    const ahead = followBands(pressed, own, 2, out);
    expect(ahead.base).toEqual(stored());
    const met = followBands(failedBands(ahead), own, 2, { ...out, busy: false });
    expect(met).toMatchObject({ base: own, found: 1 });
  });
});

// ── Who signs the papers ────────────────────────────────────────────────────

const SIGNATORIES: AdministrationSignatoryDto[] = [
  { role: 'procurementOfficer', title: 'مسؤول المشتريات', name: 'اسم أول' },
  { role: 'procurementManager', title: 'مدير المشتريات', name: 'اسم ثان' },
  { role: 'affairsManager', title: 'مدير الشئون الإدارية', name: null },
];
const signatories = (
  role: AdministrationSignatoryDto['role'],
  change: Partial<AdministrationSignatoryDto>,
  from = SIGNATORIES,
): AdministrationSignatoryDto[] =>
  from.map((one) => (one.role === role ? { ...one, ...change } : one));

const writing = (held: HeldSignatories, form: Partial<SignatoryForm>): HeldSignatories => ({
  ...held,
  form: { ...held.form, ...form },
});

const opening = (from = SIGNATORIES): HeldSignatories => holdSignatories(from, 1);
/** The signatures under a read of their own, with no save out. */
const reading = (held: HeldSignatories, from: AdministrationSignatoryDto[]): HeldSignatories =>
  readSignatories(held, from, held.readAt + 1, false);
/** A Save that was pressed and answered that it is stored. */
const landing = (held: HeldSignatories): HeldSignatories => {
  const pressed = pressedSignatories(held);
  return landedSignatories(pressed, pressed);
};

describe('what a signatures’ Save sends', () => {
  const held = opening();

  it('reads a blank name as an empty box, each role by its name and not its place', () => {
    expect(held.form.affairsManagerName).toBe('');
    expect(opening([...SIGNATORIES].reverse()).form).toEqual(held.form);
    expect(signatoryChanges(held)).toEqual([]);
  });

  it.each<[string, Partial<SignatoryForm>, ReturnType<typeof signatoryChanges>]>([
    [
      'a title',
      { procurementManagerTitle: 'مدير إدارة المشتريات' },
      [{ role: 'procurementManager', title: 'مدير إدارة المشتريات' }],
    ],
    [
      'a name, trimmed',
      { affairsManagerName: ' اسم ثالث ' },
      [{ role: 'affairsManager', name: 'اسم ثالث' }],
    ],
    [
      'both of one role',
      { procurementOfficerTitle: 'أخصائي مشتريات', procurementOfficerName: 'اسم رابع' },
      [{ role: 'procurementOfficer', title: 'أخصائي مشتريات', name: 'اسم رابع' }],
    ],
    [
      'two roles, in signing order',
      { affairsManagerName: 'اسم ثالث', procurementOfficerName: 'اسم رابع' },
      [
        { role: 'procurementOfficer', name: 'اسم رابع' },
        { role: 'affairsManager', name: 'اسم ثالث' },
      ],
    ],
    [
      'a name taken off, as blank and never as null',
      { procurementOfficerName: '  ' },
      [{ role: 'procurementOfficer', name: '' }],
    ],
  ])('%s', (_name, form, sent) => {
    const changes = signatoryChanges(writing(held, form));
    expect(changes).toEqual(sent);
    expect(UpdateAdministrationSignatoriesSchema.parse({ signatories: changes })).toEqual({
      signatories: sent,
    });
  });

  it('is nothing for spaces around a value, or in an empty box', () => {
    expect(
      signatoryChanges(
        writing(held, { procurementOfficerName: 'اسم أول ', affairsManagerName: '   ' }),
      ),
    ).toEqual([]);
  });

  it('counts an emptied title as a change, for the press to say it is required', () => {
    const changes = signatoryChanges(writing(held, { affairsManagerTitle: ' ' }));
    expect(changes).toEqual([{ role: 'affairsManager', title: '' }]);
    expect(UpdateAdministrationSignatoriesSchema.safeParse({ signatories: changes }).success).toBe(
      false,
    );
  });

  it('is bounded where the contract is', () => {
    const at = (length: number): boolean =>
      UpdateAdministrationSignatoriesSchema.safeParse({
        signatories: [
          { role: 'affairsManager', title: 'ا'.repeat(length), name: 'ا'.repeat(length) },
        ],
      }).success;
    expect(at(SIGNATORY_TEXT_MAX)).toBe(true);
    expect(at(SIGNATORY_TEXT_MAX + 1)).toBe(false);
  });
});

describe('the signatures read again', () => {
  const held = opening();

  it('are taken once, and move nothing when they say the same', () => {
    expect(readSignatories(held, signatories('affairsManager', { name: 'ب' }), 1, false)).toBe(
      held,
    );
    const same = reading(held, [...SIGNATORIES]);
    expect(same).toEqual({ ...held, readAt: 2 });
  });

  it('are passed over while a save is out, for they may be from before it', () => {
    const theirs = signatories('affairsManager', { name: 'ب' });
    const passed = readSignatories(held, theirs, 2, true);
    expect(passed).toEqual({ ...held, readAt: 2 });
    // Nor are they news once it is answered: the read that follows the answer is.
    expect(readSignatories(passed, theirs, 2, false)).toBe(passed);
    expect(readSignatories(passed, theirs, 3, false).form.affairsManagerName).toBe('ب');
  });

  it('let a name nobody touched follow while its role’s title is typed, and never send it back', () => {
    const mine = writing(held, { procurementManagerTitle: 'مدير إدارة المشتريات' });
    const theirs = signatories('procurementManager', { name: 'اسم جديد' });
    const read = reading(mine, theirs);
    expect(read.form.procurementManagerName).toBe('اسم جديد');
    expect(read.form.procurementManagerTitle).toBe('مدير إدارة المشتريات');
    expect(signatoryChanges(read)).toEqual([
      { role: 'procurementManager', title: 'مدير إدارة المشتريات' },
    ]);
  });

  it('keep the reader’s own over a value both changed', () => {
    const mine = writing(held, { procurementManagerName: 'اسم القارئ' });
    const read = reading(mine, signatories('procurementManager', { name: 'اسم جديد' }));
    expect(signatoryChanges(read)).toEqual([{ role: 'procurementManager', name: 'اسم القارئ' }]);
  });

  it('drop from what is still to save what a save cut short had stored', () => {
    const mine = writing(held, { procurementOfficerName: 'أ', affairsManagerName: 'ب' });
    const read = reading(mine, signatories('procurementOfficer', { name: 'أ' }));
    expect(signatoryChanges(read)).toEqual([{ role: 'affairsManager', name: 'ب' }]);
    // And what someone saves after that is theirs again.
    const later = reading(read, signatories('procurementOfficer', { name: 'ج' }));
    expect(later.form.procurementOfficerName).toBe('ج');
  });

  it('take a space typed around a value for no change of it, and leave it for what follows', () => {
    const mine = writing(held, { procurementOfficerName: 'اسم أول ' });
    const elsewhere = reading(mine, signatories('affairsManager', { name: 'ب' }));
    expect(elsewhere.form.procurementOfficerName).toBe('اسم أول ');
    const here = reading(mine, signatories('procurementOfficer', { name: 'ج' }));
    expect(here.form.procurementOfficerName).toBe('ج');
  });
});

describe('a signature being typed', () => {
  const NAME = 'procurementOfficerName';
  const typed = (held: HeldSignatories, text: string): HeldSignatories =>
    withSignatoryText(held, NAME, text);
  const theirs = signatories('procurementOfficer', { name: 'ج' });

  it('is nothing to leave before its first key, and once it is left', () => {
    const held = opening();
    expect(leftSignatories(held)).toBe(held);
    const left = leftSignatories(typed(held, 'اسم أول '));
    expect(left).toMatchObject({ typing: null, form: { [NAME]: 'اسم أول ' } });
    expect(reading(left, theirs).form[NAME]).toBe('ج');
  });

  it('is judged as if it were left: a value it only passes is nothing to save', () => {
    const passing = reading(typed(opening(), 'اسم أول '), theirs);
    expect(passing.form[NAME]).toBe('اسم أول ');
    expect(signatoryChanges(passing)).toEqual([]);
    expect(pressedSignatories(passing).form[NAME]).toBe('ج');
    const on = typed(passing, 'اسم أول معدل');
    expect(signatoryChanges(on)).toEqual([{ role: 'procurementOfficer', name: 'اسم أول معدل' }]);
    expect(leftSignatories(typed(on, 'اسم أول')).form[NAME]).toBe('ج');
  });

  it('is left where the next box is typed in, as a browser that fills both does', () => {
    const passing = reading(typed(opening(), 'اسم أول '), theirs);
    const next = withSignatoryText(passing, 'affairsManagerName', 'ب');
    expect(next.form[NAME]).toBe('ج');
    expect(next.typing).toEqual({ box: 'affairsManagerName', over: '' });
  });

  it.each([
    ['landed', (pressed: HeldSignatories) => landedSignatories(typed(pressed, 'اسم أول'), pressed)],
    [
      'failed and was found stored',
      (pressed: HeldSignatories) => reading(typed(pressed, 'اسم أول'), theirs),
    ],
  ])('back to the old value while a save is out is still to save once that %s', (_how, settle) => {
    const held = leftSignatories(settle(pressedSignatories(typed(opening(), 'ج'))));
    expect(held.form[NAME]).toBe('اسم أول');
    expect(signatoryChanges(held)).toEqual([{ role: 'procurementOfficer', name: 'اسم أول' }]);
  });
});

describe('the signatures once a Save was pressed', () => {
  const pressed = pressedSignatories(writing(opening(), { affairsManagerName: ' اسم ثالث ' }));
  const landed = landedSignatories(pressed, pressed);
  const after = signatories('affairsManager', { name: 'اسم ثالث' });
  const theirs = signatories('affairsManager', { name: 'اسم رابع' });

  it('were sent as the boxes then show them', () => {
    expect(pressed.form.affairsManagerName).toBe('اسم ثالث');
    expect(pressed.form.procurementOfficerName).toBe('اسم أول');
    expect(signatoryChanges(pressed)).toEqual([{ role: 'affairsManager', name: 'اسم ثالث' }]);
  });

  it('go quiet once it landed, while the page still holds the ones from before', () => {
    expect(landed.form).toEqual(pressed.form);
    expect(signatoryChanges(landed)).toEqual([]);
    expect(readSignatories(landed, SIGNATORIES, landed.readAt, false)).toBe(landed);
    const read = reading(landed, after);
    expect(read.form.affairsManagerName).toBe('اسم ثالث');
    expect(signatoryChanges(read)).toEqual([]);
    expect(read.found).toBe(0);
    // What someone saved after it shows, before the page has read the reader's own or after.
    for (const since of [landed, read]) {
      expect(reading(since, theirs).form.affairsManagerName).toBe('اسم رابع');
    }
  });

  it('give way to the old ones where a read after it answers those: they are what is in force', () => {
    const put = reading(landed, SIGNATORIES);
    expect(put.form.affairsManagerName).toBe('');
    expect(signatoryChanges(put)).toEqual([]);
    // Typed again, they are to save again.
    const again = writing(put, { affairsManagerName: 'اسم ثالث' });
    expect(signatoryChanges(again)).toEqual([{ role: 'affairsManager', name: 'اسم ثالث' }]);
  });

  it('are still to save where it failed, until a read says what it had stored', () => {
    expect(signatoryChanges(pressed)).toHaveLength(1);
    expect(signatoryChanges(reading(pressed, SIGNATORIES))).toHaveLength(1);
    const found = reading(pressed, after);
    expect(signatoryChanges(found)).toEqual([]);
    // Stored whole, it is one more save to say and a clean start; stored in part, neither.
    expect(found).toMatchObject({ found: 1, round: 1 });
    const both = pressedSignatories(writing(pressed, { procurementOfficerName: 'اسم آخر' }));
    expect(reading(both, after)).toMatchObject({ found: 0, round: 0 });
    expect(reading(pressed, SIGNATORIES)).toMatchObject({ found: 0, round: 0 });
    // Nor is one that sent back the value that was there all along.
    const undone = pressedSignatories(writing(pressed, { affairsManagerName: '' }));
    expect(reading(undone, SIGNATORIES)).toMatchObject({ found: 0, round: 0 });
  });

  it('are still to save where it failed and the value from before was typed back, until a read', () => {
    const undone = writing(pressed, { affairsManagerName: '' });
    expect(signatoryChanges(undone)).toEqual([{ role: 'affairsManager', name: '' }]);
    // Sent, it answers for the save before it too.
    expect(signatoryChanges(landing(undone))).toEqual([]);
    expect(signatoryChanges(reading(undone, SIGNATORIES))).toEqual([]);
  });

  it.each([
    ['landed', landed],
    ['failed', pressed],
  ])('keep what was typed since, also what was typed back, when it %s', (_name, answered) => {
    for (const typed of ['اسم آخر', '']) {
      const read = reading(writing(answered, { affairsManagerName: typed }), after);
      expect(read.form.affairsManagerName).toBe(typed);
      expect(signatoryChanges(read)).toEqual([{ role: 'affairsManager', name: typed }]);
    }
    // What the save before the last one sent is the reader's own as well.
    const twice = pressedSignatories(writing(pressed, { affairsManagerName: 'اسم آخر' }));
    const undone = reading(writing(twice, { affairsManagerName: '' }), after);
    expect(signatoryChanges(undone)).toEqual([{ role: 'affairsManager', name: '' }]);
  });

  it('keep the reader’s own where it failed and someone else saved the same box', () => {
    const read = reading(pressed, theirs);
    expect(read.form.affairsManagerName).toBe('اسم ثالث');
    expect(signatoryChanges(read)).toEqual([{ role: 'affairsManager', name: 'اسم ثالث' }]);
  });

  it('show what someone else saved in a box the reader has undone, and never send it back', () => {
    // Before the page has read anything since the failure, and after it read that nothing was stored.
    for (const since of [pressed, reading(pressed, SIGNATORIES)]) {
      const read = reading(writing(since, { affairsManagerName: '' }), theirs);
      expect(read.form.affairsManagerName).toBe('اسم رابع');
      expect(signatoryChanges(writing(read, { procurementManagerName: 'اسم آخر' }))).toEqual([
        { role: 'procurementManager', name: 'اسم آخر' },
      ]);
    }
  });

  it('leave a name nobody touched to follow what someone else saved meanwhile', () => {
    const both = signatories('procurementOfficer', { name: 'اسم جديد' }, after);
    for (const answered of [pressed, landed]) {
      const read = reading(answered, both);
      expect(read.form.procurementOfficerName).toBe('اسم جديد');
      expect(signatoryChanges(read)).toEqual([]);
    }
  });

  it('start the marks again when it landed or nothing is left to save, and keep them otherwise', () => {
    expect(pressed.round).toBe(0);
    expect(landed.round).toBe(1);
    expect(reading(landed, after).round).toBe(1);
    const typed = withSignatoryText(opening(), 'affairsManagerName', 'ب');
    expect(leftSignatories(typed)).toEqual(writing(opening(), { affairsManagerName: 'ب' }));
    expect(withSignatoryText(typed, 'affairsManagerName', 'ب ج').round).toBe(0);
    expect(withSignatoryText(typed, 'affairsManagerName', ' ').round).toBe(1);
    expect(withSignatoryText(opening(), 'affairsManagerName', ' ').round).toBe(0);
    expect(withSignatoryText(pressed, 'affairsManagerName', '').round).toBe(0);
  });
});
