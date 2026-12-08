// «بيانات الشركة في أوراق التعيين» — the company's facts the hiring papers print (A29).
//
// WHY THIS EXISTS. The papers' code used to carry them: the people who sign for the company, its
// head office, the establishment's social-insurance number and address, the insured basic wage and
// the payroll bank. They are company data, and company data never goes into git (the deployment
// guide's §4c). So the papers carry a `{{company.*}}` placeholder where each one prints, and the
// facts live in one settings row HR keeps here.
//
// WHO. `contractTemplate.manage` — the people who already decide what the hiring papers print,
// because they can edit the templates' text:
//   * reading them — the grant at any scope (the route asks for it);
//   * changing them — the grant COMPANY-WIDE, because they are the company's, not a branch's
//     (`canEditHiringPaperSettings`). The route asks for the key; the service asks for the scope.
//
// One row (`hiring-paper-settings.model.ts`): absent until the first save. Every save carries the
// version it read, so two people editing at once cannot overwrite each other unseen; a first save
// racing another first save loses on the unique key and reads as stale. Every save is audited.
//
// WHAT A SAVE CHANGES. Form 1 and the bank letter print the current facts every time, for old
// employees too — that is the point: one place to change them. A generated contract never changes:
// its values were frozen when it was generated.
import {
  ErrorCodes,
  HIRING_PAPER_SETTING_KEYS,
  HIRING_PAPER_SETTING_PLACEHOLDERS,
  type HiringPaperSettingsDto,
  type HiringPaperSettingsUseDto,
  type HiringPaperSettingsValues,
  type SaveHiringPaperSettings,
} from '@ecms/contracts';
import { auditService } from '../../../../platform/audit';
import { ConflictError, ForbiddenError, StaleDocumentError } from '../../../../shared/errors';
import { hasPermission, type AuthContext } from '../../../../shared/types';
import { diffChanges } from '../../../../shared/utils/diff';
import { contractTemplateService } from '../contract-templates/contract-template.service';
import {
  factPapersAwaitingRevision,
  hiringFactPapers,
} from '../hiring-templates/hiring-templates.sync';
import {
  HIRING_PAPER_SETTINGS_KEY,
  ensureHiringPaperSettingsIndexes,
  type HiringPaperSettingsDoc,
} from './hiring-paper-settings.model';
import { hiringPaperSettingsRepository } from './hiring-paper-settings.repository';

/** The grant that reads and (company-wide) changes the facts. */
export const HIRING_PAPER_SETTINGS_GRANT = 'contractTemplate.manage';

/** May this caller change the facts? The template grant, company-wide. */
export const canEditHiringPaperSettings = (ctx: AuthContext): boolean =>
  ctx.permissions[HIRING_PAPER_SETTINGS_GRANT] === 'organization';

/** The eight facts of a row — '' for each one when there is no row. Pure. */
export const hiringPaperSettingsValues = (
  doc: Pick<HiringPaperSettingsDoc, keyof HiringPaperSettingsValues> | null,
): HiringPaperSettingsValues =>
  Object.fromEntries(
    HIRING_PAPER_SETTING_KEYS.map((field) => [field, doc?.[field] ?? '']),
  ) as HiringPaperSettingsValues;

/** The facts as the card reads them. Pure. */
export const toHiringPaperSettingsDto = (
  doc: HiringPaperSettingsDoc | null,
  ctx: AuthContext,
  usedBy: HiringPaperSettingsUseDto[],
): HiringPaperSettingsDto => ({
  ...hiringPaperSettingsValues(doc),
  version: doc === null ? null : doc.__v,
  canEdit: canEditHiringPaperSettings(ctx),
  updatedAt: doc === null ? null : doc.updatedAt.toISOString(),
  usedBy,
});

const settingsRef = (id: string) => ({
  moduleId: 'hr',
  entityType: 'hiringPaperSettings',
  entityId: id,
});

const assertCanRead = (ctx: AuthContext): void => {
  if (!hasPermission(ctx, HIRING_PAPER_SETTINGS_GRANT)) throw new ForbiddenError();
};

const assertCanEdit = (ctx: AuthContext): void => {
  if (!canEditHiringPaperSettings(ctx)) {
    throw new ForbiddenError(
      "the company's facts on the hiring papers are changed with the template grant company-wide",
    );
  }
};

/** The first row; a racing first save that lost on the unique key reads as stale. */
const createFirst = async (
  fields: HiringPaperSettingsValues,
  by: string,
): Promise<HiringPaperSettingsDoc> => {
  await ensureHiringPaperSettingsIndexes();
  try {
    return await hiringPaperSettingsRepository.create(
      { key: HIRING_PAPER_SETTINGS_KEY, ...fields },
      { by },
    );
  } catch (error) {
    if (error instanceof ConflictError && error.code === ErrorCodes.DUPLICATE) {
      throw new StaleDocumentError();
    }
    throw error;
  }
};

class HiringPaperSettingsService {
  async get(ctx: AuthContext): Promise<HiringPaperSettingsDto> {
    assertCanRead(ctx);
    return toHiringPaperSettingsDto(
      await hiringPaperSettingsRepository.findCurrent(),
      ctx,
      await this.usedBy(),
    );
  }

  /**
   * The whole set. A save without a version is the FIRST one — the card read «nothing saved yet» —
   * and may only create the row; every later save carries the version it read.
   */
  async save(ctx: AuthContext, input: SaveHiringPaperSettings): Promise<HiringPaperSettingsDto> {
    assertCanEdit(ctx);
    const before = await hiringPaperSettingsRepository.findCurrent();
    if (before !== null && input.version === undefined) throw new StaleDocumentError();
    const fields = hiringPaperSettingsValues(input);
    const changes = diffChanges(before === null ? {} : hiringPaperSettingsValues(before), fields);
    // Nothing changed: nothing is written — no new version to make other open cards stale, no
    // audit entry without a change. A stale version is still refused, as any save's is.
    if (before !== null && changes.length === 0) {
      if (input.version !== before.__v) throw new StaleDocumentError();
      return toHiringPaperSettingsDto(before, ctx, await this.usedBy());
    }
    const saved =
      before === null
        ? await createFirst(fields, ctx.userId)
        : await hiringPaperSettingsRepository.updateById(String(before._id), fields, {
            by: ctx.userId,
            version: input.version ?? before.__v,
          });
    await auditService.record({
      entityRef: settingsRef(String(saved._id)),
      action: before === null ? 'create' : 'update',
      changes,
    });
    return toHiringPaperSettingsDto(saved, ctx, await this.usedBy());
  }

  /**
   * The facts the papers print, for the resolver — no caller to authorize: a paper's print is
   * authorized where it is asked for. '' for each fact before anybody saved.
   */
  async current(): Promise<HiringPaperSettingsValues> {
    return hiringPaperSettingsValues(await hiringPaperSettingsRepository.findCurrent());
  }

  /**
   * The published hiring papers that print these facts, and whether each still prints them: a
   * paper whose text HR changed in «قوالب العقود» without the variables prints what is written in
   * it, and the card says so. A paper still at its earlier revision (the one-off copy was held)
   * prints its previous text until a boot revises it — `held`, which the card words apart, so
   * nobody edits it thinking it is somebody's edit.
   */
  async usedBy(): Promise<HiringPaperSettingsUseDto[]> {
    const keys = new Set(hiringFactPapers().map((paper) => paper.key));
    const held = new Set(await factPapersAwaitingRevision());
    const published = await contractTemplateService.listPublished();
    return published
      .filter((template) => keys.has(template.key))
      .map((template) => ({
        key: template.key,
        name: { ar: template.name.ar, en: template.name.en },
        usesSettings: template.placeholders.some((key) =>
          HIRING_PAPER_SETTING_PLACEHOLDERS.includes(key),
        ),
        held: held.has(template.key),
      }));
  }
}

export const hiringPaperSettingsService = new HiringPaperSettingsService();
