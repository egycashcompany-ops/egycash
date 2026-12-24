// Who signs the module's papers today (P3 plan §8.3): the one read of the six signatory settings. A
// document copies the answer when it leaves draft, so a paper printed later carries the titles and
// names of that day (design §11.6.5); a draft's paper takes it as it is now.
import {
  ADMINISTRATION_SIGNATORY_ROLES,
  AdministrationSettingKeys,
  type AdministrationSettingKey,
  type AdministrationSignatoryDto,
  type AdministrationSignatoryRole,
} from '@ecms/contracts';
import { settingsService } from '../../../platform/settings';

/** The two settings of each role, which the policy page's save writes by (`procurement-policy`). */
export const SIGNATORY_SETTINGS: Readonly<
  Record<
    AdministrationSignatoryRole,
    { title: AdministrationSettingKey; name: AdministrationSettingKey }
  >
> = {
  procurementOfficer: {
    title: AdministrationSettingKeys.ProcurementOfficerTitle,
    name: AdministrationSettingKeys.ProcurementOfficerName,
  },
  procurementManager: {
    title: AdministrationSettingKeys.ProcurementManagerTitle,
    name: AdministrationSettingKeys.ProcurementManagerName,
  },
  affairsManager: {
    title: AdministrationSettingKeys.AffairsManagerTitle,
    name: AdministrationSettingKeys.AffairsManagerName,
  },
};

/** The organization's own value: a signatory is the company's, not a branch's or a reader's. */
const valueOf = (key: AdministrationSettingKey): Promise<string> =>
  settingsService.resolve<string>(key, { userId: null, branchId: null });

/** Each role in the order given, all three unless some are named: its title, and its name or null. */
export const signatoriesInForce = (
  roles: readonly AdministrationSignatoryRole[] = ADMINISTRATION_SIGNATORY_ROLES,
): Promise<AdministrationSignatoryDto[]> =>
  Promise.all(
    roles.map(async (role) => {
      const [title, name] = await Promise.all([
        valueOf(SIGNATORY_SETTINGS[role].title),
        valueOf(SIGNATORY_SETTINGS[role].name),
      ]);
      return { role, title, name: name === '' ? null : name };
    }),
  );
