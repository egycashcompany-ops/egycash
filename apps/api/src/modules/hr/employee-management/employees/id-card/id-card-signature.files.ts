// The ID card's signature: where it is filed, what may be filed, and who may reach it.
//
// The owner's choice for the card («التوقيع يتحفظ محمي»): the artwork every browser downloads ships
// WITHOUT a signature, and the signature becomes a private file that only a session holding the
// card's print grant can read. Three things are decided here and nowhere else:
//
//   * THE CATEGORY — PNG, JPEG or WebP, 2 MB at most. The Files service enforces it on every upload
//     into the category, whoever does the uploading.
//   * WHAT COUNTS AS A SIGNATURE PICTURE — checked at the edge before the Files service sees it, the
//     bytes as well as the label (the employee photo's own check, `sniffEmployeePhotoMime`).
//   * WHO MAY REACH IT (ADR-023) — its own entity type, so the generic file routes ask HR before
//     they serve, list, replace or delete it. Reading is the card's print grant
//     (`employee.editPersonal`) at any scope: whoever may print a card may print it signed. Writing
//     and removing take the same grant COMPANY-WIDE (organization scope): the signature is the
//     company's, not a branch's, so an HR officer confined to one branch prints with it and cannot
//     replace it. No permission is minted here.
import {
  ID_CARD_SIGNATURE_ENTITY_ID,
  ID_CARD_SIGNATURE_ENTITY_TYPE,
  ID_CARD_SIGNATURE_FILE_CATEGORY,
  ID_CARD_SIGNATURE_MAX_MB,
  ID_CARD_SIGNATURE_MIME_TYPES,
  type CreateFileCategory,
  type EntityRef,
} from '@ecms/contracts';
import { ValidationError } from '../../../../../shared/errors';
import { hasPermission, type AuthContext } from '../../../../../shared/types';
import {
  fileCategoryService,
  type FileEntityAuthorizer,
  type UploadedBinary,
} from '../../../../../platform/files';
import { sniffEmployeePhotoMime } from '../employee-photo.files';

/** The card's print grant: printing a card, and reading what goes on it. */
export const ID_CARD_PRINT_GRANT = 'employee.editPersonal';

const SIGNATURE_CATEGORY: CreateFileCategory = {
  key: ID_CARD_SIGNATURE_FILE_CATEGORY,
  name: { ar: 'توقيع الكارنيه', en: 'ID card signature' },
  allowedMimeTypes: [...ID_CARD_SIGNATURE_MIME_TYPES],
  maxSizeMb: ID_CARD_SIGNATURE_MAX_MB,
  // Kept for as long as it is the card's signature; a replaced one is retired with it.
  retentionDays: null,
};

let cachedCategoryId: string | null = null;

/** The category id, ensured and cached on first use — no boot step is needed for it. */
export const resolveIdCardSignatureCategoryId = async (): Promise<string> => {
  if (cachedCategoryId === null) {
    const category = await fileCategoryService.ensure(SIGNATURE_CATEGORY);
    cachedCategoryId = String(category._id);
  }
  return cachedCategoryId;
};

export type IdCardSignatureMime = (typeof ID_CARD_SIGNATURE_MIME_TYPES)[number];

export const ID_CARD_SIGNATURE_MAX_BYTES = ID_CARD_SIGNATURE_MAX_MB * 1024 * 1024;

/** Said the same way by every refusal, so a person reads what IS allowed. */
export const ID_CARD_SIGNATURE_TYPE_RULE = 'the signature must be a PNG, JPEG or WebP image';
export const ID_CARD_SIGNATURE_SIZE_RULE = `the signature must be ${String(ID_CARD_SIGNATURE_MAX_MB)} MB or smaller`;

const isAllowedMime = (mime: string): mime is IdCardSignatureMime =>
  (ID_CARD_SIGNATURE_MIME_TYPES as readonly string[]).includes(mime);

/** What the bytes ARE — one of the three pictures, or null. */
export const sniffIdCardSignatureMime = (buffer: Buffer): IdCardSignatureMime | null =>
  sniffEmployeePhotoMime(buffer);

/**
 * Refuse anything that is not a picture, with the platform's validation error; hand back the
 * binary to file, labelled with the type its bytes actually carry.
 */
export const assertIdCardSignature = (binary: UploadedBinary): UploadedBinary => {
  if (!isAllowedMime(binary.mime)) {
    throw new ValidationError(
      [{ field: 'file', code: 'UNSUPPORTED_MEDIA_TYPE', message: ID_CARD_SIGNATURE_TYPE_RULE }],
      ID_CARD_SIGNATURE_TYPE_RULE,
    );
  }
  if (
    binary.size > ID_CARD_SIGNATURE_MAX_BYTES ||
    binary.buffer.length > ID_CARD_SIGNATURE_MAX_BYTES
  ) {
    throw new ValidationError(
      [{ field: 'file', code: 'TOO_LARGE', message: ID_CARD_SIGNATURE_SIZE_RULE }],
      ID_CARD_SIGNATURE_SIZE_RULE,
    );
  }
  const actual = sniffIdCardSignatureMime(binary.buffer);
  if (actual === null) {
    throw new ValidationError(
      [{ field: 'file', code: 'UNSUPPORTED_MEDIA_TYPE', message: ID_CARD_SIGNATURE_TYPE_RULE }],
      ID_CARD_SIGNATURE_TYPE_RULE,
    );
  }
  return { ...binary, mime: actual };
};

/** Where the signature is filed — one owner for every version of it. */
export const idCardSignatureRef = (): EntityRef => ({
  moduleId: 'hr',
  entityType: ID_CARD_SIGNATURE_ENTITY_TYPE,
  entityId: ID_CARD_SIGNATURE_ENTITY_ID,
});

/** Is this file filed as the card's signature? A link elsewhere is never served as one. */
export const isIdCardSignatureFile = (entityRef: EntityRef | undefined): boolean => {
  if (entityRef === undefined) return false;
  const expected = idCardSignatureRef();
  return (
    entityRef.moduleId === expected.moduleId &&
    entityRef.entityType === expected.entityType &&
    entityRef.entityId === expected.entityId
  );
};

/** May this caller print a card (and so read its signature)? Any scope. */
export const canPrintIdCard = (ctx: AuthContext): boolean =>
  hasPermission(ctx, ID_CARD_PRINT_GRANT);

/** May this caller change the card's signature and signer? The print grant, company-wide. */
export const canEditIdCardSettings = (ctx: AuthContext): boolean =>
  ctx.permissions[ID_CARD_PRINT_GRANT] === 'organization';

/**
 * Reading: the print grant. Writing and removing: the print grant company-wide. One owner id only —
 * a file planted under any other id of this type is reachable by nobody.
 */
export const hrIdCardSignatureFileAuthorizers: FileEntityAuthorizer[] = [
  {
    entityType: ID_CARD_SIGNATURE_ENTITY_TYPE,
    understandsDelete: true,
    authorize: ({ ctx, entityId, intent }) => {
      if (entityId !== ID_CARD_SIGNATURE_ENTITY_ID) return Promise.resolve(false);
      return Promise.resolve(intent === 'read' ? canPrintIdCard(ctx) : canEditIdCardSettings(ctx));
    },
  },
];
