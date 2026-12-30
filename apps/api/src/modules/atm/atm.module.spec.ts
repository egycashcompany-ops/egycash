// The manifest guards (the operations.module.spec precedent): the module registers cleanly, and
// its surfaces are exactly what the shipped slices claim. The pin-the-numbers block moves with
// every slice: 49 permissions, 14 pages, 23 routes, 32 collections, 2 scheduled tasks (ATM
// Operations port ATM-0…7, then the Efficiency register — docs/12-planning/atm-efficiency-register.md
// §7.2 — then the machine map — docs/12-planning/atm-map-zones.md §7.2 — then settlements phase 1 —
// docs/12-planning/atm-settlements-phase1.md §7.2 — then the bank catalog, DEC-35: two keys, one
// route, one collection, and no page of its own — then /atm/settings, the owner's 2026-10-28
// request: one key, one page, two routes, one collection — then its «نقل البيانات», one collection
// for the move runs on the branch-links route — then the crew board, docs/12-planning/
// atm-crew-board.md §11.1: two keys, one page, two routes, three collections — then the crew's job
// titles, §21: one route — then the standing crew «الطاقم الثابت للصراف الآلي», §22.10.1: one route,
// two collections, no key and no page — then «القطاعات والخطوط», docs/12-planning/atm-crew-lists.md:
// two keys, one page, one route, three collections). The header said "15 routes, 23 collections" through a few
// slices while the lists below grew to 18 and 24, and "20 routes" after §21's made 21; the lists are
// the pin, and the header now says what they say.
// The daily report added a route and NOTHING else — it rides the existing view grants (D7).
import { describe, expect, it } from 'vitest';
import { platformSatisfies, validateManifest } from '../../platform/kernel/module-registry';
import { atmModule, atmPages, atmPermissions } from './atm.module';

describe('atm module manifest (ATM Operations port)', () => {
  it('passes kernel manifest validation', () => {
    expect(() => {
      validateManifest(atmModule);
    }).not.toThrow();
  });

  it('targets a platform version this kernel satisfies', () => {
    expect(platformSatisfies(atmModule.requiresPlatform)).toBe(true);
  });

  it('pins the current surface', () => {
    expect(atmModule.id).toBe('atm');
    expect(atmPermissions.map((p) => p.key).sort()).toEqual([
      'atmBank.create',
      'atmBank.edit',
      'atmCassetteLayout.import',
      'atmCassetteLayout.manage',
      'atmCassetteLayout.view',
      'atmControl.manage',
      'atmControl.print',
      'atmControl.view',
      'atmCrew.plan',
      'atmCrew.view',
      'atmCrewLists.manage',
      'atmCrewLists.view',
      'atmMachine.locate',
      'atmMachine.manage',
      'atmMachine.moveArea',
      'atmMachine.view',
      'atmMailTicket.decide',
      'atmMailTicket.view',
      'atmMailTicket.viewLog',
      'atmMaintenance.complete',
      'atmMaintenance.create',
      'atmMaintenance.delete',
      'atmMaintenance.edit',
      'atmMaintenance.view',
      'atmMap.view',
      'atmPreparation.capture',
      'atmPreparation.view',
      'atmRefLabel.create',
      'atmRefLabel.edit',
      'atmRegister.create',
      'atmRegister.delete',
      'atmRegister.edit',
      'atmRegister.export',
      'atmRegister.handover',
      'atmRegister.import',
      'atmRegister.view',
      'atmRegister.viewSecrets',
      'atmRegisterReport.view',
      'atmReplenishment.complete',
      'atmReplenishment.create',
      'atmReplenishment.delete',
      'atmReplenishment.edit',
      'atmReplenishment.view',
      'atmSettings.manage',
      'atmSettlementPlan.export',
      'atmSettlementPlan.manage',
      'atmSettlementPlan.print',
      'atmSettlementPlan.view',
      'atmZone.manage',
    ]);
    expect(atmPages.map((p) => p.id)).toEqual([
      'atm.replenishments',
      'atm.maintenance',
      'atm.mail-tickets',
      'atm.machines',
      'atm.map',
      'atm.register',
      'atm.register-report',
      'atm.settlement-plans',
      'atm.cassette-layouts',
      'atm.preparation',
      'atm.control',
      'atm.crew-board',
      'atm.crew-lists',
      'atm.settings',
    ]);
    expect(atmModule.routes.map((r) => r.prefix).sort()).toEqual([
      '/atm/banks',
      '/atm/branch-links',
      '/atm/control',
      '/atm/crew-board',
      '/atm/crew-job-titles',
      '/atm/crew-lists',
      '/atm/crew-roles',
      '/atm/display',
      '/atm/leaders',
      '/atm/legacy-import',
      '/atm/machines',
      '/atm/mail-tickets',
      '/atm/mailbox',
      '/atm/maintenances',
      '/atm/map',
      '/atm/my-crew',
      '/atm/preparation',
      '/atm/ref-labels',
      '/atm/register',
      '/atm/register/import',
      '/atm/replenishments',
      '/atm/reports',
      '/atm/settlements',
      '/atm/standing-crew',
    ]);
    expect(atmModule.collections.sort()).toEqual([
      'atm_banks',
      'atm_branch_move_runs',
      'atm_cassette_layout_versions',
      'atm_cassette_layouts',
      'atm_crew_assignments',
      'atm_crew_days',
      'atm_crew_lines',
      'atm_crew_nicknames',
      'atm_crew_roles',
      'atm_crew_sectors',
      'atm_crew_types',
      'atm_dispatch_routes',
      'atm_layout_import_runs',
      'atm_legacy_import_runs',
      'atm_line_preparations',
      'atm_machine_locations',
      'atm_machines',
      'atm_mail_tickets',
      'atm_mailbox_config',
      'atm_maintenances',
      'atm_map_zone_sets',
      'atm_map_zones',
      'atm_note_counters',
      'atm_plan_lines',
      'atm_ref_labels',
      'atm_register_entries',
      'atm_register_import_runs',
      'atm_replenishment_plans',
      'atm_replenishments',
      'atm_route_assignments',
      'atm_standard_loads',
      'atm_standing_crew_heads',
      'atm_standing_crews',
    ]);
    expect((atmModule.scheduledTasks ?? []).map((t) => t.key)).toEqual([
      'atm.mailPoll',
      'atm.crewRelease',
      'atm.rotateRegisterCombinationKeys',
    ]);
  });

  it('polls the mailbox every minute, and leaves a failed minute to the next one', () => {
    // 2026-11-13: retried four more times over the next two minutes, a failed reading met the next
    // ones in the mailbox, and up to five readers queued behind each other until every request
    // timed out.
    const poll = (atmModule.scheduledTasks ?? []).find((t) => t.key === 'atm.mailPoll');
    expect(poll?.cron).toBe('* * * * *');
    expect(poll?.retry).toBe(false);
  });

  it('mounts the import BEFORE the register, whose prefix contains it', () => {
    const prefixes = atmModule.routes.map((r) => r.prefix);
    expect(prefixes.indexOf('/atm/register/import')).toBeLessThan(
      prefixes.indexOf('/atm/register'),
    );
  });

  // DEC-35: a bank is company-wide, so its keys sit on the register's page (the catalog belongs to
  // Efficiency and the administrators) and GET /atm/banks takes ANY ATM key — derived from this
  // very list, so a key added to the manifest reads the catalog without anyone remembering to.
  it('puts the bank keys on the register page', () => {
    for (const key of ['atmBank.create', 'atmBank.edit']) {
      expect(atmPermissions.find((p) => p.key === key)?.pageId).toBe('atm.register');
    }
  });

  // /atm/settings (the owner, 2026-10-28): one key for the mailbox and the branch links, on its
  // own page.
  it('puts the settings key on the settings page', () => {
    expect(atmPermissions.find((p) => p.key === 'atmSettings.manage')?.pageId).toBe('atm.settings');
  });

  // The ATM crew board (docs/12-planning/atm-crew-board.md §11.1): both keys on the board's page;
  // «القادة والأخصائيون» (/atm/crew-roles) is a route of that page, not a page of its own — a page
  // every permission skipped would fail the case below.
  it('puts the crew keys on the crew-board page', () => {
    for (const key of ['atmCrew.view', 'atmCrew.plan']) {
      expect(atmPermissions.find((p) => p.key === key)?.pageId).toBe('atm.crew-board');
    }
    expect(atmPages.find((p) => p.id === 'atm.crew-board')).toMatchObject({
      route: '/atm/crew-board',
      sortOrder: 87,
    });
  });

  it('names no permission with a parenthesis — the CI page-registry parser counts them', () => {
    for (const permission of atmPermissions) {
      expect(`${permission.name.en}${permission.name.ar}`).not.toMatch(/[()]/);
    }
  });

  it('every page is pointed at by at least one permission (no empty pages at boot)', () => {
    const used = new Set(atmPermissions.map((p) => p.pageId));
    for (const page of atmPages) {
      expect(used.has(page.id)).toBe(true);
    }
  });
});
