// The notes on a person: whoever may open the person on this page reads them and writes one, and only
// its writer changes or deletes it. Every note is filed on one record, and is read by whoever may
// read that record (`inquiry-reach.ts`).
import { Types } from 'mongoose';
import {
  INQUIRY_ROW_NOTES,
  type CreateInquiryNote,
  type InquiryListRowDto,
  type InquiryNoteDto,
  type InquiryPersonParam,
  type InquiryRowDto,
  type UpdateInquiryNote,
} from '@ecms/contracts';
import { auditService } from '../../../platform/audit';
import { ForbiddenError, NotFoundError } from '../../../shared/errors';
import { type AuthContext } from '../../../shared/types';
import { inquiryRepository, type Reach } from './inquiry.repository';
import { type InquiryNoteDoc } from './inquiry-note.model';
import { filedOn, inquiryNoteRepository } from './inquiry-note.repository';
import { namesOf } from './inquiry-names';
import { recordsBehind } from './inquiry-people';
import { reachOf } from './inquiry-reach';

const entityRef = (id: string) => ({ moduleId: 'hr', entityType: 'inquiryNote', entityId: id });

const isMine = (ctx: AuthContext, note: InquiryNoteDoc): boolean =>
  String(note.createdBy) === ctx.userId;

const toDtos = async (
  ctx: AuthContext,
  notes: readonly InquiryNoteDoc[],
): Promise<InquiryNoteDto[]> => {
  const names = await namesOf(notes.map((note) => note.createdBy));
  return notes.map((note) => ({
    id: String(note._id),
    text: note.text,
    by: names.get(String(note.createdBy)) ?? null,
    at: note.createdAt.toISOString(),
    editedAt: note.editedAt?.toISOString() ?? null,
    mine: isMine(ctx, note),
    version: note.__v,
  }));
};
const toDto = async (ctx: AuthContext, note: InquiryNoteDoc): Promise<InquiryNoteDto> => {
  const [dto] = await toDtos(ctx, [note]);
  if (dto === undefined) throw new NotFoundError();
  return dto;
};

/** A record the reader cannot reach and one that is not there are the same answer. */
const assertInReach = async (
  ctx: AuthContext,
  { group, id }: InquiryPersonParam,
): Promise<void> => {
  const scopes = reachOf(ctx)[group];
  const record =
    scopes === null ? null : await inquiryRepository.one(group, scopes, new Types.ObjectId(id));
  if (record === null) throw new NotFoundError();
};

/** The caller's own note, still within their reach. */
const own = async (ctx: AuthContext, noteId: string): Promise<InquiryNoteDoc> => {
  const note = await inquiryNoteRepository.getById(noteId);
  const { group, id } = filedOn(note);
  await assertInReach(ctx, { group, id: String(id) });
  if (!isMine(ctx, note)) throw new ForbiddenError('only its writer changes a note');
  return note;
};

export const inquiryNoteService = {
  /** Every note on one person, by the records that are theirs. */
  async onPerson(ctx: AuthContext, recordIds: readonly string[]): Promise<InquiryNoteDto[]> {
    return toDtos(ctx, await inquiryNoteRepository.onRecords(recordIds));
  },

  /** The rows of a page, each with the notes on the person behind it. */
  async onRows(
    ctx: AuthContext,
    reach: Reach,
    rows: readonly InquiryRowDto[],
  ): Promise<InquiryListRowDto[]> {
    const behind = await recordsBehind(reach, rows);
    const notes = await inquiryNoteRepository.onRecords([
      ...new Set([...behind.values()].flatMap((ids) => [...ids])),
    ]);
    const dtos = await toDtos(ctx, notes);
    const filed = notes.map((note, i) => ({ on: String(filedOn(note).id), dto: dtos[i] }));
    return rows.map((row) => {
      const theirs = filed.flatMap(({ on, dto }) =>
        dto !== undefined && behind.get(row.id)?.has(on) === true ? [dto] : [],
      );
      return {
        ...row,
        notes: { count: theirs.length, latest: theirs.slice(0, INQUIRY_ROW_NOTES) },
      };
    });
  },

  async add(
    ctx: AuthContext,
    param: InquiryPersonParam,
    { text }: CreateInquiryNote,
  ): Promise<InquiryNoteDto> {
    await assertInReach(ctx, param);
    const note = await inquiryNoteRepository.file(param.group, param.id, text, ctx.userId);
    await auditService.record({
      entityRef: entityRef(String(note._id)),
      action: 'create',
      changes: [
        { field: 'person', old: null, new: `${param.group}/${param.id}` },
        { field: 'text', old: null, new: text },
      ],
    });
    return toDto(ctx, note);
  },

  async edit(
    ctx: AuthContext,
    noteId: string,
    { text, version }: UpdateInquiryNote,
  ): Promise<InquiryNoteDto> {
    const before = await own(ctx, noteId);
    if (before.text === text) return toDto(ctx, before);
    const after = await inquiryNoteRepository.updateById(
      noteId,
      { text, editedAt: new Date() },
      { by: ctx.userId, version },
    );
    await auditService.record({
      entityRef: entityRef(noteId),
      action: 'update',
      changes: [{ field: 'text', old: before.text, new: text }],
    });
    return toDto(ctx, after);
  },

  async remove(ctx: AuthContext, noteId: string): Promise<void> {
    const note = await own(ctx, noteId);
    await inquiryNoteRepository.softDeleteById(noteId, { by: ctx.userId });
    await auditService.record({
      entityRef: entityRef(noteId),
      action: 'delete',
      changes: [{ field: 'text', old: note.text, new: null }],
    });
  },
};
