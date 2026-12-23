// The procurement policy's two forms (P3 plan §4.1, §9.4). The bands: what a box holds as a number,
// each wrong limit and minimum where the contract itself finds it, a row added before the open one and
// taken off without the next one becoming it, and a newer policy taken, or not, over what the reader
// typed. The signatures: only what changed is sent, a name nobody touched follows, and what is typed
// while a save is out is kept.
import { describe, expect, it } from 'vitest';
import {
  ADMINISTRATION_POLICY_MAX_BANDS,
  DEFAULT_QUOTATION_BANDS,
  MONEY_MAX_AMOUNT,
  UpdateAdministrationProcurementPolicySchema,
  UpdateAdministrationSignatoriesSchema,
  type AdministrationQuotationBand,
  type AdministrationSignatoryDto,
} from '@ecms/contracts';
import {
  SIGNATORY_TEXT_MAX,
  bandsBody,
  bandsChanged,
  bandsFull,
  holdBands,
  holdSignatories,
  landedSignatories,
  limitBefore,
  limitProblem,
  minimumProblem,
  pressedSignatories,
  readBands,
  readSignatories,
  savedBands,
  showStoredBands,
  signatoryChanges,
  withBand,
  withBandText,
  withoutBand,
  type BandRow,
  type HeldBands,
  type HeldSignatories,
  type SignatoryForm,
} from './procurement-policy-form';

const band = (upTo: number | null, minimumQuotations: number): AdministrationQuotationBand => ({
  upTo,
  minimumQuotations,
});

const THREE = [band(5000, 1), band(50_000, 2), band(null, 3)];
const stored = (version = 1, quotationBands = THREE) => ({ version, quotationBands });

/** Rows as typed: a limit and a minimum each, the last limit null. */
const typed = (...texts: [string | null, string][]): BandRow[] =>
  texts.map(([upTo, minimum], index) => ({ key: `row-${index}`, upTo, minimum }));

const texts = ({ rows }: HeldBands): [string | null, string][] =>
  rows.map(({ upTo, minimum }) => [upTo, minimum]);
const keys = ({ rows }: HeldBands): string[] => rows.map(({ key }) => key);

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
      expect(minimumProblem({ key: 'a', upTo: null, minimum: text }), `"${text}"`).toBe(problem);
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
    const body = bandsBody({ ...holdBands(stored()), rows });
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
    const one = withBand(holdBands(stored(1, [...DEFAULT_QUOTATION_BANDS])));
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
    let held = holdBands(stored(1, [...DEFAULT_QUOTATION_BANDS]));
    for (let n = 1; n < ADMINISTRATION_POLICY_MAX_BANDS; n += 1) {
      expect(bandsFull(held.rows)).toBe(false);
      held = withBand(held);
    }
    expect(held.rows).toHaveLength(ADMINISTRATION_POLICY_MAX_BANDS);
    expect(bandsFull(held.rows)).toBe(true);
    expect(withBand(held)).toBe(held);
  });

  it('comes off by its key, and the open band never does', () => {
    const held = holdBands(stored());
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
    const held = holdBands(stored());
    const again = withBand(withoutBand(withBand(held), 'band-3'));
    expect(new Set([...keys(held), 'band-3', ...keys(again)]).size).toBe(5);
    expect(new Set(keys(again)).size).toBe(4);
  });
});

describe('what a Save would change', () => {
  it('is a number, never the way it is typed', () => {
    const held = holdBands(stored());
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
    const held = typing(holdBands(stored(7)), 0, { upTo: '6000.5' });
    expect(bandsBody(held)).toEqual({
      version: 7,
      quotationBands: [band(6000.5, 1), band(50_000, 2), band(null, 3)],
    });
    expect(UpdateAdministrationProcurementPolicySchema.safeParse(bandsBody(held)).success).toBe(
      true,
    );
  });
});

describe('a policy read under the bands', () => {
  const theirs = stored(2, [band(5000, 2), band(80_000, 2), band(null, 4)]);

  it('is taken while nothing is typed, and never over what is', () => {
    const held = holdBands(stored());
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
  });

  it('is only a higher version: not the signatures’ signal, nor the copy from before one’s own save', () => {
    const held = holdBands(stored(2));
    expect(readBands(held, stored(2, [band(null, 9)]))).toBe(held);
    expect(readBands(held, stored(1, [band(null, 9)]))).toBe(held);
    expect(readBands(held, stored(1, [band(null, 9)]), true)).toBe(held);
  });

  it('keeps the row, and the text, of each limit that is still there', () => {
    const held = typing(holdBands(stored()), 0, { upTo: '5000.' });
    const followed = readBands(held, theirs);
    // 5,000 is still a limit: half typed as it was, for the next digit to follow.
    expect(texts(followed)[0]).toEqual(['5000.', '2']);
    expect(keys(followed)[0]).toBe(keys(held)[0]);
    expect(keys(followed)[2]).toBe(keys(held)[2]);
    expect(keys(held)).not.toContain(keys(followed)[1]);
    // A minimum stands as it was typed too, while it is the number stored.
    const padded = typing(holdBands(stored()), 0, { minimum: '01' });
    const again = readBands(padded, stored(2, [band(5000, 1), band(null, 4)]));
    expect(texts(again)).toEqual([
      ['5000', '01'],
      [null, '4'],
    ]);
  });

  it('never takes a band added and left empty for the open one', () => {
    const held = withBand(holdBands(stored(1, [...DEFAULT_QUOTATION_BANDS])));
    const [added, open] = keys(held);
    const shown = showStoredBands(held);
    expect(texts(shown)).toEqual([[null, '3']]);
    expect(keys(shown)).toEqual([open]);
    expect(keys(shown)).not.toContain(added);
  });

  it('after a stale save is what the reader’s bands are judged against, and they stay whole', () => {
    const mine = typing(holdBands(stored()), 0, { upTo: '7000' });
    const rebased = readBands(mine, theirs, true);
    expect(rebased.rows).toBe(mine.rows);
    expect(bandsChanged(rebased)).toBe(true);
    expect(bandsBody(rebased)).toEqual({
      version: 2,
      quotationBands: [band(7000, 1), band(50_000, 2), band(null, 3)],
    });
    // Both saved the same: nothing of the reader's is left to save, and no box is rebuilt.
    const same = readBands(mine, stored(2, [band(7000, 1), ...THREE.slice(1)]), true);
    expect(bandsChanged(same)).toBe(false);
    expect(same.rows).toBe(mine.rows);
    // What was typed is gone since the press: the bands on the page are the stored ones.
    expect(texts(readBands(holdBands(stored()), theirs, true))).toEqual(texts(holdBands(theirs)));
  });

  it('is shown in place of the reader’s on their word', () => {
    const mine = typing(
      readBands(typing(holdBands(stored()), 0, { upTo: '7000' }), theirs, true),
      1,
      {
        upTo: '80000',
      },
    );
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
    const held = holdBands(stored());
    const mine = typing(held, 0, { upTo: '7000' });
    expect(readBands(held, theirs).round).toBe(1);
    expect(readBands(mine, theirs, true).round).toBe(1);
    expect(savedBands(mine, theirs).round).toBe(1);
    expect(showStoredBands(mine).round).toBe(1);
    for (const same of [mine, withBand(held), withoutBand(held, 'band-1')]) {
      expect(same.round).toBe(0);
    }
  });
});

describe('the bands once a Save was answered', () => {
  const mine = typing(holdBands(stored()), 0, { upTo: '7000.' });
  const answer = stored(2, [band(7000, 1), ...THREE.slice(1)]);

  it('are judged against the answer, with nothing left to save and no box touched', () => {
    const saved = savedBands(mine, answer);
    expect(saved.rows).toBe(mine.rows);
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

describe('what a signatures’ Save sends', () => {
  const held = holdSignatories(SIGNATORIES);

  it('reads a blank name as an empty box, each role by its name and not its place', () => {
    expect(held.form.affairsManagerName).toBe('');
    expect(holdSignatories([...SIGNATORIES].reverse()).form).toEqual(held.form);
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
  const held = holdSignatories(SIGNATORIES);

  it('move nothing when they say the same', () => {
    expect(readSignatories(held, [...SIGNATORIES])).toBe(held);
  });

  it('let a name nobody touched follow while its role’s title is typed, and never send it back', () => {
    const mine = writing(held, { procurementManagerTitle: 'مدير إدارة المشتريات' });
    const theirs = signatories('procurementManager', { name: 'اسم جديد' });
    const read = readSignatories(mine, theirs);
    // Taken once: the card is drawn again over the same signatures, and nothing is news then.
    expect(readSignatories(read, theirs)).toBe(read);
    expect(read.form.procurementManagerName).toBe('اسم جديد');
    expect(read.form.procurementManagerTitle).toBe('مدير إدارة المشتريات');
    expect(signatoryChanges(read)).toEqual([
      { role: 'procurementManager', title: 'مدير إدارة المشتريات' },
    ]);
  });

  it('keep the reader’s own over a value both changed', () => {
    const mine = writing(held, { procurementManagerName: 'اسم القارئ' });
    const read = readSignatories(mine, signatories('procurementManager', { name: 'اسم جديد' }));
    expect(signatoryChanges(read)).toEqual([{ role: 'procurementManager', name: 'اسم القارئ' }]);
  });

  it('drop from what is still to save what a save cut short had stored', () => {
    const mine = writing(held, { procurementOfficerName: 'أ', affairsManagerName: 'ب' });
    const read = readSignatories(mine, signatories('procurementOfficer', { name: 'أ' }));
    expect(signatoryChanges(read)).toEqual([{ role: 'affairsManager', name: 'ب' }]);
    // And what someone saves after that is theirs again.
    const later = readSignatories(read, signatories('procurementOfficer', { name: 'ج' }));
    expect(later.form.procurementOfficerName).toBe('ج');
  });

  it('take a space typed around a value for no change of it, and leave it for what follows', () => {
    const mine = writing(held, { procurementOfficerName: 'اسم أول ' });
    const elsewhere = readSignatories(mine, signatories('affairsManager', { name: 'ب' }));
    expect(elsewhere.form.procurementOfficerName).toBe('اسم أول ');
    const here = readSignatories(mine, signatories('procurementOfficer', { name: 'ج' }));
    expect(here.form.procurementOfficerName).toBe('ج');
  });
});

describe('the signatures once a Save was pressed', () => {
  const pressed = pressedSignatories(
    writing(holdSignatories(SIGNATORIES), { affairsManagerName: ' اسم ثالث ' }),
  );
  const after = signatories('affairsManager', { name: 'اسم ثالث' });
  const theirs = signatories('affairsManager', { name: 'اسم رابع' });

  it('were sent as the boxes then show them', () => {
    expect(pressed.form.affairsManagerName).toBe('اسم ثالث');
    expect(pressed.form.procurementOfficerName).toBe('اسم أول');
    expect(signatoryChanges(pressed)).toEqual([{ role: 'affairsManager', name: 'اسم ثالث' }]);
  });

  it('go quiet once it landed, while the page or the server still answers the old ones', () => {
    const landed = landedSignatories(pressed);
    expect(landed.form).toEqual(pressed.form);
    expect(signatoryChanges(landed)).toEqual([]);
    expect(readSignatories(landed, SIGNATORIES)).toBe(landed);
    const read = readSignatories(landed, after);
    expect(read.form.affairsManagerName).toBe('اسم ثالث');
    expect(signatoryChanges(read)).toEqual([]);
    // Nor do they come back with news of another box.
    const elsewhere = readSignatories(
      landed,
      signatories('procurementOfficer', { name: 'اسم جديد' }),
    );
    expect(elsewhere.form.affairsManagerName).toBe('اسم ثالث');
    expect(signatoryChanges(elsewhere)).toEqual([]);
    // What someone saved after it is news, before the page has read the reader's own or after.
    for (const since of [landed, read]) {
      expect(readSignatories(since, theirs).form.affairsManagerName).toBe('اسم رابع');
    }
  });

  it('are still to save where it failed, until a read says what it had stored', () => {
    expect(readSignatories(pressed, SIGNATORIES)).toBe(pressed);
    expect(signatoryChanges(pressed)).toHaveLength(1);
    expect(signatoryChanges(readSignatories(pressed, after))).toEqual([]);
  });

  it.each([
    ['landed', landedSignatories],
    ['failed', (held: HeldSignatories): HeldSignatories => held],
  ])('keep what was typed since, also what was typed back, when it %s', (_name, answered) => {
    for (const typed of ['اسم آخر', '']) {
      // While it was out, or after its answer: over the old names first, then over the stored ones.
      for (const since of [
        answered(writing(pressed, { affairsManagerName: typed })),
        writing(answered(pressed), { affairsManagerName: typed }),
      ]) {
        const read = readSignatories(readSignatories(since, SIGNATORIES), after);
        expect(read.form.affairsManagerName).toBe(typed);
        expect(signatoryChanges(read)).toEqual([{ role: 'affairsManager', name: typed }]);
      }
    }
  });

  it('leave a name nobody touched to follow what someone else saved meanwhile', () => {
    const both = signatories('procurementOfficer', { name: 'اسم جديد' }, after);
    for (const answered of [pressed, landedSignatories(pressed)]) {
      const read = readSignatories(answered, both);
      expect(read.form.procurementOfficerName).toBe('اسم جديد');
      expect(signatoryChanges(read)).toEqual([]);
    }
  });

  it('start the marks again when it landed, and keep them when it did not', () => {
    expect(pressed.round).toBe(0);
    const landed = landedSignatories(pressed);
    expect(landed.round).toBe(1);
    expect(readSignatories(landed, after).round).toBe(1);
  });
});
