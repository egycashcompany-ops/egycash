// «إعدادات الحركة» — saving ONE Fleet setting with the screen's own key.
//
// The owner built a role with this screen on it and gave it to the people who run Fleet: «الشاشات
// بتتفتح ومش بيعرفوا يعدلوا». The values (fuel prices, fuel-card limits, the default branch, the
// names the printed reports carry, …) were saved through the platform's generic settings route,
// which asks for `setting.edit` — the key that opens EVERY setting in the system. He chose that
// the screen's own key opens them instead («صلاحية الصفحة نفسها تكفي»): whoever holds
// `fleetMaintenanceRule.manage`, the key the vehicle-type table on the same screen already rides.
import { type SetFleetSetting } from '@ecms/contracts';
import { settingsService } from '../../../platform/settings';
import { type AuthContext } from '../../../shared/types';

/** The key that opens the save — the screen's own (routes.tsx: `/fleet/settings`). */
export const FLEET_SETTINGS_KEY = 'fleetMaintenanceRule.manage';

export const fleetSettingsService = {
  /**
   * Save one Fleet setting, once the route has checked `FLEET_SETTINGS_KEY` and the body schema has
   * held it to a Fleet key at organization scope.
   *
   * The platform settings service guards its generic screen with `setting.edit`; this screen's
   * authority is the module's own key, so the one write is made with `setting.edit` added at
   * organization scope — the ATM settings screen does the same (atm/shared/settings-authority.ts).
   * The value is still checked against the setting's declared schema, the write is still audited
   * `platform.setting`, and the caller stays the actor.
   */
  async set(ctx: AuthContext, input: SetFleetSetting): Promise<void> {
    await settingsService.set(
      { ...ctx, permissions: { ...ctx.permissions, 'setting.edit': 'organization' } },
      input,
    );
  },
};
