// What the registry says `atm.maintenanceLeaderDepartmentIds` is (docs/12-planning/atm-crew-board.md
// §20). `GET /settings` sends the declaration's description as `definition.description`
// (settings.service.ts), and the System settings row prints it whenever the web catalog has no words
// for the key — so it must say what the catalog says. The owner, 2026-12-06: «الصراف الالى مش هيختار
// ادارات هيعلم على الناس بس اللى عنده ان يكون قائد او اخصائى»: the leader pickers offer the
// departments' employees as before; «القادة والأخصائيون» lists them, each in their branch, whatever
// their job title; and the ATM crew board offers only those whose role is set there.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AtmSettingKeys } from '@ecms/contracts';
import {
  clearSettingRegistry,
  getSettingDeclaration,
} from '../../platform/settings/settings.registry';
import { registerAtmSettings } from './atm.settings';

beforeEach(() => {
  clearSettingRegistry();
});
afterEach(() => {
  clearSettingRegistry();
});

describe('the registry description of atm.maintenanceLeaderDepartmentIds', () => {
  it('lists the people on «القادة والأخصائيون», and the board offers only the set (§20)', () => {
    registerAtmSettings();
    const description =
      getSettingDeclaration(AtmSettingKeys.MaintenanceLeaderDepartmentIds)?.description ?? '';
    // The leader pickers are unchanged; the roles screen lists them, the board only those set there.
    expect(description).toContain(
      'HR department ids whose employees populate the leader pickers (the maintenance close and ' +
        'both kinds of edit dialog) and, each in their branch, «القادة والأخصائيون»; of them, the ' +
        'ATM crew board offers only those whose role is set there.',
    );
  });
});
