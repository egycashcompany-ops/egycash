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
  it('lists the people on «القادة والأخصائيون» only while no title is ticked (§20, §21 RT-4)', () => {
    registerAtmSettings();
    const description =
      getSettingDeclaration(AtmSettingKeys.MaintenanceLeaderDepartmentIds)?.description ?? '';
    // The leader pickers are unchanged; the roles screen lists them while no ATM crew job title is
    // set, the board only those set there.
    expect(description).toContain(
      'HR department ids whose employees populate the leader pickers (the maintenance close and ' +
        'both kinds of edit dialog) and, while no ATM crew job title is set ' +
        '(atm.crewJobTitleIds), «القادة والأخصائيون», each in their branch; of them, the ATM ' +
        'crew board offers only those whose role is set there.',
    );
    // The rest, from "The legacy hardcoded", is unchanged.
    expect(description).toContain('The legacy hardcoded the department NAME "الصراف الالى"');
  });
});

// §21 (S13, RT-1) — the owner, 2026-12-08: the titles «أعلّم عليها في الإعدادات».
describe('the declaration of atm.crewJobTitleIds', () => {
  const ID = '64d000000000000000000c01';
  const ids = (n: number): string[] =>
    Array.from({ length: n }, (_, i) => `7${i.toString(16).padStart(23, '0')}`);

  it('defaults to none, at organization scope only', () => {
    registerAtmSettings();
    const declared = getSettingDeclaration(AtmSettingKeys.CrewJobTitleIds);
    expect(declared).toBeDefined();
    expect(declared?.defaultValue).toEqual([]);
    expect(declared?.allowedScopes).toEqual(['organization']);
  });

  it('holds job-title ids, at most a hundred (what a raw System settings write is held to)', () => {
    registerAtmSettings();
    const schema = getSettingDeclaration(AtmSettingKeys.CrewJobTitleIds)?.schema;
    expect(schema?.safeParse([ID]).success).toBe(true);
    expect(schema?.safeParse(ids(100)).success).toBe(true);
    expect(schema?.safeParse(ids(101)).success).toBe(false);
    expect(schema?.safeParse(['driver']).success).toBe(false);
  });

  // Cash transfer is not changed by the titles (the code review of §21, G-35 — the owner,
  // 2026-12-08: «نقل الاموال ليه قادة واخصائيين تانيين ملكش دعوة به دلوقتى هبقى ابعتهملك»), so the
  // description promises no cash-transfer subtraction.
  it('says what it does, word for word (§21.7)', () => {
    registerAtmSettings();
    expect(getSettingDeclaration(AtmSettingKeys.CrewJobTitleIds)?.description).toBe(
      'HR job-title ids of the ATM crew. While it holds ids, «القادة والأخصائيون» lists every ' +
        'employed holder of one of them, each in their branch and whatever their department, and ' +
        'the ATM crew board offers only those whose role is set there. Cash transfer does not ' +
        'read it: a holder in a cash-transfer department is offered there as before. Empty means ' +
        'the departments of atm.maintenanceLeaderDepartmentIds decide, as before. A ticked title ' +
        'made inactive or deleted in HR since still counts. Ticked on /atm/settings, «طاقم الصراف ' +
        'الآلي — الوظائف», which shows how many hold them.',
    );
  });
});
