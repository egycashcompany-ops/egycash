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
//   • NEVER IN THE MIDDLE OF A WORD: a `20` typed over a 2 is that 2 on its way, and has changed
//     nothing for one key. So a policy read while a box is typed in waits until the box is left. A 2
//     typed over that 2 is no change of the text at all, and is the first key all the same.
//   • A SAVE THAT FAILED MAY BE STORED, its answer lost: until a read tells, the bands are judged
//     against what it sent too, and a newer policy that holds just that is the reader's own save. Any
//     read tells, the same policy read again too, except one that came while a save was out.
//   • ONLY WHAT THE LAST PRESS SENT IS SAID TO BE SAVED. An earlier save found stored under it is
//     nobody else's, and what the last press met is still to be said.
//   • A ROW KEEPS ITS KEY AND ITS TEXT while its limit is there, whatever is read under it, so the
//     box being typed in is never rebuilt and what is half typed never tidied.
//   • A ROW GOES BACK WITH ITS APPROVAL NUMBER (P4 plan §6.4), which is the band's and no change of its
//     own: a band sent without one is new to the server, and its orders wait for a chain of their own.
//     A row at the limit of a stored band is that band, a new row or one typed over: a save's, one
//     taken out by mistake, or one typed over to put a new band below it. The one exception is a band
//     that another row still holds by its number.
//
// THE SIGNATURES are six values with no version, saved one by one:
//   • THE FORM IS FLAT, a title and a name per role: with one entry per role, a name nobody touched
//     would be written back over someone else's save because its title was.
//   • ONLY WHAT CHANGED IS SENT, trimmed; a name emptied is sent blank, which takes it off the
//     papers, and a title is required, since a signature stands over an office.
//   • WHAT WAS TYPED SINCE A SAVE WAS PRESSED IS THE READER'S, the value from before typed back too:
//     so what is stored and what each save sent, until a read tells how it went, are held apart.
//   • EVERY READ IS TAKEN AS IT IS, once, except one that came while a save was out: it may be from
//     before that save, and another always follows the save's answer.
//   • NOR HERE IN THE MIDDLE OF A WORD: a name typed on passes through the one stored. So the box being
//     typed in keeps its text, and takes a newer value once it is left with nothing typed after all.
import {
  ADMINISTRATION_POLICY_MAX_BANDS,
  ADMINISTRATION_SIGNATORY_ROLES,
  AdministrationQuotationBandSchema,
  type AdministrationPolicyBandDto,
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
  /** The approval number it was read with; null on a band added here. */
  approvalBand: number | null;
}

/** What the bands are judged against: the stored ones, and the version the next Save sends. */
export type StoredBands = Pick<AdministrationProcurementPolicyDto, 'quotationBands' | 'version'>;

/** The bands as a press sent them, each with the row it was sent from. */
type SentBands = readonly (AdministrationQuotationBand & { key: string })[];

export interface HeldBands {
  base: StoredBands;
  /** The stored bands are a save of the reader's own: there is nobody else to tell them of. */
  own: boolean;
  /** When the copy the card last met was read; the same policy read again is a read too. */
  readAt: number;
  rows: readonly BandRow[];
  /** How many rows were ever drawn, so no two share a key. */
  drawn: number;
  /** Raised each time the form starts clean, which takes a refused press's marks away. */
  round: number;
  /** A box is being typed in: from its first key until it is left, or Save is pressed. */
  typing: boolean;
  /** What the last press sent; no bands before the first. */
  pressed: SentBands;
  /** What each save sent that failed and may be stored all the same, until a read tells. */
  unsure: readonly SentBands[];
  /** How often a read found the last press stored after all, each to be said once. */
  found: number;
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
  bands: readonly AdministrationPolicyBandDto[],
  rows: readonly BandRow[],
  drawn: number,
): Pick<HeldBands, 'rows' | 'drawn'> => {
  let last = drawn;
  const made = bands.map(({ upTo, minimumQuotations, approvalBand }): BandRow => {
    const same = rows.find((row) =>
      upTo === null || row.upTo === null ? row.upTo === upTo : amountOf(row.upTo) === upTo,
    );
    const minimum =
      same !== undefined && minimumOf(same.minimum) === minimumQuotations
        ? same.minimum
        : String(minimumQuotations);
    if (same !== undefined) return { ...same, minimum, approvalBand };
    if (upTo === null) return { key: OPEN, upTo, minimum, approvalBand };
    last += 1;
    return { key: `band-${last}`, upTo: String(upTo), minimum, approvalBand };
  });
  return { rows: made, drawn: last };
};

export const holdBands = (base: StoredBands, readAt: number): HeldBands => ({
  base,
  own: false,
  readAt,
  ...rowsOf(base.quotationBands, [], 0),
  round: 0,
  typing: false,
  pressed: [],
  unsure: [],
  found: 0,
});

/** A row's limit as it would be sent: null for the open band's, `NaN` for a box that holds none. */
const limitOf = ({ upTo }: BandRow): number | null =>
  upTo === null ? null : (amountOf(upTo) ?? Number.NaN);

/** Every band as it would be sent; a box that holds no number is `NaN`, which is never a band's. */
const bandsOf = (rows: readonly BandRow[]): SentBands =>
  rows.map((row) => ({
    key: row.key,
    upTo: limitOf(row),
    minimumQuotations: minimumOf(row.minimum) ?? Number.NaN,
  }));

const sameBands = (
  one: readonly AdministrationQuotationBand[],
  other: readonly AdministrationQuotationBand[],
): boolean =>
  one.length === other.length &&
  one.every(
    ({ upTo, minimumQuotations }, index) =>
      upTo === other[index]?.upTo && minimumQuotations === other[index].minimumQuotations,
  );

/** Whether the rows are other bands than the ones they were read as. */
const bandsTyped = ({ base, rows }: Pick<HeldBands, 'base' | 'rows'>): boolean =>
  !sameBands(bandsOf(rows), base.quotationBands);

/** Whether a Save would change what is stored, or what a save that failed may have stored. */
export const bandsChanged = (held: Pick<HeldBands, 'base' | 'rows' | 'unsure'>): boolean =>
  bandsTyped(held) || held.unsure.some((sent) => !sameBands(bandsOf(held.rows), sent));

/**
 * The rows, each with its approval number: the one it holds, while the policy has it. One typed over
 * with the limit of another stored band, which no row holds, is that band: its own row was taken out,
 * and the wrong one typed over. One without a number — added here, or its band removed by someone else
 * meanwhile — is the stored band of just its limit, if there is one, and takes its number even from a
 * row typed over since: a band is put in the middle by typing its limit over the next one's and that
 * one's in a new row. The row it was taken from is then looked at the same way. Any other whose limit
 * moved keeps its number.
 */
export const numberedRows = ({
  base: { quotationBands },
  rows,
}: Pick<HeldBands, 'base' | 'rows'>): readonly BandRow[] => {
  const holders = new Map<number, BandRow>();
  const without: BandRow[] = [];
  for (const row of rows) {
    const { approvalBand } = row;
    const stored = quotationBands.some((band) => band.approvalBand === approvalBand);
    if (approvalBand === null || !stored || holders.has(approvalBand)) without.push(row);
    else holders.set(approvalBand, row);
  }
  const bandAt = (row: BandRow) => quotationBands.find(({ upTo }) => upTo === limitOf(row));
  // A row put on the band of its own limit is never moved again, so both lists come to an end. A
  // number that one gives up here may be the next one's, so the list starts again.
  const unheld = ([number, row]: [number, BandRow]): boolean => {
    const band = bandAt(row);
    return band !== undefined && band.approvalBand !== number && !holders.has(band.approvalBand);
  };
  for (let next = [...holders].find(unheld); next; next = [...holders].find(unheld)) {
    const [number, row] = next;
    holders.delete(number);
    holders.set(bandAt(row)?.approvalBand ?? number, row);
  }
  for (const row of without) {
    const band = bandAt(row);
    const holder = band && holders.get(band.approvalBand);
    if (band === undefined || (holder !== undefined && limitOf(holder) === band.upTo)) continue;
    holders.set(band.approvalBand, row);
    if (holder !== undefined) without.push(holder);
  }
  const numbers = new Map([...holders].map(([approvalBand, { key }]) => [key, approvalBand]));
  return rows.map((row) => ({ ...row, approvalBand: numbers.get(row.key) ?? null }));
};

/** The rows, each that has no number with the one it was given, unless another row holds that. */
const givenNumbers = (
  rows: readonly BandRow[],
  given: ReadonlyMap<string, number | undefined>,
): BandRow[] => {
  const kept = new Set(rows.map(({ approvalBand }) => approvalBand));
  return rows.map((row) => {
    const number = given.get(row.key) ?? null;
    return { ...row, approvalBand: row.approvalBand ?? (kept.has(number) ? null : number) };
  });
};

/**
 * The rows with the numbers a policy gives what the last press sent, each by the limit it was sent
 * with and not by what its box holds by now. A number it was sent with is its own while the policy has
 * it, though the stored limit moved meanwhile. The two rules of `numberedRows` come before that: sent
 * with the limit that a band no row holds has now, it is that band; and a row without a number takes
 * the one of the band at just its limit, even from the row that holds it. A row added since has none
 * yet, unless an earlier save of the reader's stored it: it takes the number it was `given` then before
 * any limit of the newer policy is looked at, or the band would seem to be nobody's, and go to
 * whichever row was typed over with its limit.
 */
const numberedAsPressed = (
  { rows, pressed, base: pressedOver }: HeldBands,
  base: StoredBands,
  given: ReadonlyMap<string, number | undefined> = new Map(),
): BandRow[] => {
  const sent = rows.map((row) => ({
    ...row,
    upTo: String(pressed.find(({ key }) => key === row.key)?.upTo ?? ''),
  }));
  const own = numberedRows({ base: pressedOver, rows: sent }).map((row) => {
    const still = base.quotationBands.some((band) => band.approvalBand === row.approvalBand);
    return still ? row : { ...row, approvalBand: null };
  });
  const numbered = numberedRows({ base, rows: givenNumbers(own, given) });
  return rows.map((row, index) => ({
    ...row,
    approvalBand: numbered[index]?.approvalBand ?? null,
  }));
};

/**
 * Whether who approves some row's orders is not what the reader saw as they pressed Save: it was
 * `shown` under one approval number and now stands under another, or under none; or it was shown
 * under none, and now stands under one that has a chain.
 */
export const renumbered = (shown: readonly BandRow[], held: HeldBands): boolean => {
  const now = new Map(numberedRows(held).map(({ key, approvalBand }) => [key, approvalBand]));
  const chained = held.base.quotationBands
    .filter(({ chains }) => chains.length > 0)
    .map(({ approvalBand }) => approvalBand);
  return shown.some(({ key, approvalBand }) => {
    const number = now.get(key) ?? null;
    return approvalBand === null
      ? number !== null && chained.includes(number)
      : number !== approvalBand;
  });
};

export const bandsBody = (held: HeldBands): UpdateAdministrationProcurementPolicy => {
  const rows = numberedRows(held);
  return {
    version: held.base.version,
    quotationBands: bandsOf(rows).map(({ upTo, minimumQuotations }, index) => ({
      upTo,
      minimumQuotations,
      approvalBand: rows[index]?.approvalBand ?? null,
    })),
  };
};

/** The bands as they are stored, in place of what the reader typed. */
export const showStoredBands = (held: HeldBands): HeldBands => ({
  ...held,
  ...rowsOf(held.base.quotationBands, held.rows, held.drawn),
  round: held.round + 1,
});

/** Whether a newer policy is what a save of the reader's sent, whose answer never came. */
export const isOwnSave = ({ base, unsure }: HeldBands, read: StoredBands): boolean =>
  read.version > base.version && unsure.some((sent) => sameBands(sent, read.quotationBands));

/**
 * The bands once a Save is known to be stored, from its answer or from a later read: judged against
 * that from now on. What the rows hold is not touched — it is what was sent, or what the reader typed
 * since, which is then still to save. Each takes the approval number its band is stored with, by the
 * press that sent it and not by its limit, which may have been typed over since: a band that was new
 * and stayed without its number would be sent as another new one, off the chain set for it meanwhile.
 * Where that was an earlier press than the last, a number the last one sent stays with the row it was
 * sent with, and the earlier one gives only what no row holds.
 */
export const savedBands = (held: HeldBands, stored: StoredBands): HeldBands => {
  const sent = [held.pressed, ...held.unsure].find((one) => sameBands(one, stored.quotationBands));
  const given = new Map(
    sent?.map(({ key }, index) => [key, stored.quotationBands[index]?.approvalBand]),
  );
  return {
    ...held,
    base: stored,
    rows:
      sent === held.pressed
        ? held.rows.map((row) => ({
            ...row,
            approvalBand: given.get(row.key) ?? row.approvalBand,
          }))
        : givenNumbers(numberedAsPressed(held, stored, given), given),
    own: true,
    unsure: [],
    round: held.round + 1,
  };
};

/**
 * The bands under a policy that was just read. Only a HIGHER version is one: the signatures' save
 * sends the same signal under the same version, and right after the reader's own save the screen
 * still holds the policy from before it. While nothing is typed the rows follow it; typed ones stay
 * as they are, and are judged against it only when `refused` says a stale save asked for this read;
 * each then takes its number there, for the save may have been stored late after an earlier read.
 * A policy left for later is met again each time the card is drawn.
 */
export const readBands = (held: HeldBands, read: StoredBands, refused = false): HeldBands => {
  if (read.version <= held.base.version) return held;
  if (isOwnSave(held, read)) {
    const found = held.found + (sameBands(held.pressed, read.quotationBands) ? 1 : 0);
    return { ...savedBands(held, read), found };
  }
  const under = { ...held, base: read, own: false, unsure: [] };
  if (!held.typing && !bandsTyped(held)) return showStoredBands(under);
  if (!refused) return held;
  return { ...under, rows: numberedAsPressed(held, read), round: held.round + 1 };
};

/** The bands from a key in one of their boxes on, also a key that leaves its text as it was. */
export const typingBands = (held: HeldBands): HeldBands =>
  held.typing ? held : { ...held, typing: true };

/**
 * The bands once no box is being typed in: a policy that waited for that is then taken, or not. Rows
 * that say the stored bands are those bands, each with its approval number, whichever rows they were
 * typed in; while a box is typed in, they may only be passing them.
 */
export const leftBands = (held: HeldBands): HeldBands => ({
  ...held,
  ...(bandsTyped(held) ? {} : rowsOf(held.base.quotationBands, held.rows, held.drawn)),
  typing: false,
});

/** The bands as a Save sends them. Enter saves without leaving the box. */
export const pressedBands = (held: HeldBands): HeldBands => {
  const left = leftBands(held);
  return { ...left, pressed: bandsOf(left.rows) };
};

/** The bands once a Save failed without being refused as stale: what was pressed may be stored. */
export const failedBands = (held: HeldBands): HeldBands => ({
  ...held,
  unsure: [...held.unsure, held.pressed],
});

/** The bands after a change; one that leaves nothing to save starts the form clean. */
export const editBands = (
  held: HeldBands,
  change: (current: HeldBands) => HeldBands,
): HeldBands => {
  const next = change(held);
  if (!bandsChanged(held) || bandsChanged(next)) return next;
  return { ...next, round: held.round + 1 };
};

/** The bands under a read that came after every save was answered: it tells what each stored. */
export const settledBands = (held: HeldBands, read: StoredBands, refused = false): HeldBands =>
  editBands(held, (current) => ({ ...readBands(current, read, refused), unsure: [] }));

/**
 * The bands as they are drawn, under the policy the page holds and when it was read. A copy that came
 * while a save or its re-read was out is passed over, for it may be from before that save; a newer
 * policy in it is taken once the save is answered.
 */
export const followBands = (
  held: HeldBands,
  read: StoredBands,
  readAt: number,
  { busy, refused }: { busy: boolean; refused: boolean },
): HeldBands => {
  const came = readAt !== held.readAt;
  if (busy) return came ? { ...held, readAt } : held;
  return came ? { ...settledBands(held, read, refused), readAt } : readBands(held, read, refused);
};

export const bandsFull = (rows: readonly BandRow[]): boolean =>
  rows.length >= ADMINISTRATION_POLICY_MAX_BANDS;

/** An empty band just before the open one, which stays the last. */
export const withBand = (held: HeldBands): HeldBands => {
  if (bandsFull(held.rows)) return held;
  const drawn = held.drawn + 1;
  const added: BandRow = { key: `band-${drawn}`, upTo: '', minimum: '', approvalBand: null };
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
  typing: true,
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
  /** When the copy the boxes last met was read; the same values read again are a read too. */
  readAt: number;
  /** What is stored, as far as the page knows: read, or sent by a save that landed. */
  opened: SignatoryForm;
  /** What the boxes held at each press since: a save that failed may have stored any of it. */
  sent: readonly SignatoryForm[];
  form: SignatoryForm;
  /**
   * The box being typed in, from its first key until it is left or Save is pressed, and what was
   * stored under it by then: left holding just that, nothing was typed in it.
   */
  typing: { box: keyof SignatoryForm; over: string } | null;
  /** Raised each time the form starts clean, which takes a refused press's marks away. */
  round: number;
  /** How many saves that failed a read then found stored, each to be said once. */
  found: number;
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
  readAt: number,
): HeldSignatories => {
  const read = signatoryFormFrom(signatories);
  return { readAt, opened: read, sent: [], form: read, typing: null, round: 0, found: 0 };
};

const everyBox = (form: SignatoryForm): (keyof SignatoryForm)[] =>
  Object.keys(form) as (keyof SignatoryForm)[];

const mapBoxes = (
  form: SignatoryForm,
  change: (value: string, box: keyof SignatoryForm) => string,
): SignatoryForm =>
  everyBox(form).reduce((next, box) => ({ ...next, [box]: change(form[box], box) }), form);

/** The signatures once no box is being typed in: one that holds what was stored takes what now is. */
export const leftSignatories = (held: HeldSignatories): HeldSignatories => {
  const { typing, opened, form } = held;
  if (typing === null) return held;
  const { box, over } = typing;
  const follows = opened[box] !== over && form[box].trim() === over;
  return { ...held, typing: null, form: follows ? { ...form, [box]: opened[box] } : form };
};

/**
 * The signatures as they were just read, under what the reader typed. A box nobody typed in takes
 * what was read, and one the reader typed in keeps theirs. A box typed back to the value from before
 * is one nobody typed in, unless what was read is what the reader's own save sent: then the value
 * typed back is still to save. A space typed around a value is no change, and stays: more may follow.
 * The box being typed in is told the same way, but only once it is left.
 *
 * A copy read while a save is out is passed over. So the values from before a save that landed are
 * never drawn over it, and the same values read AFTER it are what is in force: someone put them back,
 * or the server still answers them (P3 plan §8.3).
 */
export const readSignatories = (
  held: HeldSignatories,
  signatories: readonly AdministrationSignatoryDto[],
  readAt: number,
  saving: boolean,
): HeldSignatories => {
  if (readAt === held.readAt) return held;
  if (saving) return { ...held, readAt };
  const { opened, sent, typing } = held;
  const read = signatoryFormFrom(signatories);
  const ownSave = (box: keyof SignatoryForm): boolean => sent.some((was) => was[box] === read[box]);
  const follows = (box: keyof SignatoryForm): boolean =>
    box !== typing?.box &&
    held.form[box].trim() === opened[box] &&
    read[box] !== opened[box] &&
    !ownSave(box);
  // The last save failed, and what is new is all it sent: it was stored whole all the same.
  const last = sent.at(-1);
  const stored =
    last !== undefined &&
    everyBox(read).some((box) => read[box] !== opened[box]) &&
    everyBox(read).every((box) => read[box] === last[box]);
  return {
    readAt,
    opened: read,
    sent: [],
    form: mapBoxes(held.form, (typed, box) => (follows(box) ? read[box] : typed)),
    typing: typing !== null && ownSave(typing.box) ? { ...typing, over: read[typing.box] } : typing,
    round: held.round + (stored ? 1 : 0),
    found: held.found + (stored ? 1 : 0),
  };
};

/** The boxes as a Save sends them, and what is typed after it is judged against. */
export const pressedSignatories = (held: HeldSignatories): HeldSignatories => {
  const left = leftSignatories(held);
  const form = mapBoxes(left.form, (value) => value.trim());
  return { ...left, sent: [...held.sent, form], form };
};

/**
 * The signatures once a Save landed: what was sent is stored, whatever the page still holds. A refused
 * press's marks go with it. A save that failed changes nothing here: how far it got is for the next
 * read to say.
 */
export const landedSignatories = (
  held: HeldSignatories,
  pressed: HeldSignatories,
): HeldSignatories => ({
  ...held,
  opened: pressed.form,
  sent: [],
  typing: held.typing && { ...held.typing, over: pressed.form[held.typing.box] },
  round: held.round + 1,
});

/**
 * What a Save sends: each role with something changed, and of it only what changed. A box is judged
 * against what is stored and against what a save that failed may have stored, so a value typed back
 * after one is sent. What is stored was trimmed as it was saved, so only the typing is trimmed here.
 * The box being typed in is judged as if it were left, so Save sleeps over a value it only passes.
 */
export const signatoryChanges = (
  held: HeldSignatories,
): UpdateAdministrationSignatories['signatories'] => {
  const { opened, sent, form } = leftSignatories(held);
  const changed = (box: keyof SignatoryForm): string | undefined => {
    const typed = form[box].trim();
    return [opened, ...sent].every((was) => was[box] === typed) ? undefined : typed;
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

/** The signatures with one box typed in; typing that leaves nothing to save starts the form clean. */
export const withSignatoryText = (
  held: HeldSignatories,
  box: keyof SignatoryForm,
  typed: string,
): HeldSignatories => {
  const from = held.typing?.box === box ? held : leftSignatories(held);
  const typing = from.typing ?? { box, over: from.opened[box] };
  const next = { ...from, typing, form: { ...from.form, [box]: typed } };
  const cleaned = signatoryChanges(held).length > 0 && signatoryChanges(next).length === 0;
  return cleaned ? { ...next, round: held.round + 1 } : next;
};
