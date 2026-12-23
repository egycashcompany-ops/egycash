// The procurement policy's two forms (P3 plan §4.1, §9.4), mirroring the contracts: pure, so a spec
// proves each rule without a browser. The server decides; these only shape what is sent and say what
// is wrong before a round trip — a refused band is a plain 400, which names no box.
//
// THE VALUE BANDS are one value, sent whole:
//   • A ROW is a limit and a minimum, as their boxes hold them; the last row is the open band and has
//     no limit. The limits rise, and one that does not is wrong on the later row, as in the contract.
//   • NOTHING IS A CHANGE BUT A NUMBER: a half-typed `1000.` is the 1,000 already stored.
//   • A NEWER POLICY is taken by itself while the reader has changed nothing. What they changed stays
//     whole — the rows have no ids, so two people's cannot be told apart — and only a save refused
//     for a moved version puts it over the newer policy, for the next Save to be judged against.
//   • A ROW KEEPS ITS KEY AND ITS TEXT while its limit is there, whatever is read under it, so the
//     box being typed in is never rebuilt and what is half typed never tidied.
//
// THE SIGNATURES are six values with no version, saved one by one:
//   • THE FORM IS FLAT, a title and a name per role: with one entry per role, a name nobody touched
//     would be written back over someone else's save because its title was.
//   • ONLY WHAT CHANGED IS SENT, trimmed; a name emptied is sent blank, which takes it off the
//     papers, and a title is required, since a signature stands over an office.
//   • WHAT WAS TYPED SINCE A SAVE WAS PRESSED IS THE READER'S, the value from before typed back too:
//     so what was last read, what is stored and what was last sent are each held on their own.
import {
  ADMINISTRATION_POLICY_MAX_BANDS,
  ADMINISTRATION_SIGNATORY_ROLES,
  AdministrationQuotationBandSchema,
  type AdministrationProcurementPolicyDto,
  type AdministrationQuotationBand,
  type AdministrationSignatoryDto,
  type AdministrationSignatoryRole,
  type UpdateAdministrationProcurementPolicy,
  type UpdateAdministrationSignatories,
} from '@ecms/contracts';

// ── The value bands ─────────────────────────────────────────────────────────

/** One band as the card holds it. */
export interface BandRow {
  /** React's key, the row's own from when it is first drawn: a number would move to the next row. */
  key: string;
  /** The limit as `MoneyInput` hands it back; null for the open band, the last. */
  upTo: string | null;
  minimum: string;
}

/** What the bands are judged against: the stored ones, and the version the next Save sends. */
export type StoredBands = Pick<AdministrationProcurementPolicyDto, 'quotationBands' | 'version'>;

export interface HeldBands {
  base: StoredBands;
  rows: readonly BandRow[];
  /** How many rows were ever drawn, so no two share a key. */
  drawn: number;
  /** Raised each time the form starts clean, which takes a refused press's marks away. */
  round: number;
}

/** The open band's row is always there, so its key never changes. */
const OPEN = 'open';

/**
 * The amount a box holds, or null while it holds none. `MoneyInput` hands back what is half typed:
 * `1000.` is 1,000, and a bare `.` is no amount.
 */
const amountOf = (text: string): number | null => {
  const amount = text.trim() === '' ? Number.NaN : Number(text);
  return Number.isNaN(amount) ? null : amount;
};

const minimumOf = (text: string): number | null => (/^\d+$/u.test(text) ? Number(text) : null);

/** The rows of `bands`: one whose limit is among `rows` is that row, a new one takes a new key. */
const rowsOf = (
  bands: readonly AdministrationQuotationBand[],
  rows: readonly BandRow[],
  drawn: number,
): Pick<HeldBands, 'rows' | 'drawn'> => {
  let last = drawn;
  const made = bands.map(({ upTo, minimumQuotations }): BandRow => {
    const same = rows.find((row) =>
      upTo === null || row.upTo === null ? row.upTo === upTo : amountOf(row.upTo) === upTo,
    );
    const minimum =
      same !== undefined && minimumOf(same.minimum) === minimumQuotations
        ? same.minimum
        : String(minimumQuotations);
    if (same !== undefined) return { ...same, minimum };
    if (upTo === null) return { key: OPEN, upTo, minimum };
    last += 1;
    return { key: `band-${last}`, upTo: String(upTo), minimum };
  });
  return { rows: made, drawn: last };
};

export const holdBands = (base: StoredBands): HeldBands => ({
  base,
  ...rowsOf(base.quotationBands, [], 0),
  round: 0,
});

/** Every band as it would be sent; a box that holds no number is `NaN`, which is never a band's. */
const bandsOf = (rows: readonly BandRow[]): AdministrationQuotationBand[] =>
  rows.map(({ upTo, minimum }) => ({
    upTo: upTo === null ? null : (amountOf(upTo) ?? Number.NaN),
    minimumQuotations: minimumOf(minimum) ?? Number.NaN,
  }));

/** Whether a Save would change what is stored. */
export const bandsChanged = ({ base, rows }: Pick<HeldBands, 'base' | 'rows'>): boolean => {
  const bands = bandsOf(rows);
  return (
    bands.length !== base.quotationBands.length ||
    bands.some((band, index) => {
      const stored = base.quotationBands[index];
      return band.upTo !== stored?.upTo || band.minimumQuotations !== stored.minimumQuotations;
    })
  );
};

export const bandsBody = ({ base, rows }: HeldBands): UpdateAdministrationProcurementPolicy => ({
  version: base.version,
  quotationBands: bandsOf(rows),
});

/** The bands as they are stored, in place of what the reader typed. */
export const showStoredBands = (held: HeldBands): HeldBands => ({
  ...held,
  ...rowsOf(held.base.quotationBands, held.rows, held.drawn),
  round: held.round + 1,
});

/**
 * The bands under a policy that was just read. Only a HIGHER version is one: the signatures' save
 * sends the same signal under the same version, and right after the reader's own save the screen
 * still holds the policy from before it. While nothing is typed the rows follow it; typed ones stay
 * as they are, and are judged against it only when `refused` says a stale save asked for this read.
 */
export const readBands = (held: HeldBands, read: StoredBands, refused = false): HeldBands => {
  if (read.version <= held.base.version) return held;
  if (!bandsChanged(held)) return showStoredBands({ ...held, base: read });
  return refused ? { ...held, base: read, round: held.round + 1 } : held;
};

/**
 * The bands once a Save was answered: judged against the answer from now on. The rows are not
 * touched — they are what was sent, or what the reader typed since, which is then still to save.
 */
export const savedBands = (held: HeldBands, answer: StoredBands): HeldBands => ({
  ...held,
  base: answer,
  round: held.round + 1,
});

export const bandsFull = (rows: readonly BandRow[]): boolean =>
  rows.length >= ADMINISTRATION_POLICY_MAX_BANDS;

/** An empty band just before the open one, which stays the last. */
export const withBand = (held: HeldBands): HeldBands => {
  if (bandsFull(held.rows)) return held;
  const drawn = held.drawn + 1;
  const added: BandRow = { key: `band-${drawn}`, upTo: '', minimum: '' };
  return { ...held, rows: [...held.rows.slice(0, -1), added, ...held.rows.slice(-1)], drawn };
};

/** The bands without one of them; the open band is never taken off. */
export const withoutBand = (held: HeldBands, key: string): HeldBands => ({
  ...held,
  rows: held.rows.filter((row) => row.upTo === null || row.key !== key),
});

export const withBandText = (
  held: HeldBands,
  key: string,
  typed: { upTo: string } | { minimum: string },
): HeldBands => ({
  ...held,
  rows: held.rows.map((row) => (row.key === key ? { ...row, ...typed } : row)),
});

const { upTo: LIMIT, minimumQuotations: MINIMUM } = AdministrationQuotationBandSchema.shape;

export type LimitProblem = 'missing' | 'tooLarge' | 'notAbove';

/** The limit a band's own must be above; null where the row before it holds none that counts. */
export const limitBefore = (rows: readonly BandRow[], index: number): number | null => {
  const amount = amountOf(rows[index - 1]?.upTo ?? '');
  return amount !== null && LIMIT.safeParse(amount).success ? amount : null;
};

/** What is wrong with a band's limit, or null: the contract's rules, said before the round trip. */
export const limitProblem = (rows: readonly BandRow[], index: number): LimitProblem | null => {
  const text = rows[index]?.upTo ?? null;
  if (text === null) return null;
  const amount = amountOf(text);
  if (amount === null) return 'missing';
  // The box takes no minus sign and no third decimal, so the ceiling is all that is left to refuse.
  if (!LIMIT.safeParse(amount).success) return 'tooLarge';
  const before = limitBefore(rows, index);
  return before !== null && amount <= before ? 'notAbove' : null;
};

export type MinimumProblem = 'missing' | 'notWhole';

export const minimumProblem = ({ minimum }: BandRow): MinimumProblem | null => {
  if (minimum.trim() === '') return 'missing';
  const count = minimumOf(minimum);
  return count !== null && MINIMUM.safeParse(count).success ? null : 'notWhole';
};

// ── Who signs the papers ────────────────────────────────────────────────────

/** The contract's bound on a title and on a name, as the boxes write it. */
export const SIGNATORY_TEXT_MAX = 160;

/** A title and a name per role, each on its own. */
export type SignatoryForm = Record<`${AdministrationSignatoryRole}${'Title' | 'Name'}`, string>;

export interface HeldSignatories {
  /** What was last read: the page still holds it for a moment after a save, and it is no news then. */
  read: SignatoryForm;
  /** What is stored, as far as the page knows — read, or sent by a save that landed. */
  opened: SignatoryForm;
  /** What each box held at the last press: one that holds another text now was typed in since. */
  sent: SignatoryForm;
  form: SignatoryForm;
  /** Raised by each save that lands, which takes a refused press's marks away. */
  round: number;
}

export const signatoryFormFrom = (
  signatories: readonly AdministrationSignatoryDto[],
): SignatoryForm => {
  const text = (role: AdministrationSignatoryRole, part: 'title' | 'name'): string =>
    signatories.find((one) => one.role === role)?.[part] ?? '';
  return {
    procurementOfficerTitle: text('procurementOfficer', 'title'),
    procurementOfficerName: text('procurementOfficer', 'name'),
    procurementManagerTitle: text('procurementManager', 'title'),
    procurementManagerName: text('procurementManager', 'name'),
    affairsManagerTitle: text('affairsManager', 'title'),
    affairsManagerName: text('affairsManager', 'name'),
  };
};

export const holdSignatories = (
  signatories: readonly AdministrationSignatoryDto[],
): HeldSignatories => {
  const read = signatoryFormFrom(signatories);
  return { read, opened: read, sent: read, form: read, round: 0 };
};

const everyBox = (form: SignatoryForm): (keyof SignatoryForm)[] =>
  Object.keys(form) as (keyof SignatoryForm)[];

const mapBoxes = (
  form: SignatoryForm,
  change: (value: string, box: keyof SignatoryForm) => string,
): SignatoryForm =>
  everyBox(form).reduce((next, box) => ({ ...next, [box]: change(form[box], box) }), form);

/**
 * The signatures as they were just read, under what the reader typed. Only a box whose value is not
 * the one last read has news: the page is drawn over the copy from before a save until the policy is
 * read again, and the server may answer it for up to a minute (P3 plan §8.3). A box nobody touched
 * takes the news, one the reader typed in keeps theirs, and one stored as typed is no change. A space
 * typed around a value is no change either, and stays until there is news: more may follow it.
 */
export const readSignatories = (
  held: HeldSignatories,
  signatories: readonly AdministrationSignatoryDto[],
): HeldSignatories => {
  const { opened, sent, form } = held;
  const read = signatoryFormFrom(signatories);
  const isNews = (box: keyof SignatoryForm): boolean => read[box] !== held.read[box];
  if (!everyBox(read).some(isNews)) return held;
  const untouched = (box: keyof SignatoryForm): boolean =>
    [opened, sent].every((was) => was[box] === form[box].trim());
  const withNews = (was: SignatoryForm): SignatoryForm =>
    mapBoxes(was, (value, box) => (isNews(box) ? read[box] : value));
  return {
    ...held,
    read,
    opened: withNews(opened),
    sent: withNews(sent),
    form: mapBoxes(form, (typed, box) => (isNews(box) && untouched(box) ? read[box] : typed)),
  };
};

/** The boxes as a Save sends them, and what is typed after it is judged against. */
export const pressedSignatories = (held: HeldSignatories): HeldSignatories => {
  const sent = mapBoxes(held.form, (value) => value.trim());
  return { ...held, sent, form: sent };
};

/**
 * The signatures once a Save landed: what was sent is stored, whatever the page still holds. A refused
 * press's marks go with it. A save that failed changes nothing here: how far it got is for the next
 * read to say.
 */
export const landedSignatories = (held: HeldSignatories): HeldSignatories => ({
  ...held,
  opened: held.sent,
  round: held.round + 1,
});

/**
 * What a Save sends: each role with something changed, and of it only what changed. What is stored was
 * trimmed as it was saved, so only the typing is trimmed here.
 */
export const signatoryChanges = ({
  opened,
  form,
}: Pick<HeldSignatories, 'opened' | 'form'>): UpdateAdministrationSignatories['signatories'] => {
  const changed = (box: keyof SignatoryForm): string | undefined => {
    const typed = form[box].trim();
    return typed === opened[box] ? undefined : typed;
  };
  return ADMINISTRATION_SIGNATORY_ROLES.flatMap((role) => {
    const title = changed(`${role}Title`);
    const name = changed(`${role}Name`);
    if (title === undefined && name === undefined) return [];
    return [
      { role, ...(title === undefined ? {} : { title }), ...(name === undefined ? {} : { name }) },
    ];
  });
};
