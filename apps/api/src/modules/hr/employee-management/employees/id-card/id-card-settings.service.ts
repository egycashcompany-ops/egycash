// «إعدادات الكارنيه» — the signer printed under the card's signature, and the signature itself.
//
// WHY THIS EXISTS. Until this change the card's artwork carried the executive's signature, and the
// signer's name sat in the web code — both in every browser's download and in the repository. The
// owner's choice («التوقيع يتحفظ محمي»): the artwork ships unsigned, the signature is a private file,
// and the signer is a setting HR keeps. Until somebody uploads the signature, cards print unsigned.
//
// WHO. Everything here is the card's print grant (`employee.editPersonal`), the permission that
// already prints the card and reads the full national ID on it:
//   * reading the settings and the signature — the grant at any scope (whoever prints a card prints
//     it signed);
//   * changing either — the grant COMPANY-WIDE, because the signature and its signer are the
//     company's, not a branch's (`canEditIdCardSettings`).
// The route already asked for the grant; the service asks again for the scope, and the Files
// service asks HR's authorizer a third time for every read and write of the picture.
//
// One row (`id-card-settings.model.ts`): absent until the first save. Every save carries the
// version it read, so two people editing at once cannot overwrite each other unseen; a first save
// racing another first save loses on the unique key and reads as stale, as the Fleet set-ups do.
import { type Types } from 'mongoose';
import {
  ErrorCodes,
  ID_CARD_SIGNATURE_ENTITY_ID,
  ID_CARD_SIGNATURE_ENTITY_TYPE,
  type IdCardSettingsDto,
  type SaveIdCardSettings,
} from '@ecms/contracts';
import { auditService } from '../../../../../platform/audit';
import { fileService, type UploadedBinary } from '../../../../../platform/files';
import { logger } from '../../../../../infrastructure/logging/logger';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  StaleDocumentError,
} from '../../../../../shared/errors';
import { type AuthContext, type ScopeSelector } from '../../../../../shared/types';
import { diffChanges } from '../../../../../shared/utils/diff';
import {
  ID_CARD_SETTINGS_KEY,
  ensureIdCardSettingsIndexes,
  type IdCardSettingsDoc,
} from './id-card-settings.model';
import { idCardSettingsRepository } from './id-card-settings.repository';
import {
  assertIdCardSignature,
  canEditIdCardSettings,
  canPrintIdCard,
  idCardSignatureRef,
  isIdCardSignatureFile,
  resolveIdCardSignatureCategoryId,
  sniffIdCardSignatureMime,
} from './id-card-signature.files';

/** The signature has one owner and no branch; the authorizer is the gate, not a data scope. */
const FILES_UNSCOPED: ScopeSelector = {
  scope: 'organization',
  userId: '',
  branchId: null,
  departmentId: null,
  sectionId: null,
};

const settingsRef = (id: string) => ({
  moduleId: 'hr',
  entityType: 'idCardSettings',
  entityId: id,
});
const signatureRef = {
  moduleId: 'hr',
  entityType: ID_CARD_SIGNATURE_ENTITY_TYPE,
  entityId: ID_CARD_SIGNATURE_ENTITY_ID,
};

const NO_SIGNATURE = 'the ID card has no signature on file';

/** The settings as the print screen reads them. Pure. */
export const toIdCardSettingsDto = (
  doc: IdCardSettingsDoc | null,
  ctx: AuthContext,
): IdCardSettingsDto => {
  const fileId = doc?.signatureFileId ?? null;
  const uploadedAt = fileId === null ? null : (doc?.signatureUploadedAt ?? null);
  return {
    signerName: doc?.signerName ?? '',
    signerTitle: doc?.signerTitle ?? '',
    hasSignature: fileId !== null,
    signatureUploadedAt: uploadedAt === null ? null : uploadedAt.toISOString(),
    version: doc === null ? null : doc.__v,
    canEdit: canEditIdCardSettings(ctx),
  };
};

const assertCanRead = (ctx: AuthContext): void => {
  if (!canPrintIdCard(ctx)) throw new ForbiddenError();
};

const assertCanEdit = (ctx: AuthContext): void => {
  if (!canEditIdCardSettings(ctx)) {
    throw new ForbiddenError(
      "the ID card's settings are changed with the print grant company-wide",
    );
  }
};

type RowFields = Partial<
  Pick<IdCardSettingsDoc, 'signerName' | 'signerTitle' | 'signatureFileId' | 'signatureUploadedAt'>
>;

/** The first row; a racing first save that lost on the unique key reads as stale. */
const createFirst = async (fields: RowFields, by: string): Promise<IdCardSettingsDoc> => {
  await ensureIdCardSettingsIndexes();
  try {
    return await idCardSettingsRepository.create({ key: ID_CARD_SETTINGS_KEY, ...fields }, { by });
  } catch (error) {
    if (error instanceof ConflictError && error.code === ErrorCodes.DUPLICATE) {
      throw new StaleDocumentError();
    }
    throw error;
  }
};

class IdCardSettingsService {
  async get(ctx: AuthContext): Promise<IdCardSettingsDto> {
    assertCanRead(ctx);
    return toIdCardSettingsDto(await idCardSettingsRepository.findCurrent(), ctx);
  }

  /**
   * The signer's name and title. A save without a version is the FIRST one — the screen read
   * «nothing saved yet» — and may only create the row; every later save carries the version it read.
   */
  async save(ctx: AuthContext, input: SaveIdCardSettings): Promise<IdCardSettingsDto> {
    assertCanEdit(ctx);
    const before = await idCardSettingsRepository.findCurrent();
    if (before !== null && input.version === undefined) throw new StaleDocumentError();
    const fields = { signerName: input.signerName, signerTitle: input.signerTitle };
    const saved =
      before === null
        ? await createFirst(fields, ctx.userId)
        : await idCardSettingsRepository.updateById(String(before._id), fields, {
            by: ctx.userId,
            version: input.version ?? before.__v,
          });
    await auditService.record({
      entityRef: settingsRef(String(saved._id)),
      action: before === null ? 'create' : 'update',
      changes: diffChanges(
        before === null ? {} : { signerName: before.signerName, signerTitle: before.signerTitle },
        fields,
      ),
    });
    return toIdCardSettingsDto(saved, ctx);
  }

  /**
   * Upload (or replace) the signature. Filed first, then linked; a link that fails takes the new
   * file back with it, and only after the link moved are the older pictures retired — so the card
   * never points at a file that is gone.
   */
  async setSignature(ctx: AuthContext, binary: UploadedBinary): Promise<IdCardSettingsDto> {
    assertCanEdit(ctx);
    const picture = assertIdCardSignature(binary);
    const file = await fileService.upload(
      ctx,
      {
        ...idCardSignatureRef(),
        categoryId: await resolveIdCardSignatureCategoryId(),
        displayName: 'ID card signature',
        visibility: 'private',
        tags: [],
      },
      picture,
    );
    const fileId = String(file._id);
    const before = await idCardSettingsRepository.findCurrent();
    let saved: IdCardSettingsDoc;
    try {
      saved = await this.link(ctx, before, file._id, new Date());
    } catch (error) {
      await fileService.softDelete(ctx, fileId).catch(() => undefined);
      throw error;
    }
    await this.retireSignatures(ctx, fileId);
    await auditService.record({
      entityRef: settingsRef(String(saved._id)),
      action: 'update',
      changes: [
        {
          field: 'signatureFileId',
          old: before?.signatureFileId == null ? null : String(before.signatureFileId),
          new: fileId,
        },
      ],
    });
    return toIdCardSettingsDto(saved, ctx);
  }

  /**
   * Remove the signature: cards print unsigned from the next print on. IDEMPOTENT — with none on
   * file the settings come back unchanged and nothing is audited, because nothing changed.
   */
  async removeSignature(ctx: AuthContext): Promise<IdCardSettingsDto> {
    assertCanEdit(ctx);
    const before = await idCardSettingsRepository.findCurrent();
    if (before === null || before.signatureFileId === null) {
      return toIdCardSettingsDto(before, ctx);
    }
    const saved = await this.link(ctx, before, null, null);
    await this.retireSignatures(ctx, null);
    await auditService.record({
      entityRef: settingsRef(String(saved._id)),
      action: 'update',
      changes: [{ field: 'signatureFileId', old: String(before.signatureFileId), new: null }],
    });
    return toIdCardSettingsDto(saved, ctx);
  }

  /**
   * The signature's bytes, for a session that may print the card — only when the link points at a
   * file filed as THE card's signature, and served as what the bytes are. Every read is audited as
   * a download: the picture is only ever read to draw a card.
   */
  async readSignature(ctx: AuthContext): Promise<{ buffer: Buffer; mime: string }> {
    assertCanRead(ctx);
    const row = await idCardSettingsRepository.findCurrent();
    const fileId = row?.signatureFileId ?? null;
    if (fileId === null) throw new NotFoundError(NO_SIGNATURE);
    const meta = await fileService
      .getById(String(fileId), undefined, ctx)
      .catch((error: unknown) => {
        if (error instanceof NotFoundError) return null;
        throw error;
      });
    if (meta === null || !isIdCardSignatureFile(meta.entityRef)) {
      throw new NotFoundError(NO_SIGNATURE);
    }
    const { buffer } = await fileService.readEntityOwnedBuffer(ctx, String(fileId));
    const mime = sniffIdCardSignatureMime(buffer);
    if (mime === null) throw new NotFoundError(NO_SIGNATURE);
    await auditService.record({
      entityRef: signatureRef,
      action: 'download',
      changes: [{ field: 'signature', old: null, new: 'read to draw the company ID card' }],
    });
    return { buffer, mime };
  }

  /** Point the row at `fileId` (or at nothing), creating the row on the first upload. */
  private async link(
    ctx: AuthContext,
    before: IdCardSettingsDoc | null,
    fileId: Types.ObjectId | null,
    at: Date | null,
  ): Promise<IdCardSettingsDoc> {
    const fields = { signatureFileId: fileId, signatureUploadedAt: at };
    if (before === null) return createFirst(fields, ctx.userId);
    return idCardSettingsRepository.updateById(String(before._id), fields, {
      by: ctx.userId,
      version: before.__v,
    });
  }

  /**
   * Soft-delete every signature picture except `keep`. Listed under the DELETE intent, so the rows
   * are exactly the ones this caller may remove; each is authorized again as it is removed. Never
   * throws: the new state is written, and a picture left behind is a clean-up to log.
   */
  private async retireSignatures(ctx: AuthContext, keep: string | null): Promise<void> {
    try {
      const page = await fileService.list(
        { ...idCardSignatureRef(), page: 1, pageSize: 100, sortDir: 'desc' },
        FILES_UNSCOPED,
        ctx,
        'delete',
      );
      for (const file of page.items) {
        const id = String(file._id);
        if (id === keep) continue;
        await fileService.softDelete(ctx, id).catch((error: unknown) => {
          logger.warn({ err: error, fileId: id }, 'retiring a replaced ID card signature failed');
        });
      }
    } catch (error) {
      logger.warn({ err: error }, 'listing the ID card signatures to retire failed');
    }
  }
}

export const idCardSettingsService = new IdCardSettingsService();
