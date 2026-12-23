// What Security tells the company-wide screens (docs/12-planning/executive-module-design.md §4) —
// the four «يحتاج إلى متابعة» figures of its own dashboard, split by branch.
import { SecuritySettingKeys, cairoYmd } from '@ecms/contracts';
import { branchCounts, registerCompanyFigures } from '../../platform/company-figures';
import { securityVisitorVisitRepository } from './gate-log';
import { securityIncidentRepository } from './incidents';
import { unsettledIncidentFilter } from './incidents/incident.model';
import { securityProfessionalLicenceRepository } from './professional-licences';
import { warnDays, warnWindowEnd } from './reports/warn-window';
import { securityWeaponLicenseRepository } from './weapon-licenses';

export const registerSecurityCompanyFigures = (): void => {
  registerCompanyFigures({
    moduleId: 'security',
    keys: ['incidentsOpen', 'visitorsInside'],
    read: async () => {
      const [incidents, visitors] = await Promise.all([
        securityIncidentRepository.countBy('branchId', unsettledIncidentFilter()),
        securityVisitorVisitRepository.countBy('branchId', { exitedAt: null }),
      ]);
      return [branchCounts('incidentsOpen', incidents), branchCounts('visitorsInside', visitors)];
    },
  });
  registerCompanyFigures({
    moduleId: 'security',
    keys: ['weaponLicencesDue', 'practisingLicencesDue'],
    // The renewal queue: lapsed already, or lapsing inside the department's warning window.
    read: async ({ now }) => {
      const today = cairoYmd(now);
      const [weaponDays, practisingDays] = await Promise.all([
        warnDays(SecuritySettingKeys.WeaponLicenceWarnDays),
        warnDays(SecuritySettingKeys.PractisingLicenceWarnDays),
      ]);
      const [weapons, practising] = await Promise.all([
        securityWeaponLicenseRepository.countBy('branchId', {
          expiresAt: { $ne: null, $lte: warnWindowEnd(today, weaponDays) },
        }),
        securityProfessionalLicenceRepository.countBy('branchId', {
          status: 'issued',
          expiresAt: { $ne: null, $lte: warnWindowEnd(today, practisingDays) },
        }),
      ]);
      return [
        branchCounts('weaponLicencesDue', weapons),
        branchCounts('practisingLicencesDue', practising),
      ];
    },
  });
};
