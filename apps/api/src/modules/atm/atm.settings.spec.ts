// What the registry says `atm.maintenanceLeaderDepartmentIds` is (docs/12-planning/atm-crew-board.md
// §18, Review log: code review of §19, finding 3). `GET /settings` sends the declaration's
// description as `definition.description` (settings.service.ts), and the System settings row prints
// it whenever the web catalog has no words for the key — so it must say what the catalog says: the
// leader pickers offer the departments' employees, but the ATM crew board and «القادة والأخصائيون»
// only those holding an ATM crew title (`isAtmCrewJobTitle`, `crew/crew-people.ts`). It named the
// departments' employees as the crew of both screens, with no title.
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
  it('names the ATM crew job title the two crew screens ask of the leader list (§18)', () => {
    registerAtmSettings();
    const description =
      getSettingDeclaration(AtmSettingKeys.MaintenanceLeaderDepartmentIds)?.description ?? '';
    // The leader pickers are unchanged; the two crew screens take only the titled, each in his branch.
    expect(description).toContain(
      'HR department ids whose employees populate the leader pickers (the maintenance close and ' +
        'both kinds of edit dialog) and, each in their branch and only those holding an ATM crew ' +
        'leader or specialist job title (`isAtmCrewJobTitle`), the ATM crew board and «القادة ' +
        'والأخصائيون».',
    );
  });
});
