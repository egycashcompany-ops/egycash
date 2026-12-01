// The owner's seven reports, and the module dashboard (SEC-6, design §8, §5.3).
//
// EVERY FIGURE IS COUNTED AT READ TIME from the registers the other slices own. Nothing is stored
// and nothing is aggregated nightly, which is the one decision this file is built on: a dashboard
// that kept its own totals could disagree with the screen behind it, and the reader would have no
// way of telling which was lying. The cost is a handful of counts per load; the collections are
// small and every one of them is answered off an index.
//
// FOUR STANDING FIGURES AND THREE OVER A PERIOD. «كم رخصة سلاح عندنا» is true today and takes no
// date; «كم زائر» is meaningless without one. They are kept apart on the DTO so a reader moving
// the dates cannot make the licence counts move — which is the quickest way to make somebody stop
// believing a dashboard.
//
// «تحت الإصلاح» IS COUNTED NOW, not over the period, and that is deliberate (§9 Q5): a machine
// that left in March and is still in a workshop is under repair today, and dropping it out of view
// because the reader was looking at November would be exactly the failure the owner's «not a state»
// answer protects against.
//
// ONE SCOPE SELECTOR FOR ALL OF THEM, built from the report grant. A branch manager's dashboard
// shows their branch; nothing here widens that, and a figure a reader may not see is absent rather
// than zero — because a zero reads as «none» and absence reads as «not yours», and only one of
// those is true.
import {
  cairoYmd,
  SecuritySettingKeys,
  type SecurityReportsDto,
  type SecurityReportsQuery,
} from '@ecms/contracts';
import { scopeSelector, type AuthContext } from '../../../shared/types';
import { securityEquipmentMovementRepository, securityVisitorVisitRepository } from '../gate-log';
import { securityIncidentRepository } from '../incidents';
import { securityProfessionalLicenceRepository } from '../professional-licences';
import { securityWeaponLicenseRepository } from '../weapon-licenses';
import { warnDays, warnWindowEnd } from './warn-window';

const REPORT_VIEW = 'securityReport.view';

/**
 * «إجمالي عدد رخص السلاح» — the register's `ownership` groups, as the owner's two figures.
 *
 * A pure mapping, and separate from the read so the rule can be checked without a database: a
 * group that came back empty is 0, not absent, because «no company licences on file» is a true
 * answer and an absent figure on a printed sheet is not.
 */
export const weaponFigures = (
  byOwnership: Record<string, number>,
): { company: number; personal: number } => ({
  company: byOwnership['company'] ?? 0,
  personal: byOwnership['personal'] ?? 0,
});

/**
 * «رخص مزاولة المهنة المؤقتة / المؤمنة» — the live cycles by `kind`, as the owner's two figures.
 *
 * A licence the station ISSUED WITHOUT RECORDING WHICH counts as the full one, exactly as the crew
 * board reads it (`practising.ts`): the station issued something, and «he holds nothing» would be
 * the false answer. So the `null` bucket joins «مؤمنة» rather than being dropped — a figure that
 * silently omitted them would under-count the department's own licences, and nobody reading the
 * sheet would know a bucket had gone missing.
 */
export const practisingFigures = (
  byKind: Record<string, number>,
): { temporary: number; secured: number } => ({
  temporary: byKind['temporary'] ?? 0,
  secured: (byKind['secured'] ?? 0) + (byKind['null'] ?? 0),
});

export const securityReportsService = {
  /**
   * The seven, and what the dashboard adds to them.
   *
   * Every count goes out at once: they touch five collections and none of them depends on another,
   * so a dashboard load is one round of parallel reads rather than a chain. The scope selector is
   * built once from the report grant and handed to all of them, so no figure can be scoped
   * differently from the one beside it.
   */
  async forPeriod(ctx: AuthContext, query: SecurityReportsQuery): Promise<SecurityReportsDto> {
    const scope = scopeSelector(ctx, REPORT_VIEW);
    const today = cairoYmd(new Date());
    const [weaponWarn, practisingWarn] = await Promise.all([
      warnDays(SecuritySettingKeys.WeaponLicenceWarnDays),
      warnDays(SecuritySettingKeys.PractisingLicenceWarnDays),
    ]);
    // The reader's chosen branch, handed to all ten counts beside the scope. It NARROWS and
    // cannot widen — every register ANDs it with the scope selector (`branchFilter`) — so a reader
    // who asks for a branch their key does not reach gets an empty figure, not somebody else's.
    const branch = query.branchId;

    const [
      ownership,
      liveByKind,
      incidents,
      visitors,
      byDirection,
      underRepair,
      expiringWeapon,
      expiringPractising,
      visitorsInside,
      unsettledIncidents,
    ] = await Promise.all([
      securityWeaponLicenseRepository.countByOwnership(scope, branch),
      securityProfessionalLicenceRepository.countLiveByKind(today, scope, branch),
      securityIncidentRepository.countOverPeriod(query.from, query.to, scope, branch),
      securityVisitorVisitRepository.countOverPeriod(query.from, query.to, scope, branch),
      securityEquipmentMovementRepository.countByDirectionOverPeriod(
        query.from,
        query.to,
        scope,
        branch,
      ),
      securityEquipmentMovementRepository.countUnderRepair(scope, branch),
      securityWeaponLicenseRepository.countExpiring(
        warnWindowEnd(today, weaponWarn),
        scope,
        branch,
      ),
      securityProfessionalLicenceRepository.countExpiring(
        warnWindowEnd(today, practisingWarn),
        scope,
        branch,
      ),
      securityVisitorVisitRepository.countInside(scope, branch),
      securityIncidentRepository.countUnsettled(scope, branch),
    ]);

    return {
      from: query.from ?? null,
      to: query.to ?? null,
      companyWeaponLicences: weaponFigures(ownership).company,
      personalWeaponLicences: weaponFigures(ownership).personal,
      temporaryPractisingLicences: practisingFigures(liveByKind).temporary,
      securedPractisingLicences: practisingFigures(liveByKind).secured,
      incidents,
      visitors,
      equipment: {
        arrivals: byDirection['in'] ?? 0,
        exits: byDirection['out'] ?? 0,
        underRepair,
      },
      expiringWeaponLicences: expiringWeapon,
      expiringPractisingLicences: expiringPractising,
      visitorsInside,
      unsettledIncidents,
    };
  },
};
