// What the registry says `operations.crewDepartmentIds` is (docs/12-planning/atm-crew-board.md §18,
// Review log: code review of §19, finding 3). `GET /settings` sends the declaration's description as
// `definition.description` (settings.service.ts), and the System settings row prints it whenever the
// web catalog has no words for the key — so it must say what the catalog says: since §18 the crew is
// only who of the ticked departments holds a cash-transfer crew title (`isCitCrewJobTitle`), on the
// configured path and the fallback alike (`crew-requirements.service.ts`, `pool`). It said the
// departments' employees ARE the crew.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { OperationsSettingKeys } from '@ecms/contracts';
import {
  clearSettingRegistry,
  getSettingDeclaration,
} from '../../platform/settings/settings.registry';
import { registerOperationsSettings } from './operations.settings';

const descriptionOf = (key: string): string => {
  registerOperationsSettings();
  return getSettingDeclaration(key)?.description ?? '';
};

beforeEach(() => {
  clearSettingRegistry();
});
afterEach(() => {
  clearSettingRegistry();
});

describe('the registry description of operations.crewDepartmentIds', () => {
  it('names the crew job title the ticked departments’ employees must hold (§18)', () => {
    const description = descriptionOf(OperationsSettingKeys.CrewDepartmentIds);
    expect(description).toContain(
      'holding a cash-transfer crew leader or specialist job title (`isCitCrewJobTitle`)',
    );
    expect(description).not.toContain('whose employees ARE the operations crew');
  });

  it('says the fallback keeps the same titles only', () => {
    expect(descriptionOf(OperationsSettingKeys.CrewDepartmentIds)).toContain(
      'Empty falls back to whoever already holds a crew-requirements row and one of these titles.',
    );
  });
});
