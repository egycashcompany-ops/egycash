// Upload the ministry's sheets, see what they would do, then agree to it.
//
// THE PREVIEW IS NOT A COURTESY, for the reason the roster import gives in its own words: one
// upload writes across every branch in a register at once, with no undo. So the sheets are read
// twice — once with nothing written, reporting exactly what it would write, and once for real only
// after somebody has looked at that and said yes. The same files are posted both times, so the run
// cannot differ from the preview that was agreed to, and nothing is held on the server between.
//
// TWO ROUTES, NOT ONE, and that is a decision rather than a shape. The design sketched a single
// endpoint with the register named in the body; `authorize` takes a STATIC key, so that endpoint
// would have had to read the register out of the request and then pick which permission to demand —
// exactly the kind of thing that is wrong once and wrong silently. Each register's own routes file
// carries its own `/import` with its own key, and the register reaches this handler as an argument
// from the route rather than as a field from the caller.
//
// IN MEMORY AND NEVER ON DISK, as the roster upload is: writing a file with hundreds of people's
// names onto the server to read it back a line later would leave a copy of the sheet lying around
// for no gain.
import { type NextFunction, type Request, type RequestHandler, type Response } from 'express';
import multer from 'multer';
import {
  ErrorCodes,
  LICENCE_IMPORT_MAX_FILES,
  LICENCE_IMPORT_MAX_MB,
  LicenceImportDecisionSchema,
  type LicenceImportRegister,
  type LicenceImportReportDto,
} from '@ecms/contracts';
import { ok } from '../../../platform/web';
import { authContext } from '../../../platform/auth';
import { AppError } from '../../../shared/errors';
import { BranchModel } from '../../../platform/organization/branches/branch.model';
import { readSheets, type SheetFile, type UnreadableSheet } from '../../../licence-import/sheets';
import { runLicenceImport, type ImportReport } from '../../../licence-import/run';
import { type OwnerDecision } from '../../../licence-import/decisions';

/** The sheets, held in memory. The cap is against a mistake rather than a size. */
export const licenceSheetUpload = (): RequestHandler => {
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: LICENCE_IMPORT_MAX_MB * 1024 * 1024, files: LICENCE_IMPORT_MAX_FILES },
  }).array('files', LICENCE_IMPORT_MAX_FILES);
  return (req: Request, res: Response, next: NextFunction): void => {
    upload(req, res, (error: unknown) => {
      if (error === undefined || error === null) {
        next();
        return;
      }
      if (error instanceof multer.MulterError) {
        const message =
          error.code === 'LIMIT_FILE_SIZE'
            ? `A sheet exceeds the ${LICENCE_IMPORT_MAX_MB} MB cap`
            : error.code === 'LIMIT_FILE_COUNT'
              ? `At most ${LICENCE_IMPORT_MAX_FILES} sheets at a time`
              : 'The upload was not a set of sheets under the field «files»';
        next(new AppError(ErrorCodes.VALIDATION_FAILED, 422, message));
        return;
      }
      next(error);
    });
  };
};

/**
 * The operator's answers for the rows the matcher could not settle.
 *
 * A multipart field arrives as a string, so it is read as one. A MALFORMED LIST IS A REFUSAL rather
 * than an empty one: a decisions field the server silently dropped would look exactly like a preview
 * nobody had ticked anything on, and the operator would press apply again wondering why nothing
 * landed.
 */
const decisionsIn = (raw: unknown): readonly OwnerDecision[] => {
  if (raw === undefined || raw === null || raw === '') return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(String(raw));
  } catch {
    throw new AppError(ErrorCodes.VALIDATION_FAILED, 422, '«decisions» was not valid JSON');
  }
  const read = LicenceImportDecisionSchema.array().safeParse(parsed);
  if (!read.success) {
    throw new AppError(
      ErrorCodes.VALIDATION_FAILED,
      422,
      '«decisions» must be a list of { at, code }',
    );
  }
  return read.data;
};

/** What the run found, as the screen reads it. The names are here and in no file. */
const toDto = (
  report: ImportReport,
  register: LicenceImportRegister,
  sheets: readonly UnreadableSheet[],
): LicenceImportReportDto => ({
  mode: report.mode === 'write' ? 'applied' : 'preview',
  register,
  counts: {
    rowsRead: report.counts.rows,
    matched: report.counts.matched,
    byDecision: report.counts.byDecision,
    repeated: report.counts.repeated,
    merged: report.counts.merged,
    filled: report.counts.filled,
    created: report.counts.created,
    alreadyRight: report.counts.alreadyRight,
    ambiguous: report.counts.ambiguous,
    unmatched: report.counts.unmatched,
    noName: report.counts.noName,
    conflicts: report.counts.conflicts,
    unreadableCells: report.counts.unreadableCells,
  },
  holding: report.holding.map((row) => ({
    at: row.at,
    hold: row.hold,
    sheetName: row.sheetName,
    sheetBranchAr: row.sheetBranchAr,
    licenceNumber: row.licenceNumber,
    issuedAt: row.issuedAt,
    expiresAt: row.expiresAt,
    candidates: row.candidates.map((one) => ({
      code: one.code,
      nameAr: one.nameAr,
      branchAr: one.branchAr,
    })),
  })),
  conflicts: report.conflicts.map((one) => ({
    at: one.at,
    field: one.conflict.field,
    stored: one.conflict.stored,
    sheet: one.conflict.sheet,
  })),
  repeats: report.repeated.map((one) => ({ at: one.at, repeats: one.repeats })),
  unreadableCells: report.unreadable.map((one) => ({ at: one.at, cells: [...one.cells] })),
  unreadableSheets: sheets.map((one) => ({ name: one.name, reason: one.reason })),
  refusedDecisions: report.decisionProblems.map((one) => ({
    at: one.at,
    code: one.code,
    reason: one.reason,
  })),
});

/**
 * Read the uploaded sheets and either report what they would do, or do it.
 *
 * `register` comes from the route — the page the operator is standing on and the key they hold —
 * and never from the body.
 */
export const importLicenceSheets =
  (register: LicenceImportRegister) =>
  async (req: Request, res: Response): Promise<void> => {
    const ctx = authContext(req);
    const uploaded = (req as Request & { files?: { originalname: string; buffer: Buffer }[] })
      .files;
    if (uploaded === undefined || uploaded.length === 0) {
      throw new AppError(ErrorCodes.VALIDATION_FAILED, 422, 'no sheets were uploaded');
    }

    const body = req.body as { apply?: unknown; branch?: unknown; decisions?: unknown };
    // THE DEFAULT IS THE HARMLESS ONE: anything but the word «apply» previews.
    const write = String(body.apply ?? '') === 'apply';
    const decisions = decisionsIn(body.decisions);

    // The branches by their written name, so a sheet named for one is filed under it and the
    // operator's choice covers a sheet named for none.
    const branches = await BranchModel.find({ isDeleted: false })
      .select({ name: 1 })
      .lean<{ name?: { ar?: string } }[]>()
      .exec();
    const branchNames = branches
      .map((branch) => branch.name?.ar ?? '')
      .filter((name) => name !== '');
    const fallbackBranch =
      typeof body.branch === 'string' && body.branch !== '' ? body.branch : null;

    const files: SheetFile[] = uploaded.map((one) => ({
      name: one.originalname,
      bytes: one.buffer,
    }));

    let read: Awaited<ReturnType<typeof readSheets>>;
    try {
      read = await readSheets({ files, register, branches: branchNames, fallbackBranch });
    } catch (error) {
      // A document this cannot open is the caller's file, not a server fault: it has to come back
      // as something the screen can show beside the upload button.
      const message = error instanceof Error ? error.message : String(error);
      throw new AppError(ErrorCodes.VALIDATION_FAILED, 422, message);
    }
    if (read.rows.length === 0) {
      throw new AppError(
        ErrorCodes.VALIDATION_FAILED,
        422,
        'the sheets held no licence rows this could read',
      );
    }

    const report = await runLicenceImport({
      rows: read.rows,
      decisions,
      write,
      actorId: ctx.userId,
    });
    ok(res, toDto(report, register, read.unreadable));
  };
