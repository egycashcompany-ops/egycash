// Filing, reading and withdrawing the signed copy of a gold paper. The Files service owns the bytes
// and every earlier version; this owns the link, the grants and the audit line.
import { Types } from 'mongoose';
import { type GoldSignedPaperKind } from '@ecms/contracts';
import { auditService } from '../../../platform/audit';
import { fileService, type UploadedBinary } from '../../../platform/files';
import { NotFoundError } from '../../../shared/errors';
import { scopeSelector, type AuthContext } from '../../../shared/types';
import { PAPER_KINDS } from './paper-kinds';
import { resolveSignedPaperCategoryId, signedPaperEntityId } from './signed-paper.files';
import { type GoldSignedPaperDoc } from './signed-paper.model';
import { goldSignedPaperRepository } from './signed-paper.repository';

const entityRef = (id: string) => ({ moduleId: 'gold', entityType: 'signedPaper', entityId: id });

class GoldSignedPaperService {
  async list(
    ctx: AuthContext,
    kind: GoldSignedPaperKind,
    refs: readonly string[],
  ): Promise<GoldSignedPaperDoc[]> {
    return goldSignedPaperRepository.findForRefs(
      kind,
      refs,
      scopeSelector(ctx, PAPER_KINDS[kind].grants.view),
    );
  }

  private async find(
    ctx: AuthContext,
    kind: GoldSignedPaperKind,
    id: string,
    grant: string,
  ): Promise<GoldSignedPaperDoc> {
    const paper = await goldSignedPaperRepository.getById(id, scopeSelector(ctx, grant));
    // An id belongs to its own kind's route: the grant checked there is that kind's.
    if (paper.kind !== kind) throw new NotFoundError();
    return paper;
  }

  /** A first copy is filed; a later one replaces it, and the Files service keeps the earlier. */
  async file(
    ctx: AuthContext,
    kind: GoldSignedPaperKind,
    ref: string,
    binary: UploadedBinary,
  ): Promise<GoldSignedPaperDoc> {
    const paper = PAPER_KINDS[kind];
    const grant = paper.grants.file;
    const owner = await paper.owner(ctx, ref, grant);
    const current = (
      await goldSignedPaperRepository.findForRefs(kind, [ref], scopeSelector(ctx, grant))
    ).find((row) => String(row.branchId) === String(owner.branchId));

    const file =
      current === undefined
        ? await fileService.upload(
            ctx,
            {
              moduleId: 'gold',
              entityType: 'signedPaper',
              entityId: signedPaperEntityId(kind, ref),
              categoryId: await resolveSignedPaperCategoryId(),
              displayName: owner.title,
              visibility: 'private',
              tags: [],
            },
            binary,
          )
        : await fileService.replace(ctx, String(current.fileId), binary);

    const link = {
      fileId: file._id,
      fileName: file.originalName,
      mime: file.mime,
      size: file.size,
      uploadedAt: new Date(),
      uploadedByUserId: new Types.ObjectId(ctx.userId),
    };
    let doc: GoldSignedPaperDoc;
    try {
      doc =
        current === undefined
          ? await goldSignedPaperRepository.create(
              { kind, ref, branchId: owner.branchId, ...link },
              { by: ctx.userId },
            )
          : await goldSignedPaperRepository.updateById(String(current._id), link, {
              by: ctx.userId,
              version: current.__v,
            });
    } catch (error) {
      // A first file nothing came to point at is an orphan, so it is taken back. A replacement is
      // a version of a file the row already points at, which is history.
      if (current === undefined) {
        await fileService.softDelete(ctx, String(file._id)).catch(() => undefined);
      }
      throw error;
    }
    await auditService.record({
      entityRef: entityRef(String(doc._id)),
      action: current === undefined ? 'create' : 'update',
      changes: [
        { field: 'paper', old: null, new: signedPaperEntityId(kind, ref) },
        {
          field: 'fileId',
          old: current === undefined ? null : String(current.fileId),
          new: String(file._id),
        },
      ],
    });
    return doc;
  }

  async read(
    ctx: AuthContext,
    kind: GoldSignedPaperKind,
    id: string,
  ): Promise<{ buffer: Buffer; mime: string; fileName: string }> {
    const paper = await this.find(ctx, kind, id, PAPER_KINDS[kind].grants.view);
    const { doc, buffer } = await fileService.readEntityOwnedBuffer(ctx, String(paper.fileId));
    return { buffer, mime: doc.mime, fileName: doc.originalName };
  }

  async withdraw(ctx: AuthContext, kind: GoldSignedPaperKind, id: string): Promise<void> {
    const grant = PAPER_KINDS[kind].grants.withdraw;
    const paper = await this.find(ctx, kind, id, grant);
    await goldSignedPaperRepository.softDeleteById(id, {
      by: ctx.userId,
      scope: scopeSelector(ctx, grant),
    });
    // After the row, so a failed removal never leaves a row pointing at a file that is gone.
    await fileService.softDelete(ctx, String(paper.fileId)).catch(() => undefined);
    await auditService.record({
      entityRef: entityRef(id),
      action: 'delete',
      changes: [
        { field: 'paper', old: signedPaperEntityId(paper.kind, paper.ref), new: null },
        { field: 'fileId', old: String(paper.fileId), new: null },
      ],
    });
  }
}

export const goldSignedPaperService = new GoldSignedPaperService();
