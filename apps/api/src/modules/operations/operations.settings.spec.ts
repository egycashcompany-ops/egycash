// What the registry says `operations.crewDepartmentIds` is (docs/12-planning/atm-crew-board.md §20).
// `GET /settings` sends the declaration's description as `definition.description`
// (settings.service.ts), and the System settings row prints it whenever the web catalog has no words
// for the key — so it must say what the catalog says. The owner, 2026-12-06: «احنا عاملين ان الاداره
// اللى يعلم عليها الناس اللى فيها تظهر فى التشغيله … انت بقى المفروض تروح تشوف القادة والاخصائيين
// وتعلم عليهم فى الشاشة»: the ticked departments' employees are listed on «كشف الأطقم», whatever their
// job title, and only those marked «قائد» or «أخصائي» there are offered on the board and the standing
// crew. It said the departments' employees ARE the crew.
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
  it('lists the ticked departments’ employees on «كشف الأطقم», whatever their job title (§20)', () => {
    const description = descriptionOf(OperationsSettingKeys.CrewDepartmentIds);
    expect(description).toContain(
      'HR department ids whose employees are listed on «كشف الأطقم», the operations crew roster, ' +
        'whatever their job title.',
    );
    expect(description).not.toContain('ARE the operations crew');
  });

  it('offers on the board and the standing crew only those marked there (§20)', () => {
    expect(descriptionOf(OperationsSettingKeys.CrewDepartmentIds)).toContain(
      'Of them, the crew board and the standing crew offer only those marked «قائد» or «أخصائي» ' +
        'there (`isCrewRoleMarked`).',
    );
  });

  it('says the fallback keeps whoever already holds a crew-requirements row', () => {
    expect(descriptionOf(OperationsSettingKeys.CrewDepartmentIds)).toContain(
      'Empty falls back to whoever already holds a crew-requirements row.',
    );
  });
});
