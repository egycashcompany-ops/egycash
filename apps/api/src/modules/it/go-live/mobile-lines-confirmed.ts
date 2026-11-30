// The lines the network registers to an employee the review matched by NAME only — handed over to
// that employee, once, by the deploy. The owner, 30 November 2026: «فى موضوع خطوط الموبايل فى ارقام
// مش متسجله لشخص (فى المخزن) بس مكتوبلها: مسجّل في الشبكة باسم: … — مطابقة بالاسم فقط وغير مؤكدة.
// عايزك تعتمدهم وتسجلهم على الأشخاص».
//
// WHICH LINES. The October import (`mobile-lines.ts`) kept in stock every line nobody was settled to
// hold, and wrote on the ones the network registers to somebody HR knows whose name that is; where
// the review had matched the network's name to an employee by name alone it added «مطابقة بالاسم
// فقط وغير مؤكدة», for the IT team to confirm. The owner confirmed them all: those rows of the
// committed file — `inStock`, `registeredToLikely`, with the employee's code — are this step's list,
// and nothing else is. The networks' files agree: each of those numbers is registered there in the
// name of the employee its code names.
//
// ASKED OF THE LIVE SYSTEM, NOT ASSUMED. A line is handed over only if it is still on the register,
// still in stock, held by nobody and never handed over since the import — the IT team may have
// handed one over since, to that employee or another, taken one back, or suspended it: such a line
// is left exactly as it is, and reported. An employee HR
// does not know, or who has left, gets nothing, as at any hand-over («اللى موجود بس»), and the line
// stays in stock, reported.
//
// AS A HAND-OVER DOES IT. The interval, the line's status and holder, the history and the
// acknowledgment the employee signs — ONE line per paper, the next numbers of the F-14 form, the HR
// snapshot on it — with nobody's hand on any of them (the go-live's terms). The import's sentence
// that the line is registered to this employee «غير مؤكدة» is taken off, as an edit of the line in
// its history and its audit: the line is theirs now, and every other note stays. The IT team prints each paper from the line's page for its holder to sign.
//
// AFTER THE IMPORT. It refuses — no run row, so the next boot tries again — until the import's run
// row exists: on a fresh database both start in the same boot, and a step that found no lines
// must not record itself done before they are written.
//
// ONE TRANSACTION, the go-live's terms: the intervals, the lines, the history, the papers and their
// numbers and the run row commit together or not at all; a second process racing the first
// conflicts and finds the run row on its retry. The audit rows follow the commit, as every custody
// write's do — and through them the realtime refresh of anybody looking at the register.
import { readFile } from 'node:fs/promises';
import { Types } from 'mongoose';
import { isTest } from '../../../infrastructure/config/env';
import { logger } from '../../../infrastructure/logging/logger';
import { auditService } from '../../../platform/audit';
import { getDirectoryEmployeeByCode } from '../../../platform/directory';
import { unitOfWork } from '../../../platform/kernel/unit-of-work';
import { RECEIPT_SEQUENCE_KEY } from '../assets/receipt-number';
import { readReceiptHolder, type ReceiptHolder } from '../assets/receipt-holder';
import { signer } from '../assets/custody.service';
import { ItMobileLineModel, type ItMobileLineDoc } from '../mobile-lines/mobile-line.model';
import {
  ItMobileLineAssignmentModel,
  type ItMobileLineAssignmentDoc,
} from '../mobile-lines/line-assignment.model';
import { ItMobileLineEventModel } from '../mobile-lines/line-event.model';
import {
  ItMobileLineReceiptModel,
  type ItMobileLineReceiptDoc,
} from '../mobile-lines/line-receipt.model';
import { auditLineReceiptIssued, receiptLineOf } from '../mobile-lines/line-custody.service';
import { ensureItMobileLineCollections } from '../mobile-lines/line-history';
import { reserveSequenceBlock } from '../shared/sequence';
import {
  ensureItGoLiveRunIndexes,
  isItGoLiveRunDone,
  recordItGoLiveRun,
} from './go-live-run.model';
import { IT_MOBILE_LINES_MARK, MOBILE_LINES_FILE, resolveMobileLinesFile } from './mobile-lines';
import { parseMobileLines, type MobileLineRow } from './mobile-lines-import';

/** The run key — versioned, so another list is a decision and never a redeploy's accident. */
export const IT_MOBILE_LINES_CONFIRMED_MARK = 'go-live:it-mobile-lines-confirmed-2026-11:v1';

/** What the interval and the history say the hand-over came from. */
export const MOBILE_LINES_CONFIRMED_NOTE = 'اعتماد مطابقة تسجيل الشبكة باسم الموظف — نوفمبر 2026';

/** The end of the note the import wrote on a line it matched to an employee by name only. */
const UNSURE_SUFFIX = ' — مطابقة بالاسم فقط وغير مؤكدة';

/** One line of the step's list: the committed row and the employee it goes to. */
export interface ConfirmedLineRow {
  key: string;
  phoneNumber: string;
  employeeCode: string;
}

/**
 * The step's list: the committed rows the review left in stock, registered by the network to an
 * employee it matched by name only. Nothing else in the file is touched.
 */
export const confirmedLineRows = (rows: readonly MobileLineRow[]): ConfirmedLineRow[] =>
  rows.flatMap((row) =>
    row.status === 'inStock' && row.registeredToLikely && row.registeredToCode !== null
      ? [{ key: row.key, phoneNumber: row.phoneNumber, employeeCode: row.registeredToCode }]
      : [],
  );

/**
 * The line's notes without the import's own sentence for this employee — «مسجّل في الشبكة باسم: …
 * (CODE) — مطابقة بالاسم فقط وغير مؤكدة», exactly as `registeredNote` wrote it — since the line is
 * theirs now. Only that sentence goes: anything the IT team wrote around it stays, and so does
 * the «، » that joined it to the import's other notes, once. Null when nothing is left.
 */
export const notesWithoutRegistration = (notes: string | null, code: string): string | null => {
  if (notes === null) return null;
  // A name runs to the code: no «،» (the import's joiner) and no line break inside it.
  const sentence = new RegExp(
    `مسجّل في الشبكة باسم: [^،\\n]+? \\(${code}\\)${UNSURE_SUFFIX}`,
    'gu',
  );
  const left = notes
    .replace(sentence, '')
    .replace(/(?:،\s*){2,}/gu, '، ')
    .replace(/^[\s،\-–—]+|[\s،\-–—]+$/gu, '');
  return left === '' ? null : left;
};

/** A line of the list handed over by this run. */
export interface ConfirmedHandOver {
  key: string;
  phoneNumber: string;
  employeeCode: string;
  formNumber: number;
}

/** A line of the list left as it is, and why. */
export interface ConfirmedSkip {
  key: string;
  phoneNumber: string;
  employeeCode: string;
  /**
   * `handledSince`: in stock now, but the IT team has handed it over since the import (and taken
   * it back) — their decision about the line stands.
   */
  reason: 'missing' | 'notInStock' | 'handledSince' | 'unknownEmployee' | 'leftCompany';
  /** The line's status when it is not in stock, or held by somebody. */
  status?: string;
}

/** What the run row keeps — readable from the database, because the owner cannot read the log. */
export type MobileLinesConfirmedRunOutcome = {
  handedOver: ConfirmedHandOver[];
  skipped: ConfirmedSkip[];
  firstReceipt: number | null;
  lastReceipt: number | null;
};

export type MobileLinesConfirmedOutcome =
  | { status: 'alreadyDone' }
  | { status: 'refused'; reason: 'linesNotImported' }
  | ({ status: 'done' } & MobileLinesConfirmedRunOutcome);

/** HR's answer for one code, read before the transaction, as a hand-over reads it. */
type HolderAnswer =
  | { kind: 'found'; employeeId: string; holder: ReceiptHolder }
  | { kind: 'unknown' }
  | { kind: 'exited' };

type Planned = {
  row: ConfirmedLineRow;
  line: ItMobileLineDoc;
  employeeId: string;
  holder: ReceiptHolder;
};

/** Run the step. Exported so a test can drive it against a real database with a list of its own. */
export const confirmItMobileLines = async (
  rows: readonly ConfirmedLineRow[],
  at: Date = new Date(),
): Promise<MobileLinesConfirmedOutcome> => {
  // 0. A run that is done is asked first, outside any transaction, so a boot after it reads
  //    nothing. The check inside the transaction still settles two processes racing.
  if (await isItGoLiveRunDone(IT_MOBILE_LINES_CONFIRMED_MARK)) return { status: 'alreadyDone' };

  // 1. The lines first: the import's run row, once written, is never taken back.
  if (!(await isItGoLiveRunDone(IT_MOBILE_LINES_MARK))) {
    return { status: 'refused', reason: 'linesNotImported' };
  }

  // 2. The employees, by code — asked of HR before the transaction, as a hand-over asks it; who
  //    they are on the paper is the same snapshot a hand-over takes.
  const answers = new Map<string, HolderAnswer>();
  for (const code of new Set(rows.map((row) => row.employeeCode))) {
    const employee = await getDirectoryEmployeeByCode(code);
    if (employee === null) answers.set(code, { kind: 'unknown' });
    else if (employee.status === 'exited') answers.set(code, { kind: 'exited' });
    else {
      answers.set(code, {
        kind: 'found',
        employeeId: employee.employeeId,
        holder: await readReceiptHolder(employee.employeeId),
      });
    }
  }

  // 3. Every collection exists with its indexes before the transaction inserts into it — `autoIndex`
  //    is off in production, and an insert inside a transaction must not be what creates one.
  await Promise.all([ensureItMobileLineCollections(), ensureItGoLiveRunIndexes()]);

  const run = await unitOfWork(async (session) => {
    if (await isItGoLiveRunDone(IT_MOBILE_LINES_CONFIRMED_MARK, session)) {
      return { kind: 'alreadyDone' as const };
    }

    // Read inside the transaction, so a line the IT team handed over a moment ago is seen as it
    // now stands.
    const skipped: ConfirmedSkip[] = [];
    const planned: Planned[] = [];
    for (const row of rows) {
      const line = await ItMobileLineModel.findOne({
        phoneNumber: row.phoneNumber,
        isDeleted: false,
      })
        .session(session)
        .lean<ItMobileLineDoc>()
        .exec();
      const skip = (reason: ConfirmedSkip['reason'], status?: string): void => {
        skipped.push({ ...row, reason, ...(status === undefined ? {} : { status }) });
      };
      if (line === null) {
        skip('missing');
        continue;
      }
      if (line.status !== 'inStock' || line.currentAssignmentId !== null) {
        skip('notInStock', line.status);
        continue;
      }
      // The import handed none of these lines over, so any interval at all is the IT team's.
      const handled = await ItMobileLineAssignmentModel.exists({ lineId: line._id })
        .session(session)
        .exec();
      if (handled !== null) {
        skip('handledSince', line.status);
        continue;
      }
      const answer = answers.get(row.employeeCode) ?? { kind: 'unknown' as const };
      if (answer.kind !== 'found') {
        skip(answer.kind === 'exited' ? 'leftCompany' : 'unknownEmployee');
        continue;
      }
      planned.push({ row, line, employeeId: answer.employeeId, holder: answer.holder });
    }

    // ONE acknowledgment per line, in the list's order — the numbers taken inside the
    // transaction, so a rollback gives every one of them back.
    const firstReceipt =
      planned.length === 0
        ? null
        : await reserveSequenceBlock(RECEIPT_SEQUENCE_KEY, planned.length, session);

    const handedOver: ConfirmedHandOver[] = [];
    const written: {
      line: ItMobileLineDoc;
      assignment: ItMobileLineAssignmentDoc;
      receipt: Partial<ItMobileLineReceiptDoc> & { _id: Types.ObjectId };
      notes: string | null;
      employeeId: string;
      holder: ReceiptHolder;
    }[] = [];
    for (const [index, { row, line, employeeId, holder }] of planned.entries()) {
      const formNumber = (firstReceipt as number) + index;
      const assignment = {
        _id: new Types.ObjectId(),
        lineId: line._id,
        holderKind: 'employee',
        assignedToEmployeeId: new Types.ObjectId(employeeId),
        vehicleCode: null,
        vehiclePlate: null,
        assignedByUserId: null,
        assignedAt: at,
        returnedAt: null,
        returnedToUserId: null,
        notes: MOBILE_LINES_CONFIRMED_NOTE,
        branchId: line.branchId,
        receiptId: new Types.ObjectId(),
      } as unknown as ItMobileLineAssignmentDoc;
      const notes = notesWithoutRegistration(line.notes ?? null, row.employeeCode);

      // The line as it was read, or the transaction is refused: its version moves, so a form
      // opened before the hand-over answers 409 on save rather than writing over it.
      const updated = await ItMobileLineModel.updateOne(
        {
          _id: line._id,
          isDeleted: false,
          status: 'inStock',
          currentAssignmentId: null,
          __v: line.__v,
        },
        {
          $set: {
            status: 'assigned',
            currentAssignmentId: assignment._id,
            notes,
            updatedBy: null,
          },
          $inc: { __v: 1 },
        },
        { session },
      ).exec();
      if (updated.modifiedCount !== 1) {
        throw new Error(`line ${line.phoneNumber} changed while it was being handed over`);
      }

      const receipt = {
        _id: assignment.receiptId as Types.ObjectId,
        formNumber,
        employeeId: new Types.ObjectId(employeeId),
        ...signer(holder),
        issuedAt: at,
        issuedByUserId: null,
        branchId: line.branchId,
        line: receiptLineOf(line, assignment._id),
        signedCopy: null,
      };
      handedOver.push({ ...row, formNumber });
      written.push({ line, assignment, receipt, notes, employeeId, holder });
    }

    if (written.length > 0) {
      await ItMobileLineAssignmentModel.insertMany(
        written.map((entry) => entry.assignment),
        { session },
      );
      await ItMobileLineReceiptModel.insertMany(
        written.map((entry) => entry.receipt),
        { session },
      );
      // The history's own write: the go-live is nobody's hand, so no actor. The note taken off is
      // an edit of the line, written as the register's own edit writes one (`updated`, the fields
      // it changed) and before the hand-over, its id taken first so the newest-first history
      // shows the hand-over above it. Every key of the hand-over's, null where it does not apply —
      // the history reads one shape for every hand-over.
      const edits = written.flatMap(({ line, notes }) =>
        notes === (line.notes ?? null)
          ? []
          : [
              {
                _id: new Types.ObjectId(),
                subjectId: line._id,
                type: 'updated',
                at,
                actorUserId: null,
                actorName: '',
                metadata: { fields: ['notes'] },
                notes: MOBILE_LINES_CONFIRMED_NOTE,
              },
            ],
      );
      await ItMobileLineEventModel.insertMany(
        [
          ...edits,
          ...written.map(({ line, assignment, receipt, employeeId, holder }) => ({
            _id: new Types.ObjectId(),
            subjectId: line._id,
            type: 'assigned',
            at,
            actorUserId: null,
            actorName: '',
            metadata: {
              assignmentId: String(assignment._id),
              holderKind: 'employee',
              employeeId,
              employeeCode: holder.employeeCode,
              employeeName: holder.employeeName,
              vehicleCode: null,
              vehiclePlate: null,
              receiptId: String(receipt._id),
              formNumber: receipt.formNumber,
            },
            notes: MOBILE_LINES_CONFIRMED_NOTE,
          })),
        ],
        { session },
      );
    }

    const outcome: MobileLinesConfirmedRunOutcome = {
      handedOver,
      skipped,
      firstReceipt,
      lastReceipt: firstReceipt === null ? null : firstReceipt + handedOver.length - 1,
    };
    await recordItGoLiveRun(IT_MOBILE_LINES_CONFIRMED_MARK, outcome, session);
    return { kind: 'done' as const, outcome, written };
  });

  if (run.kind === 'alreadyDone') return { status: 'alreadyDone' };

  // After the commit, as a hand-over writes its own: the audit trail, and through it the realtime
  // refresh of anybody looking at the register.
  for (const { line, assignment, receipt, notes, employeeId } of run.written) {
    await auditService.record({
      entityRef: { moduleId: 'it', entityType: 'mobileLine', entityId: String(line._id) },
      action: 'assign',
      changes: [
        { field: 'status', old: 'inStock', new: 'assigned' },
        { field: 'holder', old: null, new: String(assignment.assignedToEmployeeId) },
        { field: 'source', old: null, new: IT_MOBILE_LINES_CONFIRMED_MARK },
      ],
    });
    if (notes !== (line.notes ?? null)) {
      await auditService.record({
        entityRef: { moduleId: 'it', entityType: 'mobileLine', entityId: String(line._id) },
        action: 'update',
        changes: [
          { field: 'notes', old: line.notes ?? null, new: notes },
          { field: 'source', old: null, new: IT_MOBILE_LINES_CONFIRMED_MARK },
        ],
      });
    }
    await auditLineReceiptIssued(receipt._id, employeeId, line.phoneNumber);
  }
  return { status: 'done', ...run.outcome };
};

/** Read the committed file, run the step once, and say what happened. Exported for a test. */
export const runItMobileLinesConfirmedGoLive = async (): Promise<void> => {
  const file = resolveMobileLinesFile();
  if (file === null) {
    logger.error(
      `it go-live: ${MOBILE_LINES_FILE} is not in the build — the confirmed lines were not handed over`,
    );
    return;
  }
  const { lines } = parseMobileLines(JSON.parse(await readFile(file, 'utf8')));
  const outcome = await confirmItMobileLines(confirmedLineRows(lines));
  if (outcome.status === 'refused') {
    logger.warn(
      { reason: outcome.reason },
      'it go-live: the confirmed mobile lines were NOT handed over — the lines are not imported yet; the next boot tries again',
    );
  } else if (outcome.status === 'done') {
    logger.warn(
      outcome,
      'it go-live: the mobile lines matched by name were handed over to their employees — done, and never again',
    );
  }
};

/**
 * What the long-running processes call: start the step and carry on. Not awaited, cannot reject,
 * and skipped under test — the inventory's terms.
 */
export const startItMobileLinesConfirmedGoLive = (): void => {
  if (isTest) return;
  void runItMobileLinesConfirmedGoLive().catch((error: unknown) => {
    logger.error(
      { err: error },
      'it go-live: handing over the confirmed mobile lines failed — no boot was harmed',
    );
  });
};
