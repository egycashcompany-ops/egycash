// What to DO about a row, once it is read and its holder is known. Still no writing: this decides,
// and `run.ts` carries it out.
//
// NEITHER REGISTER IS EMPTY, and that is the fact this file exists for. Counted on the live
// database on 2026-12-28, before any of this ran:
//
//   · `security_weapon_licenses` holds 256 rows — every one of them from the ADR-042 backfill, which
//     had only two fields of HR's old employee record to work from. All 256 carry an ownership, 186
//     carry an expiry, and NOT ONE carries a licence number, an issue date or a kind.
//   · `security_professional_licenses` holds 103 rows, every one `notStarted` and completely empty.
//
// So most of the owner's rows are about somebody the register already has a row for, and the right
// move is to FILL that row rather than add a second one beside it. A holder with two weapon licences
// of one ownership is a register that cannot answer «فين رخصة فلان؟», which is the question it
// exists to answer.
//
// THREE RULES, and all three come from «عشان البيانات كلها تكون داخله صح مفهاش حاجه غلط» (owner,
// 2026-12-28):
//
//   1. A BLANK NEVER OVERWRITES A VALUE. Where the register holds a date and the sheet's cell is
//      empty, the date stays. The sheet is a snapshot of one day's paperwork, not a deletion order.
//   2. A VALUE NEVER OVERWRITES A DIFFERENT VALUE. Where both sides hold something and they
//      disagree — the backfill's expiry against the sheet's — nothing is written and the row is
//      REPORTED. One of the two is out of date and this file cannot know which; a person can.
//   3. Everything else is filled.
//
// Together they make the import IDEMPOTENT: run it twice and the second run writes nothing, because
// every blank it filled is no longer blank and nothing it filled disagrees with itself.
import { type LicenceKind, type RowReading, type WeaponOwnership } from './reading';

/** A weapon licence the register already holds, as the planner needs it. */
export interface ExistingWeaponLicence {
  readonly id: string;
  readonly ownership: WeaponOwnership;
  readonly licenseNumber: string | null;
  readonly issuedAt: string | null;
  readonly expiresAt: string | null;
  readonly kind: LicenceKind | null;
  readonly militaryExemption: boolean | null;
  readonly notes: string | null;
  readonly version: number;
}

/** A practice-licence cycle the register already holds. */
export interface ExistingPracticeLicence {
  readonly id: string;
  readonly status: string;
  readonly licenceNumber: string | null;
  readonly issuedAt: string | null;
  readonly expiresAt: string | null;
  readonly kind: LicenceKind | null;
  readonly notes: string | null;
  readonly version: number;
}

/** A field the plan would write, and what it would write there. */
export type Fields = Readonly<Record<string, string | boolean | null>>;

/** One row's verdict. */
export type RowPlan =
  /** Fill the blanks on a row the register already holds. */
  | { kind: 'fill'; id: string; version: number; set: Fields; conflicts: readonly Conflict[] }
  /** The holder has no row of this sort: open one. */
  | { kind: 'create'; set: Fields; conflicts: readonly Conflict[] }
  /** The register already says everything the sheet says. A second run lands here. */
  | { kind: 'nothing'; id: string; conflicts: readonly Conflict[] };

/** A field where the register and the sheet disagree. Neither is written; a person decides. */
export interface Conflict {
  readonly field: string;
  readonly stored: string;
  readonly sheet: string;
}

/** Fill a blank, keep a value, report a disagreement. The one rule, applied field by field. */
const reconcile = (
  field: string,
  stored: string | boolean | null,
  sheet: string | boolean | null,
  set: Record<string, string | boolean | null>,
  conflicts: Conflict[],
): void => {
  if (sheet === null || sheet === '') return; // the sheet says nothing: keep what is stored
  if (stored === null || stored === '') {
    set[field] = sheet;
    return;
  }
  if (String(stored) !== String(sheet)) {
    conflicts.push({ field, stored: String(stored), sheet: String(sheet) });
  }
};

/**
 * Two rows of ONE upload about one holder, folded into the single licence they describe.
 *
 * THE SHEETS NAME A MAN TWICE AND MEAN ONE LICENCE. His own set does it 9 times in 1 031 rows:
 * eight where one row carries the licence and the other carries nothing but the name, and one where
 * the two rows are the «مؤقتة» and «مؤمنة» STAGES of a single licence — which `security-module-design`
 * Q6 settles as one row whose `kind` moves, never two. Planned row by row, the second row of a pair
 * sees a register that was read before the first row was written and opens a second licence beside
 * it. Folding first is what makes that impossible, rather than catching it afterwards.
 *
 * Merged BEFORE the register is consulted, and that order is the point: by the time the planner
 * runs it is holding one reading per holder, so `planWeaponRow` and `planPracticeRow` do exactly
 * what they already did and neither knows this happened.
 *
 * NOT the same thing as `repeatedRows`, which drops a row the sheets say TWICE OVER — same holder,
 * same number, same dates. That is one licence typed twice and the copy carries nothing. This is two
 * rows that differ, where each may hold something the other lacks.
 *
 * WHAT EACH FIELD DOES. A blank says nothing, so the other row's value stands. Two values that
 * agree are one value. Two that DISAGREE are a conflict and NEITHER is written — the same rule
 * `reconcile` applies between the register and the sheet, for the same reason: when two records
 * disagree about a legal document, the resolution is a person reading the paper, not a precedence
 * rule. `leaver` is a flag and not a value: a man the sheets mark as gone on either row is gone.
 */
export const mergeReadings = (
  first: RowReading,
  next: RowReading,
): { readonly read: RowReading; readonly conflicts: readonly Conflict[] } => {
  const conflicts: Conflict[] = [];
  const pick = <T extends string | null>(field: string, a: T, b: T): T => {
    if (b === null || b === '') return a;
    if (a === null || a === '') return b;
    if (String(a) !== String(b)) conflicts.push({ field, stored: String(a), sheet: String(b) });
    return a;
  };
  return {
    read: {
      kind: pick('kind', first.kind, next.kind),
      licenceNumber: pick('licenceNumber', first.licenceNumber, next.licenceNumber),
      issuedAt: pick('issuedAt', first.issuedAt, next.issuedAt),
      expiresAt: pick('expiresAt', first.expiresAt, next.expiresAt),
      exemption: pick('exemption', first.exemption, next.exemption),
      notes: pick('notes', first.notes, next.notes),
      // The grouping key for a weapon row, so the two are equal by construction; the practice
      // register has no ownership and never reads it.
      ownership: first.ownership,
      leaver: first.leaver || next.leaver,
      unreadable: [...first.unreadable, ...next.unreadable],
    },
    conflicts,
  };
};

/**
 * What to do about a weapon row.
 *
 * `existing` is every weapon licence the holder already has. The one of the SAME OWNERSHIP is the
 * one this row is about: a man may hold a company weapon and his own, and they are two rows.
 */
export const planWeaponRow = (
  read: RowReading,
  existing: readonly ExistingWeaponLicence[],
): RowPlan => {
  const set: Record<string, string | boolean | null> = {};
  const conflicts: Conflict[] = [];
  const mine = existing.find((licence) => licence.ownership === read.ownership);

  const sheetNotes = read.notes;
  const exemption = read.exemption === null ? null : true;

  if (mine === undefined) {
    // A new row carries everything the sheet says, and the halves rule decides what may ride along:
    // `kind` is company-only, `militaryExemption` personal-only, and the two dates belong to both.
    const fresh: Record<string, string | boolean | null> = {
      ownership: read.ownership,
      licenseNumber: read.licenceNumber,
      issuedAt: read.issuedAt,
      expiresAt: read.expiresAt,
      notes: sheetNotes,
      kind: read.ownership === 'company' ? read.kind : null,
      militaryExemption: read.ownership === 'personal' ? exemption : null,
    };
    return { kind: 'create', set: fresh, conflicts };
  }

  reconcile('licenseNumber', mine.licenseNumber, read.licenceNumber, set, conflicts);
  reconcile('issuedAt', mine.issuedAt, read.issuedAt, set, conflicts);
  reconcile('expiresAt', mine.expiresAt, read.expiresAt, set, conflicts);
  reconcile('notes', mine.notes, sheetNotes, set, conflicts);
  if (read.ownership === 'company') reconcile('kind', mine.kind, read.kind, set, conflicts);
  else reconcile('militaryExemption', mine.militaryExemption, exemption, set, conflicts);

  return Object.keys(set).length === 0
    ? { kind: 'nothing', id: mine.id, conflicts }
    : { kind: 'fill', id: mine.id, version: mine.version, set, conflicts };
};

/** A cycle that has not finished: the one a row is about. `issued` and `rejected` end a cycle. */
const OPEN_STATUSES = new Set([
  'notStarted',
  'documentsGenerated',
  'filedWithStation',
  'underCriminalCheck',
]);

/**
 * A row that is about a licence ALREADY ISSUED — it carries a number and the day it was issued.
 *
 * Both, not either: a number with no date is a packet somebody has started filing, and a date with
 * no number is a cell nobody finished. Only the two together say «this licence exists».
 */
const alreadyIssued = (read: RowReading): boolean =>
  read.licenceNumber !== null && read.licenceNumber !== '' && read.issuedAt !== null;

/**
 * What to do about a practice row.
 *
 * THE STATUS IS SET HERE, AND ONLY TO «صادرة», AND ONLY FOR A LICENCE THAT EXISTS ON PAPER.
 *
 * A practice licence walks six stages — «لم يبدأ ← المستندات جاهزة ← مقدَّمة للقسم ← تحت الفحص
 * الجنائي ← صادرة / مرفوضة» — and the contract is emphatic that the transition map is the only
 * thing allowed to move it along them. This file honoured that by setting no status at all, and
 * that turned out to be its own kind of wrong: of the 774 practice rows in the owner's sheets, 764
 * carry a licence number and 765 a date of issue. Imported with no status they all sat at «لم
 * يبدأ», and the stage badges the register counts read 774 not started and none issued — the
 * register saying something untrue about documents the owner is holding.
 *
 * Put the choice to him — leave the stage alone, or let the import set it — he took the second
 * (2026-12-29: «ب»).
 *
 * WHY THAT DOES NOT UNDO THE RULE IT LOOKS LIKE IT UNDOES. The transition map exists so nobody
 * skips the paperwork by pressing a button: no screen may declare a licence issued that was never
 * filed. An import of the ministry's own sheet is not a shortcut through that chain — it is
 * RECORDING A LICENCE THAT ALREADY CAME OUT THE END OF IT, under its own permission, by somebody
 * holding the paper. A row with no number keeps the stage it had, because for that one nothing has
 * in fact been issued.
 *
 * Nothing else about the status is touched: a cycle already past «لم يبدأ» is left where it is, and
 * no row is ever moved backwards or to «مرفوضة».
 */
export const planPracticeRow = (
  read: RowReading,
  existing: readonly ExistingPracticeLicence[],
): RowPlan => {
  const set: Record<string, string | boolean | null> = {};
  const conflicts: Conflict[] = [];
  // The open cycle, or — where every cycle is finished — nothing, so a new one is opened. 103 of
  // the live rows are `notStarted` and empty, which is exactly the cycle this fills.
  const open = existing.find((licence) => OPEN_STATUSES.has(licence.status));

  if (open === undefined) {
    return {
      kind: 'create',
      set: {
        licenceNumber: read.licenceNumber,
        issuedAt: read.issuedAt,
        expiresAt: read.expiresAt,
        kind: read.kind,
        notes: read.notes,
        // A cycle opened for a licence that already exists opens at the stage it is actually at.
        ...(alreadyIssued(read) ? { status: 'issued' } : {}),
      },
      conflicts,
    };
  }

  reconcile('licenceNumber', open.licenceNumber, read.licenceNumber, set, conflicts);
  reconcile('issuedAt', open.issuedAt, read.issuedAt, set, conflicts);
  reconcile('expiresAt', open.expiresAt, read.expiresAt, set, conflicts);
  reconcile('kind', open.kind, read.kind, set, conflicts);
  reconcile('notes', open.notes, read.notes, set, conflicts);

  // NOT through `reconcile`, which would read a stage the register already holds as a disagreement
  // and write nothing. The stage is not a value the sheet and the register argue about; it is where
  // the paperwork has got to, and a sheet naming an issued licence is evidence it got to the end.
  // FORWARDS ONLY, and only out of a stage still open: a cycle already «صادرة» or «مرفوضة» is
  // finished, and this never reopens or overturns one.
  if (alreadyIssued(read) && OPEN_STATUSES.has(open.status)) set['status'] = 'issued';

  return Object.keys(set).length === 0
    ? { kind: 'nothing', id: open.id, conflicts }
    : { kind: 'fill', id: open.id, version: open.version, set, conflicts };
};
