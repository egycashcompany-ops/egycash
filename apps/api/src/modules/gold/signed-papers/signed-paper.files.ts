// The Files-service surface behind a signed gold paper: the CATEGORY, so intake refuses what the
// screen cannot show, and the AUTHORIZER (ADR-023), so the platform's own file endpoints ask the
// same grants the gold screens do.
import {
  GOLD_SIGNED_PAPER_FILE_CATEGORY,
  GOLD_SIGNED_PAPER_KINDS,
  GOLD_SIGNED_PAPER_MIME_TYPES,
  type CreateFileCategory,
  type GoldSignedPaperKind,
} from '@ecms/contracts';
import { fileCategoryService, type FileEntityAuthorizer } from '../../../platform/files';
import { hasPermission } from '../../../shared/types';
import { PAPER_KINDS } from './paper-kinds';

const SIGNED_PAPER_CATEGORY: CreateFileCategory = {
  key: GOLD_SIGNED_PAPER_FILE_CATEGORY,
  name: { ar: 'أوراق خزائن الذهب الموقّعة', en: 'Signed gold vault papers' },
  allowedMimeTypes: [...GOLD_SIGNED_PAPER_MIME_TYPES],
  maxSizeMb: 10,
  retentionDays: null,
};

let cachedCategoryId: string | null = null;

/** Idempotent: the category is created the first time a signed paper asks for it. */
export const resolveSignedPaperCategoryId = async (): Promise<string> => {
  if (cachedCategoryId === null) {
    cachedCategoryId = String((await fileCategoryService.ensure(SIGNED_PAPER_CATEGORY))._id);
  }
  return cachedCategoryId;
};

/** A paper's name as the Files service knows its owner: the kind and what it is about. */
export const signedPaperEntityId = (kind: GoldSignedPaperKind, ref: string): string =>
  `${kind}:${ref}`;

export const signedPaperFileAuthorizer: FileEntityAuthorizer = {
  entityType: 'signedPaper',
  understandsDelete: true,
  async authorize({ ctx, entityId, intent }): Promise<boolean> {
    const cut = entityId.indexOf(':');
    const kind = GOLD_SIGNED_PAPER_KINDS.find((k) => k === entityId.slice(0, cut));
    if (kind === undefined) return false;
    const paper = PAPER_KINDS[kind];
    const grant =
      paper.grants[intent === 'read' ? 'view' : intent === 'delete' ? 'withdraw' : 'file'];
    if (!hasPermission(ctx, grant)) return false;
    // Throws when the record is outside the caller's reach, which denies.
    await paper.owner(ctx, entityId.slice(cut + 1), grant);
    return true;
  },
};
