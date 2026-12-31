// The negative lists of a folder (compliance-negative-lists-design.md §3-§6).
//
// WHO: the folder's list opens the table exactly as it opens the files — anyone not on it is
// answered 404, as if there were no folder. Inside, everyone reads the whole of it, filters it and
// prints it. Every write is the responsible person's alone, and each asks so again here.
import {
  COMPLIANCE_IMPORT_PROBLEMS_SHOWN,
  COMPLIANCE_PRINT_ROWS,
  complianceEntryProblems,
  type ComplianceEntryOptionsDto,
  type ComplianceImportListDto,
  type ComplianceImportReportDto,
  type ComplianceList,
  type CreateComplianceEntry,
  type ImportComplianceEntries,
  type ListComplianceEntriesQuery,
  type Paginated,
  type PrintComplianceEntriesQuery,
  type UpdateComplianceEntry,
} from '@ecms/contracts';
import { Types } from 'mongoose';
import { PartialCreateError } from '../../../shared/base/base.repository';
import { isDuplicateKeyError } from '../../../shared/base/index-sync';
import { ConflictError, NotFoundError, StaleDocumentError } from '../../../shared/errors';
import { type AuthContext } from '../../../shared/types';
import {
  auditEntriesUploaded,
  auditEntryCreated,
  auditEntryDeleted,
  auditEntryUpdated,
  type EntrySnapshot,
} from '../compliance-audit';
import { tableOf } from '../folders/folder-rules';
import { complianceFolderService } from '../folders/folder.service';
import { assertComplianceManager } from '../shared/authority';
import { planList, readLists, type ListPlan, type SheetList } from './entry-import';
import {
  ENTRY_SORT_FIELD,
  cellsRefused,
  entryDuplicate,
  entryFacts,
  entryFilter,
  rowsOf,
} from './entry-rules';
import { type ComplianceEntryDoc } from './entry.model';
import { complianceEntryRepository as repository } from './entry.repository';

/** How many rows one write of an upload carries. */
const CHUNK = 500;

const chunks = <T>(rows: readonly T[]): T[][] => {
  const out: T[][] = [];
  for (let start = 0; start < rows.length; start += CHUNK)
    out.push(rows.slice(start, start + CHUNK));
  return out;
};

const snapshot = (doc: ComplianceEntryDoc): EntrySnapshot => ({
  folderId: String(doc.folderId),
  list: doc.list,
  ...doc.values,
});

/** A write the unique index refused after the service's own check passed. */
const asDuplicate = (error: unknown): unknown =>
  error instanceof ConflictError || isDuplicateKeyError(error) ? entryDuplicate() : error;

const lineOf = ({ list, sheets, rows }: SheetList, plan: ListPlan): ComplianceImportListDto => ({
  list,
  sheets,
  rows: rows.length,
  added: plan.adds.length,
  updated: plan.updates.length,
  unchanged: plan.unchanged,
  leftOut: plan.leftOut,
  missing: plan.missing.length,
});

class ComplianceEntryService {
  /** A 404 for anyone the folder is not shared with, and for a folder with no table. */
  private async open(ctx: AuthContext, folderId: string): Promise<void> {
    const folder = await complianceFolderService.getReadable(ctx, folderId);
    if (tableOf(folder) === null) throw new NotFoundError('this folder has no table');
  }

  /** The same, for a write. */
  private async openToWrite(ctx: AuthContext, folderId: string): Promise<void> {
    assertComplianceManager(ctx);
    await this.open(ctx, folderId);
  }

  async list(
    ctx: AuthContext,
    folderId: string,
    query: ListComplianceEntriesQuery,
  ): Promise<Paginated<ComplianceEntryDoc>> {
    await this.open(ctx, folderId);
    return repository.list({
      filter: entryFilter(folderId, query),
      page: query.page,
      pageSize: query.pageSize,
      sortBy: ENTRY_SORT_FIELD[query.sortBy],
      sortDir: query.sortDir,
      sortableFields: Object.values(ENTRY_SORT_FIELD),
    });
  }

  /** One row as it now is — what a form goes on from when somebody else saved the row meanwhile. */
  async get(ctx: AuthContext, folderId: string, entryId: string): Promise<ComplianceEntryDoc> {
    await this.open(ctx, folderId);
    return this.rowOf(folderId, entryId);
  }

  /** Everything the filters find, for the printed list, and how many that is. */
  async print(
    ctx: AuthContext,
    folderId: string,
    query: PrintComplianceEntriesQuery,
  ): Promise<{ items: ComplianceEntryDoc[]; total: number }> {
    await this.open(ctx, folderId);
    const filter = entryFilter(folderId, query);
    const [items, total] = await Promise.all([
      repository.sorted(
        filter,
        ENTRY_SORT_FIELD[query.sortBy],
        query.sortDir,
        COMPLIANCE_PRINT_ROWS,
      ),
      repository.count(filter),
    ]);
    return { items, total };
  }

  /** What one list's filters offer. */
  async options(
    ctx: AuthContext,
    folderId: string,
    list: ComplianceList,
  ): Promise<ComplianceEntryOptionsDto> {
    await this.open(ctx, folderId);
    return { choices: await repository.choicesOf(rowsOf(folderId, list)) };
  }

  async create(
    ctx: AuthContext,
    folderId: string,
    input: CreateComplianceEntry,
  ): Promise<ComplianceEntryDoc> {
    await this.openToWrite(ctx, folderId);
    const problems = complianceEntryProblems(input.list, input.values);
    if (problems.length > 0) throw cellsRefused(problems);
    const facts = entryFacts(input.list, input.values);
    const rows = rowsOf(folderId, input.list);
    await repository.ensureCollection();
    if (await repository.exists({ ...rows, key: facts.key, isDeleted: false })) {
      throw entryDuplicate();
    }
    let doc: ComplianceEntryDoc;
    try {
      doc = await repository.create({ ...rows, ...facts } as Partial<ComplianceEntryDoc>, {
        by: ctx.userId,
      });
    } catch (error) {
      throw asDuplicate(error);
    }
    await auditEntryCreated(String(doc._id), snapshot(doc));
    return doc;
  }

  /** Change the cells named, under the version the person saw; the others stay as they are. */
  async update(
    ctx: AuthContext,
    folderId: string,
    entryId: string,
    input: UpdateComplianceEntry,
  ): Promise<ComplianceEntryDoc> {
    await this.openToWrite(ctx, folderId);
    const before = await this.rowOf(folderId, entryId);
    const problems = complianceEntryProblems(before.list, input.values, true);
    if (problems.length > 0) throw cellsRefused(problems);
    if (before.__v !== input.version) throw new StaleDocumentError();

    const named = Object.entries(input.values).filter(([, value]) => value !== undefined);
    const facts = entryFacts(before.list, { ...before.values, ...Object.fromEntries(named) });
    await repository.ensureCollection();
    const twin = {
      ...rowsOf(folderId, before.list),
      key: facts.key,
      isDeleted: false,
      _id: { $ne: before._id },
    };
    if (facts.key !== before.key && (await repository.exists(twin))) throw entryDuplicate();
    let after: ComplianceEntryDoc;
    try {
      after = await repository.updateById(entryId, facts, {
        by: ctx.userId,
        version: input.version,
      });
    } catch (error) {
      throw asDuplicate(error);
    }
    await auditEntryUpdated(entryId, snapshot(before), snapshot(after));
    return after;
  }

  /** Take a row out. */
  async remove(
    ctx: AuthContext,
    folderId: string,
    entryId: string,
    version: number,
  ): Promise<void> {
    await this.openToWrite(ctx, folderId);
    const before = await this.rowOf(folderId, entryId);
    await repository.updateById(
      entryId,
      { isDeleted: true, deletedAt: new Date(), deletedBy: new Types.ObjectId(ctx.userId) },
      { by: ctx.userId, version },
    );
    await auditEntryDeleted(entryId, snapshot(before));
  }

  /**
   * A workbook set against the lists' rows, and written when `apply` asks. Rows stand alone,
   * so there is no one transaction: an upload that stops half-way has written whole rows, and the
   * same workbook sent again writes the rest and repeats none. One audit row says what it wrote,
   * whether or not it finished.
   *
   * Reading and writing take a while, so the folder is asked again after the one and before each part
   * of the other: a folder deleted meanwhile, or one whose table was turned off, stops there.
   */
  async upload(
    ctx: AuthContext,
    folderId: string,
    file: { originalName: string; buffer: Buffer },
    input: ImportComplianceEntries,
  ): Promise<ComplianceImportReportDto> {
    await this.openToWrite(ctx, folderId);
    const removeMissing = input.removeMissing === 'true';
    const apply = input.apply === 'true';

    const read = await readLists(file.buffer);
    await this.open(ctx, folderId);
    const planned: { from: SheetList; plan: ListPlan }[] = [];
    for (const from of read.lists) {
      const stored = await repository.storedRows(rowsOf(folderId, from.list));
      planned.push({ from, plan: planList(from, stored) });
    }

    const lines = planned.map(({ from, plan }) => lineOf(from, plan));
    if (apply) {
      await repository.ensureCollection();
      // Each line's counts become what was WRITTEN, a chunk at a time, so that the audit row is
      // true of an upload that stopped too.
      for (const line of lines) Object.assign(line, { added: 0, updated: 0, missing: 0 });
      try {
        for (const [index, { from, plan }] of planned.entries()) {
          const line = lines[index];
          if (line === undefined) continue;
          await this.write(ctx, folderId, from.list, plan, line, { removeMissing });
        }
      } finally {
        await auditEntriesUploaded(folderId, {
          fileName: file.originalName,
          removeMissing,
          lists: lines.map(({ list, added, updated, missing }) => ({
            list,
            added,
            updated,
            removed: removeMissing ? missing : 0,
          })),
        });
      }
      if (!removeMissing) {
        for (const [index, { plan }] of planned.entries()) {
          const line = lines[index];
          if (line !== undefined) line.missing = plan.missing.length;
        }
      }
    }

    const problems = planned.flatMap(({ plan }) => plan.problems);
    return {
      mode: apply ? 'applied' : 'preview',
      removedMissing: removeMissing,
      lists: lines,
      unknownSheets: read.unknownSheets,
      unknownColumns: read.unknownColumns,
      problems: problems.slice(0, COMPLIANCE_IMPORT_PROBLEMS_SHOWN),
      problemCount: problems.length,
    };
  }

  /** One list's plan written, its line counting what landed. */
  private async write(
    ctx: AuthContext,
    folderId: string,
    list: ComplianceList,
    plan: ListPlan,
    line: ComplianceImportListDto,
    { removeMissing }: { removeMissing: boolean },
  ): Promise<void> {
    for (const rows of chunks(plan.adds)) {
      await this.open(ctx, folderId);
      try {
        const written = await repository.createManyUnordered(
          rows.map((values) => ({
            ...rowsOf(folderId, list),
            ...entryFacts(list, values),
          })) as Partial<ComplianceEntryDoc>[],
          { by: ctx.userId },
        );
        line.added += written.inserted.length;
        // Entered meanwhile by another upload or a form: the row is there, and stays as it is.
        line.unchanged += written.duplicateIndexes.length;
      } catch (error) {
        if (!(error instanceof PartialCreateError)) throw error;
        line.added += error.result.inserted.length;
        throw error.cause;
      }
    }
    for (const rows of chunks(plan.updates)) {
      await this.open(ctx, folderId);
      const written = await repository.updateRows(
        rows.map(({ row, values }) => ({
          id: row._id,
          version: row.__v,
          set: entryFacts(list, values),
        })),
        ctx.userId,
      );
      line.updated += written;
      // Changed by somebody meanwhile: their change stays, and the same workbook can be sent again.
      line.leftOut += rows.length - written;
    }
    if (removeMissing) {
      for (const rows of chunks(plan.missing)) {
        await this.open(ctx, folderId);
        line.missing += await repository.removeCompared(rows, ctx.userId);
      }
    }
  }

  /** One row of this folder, or a 404. */
  private async rowOf(folderId: string, entryId: string): Promise<ComplianceEntryDoc> {
    const row = await repository.findOne({
      folderId: new Types.ObjectId(folderId),
      _id: new Types.ObjectId(entryId),
    });
    if (row === null) throw new NotFoundError('row not found');
    return row;
  }
}

export const complianceEntryService = new ComplianceEntryService();
