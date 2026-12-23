// The procurement policy (P3 plan §6.3, §8.3): the quotation minimums by value, and who signs the
// module's papers, both kept under `administrationProcurementPolicy.manage`, held at ORGANIZATION
// scope (design §6.7) — so a delegate is refused — on the read as on both writes.
//
// The bands are the module's own record: an edit carries its version and leaves one `update` row
// with the bands before and after. The signatories are platform settings, written through the
// settings service: each value that changes is one `settingChanged` row of its own.
import {
  DEFAULT_QUOTATION_BANDS,
  toMinorUnits,
  type AdministrationQuotationBand,
  type AdministrationSignatoryDto,
  type UpdateAdministrationProcurementPolicy,
  type UpdateAdministrationSignatories,
} from '@ecms/contracts';
import { auditService } from '../../../../platform/audit';
import { publishAuditedChange } from '../../../../platform/realtime';
import { settingsService } from '../../../../platform/settings';
import { type AuthContext } from '../../../../shared/types';
import { diffChanges } from '../../../../shared/utils/diff';
import { assertCurrentVersion, isDuplicateWrite } from '../../shared/master-data';
import { assertAdministrationOrgAuthority } from '../../shared/org-authority';
import { SIGNATORY_SETTINGS, signatoriesInForce } from '../../shared/signatories';
import {
  PROCUREMENT_POLICY_KEY,
  type AdministrationProcurementPolicyDoc,
  type AdministrationQuotationBandSub,
} from './procurement-policy.model';
import { administrationProcurementPolicyRepository as repository } from './procurement-policy.repository';

const MANAGE = 'administrationProcurementPolicy.manage';

/** What the policy's page shows: the policy, and who signs the papers now. */
export interface ProcurementPolicyView {
  policy: AdministrationProcurementPolicyDoc;
  signatories: AdministrationSignatoryDto[];
}

/** The audited policy — a LITERAL pair, so the realtime registry's scan can classify it. */
export const procurementPolicyEntityRef = (id: string) => ({
  moduleId: 'administration',
  entityType: 'procurementPolicy',
  entityId: id,
});

const toStoredBands = (
  bands: readonly AdministrationQuotationBand[],
): AdministrationQuotationBandSub[] =>
  bands.map(({ upTo, minimumQuotations }) => ({
    upToMinor: upTo === null ? null : toMinorUnits(upTo),
    minimumQuotations,
  }));

/**
 * The context the signatories are written with, once the policy key's own check has passed. The
 * settings service guards the generic settings screen with `setting.edit`; this page's authority is
 * the module's key, so the write alone is made with that one permission added, as ATM's and Fleet's
 * are. The caller stays the actor: the settings' audit reads it from the request.
 */
const asSettingsEditor = (ctx: AuthContext): AuthContext => ({
  ...ctx,
  permissions: { ...ctx.permissions, 'setting.edit': 'organization' },
});

class AdministrationProcurementPolicyService {
  /**
   * THE read of the policy, for the seed, its page and the award: it writes the default first when
   * there is no policy yet, so a failed seed leaves nothing without a rule, and never touches one
   * that is there. The default is nobody's act, so it names no user and leaves no audit row.
   */
  async ensure(): Promise<AdministrationProcurementPolicyDoc> {
    const policy = await repository.findPolicy();
    if (policy !== null) return policy;
    await repository.ensureCollection();
    try {
      return await repository.create(
        {
          key: PROCUREMENT_POLICY_KEY,
          quotationBands: toStoredBands(DEFAULT_QUOTATION_BANDS),
          currency: 'EGP',
        },
        { by: null },
      );
    } catch (error) {
      // Written meanwhile by another reader: that row is the policy.
      const theirs = isDuplicateWrite(error) ? await repository.findPolicy() : null;
      if (theirs === null) throw error;
      return theirs;
    }
  }

  async get(ctx: AuthContext): Promise<ProcurementPolicyView> {
    assertAdministrationOrgAuthority(ctx, MANAGE);
    return this.view(await this.ensure());
  }

  /**
   * The bands sent replace the stored ones. A save that changes none writes nothing, unlike the
   * module's registers: it would raise the version of the one row every holder edits, and the audit
   * row it does not leave is what tells an open page to read the policy again.
   */
  async update(
    input: UpdateAdministrationProcurementPolicy,
    ctx: AuthContext,
  ): Promise<ProcurementPolicyView> {
    assertAdministrationOrgAuthority(ctx, MANAGE);
    const before = await this.ensure();
    assertCurrentVersion(before, input.version);
    const quotationBands = toStoredBands(input.quotationBands);
    const changes = diffChanges({ quotationBands: before.quotationBands }, { quotationBands });
    if (changes.length === 0) return this.view(before);
    const id = String(before._id);
    await repository.ensureCollection();
    const after = await repository.updateById(
      id,
      { quotationBands },
      { by: ctx.userId, version: input.version },
    );
    await auditService.record({
      entityRef: procurementPolicyEntityRef(id),
      action: 'update',
      changes,
    });
    return this.view(after);
  }

  /**
   * Who signs the papers: each value sent that is not already both stored and in force is one write
   * and one `settingChanged` row, one after the other and in no transaction — a save cut short is
   * completed by saving again. Then the policy's own signal, since `platform.setting` reaches only
   * the holders of `setting.view`: after a save cut short too, whose first values may be in; a save
   * that changed nothing sends none.
   */
  async saveSignatories(input: UpdateAdministrationSignatories, ctx: AuthContext): Promise<void> {
    assertAdministrationOrgAuthority(ctx, MANAGE);
    const policy = await this.ensure();
    // `signatoriesInForce` is cached for a minute, and the setting's write is what clears it. Judged
    // by the cache alone, a value put back would be left unwritten; by the stored value alone, one
    // whose save failed before the clear would leave the old one in force.
    const [settings, inForce] = await Promise.all([
      settingsService.resolveAll({ userId: null, branchId: null }),
      signatoriesInForce(),
    ]);
    const stored = new Map(settings.map(({ key, value }) => [key, value]));
    const changed = input.signatories
      .flatMap(({ role, title, name }) => {
        const now = inForce.find((signatory) => signatory.role === role);
        return [
          { key: SIGNATORY_SETTINGS[role].title, value: title, now: now?.title },
          { key: SIGNATORY_SETTINGS[role].name, value: name, now: now?.name ?? '' },
        ];
      })
      .filter(
        ({ key, value, now }) =>
          value !== undefined && (value !== stored.get(key) || value !== now),
      );
    if (changed.length === 0) return;
    const editor = asSettingsEditor(ctx);
    try {
      for (const { key, value } of changed) {
        await settingsService.set(editor, { key, scope: 'organization', value });
      }
    } finally {
      publishAuditedChange({
        entityRef: procurementPolicyEntityRef(String(policy._id)),
        action: 'update',
        at: new Date().toISOString(),
      });
    }
  }

  private async view(policy: AdministrationProcurementPolicyDoc): Promise<ProcurementPolicyView> {
    return { policy, signatories: await signatoriesInForce() };
  }
}

export const administrationProcurementPolicyService = new AdministrationProcurementPolicyService();
