// What one sheet row SAYS, before anything decides what to do about it.
//
// The owner's standing requirement is the whole design of this file (2026-12-24): «اهم حاجه ان اي
// حاجه محطوطه فالملف اللي هبعتو تكون موجوده علي سيستم» — everything written on the paper has to end
// up somewhere, and (2026-12-28) «انا عاوزها زي مهي كدا دي مش اخطاء». So nothing here drops a cell
// it does not recognise: anything that is not one of the known wordings is kept as a note, and
// anything that cannot be read at all is reported.
//
// «ملاحظات» IS NOT A NOTES COLUMN. It is the column the sheets put everything in, and across the
// 1 025 rows it holds, in order of how often: the licence's KIND (849 rows: مؤمنة/مؤمنه/مؤقتة/
// مؤقته), nothing at all (102), a BRANCH NAME (54 — the owner's rule: «اي حد جمبو اسم فرع حطو
// فالفرع دا»), «-» (8), «مغادرة» (6), a bare DATE (3), «مؤمنة/وفاة» (1) and «شخصى» (1).
//
//   · the kind becomes `kind`;
//   · the branch is the row's branch and is read before this file sees it;
//   · «شخصى» becomes `ownership`, because that is what the word means;
//   · «وفاة» is KEPT AS A NOTE and never anything else — the owner asked for exactly that
//     (2026-12-24): «دخّل رخصهم عادي وأكتب «وفاة» في الملاحظات عشان متضيعش»;
//   · «مغادرة» marks a leaver and is kept as a note. 215 practice rows are leavers and all of them
//     are imported: «كل اللي ساب الشركه بردو هنحط معلوماتهه»;
//   · a bare date is kept as a note, as written. Those three rows carry a full licence otherwise,
//     and their kind is written on the JOB cell instead.
//
// THE KIND CAN COME OFF THE JOB CELL, for those three rows and no others. The note is preferred;
// the job cell is read only where the note held something else.
import { readDateCell, type DateCell } from './dates';

/** «مؤمنة» / «مؤقتة» — both registers use the same two words. */
export type LicenceKind = 'secured' | 'temporary';

/** Company-held or the holder's own — the weapon register's halves. */
export type WeaponOwnership = 'company' | 'personal';

/** What the row says, with every cell accounted for. */
export interface RowReading {
  readonly kind: LicenceKind | null;
  readonly licenceNumber: string | null;
  readonly issuedAt: string | null;
  readonly expiresAt: string | null;
  /** The wording the expiry column held, when it held «إعفاء ق . م» instead of a date. */
  readonly exemption: string | null;
  /** The weapon register only. «شخصى», or an exemption, makes it the holder's own. */
  readonly ownership: WeaponOwnership;
  /** What to store in the register's own notes field — «وفاة», «مغادرة», a stray date, or null. */
  readonly notes: string | null;
  readonly leaver: boolean;
  /** Cells that could not be read, named for the report. Nothing is guessed. */
  readonly unreadable: readonly string[];
}

/** The two kinds, in every spelling the eleven sheets use. */
const KINDS: ReadonlyMap<string, LicenceKind> = new Map([
  ['مؤمنة', 'secured'],
  ['مؤمنه', 'secured'],
  ['مومنة', 'secured'],
  ['مومنه', 'secured'],
  ['مؤقتة', 'temporary'],
  ['مؤقته', 'temporary'],
  ['موقتة', 'temporary'],
  ['موقته', 'temporary'],
]);

const DEATH = /وفاة|وفاه/u;
const LEAVER = /مغادرة|مغادره/u;
const PERSONAL = /شخصى|شخصي/u;

/** Any word of a cell that names a kind — «مؤمنة/وفاة» and a kind on the job cell both hide one. */
const kindIn = (cell: string): LicenceKind | null => {
  for (const word of cell.split(/[\s/،,-]+/u)) {
    const found = KINDS.get(word.trim());
    if (found !== undefined) return found;
  }
  return null;
};

/** A cell that is only a date — the three rows whose «ملاحظات» holds one. */
const bareDate = (cell: string): boolean => readDateCell(cell).kind === 'date';

/**
 * Read one row.
 *
 * `note` is «ملاحظات» with any branch name already taken out of it by the caller — the branch is
 * the row's own and is settled before the row gets here.
 */
export const readRow = (row: {
  readonly note?: string | null;
  readonly job?: string | null;
  readonly licenceNumber?: string | null;
  readonly issued?: string | null;
  readonly expiry?: string | null;
}): RowReading => {
  const note = (row.note ?? '').trim();
  const job = (row.job ?? '').trim();
  const unreadable: string[] = [];

  const issuedCell: DateCell = readDateCell(row.issued);
  const expiryCell: DateCell = readDateCell(row.expiry);
  if (issuedCell.kind === 'unreadable') unreadable.push(`تاريخ الاصدار: ${issuedCell.text}`);
  if (expiryCell.kind === 'unreadable') unreadable.push(`تاريخ الانتهاء: ${expiryCell.text}`);
  // An exemption in the ISSUE column is not a thing these sheets do, and would mean something
  // nobody has defined. Reported rather than read as an exemption.
  if (issuedCell.kind === 'exemption') unreadable.push(`تاريخ الاصدار: ${issuedCell.wording}`);

  // The note first, the job cell only for the rows whose note held something else.
  const kind = kindIn(note) ?? (note === '' || bareDate(note) ? kindIn(job) : null);

  // Everything the note said that is not the kind, kept so none of it is lost.
  const kept: string[] = [];
  if (DEATH.test(note)) kept.push('وفاة');
  if (LEAVER.test(note)) kept.push('مغادرة');
  if (bareDate(note)) kept.push(note);

  const licenceNumber = (row.licenceNumber ?? '').trim();

  return {
    kind,
    licenceNumber: licenceNumber === '' || licenceNumber === '-' ? null : licenceNumber,
    issuedAt: issuedCell.kind === 'date' ? issuedCell.ymd : null,
    expiresAt: expiryCell.kind === 'date' ? expiryCell.ymd : null,
    exemption: expiryCell.kind === 'exemption' ? expiryCell.wording : null,
    // «شخصى» says so outright; an exemption says so by implication, because «إعفاء ق م» is a fact
    // about the holder's own licence and the register keeps it on that half.
    ownership: PERSONAL.test(note) || expiryCell.kind === 'exemption' ? 'personal' : 'company',
    notes: kept.length === 0 ? null : kept.join(' · '),
    leaver: LEAVER.test(note),
    unreadable,
  };
};
